import { W, H, sec, QUICK_FUSE_TICKS, FUSE_TICKS, FLAME_TICKS, T_EMPTY, T_WALL, T_BLOCK, NONE, UP, DOWN, LEFT, RIGHT, DX, DY, SUDDEN_DEATH_TICK } from './constants.ts';
import type { Bomb, GameState, Input, Player } from './types.ts';
import { rand, tileAt, bombAt, SPIRAL, blastTiles, speedOf, moveSpeed } from './game.ts';
import { effDir, evOn, eventDanger, fuseFor } from './events.ts';

/** Ruido estable (0..1) por bot y casilla: distingue a los bots sin que cambien de idea a cada tick. */
function taste(b: Brain, t: number, k = 0): number {
  let h = Math.imul(b.salt ^ (t * 0x9e3779b1) ^ (k * 0x85ebca6b), 0x27d4eb2d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x165667b1);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** Cada bot tiene su propia personalidad y sus propios planes, para que no se comporten igual. */
export interface Brain {
  rng: number;
  aggression: number; // ganas de poner bombas
  greed: number; // ganas de ir por poderes
  goal: number; // casilla a la que va a pasear (-1 = ninguna)
  goalUntil: number;
  apartUntil: number; // tick hasta el que intenta separarse de otro jugador
  lastTick: number;
  salt: number; // gustos propios: preferencia fija por cada casilla
}

export function createBrain(seed: number): Brain {
  const b: Brain = { rng: seed | 0, aggression: 0, greed: 1, goal: -1, goalUntil: 0, apartUntil: 0, lastTick: 0, salt: 0 };
  b.salt = Math.floor(rand(b) * 2 ** 31);
  b.aggression = 0.4 + rand(b) * 0.45;
  b.greed = 0.7 + rand(b) * 0.6;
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
  // Rayos anunciados (tormenta).
  const ed = eventDanger(s);
  if (ed) {
    for (const t of ed.tiles) {
      start[t] = Math.min(start[t], ed.at);
      end[t] = Math.max(end[t], ed.at + FLAME_TICKS);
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
  const tpt = 1 / Math.max(moveSpeed(s, p), speedOf(p) * 0.6);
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
  const hypo: Bomb = { id: -1, owner: p.id, x, y, fuse: Math.min(fuse, fuseFor(s)), range: evOn(s, 'giant') ? p.fire + 3 : p.fire, passers: [], slide: NONE, slideT: 0 };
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
  const out = think(s, p, brain);
  // con los controles al revés el bot compensa
  if (out.dir !== NONE && evOn(s, 'invert')) out.dir = effDir(s, out.dir);
  return out;
}

function think(s: GameState, p: Player, brain: Brain): Input {
  const out: Input = { dir: NONE, bomb: false, ability: false };
  if (!p.alive || s.phase !== 'play') return out;
  if (s.tick < brain.lastTick) { brain.goal = -1; brain.goalUntil = 0; brain.apartUntil = 0; } // ronda nueva
  brain.lastTick = s.tick;
  const cx = Math.round(p.x);
  const cy = Math.round(p.y);
  const here = cy * W + cx;
  const dg = computeDanger(s);
  const enemies = s.players.filter((o) => o.alive && o.id !== p.id && o.hide === 0);
  const others = s.players.filter((o) => o.alive && o.id !== p.id);
  // cuántos jugadores hay pegados a una casilla (para no amontonarse)
  const crowd = (t: number) => {
    const x = t % W;
    const y = (t / W) | 0;
    let n = 0;
    for (const o of others) if (Math.abs(o.x - x) + Math.abs(o.y - y) <= 1.2) n++;
    return n;
  };
  const stacked = others.find((o) => Math.abs(o.x - p.x) < 0.6 && Math.abs(o.y - p.y) < 0.6);
  if (stacked) brain.apartUntil = s.tick + sec(1.2);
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
    let bestCost = Infinity;
    for (let t = 0; t < W * H; t++) {
      if (r.dist[t] <= 0 || !isSafe(dg, t)) continue;
      // el refugio más cercano, pero sin seguir a los demás (cada bot elige el suyo)
      const cost = r.dist[t] + crowd(t) * 2.5 + taste(brain, t) * 0.9;
      if (cost < bestCost) { bestCost = cost; best = t; }
    }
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
  // Plan propio para cuando no hay nada mejor: pasear hacia una zona (cerca de algún rival o al azar).
  const gx = brain.goal % W;
  const gy = (brain.goal / W) | 0;
  if (brain.goal < 0 || s.tick >= brain.goalUntil || r.dist[brain.goal] < 0 || Math.abs(gx - cx) + Math.abs(gy - cy) <= 1) {
    const cands: number[] = [];
    for (let t = 0; t < W * H; t++) if (r.dist[t] >= 3) cands.push(t);
    if (cands.length) {
      const prey = enemies.length && rand(brain) < 0.5 ? enemies[Math.floor(rand(brain) * enemies.length)] : null;
      if (prey) {
        // un lugar a 2-3 casillas del rival elegido (no encima de él)
        const near = cands.filter((t) => {
          const d = Math.abs((t % W) - prey.x) + Math.abs(((t / W) | 0) - prey.y);
          return d >= 2 && d <= 4;
        });
        brain.goal = (near.length ? near : cands)[Math.floor(rand(brain) * (near.length || cands.length))];
      } else brain.goal = cands[Math.floor(rand(brain) * cands.length)];
    } else brain.goal = -1;
    brain.goalUntil = s.tick + sec(2.5 + rand(brain) * 4);
  }
  const goal = brain.goal;
  const apart = s.tick < brain.apartUntil;
  let best = -1;
  let bestScore = -Infinity;
  for (let t = 0; t < W * H; t++) {
    const dd = r.dist[t];
    if (dd < 0) continue;
    const x = t % W;
    const y = (t / W) | 0;
    let score = -Infinity;
    if (s.powerups.some((pu) => pu.x === x && pu.y === y)) score = (100 - dd * 4) * brain.greed;
    if (myBombs < p.bombs) {
      if (enemyInBlast(s, p, x, y)) score = Math.max(score, 70 - dd * 3);
      else if (nextToBlock(s, x, y)) score = Math.max(score, 45 - dd * 3);
    }
    if (score === -Infinity) score = goal >= 0 ? -1.5 * (Math.abs(x - (goal % W)) + Math.abs(y - ((goal / W) | 0))) - dd * 0.2 : -dd;
    score -= crowd(t) * 14;
    if (apart && stacked) score += 3 * (Math.abs(x - stacked.x) + Math.abs(y - stacked.y));
    score += taste(brain, t, brain.goal) * 5;
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  if (best >= 0) out.dir = dirToward(p, r.first[best]);
  return out;
}
