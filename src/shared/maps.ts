import {
  W, H, T_EMPTY, T_WALL, T_BLOCK, DX, DY, LAYOUTS, RULES, THEMES, F_NONE, F_ICE, F_MUD, F_BUSH, F_PORTAL, F_VOID,
  PU_BOMB, PU_FIRE, PU_SPEED, PU_KICK, SPEED_STEP, MAX_SPEED,
} from './constants.ts';
import type { GameState } from './types.ts';
import { rand, q } from './game.ts';

type Shape =
  | 'full' | 'mid' | 'small' | 'tiny' | 'wide' | 'tall' | 'diamond' | 'circle' | 'cross' | 'donut' | 'hourglass'
  | 'bowtie' | 'twin' | 'H' | 'U' | 'frame' | 'octagon' | 'heart' | 'X' | 'T' | 'band' | 'islands4';
type Pattern =
  | 'classic' | 'open' | 'sparse' | 'rocks' | 'maze' | 'checker' | 'scarce' | 'rings'
  | 'arena' | 'bigcross' | 'rooms' | 'diag' | 'islands' | 'fortress' | 'corridors';

/** Todos los mapas: forma (contorno y tamaño) + patrón de muros y bloques. */
export const MAPS: { name: string; shape: Shape; pat: Pattern; d: number }[] = [
  { name: 'Clásico', shape: 'full', pat: 'classic', d: 0.72 },
  { name: 'Arena abierta', shape: 'full', pat: 'arena', d: 0.62 },
  { name: 'Gran cruz', shape: 'full', pat: 'bigcross', d: 0.74 },
  { name: 'Anillos', shape: 'full', pat: 'rings', d: 0.85 },
  { name: 'Cuatro cuartos', shape: 'full', pat: 'rooms', d: 0.62 },
  { name: 'Diagonales', shape: 'full', pat: 'diag', d: 0.9 },
  { name: 'Islas', shape: 'full', pat: 'islands', d: 0.55 },
  { name: 'Laberinto', shape: 'full', pat: 'maze', d: 0.6 },
  { name: 'Ajedrez', shape: 'full', pat: 'checker', d: 0.95 },
  { name: 'Escasez', shape: 'full', pat: 'scarce', d: 0.3 },
  { name: 'Fortaleza', shape: 'full', pat: 'fortress', d: 0.5 },
  { name: 'Pasillos', shape: 'full', pat: 'corridors', d: 0.8 },
  // --- formas y tamaños nuevos
  { name: 'Mini clásico', shape: 'mid', pat: 'classic', d: 0.7 },
  { name: 'Cuartito', shape: 'small', pat: 'classic', d: 0.62 },
  { name: 'Ring de boxeo', shape: 'tiny', pat: 'open', d: 0.3 },
  { name: 'Pasarela', shape: 'wide', pat: 'classic', d: 0.7 },
  { name: 'Torre', shape: 'tall', pat: 'classic', d: 0.7 },
  { name: 'Diamante', shape: 'diamond', pat: 'classic', d: 0.7 },
  { name: 'Diamante abierto', shape: 'diamond', pat: 'open', d: 0.5 },
  { name: 'Coliseo', shape: 'circle', pat: 'classic', d: 0.7 },
  { name: 'Arena redonda', shape: 'circle', pat: 'open', d: 0.45 },
  { name: 'Gran Más', shape: 'cross', pat: 'classic', d: 0.7 },
  { name: 'Cruz abierta', shape: 'cross', pat: 'open', d: 0.5 },
  { name: 'Dona', shape: 'donut', pat: 'classic', d: 0.7 },
  { name: 'Dona laberinto', shape: 'donut', pat: 'maze', d: 0.6 },
  { name: 'Reloj de arena', shape: 'hourglass', pat: 'classic', d: 0.7 },
  { name: 'Moño', shape: 'bowtie', pat: 'classic', d: 0.7 },
  { name: 'Gemelos', shape: 'twin', pat: 'classic', d: 0.7 },
  { name: 'Gemelos abiertos', shape: 'twin', pat: 'open', d: 0.45 },
  { name: 'Letra H', shape: 'H', pat: 'classic', d: 0.7 },
  { name: 'Herradura', shape: 'U', pat: 'classic', d: 0.7 },
  { name: 'Marco', shape: 'frame', pat: 'classic', d: 0.7 },
  { name: 'Pista de carreras', shape: 'frame', pat: 'open', d: 0.3 },
  { name: 'Octágono', shape: 'octagon', pat: 'classic', d: 0.72 },
  { name: 'Octágono ajedrez', shape: 'octagon', pat: 'checker', d: 0.95 },
  { name: 'Corazón', shape: 'heart', pat: 'classic', d: 0.65 },
  { name: 'Equis', shape: 'X', pat: 'open', d: 0.55 },
  { name: 'Letra T', shape: 'T', pat: 'classic', d: 0.7 },
  { name: 'Diagonal', shape: 'band', pat: 'open', d: 0.5 },
  { name: 'Archipiélago', shape: 'islands4', pat: 'classic', d: 0.7 },
  { name: 'Mini laberinto', shape: 'mid', pat: 'maze', d: 0.6 },
  { name: 'Mini ajedrez', shape: 'mid', pat: 'checker', d: 0.95 },
  { name: 'Mini escasez', shape: 'small', pat: 'scarce', d: 0.3 },
  { name: 'Pasarela laberinto', shape: 'wide', pat: 'maze', d: 0.6 },
  { name: 'Torre de anillos', shape: 'tall', pat: 'rings', d: 0.85 },
  { name: 'Coliseo ajedrez', shape: 'circle', pat: 'checker', d: 0.95 },
  { name: 'Diamante laberinto', shape: 'diamond', pat: 'maze', d: 0.6 },
  { name: 'Pilares dispersos', shape: 'full', pat: 'sparse', d: 0.7 },
  { name: 'Rocas sueltas', shape: 'full', pat: 'rocks', d: 0.62 },
  { name: 'Cantera', shape: 'mid', pat: 'rocks', d: 0.55 },
  { name: 'Gran arena', shape: 'full', pat: 'open', d: 0.55 },
  { name: 'Cuartito abierto', shape: 'small', pat: 'open', d: 0.4 },
  { name: 'Dona abierta', shape: 'donut', pat: 'open', d: 0.45 },
  { name: 'Reloj abierto', shape: 'hourglass', pat: 'open', d: 0.45 },
  { name: 'Moño laberinto', shape: 'bowtie', pat: 'maze', d: 0.6 },
  { name: 'Gemelos ajedrez', shape: 'twin', pat: 'checker', d: 0.95 },
  { name: 'Herradura abierta', shape: 'U', pat: 'open', d: 0.45 },
  { name: 'Marco laberinto', shape: 'frame', pat: 'maze', d: 0.6 },
  { name: 'Equis clásica', shape: 'X', pat: 'classic', d: 0.7 },
  { name: 'Torre abierta', shape: 'tall', pat: 'open', d: 0.45 },
  { name: 'Pasarela de anillos', shape: 'wide', pat: 'rings', d: 0.85 },
  { name: 'Archipiélago abierto', shape: 'islands4', pat: 'open', d: 0.45 },
];

/** Nombres de los mapas. */
export const LAYOUT_NAMES = MAPS.map((m) => m.name);

export const RULE_NONE = 0;
export const RULE_BOMBS = 1;
export const RULE_FIRE = 2;
export const RULE_KICK = 3;
export const RULE_SPEED = 4;
export const RULE_SHORT = 5;
export const RULE_LOOT = 6;
export const RULE_CHAOS = 7;
export const RULE_LIFE = 8;

/** Reglas especiales de ronda. */
export const RULE_NAMES = [
  '',
  '💣 Bombarderos: todos empiezan con 3 bombas',
  '🔥 Fuego total: explosiones enormes',
  '👟 Patada libre: todos pueden patear bombas',
  '⚡ Velocistas: todos van rapidísimo',
  '🧨 Mecha corta: las bombas explotan antes',
  '🎰 Botín: los bloques sueltan muchos poderes',
  '🎪 Caos: eventos sorpresa sin parar',
  '❤️ Vida extra: todos con 4 vidas',
];

const odd = (n: number) => n % 2 === 1;
const pillar = (x: number, y: number) => x % 2 === 0 && y % 2 === 0;
const CX = (W - 1) / 2; // 7
const CY = (H - 1) / 2; // 6

/** ¿La casilla (x, y) es parte del área de juego de la forma? (sin contar el muro de contorno) */
function inShape(shape: Shape, x: number, y: number): boolean {
  if (x < 1 || y < 1 || x > W - 2 || y > H - 2) return false;
  const ax = Math.abs(x - CX);
  const ay = Math.abs(y - CY);
  switch (shape) {
    case 'full': return true;
    case 'mid': return ax <= 5 && ay <= 4;
    case 'small': return ax <= 5 && ay <= 3;
    case 'tiny': return ax <= 4 && ay <= 3;
    case 'wide': return ay <= 3;
    case 'tall': return ax <= 4;
    case 'diamond': return ax / 6.6 + ay / 5.6 <= 1.05;
    case 'circle': return (ax / 6.4) ** 2 + (ay / 5.4) ** 2 <= 1.05;
    case 'cross': return ax <= 2 || ay <= 2;
    case 'donut': return !(ax <= 2 && ay <= 1);
    case 'hourglass': return ax <= 1.5 + ay * 1.1;
    case 'bowtie': return ay <= 1.5 + ax * 0.75;
    case 'twin': return ax >= 2 || y === 3 || y === 9;
    case 'H': return ax >= 3 || ay <= 1;
    case 'U': return ax >= 3 || y >= 8;
    case 'frame': return ax >= 3 || ay >= 2;
    case 'octagon': return ax + ay <= 10;
    case 'heart': {
      const X = (x - CX) / 6.2;
      const Y = (CY + 0.6 - y) / 5.2 + 0.25;
      return (X * X + Y * Y - 1) ** 3 - X * X * Y ** 3 <= 0.02;
    }
    case 'X': return Math.abs((x - CX) * 0.85 - (y - CY)) <= 2.2 || Math.abs((x - CX) * 0.85 + (y - CY)) <= 2.2;
    case 'T': return y <= 4 || ax <= 2;
    case 'band': return Math.abs((x - 1) * 0.83 - (y - 1)) <= 3.2;
    case 'islands4': return ((x <= 5 || x >= 9) && (y <= 4 || y >= 8)) || ax + ay <= 4;
  }
}

/** Casillas de salida y sus vecinas: siempre libres. */
export function spawnSafe(s: { spawns: [number, number][] }): Set<number> {
  const safe = new Set<number>();
  for (const [sx, sy] of s.spawns) {
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) safe.add((sy + dy) * W + sx + dx);
  }
  return safe;
}

/** Casillas no-muro alcanzables desde la primera salida (los bloques se pueden romper). */
function reachable(s: GameState): Set<number> {
  const [sx, sy] = s.spawns[0];
  const start = sy * W + sx;
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const c = queue.pop()!;
    for (let d = 1; d <= 4; d++) {
      const n = c + DX[d] + DY[d] * W;
      if (n < 0 || n >= W * H || seen.has(n) || s.grid[n] === T_WALL) continue;
      seen.add(n);
      queue.push(n);
    }
  }
  return seen;
}

/** Cuatro salidas lo más separadas posible (esquinas de la forma), con espacio para moverse. */
function findSpawns(play: boolean[]): [number, number][] | null {
  const cands: [number, number][] = [];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (!play[y * W + x] || !odd(x) || !odd(y)) continue;
      let n = 0;
      for (let d = 1; d <= 4; d++) if (play[(y + DY[d]) * W + x + DX[d]]) n++;
      if (n >= 2) cands.push([x, y]);
    }
  }
  const out: [number, number][] = [];
  // mismo orden que antes: arriba-izq, abajo-der, arriba-der, abajo-izq
  for (const [sx, sy] of [[-1, -1], [1, 1], [1, -1], [-1, 1]]) {
    let best: [number, number] | null = null;
    let bestScore = -Infinity;
    for (const c of cands) {
      if (out.some((o) => Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) < 4)) continue;
      const score = sx * (c[0] - CX) + sy * (c[1] - CY) * 1.15;
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (!best) return null;
    out.push(best);
  }
  return out;
}

/** Arma el tablero según s.layout (forma + patrón). */
export function buildMap(s: GameState): void {
  let def = MAPS[s.layout % MAPS.length];
  const play = new Array<boolean>(W * H).fill(false);
  const fillShape = () => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) play[y * W + x] = inShape(def.shape, x, y);
  };
  fillShape();
  let spawns = findSpawns(play);
  if (!spawns) {
    def = MAPS[0];
    s.layout = 0;
    fillShape();
    spawns = findSpawns(play)!;
  }
  s.spawns = spawns;
  const g = s.grid;
  s.floor = new Array(W * H).fill(F_NONE);
  // 1) contorno: lo de fuera de la forma es muro si toca el área de juego, y vacío (no se dibuja) si no
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (play[i]) { g[i] = T_EMPTY; continue; }
      g[i] = T_WALL;
      let touches = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (play[(y + dy) * W + x + dx] && x + dx >= 0 && x + dx < W) touches = true;
      if (!touches) s.floor[i] = F_VOID;
    }
  }
  const safe = spawnSafe(s);
  const P = def.pat;
  // 2) muros interiores
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (!play[i] || safe.has(i)) continue;
      let wall = false;
      if (['classic', 'rocks', 'maze', 'checker', 'scarce', 'rings', 'bigcross', 'diag', 'fortress', 'corridors'].includes(P)) wall = pillar(x, y);
      if (P === 'sparse') wall = x % 4 === 2 && y % 4 === 2;
      if (P === 'arena') wall = pillar(x, y) && !(Math.abs(x - CX) <= 2 && Math.abs(y - CY) <= 2);
      if (P === 'islands') wall = (x % 4 === 3 || x % 4 === 0) && x > 1 && x < W - 2 && y % 4 === 3;
      if (P === 'rooms') {
        wall = pillar(x, y);
        if (x === CX && ![3, CY, 9].includes(y)) wall = true;
        if (y === CY && ![3, CX, 11].includes(x)) wall = true;
      }
      if (wall) g[i] = T_WALL;
    }
  }
  // laberinto / rocas: muros extra sin cerrar el mapa
  if (P === 'maze' || P === 'rocks') {
    const cand: number[] = [];
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (g[i] !== T_EMPTY || safe.has(i)) continue;
        if (P === 'maze' ? odd(x) !== odd(y) : true) cand.push(i);
      }
    }
    const n = P === 'maze' ? Math.round(cand.length * 0.3) : Math.round(cand.length * 0.12);
    for (let k = 0; k < n && cand.length; k++) {
      const t = cand.splice(Math.floor(rand(s) * cand.length), 1)[0];
      g[t] = T_WALL;
      const r = reachable(s);
      let ok = true;
      for (let i = 0; i < W * H && ok; i++) if (g[i] !== T_WALL && !r.has(i)) ok = false;
      if (!ok) g[t] = T_EMPTY;
    }
  }
  // 3) bloques
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (g[i] !== T_EMPTY || safe.has(i)) continue;
      const ring = Math.max(Math.abs(x - CX), Math.abs(y - CY));
      let p = def.d;
      if (P === 'bigcross' && (x === CX || y === CY)) p = 0.08;
      if (P === 'rings') p = ring === 1 || ring === 4 ? 0.12 : 0.88;
      if (P === 'diag') p = (x + y) % 4 === 0 || (x - y + 40) % 4 === 0 ? 0.95 : 0.15;
      if (P === 'checker') p = (x + y) % 2 === 1 ? 0.95 : 0;
      if (P === 'fortress') {
        if (Math.abs(x - CX) <= 1 && Math.abs(y - CY) <= 1) p = 0;
        else if (Math.abs(x - CX) <= 2 && Math.abs(y - CY) <= 2) p = 1;
      }
      if (P === 'corridors' && (y === 3 || y === 9 || x === CX)) p = 0.05;
      if (rand(s) < p) g[i] = T_BLOCK;
    }
  }
  // 4) lo que quedó aislado se vuelve muro
  const r = reachable(s);
  for (let i = 0; i < W * H; i++) if (g[i] !== T_WALL && !r.has(i)) g[i] = T_WALL;
  // 5) premios de inicio
  if (P === 'fortress') {
    for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0]]) {
      const x = CX + dx;
      const y = CY + dy;
      if (g[y * W + x] === T_EMPTY) s.powerups.push({ x, y, kind: [PU_BOMB, PU_FIRE, PU_SPEED][Math.floor(rand(s) * 3)] });
    }
  }
  if (P === 'scarce') {
    const free = emptyTiles(s).filter((t) => !safe.has(t));
    for (let k = 0; k < 6 && free.length; k++) {
      const t = free.splice(Math.floor(rand(s) * free.length), 1)[0];
      s.powerups.push({ x: t % W, y: Math.floor(t / W), kind: [PU_BOMB, PU_FIRE, PU_SPEED, PU_KICK][Math.floor(rand(s) * 4)] });
    }
  }
}

function emptyTiles(s: GameState): number[] {
  const out: number[] = [];
  for (let i = 0; i < W * H; i++) if (s.grid[i] === T_EMPTY) out.push(i);
  return out;
}

/** Manchas de suelo especial (hielo, lodo, arbustos) y portales. */
export function addFeatures(s: GameState): void {
  // probabilidad según el escenario: [hielo, lodo, arbustos, portales]
  const table: number[][] = [
    [0.1, 0.25, 0.85, 0.25], // pradera
    [0.05, 0.8, 0.2, 0.3], // desierto: arenas movedizas
    [0.95, 0.05, 0.1, 0.25], // hielo
    [0.05, 0.6, 0.05, 0.35], // volcán: roca fundida
    [0.3, 0.4, 0.3, 0.4], // dulce
    [0.15, 0.15, 0.3, 0.9], // noche
    [0.1, 0.7, 0.5, 0.25], // playa: arena mojada
    [0.4, 0.05, 0.05, 0.95], // espacio
    [0.05, 0.5, 0.9, 0.4], // ruinas
    [0.1, 0.6, 0.6, 0.6], // halloween
  ];
  const bias = table[s.theme] ?? [0.2, 0.2, 0.4, 0.3];
  const blob = (kind: number, count: number, size: number) => {
    for (let k = 0; k < count; k++) {
      const x0 = 1 + Math.floor(rand(s) * (W - 2));
      const y0 = 1 + Math.floor(rand(s) * (H - 2));
      const rx = size * (0.7 + rand(s) * 0.6);
      const ry = size * (0.6 + rand(s) * 0.5);
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const i = y * W + x;
          if (s.grid[i] === T_WALL || s.floor[i] !== F_NONE) continue;
          if (((x - x0) / rx) ** 2 + ((y - y0) / ry) ** 2 <= 1) s.floor[i] = kind;
        }
      }
    }
  };
  if (rand(s) < bias[0]) blob(F_ICE, 2 + Math.floor(rand(s) * 2), 2.2);
  if (rand(s) < bias[1]) blob(F_MUD, 2 + Math.floor(rand(s) * 2), 1.6);
  if (rand(s) < bias[2]) blob(F_BUSH, 3 + Math.floor(rand(s) * 3), 1.3);
  if (rand(s) < bias[3]) {
    // portales en espejo (de una esquina del mapa a la contraria)
    const safe = spawnSafe(s);
    const pairs = 1 + (rand(s) < 0.45 ? 1 : 0);
    for (let k = 0; k < pairs; k++) {
      for (let tries = 0; tries < 40; tries++) {
        const x = 1 + Math.floor(rand(s) * (W - 2));
        const y = 1 + Math.floor(rand(s) * (H - 2));
        const a = y * W + x;
        const b = (H - 1 - y) * W + (W - 1 - x);
        if (a === b || s.grid[a] === T_WALL || s.grid[b] === T_WALL || safe.has(a) || safe.has(b)) continue;
        if (s.portals.includes(a) || s.portals.includes(b) || Math.abs(x - (W - 1 - x)) + Math.abs(y - (H - 1 - y)) < 6) continue;
        s.grid[a] = s.grid[b] = T_EMPTY;
        openAround(s, a);
        openAround(s, b);
        s.powerups = s.powerups.filter((pu) => pu.y * W + pu.x !== a && pu.y * W + pu.x !== b);
        s.floor[a] = s.floor[b] = F_PORTAL;
        s.portals.push(a, b);
        break;
      }
    }
  }
}

/** Quita los bloques pegados a una casilla (para que un portal nunca te deje encerrado). */
export function openAround(s: GameState, t: number): void {
  for (const d of [1, -1, W, -W]) if (s.grid[t + d] === T_BLOCK) s.grid[t + d] = T_EMPTY;
}

/** Regla de ronda al azar (la mitad de las rondas no tiene). */
export function pickRule(s: GameState): void {
  s.rule = rand(s) < 0.5 ? RULE_NONE : 1 + Math.floor(rand(s) * (RULES - 1));
  for (const p of s.players) {
    if (s.rule === RULE_BOMBS) p.bombs = 3;
    if (s.rule === RULE_FIRE) p.fire = 5;
    if (s.rule === RULE_KICK) p.kick = true;
    if (s.rule === RULE_SPEED) p.speed = Math.min(MAX_SPEED, q(p.speed + SPEED_STEP * 3));
    if (s.rule === RULE_LIFE) p.lives = 4;
  }
}

/** Escenario y forma al azar para la siguiente ronda, sin repetir los de la ronda anterior. */
export function randomMap(prev?: { theme: number; layout: number } | null): { theme: number; layout: number } {
  const roll = (n: number, avoid?: number) => {
    let v = Math.floor(Math.random() * n);
    if (v === avoid) v = (v + 1 + Math.floor(Math.random() * (n - 1))) % n;
    return v;
  };
  return { theme: roll(THEMES, prev?.theme), layout: roll(LAYOUTS, prev?.layout) };
}
