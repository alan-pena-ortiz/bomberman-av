import { TICK_MS, WINS_TO_MATCH, MAX_PLAYERS, SNAPSHOT_EVERY, sec } from '../shared/constants.ts';
import { CHARACTERS, CHAR_IDS, getChar, isCharId, type CharId } from '../shared/characters.ts';
import { createGame, step, movePlayer, NO_INPUT, GIFT_KINDS, GIFTS_PER_ROUND, canGift } from '../shared/game.ts';
import { ITEM_NAMES, PU_HEART, W, H, SUDDEN_DEATH_TICK, NONE, UP, DOWN, LEFT, RIGHT, DX, DY, F_VOID } from '../shared/constants.ts';
import { randomMap } from '../shared/maps.ts';
import { startEvent, EVENT_KINDS } from '../shared/events.ts';
import type { MapEventKind } from '../shared/types.ts';
const DEBUG_EVENTS = (new URLSearchParams(location.search).get('ev') ?? '').split(',').filter((k): k is MapEventKind => (EVENT_KINDS as string[]).includes(k));
import { botInput, createBrain, BOT_LEVELS, DEFAULT_BOT_LEVEL, type Brain } from '../shared/bot.ts';
import { decodeState, type RoomMember, type ServerMsg, type WireState } from '../shared/protocol.ts';
import type { Entrant, GameEvent, GameState, Input, Player } from '../shared/types.ts';
import { Renderer } from './render.ts';
import { Controls } from './controls.ts';
import { Sfx } from './audio.ts';
import { Net } from './net.ts';
import { portrait } from './sprites.ts';
import type { World3D, World3DCtor } from './world3d.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('game');
const renderer = new Renderer(canvas);
const sfx = new Sfx();
const controls = new Controls(canvas, () => renderer.layout, () => sfx.unlock());
const net = new Net();

type Mode = 'home' | 'lobby' | 'game';
let mode: Mode = 'home';
let myChar: CharId = isCharId(localStorage.getItem('char')) ? (localStorage.getItem('char') as CharId) : 'finn';
let myId = 0;
let room: Extract<ServerMsg, { t: 'room' }> | null = null;

// ---------------------------------------------------------------- utilidades UI

function toast(msg: string, ms = 2600): void {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout((toast as unknown as { t: number }).t);
  (toast as unknown as { t: number }).t = window.setTimeout(() => el.classList.remove('show'), ms);
}

function show(screen: Mode): void {
  mode = screen;
  $('home').classList.toggle('hidden', screen !== 'home');
  $('lobby').classList.toggle('hidden', screen !== 'lobby');
  $('ingame').classList.toggle('hidden', screen !== 'game');
  controls.enabled = screen === 'game';
  controls.reset();
  document.body.classList.toggle('playing', screen === 'game');
}

interface Btn { label: string; cls?: string; onClick: () => void }
function overlay(title: string, body: HTMLElement | string, buttons: Btn[] = []): void {
  const box = $('overlay');
  box.innerHTML = '';
  const inner = document.createElement('div');
  inner.className = 'ov-box';
  const h = document.createElement('h2');
  h.textContent = title;
  inner.append(h);
  if (typeof body === 'string') {
    const p = document.createElement('p');
    p.textContent = body;
    inner.append(p);
  } else inner.append(body);
  if (buttons.length) {
    const row = document.createElement('div');
    row.className = 'actions';
    for (const b of buttons) {
      const el = document.createElement('button');
      el.className = 'btn ' + (b.cls ?? '');
      el.textContent = b.label;
      el.onclick = () => {
        sfx.click();
        b.onClick();
      };
      row.append(el);
    }
    inner.append(row);
  }
  box.append(inner);
  box.classList.remove('hidden');
}
const hideOverlay = () => $('overlay').classList.add('hidden');

function scoreboard(entries: { id: number; name: string; char: CharId }[], wins: Record<number, number>, highlight: number): HTMLElement {
  const ul = document.createElement('ul');
  ul.className = 'score';
  for (const e of entries) {
    const li = document.createElement('li');
    if (e.id === highlight) li.className = 'win';
    li.append(portrait(e.char, 32));
    const span = document.createElement('span');
    span.textContent = e.name;
    const stars = document.createElement('b');
    const w = wins[e.id] ?? 0;
    for (let i = 0; i < WINS_TO_MATCH; i++) {
      const st = document.createElement('i');
      st.textContent = '★';
      if (i >= w) st.className = 'off';
      stars.append(st);
    }
    li.append(span, stars);
    ul.append(li);
  }
  return ul;
}

function charGrid(container: HTMLElement, selected: CharId, taken: Set<CharId>, onPick: (c: CharId) => void): void {
  container.innerHTML = '';
  for (const c of CHARACTERS) {
    const b = document.createElement('button');
    b.className = 'char' + (c.id === selected ? ' sel' : '');
    b.disabled = taken.has(c.id) && c.id !== selected;
    b.style.setProperty('--c', c.color);
    b.append(portrait(c.id, 48));
    const n = document.createElement('span');
    n.textContent = c.name;
    b.append(n);
    b.onclick = () => {
      sfx.unlock();
      sfx.click();
      onPick(c.id);
    };
    container.append(b);
  }
}

function charInfo(el: HTMLElement, id: CharId): void {
  const c = getChar(id);
  el.innerHTML = '';
  const t = document.createElement('div');
  t.innerHTML = `<b></b> <small></small><p><i></i> — <span></span></p>`;
  t.querySelector('b')!.textContent = c.name;
  t.querySelector('small')!.textContent = c.show;
  t.querySelector('i')!.textContent = c.ability;
  t.querySelector('span')!.textContent = c.desc;
  el.append(t);
}

function playEvents(s: GameState): void {
  const events = s.events;
  const seen = new Set<string>();
  // panorama: lo que pasa a la izquierda del tablero suena a la izquierda
  const panX = (x: number) => ((x + 0.5) / W) * 1.4 - 0.7;
  const panId = (id: number) => {
    const p = s.players.find((o) => o.id === id);
    return p ? panX(p.x) : 0;
  };
  const booms = events.filter((e) => e.e === 'boom').length;
  for (const e of events) {
    if (seen.has(e.e)) continue;
    seen.add(e.e);
    switch (e.e) {
      case 'boom': sfx.boom(panX(e.x), booms >= 3); break;
      case 'place': sfx.place(panX(e.x)); break;
      case 'pick': sfx.pick(e.kind >= 6, panId(e.id)); break;
      case 'die': sfx.die(panId(e.id)); break;
      case 'ability': sfx.ability(panId(e.id)); break;
      case 'kick': sfx.kick(panX(e.x)); break;
      case 'shield': sfx.shield(panId(e.id)); break;
      case 'crush': sfx.crush(panX(e.x)); break;
      case 'respawn': sfx.respawn(); break;
      case 'event': sfx.alarm(); break;
      case 'warp': sfx.warp(panId(e.id)); break;
      case 'gift': onGift(e); break;
      case 'curse': sfx.curse(panId(e.id)); break;
      case 'evhit':
        if (e.kind === 'storm') sfx.zap();
        else if (e.kind === 'swap') sfx.warp();
        else if (e.kind === 'grow') sfx.grow();
        else if (e.kind === 'pinata') sfx.pinata();
        break;
    }
  }
}

// ---------------------------------------------------------------- sesiones

type Pos = { x: number; y: number };
type Snap = Pick<GameState, 'bombs' | 'players'>;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const near = (a: Pos, b: Pos) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < 1.5;

interface FrameView {
  prev: Snap | null;
  alpha: number;
  posOf: (p: Player) => Pos | null;
  ghostBombs?: Pos[];
}

interface Session {
  meId: number;
  curr: GameState | null;
  round: number;
  wins: Record<number, number>;
  update(input: Input): void;
  /** Lo necesario para dibujar este frame; tickAlpha = fracción transcurrida del tick actual. */
  view(now: number, tickAlpha: number): FrameView;
  quit(): void;
}

let session: Session | null = null;

const BOT_NAMES = ['Mojo Jojo', 'Rey Helado', 'Aku', 'Vilgax', 'Mandark', 'Él'];

class LocalSession implements Session {
  meId = 1;
  curr: GameState | null = null;
  round = 0;
  wins: Record<number, number> = {};
  private prev: Snap | null = null;
  private entrants: Entrant[];
  private brains = new Map<number, Brain>();
  private roundDone = false;
  private timer = 0;

  private lastMap: { theme: number; layout: number } | null = null;
  private dbgIdx = 0;
  private level: number;
  constructor(name: string, char: CharId, bots: number, level = DEFAULT_BOT_LEVEL) {
    this.level = level;
    this.entrants = [{ id: 1, name, char }];
    const free = CHAR_IDS.filter((c) => c !== char).sort(() => Math.random() - 0.5);
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    for (let i = 0; i < bots; i++) this.entrants.push({ id: i + 2, name: names[i], char: free[i] });
    this.startRound();
  }

  startRound(): void {
    this.round++;
    this.roundDone = false;
    this.lastMap = randomMap(this.lastMap);
    // ?theme=N&layout=N en la URL fijan el mapa (para probar)
    const q = new URLSearchParams(location.search);
    const fix = (k: string, v: number) => (q.has(k) ? Number(q.get(k)) : v);
    this.curr = createGame(this.entrants, (Math.random() * 2 ** 31) | 0, { theme: fix('theme', this.lastMap.theme), layout: fix('layout', this.lastMap.layout) });
    this.prev = null;
    this.brains.clear();
    for (const e of this.entrants.slice(1)) this.brains.set(e.id, createBrain((Math.random() * 1e9) | 0, this.level));
    hideOverlay();
  }

  update(input: Input): void {
    const s = this.curr;
    if (!s || s.phase === 'over') return;
    this.prev = { bombs: s.bombs.map((b) => ({ ...b })), players: s.players.map((p) => ({ ...p })) };
    // ?ev=storm,fog,... fuerza eventos seguidos (para probar)
    const dbg = DEBUG_EVENTS;
    if (dbg.length && !s.ev && s.tick > sec(2.5)) startEvent(s, dbg[this.dbgIdx++ % dbg.length]);
    const inputs: Record<number, Input> = { 1: input };
    for (const p of s.players) {
      const brain = this.brains.get(p.id);
      if (brain) inputs[p.id] = p.alive ? botInput(s, p, brain) : NO_INPUT;
    }
    step(s, inputs);
    playEvents(s);
    const phase = s.phase as GameState['phase']; // step() lo cambia: evitamos el estrechamiento de tipos
    if (phase === 'over' && !this.roundDone) {
      this.roundDone = true;
      this.roundOver(s.winner ?? -1);
    }
  }

  view(_now: number, tickAlpha: number): FrameView {
    const prev = new Map((this.prev?.players ?? []).map((p) => [p.id, p]));
    return {
      prev: this.prev,
      alpha: tickAlpha,
      posOf: (p) => {
        const q = prev.get(p.id);
        if (!q || !q.alive || !near(q, p)) return null;
        return { x: lerp(q.x, p.x, tickAlpha), y: lerp(q.y, p.y, tickAlpha) };
      },
    };
  }

  private roundOver(winner: number): void {
    if (winner > 0) this.wins[winner] = (this.wins[winner] ?? 0) + 1;
    const match = (this.wins[winner] ?? 0) >= WINS_TO_MATCH;
    const w = this.entrants.find((e) => e.id === winner);
    if (winner === this.meId) sfx.win();
    const title = w ? (match ? `🏆 ¡${w.name} gana la partida!` : `¡Gana ${w.name}!`) : '¡Empate!';
    const board = scoreboard(this.entrants, this.wins, winner);
    if (match) {
      overlay(title, board, [
        { label: 'Revancha', cls: 'primary', onClick: () => { this.wins = {}; this.round = 0; this.startRound(); } },
        { label: 'Menú', onClick: goHome },
      ]);
    } else {
      overlay(title, board);
      this.timer = window.setTimeout(() => {
        if (session === this) this.startRound();
      }, 2600);
    }
  }

  quit(): void {
    clearTimeout(this.timer);
  }
}

/** Diagnóstico de red; se ve en pantalla con ?debug=1 en la URL. */
export const netStats = { ping: 0, buffer: 0, underruns: 0, corrections: 0, corrDist: 0, frames: 0 };
(window as unknown as { netStats: typeof netStats }).netStats = netStats;

class OnlineSession implements Session {
  meId: number;
  curr: GameState | null = null;
  round = 0;
  wins: Record<number, number> = {};
  private prev: GameState | null = null;
  private currAt = 0;
  private buf: { tick: number; pos: Map<number, Pos> }[] = [];
  /** Retrasos recientes de llegada (ms locales − tick × TICK_MS) para medir el jitter. */
  private delays: { at: number; d: number }[] = [];
  /** Se dibuja a los demás en el tick (ahora − renderOffset) / TICK_MS; se ajusta suave. */
  private renderOffset: number | null = null;
  private targetOffset = 0;
  private lastView = 0;
  private sentAt = new Map<number, number>();
  private seq = 0;
  private pending: { seq: number; dir: number }[] = [];
  private pred: Player | null = null;
  private predPrev: Pos | null = null;
  private corr: Pos = { x: 0, y: 0 };
  private ghosts: (Pos & { until: number })[] = [];

  constructor(meId: number) {
    this.meId = meId;
  }

  newRound(r: number): void {
    this.round = r;
    this.curr = this.prev = null;
    this.buf = [];
    this.delays = [];
    this.renderOffset = null;
    this.sentAt.clear();
    this.pending = [];
    this.pred = this.predPrev = null;
    this.corr = { x: 0, y: 0 };
    this.ghosts = [];
  }

  onState(w: WireState): void {
    const s = decodeState(w);
    if (this.curr && s.tick <= this.curr.tick) return; // nunca retroceder a un snapshot viejo
    const now = performance.now();
    this.prev = this.curr;
    this.curr = s;
    this.currAt = now;
    playEvents(s);

    // Búfer adaptable: se mide cuánto varía la llegada de los snapshots en los últimos 3 s
    // (en Wi-Fi el iPhone los recibe en ráfagas) y se dibuja a los demás con el retraso justo
    // para que casi siempre haya un snapshot siguiente hacia el cual interpolar.
    this.delays.push({ at: now, d: now - s.tick * TICK_MS });
    while (this.delays.length > 1 && now - this.delays[0].at > 3000) this.delays.shift();
    const ds = this.delays.map((e) => e.d).sort((a, b) => a - b);
    const p95 = ds[Math.floor((ds.length - 1) * 0.95)];
    this.targetOffset = p95 + SNAPSHOT_EVERY * TICK_MS + 10;
    netStats.buffer = Math.round(this.targetOffset - ds[0]);
    this.buf.push({ tick: s.tick, pos: new Map(s.players.filter((p) => p.alive).map((p) => [p.id, { x: p.x, y: p.y }])) });
    if (this.buf.length > 40) this.buf.shift();

    // Reconciliar la predicción propia con lo que dice el servidor.
    const me = s.players.find((p) => p.id === this.meId);
    if (me && me.alive && s.phase === 'play') {
      const sent = this.sentAt.get(me.ack);
      if (sent !== undefined) netStats.ping = Math.round(netStats.ping ? netStats.ping * 0.8 + (now - sent) * 0.2 : now - sent);
      for (const k of this.sentAt.keys()) if (k <= me.ack) this.sentAt.delete(k);
      this.pending = this.pending.filter((i) => i.seq > me.ack);
      const p = { ...me };
      if (p.stun === 0) for (const i of this.pending) if (i.dir) movePlayer(s, p, i.dir, false);
      const old = this.pred;
      if (old && near(old, p)) {
        // el salto de la corrección se reparte en varios frames
        const err = Math.abs(old.x - p.x) + Math.abs(old.y - p.y);
        if (err > 0.01) {
          netStats.corrections++;
          netStats.corrDist += err;
        }
        this.corr.x += old.x - p.x;
        this.corr.y += old.y - p.y;
      } else this.corr = { x: 0, y: 0 };
      this.pred = p;
      this.predPrev = { x: p.x, y: p.y };
    } else {
      this.pred = this.predPrev = null;
      this.corr = { x: 0, y: 0 };
    }
    this.ghosts = this.ghosts.filter((g) => g.until > now && !s.bombs.some((b) => b.x === g.x && b.y === g.y));
  }

  update(input: Input): void {
    const s = this.curr;
    if (!s || s.phase !== 'play') return;
    this.seq++;
    net.send({ t: 'i', s: this.seq, d: input.dir, b: input.bomb ? 1 : 0, a: input.ability ? 1 : 0 });
    this.pending.push({ seq: this.seq, dir: input.dir });
    if (this.seq % 10 === 0) this.sentAt.set(this.seq, performance.now());
    if (this.pending.length > 120) this.pending.shift();
    const p = this.pred;
    if (!p) return;
    this.predPrev = { x: p.x, y: p.y };
    if (input.dir && p.stun === 0) movePlayer(s, p, input.dir, false);
    if (input.bomb) {
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      const mine = s.bombs.filter((b) => b.owner === p.id).length + this.ghosts.length;
      if (mine < p.bombs && !s.bombs.some((b) => b.x === x && b.y === y)) this.ghosts.push({ x, y, until: performance.now() + 500 });
    }
  }

  private interp(id: number, rt: number): Pos | null {
    const buf = this.buf;
    if (!buf.length) return null;
    let i = buf.length - 1;
    while (i > 0 && buf[i].tick > rt) i--;
    const a = buf[i];
    const b = buf[i + 1];
    const pa = a.pos.get(id);
    if (!b) {
      // Se acabó el búfer: seguimos un poco en la misma dirección (máx. 3 ticks) para no congelarlo.
      const z = buf[i - 1]?.pos.get(id);
      if (!pa || !z || !near(z, pa) || rt <= a.tick) return pa ?? null;
      if (z.x !== pa.x || z.y !== pa.y) netStats.underruns++;
      const k = Math.min(rt - a.tick, 3) / (a.tick - buf[i - 1].tick);
      return { x: pa.x + (pa.x - z.x) * k, y: pa.y + (pa.y - z.y) * k };
    }
    const pb = b.pos.get(id);
    if (!pa || !pb || !near(pa, pb)) return pb ?? pa ?? null;
    const t = Math.max(0, Math.min(1, (rt - a.tick) / (b.tick - a.tick)));
    return { x: lerp(pa.x, pb.x, t), y: lerp(pa.y, pb.y, t) };
  }

  view(now: number, tickAlpha: number): FrameView {
    const dt = Math.min(100, now - this.lastView);
    this.lastView = now;
    netStats.frames++;
    if (this.delays.length) {
      const t = this.targetOffset;
      if (this.renderOffset === null || Math.abs(t - this.renderOffset) > 300) this.renderOffset = t;
      // ajuste gradual (±6% de velocidad) para que nadie dé saltos al cambiar el búfer
      else this.renderOffset += Math.max(-0.06 * dt, Math.min(0.06 * dt, t - this.renderOffset));
    }
    const rt = this.renderOffset === null ? Infinity : (now - this.renderOffset) / TICK_MS;
    this.corr.x *= 0.8;
    this.corr.y *= 0.8;
    return {
      prev: this.prev,
      alpha: Math.min(1, (now - this.currAt) / (SNAPSHOT_EVERY * TICK_MS)),
      ghostBombs: this.ghosts,
      posOf: (p) => {
        if (p.id !== this.meId) return this.interp(p.id, rt);
        const q = this.pred;
        const pp = this.predPrev;
        if (!q || !pp) return null;
        return { x: lerp(pp.x, q.x, tickAlpha) + this.corr.x, y: lerp(pp.y, q.y, tickAlpha) + this.corr.y };
      },
    };
  }

  quit(): void {
    net.send({ t: 'leave' });
  }
}

/** Avisa a todos cuando alguien entra, sale, pierde la conexión o vuelve. */
function announceChanges(before: Extract<ServerMsg, { t: 'room' }>, after: Extract<ServerMsg, { t: 'room' }>): void {
  const prev = new Map(before.members.map((x) => [x.id, x]));
  const now = new Map(after.members.map((x) => [x.id, x]));
  const msgs: string[] = [];
  for (const [id, x] of prev) {
    if (x.bot || id === myId) continue;
    const y = now.get(id);
    if (!y) msgs.push(`👋 ${x.name} salió de la sala`);
    else if (x.online && !y.online) msgs.push(`📴 ${x.name} perdió la conexión…`);
    else if (!x.online && y.online) msgs.push(`✅ ${x.name} volvió`);
  }
  for (const [id, y] of now) if (!prev.has(id) && !y.bot && id !== myId) msgs.push(`🙌 ${y.name} se unió`);
  const oldHost = before.members.find((x) => x.host)?.id;
  const newHost = after.members.find((x) => x.host);
  if (newHost && oldHost !== undefined && newHost.id !== oldHost) {
    msgs.push(newHost.id === myId ? '👑 Ahora tú eres el anfitrión' : `👑 ${newHost.name} ahora es el anfitrión`);
  }
  if (msgs.length) toast(msgs.join(' · '), 3200);
}

// ---------------------------------------------------------------- reconexión
// iOS suspende Safari (y corta el WebSocket) al cambiar de app, p. ej. para mandar la invitación.
// El servidor guarda el lugar (10 min en el lobby, 2 en partida); aquí nos reconectamos solos y
// retomamos la sesión con el token. Si ya no existe, el servidor responde 'resumeFailed'.

const SAVE_KEY = 'cnb-session';
const RESUME_WINDOW_MS = 10 * 60_000; // igual que la gracia del lobby en el servidor
let myToken = '';
let resumeToken: string | null = null;
let reconnecting = false;

function saveSession(): void {
  if (myToken && room) localStorage.setItem(SAVE_KEY, JSON.stringify({ token: myToken, code: room.code, t: Date.now() }));
}
const clearSaved = () => localStorage.removeItem(SAVE_KEY);
const banner = (on: boolean) => $('reconnect').classList.toggle('hidden', !on);

async function reconnect(): Promise<void> {
  if (reconnecting || net.open || !myToken) return;
  reconnecting = true;
  banner(true);
  const deadline = Date.now() + RESUME_WINDOW_MS;
  while (Date.now() < deadline) {
    try {
      resumeToken = myToken;
      await net.connect();
      reconnecting = false;
      return; // el resto ocurre al recibir 'welcome'
    } catch {
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  reconnecting = false;
  resumeFailed('No se pudo reconectar con el servidor.');
}

function resumeFailed(msg: string): void {
  resumeToken = null;
  banner(false);
  clearSaved();
  if (room || session instanceof OnlineSession) {
    toast(msg);
    session = null;
    room = null;
    hideOverlay();
    show('home');
    renderHome();
  }
}

function goHome(): void {
  clearSaved();
  session?.quit();
  session = null;
  room = null;
  hideOverlay();
  show('home');
  renderHome();
}

// ---------------------------------------------------------------- pantallas

const nameInput = $<HTMLInputElement>('name');
const codeInput = $<HTMLInputElement>('code');
nameInput.value = localStorage.getItem('name') ?? '';
nameInput.addEventListener('input', () => localStorage.setItem('name', nameInput.value.trim()));
codeInput.addEventListener('input', () => (codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4)));

const myName = () => nameInput.value.trim().slice(0, 12) || 'Jugador';

function pickChar(c: CharId): void {
  myChar = c;
  localStorage.setItem('char', c);
  if (mode === 'lobby') net.send({ t: 'char', char: c });
  renderHome();
}

function renderHome(): void {
  charGrid($('chars'), myChar, new Set(), pickChar);
  charInfo($('char-info'), myChar);
}

function renderLobby(): void {
  if (!room) return;
  $('room-code').textContent = room.code;
  const me = room.members.find((m) => m.id === myId);
  const isHost = !!me?.host;
  if (me) myChar = me.char;
  const ul = $('room-players');
  ul.innerHTML = '';
  room.members.forEach((m: RoomMember) => {
    const li = document.createElement('li');
    li.append(portrait(m.char, 40));
    const n = document.createElement('span');
    n.textContent = m.name + (m.id === myId ? ' (tú)' : '');
    const tag = document.createElement('small');
    tag.textContent = (m.host ? '👑 ' : '') + (m.bot ? '🤖 bot · ' : '') + getChar(m.char).name + (m.online ? '' : ' · 📴 reconectando…');
    if (!m.online) li.classList.add('away');
    const col = document.createElement('div');
    col.append(n, tag);
    li.append(col);
    ul.append(li);
  });
  for (let i = room.members.length; i < MAX_PLAYERS; i++) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'Esperando jugador…';
    ul.append(li);
  }
  const taken = new Set(room.members.filter((m) => m.id !== myId).map((m) => m.char));
  charGrid($('lobby-chars'), myChar, taken, pickChar);
  charInfo($('lobby-char-info'), myChar);
  document.querySelectorAll<HTMLElement>('.host-only').forEach((el) => el.classList.toggle('hidden', !isHost));
  $('wait-host').classList.toggle('hidden', isHost);
  $<HTMLButtonElement>('btn-start').disabled = room.members.length < 2;
  $<HTMLButtonElement>('btn-addbot').disabled = room.members.length >= MAX_PLAYERS;
  $<HTMLButtonElement>('btn-rmbot').disabled = !room.members.some((m) => m.bot);
  const lvl = room.botLevel ?? DEFAULT_BOT_LEVEL;
  $<HTMLSelectElement>('lobby-botlevel').value = String(lvl);
  const hasBots = room.members.some((m) => m.bot);
  $('bot-level-info').textContent = hasBots || isHost ? `🤖 Dificultad de los bots: ${BOT_LEVELS[lvl]}` : '';
}

function enterGame(s: Session): void {
  session = s;
  hideOverlay();
  show('game');
}

async function online(action: () => void): Promise<void> {
  sfx.unlock();
  const btns = document.querySelectorAll<HTMLButtonElement>('#home button');
  btns.forEach((b) => (b.disabled = true));
  const slow = setTimeout(() => toast('Despertando el servidor… (puede tardar ~1 min la primera vez)', 8000), 2500);
  try {
    await net.connect();
    action();
  } catch {
    toast('No se pudo conectar al servidor 😕');
  } finally {
    clearTimeout(slow);
    btns.forEach((b) => (b.disabled = false));
    renderHome();
  }
}

net.onMsg = (m: ServerMsg) => {
  switch (m.t) {
    case 'welcome':
      if (resumeToken && m.token !== resumeToken) {
        net.send({ t: 'resume', token: resumeToken });
        break;
      }
      resumeToken = null;
      banner(false);
      myId = m.you;
      myToken = m.token;
      if (session instanceof OnlineSession) session.meId = myId;
      saveSession();
      break;
    case 'resumeFailed':
      resumeFailed('La sala ya no existe.');
      break;
    case 'error':
      toast(m.msg);
      break;
    case 'room': {
      const wasPlaying = mode === 'game';
      if (room && room.code === m.code) announceChanges(room, m);
      room = m;
      saveSession();
      if (m.status === 'lobby') {
        if (wasPlaying) {
          session = null;
          hideOverlay();
        }
        if (mode !== 'lobby') {
          show('lobby');
          history.replaceState(null, '', '?sala=' + m.code);
        }
        renderLobby();
      }
      break;
    }
    case 'round': {
      let s = session instanceof OnlineSession ? session : null;
      if (!s) {
        s = new OnlineSession(myId);
        enterGame(s);
      }
      s.newRound(m.round);
      hideOverlay();
      break;
    }
    case 'state':
      if (session instanceof OnlineSession) session.onState(m.s);
      break;
    case 'roundOver': {
      if (!(session instanceof OnlineSession) || !room) break;
      session.wins = m.wins;
      const w = room.members.find((x) => x.id === m.winner);
      if (m.winner === myId) sfx.win();
      const title = w ? (m.match ? `🏆 ¡${w.name} gana la partida!` : `¡Gana ${w.name}!`) : '¡Empate!';
      const box = document.createElement('div');
      box.append(scoreboard(room.members, m.wins, m.winner));
      const p = document.createElement('p');
      p.className = 'tip';
      p.textContent = m.match ? 'Volviendo a la sala…' : 'Siguiente ronda…';
      box.append(p);
      overlay(title, box);
      break;
    }
  }
};

net.onClose = () => {
  if (room || session instanceof OnlineSession) void reconnect();
};
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && (room || session instanceof OnlineSession) && !net.open) void reconnect();
});

$('btn-local').onclick = () => {
  sfx.unlock();
  sfx.click();
  const bots = Number($<HTMLSelectElement>('bots').value) || 3;
  const level = Number($<HTMLSelectElement>('botlevel').value);
  enterGame(new LocalSession(myName(), myChar, bots, Number.isFinite(level) ? level : DEFAULT_BOT_LEVEL));
};
$('btn-create').onclick = () =>
  online(() => {
    net.send({ t: 'create', name: myName(), char: myChar });
    net.send({ t: 'botLevel', level: Number(botLevelSel.value) }); // la dificultad que tenías elegida
  });
$('btn-join').onclick = () => {
  const code = codeInput.value.trim();
  if (code.length !== 4) {
    toast('Escribe el código de 4 letras.');
    codeInput.focus();
    return;
  }
  online(() => net.send({ t: 'join', code, name: myName(), char: myChar }));
};
codeInput.addEventListener('keydown', (e) => e.key === 'Enter' && $('btn-join').click());
$('btn-addbot').onclick = () => net.send({ t: 'addBot' });
$('btn-rmbot').onclick = () => net.send({ t: 'removeBot' });
const botLevelSel = $<HTMLSelectElement>('botlevel');
botLevelSel.value = localStorage.getItem('botLevel') ?? String(DEFAULT_BOT_LEVEL);
botLevelSel.onchange = () => localStorage.setItem('botLevel', botLevelSel.value);
$<HTMLSelectElement>('lobby-botlevel').onchange = (e) => {
  const v = (e.target as HTMLSelectElement).value;
  localStorage.setItem('botLevel', v);
  botLevelSel.value = v;
  net.send({ t: 'botLevel', level: Number(v) });
};
$('btn-start').onclick = () => {
  sfx.unlock();
  net.send({ t: 'start' });
};
$('btn-leave').onclick = () => {
  net.send({ t: 'leave' });
  history.replaceState(null, '', location.pathname);
  goHome();
};
$('btn-share').onclick = async () => {
  if (!room) return;
  const url = `${location.origin}${location.pathname}?sala=${room.code}`;
  const text = `¡Juega CN Bomber conmigo! Sala ${room.code}`;
  try {
    if (navigator.share) await navigator.share({ title: 'CN Bomber', text, url });
    else {
      await navigator.clipboard.writeText(`${text}: ${url}`);
      toast('Link copiado 📋');
    }
  } catch {
    /* cancelado */
  }
};
$('btn-quit').onclick = () => {
  const msg = session instanceof OnlineSession ? '¿Salir de la sala?' : '¿Salir al menú?';
  if (confirm(msg)) {
    if (session instanceof OnlineSession) history.replaceState(null, '', location.pathname);
    goHome();
  }
};
const muteBtn = $('btn-mute');
const syncMute = () => (muteBtn.textContent = sfx.muted ? '🔇' : '🔊');
muteBtn.onclick = () => {
  sfx.toggle();
  syncMute();
};
syncMute();

// ---------------------------------------------------------------- modo 3D (se descarga solo si se activa)

let ctor3d: Promise<World3DCtor> | null = null;
let world3d: World3D | null = null;
function load3d(): Promise<World3DCtor> {
  ctor3d ??= new Promise<World3DCtor>((resolve, reject) => {
    const v = ($<HTMLScriptElement>('game-js')?.src ?? '').split('v=')[1] ?? '';
    const sc = document.createElement('script');
    sc.src = 'r3d.js?v=' + v;
    sc.onload = () => {
      const C = (window as unknown as { CNB3D?: World3DCtor }).CNB3D;
      if (C) resolve(C);
      else reject(new Error('3D no disponible'));
    };
    sc.onerror = () => {
      ctor3d = null;
      reject(new Error('no se pudo descargar el 3D'));
    };
    document.head.append(sc);
  });
  return ctor3d;
}
type ViewMode = '2d' | '3d' | 'fp';
const viewMode = (): ViewMode => {
  const m = localStorage.getItem('view');
  if (m === '2d' || m === '3d' || m === 'fp') return m;
  return localStorage.getItem('mode3d') === '1' ? '3d' : '2d'; // ajuste guardado de versiones anteriores
};
const VIEW_LABEL: Record<ViewMode, string> = { '2d': '🟦 Vista: 2D', '3d': '🧊 Vista: 3D', fp: '🎯 Vista: 1ª persona' };
const NEXT_VIEW: Record<ViewMode, ViewMode> = { '2d': '3d', '3d': 'fp', fp: '2d' };
const SHORT: Record<ViewMode, string> = { '2d': '2D', '3d': '3D', fp: '1P' };
function syncView(): void {
  const m = viewMode();
  $('btn-3d').textContent = VIEW_LABEL[m];
  $('btn-3d-game').textContent = SHORT[NEXT_VIEW[m]]; // el botón dice a qué vista cambias
}
async function setView(m: ViewMode): Promise<void> {
  localStorage.setItem('view', m);
  localStorage.setItem('mode3d', m === '2d' ? '0' : '1');
  syncView();
  fpc.alive = false; // al entrar a primera persona, mira hacia el centro
  if (m === '2d') {
    renderer.attach3d(null, null);
    return;
  }
  try {
    if (!world3d) {
      const C = await load3d();
      world3d = new C($<HTMLCanvasElement>('game3d'));
    }
    if (viewMode() !== m) return;
    world3d.fp = m === 'fp';
    if (!renderer.is3d) renderer.attach3d(world3d, null); // el 3D pinta su propio fondo
    if (m === 'fp') toast('🎯 Primera persona: ⬆️ avanzar · ⬇️ retroceder · ⬅️ ➡️ girar', 4200);
  } catch {
    localStorage.setItem('view', '2d');
    localStorage.setItem('mode3d', '0');
    syncView();
    toast('No se pudo activar el 3D en este dispositivo 😕');
  }
}
$('btn-3d').onclick = () => {
  sfx.click();
  void setView(NEXT_VIEW[viewMode()]);
};
$('btn-3d-game').onclick = () => void setView(NEXT_VIEW[viewMode()]);

// --- Controles de primera persona: el joystick es relativo a donde miras ---
const TURN_L: Record<number, number> = { [UP]: LEFT, [LEFT]: DOWN, [DOWN]: RIGHT, [RIGHT]: UP };
const TURN_R: Record<number, number> = { [UP]: RIGHT, [RIGHT]: DOWN, [DOWN]: LEFT, [LEFT]: UP };
const OPP: Record<number, number> = { [UP]: DOWN, [DOWN]: UP, [LEFT]: RIGHT, [RIGHT]: LEFT };
const fpc = { face: UP, yaw: 0, last: NONE, repeatAt: 0, tick: -1, alive: false };
/** Al aparecer: mirar hacia un pasillo libre, de preferencia hacia el centro del mapa. */
function fpStartFace(s: GameState, p: Player): number {
  let best = UP;
  let bestScore = -Infinity;
  for (const d of [UP, DOWN, LEFT, RIGHT]) {
    const nx = Math.round(p.x) + DX[d];
    const ny = Math.round(p.y) + DY[d];
    const i = ny * W + nx;
    const free = nx >= 0 && ny >= 0 && nx < W && ny < H && s.grid[i] === 0 && s.floor?.[i] !== F_VOID;
    const score = (free ? 100 : 0) + DX[d] * (W / 2 - p.x) + DY[d] * (H / 2 - p.y);
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}
function fpInput(inp: Input): Input {
  const w3 = world3d;
  if (!w3 || !w3.fp || !renderer.is3d || !session) return inp;
  const s = session.curr;
  const me = s?.players.find((p) => p.id === session!.meId);
  if (!s || !me || !me.alive) {
    fpc.alive = false;
    fpc.last = NONE;
    return inp;
  }
  if (!fpc.alive || s.tick < fpc.tick) {
    // ronda nueva o reaparecí
    fpc.face = fpStartFace(s, me);
    fpc.yaw = { [UP]: 0, [LEFT]: Math.PI / 2, [DOWN]: Math.PI, [RIGHT]: -Math.PI / 2 }[fpc.face] ?? 0;
  }
  fpc.alive = true;
  fpc.tick = s.tick;
  const rel = inp.dir;
  const now = performance.now();
  let dir = NONE;
  if (rel === LEFT || rel === RIGHT) {
    // girar 90°; si mantienes, sigue girando
    if (fpc.last !== rel || now >= fpc.repeatAt) {
      fpc.repeatAt = now + (fpc.last === rel ? 330 : 460);
      fpc.face = rel === LEFT ? TURN_L[fpc.face] : TURN_R[fpc.face];
      fpc.yaw += rel === LEFT ? Math.PI / 2 : -Math.PI / 2;
    }
  } else if (rel === UP) dir = fpc.face;
  else if (rel === DOWN) dir = OPP[fpc.face];
  fpc.last = rel;
  w3.fpYaw = fpc.yaw;
  return { ...inp, dir };
}
const syncMusic = () => ($('btn-music').textContent = `🎵 Música: ${sfx.musicOn ? 'Sí' : 'No'}`);
$('btn-music').onclick = () => {
  sfx.unlock();
  sfx.toggleMusic();
  syncMusic();
  sfx.click();
};
syncMusic();
syncView();
if (viewMode() !== '2d') void setView(viewMode());

// Cualquier toque revive el audio (iOS lo suspende al silenciar, cambiar de app, etc.).
for (const ev of ['touchend', 'pointerup', 'keydown']) document.addEventListener(ev, () => sfx.unlock(), { capture: true, passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) sfx.wake(); });

// ---------------------------------------------------------------- bucle principal

let acc = 0;
let last = performance.now();

if (new URLSearchParams(location.search).has('debug')) {
  (window as unknown as { cnbDbg: () => unknown }).cnbDbg = () => {
    const me = session?.curr?.players.find((p) => p.id === session!.meId);
    return { me: me && { x: me.x, y: me.y, facing: me.facing, alive: me.alive }, fpc: { ...fpc }, bombs: session?.curr?.bombs.map((b) => [b.x, b.y]) };
  };
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:4px;z-index:99;font:600 11px/1.3 ui-monospace,monospace;color:#fff;background:rgba(0,0,0,.65);padding:3px 8px;border-radius:6px;pointer-events:none';
  document.body.append(el);
  let lastFrames = 0;
  setInterval(() => {
    const fps = netStats.frames - lastFrames;
    lastFrames = netStats.frames;
    el.textContent = `ping ${netStats.ping} ms · búfer ${netStats.buffer} ms · huecos ${netStats.underruns} · correc ${netStats.corrections} · fps ${fps}`;
  }, 1000);
}
// ---------------------------------------------------------------- regalos de los eliminados

let giftTo = 0;
let giftKey = '';
function onGift(e: Extract<GameEvent, { e: 'gift' }>): void {
  sfx.gift();
  const name = (id: number) => room?.members.find((m) => m.id === id)?.name ?? '¿?';
  const what = ITEM_NAMES[e.kind] ?? 'algo';
  if (e.to === myId) toast(`🎁 ${name(e.from)} te regaló ${what}`);
  else toast(`🎁 ${name(e.from)} le regaló ${what} a ${name(e.to)}`);
}

function updateGift(s: GameState | null): void {
  const panel = $('gift');
  const me = s?.players.find((p) => p.id === myId);
  const humans = new Set(room?.members.filter((m) => !m.bot).map((m) => m.id) ?? []);
  const targets = s && me && !me.alive && me.lives <= 0 ? s.players.filter((p) => p.alive && p.id !== myId && humans.has(p.id)) : [];
  const show = !!s && !!me && session instanceof OnlineSession && s.phase === 'play' && targets.length > 0 && me.gifts < GIFTS_PER_ROUND;
  if (!show) {
    if (giftKey !== 'off') { panel.classList.add('hidden'); document.body.classList.remove('gifting'); giftKey = 'off'; }
    return;
  }
  if (!targets.some((p) => p.id === giftTo)) giftTo = targets[0].id;
  const ready = canGift(s!, me!);
  const wait = Math.ceil(Math.max(0, me!.giftAt - s!.tick) / sec(1));
  const key = [targets.map((p) => p.id).join(','), giftTo, me!.gifts, ready, wait, me!.gaveHeart].join('|');
  if (key === giftKey) return;
  giftKey = key;
  panel.classList.remove('hidden');
  document.body.classList.add('gifting');
  const left = GIFTS_PER_ROUND - me!.gifts;
  const who = targets.length === 1 ? targets[0].name : 'un amigo';
  $('gift-msg').textContent = ready ? `Regálale algo a ${who} (${left})` : `Siguiente regalo en ${wait} s (${left})`;
  const to = $('gift-to');
  to.innerHTML = '';
  to.classList.toggle('hidden', targets.length < 2);
  for (const p of targets) {
    const b = document.createElement('button');
    b.textContent = p.name;
    b.className = p.id === giftTo ? 'sel' : '';
    b.onclick = () => { giftTo = p.id; giftKey = ''; sfx.click(); };
    to.append(b);
  }
  const kinds = $('gift-kinds');
  kinds.innerHTML = '';
  for (const k of GIFT_KINDS) {
    const b = document.createElement('button');
    b.textContent = ITEM_NAMES[k].replace('+1 ', '+').replace('+velocidad', 'veloz').replace('Habilidad lista', 'Poder');
    b.disabled = !ready || (k === PU_HEART && me!.gaveHeart);
    b.onclick = () => {
      net.send({ t: 'gift', to: giftTo, kind: k });
      giftKey = '';
      b.disabled = true;
    };
    kinds.append(b);
  }
}

function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = now - last;
  last = now;
  if (mode === 'game' && session) {
    acc = Math.min(acc + dt, 250);
    while (acc >= TICK_MS) {
      acc -= TICK_MS;
      session.update(fpInput(controls.sample()));
    }
    const s = session.curr;
    updateGift(s);
    sfx.music(s && s.phase === 'play' ? (s.tick >= SUDDEN_DEATH_TICK ? 2 : s.ev ? 1 : 0) : null);
    if (s) {
      const fv = session.view(now, acc / TICK_MS);
      renderer.draw({
        s,
        prev: fv.prev,
        alpha: fv.alpha,
        posOf: fv.posOf,
        ghostBombs: fv.ghostBombs,
        meId: session.meId,
        wins: session.wins,
        round: session.round,
        controls: controls.view,
        now,
      });
      return;
    }
  }
  updateGift(null);
  sfx.music(null);
  renderer.backdrop(now);
}
requestAnimationFrame(frame);

addEventListener('resize', () => renderer.resize());
addEventListener('orientationchange', () => setTimeout(() => renderer.resize(), 200));
document.addEventListener('touchmove', (e) => mode === 'game' && e.preventDefault(), { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

// ---------------------------------------------------------------- arranque

const params = new URLSearchParams(location.search);
const sala = params.get('sala');
if (sala) {
  codeInput.value = sala.toUpperCase().slice(0, 4);
  toast(`Invitación a la sala ${codeInput.value}: elige personaje y toca "Unirse".`, 5000);
}

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = (navigator as unknown as { standalone?: boolean }).standalone || matchMedia('(display-mode: standalone)').matches;
if (isIOS && !standalone) $('install-tip').classList.remove('hidden');

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

show('home');
renderHome();
// Despertar el servidor desde ya (si estaba dormido), para que crear/unirse a una sala sea rápido.
void net.wake().catch(() => {});

// Si iOS recargó la página mientras estabas en otra app, retomamos la sala.
try {
  const saved = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null') as { token: string; code: string; t: number } | null;
  if (saved && Date.now() - saved.t < RESUME_WINDOW_MS) {
    myToken = saved.token;
    room = { t: 'room', code: saved.code, status: 'lobby', members: [], matchWinner: null, botLevel: DEFAULT_BOT_LEVEL };
    void reconnect();
  } else clearSaved();
} catch {
  clearSaved();
}
