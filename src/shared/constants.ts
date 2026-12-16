export const W = 15;
export const H = 13;

export const TICK_RATE = 20;
export const TICK_MS = 1000 / TICK_RATE;

export const FUSE_TICKS = 50; // 2.5 s
export const QUICK_FUSE_TICKS = 18; // Dexter
export const FLAME_TICKS = 10;
export const SLIDE_TICKS = 2; // una casilla cada 2 ticks al patear

export const BASE_SPEED = 0.125; // casillas por tick
export const SPEED_STEP = 0.025;
export const MAX_SPEED = 0.225;
export const START_BOMBS = 1;
export const START_FIRE = 2;
export const MAX_BOMBS = 8;
export const MAX_FIRE = 8;
export const BOOST_MULT = 1.7;

export const LIVES = 3;
export const RESPAWN_TICKS = 40; // 2 s fuera antes de reaparecer
export const RESPAWN_INVULN = 50; // 2.5 s invulnerable al reaparecer

export const SUDDEN_DEATH_TICK = 100 * TICK_RATE;
export const SUDDEN_DEATH_EVERY = 5;
export const END_DELAY_TICKS = 30;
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

export const SPAWNS: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [13, 11],
  [13, 1],
  [1, 11],
];

export const SLOT_COLORS = ['#ff5252', '#40c4ff', '#ffd740', '#69f0ae'];
