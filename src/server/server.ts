import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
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
    res.writeHead(200, { 'content-type': 'text/plain' });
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
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('404');
      return;
    }
    const ext = path.extname(file);
    const noCache = ext === '.html' || file.endsWith('sw.js') || ext === '.webmanifest';
    res.writeHead(200, {
      'content-type': TYPES[ext] ?? 'application/octet-stream',
      'cache-control': noCache ? 'no-cache' : 'public, max-age=3600',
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
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

wss.on('connection', (ws: WebSocket & { alive?: boolean }) => {
  const id = nextId++;
  let room: Room | null = null;
  ws.alive = true;
  const send = (data: string) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(data);
  };
  const reply = (msg: ServerMsg) => send(JSON.stringify(msg));
  const leave = () => {
    room?.remove(id);
    room = null;
  };
  reply({ t: 'welcome', you: id });

  ws.on('pong', () => (ws.alive = true));
  ws.on('close', leave);
  ws.on('message', (raw) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'create': {
        leave();
        const code = newCode();
        const r = new Room(code, () => rooms.delete(code));
        rooms.set(code, r);
        room = r;
        r.addHuman(id, cleanName(msg.name), isCharId(msg.char) ? msg.char : 'finn', send);
        break;
      }
      case 'join': {
        const code = String(msg.code ?? '').toUpperCase().trim();
        const r = rooms.get(code);
        if (!r) return reply({ t: 'error', msg: `No existe la sala ${code}.` });
        if (room !== r) leave();
        const err = r.addHuman(id, cleanName(msg.name), isCharId(msg.char) ? (msg.char as CharId) : 'finn', send);
        if (err) return reply({ t: 'error', msg: err });
        room = r;
        break;
      }
      case 'char':
        if (isCharId(msg.char)) room?.setChar(id, msg.char);
        break;
      case 'addBot':
        room?.addBot(id);
        break;
      case 'removeBot':
        room?.removeBot(id);
        break;
      case 'start':
        room?.start(id);
        break;
      case 'leave':
        leave();
        break;
      case 'i':
        if (Number.isFinite(msg.s) && msg.d >= 0 && msg.d <= 4) room?.input(id, msg.s, msg.d | 0, !!msg.b, !!msg.a);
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
