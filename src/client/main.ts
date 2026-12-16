import { TICK_MS, WINS_TO_MATCH, MAX_PLAYERS } from '../shared/constants.ts';
import { CHARACTERS, CHAR_IDS, getChar, isCharId, type CharId } from '../shared/characters.ts';
import { createGame, step, movePlayer, NO_INPUT } from '../shared/game.ts';
import { botInput, createBrain, type Brain } from '../shared/bot.ts';
import { decodeState, type RoomMember, type ServerMsg, type WireState } from '../shared/protocol.ts';
import type { Entrant, GameEvent, GameState, Input, Player } from '../shared/types.ts';
import { Renderer } from './render.ts';
import { Controls } from './controls.ts';
import { Sfx } from './audio.ts';
import { Net } from './net.ts';
import { portrait } from './sprites.ts';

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

function playEvents(events: GameEvent[]): void {
  const seen = new Set<string>();
  for (const e of events) {
    if (seen.has(e.e)) continue;
    seen.add(e.e);
    switch (e.e) {
      case 'boom': sfx.boom(); break;
      case 'place': sfx.place(); break;
      case 'pick': sfx.pick(); break;
      case 'die': sfx.die(); break;
      case 'ability': sfx.ability(); break;
      case 'kick': sfx.kick(); break;
      case 'shield': sfx.shield(); break;
      case 'crush': sfx.crush(); break;
      case 'respawn': sfx.respawn(); break;
    }
  }
}

// ---------------------------------------------------------------- sesiones

interface Session {
  meId: number;
  curr: GameState | null;
  prev: GameState | null;
  currAt: number;
  round: number;
  wins: Record<number, number>;
  update(input: Input): void;
  mePos(): { x: number; y: number } | null;
  quit(): void;
}

let session: Session | null = null;

const BOT_NAMES = ['Mojo Jojo', 'Rey Helado', 'Aku', 'Vilgax', 'Mandark', 'Él'];

class LocalSession implements Session {
  meId = 1;
  curr: GameState | null = null;
  prev: GameState | null = null;
  currAt = 0;
  round = 0;
  wins: Record<number, number> = {};
  private entrants: Entrant[];
  private brains = new Map<number, Brain>();
  private roundDone = false;
  private timer = 0;

  constructor(name: string, char: CharId, bots: number) {
    this.entrants = [{ id: 1, name, char }];
    const free = CHAR_IDS.filter((c) => c !== char).sort(() => Math.random() - 0.5);
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    for (let i = 0; i < bots; i++) this.entrants.push({ id: i + 2, name: names[i], char: free[i] });
    this.startRound();
  }

  startRound(): void {
    this.round++;
    this.roundDone = false;
    this.curr = createGame(this.entrants, (Math.random() * 2 ** 31) | 0);
    this.prev = null;
    this.brains.clear();
    for (const e of this.entrants.slice(1)) this.brains.set(e.id, createBrain((Math.random() * 1e9) | 0));
    hideOverlay();
  }

  update(input: Input): void {
    const s = this.curr;
    if (!s || s.phase === 'over') return;
    this.prev = structuredClone(s);
    const inputs: Record<number, Input> = { 1: input };
    for (const p of s.players) {
      const brain = this.brains.get(p.id);
      if (brain) inputs[p.id] = p.alive ? botInput(s, p, brain) : NO_INPUT;
    }
    step(s, inputs);
    this.currAt = performance.now();
    playEvents(s.events);
    const phase = s.phase as GameState['phase']; // step() lo cambia: evitamos el estrechamiento de tipos
    if (phase === 'over' && !this.roundDone) {
      this.roundDone = true;
      this.roundOver(s.winner ?? -1);
    }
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

  mePos(): null {
    return null;
  }

  quit(): void {
    clearTimeout(this.timer);
  }
}

class OnlineSession implements Session {
  meId: number;
  curr: GameState | null = null;
  prev: GameState | null = null;
  currAt = 0;
  round = 0;
  wins: Record<number, number> = {};
  private seq = 0;
  private pending: { seq: number; dir: number }[] = [];
  private pred: Player | null = null;
  private disp: { x: number; y: number } | null = null;

  constructor(meId: number) {
    this.meId = meId;
  }

  newRound(r: number): void {
    this.round = r;
    this.curr = this.prev = null;
    this.pending = [];
    this.pred = null;
    this.disp = null;
  }

  onState(w: WireState): void {
    const s = decodeState(w);
    this.prev = this.curr;
    this.curr = s;
    this.currAt = performance.now();
    playEvents(s.events);
    const me = s.players.find((p) => p.id === this.meId);
    if (me && me.alive && s.phase === 'play') {
      this.pending = this.pending.filter((i) => i.seq > me.ack);
      const p = { ...me };
      if (p.stun === 0) for (const i of this.pending) if (i.dir) movePlayer(s, p, i.dir, false);
      this.pred = p;
    } else this.pred = null;
  }

  update(input: Input): void {
    const s = this.curr;
    if (!s || s.phase !== 'play') return;
    this.seq++;
    net.send({ t: 'i', s: this.seq, d: input.dir, b: input.bomb ? 1 : 0, a: input.ability ? 1 : 0 });
    this.pending.push({ seq: this.seq, dir: input.dir });
    if (this.pending.length > 40) this.pending.shift();
    if (this.pred && input.dir && this.pred.stun === 0) movePlayer(s, this.pred, input.dir, false);
  }

  mePos(): { x: number; y: number } | null {
    const p = this.pred;
    if (!p) return (this.disp = null);
    if (!this.disp || Math.hypot(this.disp.x - p.x, this.disp.y - p.y) > 1.2) this.disp = { x: p.x, y: p.y };
    else {
      this.disp.x += (p.x - this.disp.x) * 0.45;
      this.disp.y += (p.y - this.disp.y) * 0.45;
    }
    return this.disp;
  }

  quit(): void {
    net.send({ t: 'leave' });
  }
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
  enterGame(new LocalSession(myName(), myChar, bots));
};
$('btn-create').onclick = () => online(() => net.send({ t: 'create', name: myName(), char: myChar }));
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
  sfx.unlock();
  sfx.toggle();
  syncMute();
};
syncMute();

// ---------------------------------------------------------------- bucle principal

let acc = 0;
let last = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = now - last;
  last = now;
  if (mode === 'game' && session) {
    acc = Math.min(acc + dt, 250);
    while (acc >= TICK_MS) {
      acc -= TICK_MS;
      session.update(controls.sample());
    }
    const s = session.curr;
    if (s) {
      renderer.draw({
        s,
        prev: session.prev,
        alpha: Math.min(1, (now - session.currAt) / TICK_MS),
        meId: session.meId,
        mePos: session.mePos(),
        wins: session.wins,
        round: session.round,
        controls: controls.view,
        now,
      });
      return;
    }
  }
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

// Si iOS recargó la página mientras estabas en otra app, retomamos la sala.
try {
  const saved = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null') as { token: string; code: string; t: number } | null;
  if (saved && Date.now() - saved.t < RESUME_WINDOW_MS) {
    myToken = saved.token;
    room = { t: 'room', code: saved.code, status: 'lobby', members: [], matchWinner: null };
    void reconnect();
  } else clearSaved();
} catch {
  clearSaved();
}
