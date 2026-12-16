export const W = 15;
export const H = 13;

// La simulación corre a 60 ticks/s (movimiento fluido); el servidor manda estado a 30/s.
export const TICK_RATE = 60;
export const TICK_MS = 1000 / TICK_RATE;
export const SNAPSHOT_EVERY = 2;
/** Segundos → ticks. */
export const sec = (s: number): number => Math.round(s * TICK_RATE);

export const FUSE_TICKS = sec(2.5);
export const QUICK_FUSE_TICKS = sec(0.9); // Dexter
export const FLAME_TICKS = sec(0.5);
export const SLIDE_TICKS = sec(0.08); // una casilla cada 0.08 s al patear

// Velocidades en casillas por tick (3.5 casillas/s de base, hasta 6).
export const BASE_SPEED = 3.5 / TICK_RATE;
export const SPEED_STEP = 0.5 / TICK_RATE;
export const MAX_SPEED = 6 / TICK_RATE;
export const START_BOMBS = 1;
export const START_FIRE = 2;
export const MAX_BOMBS = 8;
export const MAX_FIRE = 8;
export const BOOST_MULT = 1.6;

export const LIVES = 3;
export const RESPAWN_TICKS = sec(2); // fuera antes de reaparecer
export const RESPAWN_INVULN = sec(2.5); // invulnerable al reaparecer

export const SUDDEN_DEATH_TICK = sec(100);
export const SUDDEN_DEATH_EVERY = sec(0.25);
export const END_DELAY_TICKS = sec(1.5);
export const WINS_TO_MATCH = 2;
export const MAX_PLAYERS = 4;

export const T_EMPTY = 0;
export const T_WALL = 1;
export const T_BLOCK = 2;

export const NONE = 0;
export const UP = 1;
export const DOWN = 2;
export const LEFT = 3;
export const RIGHT = 4;
export const DX = [0, 0, 0, -1, 1];
export const DY = [0, -1, 1, 0, 0];

export const PU_BOMB = 1;
export const PU_FIRE = 2;
export const PU_SPEED = 3;
export const PU_KICK = 4;

export const PU_HEART = 5; // vida extra (solo aparece en eventos)
export const MAX_LIVES = 5;

/** Escenarios visuales (se eligen al azar cada ronda). */
export const THEMES = 10;
/** Formas de mapa (se eligen al azar cada ronda). */
export const LAYOUTS = 12;
/** Reglas especiales de ronda (0 = ninguna). */
export const RULES = 9;

// Suelos especiales
export const F_NONE = 0;
export const F_ICE = 1; // hielo: rápido
export const F_MUD = 2; // lodo / arenas movedizas: lento
export const F_BUSH = 3; // arbusto: esconde a quien pasa
export const F_PORTAL = 4; // portal: te lleva a su pareja

export const SPAWNS: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [13, 11],
  [13, 1],
  [1, 11],
];

export const SLOT_COLORS = ['#ff5252', '#40c4ff', '#ffd740', '#69f0ae'];
