import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { Room } from './room.ts';
import { isCharId, type CharId } from '../shared/characters.ts';
import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.resolve(typeof __dirname !== 'undefined' ? __dirname : 'dist', 'public');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.map': 'application/json',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store', 'x-cnb': '1' });
    res.end('ok');
    return;
  }
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  const file = path.resolve(PUBLIC, '.' + path.normalize(rel));
  if (!file.startsWith(PUBLIC + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  const gz = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')) && fs.existsSync(file + '.gz');
  fs.readFile(gz ? file + '.gz' : file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('404');
      return;
    }
    const ext = path.extname(file);
    const noCache = ext === '.html' || file.endsWith('sw.js') || ext === '.webmanifest';
    res.writeHead(200, {
      'content-type': TYPES[ext] ?? 'application/octet-stream',
      'cache-control': noCache ? 'no-cache' : 'public, max-age=3600',
      ...(gz ? { 'content-encoding': 'gzip', vary: 'Accept-Encoding' } : {}),
      'x-cnb': '1', // marca de que responde el juego (y no la pantalla de "despertando" de Render)
    });
    res.end(data);
  });
});

const rooms = new Map<string, Room>();
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

function newCode(): string {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += LETTERS[Math.floor(Math.random() * LETTERS.length)];
    if (!rooms.has(c)) return c;
  }
}

function cleanName(v: unknown): string {
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12) : '';
  return s || 'Jugador';
}

let nextId = 1;
// Tiempo que se guarda el lugar de quien pierde la conexión: largo en el lobby (te da tiempo de
// mandar el código por WhatsApp con calma), más corto en partida (tu personaje queda quieto).
const GRACE_LOBBY_MS = 10 * 60_000;
const GRACE_PLAYING_MS = 2 * 60_000;

/** Sesión de un jugador: sobrevive a cortes de conexión (iOS suspende Safari al cambiar de app). */
interface Session {
  id: number;
  token: string;
  room: Room | null;
  ws: WebSocket | null;
  grace: ReturnType<typeof setTimeout> | null;
}
const sessions = new Map<string, Session>();

function newSession(): Session {
  const s: Session = { id: nextId++, token: crypto.randomUUID(), room: null, ws: null, grace: null };
  sessions.set(s.token, s);
  return s;
}

function endSession(s: Session): void {
  if (s.grace) clearTimeout(s.grace);
  s.grace = null;
  s.room?.remove(s.id);
  s.room = null;
  sessions.delete(s.token);
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

wss.on('connection', (ws: WebSocket & { alive?: boolean }) => {
  let sess = newSession();
  sess.ws = ws;
  ws.alive = true;
  const send = (data: string) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(data);
  };
  const reply = (msg: ServerMsg) => send(JSON.stringify(msg));
  const leaveRoom = () => {
    sess.room?.remove(sess.id);
    sess.room = null;
  };
  reply({ t: 'welcome', you: sess.id, token: sess.token });

  ws.on('pong', () => (ws.alive = true));
  ws.on('close', () => {
    if (sess.ws !== ws) return; // esta sesión ya la retomó otra conexión
    sess.ws = null;
    if (!sess.room) {
      sessions.delete(sess.token);
      return;
    }
    console.log(`[sala ${sess.room.code}] jugador ${sess.id} desconectado, esperando reconexión`);
    sess.room.disconnect(sess.id);
    const s = sess;
    s.grace = setTimeout(() => {
      console.log(`[sala ${s.room?.code}] jugador ${s.id} no volvió`);
      endSession(s);
    }, s.room?.status === 'playing' ? GRACE_PLAYING_MS : GRACE_LOBBY_MS);
  });
  ws.on('message', (raw) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'resume': {
        const old = typeof msg.token === 'string' ? sessions.get(msg.token) : undefined;
        if (!old || old === sess || !old.room) {
          reply({ t: 'resumeFailed' });
          return;
        }
        // Adoptar la sesión vieja con esta conexión.
        sessions.delete(sess.token);
        if (old.grace) clearTimeout(old.grace);
        old.grace = null;
        const prevWs = old.ws;
        old.ws = ws;
        sess = old;
        prevWs?.terminate();
        reply({ t: 'welcome', you: sess.id, token: sess.token });
        if (!sess.room!.reconnect(sess.id, send)) {
          sess.room = null;
          reply({ t: 'resumeFailed' });
          return;
        }
        console.log(`[sala ${sess.room!.code}] jugador ${sess.id} reconectado`);
        break;
      }
      case 'create': {
        leaveRoom();
        const code = newCode();
        const r = new Room(code, () => rooms.delete(code));
        rooms.set(code, r);
        sess.room = r;
        r.addHuman(sess.id, cleanName(msg.name), isCharId(msg.char) ? msg.char : 'finn', send);
        console.log(`[sala ${code}] creada`);
        break;
      }
      case 'join': {
        const code = String(msg.code ?? '').toUpperCase().trim();
        const r = rooms.get(code);
        if (!r) return reply({ t: 'error', msg: `No existe la sala ${code}.` });
        if (sess.room === r) return;
        leaveRoom();
        const err = r.addHuman(sess.id, cleanName(msg.name), isCharId(msg.char) ? (msg.char as CharId) : 'finn', send);
        if (err) return reply({ t: 'error', msg: err });
        sess.room = r;
        console.log(`[sala ${code}] se unió el jugador ${sess.id}`);
        break;
      }
      case 'char':
        if (isCharId(msg.char)) sess.room?.setChar(sess.id, msg.char);
        break;
      case 'addBot':
        sess.room?.addBot(sess.id);
        break;
      case 'removeBot':
        sess.room?.removeBot(sess.id);
        break;
      case 'botLevel':
        sess.room?.setBotLevel(sess.id, Number(msg.level));
        break;
      case 'gift':
        sess.room?.gift(sess.id, Number(msg.to), Number(msg.kind));
        break;
      case 'start':
        sess.room?.start(sess.id);
        break;
      case 'leave':
        leaveRoom();
        break;
      case 'i':
        if (Number.isFinite(msg.s) && msg.d >= 0 && msg.d <= 4) sess.room?.input(sess.id, msg.s, msg.d | 0, !!msg.b, !!msg.a);
        break;
    }
  });
});

// Mantener viva la conexión (Render cierra sockets inactivos) y limpiar zombies.
setInterval(() => {
  for (const ws of wss.clients as Set<WebSocket & { alive?: boolean }>) {
    if (!ws.alive) {
      ws.terminate();
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
}, 25000);

server.listen(PORT, () => console.log(`CN Bomber escuchando en http://localhost:${PORT}`));
