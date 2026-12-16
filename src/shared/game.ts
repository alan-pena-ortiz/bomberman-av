import {
  W, H, sec, FUSE_TICKS, QUICK_FUSE_TICKS, FLAME_TICKS, SLIDE_TICKS, BASE_SPEED, SPEED_STEP, MAX_SPEED,
  START_BOMBS, START_FIRE, MAX_BOMBS, MAX_FIRE, SUDDEN_DEATH_TICK, BOOST_MULT, LIVES, RESPAWN_TICKS, RESPAWN_INVULN, SUDDEN_DEATH_EVERY, END_DELAY_TICKS,
  T_EMPTY, T_WALL, T_BLOCK, NONE, UP, DOWN, LEFT, RIGHT, DX, DY, PU_BOMB, PU_FIRE, PU_SPEED, PU_KICK, SPAWNS,
  THEMES, LAYOUTS, PU_HEART, MAX_LIVES, F_ICE, F_MUD, F_PORTAL, RARE_ITEMS, BAD_ITEMS,
  PU_STAR, PU_SHIELD, PU_GHOST, PU_MAXFIRE, PU_CLOCK, PU_MINE, PU_SKULL, PU_TURBO, PU_PIERCE, PU_BOMBBAG, PU_MYSTERY,
  PU_FREEZE, PU_MAGNET, PU_INVIS, PU_TELEPORT, CURSE_SLOW, CURSE_NOBOMB, CURSE_AUTOBOMB,
} from './constants.ts';
import type { Bomb, Entrant, GameState, Input, Player } from './types.ts';
import { buildMap, addFeatures, pickRule, RULE_LOOT, RULE_CHAOS } from './maps.ts';
import { mapEvents, evOn, effDir, fuseFor } from './events.ts';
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

export interface MapChoice {
  theme?: number; // -1 o ausente = al azar
  layout?: number;
  /** Mapa clásico sin suelos especiales, reglas ni eventos (pruebas). */
  plain?: boolean;
}

export function createGame(entrants: Entrant[], seed: number, choice: MapChoice | number = {}): GameState {
  const c = typeof choice === 'number' ? { theme: choice } : choice;
  const s: GameState = {
    tick: 0, grid: new Array(W * H).fill(T_EMPTY), players: [], bombs: [], flames: [], powerups: [],
    rng: seed | 0, nextId: 1, phase: 'play', winner: null, ending: 0, sd: 0, events: [],
    theme: 0, ev: null, nextEv: 0, lastEv: '', layout: 0, rule: 0, floor: [], portals: [], spawns: SPAWNS.map(([x, y]) => [x, y] as [number, number]),
  };
  s.theme = c.theme !== undefined && c.theme >= 0 ? c.theme % THEMES : Math.floor(rand(s) * THEMES);
  s.layout = c.layout !== undefined && c.layout >= 0 ? c.layout % LAYOUTS : Math.floor(rand(s) * LAYOUTS);
  if (c.plain) s.layout = 0;
  buildMap(s);
  addFeatures(s);
  if (c.plain) { s.floor.fill(0); s.portals = []; s.powerups = []; }
  entrants.slice(0, s.spawns.length).forEach((e, slot) => {
    const [x, y] = s.spawns[slot];
    s.players.push({
      id: e.id, slot, name: e.name, char: e.char, x, y, facing: DOWN, moving: false, alive: true, deadAt: -1,
      bombs: START_BOMBS, fire: START_FIRE, speed: BASE_SPEED, kick: false, cd: 0, invuln: 0, shield: 0, fly: 0,
      stun: 0, hide: 0, boost: 0, lives: LIVES, respawnAt: -1, ack: 0, port: -1, pierce: false, curse: 0, curseT: 0, gifts: 0, giftAt: 0, gaveHeart: false,
    });
  });
  if (!c.plain) pickRule(s);
  s.nextEv = c.plain ? 1e9 : s.rule === RULE_CHAOS ? sec(6 + rand(s) * 3) : sec(10 + rand(s) * 6);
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

/** Velocidad real en el mapa: suelo (hielo, lodo) y eventos (turbo, cámara lenta). */
export function moveSpeed(s: GameState, p: Player): number {
  let v = speedOf(p);
  const f = s.floor[Math.round(p.y) * W + Math.round(p.x)];
  if (f === F_ICE || evOn(s, 'rink')) v *= 1.35;
  else if (f === F_MUD && p.fly === 0) v *= 0.6;
  if (evOn(s, 'turbo')) v *= 1.5;
  if (evOn(s, 'slowmo')) v *= 0.6;
  if (p.curse === CURSE_SLOW && p.curseT > 0) v *= 0.55;
  return q(v);
}

/** Casillas que alcanzaría la explosión de una bomba. */
export function blastTiles(s: GameState, b: { x: number; y: number; range: number; pierce?: boolean; diag?: boolean }): number[] {
  const out = [b.y * W + b.x];
  for (const [ddx, ddy] of b.diag ? DIAG : CROSS) {
    for (let i = 1; i <= b.range; i++) {
      const x = b.x + ddx * i;
      const y = b.y + ddy * i;
      const t = tileAt(s, x, y);
      if (t === T_WALL) break;
      out.push(y * W + x);
      if ((t === T_BLOCK && !b.pierce) || bombAt(s, x, y)) break;
    }
  }
  return out;
}

const CROSS = [[0, -1], [0, 1], [-1, 0], [1, 0]];
const DIAG = [[-1, -1], [1, -1], [-1, 1], [1, 1]];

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
export function farTile(s: GameState, p: Player, prefer?: number): number | null {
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

/** Lo que un jugador eliminado puede regalarle a otro humano vivo. */
export const GIFT_KINDS = [PU_BOMB, PU_FIRE, PU_SPEED, PU_SHIELD, PU_STAR, PU_CLOCK, PU_HEART];
export const GIFTS_PER_ROUND = 3;
export const GIFT_COOLDOWN = sec(8);

export function canGift(s: GameState, from: Player): boolean {
  return s.phase === 'play' && !from.alive && from.lives <= 0 && from.gifts < GIFTS_PER_ROUND && s.tick >= from.giftAt;
}

/** Aplica un regalo de un eliminado a otro jugador. Devuelve si se pudo. */
export function giveGift(s: GameState, fromId: number, toId: number, kind: number): boolean {
  const from = s.players.find((p) => p.id === fromId);
  const to = s.players.find((p) => p.id === toId);
  if (!from || !to || from === to || !to.alive || !canGift(s, from) || !GIFT_KINDS.includes(kind)) return false;
  if (kind === PU_HEART && from.gaveHeart) return false;
  if (kind === PU_HEART) from.gaveHeart = true;
  from.gifts++;
  from.giftAt = s.tick + GIFT_COOLDOWN;
  applyPowerup(s, to, kind);
  return true;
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
  const [sx, sy] = (s.spawns ?? SPAWNS)[p.slot];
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
  if (t === T_BLOCK) return !evOn(s, 'ghost');
  const b = bombAt(s, tx, ty);
  return !!b && !b.passers.includes(p.id);
}

/**
 * Mueve a un jugador un tick. Con `effects` en false no modifica nada más que al jugador
 * (se usa para la predicción en el cliente).
 */
export function movePlayer(s: GameState, p: Player, dir: number, effects: boolean): void {
  dir = effDir(s, dir, p);
  if (dir === NONE) return;
  const horiz = dir === LEFT || dir === RIGHT;
  const d = dir === RIGHT || dir === DOWN ? 1 : -1;
  let along = horiz ? p.x : p.y;
  let across = horiz ? p.y : p.x;
  let speed = moveSpeed(s, p);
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
  teleport(s, p, effects);
}

/** Portales: al llegar al centro de uno, sales por su pareja. */
function teleport(s: GameState, p: Player, effects: boolean): void {
  const tx = Math.round(p.x);
  const ty = Math.round(p.y);
  const ti = ty * W + tx;
  if (s.floor[ti] !== F_PORTAL) { p.port = -1; return; }
  if (p.port === ti || Math.abs(p.x - tx) > 0.3 || Math.abs(p.y - ty) > 0.3) return;
  const k = s.portals.indexOf(ti);
  if (k < 0) return;
  const dest = s.portals[k ^ 1];
  if (dest === undefined) return;
  const dx = dest % W;
  const dy = Math.floor(dest / W);
  if (tileAt(s, dx, dy) !== T_EMPTY || bombAt(s, dx, dy)) { p.port = ti; return; }
  p.x = dx;
  p.y = dy;
  p.port = dest;
  if (effects) s.events.push({ e: 'warp', id: p.id });
}

/** Alcance de las bombas de un jugador con los eventos activos. */
export function bombRange(s: GameState, p: Player): number {
  if (evOn(s, 'tinyfire')) return 1;
  if (evOn(s, 'maxfire')) return MAX_FIRE;
  return evOn(s, 'giant') ? p.fire + 3 : p.fire;
}

export function placeBomb(s: GameState, p: Player, x: number, y: number, fuse = FUSE_TICKS, slide = NONE, ignoreCap = false): boolean {
  if (p.curse === CURSE_NOBOMB && p.curseT > 0) return false;
  if (evOn(s, 'truce')) return false;
  const cap = evOn(s, 'bombfree') ? MAX_BOMBS : p.bombs;
  if (!ignoreCap && s.bombs.filter((b) => b.owner === p.id).length >= cap) return false;
  if (tileAt(s, x, y) !== T_EMPTY || bombAt(s, x, y)) return false;
  const passers = s.players.filter((o) => o.alive && overlaps(o, x, y)).map((o) => o.id);
  if (fuse === FUSE_TICKS) fuse = fuseFor(s);
  const range = bombRange(s, p);
  const bomb: Bomb = { id: s.nextId++, owner: p.id, x, y, fuse, range, passers, slide, slideT: 0 };
  if (p.pierce || evOn(s, 'pierce')) bomb.pierce = true;
  if (evOn(s, 'xblast')) bomb.diag = true;
  if (evOn(s, 'rollbombs') && slide === NONE && p.facing) bomb.slide = p.facing;
  s.bombs.push(bomb);
  s.events.push({ e: 'place', x, y });
  return true;
}

export function addFlame(s: GameState, x: number, y: number, spawn: number): void {
  const f = s.flames.find((f) => f.x === x && f.y === y);
  if (f) { f.t = FLAME_TICKS; if (spawn) f.spawn = spawn; }
  else s.flames.push({ x, y, t: FLAME_TICKS, spawn });
}

export function rollPowerup(s: GameState): number {
  const chance = evOn(s, 'jackpot') ? 0.85 : s.rule === RULE_LOOT ? 0.62 : 0.38;
  if (rand(s) > chance) return 0;
  const r = rand(s);
  if (r < 0.78) return r < 0.29 ? PU_BOMB : r < 0.58 ? PU_FIRE : r < 0.72 ? PU_SPEED : PU_KICK;
  return RARE_ITEMS[Math.floor(rand(s) * RARE_ITEMS.length)];
}

function detonate(s: GameState): void {
  for (;;) {
    const b = s.bombs.find((b) => b.fuse <= 0);
    if (!b) return;
    s.bombs.splice(s.bombs.indexOf(b), 1);
    s.events.push({ e: 'boom', x: b.x, y: b.y });
    addFlame(s, b.x, b.y, 0);
    for (const [ddx, ddy] of b.diag ? DIAG : CROSS) {
      for (let i = 1; i <= b.range; i++) {
        const tx = b.x + ddx * i;
        const ty = b.y + ddy * i;
        const t = tileAt(s, tx, ty);
        if (t === T_WALL) break;
        if (t === T_BLOCK) {
          s.grid[ty * W + tx] = T_EMPTY;
          addFlame(s, tx, ty, rollPowerup(s));
          if (b.pierce) continue;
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

export function applyPowerup(s: GameState, p: Player, kind: number): void {
  switch (kind) {
    case PU_BOMB: p.bombs = Math.min(MAX_BOMBS, p.bombs + 1); break;
    case PU_FIRE: p.fire = Math.min(MAX_FIRE, p.fire + 1); break;
    case PU_SPEED: p.speed = Math.min(MAX_SPEED, q(p.speed + SPEED_STEP)); break;
    case PU_KICK: p.kick = true; break;
    case PU_HEART: p.lives = Math.min(MAX_LIVES, p.lives + 1); break;
    case PU_STAR: p.invuln = Math.max(p.invuln, sec(6)); break;
    case PU_SHIELD: p.shield = Math.max(p.shield, sec(12)); break;
    case PU_GHOST: p.fly = Math.max(p.fly, sec(5)); break;
    case PU_MAXFIRE: p.fire = MAX_FIRE; break;
    case PU_CLOCK: p.cd = 0; break;
    case PU_MINE: {
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      const b = bombAt(s, x, y);
      if (b) b.fuse = 0;
      else s.bombs.push({ id: s.nextId++, owner: 0, x, y, fuse: 0, range: 1, passers: [], slide: NONE, slideT: 0 });
      break;
    }
    case PU_SKULL:
      p.curse = 1 + Math.floor(rand(s) * 4);
      p.curseT = sec(8);
      s.events.push({ e: 'curse', id: p.id, curse: p.curse });
      break;
    case PU_TURBO: p.boost = Math.max(p.boost, sec(4)); break;
    case PU_PIERCE: p.pierce = true; break;
    case PU_BOMBBAG: p.bombs = Math.min(MAX_BOMBS, p.bombs + 2); break;
    case PU_MYSTERY: {
      const pool = [PU_BOMB, PU_FIRE, PU_SPEED, PU_STAR, PU_SHIELD, PU_MAXFIRE, PU_BOMBBAG, PU_TURBO, PU_PIERCE, PU_HEART, PU_SKULL];
      applyPowerup(s, p, pool[Math.floor(rand(s) * pool.length)]);
      break;
    }
    case PU_FREEZE:
      for (const o of s.players) if (o.alive && o.id !== p.id && o.invuln === 0) o.stun = Math.max(o.stun, sec(1.5));
      break;
    case PU_MAGNET:
      {
        // primero se separan y luego se aplican (otro imán atraído no debe tocar la lista a medias)
        const near = (pu: { x: number; y: number; kind: number }) =>
          !BAD_ITEMS.includes(pu.kind) && pu.kind !== PU_MAGNET && Math.abs(pu.x - p.x) + Math.abs(pu.y - p.y) <= 4;
        const got = s.powerups.filter(near);
        s.powerups = s.powerups.filter((pu) => !near(pu));
        for (const pu of got) {
          applyPowerup(s, p, pu.kind);
          s.events.push({ e: 'pick', id: p.id, kind: pu.kind });
        }
      }
      break;
    case PU_INVIS: p.hide = Math.max(p.hide, sec(6)); break;
    case PU_TELEPORT: {
      const t = farTile(s, p);
      if (t !== null) {
        p.x = t % W;
        p.y = Math.floor(t / W);
        p.port = -1;
        p.invuln = Math.max(p.invuln, sec(1));
        s.events.push({ e: 'warp', id: p.id });
      }
      break;
    }
  }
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
      applyPowerup(s, p, pu.kind);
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
      applyPowerup(s, p, kind);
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
    if (p.curseT > 0 && --p.curseT === 0) p.curse = 0;
    if (p.fly > 0) {
      p.fly--;
      if (p.fly === 0 && tileAt(s, Math.round(p.x), Math.round(p.y)) !== T_EMPTY) p.fly = 1;
    }
    p.moving = inp.dir !== NONE;
    if (inp.dir !== NONE) {
      p.facing = effDir(s, inp.dir, p);
      movePlayer(s, p, inp.dir, true);
    }
    if (inp.bomb || (p.curse === CURSE_AUTOBOMB && p.curseT > 0 && s.tick % 20 === 0)) placeBomb(s, p, Math.round(p.x), Math.round(p.y));
    if (evOn(s, 'hyper') && p.cd > 0) p.cd = Math.max(0, p.cd - 2);
    if (inp.ability && p.cd === 0 && !evOn(s, 'noabil') && !evOn(s, 'truce') && useAbility(s, p)) {
      p.cd = sec(getChar(p.char).cooldown);
      s.events.push({ e: 'ability', id: p.id });
    }
    for (const b of s.bombs) if (b.passers.length) b.passers = b.passers.filter((id) => id !== p.id || overlaps(p, b.x, b.y));
    const tx = Math.round(p.x);
    const ty = Math.round(p.y);
    const pi = s.powerups.findIndex((pu) => pu.x === tx && pu.y === ty);
    if (pi >= 0) {
      const [pu] = s.powerups.splice(pi, 1);
      applyPowerup(s, p, pu.kind);
      if (evOn(s, 'double') && pu.kind !== PU_HEART) applyPowerup(s, p, pu.kind);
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
    // bombas congeladas no avanzan; en cámara lenta la mecha va a la mitad
    if (!evOn(s, 'freeze') && !evOn(s, 'paralysis') && !(evOn(s, 'slowmo') && s.tick % 2 === 0)) b.fuse--;
    else if (b.fuse <= 0) b.fuse = 0;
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
