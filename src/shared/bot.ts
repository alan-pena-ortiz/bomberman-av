import { W, H, FUSE_TICKS, FLAME_TICKS, T_EMPTY, T_WALL, T_BLOCK, NONE, UP, DOWN, LEFT, RIGHT, DX, DY, SUDDEN_DEATH_TICK } from './constants.ts';
import type { Bomb, GameState, Input, Player } from './types.ts';
import { rand, tileAt, bombAt, SPIRAL } from './game.ts';

export interface Brain {
  rng: number;
  aggression: number;
}

export function createBrain(seed: number): Brain {
  const b = { rng: seed | 0, aggression: 0 };
  b.aggression = 0.45 + rand(b) * 0.4;
  return b;
}

interface Danger {
  start: number[]; // ticks hasta que hay fuego (Infinity = seguro)
  end: number[]; // ticks hasta que se apaga
}

function blastTiles(s: GameState, b: { x: number; y: number; range: number }): number[] {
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

export function computeDanger(s: GameState, extra?: Bomb): Danger {
  const bombs = extra ? [...s.bombs, extra] : s.bombs;
  const fuse = bombs.map((b) => b.fuse);
  const blasts = bombs.map((b) => blastTiles(s, b));
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < bombs.length; i++) {
      for (let j = 0; j < bombs.length; j++) {
        if (i !== j && fuse[i] < fuse[j] && blasts[i].includes(bombs[j].y * W + bombs[j].x)) {
          fuse[j] = fuse[i];
          changed = true;
        }
      }
    }
  }
  const start = new Array(W * H).fill(Infinity);
  const end = new Array(W * H).fill(-Infinity);
  bombs.forEach((_, i) => {
    for (const t of blasts[i]) {
      start[t] = Math.min(start[t], fuse[i]);
      end[t] = Math.max(end[t], fuse[i] + FLAME_TICKS);
    }
  });
  for (const f of s.flames) {
    const t = f.y * W + f.x;
    start[t] = 0;
    end[t] = Math.max(end[t], f.t);
  }
  if (s.tick >= SUDDEN_DEATH_TICK - 40) {
    for (let k = s.sd; k < Math.min(SPIRAL.length, s.sd + 10); k++) {
      const [x, y] = SPIRAL[k];
      start[y * W + x] = 0;
      end[y * W + x] = Infinity;
    }
  }
  return { start, end };
}

const unsafeAt = (dg: Danger, t: number, time: number) => time >= dg.start[t] - 3 && time <= dg.end[t] + 1;
const isSafe = (dg: Danger, t: number) => dg.start[t] === Infinity;

interface Reach {
  dist: number[];
  first: number[]; // primera casilla del camino
}

function bfs(s: GameState, p: Player, dg: Danger, avoidAllDanger: boolean, origin: number): Reach {
  const dist = new Array(W * H).fill(-1);
  const first = new Array(W * H).fill(-1);
  const tpt = 1 / p.speed;
  dist[origin] = 0;
  first[origin] = origin;
  const queue = [origin];
  while (queue.length) {
    const c = queue.shift()!;
    const cx = c % W;
    const cy = (c / W) | 0;
    for (let d = 1; d <= 4; d++) {
      const nx = cx + DX[d];
      const ny = cy + DY[d];
      const n = ny * W + nx;
      if (dist[n] >= 0 || tileAt(s, nx, ny) !== T_EMPTY || bombAt(s, nx, ny)) continue;
      const arrival = (dist[c] + 1) * tpt + 2;
      if (avoidAllDanger ? !isSafe(dg, n) : unsafeAt(dg, n, arrival)) continue;
      dist[n] = dist[c] + 1;
      first[n] = c === origin ? n : first[c];
      queue.push(n);
    }
  }
  return { dist, first };
}

function enemyInBlast(s: GameState, p: Player, x: number, y: number): boolean {
  const tiles = blastTiles(s, { x, y, range: p.fire });
  return s.players.some((o) => o.alive && o.id !== p.id && tiles.includes(Math.round(o.y) * W + Math.round(o.x)));
}

function nextToBlock(s: GameState, x: number, y: number): boolean {
  for (let d = 1; d <= 4; d++) if (tileAt(s, x + DX[d], y + DY[d]) === T_BLOCK) return true;
  return false;
}

function canEscape(s: GameState, p: Player, x: number, y: number, fuse = FUSE_TICKS): boolean {
  const hypo: Bomb = { id: -1, owner: p.id, x, y, fuse, range: p.fire, passers: [], slide: NONE, slideT: 0 };
  const dg = computeDanger(s, hypo);
  const origin = y * W + x;
  const r = bfs(s, p, dg, false, origin);
  for (let t = 0; t < W * H; t++) if (r.dist[t] > 0 && isSafe(dg, t)) return true;
  return false;
}

function dirToward(p: Player, tile: number): number {
  const tx = tile % W;
  const ty = (tile / W) | 0;
  const cx = Math.round(p.x);
  const cy = Math.round(p.y);
  if (tx === cx && ty === cy) {
    if (Math.abs(p.x - cx) > 0.02) return p.x < cx ? RIGHT : LEFT;
    if (Math.abs(p.y - cy) > 0.02) return p.y < cy ? DOWN : UP;
    return NONE;
  }
  if (tx > cx) return RIGHT;
  if (tx < cx) return LEFT;
  return ty > cy ? DOWN : UP;
}

export function botInput(s: GameState, p: Player, brain: Brain): Input {
  const out: Input = { dir: NONE, bomb: false, ability: false };
  if (!p.alive || s.phase !== 'play') return out;
  const cx = Math.round(p.x);
  const cy = Math.round(p.y);
  const here = cy * W + cx;
  const dg = computeDanger(s);
  const enemies = s.players.filter((o) => o.alive && o.id !== p.id);

  // 1) Huir si la casilla actual va a explotar.
  if (!isSafe(dg, here)) {
    const r = bfs(s, p, dg, false, here);
    let best = -1;
    for (let t = 0; t < W * H; t++) if (r.dist[t] > 0 && isSafe(dg, t) && (best < 0 || r.dist[t] < r.dist[best])) best = t;
    if (best >= 0) {
      out.dir = dirToward(p, r.first[best]);
      return out;
    }
    if (p.cd === 0) {
      if (p.char === 'ben' || p.char === 'steven' || p.char === 'blossom') out.ability = true;
      if (p.char === 'finn') {
        for (let d = 1; d <= 4; d++) {
          const tx = cx + DX[d] * 2;
          const ty = cy + DY[d] * 2;
          if (tileAt(s, tx, ty) === T_EMPTY && !bombAt(s, tx, ty) && isSafe(dg, ty * W + tx)) {
            out.dir = d;
            out.ability = true;
            break;
          }
        }
      }
    }
    if (out.dir === NONE) out.dir = dirToward(p, here);
    return out;
  }

  const centered = Math.abs(p.x - cx) < 0.05 && Math.abs(p.y - cy) < 0.05;
  const myBombs = s.bombs.filter((b) => b.owner === p.id).length;

  // 2) Habilidades ofensivas / utilitarias.
  if (p.cd === 0 && rand(brain) < 0.15) {
    if (p.char === 'chowder' && s.powerups.some((pu) => Math.hypot(pu.x - p.x, pu.y - p.y) <= 4)) {
      out.ability = true;
      return out;
    }
    if ((p.char === 'jake' || p.char === 'gumball') && myBombs < p.bombs) {
      const f = p.facing || DOWN;
      const lineHit = enemies.some((o) => {
        const ox = Math.round(o.x) - cx;
        const oy = Math.round(o.y) - cy;
        const along = ox * DX[f] + oy * DY[f];
        const side = DX[f] !== 0 ? oy : ox;
        return side === 0 && along > 0 && along <= 4;
      });
      if (lineHit) {
        out.ability = true;
        return out;
      }
    }
  }

  // 3) Poner bomba si sirve y hay escape.
  if (centered && myBombs < p.bombs && !bombAt(s, cx, cy) && rand(brain) < brain.aggression) {
    const hitsEnemy = enemyInBlast(s, p, cx, cy);
    if ((hitsEnemy || nextToBlock(s, cx, cy))) {
      const quick = p.char === 'dexter' && hitsEnemy && p.cd === 0;
      if (canEscape(s, p, cx, cy, quick ? 18 : FUSE_TICKS)) {
        if (quick) out.ability = true;
        else out.bomb = true;
        return out;
      }
    }
  }

  // 4) Elegir destino.
  const r = bfs(s, p, dg, true, here);
  let best = -1;
  let bestScore = -Infinity;
  for (let t = 0; t < W * H; t++) {
    const dd = r.dist[t];
    if (dd < 0) continue;
    const x = t % W;
    const y = (t / W) | 0;
    let score = -Infinity;
    if (s.powerups.some((pu) => pu.x === x && pu.y === y)) score = 100 - dd * 4;
    if (myBombs < p.bombs) {
      if (enemyInBlast(s, p, x, y)) score = Math.max(score, 70 - dd * 3);
      else if (nextToBlock(s, x, y)) score = Math.max(score, 45 - dd * 3);
    }
    if (score === -Infinity && enemies.length) {
      const near = Math.min(...enemies.map((o) => Math.abs(o.x - x) + Math.abs(o.y - y)));
      score = -near - dd * 0.2;
    }
    score += rand(brain) * 2;
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  if (best >= 0) out.dir = dirToward(p, r.first[best]);
  return out;
}
