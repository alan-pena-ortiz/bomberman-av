import type { CharId } from './characters.ts';

export interface Entrant {
  id: number;
  name: string;
  char: CharId;
}

export interface Player {
  id: number;
  slot: number;
  name: string;
  char: CharId;
  x: number;
  y: number;
  facing: number;
  moving: boolean;
  alive: boolean;
  deadAt: number;
  bombs: number;
  fire: number;
  speed: number;
  kick: boolean;
  cd: number;
  invuln: number;
  shield: number;
  fly: number;
  stun: number; // paralizado: no se mueve ni actúa
  hide: number; // casi invisible (Jerry)
  boost: number; // velocidad extra (Coraje)
  lives: number; // vidas restantes, contando la actual
  respawnAt: number; // tick en que reaparece (-1 = no reaparece)
  ack: number;
  port: number; // portal por el que acaba de salir (-1 = ninguno)
  pierce: boolean; // sus explosiones atraviesan bloques
  curse: number; // maldición activa (CURSE_*)
  curseT: number; // ticks que le quedan a la maldición
  gifts: number; // regalos que ya hizo estando eliminado
  giftAt: number; // tick desde el que puede volver a regalar
  gaveHeart: boolean;
}

export interface Bomb {
  id: number;
  owner: number;
  x: number;
  y: number;
  fuse: number;
  range: number;
  passers: number[];
  slide: number;
  slideT: number;
  pierce?: boolean; // atraviesa bloques
  diag?: boolean; // explota en X
}

export interface Flame {
  x: number;
  y: number;
  t: number;
  spawn: number;
}

export interface PowerUp {
  x: number;
  y: number;
  kind: number;
}

export type GameEvent =
  | { e: 'boom'; x: number; y: number }
  | { e: 'place'; x: number; y: number }
  | { e: 'pick'; id: number; kind: number }
  | { e: 'die'; id: number }
  | { e: 'respawn'; id: number }
  | { e: 'ability'; id: number }
  | { e: 'kick'; x: number; y: number }
  | { e: 'shield'; id: number }
  | { e: 'crush'; x: number; y: number }
  | { e: 'event'; kind: MapEventKind }
  | { e: 'evhit'; kind: MapEventKind }
  | { e: 'warp'; id: number }
  | { e: 'gift'; from: number; to: number; kind: number }
  | { e: 'curse'; id: number; curse: number };

/** Eventos sorpresa a media ronda. */
export type MapEventKind =
  | 'meteor' | 'rain' | 'quake' | 'fog' | 'giant' | 'turbo' | 'slowmo' | 'grow' | 'bombrain' | 'swap'
  | 'treasure' | 'ghost' | 'invert' | 'storm' | 'allkick' | 'shortfuse' | 'wind' | 'bigbomb' | 'heart'
  | 'blessing' | 'portals' | 'rink' | 'jackpot' | 'freeze' | 'double'
  // --- 50 más
  | 'demolition' | 'mirror' | 'flip' | 'detonate' | 'longfuse' | 'pierce' | 'xblast' | 'tinyfire' | 'maxfire'
  | 'bombfree' | 'truce' | 'shieldall' | 'invis' | 'cdreset' | 'hyper' | 'noabil' | 'roulette' | 'teleport'
  | 'magnet' | 'scatter' | 'tempwalls' | 'pillarfall' | 'lavariver' | 'firecross' | 'sniper' | 'boulder'
  | 'carpet' | 'minefield' | 'skulls' | 'stars' | 'blackout' | 'spotlight' | 'tilt' | 'dupe' | 'paralysis'
  | 'powerswap' | 'leveler' | 'revive' | 'bombgift' | 'trap' | 'blockbombs' | 'floorlava' | 'tornado'
  | 'pinata' | 'oddrain' | 'raceway' | 'swamp' | 'jungle' | 'fireworks' | 'rollbombs';
export interface MapEvent {
  kind: MapEventKind;
  at: number; // tick en que empezó
  boom: number; // tick en que se resuelve el aviso (= at si no hay aviso)
  until: number; // tick en que termina el efecto (= at si es instantáneo)
  tiles: number[]; // casillas afectadas (y*W+x)
  dir: number; // dirección (viento)
}

export interface GameState {
  tick: number;
  grid: number[];
  players: Player[];
  bombs: Bomb[];
  flames: Flame[];
  powerups: PowerUp[];
  rng: number;
  nextId: number;
  phase: 'play' | 'over';
  winner: number | null; // id, -1 empate
  ending: number;
  sd: number;
  events: GameEvent[];
  /** Tema visual del mapa (0..THEMES-1). */
  theme: number;
  /** Evento sorpresa en curso. */
  ev: MapEvent | null;
  /** Tick del próximo evento sorpresa. */
  nextEv: number;
  /** Último evento (para no repetirlo seguido). */
  lastEv: string;
  /** Forma del mapa (0..LAYOUTS-1). */
  layout: number;
  /** Regla especial de la ronda (0 = ninguna). */
  rule: number;
  /** Suelos especiales por casilla (F_*). */
  floor: number[];
  /** Portales en parejas: [a0, b0, a1, b1, ...]. */
  portals: number[];
  /** Casillas de salida de cada jugador (según la forma del mapa). */
  spawns: [number, number][];
}

export interface Input {
  dir: number;
  bomb: boolean;
  ability: boolean;
}
