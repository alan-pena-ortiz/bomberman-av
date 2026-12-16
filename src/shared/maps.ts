import {
  W, H, T_EMPTY, T_WALL, T_BLOCK, DX, DY, SPAWNS, LAYOUTS, RULES, THEMES, F_NONE, F_ICE, F_MUD, F_BUSH, F_PORTAL,
  PU_BOMB, PU_FIRE, PU_SPEED, PU_KICK, SPEED_STEP, MAX_SPEED,
} from './constants.ts';
import type { GameState } from './types.ts';
import { rand, q } from './game.ts';

/** Nombres de las formas de mapa. */
export const LAYOUT_NAMES = [
  'Clásico', 'Arena abierta', 'Gran cruz', 'Anillos', 'Cuatro cuartos', 'Diagonales',
  'Islas', 'Laberinto', 'Ajedrez', 'Escasez', 'Fortaleza', 'Pasillos',
];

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
const border = (x: number, y: number) => x === 0 || y === 0 || x === W - 1 || y === H - 1;

/** Casillas de salida y sus vecinas: siempre libres. */
export function spawnSafe(): Set<number> {
  const safe = new Set<number>();
  for (const [sx, sy] of SPAWNS) {
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) safe.add((sy + dy) * W + sx + dx);
  }
  return safe;
}

/** Casillas no-muro alcanzables desde la primera salida (los bloques se pueden romper). */
function reachable(grid: number[]): Set<number> {
  const start = SPAWNS[0][1] * W + SPAWNS[0][0];
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const c = queue.pop()!;
    for (let d = 1; d <= 4; d++) {
      const n = c + DX[d] + DY[d] * W;
      if (n < 0 || n >= W * H || seen.has(n) || grid[n] === T_WALL) continue;
      seen.add(n);
      queue.push(n);
    }
  }
  return seen;
}

/** Arma el tablero según s.layout (y un poco según el escenario). */
export function buildMap(s: GameState): void {
  const L = s.layout % LAYOUTS;
  const safe = spawnSafe();
  const g = s.grid;
  const cx = (W - 1) / 2; // 7
  const cy = (H - 1) / 2; // 6
  // 1) muros
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let wall = border(x, y) || pillar(x, y);
      if (L === 1 && Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 2 && !border(x, y)) wall = false; // arena al centro
      if (L === 6 && !border(x, y)) wall = (x % 4 === 3 || x % 4 === 0) && x > 1 && x < W - 2 && y % 4 === 3; // islas de 2x1
      if (L === 4 && !border(x, y)) {
        // cuatro cuartos con puertas
        if (x === cx && ![3, cy, 9].includes(y)) wall = true;
        if (y === cy && ![3, cx, 11].includes(x)) wall = true;
      }
      g[i] = wall && !safe.has(i) ? T_WALL : border(x, y) ? T_WALL : T_EMPTY;
    }
  }
  // laberinto: se alargan algunos pilares sin cerrar el mapa
  if (L === 7) {
    const cand: number[] = [];
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) if (odd(x) !== odd(y) && !safe.has(y * W + x)) cand.push(y * W + x);
    for (let k = 0; k < 26 && cand.length; k++) {
      const t = cand.splice(Math.floor(rand(s) * cand.length), 1)[0];
      g[t] = T_WALL;
      const r = reachable(g);
      let ok = true;
      for (let i = 0; i < W * H && ok; i++) if (g[i] !== T_WALL && !r.has(i)) ok = false;
      if (!ok) g[t] = T_EMPTY;
    }
  }
  // 2) bloques
  const density = [0.72, 0.62, 0.74, 0.85, 0.62, 0.9, 0.55, 0.6, 0.95, 0.3, 0.5, 0.8][L];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (g[i] !== T_EMPTY || safe.has(i)) continue;
      const ring = Math.max(Math.abs(x - cx), Math.abs(y - cy));
      let p = density;
      if (L === 2 && (x === cx || y === cy)) p = 0.08; // gran cruz libre
      if (L === 3) p = ring === 1 || ring === 4 ? 0.12 : 0.88; // anillos de bloques
      if (L === 5) p = (x + y) % 4 === 0 || (x - y + 40) % 4 === 0 ? 0.95 : 0.15; // diagonales
      if (L === 8) p = (x + y) % 2 === 1 ? 0.95 : 0; // ajedrez: cruces libres
      if (L === 10) {
        if (Math.abs(x - cx) <= 1 && Math.abs(y - cy) <= 1) p = 0; // tesoro
        else if (Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 2) p = 1; // muralla
      }
      if (L === 11 && (y === 3 || y === 9 || x === cx)) p = 0.05; // pasillos
      if (rand(s) < p) g[i] = T_BLOCK;
    }
  }
  // 3) casillas aisladas se vuelven muro
  const r = reachable(g);
  for (let i = 0; i < W * H; i++) if (g[i] !== T_WALL && !r.has(i)) g[i] = T_WALL;
  // 4) premios de inicio
  if (L === 10) {
    for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0]]) {
      const x = cx + dx;
      const y = cy + dy;
      if (g[y * W + x] === T_EMPTY) s.powerups.push({ x, y, kind: [PU_BOMB, PU_FIRE, PU_SPEED][Math.floor(rand(s) * 3)] });
    }
  }
  if (L === 9) {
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
  s.floor = new Array(W * H).fill(F_NONE);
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
          if (s.grid[i] === T_WALL) continue;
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
    const safe = spawnSafe();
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
