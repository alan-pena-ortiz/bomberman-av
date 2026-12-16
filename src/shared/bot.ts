import { W, H, sec, QUICK_FUSE_TICKS, FUSE_TICKS, FLAME_TICKS, T_EMPTY, T_WALL, T_BLOCK, NONE, UP, DOWN, LEFT, RIGHT, DX, DY, SUDDEN_DEATH_TICK } from './constants.ts';
import type { Bomb, GameState, Input, Player } from './types.ts';
import { rand, tileAt, bombAt, SPIRAL, blastTiles, speedOf } from './game.ts';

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
  // Meteoritos anunciados: explotan como bombas de alcance 1.
  if (s.ev && s.ev.kind === 'meteor' && s.tick <= s.ev.boom) {
    const at = s.ev.boom - s.tick;
    for (const m of s.ev.tiles) {
      for (const t of blastTiles(s, { x: m % W, y: Math.floor(m / W), range: 1 })) {
        start[t] = Math.min(start[t], at);
        end[t] = Math.max(end[t], at + FLAME_TICKS);
      }
    }
  }
  for (const f of s.flames) {
    const t = f.y * W + f.x;
    start[t] = 0;
    end[t] = Math.max(end[t], f.t);
  }
  if (s.tick >= SUDDEN_DEATH_TICK - sec(2)) {
    for (let k = s.sd; k < Math.min(SPIRAL.length, s.sd + 10); k++) {
      const [x, y] = SPIRAL[k];
      start[y * W + x] = 0;
      end[y * W + x] = Infinity;
    }
  }
  return { start, end };
}

const unsafeAt = (dg: Danger, t: number, time: number) => time >= dg.start[t] - sec(0.15) && time <= dg.end[t] + sec(0.05);
const isSafe = (dg: Danger, t: number) => dg.start[t] === Infinity;

interface Reach {
  dist: number[];
  first: number[]; // primera casilla del camino
}

function bfs(s: GameState, p: Player, dg: Danger, avoidAllDanger: boolean, origin: number): Reach {
  const dist = new Array(W * H).fill(-1);
  const first = new Array(W * H).fill(-1);
  const tpt = 1 / speedOf(p);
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
      const arrival = (dist[c] + 1) * tpt + sec(0.1);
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
  return s.players.some((o) => o.alive && o.hide === 0 && o.id !== p.id && tiles.includes(Math.round(o.y) * W + Math.round(o.x)));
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
    const tol = speedOf(p) * 0.6; // "suficientemente centrado": evita vibrar alrededor del centro
    if (Math.abs(p.x - cx) > tol) return p.x < cx ? RIGHT : LEFT;
    if (Math.abs(p.y - cy) > tol) return p.y < cy ? DOWN : UP;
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
  const enemies = s.players.filter((o) => o.alive && o.id !== p.id && o.hide === 0);
  const dist = (o: Player) => Math.hypot(o.x - p.x, o.y - p.y);
  const f = p.facing || DOWN;
  const inLine = (range: number) =>
    enemies.some((o) => {
      const ox = Math.round(o.x) - cx;
      const oy = Math.round(o.y) - cy;
      const along = ox * DX[f] + oy * DY[f];
      const side = DX[f] !== 0 ? oy : ox;
      return side === 0 && along > 0 && along <= range;
    });

  // 1) Huir si la casilla actual va a explotar.
  if (!isSafe(dg, here)) {
    const r = bfs(s, p, dg, false, here);
    let best = -1;
    for (let t = 0; t < W * H; t++) if (r.dist[t] > 0 && isSafe(dg, t) && (best < 0 || r.dist[t] < r.dist[best])) best = t;
    if (best >= 0) {
      out.dir = dirToward(p, r.first[best]);
      if (p.cd === 0 && p.char === 'courage') out.ability = true; // correr con pánico
      return out;
    }
    if (p.cd === 0) {
      const escape = ['ben', 'steven', 'blossom', 'skips', 'hfghost', 'grim', 'knd5', 'rigby', 'blue'];
      if (escape.includes(p.char)) out.ability = true;
      const jump = p.char === 'finn' ? [2] : p.char === 'mordecai' ? [3, 2] : p.char === 'knd4' ? [3, 2, 1] : [];
      for (let d = 1; d <= 4 && !out.ability; d++) {
        for (const n of jump) {
          const tx = cx + DX[d] * n;
          const ty = cy + DY[d] * n;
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

  const centered = Math.abs(p.x - cx) < 0.06 && Math.abs(p.y - cy) < 0.06;
  const myBombs = s.bombs.filter((b) => b.owner === p.id).length;

  // 2) Habilidades ofensivas / utilitarias.
  if (p.cd === 0 && rand(brain) < 0.05) {
    if (p.char === 'chowder' && s.powerups.some((pu) => Math.hypot(pu.x - p.x, pu.y - p.y) <= 4)) {
      out.ability = true;
      return out;
    }
    let use = false;
    switch (p.char) {
      case 'jake':
      case 'gumball':
        use = myBombs < p.bombs && inLine(4);
        break;
      case 'knd3':
        use = inLine(4);
        break;
      case 'mandy':
        use = enemies.some((o) => dist(o) <= 3);
        break;
      case 'knd2':
        use = enemies.some((o) => dist(o) <= 5);
        break;
      case 'knd1':
        use = s.bombs.some((b) => b.owner === p.id && enemies.some((o) => Math.hypot(o.x - b.x, o.y - b.y) <= p.fire)) &&
          !s.bombs.some((b) => b.owner === p.id && blastTiles(s, b).includes(here));
        break;
      case 'jerry':
        use = enemies.some((o) => dist(o) <= 4);
        break;
      case 'scooby':
        use = true;
        break;
      case 'buttercup':
        use = tileAt(s, cx + DX[f], cy + DY[f]) === T_BLOCK;
        break;
      case 'shaggy': {
        let n = 0;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (tileAt(s, cx + ox, cy + oy) === T_BLOCK) n++;
        use = n >= 2;
        break;
      }
    }
    if (use) {
      out.ability = true;
      return out;
    }
  }

  // 3) Poner bomba si sirve y hay escape.
  if (centered && myBombs < p.bombs && !bombAt(s, cx, cy) && rand(brain) < brain.aggression) {
    const hitsEnemy = enemyInBlast(s, p, cx, cy);
    if ((hitsEnemy || nextToBlock(s, cx, cy))) {
      const quick = p.char === 'dexter' && hitsEnemy && p.cd === 0;
      if (canEscape(s, p, cx, cy, quick ? QUICK_FUSE_TICKS : FUSE_TICKS)) {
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
