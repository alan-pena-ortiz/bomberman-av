import {
  W, H, sec, T_EMPTY, T_WALL, T_BLOCK, NONE, SUDDEN_DEATH_TICK, FUSE_TICKS, F_NONE, F_PORTAL,
  PU_BOMB, PU_FIRE, PU_SPEED, PU_KICK, PU_HEART, LIVES, UP, DOWN, LEFT, RIGHT, F_ICE, F_MUD, F_BUSH, F_VOID,
  PU_MINE, PU_SKULL, PU_STAR, RARE_ITEMS, BAD_ITEMS, MAX_BOMBS, MAX_FIRE, MAX_SPEED, FLAME_TICKS, DX, DY,
} from './constants.ts';
import type { GameState, MapEvent, MapEventKind } from './types.ts';
import { rand, bombAt, addFlame, rollPowerup, applyPowerup, farTile, q, blastTiles, tileAt } from './game.ts';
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
  demolition: { name: '🏗️ ¡DEMOLICIÓN!', color: '#ffb36a', w: 2 },
  mirror: { name: '🪞 ¡ESPEJO!', color: '#c8f0ff', w: 2 },
  flip: { name: '🙃 ¡DE CABEZA!', color: '#c8f0ff', w: 2 },
  detonate: { name: '🧨 ¡TODO EXPLOTA!', color: '#ff5a3a', w: 2 },
  longfuse: { name: '🕯️ ¡MECHA LARGA!', color: '#ffe0a0', w: 2 },
  pierce: { name: '🗡️ ¡FUEGO PERFORANTE!', color: '#ff7a3a', w: 3 },
  xblast: { name: '✖️ ¡EXPLOSIONES EN X!', color: '#ff9a5a', w: 3 },
  tinyfire: { name: '🕯️ ¡MINI EXPLOSIONES!', color: '#ffd0a0', w: 2 },
  maxfire: { name: '🌋 ¡FUEGO MÁXIMO!', color: '#ff4a1a', w: 2 },
  bombfree: { name: '💣 ¡BOMBAS INFINITAS!', color: '#ff5252', w: 2 },
  truce: { name: '🕊️ ¡TREGUA!', color: '#ffffff', w: 2 },
  shieldall: { name: '🛡️ ¡ESCUDO PARA TODOS!', color: '#ff9ad8', w: 2 },
  invis: { name: '🫥 ¡TODOS INVISIBLES!', color: '#d0d0ff', w: 2 },
  cdreset: { name: '🔋 ¡HABILIDADES LISTAS!', color: '#7cff8a', w: 2 },
  hyper: { name: '🌀 ¡HABILIDADES TURBO!', color: '#7cf0ff', w: 2 },
  noabil: { name: '🚫 ¡SIN HABILIDADES!', color: '#ff7a7a', w: 2 },
  roulette: { name: '🎲 ¡RULETA DE PODERES!', color: '#ffe14d', w: 3 },
  teleport: { name: '✨ ¡TELETRANSPORTE!', color: '#d08aff', w: 2 },
  magnet: { name: '🧲 ¡IMÁN DE PODERES!', color: '#ff6a6a', w: 2 },
  scatter: { name: '💫 ¡SE REVUELVEN LOS PODERES!', color: '#ffe14d', w: 2 },
  tempwalls: { name: '🧱 ¡MUROS TEMPORALES!', color: '#c0c0d0', w: 2 },
  pillarfall: { name: '🏛️ ¡SE CAEN LOS PILARES!', color: '#d0c0a0', w: 2 },
  lavariver: { name: '🌋 ¡RÍO DE LAVA!', color: '#ff5a1a', w: 3 },
  firecross: { name: '💥 ¡CRUZ DE FUEGO!', color: '#ff6a2a', w: 3 },
  sniper: { name: '🎯 ¡FRANCOTIRADOR!', color: '#ff3b3b', w: 3 },
  boulder: { name: '🪨 ¡ROCA RODANTE!', color: '#c8a070', w: 3 },
  carpet: { name: '✈️ ¡BOMBARDEO!', color: '#ff5252', w: 3 },
  minefield: { name: '💥 ¡CAMPO MINADO!', color: '#ff8a3a', w: 2 },
  skulls: { name: '💀 ¡CALAVERAS MALDITAS!', color: '#e0e0e0', w: 2 },
  stars: { name: '⭐ ¡LLUVIA DE ESTRELLAS!', color: '#ffe14d', w: 2 },
  blackout: { name: '🌑 ¡APAGÓN!', color: '#8a8aa8', w: 2 },
  spotlight: { name: '🔦 ¡REFLECTOR!', color: '#fff3a0', w: 2 },
  tilt: { name: '📐 ¡SE INCLINA EL MAPA!', color: '#a0e0ff', w: 2 },
  dupe: { name: '✖️ ¡PODERES DUPLICADOS!', color: '#7cff8a', w: 2 },
  paralysis: { name: '😵 ¡TODOS PARALIZADOS!', color: '#ffe14d', w: 2 },
  powerswap: { name: '🔀 ¡INTERCAMBIO DE PODERES!', color: '#d08aff', w: 2 },
  leveler: { name: '⚖️ ¡TODOS IGUALES!', color: '#c0e0ff', w: 2 },
  revive: { name: '🧟 ¡REVIVEN LOS CAÍDOS!', color: '#9aff7a', w: 3 },
  bombgift: { name: '🎁 ¡BOMBAS SORPRESA!', color: '#ffe14d', w: 2 },
  trap: { name: '🪤 ¡LOS PODERES SON TRAMPA!', color: '#ff5252', w: 2 },
  blockbombs: { name: '📦 ¡BLOQUES EXPLOSIVOS!', color: '#ff8a3a', w: 3 },
  floorlava: { name: '🔥 ¡EL PISO ES LAVA!', color: '#ff4a1a', w: 2 },
  tornado: { name: '🌪️ ¡TORNADO!', color: '#c0d0e0', w: 3 },
  pinata: { name: '🪅 ¡PIÑATA!', color: '#ff8fc8', w: 3 },
  oddrain: { name: '🎁 ¡OBJETOS RAROS!', color: '#7cf0ff', w: 3 },
  raceway: { name: '🏁 ¡PISTAS DE HIELO!', color: '#bfeaff', w: 2 },
  swamp: { name: '🐊 ¡PANTANO!', color: '#9a7a4a', w: 2 },
  jungle: { name: '🌴 ¡CRECE LA SELVA!', color: '#5ad06a', w: 2 },
  fireworks: { name: '🎆 ¡FUEGOS ARTIFICIALES!', color: '#ff8fc8', w: 3 },
  rollbombs: { name: '🎳 ¡BOMBAS RODANTES!', color: '#ffb36a', w: 2 },
};
export const EVENT_KINDS = Object.keys(EVENT_INFO) as MapEventKind[];

/** ¿Está activo el efecto de un evento? */
export function evOn(s: GameState, kind: MapEventKind): boolean {
  const ev = s.ev;
  return !!ev && ev.kind === kind && s.tick >= ev.boom && s.tick < ev.until;
}

/** Dirección real con los controles al revés. */
export function effDir(s: GameState, dir: number, p?: { curse: number; curseT: number }): number {
  const flip = evOn(s, 'invert') !== (!!p && p.curse === 2 && p.curseT > 0);
  if (dir === NONE || !flip) return dir;
  return dir === UP ? DOWN : dir === DOWN ? UP : dir === LEFT ? RIGHT : LEFT;
}

/** Mecha normal según regla y eventos. */
export function fuseFor(s: GameState): number {
  let f = FUSE_TICKS;
  if (s.rule === 5) f = Math.round(f * 0.65);
  if (evOn(s, 'shortfuse')) f = Math.round(f * 0.5);
  if (evOn(s, 'longfuse')) f = Math.round(f * 1.8);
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
    case 'revive': return s.players.some((p) => !p.alive && p.lives <= 0) && alive.length >= 1;
    case 'detonate': return s.bombs.length >= 2;
    case 'bombgift': return s.bombs.length >= 2;
    case 'trap':
    case 'scatter':
    case 'dupe':
    case 'magnet': return s.powerups.length >= 3;
    case 'powerswap': return alive.length >= 2;
    case 'blockbombs':
    case 'demolition': return freeTiles(s, 'block').length >= 8;
    case 'pillarfall': return interiorWalls(s).length >= 4;
    case 'pinata': return freeTiles(s, 'empty').length >= 10;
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
  if (s.ending > 0 || s.tick < s.nextEv || s.tick > SUDDEN_DEATH_TICK - sec(16)) return;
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
    case 'mirror':
    case 'flip':
    case 'teleport':
      ev.boom = s.tick + sec(2);
      break;
    case 'paralysis':
      ev.boom = s.tick + sec(2);
      ev.until = ev.boom + sec(1.3);
      break;
    case 'sniper':
      ev.tiles = alivePlayers(s).map((p) => Math.round(p.y) * W + Math.round(p.x));
      ev.boom = s.tick + sec(1.6);
      break;
    case 'firecross':
      for (let i = 0; i < W * H; i++) if (s.grid[i] !== T_WALL && (i % W === (W - 1) / 2 || Math.floor(i / W) === (H - 1) / 2)) ev.tiles.push(i);
      ev.boom = s.tick + sec(2);
      break;
    case 'lavariver': {
      const rows = pick(s, Array.from({ length: (H - 1) / 2 }, (_, k) => 1 + k * 2), 1);
      for (const y of rows) for (let x = 1; x < W - 1; x++) if (s.grid[y * W + x] === T_EMPTY) ev.tiles.push(y * W + x);
      ev.boom = s.tick + sec(2);
      ev.until = ev.boom + sec(3);
      break;
    }
    case 'boulder': {
      const y = pick(s, Array.from({ length: (H - 1) / 2 }, (_, k) => 1 + k * 2), 1)[0];
      ev.dir = rand(s) < 0.5 ? RIGHT : LEFT;
      for (let k = 1; k < W - 1; k++) {
        const x = ev.dir === RIGHT ? k : W - 1 - k;
        if (s.floor[y * W + x] !== F_VOID) ev.tiles.push(y * W + x);
      }
      ev.boom = s.tick + sec(2);
      ev.until = ev.boom + ev.tiles.length * sec(0.18) + 1;
      break;
    }
    case 'carpet': {
      const x = pick(s, Array.from({ length: (W - 1) / 2 }, (_, k) => 1 + k * 2), 1)[0];
      for (let y = 1; y < H - 1; y++) if (s.grid[y * W + x] !== T_WALL) ev.tiles.push(y * W + x);
      ev.boom = s.tick + sec(1.5);
      ev.until = ev.boom + ev.tiles.length * sec(0.2) + 1;
      break;
    }
    case 'fireworks':
      ev.tiles = pick(s, freeTiles(s, 'empty'), 9);
      ev.boom = s.tick + sec(0.8);
      ev.until = ev.boom + ev.tiles.length * sec(0.35) + 1;
      break;
    case 'blockbombs':
      ev.tiles = pick(s, freeTiles(s, 'block'), 6);
      ev.boom = s.tick + sec(2);
      break;
    case 'trap':
      ev.tiles = s.powerups.map((p) => p.y * W + p.x);
      ev.boom = s.tick + sec(2);
      break;
    case 'tempwalls': {
      const safe = spawnSafe(s);
      ev.tiles = pick(s, freeTiles(s, 'empty').filter((t) => nearestPlayer(s, t) >= 2 && !safe.has(t)), 8);
      ev.boom = s.tick + sec(1.5);
      ev.until = ev.boom + sec(10);
      break;
    }
    case 'floorlava':
      ev.boom = s.tick + sec(2);
      ev.until = ev.boom + sec(4.8);
      break;
    case 'tornado': {
      const t = pick(s, freeTiles(s, 'empty'), 1)[0];
      if (t !== undefined) ev.tiles = [t];
      ev.boom = s.tick + sec(1);
      ev.until = ev.boom + sec(6);
      break;
    }
    case 'pinata': {
      const cx = (W - 1) / 2;
      const cy = (H - 1) / 2;
      const free = freeTiles(s, 'empty')
        .filter((t) => nearestPlayer(s, t) >= 2)
        .sort((a, b) => Math.abs((a % W) - cx) + Math.abs(Math.floor(a / W) - cy) - (Math.abs((b % W) - cx) + Math.abs(Math.floor(b / W) - cy)));
      if (free.length) {
        ev.tiles = [free[0]];
        s.grid[free[0]] = T_BLOCK;
      }
      lasting(25);
      break;
    }
    case 'raceway':
    case 'swamp': {
      lasting(12);
      if (kind === 'raceway') {
        for (const y of pick(s, Array.from({ length: (H - 1) / 2 }, (_, k) => 1 + k * 2), 2)) {
          for (let x = 1; x < W - 1; x++) if (s.grid[y * W + x] !== T_WALL && s.floor[y * W + x] === F_NONE) ev.tiles.push(y * W + x);
        }
      } else {
        for (const c of pick(s, freeTiles(s, 'empty'), 3)) {
          for (let i = 0; i < W * H; i++) {
            const d = Math.abs((i % W) - (c % W)) + Math.abs(Math.floor(i / W) - Math.floor(c / W));
            if (d <= 2 && s.grid[i] !== T_WALL && s.floor[i] === F_NONE) ev.tiles.push(i);
          }
        }
      }
      ev.tiles = [...new Set(ev.tiles)];
      for (const t of ev.tiles) s.floor[t] = kind === 'raceway' ? F_ICE : F_MUD;
      break;
    }
    case 'longfuse': lasting(12); break;
    case 'pierce': lasting(10); break;
    case 'xblast': lasting(10); break;
    case 'tinyfire': lasting(10); break;
    case 'maxfire': lasting(8); break;
    case 'bombfree': lasting(6); break;
    case 'truce': lasting(6); break;
    case 'hyper': lasting(12); break;
    case 'noabil': lasting(10); break;
    case 'blackout': lasting(10); break;
    case 'spotlight': lasting(10); break;
    case 'rollbombs': lasting(12); break;
    case 'magnet': lasting(10); break;
    case 'tilt':
      lasting(8);
      ev.dir = 1 + Math.floor(rand(s) * 4);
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
      const safe = spawnSafe(s);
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
    case 'demolition': {
      const side = Math.floor(rand(s) * 4);
      for (const t of freeTiles(s, 'block')) {
        const x = t % W;
        const y = Math.floor(t / W);
        const hit = side === 0 ? x < W / 2 : side === 1 ? x > W / 2 : side === 2 ? y < H / 2 : y > H / 2;
        if (!hit) continue;
        s.grid[t] = T_EMPTY;
        ev.tiles.push(t);
        if (rand(s) < 0.25) put(t, rollPowerup(s) || PU_BOMB);
      }
      break;
    }
    case 'detonate':
      for (const b of s.bombs) { b.fuse = Math.min(b.fuse, 1); ev.tiles.push(b.y * W + b.x); }
      break;
    case 'shieldall':
      for (const p of alivePlayers(s)) p.shield = Math.max(p.shield, sec(10));
      break;
    case 'invis':
      for (const p of alivePlayers(s)) p.hide = Math.max(p.hide, sec(6));
      break;
    case 'cdreset':
      for (const p of s.players) p.cd = 0;
      break;
    case 'roulette': {
      const pool = [PU_BOMB, PU_FIRE, PU_SPEED, PU_KICK, ...RARE_ITEMS.filter((k) => k !== PU_MINE)];
      for (const p of alivePlayers(s)) {
        const k = pool[Math.floor(rand(s) * pool.length)];
        applyPowerup(s, p, k);
        s.events.push({ e: 'pick', id: p.id, kind: k });
        ev.tiles.push(Math.round(p.y) * W + Math.round(p.x));
      }
      break;
    }
    case 'scatter': {
      const free = freeTiles(s, 'empty');
      for (const pu of s.powerups) {
        if (!free.length) break;
        const t = free.splice(Math.floor(rand(s) * free.length), 1)[0];
        pu.x = t % W;
        pu.y = Math.floor(t / W);
        ev.tiles.push(t);
      }
      break;
    }
    case 'pillarfall': {
      const walls = interiorWalls(s);
      for (const t of pick(s, walls, Math.ceil(walls.length * 0.35))) {
        s.grid[t] = T_EMPTY;
        ev.tiles.push(t);
        s.events.push({ e: 'crush', x: t % W, y: Math.floor(t / W) });
      }
      break;
    }
    case 'minefield':
      ev.tiles = pick(s, freeTiles(s, 'empty').filter((t) => nearestPlayer(s, t) >= 2), 6);
      for (const t of ev.tiles) put(t, PU_MINE);
      break;
    case 'skulls':
      ev.tiles = pick(s, freeTiles(s, 'empty').filter((t) => nearestPlayer(s, t) >= 2), 3);
      for (const t of ev.tiles) put(t, PU_SKULL);
      break;
    case 'stars':
      ev.tiles = pick(s, freeTiles(s, 'empty').filter((t) => nearestPlayer(s, t) >= 2), 3);
      ev.tiles.forEach((t, i) => put(t, i === 0 ? PU_STAR : goodRare(s)));
      break;
    case 'oddrain':
      ev.tiles = pick(s, freeTiles(s, 'empty').filter((t) => nearestPlayer(s, t) >= 1), 4);
      for (const t of ev.tiles) put(t, goodRare(s));
      break;
    case 'dupe': {
      for (const pu of [...s.powerups]) {
        for (let d = 1; d <= 4; d++) {
          const x = pu.x + DX[d];
          const y = pu.y + DY[d];
          const t = y * W + x;
          if (tileAt(s, x, y) !== T_EMPTY || bombAt(s, x, y) || s.powerups.some((o) => o.x === x && o.y === y) || s.floor[t] === F_PORTAL) continue;
          put(t, pu.kind);
          ev.tiles.push(t);
          break;
        }
      }
      break;
    }
    case 'powerswap': {
      const ps = alivePlayers(s);
      const stats = ps.map((p) => ({ bombs: p.bombs, fire: p.fire, speed: p.speed, kick: p.kick, pierce: p.pierce }));
      const shift = 1 + Math.floor(rand(s) * (ps.length - 1));
      ps.forEach((p, i) => Object.assign(p, stats[(i + shift) % ps.length]));
      break;
    }
    case 'leveler': {
      const ps = alivePlayers(s);
      if (!ps.length) break;
      const avg = (f: (p: (typeof ps)[number]) => number) => ps.reduce((a, p) => a + f(p), 0) / ps.length;
      const bombs = Math.round(avg((p) => p.bombs));
      const fire = Math.round(avg((p) => p.fire));
      const speed = q(avg((p) => p.speed));
      for (const p of ps) { p.bombs = Math.min(MAX_BOMBS, bombs); p.fire = Math.min(MAX_FIRE, fire); p.speed = Math.min(MAX_SPEED, speed); }
      break;
    }
    case 'revive':
      for (const p of s.players) {
        if (p.alive || p.lives > 0) continue;
        p.lives = 1;
        p.respawnAt = s.tick + sec(1);
      }
      break;
    case 'bombgift':
      for (const b of s.bombs) {
        if (s.powerups.some((p) => p.x === b.x && p.y === b.y)) continue;
        put(b.y * W + b.x, [PU_BOMB, PU_FIRE, PU_SPEED, goodRare(s)][Math.floor(rand(s) * 4)]);
        ev.tiles.push(b.y * W + b.x);
      }
      s.bombs = [];
      break;
    case 'jungle': {
      for (const c of pick(s, freeTiles(s, 'empty'), 4)) {
        for (let i = 0; i < W * H; i++) {
          const d = Math.abs((i % W) - (c % W)) + Math.abs(Math.floor(i / W) - Math.floor(c / W));
          if (d <= 1.5 && s.grid[i] !== T_WALL && s.floor[i] === F_NONE) { s.floor[i] = F_BUSH; ev.tiles.push(i); }
        }
      }
      break;
    }
    case 'blessing': { // instantáneo
      const inGame = s.players.filter((p) => p.alive || p.lives > 0);
      const min = Math.min(...inGame.map((p) => p.lives));
      for (const p of inGame) {
        if (p.lives !== min || !p.alive) continue;
        p.shield = Math.max(p.shield, sec(8));
        const k = kinds[Math.floor(rand(s) * kinds.length)];
        applyPowerup(s, p, k);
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
    case 'mirror':
    case 'flip':
      mirrorMap(s, ev.kind === 'mirror');
      break;
    case 'teleport':
      for (const p of alivePlayers(s)) {
        const t = farTile(s, p);
        if (t === null) continue;
        p.x = t % W;
        p.y = Math.floor(t / W);
        p.port = -1;
        p.invuln = Math.max(p.invuln, sec(1));
      }
      break;
    case 'paralysis':
      for (const p of alivePlayers(s)) p.stun = Math.max(p.stun, sec(1.3));
      break;
    case 'sniper':
      for (const t of ev.tiles) {
        const x = t % W;
        const y = Math.floor(t / W);
        if (s.grid[t] === T_WALL) continue;
        const b = bombAt(s, x, y);
        if (b) b.fuse = 0;
        else s.bombs.push({ id: s.nextId++, owner: 0, x, y, fuse: 0, range: 0, passers: [], slide: NONE, slideT: 0 });
      }
      break;
    case 'firecross':
      for (const t of ev.tiles) burnTile(s, t);
      break;
    case 'blockbombs':
      for (const t of ev.tiles) {
        if (s.grid[t] !== T_BLOCK) continue;
        s.grid[t] = T_EMPTY;
        s.bombs.push({ id: s.nextId++, owner: 0, x: t % W, y: Math.floor(t / W), fuse: 0, range: 2, passers: [], slide: NONE, slideT: 0 });
      }
      break;
    case 'trap':
      for (const t of ev.tiles) {
        const x = t % W;
        const y = Math.floor(t / W);
        const i = s.powerups.findIndex((p) => p.x === x && p.y === y);
        if (i < 0 || bombAt(s, x, y)) continue;
        s.powerups.splice(i, 1);
        dropBomb(s, t, sec(1), 2);
      }
      break;
    case 'tempwalls':
      ev.tiles = ev.tiles.filter((t) => {
        const x = t % W;
        const y = Math.floor(t / W);
        if (s.grid[t] !== T_EMPTY || bombAt(s, x, y) || s.powerups.some((p) => p.x === x && p.y === y)) return false;
        if (s.players.some((p) => p.alive && Math.abs(p.x - x) + Math.abs(p.y - y) < 1.8)) return false;
        s.grid[t] = T_WALL;
        return true;
      });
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
  const since = s.tick - ev.boom;
  if (s.tick >= ev.boom && s.tick < ev.until) {
    switch (ev.kind) {
      case 'lavariver':
        for (const t of ev.tiles) if (s.grid[t] === T_EMPTY) addFlame(s, t % W, Math.floor(t / W), 0);
        break;
      case 'boulder': {
        const t = ev.tiles[Math.floor(since / sec(0.18))];
        if (t !== undefined && s.grid[t] !== T_WALL) burnTile(s, t);
        break;
      }
      case 'carpet':
        if (since % sec(0.2) === 0) {
          const t = ev.tiles[since / sec(0.2)];
          if (t !== undefined) dropBomb(s, t, sec(1.2), 1);
        }
        break;
      case 'fireworks':
        if (since % sec(0.35) === 0) {
          const t = ev.tiles[since / sec(0.35)];
          if (t !== undefined) dropBomb(s, t, sec(0.9), 1);
        }
        break;
      case 'floorlava': {
        // cuadros alternados: se queman los de un color, luego los del otro
        const phase = Math.floor(since / sec(1.2));
        if (since % sec(1.2) === 0 && phase < 4) {
          for (let i = 0; i < W * H; i++) {
            const x = i % W;
            const y = Math.floor(i / W);
            if (s.grid[i] === T_EMPTY && (x + y) % 2 === phase % 2) addFlame(s, x, y, 0);
          }
        }
        break;
      }
      case 'tornado':
        if (ev.tiles.length && since % sec(0.35) === 0) {
          const c = ev.tiles[0];
          const opts = [1, -1, W, -W].map((d) => c + d).filter((n) => s.grid[n] !== T_WALL);
          if (opts.length) {
            const n = opts[Math.floor(rand(s) * opts.length)];
            ev.tiles[0] = n;
            if (s.grid[n] === T_BLOCK) {
              s.grid[n] = T_EMPTY;
              s.events.push({ e: 'crush', x: n % W, y: Math.floor(n / W) });
              if (rand(s) < 0.25) s.powerups.push({ x: n % W, y: Math.floor(n / W), kind: rollPowerup(s) || PU_FIRE });
            }
          }
        }
        if (ev.tiles.length) {
          const c = ev.tiles[0];
          for (const p of alivePlayers(s)) {
            if (p.invuln > 0 || Math.abs(p.x - (c % W)) >= 0.7 || Math.abs(p.y - Math.floor(c / W)) >= 0.7) continue;
            const t = farTile(s, p);
            if (t === null) continue;
            p.x = t % W;
            p.y = Math.floor(t / W);
            p.port = -1;
            p.stun = Math.max(p.stun, sec(0.6));
            p.invuln = Math.max(p.invuln, sec(1));
            s.events.push({ e: 'warp', id: p.id });
          }
        }
        break;
      case 'pinata': {
        const t = ev.tiles[0];
        if (t !== undefined && ev.dir === 0 && s.grid[t] !== T_BLOCK && !s.flames.some((f) => f.y * W + f.x === t)) {
          // ¡se rompió! suelta premios alrededor
          ev.dir = 1;
          const spots = [t, ...[1, -1, W, -W, W + 1, W - 1, -W + 1, -W - 1].map((d) => t + d)].filter((n) => s.grid[n] === T_EMPTY && !bombAt(s, n % W, Math.floor(n / W)) && !s.powerups.some((p) => p.y * W + p.x === n));
          for (const n of spots.slice(0, 6)) s.powerups.push({ x: n % W, y: Math.floor(n / W), kind: rand(s) < 0.5 ? goodRare(s) : [PU_BOMB, PU_FIRE, PU_SPEED][Math.floor(rand(s) * 3)] });
          s.events.push({ e: 'evhit', kind: 'pinata' });
          ev.until = s.tick + 1;
        }
        break;
      }
      case 'magnet':
        if (since % sec(0.5) === 0) {
          for (const pu of s.powerups) {
            if (BAD_ITEMS.includes(pu.kind)) continue;
            let best: { x: number; y: number } | null = null;
            let bd = Infinity;
            for (const p of alivePlayers(s)) {
              const d = Math.abs(p.x - pu.x) + Math.abs(p.y - pu.y);
              if (d < bd) { bd = d; best = p; }
            }
            if (!best || bd < 1) continue;
            const dx = Math.sign(Math.round(best.x) - pu.x);
            const dy = Math.sign(Math.round(best.y) - pu.y);
            for (const [mx, my] of [[dx, 0], [0, dy]]) {
              if (!mx && !my) continue;
              const x = pu.x + mx;
              const y = pu.y + my;
              if (tileAt(s, x, y) !== T_EMPTY || bombAt(s, x, y) || s.powerups.some((o) => o.x === x && o.y === y)) continue;
              pu.x = x;
              pu.y = y;
              break;
            }
          }
        }
        break;
      case 'tilt':
        if (since % sec(0.6) === 0) {
          for (const b of s.bombs) if (b.slide === NONE) { b.slide = ev.dir; b.slideT = 0; }
          for (const pu of s.powerups) {
            const x = pu.x + DX[ev.dir];
            const y = pu.y + DY[ev.dir];
            if (tileAt(s, x, y) !== T_EMPTY || bombAt(s, x, y) || s.powerups.some((o) => o.x === x && o.y === y)) continue;
            pu.x = x;
            pu.y = y;
          }
        }
        break;
    }
  }
  if (ev.kind === 'wind' && s.tick < ev.until && (s.tick - ev.at) % sec(1) === sec(0.5)) {
    for (const b of s.bombs) {
      if (b.slide !== NONE) continue;
      b.slide = ev.dir;
      b.slideT = 0;
    }
  }
}

function finish(s: GameState, ev: MapEvent): void {
  if (ev.kind === 'tempwalls') for (const t of ev.tiles) if (s.grid[t] === T_WALL && s.tick < SUDDEN_DEATH_TICK) s.grid[t] = T_EMPTY;
  if (ev.kind === 'raceway' || ev.kind === 'swamp') for (const t of ev.tiles) if (s.floor[t] === F_ICE || s.floor[t] === F_MUD) s.floor[t] = F_NONE;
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

/** Para los bots: casillas que el evento en curso va a quemar, desde cuándo y hasta cuándo (ticks desde ahora). */
export function eventDanger(s: GameState): { tiles: number[]; at: number; end: number }[] {
  const ev = s.ev;
  if (!ev) return [];
  const at = Math.max(0, ev.boom - s.tick);
  const out: { tiles: number[]; at: number; end: number }[] = [];
  const warned = s.tick <= ev.boom;
  switch (ev.kind) {
    case 'storm':
    case 'firecross':
    case 'sniper':
      if (warned) out.push({ tiles: ev.tiles, at, end: at + FLAME_TICKS });
      break;
    case 'lavariver':
    case 'boulder':
      if (s.tick < ev.until) out.push({ tiles: ev.tiles, at, end: ev.until - s.tick + FLAME_TICKS });
      break;
    case 'blockbombs':
    case 'trap':
      if (warned) {
        const tiles: number[] = [];
        for (const t of ev.tiles) tiles.push(...blastTiles(s, { x: t % W, y: Math.floor(t / W), range: 2 }));
        out.push({ tiles, at, end: at + FLAME_TICKS + (ev.kind === 'trap' ? sec(1) : 0) });
      }
      break;
    case 'tornado':
      if (ev.tiles.length && s.tick < ev.until) {
        const c = ev.tiles[0];
        out.push({ tiles: [c, c + 1, c - 1, c + W, c - W], at: 0, end: sec(0.5) });
      }
      break;
  }
  return out;
}

/** Quema una casilla (rompe el bloque si hay, detona bombas). */
function burnTile(s: GameState, t: number): void {
  const x = t % W;
  const y = Math.floor(t / W);
  if (s.grid[t] === T_WALL) return;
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

function dropBomb(s: GameState, t: number, fuse: number, range: number): void {
  const x = t % W;
  const y = Math.floor(t / W);
  if (s.grid[t] !== T_EMPTY || bombAt(s, x, y)) return;
  const passers = s.players.filter((p) => p.alive && Math.abs(p.x - x) < 1 && Math.abs(p.y - y) < 1).map((p) => p.id);
  s.bombs.push({ id: s.nextId++, owner: 0, x, y, fuse, range, passers, slide: NONE, slideT: 0 });
}

/** Un objeto raro bueno al azar. */
function goodRare(s: GameState): number {
  const pool = RARE_ITEMS.filter((k) => !BAD_ITEMS.includes(k));
  return pool[Math.floor(rand(s) * pool.length)];
}

/** Muros interiores (pilares) que se pueden tirar: no son contorno del mapa. */
function interiorWalls(s: GameState): number[] {
  const out: number[] = [];
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const i = y * W + x;
      if (s.grid[i] !== T_WALL || s.floor[i] === F_VOID) continue;
      let edge = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (s.floor[(y + dy) * W + x + dx] === F_VOID) edge = true;
      if (!edge) out.push(i);
    }
  }
  return out;
}

/** Voltea todo el mapa (espejo horizontal, o de cabeza). */
function mirrorMap(s: GameState, horizontal: boolean): void {
  const m = (t: number) => {
    const x = t % W;
    const y = Math.floor(t / W);
    return horizontal ? y * W + (W - 1 - x) : (H - 1 - y) * W + x;
  };
  const grid = s.grid.slice();
  const floor = s.floor.slice();
  for (let i = 0; i < W * H; i++) { s.grid[m(i)] = grid[i]; s.floor[m(i)] = floor[i]; }
  s.portals = s.portals.map(m);
  const mx = (x: number) => (horizontal ? W - 1 - x : x);
  const my = (y: number) => (horizontal ? y : H - 1 - y);
  for (const o of [...s.powerups, ...s.bombs, ...s.flames]) { o.x = mx(o.x); o.y = my(o.y); }
  for (const p of s.players) {
    p.x = q(mx(p.x));
    p.y = q(my(p.y));
    p.port = -1;
    p.invuln = Math.max(p.invuln, sec(0.8));
  }
  s.spawns = s.spawns.map(([x, y]) => [mx(x), my(y)] as [number, number]);
}
