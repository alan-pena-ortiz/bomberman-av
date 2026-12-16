import type { CharId } from './characters.ts';
import type { GameState } from './types.ts';

export interface RoomMember {
  id: number;
  name: string;
  char: CharId;
  bot: boolean;
  host: boolean;
  wins: number;
  online: boolean;
}

export type ClientMsg =
  | { t: 'create'; name: string; char: CharId }
  | { t: 'join'; code: string; name: string; char: CharId }
  | { t: 'char'; char: CharId }
  | { t: 'addBot' }
  | { t: 'removeBot' }
  | { t: 'start' }
  | { t: 'leave' }
  | { t: 'resume'; token: string }
  | { t: 'i'; s: number; d: number; b: 0 | 1; a: 0 | 1 };

export type ServerMsg =
  | { t: 'welcome'; you: number; token: string }
  | { t: 'resumeFailed' }
  | { t: 'room'; code: string; status: 'lobby' | 'playing'; members: RoomMember[]; matchWinner: number | null }
  | { t: 'round'; round: number }
  | { t: 'state'; s: WireState }
  | { t: 'roundOver'; winner: number; wins: Record<number, number>; match: boolean }
  | { t: 'error'; msg: string };

export type WireState = Omit<GameState, 'grid' | 'rng' | 'nextId'> & { grid: string };

export function encodeState(s: GameState): WireState {
  const { rng: _r, nextId: _n, grid, ...rest } = s;
  return { ...rest, grid: grid.join('') };
}

export function decodeState(w: WireState): GameState {
  return { ...w, grid: Array.from(w.grid, Number), rng: 0, nextId: 0 };
}
