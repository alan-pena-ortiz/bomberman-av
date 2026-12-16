import {
  W, H, sec, T_EMPTY, T_WALL, T_BLOCK, NONE, SUDDEN_DEATH_TICK, FUSE_TICKS, F_NONE, F_PORTAL,
  PU_BOMB, PU_FIRE, PU_SPEED, PU_KICK, PU_HEART, LIVES, UP, DOWN, LEFT, RIGHT,
} from './constants.ts';
import type { GameState, MapEvent, MapEventKind } from './types.ts';
import { rand, bombAt, addFlame, rollPowerup, applyPowerup } from './game.ts';
import { RULE_CHAOS, spawnSafe, openAround } from './maps.ts';

/** Nombre, color y peso (qué tan seguido sale) de cada evento sorpresa. */
export const EVENT_INFO: Record<MapEventKind, { name: string; color: string; w: number }> = {
  meteor: { name: '☄️ ¡LLUVIA DE METEORITOS!', color: '#ff6a6a', w: 5 },
  rain: { name: '🎁 ¡LLUVIA DE PODERES!', color: '#ffe14d', w: 4 },
  quake: { name: '🌍 ¡TERREMOTO!', color: '#ffb36a', w: 4 },
  fog: { name: '🌫️ ¡NIEBLA ESPESA!', color: '#c8d0e0', w: 4 },
  giant: { name: '💥 ¡BOMBAS GIGANTES!', color: '#ff7a3a', w: 4 },
  turbo: { name: '⚡ ¡TURBO PARA TODOS!', color: '#ffe14d', w: 4 },
  slowmo: { name: '🐢 ¡CÁMARA LENTA!', color: '#9ae4ff', w: 3 },
  grow: { name: '🧱 ¡CRECEN BLOQUES!', color: '#e0a060', w: 3 },
  bombrain: { name: '💣 ¡LLUVIA DE BOMBAS!', color: '#ff5252', w: 4 },
  swap: { name: '🔀 ¡CAMBIO DE LUGARES!', color: '#d08aff', w: 3 },
  treasure: { name: '💎 ¡TESORO AL CENTRO!', color: '#5ae8ff', w: 3 },
  ghost: { name: '👻 ¡MODO FANTASMA!', color: '#e0e8ff', w: 3 },
  invert: { name: '🔄 ¡CONTROLES AL REVÉS!', color: '#ff7ad8', w: 2 },
  storm: { name: '🌩️ ¡TORMENTA ELÉCTRICA!', color: '#8ad8ff', w: 4 },
  allkick: { name: '👟 ¡PATADA PARA TODOS!', color: '#ff9a5a', w: 2 },
  shortfuse: { name: '🧨 ¡MECHA CORTA!', color: '#ff8a2a', w: 3 },
  wind: { name: '🌬️ ¡VENTARRÓN!', color: '#bff0ff', w: 3 },
  bigbomb: { name: '🎯 ¡BOMBA GIGANTE!', color: '#ff3b3b', w: 3 },
  heart: { name: '❤️ ¡APARECIÓ UN CORAZÓN!', color: '#ff8fa3', w: 3 },
  blessing: { name: '🍀 ¡AYUDA AL QUE VA PERDIENDO!', color: '#7cff8a', w: 2 },
  portals: { name: '🌀 ¡PORTALES MÁGICOS!', color: '#b08aff', w: 3 },
  rink: { name: '⛸️ ¡PISTA DE HIELO!', color: '#bfeaff', w: 3 },
  jackpot: { name: '🎰 ¡BLOQUES PREMIADOS!', color: '#ffd23f', w: 3 },
  freeze: { name: '🧊 ¡BOMBAS CONGELADAS!', color: '#9ae4ff', w: 3 },
  double: { name: '✨ ¡PODERES DOBLES!', color: '#fff3a0', w: 3 },
};
export const EVENT_KINDS = Object.keys(EVENT_INFO) as MapEventKind[];

/** ¿Está activo el efecto de un evento? */
export function evOn(s: GameState, kind: MapEventKind): boolean {
  const ev = s.ev;
  return !!ev && ev.kind === kind && s.tick >= ev.boom && s.tick < ev.until;
}

/** Dirección real con los controles al revés. */
export function effDir(s: GameState, dir: number): number {
  if (dir === NONE || !evOn(s, 'invert')) return dir;
  return dir === UP ? DOWN : dir === DOWN ? UP : dir === LEFT ? RIGHT : LEFT;
}

/** Mecha normal según regla y eventos. */
export function fuseFor(s: GameState): number {
  let f = FUSE_TICKS;
  if (s.rule === 5) f = Math.round(f * 0.65);
  if (evOn(s, 'shortfuse')) f = Math.round(f * 0.5);
  return f;
}

function freeTiles(s: GameState, kind: 'empty' | 'block'): number[] {
  const out: number[] = [];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      const t = s.grid[i];
      if (kind === 'block' ? t === T_BLOCK : t === T_EMPTY && !bombAt(s, x, y) && !s.powerups.some((p) => p.x === x && p.y === y) && s.floor[i] !== F_PORTAL) out.push(i);
    }
  }
  return out;
}

function pick(s: GameState, list: number[], n: number): number[] {
  const a = [...list];
  const out: number[] = [];
  while (out.length < n && a.length) out.push(a.splice(Math.floor(rand(s) * a.length), 1)[0]);
  return out;
}

/** Distancia (en casillas) del jugador vivo más cercano. */
function nearestPlayer(s: GameState, t: number): number {
  const x = t % W;
  const y = Math.floor(t / W);
  let d = Infinity;
  for (const p of s.players) if (p.alive) d = Math.min(d, Math.abs(p.x - x) + Math.abs(p.y - y));
  return d;
}

const alivePlayers = (s: GameState) => s.players.filter((p) => p.alive);

function applicable(s: GameState, k: MapEventKind): boolean {
  if (k === s.lastEv) return false;
  const alive = alivePlayers(s);
  switch (k) {
    case 'swap': return alive.length >= 2;
    case 'allkick': return s.players.some((p) => !p.kick);
    case 'blessing': {
      const lives = s.players.filter((p) => p.alive || p.lives > 0).map((p) => p.lives);
      return lives.length >= 2 && Math.min(...lives) < Math.max(...lives);
    }
    case 'heart': return s.players.some((p) => p.lives < LIVES);
    case 'quake':
    case 'jackpot': return freeTiles(s, 'block').length >= 6;
    case 'grow': return freeTiles(s, 'empty').length >= 30;
    default: return true;
  }
}

/** Eventos sorpresa: todos deterministas (con el azar del estado), así en línea todos ven lo mismo. */
export function mapEvents(s: GameState): void {
  const ev = s.ev;
  if (ev) {
    if (s.tick === ev.boom && ev.boom > ev.at) resolve(s, ev);
    during(s, ev);
    if (s.tick >= Math.max(ev.boom, ev.until, ev.at + sec(2.5))) {
      finish(s, ev);
      s.ev = null;
      const chaos = s.rule === RULE_CHAOS;
      s.nextEv = s.tick + sec(chaos ? 3 + rand(s) * 3 : 7 + rand(s) * 8);
    }
    return;
  }
  if (s.ending > 0 || s.tick < s.nextEv || s.tick > SUDDEN_DEATH_TICK - sec(8)) return;
  const options = EVENT_KINDS.filter((k) => applicable(s, k));
  let total = 0;
  for (const k of options) total += EVENT_INFO[k].w;
  let r = rand(s) * total;
  let kind = options[0];
  for (const k of options) {
    r -= EVENT_INFO[k].w;
    if (r < 0) { kind = k; break; }
  }
  startEvent(s, kind);
}

export function startEvent(s: GameState, kind: MapEventKind): void {
  const ev: MapEvent = { kind, at: s.tick, boom: s.tick, until: s.tick, tiles: [], dir: NONE };
  const lasting = (secs: number) => { ev.until = s.tick + sec(secs); };
  switch (kind) {
    case 'meteor':
      ev.tiles = pick(s, freeTiles(s, 'empty'), 5);
      ev.boom = s.tick + sec(2);
      break;
    case 'grow':
      ev.tiles = pick(s, freeTiles(s, 'empty').filter((t) => nearestPlayer(s, t) >= 2), 10);
      ev.boom = s.tick + sec(1.5);
      break;
    case 'storm': {
      const lines: number[][] = [];
      for (let y = 1; y < H - 1; y += 2) lines.push(Array.from({ length: W - 2 }, (_, i) => y * W + i + 1));
      for (let x = 1; x < W - 1; x += 2) lines.push(Array.from({ length: H - 2 }, (_, i) => (i + 1) * W + x));
      for (const line of pick(s, lines.map((_, i) => i), 2)) ev.tiles.push(...lines[line].filter((t) => s.grid[t] !== T_WALL));
      ev.boom = s.tick + sec(2);
      break;
    }
    case 'swap':
      ev.boom = s.tick + sec(2.5);
      break;
    case 'fog': lasting(12); break;
    case 'giant': lasting(12); break;
    case 'turbo': lasting(10); break;
    case 'slowmo': lasting(8); break;
    case 'ghost': lasting(8); break;
    case 'invert': lasting(7); break;
    case 'shortfuse': lasting(12); break;
    case 'rink': lasting(10); break;
    case 'jackpot': lasting(15); break;
    case 'freeze': lasting(5); break;
    case 'double': lasting(12); break;
    case 'wind':
      lasting(8);
      ev.dir = 1 + Math.floor(rand(s) * 4);
      break;
    case 'portals': {
      lasting(15);
      const safe = spawnSafe();
      // que tenga salida por algún lado aunque sea rompiendo bloques
      const free = freeTiles(s, 'empty').filter((t) => !safe.has(t) && s.floor[t] === F_NONE && [1, -1, W, -W].some((d) => s.grid[t + d] !== T_WALL));
      const tiles = pick(s, free, 4);
      if (tiles.length === 4) {
        ev.tiles = tiles;
        for (const t of tiles) {
          s.floor[t] = F_PORTAL;
          openAround(s, t);
        }
        s.portals.push(...tiles);
      }
      break;
    }
    default:
      instant(s, ev);
  }
  s.ev = ev;
  s.lastEv = kind;
  s.events.push({ e: 'event', kind });
}

/** Eventos que pasan en el momento. */
function instant(s: GameState, ev: MapEvent): void {
  const kinds = [PU_BOMB, PU_FIRE, PU_SPEED, PU_KICK];
  const put = (t: number, kind: number) => s.powerups.push({ x: t % W, y: Math.floor(t / W), kind });
  switch (ev.kind) {
    case 'rain':
      ev.tiles = pick(s, freeTiles(s, 'empty').filter((t) => nearestPlayer(s, t) >= 1), 4);
      for (const t of ev.tiles) put(t, kinds[Math.floor(rand(s) * kinds.length)]);
      break;
    case 'quake': {
      const blocks = freeTiles(s, 'block');
      ev.tiles = pick(s, blocks, Math.ceil(blocks.length * 0.3));
      for (const t of ev.tiles) {
        s.grid[t] = T_EMPTY;
        if (rand(s) < 0.2) put(t, rollPowerup(s) || PU_FIRE);
      }
      break;
    }
    case 'bombrain':
      ev.tiles = pick(s, freeTiles(s, 'empty').filter((t) => nearestPlayer(s, t) >= 2), 6);
      for (const t of ev.tiles) {
        s.bombs.push({ id: s.nextId++, owner: 0, x: t % W, y: Math.floor(t / W), fuse: sec(3), range: 2, passers: [], slide: NONE, slideT: 0 });
      }
      break;
    case 'treasure': {
      const cx = (W - 1) / 2;
      const cy = (H - 1) / 2;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const t = (cy + dy) * W + cx + dx;
          if (s.grid[t] === T_BLOCK) s.grid[t] = T_EMPTY;
        }
      }
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const t = (cy + dy) * W + cx + dx;
        if (s.grid[t] !== T_EMPTY || bombAt(s, cx + dx, cy + dy) || s.powerups.some((p) => p.y * W + p.x === t)) continue;
        put(t, dx === 0 && dy === 0 && rand(s) < 0.35 ? PU_HEART : [PU_BOMB, PU_FIRE, PU_SPEED][Math.floor(rand(s) * 3)]);
        ev.tiles.push(t);
      }
      break;
    }
    case 'allkick':
      for (const p of s.players) p.kick = true;
      break;
    case 'bigbomb': {
      const cx = (W - 1) / 2;
      const cy = (H - 1) / 2;
      const free = freeTiles(s, 'empty')
        .filter((t) => nearestPlayer(s, t) >= 2)
        .sort((a, b) => Math.abs((a % W) - cx) + Math.abs(Math.floor(a / W) - cy) - (Math.abs((b % W) - cx) + Math.abs(Math.floor(b / W) - cy)));
      if (free.length) {
        const t = free[0];
        ev.tiles = [t];
        s.bombs.push({ id: s.nextId++, owner: 0, x: t % W, y: Math.floor(t / W), fuse: sec(4), range: 6, passers: [], slide: NONE, slideT: 0 });
      }
      break;
    }
    case 'heart':
      ev.tiles = pick(s, freeTiles(s, 'empty').filter((t) => nearestPlayer(s, t) >= 3), 1);
      for (const t of ev.tiles) put(t, PU_HEART);
      break;
    case 'blessing': {
      const inGame = s.players.filter((p) => p.alive || p.lives > 0);
      const min = Math.min(...inGame.map((p) => p.lives));
      for (const p of inGame) {
        if (p.lives !== min || !p.alive) continue;
        p.shield = Math.max(p.shield, sec(8));
        const k = kinds[Math.floor(rand(s) * kinds.length)];
        applyPowerup(p, k);
        s.events.push({ e: 'pick', id: p.id, kind: k });
        ev.tiles.push(Math.round(p.y) * W + Math.round(p.x));
      }
      break;
    }
  }
}

/** Fin del aviso: el meteorito cae, crecen los bloques, cae el rayo... */
function resolve(s: GameState, ev: MapEvent): void {
  switch (ev.kind) {
    case 'meteor':
      for (const t of ev.tiles) {
        const x = t % W;
        const y = Math.floor(t / W);
        if (s.grid[t] === T_WALL) continue;
        const b = bombAt(s, x, y);
        if (b) b.fuse = 0;
        else s.bombs.push({ id: s.nextId++, owner: 0, x, y, fuse: 0, range: 1, passers: [], slide: NONE, slideT: 0 });
      }
      break;
    case 'grow':
      for (const t of ev.tiles) {
        const x = t % W;
        const y = Math.floor(t / W);
        if (s.grid[t] !== T_EMPTY || bombAt(s, x, y) || s.powerups.some((p) => p.x === x && p.y === y)) continue;
        if (s.flames.some((f) => f.x === x && f.y === y)) continue;
        if (s.players.some((p) => p.alive && Math.abs(p.x - x) + Math.abs(p.y - y) < 1.8)) continue; // nunca encierra a nadie
        s.grid[t] = T_BLOCK;
        s.events.push({ e: 'crush', x, y });
      }
      break;
    case 'storm':
      for (const t of ev.tiles) {
        const x = t % W;
        const y = Math.floor(t / W);
        if (s.grid[t] === T_WALL) continue;
        let spawn = 0;
        if (s.grid[t] === T_BLOCK) {
          s.grid[t] = T_EMPTY;
          spawn = rollPowerup(s);
        }
        const b = bombAt(s, x, y);
        if (b) b.fuse = 0;
        s.powerups = s.powerups.filter((p) => p.x !== x || p.y !== y);
        addFlame(s, x, y, spawn);
      }
      break;
    case 'swap': {
      const ps = alivePlayers(s);
      if (ps.length >= 2) {
        const pos = ps.map((p) => ({ x: p.x, y: p.y }));
        // rotación: cada quien toma el lugar del siguiente (nunca se queda en el suyo)
        const shift = 1 + Math.floor(rand(s) * (ps.length - 1));
        ps.forEach((p, i) => {
          const to = pos[(i + shift) % ps.length];
          p.x = to.x;
          p.y = to.y;
          p.port = -1;
          p.invuln = Math.max(p.invuln, sec(1));
          for (const b of s.bombs) if (Math.abs(b.x - p.x) < 1 && Math.abs(b.y - p.y) < 1 && !b.passers.includes(p.id)) b.passers.push(p.id);
        });
      }
      break;
    }
  }
  s.events.push({ e: 'evhit', kind: ev.kind });
}

/** Efectos que actúan cada tick mientras dura el evento. */
function during(s: GameState, ev: MapEvent): void {
  if (ev.kind === 'wind' && s.tick < ev.until && (s.tick - ev.at) % sec(1) === sec(0.5)) {
    for (const b of s.bombs) {
      if (b.slide !== NONE) continue;
      b.slide = ev.dir;
      b.slideT = 0;
    }
  }
}

function finish(s: GameState, ev: MapEvent): void {
  if (ev.kind === 'portals' && ev.tiles.length) {
    for (const t of ev.tiles) s.floor[t] = F_NONE;
    s.portals = s.portals.filter((t) => !ev.tiles.includes(t));
  }
  if (ev.kind === 'ghost') {
    // quien quedó dentro de un bloque lo rompe al volverse sólido
    for (const p of s.players) {
      if (!p.alive) continue;
      const t = Math.round(p.y) * W + Math.round(p.x);
      if (s.grid[t] === T_BLOCK) {
        s.grid[t] = T_EMPTY;
        s.events.push({ e: 'crush', x: t % W, y: Math.floor(t / W) });
      }
    }
  }
}

/** Para los bots: casillas que el evento en curso va a quemar y en cuántos ticks. */
export function eventDanger(s: GameState): { tiles: number[]; at: number } | null {
  const ev = s.ev;
  if (!ev || s.tick > ev.boom) return null;
  if (ev.kind === 'storm') return { tiles: ev.tiles, at: ev.boom - s.tick };
  return null;
}

