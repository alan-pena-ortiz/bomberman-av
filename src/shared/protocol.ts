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
  | { t: 'botLevel'; level: number }
  | { t: 'gift'; to: number; kind: number }
  | { t: 'start' }
  | { t: 'leave' }
  | { t: 'resume'; token: string }
  | { t: 'i'; s: number; d: number; b: 0 | 1; a: 0 | 1 };

export type ServerMsg =
  | { t: 'welcome'; you: number; token: string }
  | { t: 'resumeFailed' }
  | { t: 'room'; code: string; status: 'lobby' | 'playing'; members: RoomMember[]; matchWinner: number | null; botLevel: number }
  | { t: 'round'; round: number }
  | { t: 'state'; s: WireState }
  | { t: 'roundOver'; winner: number; wins: Record<number, number>; match: boolean }
  | { t: 'error'; msg: string };

export type WireState = Omit<GameState, 'grid' | 'floor' | 'rng' | 'nextId'> & { grid: string; floor: string };

export function encodeState(s: GameState): WireState {
  const { rng: _r, nextId: _n, grid, floor, ...rest } = s;
  return { ...rest, grid: grid.join(''), floor: floor.join('') };
}

export function decodeState(w: WireState): GameState {
  return { ...w, grid: Array.from(w.grid, Number), floor: Array.from(w.floor ?? '', Number), rng: 0, nextId: 0 };
}
