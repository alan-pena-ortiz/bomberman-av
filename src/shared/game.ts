import {
  W, H, FUSE_TICKS, QUICK_FUSE_TICKS, FLAME_TICKS, SLIDE_TICKS, BASE_SPEED, SPEED_STEP, MAX_SPEED,
  START_BOMBS, START_FIRE, MAX_BOMBS, MAX_FIRE, SUDDEN_DEATH_TICK, SUDDEN_DEATH_EVERY, END_DELAY_TICKS,
  T_EMPTY, T_WALL, T_BLOCK, NONE, UP, DOWN, LEFT, RIGHT, DX, DY, PU_BOMB, PU_FIRE, PU_SPEED, PU_KICK, SPAWNS,
} from './constants.ts';
import type { Bomb, Entrant, GameState, Input, Player } from './types.ts';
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

export function createGame(entrants: Entrant[], seed: number): GameState {
  const s: GameState = {
    tick: 0, grid: new Array(W * H).fill(T_EMPTY), players: [], bombs: [], flames: [], powerups: [],
    rng: seed | 0, nextId: 1, phase: 'play', winner: null, ending: 0, sd: 0, events: [],
  };
  const safe = new Set<number>();
  for (const [sx, sy] of SPAWNS) {
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) safe.add((sy + dy) * W + sx + dx);
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1 || (x % 2 === 0 && y % 2 === 0)) s.grid[i] = T_WALL;
      else if (!safe.has(i) && rand(s) < 0.72) s.grid[i] = T_BLOCK;
    }
  }
  entrants.slice(0, SPAWNS.length).forEach((e, slot) => {
    const [x, y] = SPAWNS[slot];
    s.players.push({
      id: e.id, slot, name: e.name, char: e.char, x, y, facing: DOWN, moving: false, alive: true, deadAt: -1,
      bombs: START_BOMBS, fire: START_FIRE, speed: BASE_SPEED, kick: false, cd: 0, invuln: 0, shield: 0, fly: 0, ack: 0,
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
  let speed = p.speed;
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

export function placeBomb(s: GameState, p: Player, x: number, y: number, fuse = FUSE_TICKS, slide = NONE): boolean {
  if (s.bombs.filter((b) => b.owner === p.id).length >= p.bombs) return false;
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
  switch (p.char) {
    case 'ben': p.invuln = 50; return true;
    case 'steven': p.shield = 120; return true;
    case 'blossom': p.fly = 50; return true;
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
    if (!p.alive) continue;
    const inp = inputs[p.id] ?? NO_INPUT;
    if (p.cd > 0) p.cd--;
    if (p.invuln > 0) p.invuln--;
    if (p.shield > 0) p.shield--;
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
      p.cd = getChar(p.char).cooldown;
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
        if (p.alive && Math.round(p.x) === x && Math.round(p.y) === y) {
          p.alive = false;
          p.deadAt = s.tick;
          s.events.push({ e: 'die', id: p.id });
        }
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
      p.invuln = 20;
      s.events.push({ e: 'shield', id: p.id });
    } else {
      p.alive = false;
      p.deadAt = s.tick;
      s.events.push({ e: 'die', id: p.id });
    }
  }

  const alive = s.players.filter((p) => p.alive);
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
