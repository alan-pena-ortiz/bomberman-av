import { TICK_MS, MAX_PLAYERS, WINS_TO_MATCH, NONE, SNAPSHOT_EVERY } from '../shared/constants.ts';
import { CHAR_IDS, type CharId } from '../shared/characters.ts';
import { createGame, giveGift, movePlayer, step } from '../shared/game.ts';
import { randomMap } from '../shared/maps.ts';
import { effDir } from '../shared/events.ts';
import { botInput, createBrain, DEFAULT_BOT_LEVEL, type Brain } from '../shared/bot.ts';
import { encodeState, type RoomMember, type ServerMsg } from '../shared/protocol.ts';
import type { GameEvent, GameState, Input } from '../shared/types.ts';

/**
 * Entradas de cada jugador: se aplican todas, una por tick y en orden, igual que las aplica
 * la predicción del cliente; así el servidor termina exactamente donde el cliente predijo.
 * Se deja un pequeño colchón (TARGET_QUEUE) para absorber el jitter de la red; si se junta
 * más, se aplica una entrada extra por tick hasta alcanzarlo. Solo se descartan si el
 * atraso pasa de MAX_QUEUE (medio segundo).
 */
const TARGET_QUEUE = 2;
const MAX_QUEUE = 30;

interface QueuedInput { seq: number; dir: number; bomb: boolean; ability: boolean }

export interface Member {
  id: number;
  name: string;
  char: CharId;
  bot: boolean;
  wins: number;
  send: ((msg: string) => void) | null;
  queue: QueuedInput[];
  lastDir: number;
  ack: number;
  brain: Brain | null;
  online: boolean;
}

const BOT_NAMES = ['Mojo Jojo', 'Rey Helado', 'Aku', 'Él', 'Vilgax', 'Mandark', 'Jasper', 'Darwin?'];

export class Room {
  code: string;
  members: Member[] = [];
  hostId = 0;
  status: 'lobby' | 'playing' = 'lobby';
  game: GameState | null = null;
  round = 0;
  /** Tema de la primera ronda; cada ronda pasa al siguiente para que el mapa cambie. */
  private lastMap: { theme: number; layout: number } | null = null;
  matchWinner: number | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTime = 0;
  private acc = 0;
  private events: GameEvent[] = [];
  private pending: ReturnType<typeof setTimeout> | null = null;
  private roundDone = false;
  private nextBotId = -1;
  botLevel = DEFAULT_BOT_LEVEL;
  private onEmpty: () => void;

  constructor(code: string, onEmpty: () => void) {
    this.code = code;
    this.onEmpty = onEmpty;
  }

  get humans(): Member[] {
    return this.members.filter((m) => !m.bot);
  }

  freeChar(preferred: CharId): CharId {
    const taken = new Set(this.members.map((m) => m.char));
    if (!taken.has(preferred)) return preferred;
    return CHAR_IDS.find((c) => !taken.has(c)) ?? preferred;
  }

  addHuman(id: number, name: string, char: CharId, send: (msg: string) => void): string | null {
    if (this.status !== 'lobby') return 'La partida ya empezó. Espera a que termine.';
    if (this.members.length >= MAX_PLAYERS) {
      const bot = [...this.members].reverse().find((m) => m.bot);
      if (!bot) return 'La sala está llena.';
      this.members.splice(this.members.indexOf(bot), 1);
    }
    this.members.push({ id, name, char: this.freeChar(char), bot: false, wins: 0, send, queue: [], lastDir: NONE, ack: 0, brain: null, online: true });
    if (!this.hostId) this.hostId = id;
    this.broadcastRoom();
    return null;
  }

  remove(id: number): void {
    const m = this.members.find((m) => m.id === id);
    if (!m) return;
    this.members.splice(this.members.indexOf(m), 1);
    const p = this.game?.players.find((p) => p.id === id);
    if (p) {
      // quien sale queda fuera de la ronda (sin vidas) para que la ronda pueda terminar
      if (p.alive) { p.alive = false; p.deadAt = this.game!.tick; }
      p.lives = 0;
      p.respawnAt = -1;
    }
    if (this.hostId === id) this.hostId = this.humans[0]?.id ?? 0;
    if (!this.humans.length) {
      this.stop();
      this.onEmpty();
      return;
    }
    this.broadcastRoom();
  }

  /** Conexión perdida (p. ej. iOS suspendió Safari): se conserva el lugar hasta que expire la gracia. */
  disconnect(id: number): void {
    const m = this.members.find((m) => m.id === id);
    if (!m || m.bot) return;
    m.send = null;
    m.online = false;
    m.queue = [];
    m.lastDir = NONE;
    this.broadcastRoom();
  }

  reconnect(id: number, send: (msg: string) => void): boolean {
    const m = this.members.find((m) => m.id === id);
    if (!m || m.bot) return false;
    m.send = send;
    m.online = true;
    m.queue = [];
    this.broadcastRoom();
    if (this.status === 'playing' && this.game) send(JSON.stringify({ t: 'round', round: this.round } satisfies ServerMsg));
    return true;
  }

  setChar(id: number, char: CharId): void {
    if (this.status !== 'lobby') return;
    const m = this.members.find((m) => m.id === id);
    if (!m || this.members.some((o) => o.id !== id && o.char === char)) return;
    m.char = char;
    this.broadcastRoom();
  }

  addBot(by: number): void {
    if (by !== this.hostId || this.status !== 'lobby' || this.members.length >= MAX_PLAYERS) return;
    const id = this.nextBotId--;
    const taken = new Set(this.members.map((m) => m.char));
    const free = CHAR_IDS.filter((c) => !taken.has(c));
    const char = free[Math.floor(Math.random() * free.length)] ?? 'finn';
    const usedNames = new Set(this.members.map((m) => m.name));
    const name = BOT_NAMES.find((n) => !usedNames.has(n)) ?? 'Bot';
    this.members.push({ id, name, char, bot: true, wins: 0, send: null, queue: [], lastDir: NONE, ack: 0, brain: createBrain(Math.random() * 1e9, this.botLevel), online: true });
    this.broadcastRoom();
  }

  removeBot(by: number): void {
    if (by !== this.hostId || this.status !== 'lobby') return;
    const bot = [...this.members].reverse().find((m) => m.bot);
    if (bot) this.members.splice(this.members.indexOf(bot), 1);
    this.broadcastRoom();
  }

  setBotLevel(by: number, level: number): void {
    if (by !== this.hostId || this.status !== 'lobby' || !Number.isInteger(level) || level < 0 || level > 3) return;
    this.botLevel = level;
    this.broadcastRoom();
  }

  gift(by: number, to: number, kind: number): void {
    const g = this.game;
    if (!g || this.status !== 'playing') return;
    const target = this.members.find((m) => m.id === to);
    if (!target || target.bot || !Number.isInteger(kind)) return; // solo a personas
    if (giveGift(g, by, to, kind)) this.events.push({ e: 'gift', from: by, to, kind });
  }

  start(by: number): void {
    if (by !== this.hostId || this.status !== 'lobby' || this.members.length < 2) return;
    for (const m of this.members) m.wins = 0;
    this.matchWinner = null;
    this.round = 0;
    this.status = 'playing';
    this.broadcastRoom();
    this.startRound();
  }

  input(id: number, seq: number, dir: number, bomb: boolean, ability: boolean): void {
    const m = this.members.find((m) => m.id === id);
    if (!m || m.bot) return;
    m.queue.push({ seq, dir, bomb, ability });
    // Atraso excesivo: descartamos las más viejas sin perder bombas ni habilidades.
    while (m.queue.length > MAX_QUEUE) {
      const old = m.queue.shift()!;
      m.queue[0].bomb ||= old.bomb;
      m.queue[0].ability ||= old.ability;
    }
  }

  private startRound(): void {
    this.round++;
    this.roundDone = false;
    for (const m of this.members) { m.queue = []; m.lastDir = NONE; m.ack = 0; }
    this.lastMap = randomMap(this.lastMap);
    for (const m of this.members) if (m.bot) m.brain = createBrain(Math.random() * 1e9, this.botLevel);
    this.game = createGame(this.members.map((m) => ({ id: m.id, name: m.name, char: m.char })), (Math.random() * 2 ** 31) | 0, this.lastMap);
    this.broadcast({ t: 'round', round: this.round });
    this.events = [];
    this.acc = 0;
    this.lastTime = performance.now();
    // Bucle de paso fijo: setInterval no es exacto, así que se recuperan los ticks atrasados.
    this.timer = setInterval(() => {
      const now = performance.now();
      this.acc = Math.min(this.acc + now - this.lastTime, TICK_MS * 10);
      this.lastTime = now;
      while (this.acc >= TICK_MS && this.timer) {
        this.acc -= TICK_MS;
        this.tick();
      }
    }, TICK_MS / 2);
  }

  private tick(): void {
    const g = this.game;
    if (!g) return;
    const inputs: Record<number, Input> = {};
    for (const m of this.members) {
      const p = g.players.find((p) => p.id === m.id);
      if (!p) continue;
      if (m.bot) { inputs[m.id] = botInput(g, p, m.brain!); continue; }
      let next = m.queue.shift();
      if (next && m.queue.length > TARGET_QUEUE && !next.bomb && !next.ability) {
        // ponerse al día: esta entrada se aplica ya y en el tick se usa la siguiente
        if (p.alive && p.stun === 0 && next.dir !== NONE) {
          p.facing = effDir(g, next.dir, p);
          movePlayer(g, p, next.dir, true);
        }
        m.ack = next.seq;
        next = m.queue.shift()!;
      }
      if (next) {
        m.lastDir = next.dir;
        m.ack = next.seq;
        inputs[m.id] = { dir: next.dir, bomb: next.bomb, ability: next.ability };
      } else inputs[m.id] = { dir: NONE, bomb: false, ability: false }; // sin datos: no se adivina
    }
    step(g, inputs);
    this.events.push(...g.events);
    const over = g.phase === 'over';
    if (g.tick % SNAPSHOT_EVERY === 0 || over) {
      for (const p of g.players) p.ack = this.members.find((m) => m.id === p.id)?.ack ?? 0;
      const w = encodeState(g);
      w.events = this.events; // eventos de todos los ticks desde el último envío
      this.events = [];
      this.broadcast({ t: 'state', s: w });
    }

    if (g.phase === 'over' && !this.roundDone) {
      this.roundDone = true;
      this.stopTimer();
      const winner = g.winner ?? -1;
      const wm = this.members.find((m) => m.id === winner);
      if (wm) wm.wins++;
      const match = !!wm && wm.wins >= WINS_TO_MATCH;
      const wins: Record<number, number> = {};
      for (const m of this.members) wins[m.id] = m.wins;
      this.broadcast({ t: 'roundOver', winner, wins, match });
      this.pending = setTimeout(() => {
        this.pending = null;
        if (!this.humans.length) return;
        if (match || this.members.length < 2) {
          this.status = 'lobby';
          this.matchWinner = match ? winner : null;
          this.game = null;
          this.broadcastRoom();
        } else this.startRound();
      }, match ? 4500 : 3000);
    }
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  stop(): void {
    this.stopTimer();
    if (this.pending) clearTimeout(this.pending);
    this.pending = null;
  }

  members_(): RoomMember[] {
    return this.members.map((m) => ({ id: m.id, name: m.name, char: m.char, bot: m.bot, host: m.id === this.hostId, wins: m.wins, online: m.online }));
  }

  broadcastRoom(): void {
    this.broadcast({ t: 'room', code: this.code, status: this.status, members: this.members_(), matchWinner: this.matchWinner, botLevel: this.botLevel });
  }

  broadcast(msg: ServerMsg): void {
    const data = JSON.stringify(msg);
    for (const m of this.members) m.send?.(data);
  }
}
