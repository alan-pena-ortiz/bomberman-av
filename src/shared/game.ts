import {
  W, H, sec, FUSE_TICKS, QUICK_FUSE_TICKS, FLAME_TICKS, SLIDE_TICKS, BASE_SPEED, SPEED_STEP, MAX_SPEED,
  START_BOMBS, START_FIRE, MAX_BOMBS, MAX_FIRE, SUDDEN_DEATH_TICK, BOOST_MULT, LIVES, RESPAWN_TICKS, RESPAWN_INVULN, SUDDEN_DEATH_EVERY, END_DELAY_TICKS,
  T_EMPTY, T_WALL, T_BLOCK, NONE, UP, DOWN, LEFT, RIGHT, DX, DY, PU_BOMB, PU_FIRE, PU_SPEED, PU_KICK, SPAWNS,
  THEMES, THEME_DENSITY,
} from './constants.ts';
import type { Bomb, Entrant, GameState, Input, MapEventKind, Player } from './types.ts';
import { getChar } from './characters.ts';

export const NO_INPUT: Input = { dir: NONE, bomb: false, ability: false };

export const q = (v: number): number => Math.round(v * 1000) / 1000;

export function rand(s: { rng: number }): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Orden en espiral (de afuera hacia adentro) para la muerte súbita. */
export const SPIRAL: ReadonlyArray<readonly [number, number]> = (() => {
  const out: [number, number][] = [];
  let x0 = 1, y0 = 1, x1 = W - 2, y1 = H - 2;
  while (x0 <= x1 && y0 <= y1) {
    for (let x = x0; x <= x1; x++) out.push([x, y0]);
    for (let y = y0 + 1; y <= y1; y++) out.push([x1, y]);
    if (y0 < y1) for (let x = x1 - 1; x >= x0; x--) out.push([x, y1]);
    if (x0 < x1) for (let y = y1 - 1; y > y0; y--) out.push([x0, y]);
    x0++; y0++; x1--; y1--;
  }
  return out;
})();

export function createGame(entrants: Entrant[], seed: number, theme = -1): GameState {
  const s: GameState = {
    tick: 0, grid: new Array(W * H).fill(T_EMPTY), players: [], bombs: [], flames: [], powerups: [],
    rng: seed | 0, nextId: 1, phase: 'play', winner: null, ending: 0, sd: 0, events: [],
    theme: 0, ev: null, nextEv: 0,
  };
  s.theme = theme >= 0 ? theme % THEMES : Math.floor(rand(s) * THEMES);
  s.nextEv = sec(16 + rand(s) * 8);
  const density = THEME_DENSITY[s.theme];
  // Cada tema tiene su forma: el volcán deja una plaza al centro y la noche abre una cruz.
  const open = (x: number, y: number) =>
    (s.theme === 3 && Math.abs(x - 7) <= 1 && Math.abs(y - 6) <= 1) ||
    (s.theme === 5 && (x === 7 || y === 6) && rand(s) < 0.7);
  const safe = new Set<number>();
  for (const [sx, sy] of SPAWNS) {
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) safe.add((sy + dy) * W + sx + dx);
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1 || (x % 2 === 0 && y % 2 === 0)) s.grid[i] = T_WALL;
      else if (!safe.has(i) && !open(x, y) && rand(s) < density) s.grid[i] = T_BLOCK;
    }
  }
  entrants.slice(0, SPAWNS.length).forEach((e, slot) => {
    const [x, y] = SPAWNS[slot];
    s.players.push({
      id: e.id, slot, name: e.name, char: e.char, x, y, facing: DOWN, moving: false, alive: true, deadAt: -1,
      bombs: START_BOMBS, fire: START_FIRE, speed: BASE_SPEED, kick: false, cd: 0, invuln: 0, shield: 0, fly: 0,
      stun: 0, hide: 0, boost: 0, lives: LIVES, respawnAt: -1, ack: 0,
    });
  });
  return s;
}

export function tileAt(s: GameState, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= W || y >= H) return T_WALL;
  return s.grid[y * W + x];
}

export function bombAt(s: GameState, x: number, y: number): Bomb | undefined {
  return s.bombs.find((b) => b.x === x && b.y === y);
}

function overlaps(p: Player, x: number, y: number, r = 0.999): boolean {
  return Math.abs(p.x - x) < r && Math.abs(p.y - y) < r;
}

/** Velocidad efectiva (con el pánico de Coraje). */
export function speedOf(p: Player): number {
  return p.boost > 0 ? q(p.speed * BOOST_MULT) : p.speed;
}

/** Casillas que alcanzaría la explosión de una bomba. */
export function blastTiles(s: GameState, b: { x: number; y: number; range: number }): number[] {
  const out = [b.y * W + b.x];
  for (let d = 1; d <= 4; d++) {
    for (let i = 1; i <= b.range; i++) {
      const x = b.x + DX[d] * i;
      const y = b.y + DY[d] * i;
      const t = tileAt(s, x, y);
      if (t === T_WALL) break;
      out.push(y * W + x);
      if (t === T_BLOCK || bombAt(s, x, y)) break;
    }
  }
  return out;
}

/** Casillas libres y fuera del alcance de bombas y llamas (para reaparecer o teletransportarse). */
export function safeTiles(s: GameState): number[] {
  const danger = new Set<number>();
  for (const b of s.bombs) for (const t of blastTiles(s, { x: b.x, y: b.y, range: b.range })) danger.add(t);
  for (const f of s.flames) danger.add(f.y * W + f.x);
  const out: number[] = [];
  for (let i = 0; i < W * H; i++) {
    if (s.grid[i] !== T_EMPTY || danger.has(i) || s.bombs.some((b) => b.y * W + b.x === i)) continue;
    // que tenga al menos una salida, para no quedar encerrado
    const x = i % W;
    const y = (i / W) | 0;
    let exits = 0;
    for (let d = 1; d <= 4; d++) if (tileAt(s, x + DX[d], y + DY[d]) === T_EMPTY) exits++;
    if (exits > 0) out.push(i);
  }
  return out;
}

/** Elige la casilla segura más alejada de los rivales (con algo de azar). */
function farTile(s: GameState, p: Player, prefer?: number): number | null {
  const tiles = safeTiles(s);
  if (!tiles.length) return null;
  if (prefer !== undefined && tiles.includes(prefer)) return prefer;
  const foes = s.players.filter((o) => o.alive && o.id !== p.id);
  let best = tiles[0];
  let bestScore = -Infinity;
  for (const t of tiles) {
    const x = t % W;
    const y = (t / W) | 0;
    const d = foes.length ? Math.min(...foes.map((o) => Math.abs(o.x - x) + Math.abs(o.y - y))) : 0;
    const score = Math.min(d, 8) + rand(s) * 3;
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}

function kill(s: GameState, p: Player): void {
  p.alive = false;
  p.deadAt = s.tick;
  // En muerte súbita ya no se reaparece: la ronda tiene que terminar.
  p.lives = s.tick >= SUDDEN_DEATH_TICK ? 0 : Math.max(0, p.lives - 1);
  p.respawnAt = p.lives > 0 ? s.tick + RESPAWN_TICKS : -1;
  p.fly = p.stun = p.hide = p.boost = p.shield = 0;
  s.events.push({ e: 'die', id: p.id });
}

function respawn(s: GameState, p: Player): void {
  const [sx, sy] = SPAWNS[p.slot];
  const t = farTile(s, p, sy * W + sx);
  if (t === null) {
    if (s.tick >= SUDDEN_DEATH_TICK) {
      p.lives = 0;
      p.respawnAt = -1;
    } else p.respawnAt = s.tick + sec(0.25); // reintentar pronto
    return;
  }
  p.x = t % W;
  p.y = (t / W) | 0;
  p.alive = true;
  p.respawnAt = -1;
  p.invuln = RESPAWN_INVULN;
  p.moving = false;
  s.events.push({ e: 'respawn', id: p.id });
}

export function blockedFor(s: GameState, p: Player, tx: number, ty: number): boolean {
  const t = tileAt(s, tx, ty);
  if (t === T_WALL) return true;
  if (p.fly > 0) return false;
  if (t === T_BLOCK) return true;
  const b = bombAt(s, tx, ty);
  return !!b && !b.passers.includes(p.id);
}

/**
 * Mueve a un jugador un tick. Con `effects` en false no modifica nada más que al jugador
 * (se usa para la predicción en el cliente).
 */
export function movePlayer(s: GameState, p: Player, dir: number, effects: boolean): void {
  if (dir === NONE) return;
  const horiz = dir === LEFT || dir === RIGHT;
  const d = dir === RIGHT || dir === DOWN ? 1 : -1;
  let along = horiz ? p.x : p.y;
  let across = horiz ? p.y : p.x;
  let speed = speedOf(p);
  const free = (a: number, b: number) => !(horiz ? blockedFor(s, p, a, b) : blockedFor(s, p, b, a));
  const write = () => {
    if (horiz) { p.x = q(along); p.y = q(across); } else { p.y = q(along); p.x = q(across); }
  };

  const ca = Math.round(along);
  const cb = Math.round(across);
  const off = across - cb;
  if (Math.abs(off) > 1e-6) {
    // Asistencia en esquinas: alinear con el carril antes de avanzar.
    let target: number | null = null;
    if (free(ca + d, cb)) target = cb;
    else if (Math.abs(off) > 0.2) {
      const sb = cb + Math.sign(off);
      if (free(ca + d, sb) && free(ca, sb)) target = sb;
    }
    if (target === null) return;
    const diff = target - across;
    const amt = Math.min(Math.abs(diff), speed);
    across += Math.sign(diff) * amt;
    speed -= amt;
    if (Math.abs(target - across) > 1e-6) { write(); return; }
    across = target;
  }

  const lane = Math.round(across);
  const cur = Math.round(along);
  let next = along + d * speed;
  if (!free(cur + d, lane)) {
    next = d > 0 ? Math.min(next, Math.max(along, cur)) : Math.max(next, Math.min(along, cur));
    if (effects && p.kick && Math.abs(along - cur) < 0.05) {
      const b = horiz ? bombAt(s, cur + d, lane) : bombAt(s, lane, cur + d);
      if (b && b.slide === NONE) {
        b.slide = dir;
        b.slideT = 0;
        s.events.push({ e: 'kick', x: b.x, y: b.y });
      }
    }
  }
  along = next;
  write();
}

export function placeBomb(s: GameState, p: Player, x: number, y: number, fuse = FUSE_TICKS, slide = NONE, ignoreCap = false): boolean {
  if (!ignoreCap && s.bombs.filter((b) => b.owner === p.id).length >= p.bombs) return false;
  if (tileAt(s, x, y) !== T_EMPTY || bombAt(s, x, y)) return false;
  const passers = s.players.filter((o) => o.alive && overlaps(o, x, y)).map((o) => o.id);
  s.bombs.push({ id: s.nextId++, owner: p.id, x, y, fuse, range: p.fire, passers, slide, slideT: 0 });
  s.events.push({ e: 'place', x, y });
  return true;
}

function addFlame(s: GameState, x: number, y: number, spawn: number): void {
  const f = s.flames.find((f) => f.x === x && f.y === y);
  if (f) { f.t = FLAME_TICKS; if (spawn) f.spawn = spawn; }
  else s.flames.push({ x, y, t: FLAME_TICKS, spawn });
}

function rollPowerup(s: GameState): number {
  if (rand(s) > 0.38) return 0;
  const r = rand(s);
  return r < 0.36 ? PU_BOMB : r < 0.72 ? PU_FIRE : r < 0.9 ? PU_SPEED : PU_KICK;
}

function freeTiles(s: GameState, kind: 'empty' | 'block'): number[] {
  const out: number[] = [];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const t = tileAt(s, x, y);
      if (kind === 'block' ? t === T_BLOCK : t === T_EMPTY && !bombAt(s, x, y) && !s.powerups.some((p) => p.x === x && p.y === y)) out.push(y * W + x);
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

/**
 * Eventos sorpresa (deterministas, así todos los ven igual en línea):
 * lluvia de meteoritos (aviso de 2 s y explotan), lluvia de power-ups y terremoto
 * (se caen bloques al azar y pueden dejar power-ups).
 */
function mapEvents(s: GameState): void {
  const ev = s.ev;
  if (ev) {
    if (ev.kind === 'meteor' && s.tick === ev.boom) {
      for (const t of ev.tiles) {
        const x = t % W;
        const y = Math.floor(t / W);
        if (tileAt(s, x, y) === T_WALL) continue;
        const b = bombAt(s, x, y);
        if (b) b.fuse = 0;
        else s.bombs.push({ id: s.nextId++, owner: 0, x, y, fuse: 0, range: 1, passers: [], slide: NONE, slideT: 0 });
      }
    }
    if (s.tick > Math.max(ev.boom, ev.at + sec(2.5))) s.ev = null;
    return;
  }
  if (s.ending > 0 || s.tick < s.nextEv || s.tick > SUDDEN_DEATH_TICK - sec(6)) return;
  s.nextEv = s.tick + sec(22 + rand(s) * 10);
  const r = rand(s);
  const kind: MapEventKind = r < 0.45 ? 'meteor' : r < 0.75 ? 'rain' : 'quake';
  let tiles: number[] = [];
  if (kind === 'meteor') tiles = pick(s, freeTiles(s, 'empty'), 5);
  else if (kind === 'rain') {
    tiles = pick(s, freeTiles(s, 'empty').filter((t) => !s.players.some((p) => p.alive && Math.round(p.x) + Math.round(p.y) * W === t)), 4);
    const kinds = [PU_BOMB, PU_FIRE, PU_SPEED, PU_KICK];
    for (const t of tiles) s.powerups.push({ x: t % W, y: Math.floor(t / W), kind: kinds[Math.floor(rand(s) * kinds.length)] });
  } else {
    const blocks = freeTiles(s, 'block');
    tiles = pick(s, blocks, Math.ceil(blocks.length * 0.3));
    for (const t of tiles) {
      s.grid[t] = T_EMPTY;
      if (rand(s) < 0.2) s.powerups.push({ x: t % W, y: Math.floor(t / W), kind: rollPowerup(s) || PU_FIRE });
    }
  }
  if (!tiles.length) return;
  s.ev = { kind, at: s.tick, boom: kind === 'meteor' ? s.tick + sec(2) : s.tick, tiles };
  s.events.push({ e: 'event', kind });
}

function detonate(s: GameState): void {
  for (;;) {
    const b = s.bombs.find((b) => b.fuse <= 0);
    if (!b) return;
    s.bombs.splice(s.bombs.indexOf(b), 1);
    s.events.push({ e: 'boom', x: b.x, y: b.y });
    addFlame(s, b.x, b.y, 0);
    for (let dir = 1; dir <= 4; dir++) {
      for (let i = 1; i <= b.range; i++) {
        const tx = b.x + DX[dir] * i;
        const ty = b.y + DY[dir] * i;
        const t = tileAt(s, tx, ty);
        if (t === T_WALL) break;
        if (t === T_BLOCK) {
          s.grid[ty * W + tx] = T_EMPTY;
          addFlame(s, tx, ty, rollPowerup(s));
          break;
        }
        const ob = bombAt(s, tx, ty);
        if (ob) { ob.fuse = 0; addFlame(s, tx, ty, 0); break; }
        const pi = s.powerups.findIndex((pu) => pu.x === tx && pu.y === ty);
        if (pi >= 0) { s.powerups.splice(pi, 1); addFlame(s, tx, ty, 0); break; }
        addFlame(s, tx, ty, 0);
      }
    }
  }
}

export function applyPowerup(p: Player, kind: number): void {
  if (kind === PU_BOMB) p.bombs = Math.min(MAX_BOMBS, p.bombs + 1);
  else if (kind === PU_FIRE) p.fire = Math.min(MAX_FIRE, p.fire + 1);
  else if (kind === PU_SPEED) p.speed = Math.min(MAX_SPEED, q(p.speed + SPEED_STEP));
  else if (kind === PU_KICK) p.kick = true;
}

function useAbility(s: GameState, p: Player): boolean {
  const cx = Math.round(p.x);
  const cy = Math.round(p.y);
  const f = p.facing || DOWN;
  const dx = DX[f];
  const dy = DY[f];
  const foes = s.players.filter((o) => o.alive && o.id !== p.id);
  switch (p.char) {
    case 'ben': p.invuln = sec(2.5); return true;
    case 'steven': p.shield = sec(6); return true;
    case 'blossom': p.fly = sec(2.5); return true;
    case 'dexter': return placeBomb(s, p, cx, cy, QUICK_FUSE_TICKS);
    case 'finn': {
      const tx = cx + dx * 2;
      const ty = cy + dy * 2;
      if (tileAt(s, tx, ty) === T_EMPTY && !bombAt(s, tx, ty)) { p.x = tx; p.y = ty; return true; }
      return false;
    }
    case 'jake': {
      for (let i = 3; i >= 1; i--) {
        let pathOk = true;
        for (let j = 1; j < i; j++) if (tileAt(s, cx + dx * j, cy + dy * j) === T_WALL) pathOk = false;
        if (pathOk && placeBomb(s, p, cx + dx * i, cy + dy * i)) return true;
      }
      return false;
    }
    case 'gumball': {
      const tx = cx + dx;
      const ty = cy + dy;
      if (s.players.some((o) => o.alive && overlaps(o, tx, ty, 0.8))) return false;
      return placeBomb(s, p, tx, ty, FUSE_TICKS, f);
    }
    case 'chowder': {
      let best = -1;
      let bestD = Infinity;
      s.powerups.forEach((pu, i) => {
        const dd = Math.hypot(pu.x - p.x, pu.y - p.y);
        if (dd <= 4 && dd < bestD) { bestD = dd; best = i; }
      });
      if (best < 0) return false;
      const [pu] = s.powerups.splice(best, 1);
      applyPowerup(p, pu.kind);
      s.events.push({ e: 'pick', id: p.id, kind: pu.kind });
      return true;
    }
    case 'courage': p.boost = sec(3); return true;
    case 'skips': p.invuln = sec(3.5); return true;
    case 'hfghost': p.fly = sec(3); return true;
    case 'jerry': p.hide = sec(4); return true;
    case 'blue': {
      let any = false;
      for (let d = 1; d <= 4; d++) {
        const b = bombAt(s, cx + DX[d], cy + DY[d]);
        if (b) { b.slide = d; b.slideT = 0; any = true; }
      }
      return any;
    }
    case 'mandy': {
      for (const o of foes) if (Math.hypot(o.x - p.x, o.y - p.y) <= 3) o.stun = sec(1.5);
      return true;
    }
    case 'knd3': {
      for (let i = 1; i <= 4; i++) {
        const tx = cx + dx * i;
        const ty = cy + dy * i;
        if (tileAt(s, tx, ty) !== T_EMPTY) break;
        for (const o of foes) if (Math.round(o.x) === tx && Math.round(o.y) === ty) o.stun = sec(2);
      }
      return true;
    }
    case 'buttercup': {
      let broke = false;
      for (let i = 1; i <= 2; i++) {
        const tx = cx + dx * i;
        const ty = cy + dy * i;
        const t = tileAt(s, tx, ty);
        if (t === T_WALL) break;
        if (t === T_BLOCK) {
          s.grid[ty * W + tx] = T_EMPTY;
          const kind = rollPowerup(s);
          if (kind) s.powerups.push({ x: tx, y: ty, kind });
          s.events.push({ e: 'crush', x: tx, y: ty });
          broke = true;
        }
      }
      return broke;
    }
    case 'shaggy': {
      let broke = false;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (tileAt(s, cx + ox, cy + oy) !== T_BLOCK) continue;
          s.grid[(cy + oy) * W + cx + ox] = T_EMPTY;
          const kind = rollPowerup(s);
          if (kind) s.powerups.push({ x: cx + ox, y: cy + oy, kind });
          broke = true;
        }
      }
      if (broke) s.events.push({ e: 'crush', x: cx, y: cy });
      return broke;
    }
    case 'grim': {
      const t = farTile(s, p);
      if (t === null) return false;
      p.x = t % W;
      p.y = (t / W) | 0;
      return true;
    }
    case 'scooby': {
      const kinds = [PU_BOMB, PU_FIRE, PU_SPEED, PU_BOMB, PU_FIRE, PU_KICK];
      const kind = kinds[Math.floor(rand(s) * kinds.length)];
      applyPowerup(p, kind);
      s.events.push({ e: 'pick', id: p.id, kind });
      return true;
    }
    case 'knd1': {
      const mine = s.bombs.filter((b) => b.owner === p.id);
      for (const b of mine) b.fuse = 1;
      return mine.length > 0;
    }
    case 'knd2': {
      const target = foes
        .filter((o) => o.hide === 0 && Math.hypot(o.x - p.x, o.y - p.y) <= 5)
        .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
      return !!target && placeBomb(s, p, Math.round(target.x), Math.round(target.y), FUSE_TICKS, NONE, true);
    }
    case 'knd4': {
      let n = 0;
      while (n < 3 && !blockedFor(s, p, cx + dx * (n + 1), cy + dy * (n + 1))) n++;
      if (!n) return false;
      p.x = cx + dx * n;
      p.y = cy + dy * n;
      return true;
    }
    case 'knd5': {
      const before = s.bombs.length;
      s.bombs = s.bombs.filter((b) => b.owner === p.id || Math.abs(b.x - cx) + Math.abs(b.y - cy) > 2);
      return s.bombs.length < before;
    }
    case 'rigby': {
      const target = foes
        .filter((o) => o.hide === 0)
        .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
      if (!target) return false;
      const [tx, ty] = [target.x, target.y];
      target.x = p.x;
      target.y = p.y;
      p.x = tx;
      p.y = ty;
      return true;
    }
    case 'mordecai': {
      for (const n of [3, 2]) {
        const tx = cx + dx * n;
        const ty = cy + dy * n;
        if (tileAt(s, tx, ty) === T_EMPTY && !bombAt(s, tx, ty)) { p.x = tx; p.y = ty; return true; }
      }
      return false;
    }
  }
  return false;
}

function canBombEnter(s: GameState, x: number, y: number): boolean {
  if (tileAt(s, x, y) !== T_EMPTY || bombAt(s, x, y)) return false;
  if (s.powerups.some((pu) => pu.x === x && pu.y === y)) return false;
  return !s.players.some((p) => p.alive && overlaps(p, x, y, 0.8));
}

export function step(s: GameState, inputs: Record<number, Input | undefined>): void {
  s.events = [];
  if (s.phase === 'over') return;
  s.tick++;

  // Las llamas se apagan; los bloques destruidos pueden soltar power-ups.
  for (let i = s.flames.length - 1; i >= 0; i--) {
    const f = s.flames[i];
    if (--f.t <= 0) {
      s.flames.splice(i, 1);
      if (f.spawn && tileAt(s, f.x, f.y) === T_EMPTY) s.powerups.push({ x: f.x, y: f.y, kind: f.spawn });
    }
  }

  for (const p of s.players) {
    if (!p.alive) {
      if (p.respawnAt >= 0 && s.tick >= p.respawnAt) respawn(s, p);
      continue;
    }
    const inp = p.stun > 0 ? NO_INPUT : inputs[p.id] ?? NO_INPUT;
    if (p.cd > 0) p.cd--;
    if (p.invuln > 0) p.invuln--;
    if (p.shield > 0) p.shield--;
    if (p.stun > 0) p.stun--;
    if (p.hide > 0) p.hide--;
    if (p.boost > 0) p.boost--;
    if (p.fly > 0) {
      p.fly--;
      if (p.fly === 0 && tileAt(s, Math.round(p.x), Math.round(p.y)) !== T_EMPTY) p.fly = 1;
    }
    p.moving = inp.dir !== NONE;
    if (inp.dir !== NONE) {
      p.facing = inp.dir;
      movePlayer(s, p, inp.dir, true);
    }
    if (inp.bomb) placeBomb(s, p, Math.round(p.x), Math.round(p.y));
    if (inp.ability && p.cd === 0 && useAbility(s, p)) {
      p.cd = sec(getChar(p.char).cooldown);
      s.events.push({ e: 'ability', id: p.id });
    }
    for (const b of s.bombs) if (b.passers.length) b.passers = b.passers.filter((id) => id !== p.id || overlaps(p, b.x, b.y));
    const tx = Math.round(p.x);
    const ty = Math.round(p.y);
    const pi = s.powerups.findIndex((pu) => pu.x === tx && pu.y === ty);
    if (pi >= 0) {
      const [pu] = s.powerups.splice(pi, 1);
      applyPowerup(p, pu.kind);
      s.events.push({ e: 'pick', id: p.id, kind: pu.kind });
    }
  }

  for (const b of s.bombs) {
    if (b.slide !== NONE && ++b.slideT >= SLIDE_TICKS) {
      b.slideT = 0;
      const nx = b.x + DX[b.slide];
      const ny = b.y + DY[b.slide];
      if (canBombEnter(s, nx, ny)) {
        b.x = nx;
        b.y = ny;
        b.passers = b.passers.filter((id) => {
          const p = s.players.find((o) => o.id === id);
          return !!p && overlaps(p, nx, ny);
        });
      } else b.slide = NONE;
    }
    b.fuse--;
  }
  mapEvents(s);
  detonate(s);

  if (s.tick >= SUDDEN_DEATH_TICK && (s.tick - SUDDEN_DEATH_TICK) % SUDDEN_DEATH_EVERY === 0) {
    while (s.sd < SPIRAL.length) {
      const [x, y] = SPIRAL[s.sd++];
      if (tileAt(s, x, y) === T_WALL) continue;
      s.grid[y * W + x] = T_WALL;
      s.bombs = s.bombs.filter((b) => b.x !== x || b.y !== y);
      s.powerups = s.powerups.filter((pu) => pu.x !== x || pu.y !== y);
      s.flames = s.flames.filter((f) => f.x !== x || f.y !== y);
      for (const p of s.players) {
        if (p.alive && Math.round(p.x) === x && Math.round(p.y) === y) kill(s, p);
      }
      s.events.push({ e: 'crush', x, y });
      break;
    }
  }

  for (const p of s.players) {
    if (!p.alive || p.invuln > 0) continue;
    const tx = Math.round(p.x);
    const ty = Math.round(p.y);
    if (!s.flames.some((f) => f.x === tx && f.y === ty)) continue;
    if (p.shield > 0) {
      p.shield = 0;
      p.invuln = sec(1);
      s.events.push({ e: 'shield', id: p.id });
    } else kill(s, p);
  }

  // Sigue en juego quien está vivo o todavía tiene vidas para reaparecer.
  const alive = s.players.filter((p) => p.alive || p.lives > 0);
  if (s.ending > 0) {
    if (--s.ending === 0) {
      s.phase = 'over';
      s.winner = alive.length === 1 ? alive[0].id : -1;
    }
  } else if (s.players.length > 1 ? alive.length <= 1 : alive.length === 0) {
    s.ending = END_DELAY_TICKS;
  }
}

export { UP, DOWN, LEFT, RIGHT, NONE };
