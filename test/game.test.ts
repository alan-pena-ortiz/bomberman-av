import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, tileAt, NO_INPUT } from '../src/shared/game.ts';
import { createBrain, botInput } from '../src/shared/bot.ts';
import { W, H, T_WALL, T_EMPTY, T_BLOCK, FUSE_TICKS, RIGHT, LEFT, DOWN, PU_FIRE, SUDDEN_DEATH_TICK } from '../src/shared/constants.ts';
import { CHAR_IDS } from '../src/shared/characters.ts';
import type { GameState, Input } from '../src/shared/types.ts';
import { encodeState, decodeState } from '../src/shared/protocol.ts';

const two = () => createGame([{ id: 1, name: 'A', char: 'finn' }, { id: 2, name: 'B', char: 'jake' }], 42);

function clearAll(s: GameState) {
  for (let i = 0; i < s.grid.length; i++) if (s.grid[i] === T_BLOCK) s.grid[i] = T_EMPTY;
}

function run(s: GameState, n: number, inputs: Record<number, Input> = {}) {
  for (let i = 0; i < n; i++) step(s, inputs);
}

test('mapa: bordes y pilares son muros, spawns libres', () => {
  const s = two();
  assert.equal(tileAt(s, 0, 0), T_WALL);
  assert.equal(tileAt(s, W - 1, H - 1), T_WALL);
  assert.equal(tileAt(s, 2, 2), T_WALL);
  for (const [x, y] of [[1, 1], [2, 1], [1, 2], [13, 11], [12, 11], [13, 10]]) assert.equal(tileAt(s, x, y), T_EMPTY);
});

test('no se atraviesan muros', () => {
  const s = two();
  run(s, 20, { 1: { dir: LEFT, bomb: false, ability: false } });
  assert.equal(s.players[0].x, 1);
});

test('se camina y se alinea al carril', () => {
  const s = two();
  clearAll(s);
  run(s, 8, { 1: { dir: RIGHT, bomb: false, ability: false } });
  assert.equal(s.players[0].x, 2);
  run(s, 3, { 1: { dir: DOWN, bomb: false, ability: false } });
  // (2,2) es pilar: no puede bajar
  assert.equal(s.players[0].y, 1);
});

test('bomba explota, destruye bloque y mata en rango', () => {
  const s = two();
  clearAll(s);
  s.grid[1 * W + 4] = T_BLOCK;
  const b = s.players[1];
  b.x = 1; b.y = 3; // en la columna de la bomba, a 2 casillas
  step(s, { 1: { dir: 0, bomb: true, ability: false } });
  assert.equal(s.bombs.length, 1);
  run(s, FUSE_TICKS - 2);
  assert.equal(s.bombs.length, 1);
  step(s, {});
  assert.equal(s.bombs.length, 0);
  assert.ok(s.flames.length > 0);
  assert.equal(tileAt(s, 4, 1), T_BLOCK, 'rango 2 no alcanza x=4');
  assert.equal(b.alive, false);
  assert.equal(s.players[0].alive, false, 'el que la puso también estaba encima');
});

test('reacción en cadena', () => {
  const s = two();
  clearAll(s);
  s.players[0].bombs = 2;
  step(s, { 1: { dir: 0, bomb: true, ability: false } });
  run(s, 8, { 1: { dir: RIGHT, bomb: false, ability: false } });
  step(s, { 1: { dir: 0, bomb: true, ability: false } });
  assert.equal(s.bombs.length, 2);
  run(s, FUSE_TICKS - 9);
  assert.equal(s.bombs.length, 0, 'la segunda explota en cadena');
});

test('se puede salir de la propia bomba pero no volver a entrar', () => {
  const s = two();
  clearAll(s);
  step(s, { 1: { dir: 0, bomb: true, ability: false } });
  run(s, 8, { 1: { dir: RIGHT, bomb: false, ability: false } });
  assert.equal(s.players[0].x, 2);
  run(s, 8, { 1: { dir: LEFT, bomb: false, ability: false } });
  assert.equal(s.players[0].x, 2);
});

test('power-up se recoge', () => {
  const s = two();
  clearAll(s);
  s.powerups.push({ x: 2, y: 1, kind: PU_FIRE });
  run(s, 8, { 1: { dir: RIGHT, bomb: false, ability: false } });
  assert.equal(s.players[0].fire, 3);
  assert.equal(s.powerups.length, 0);
});

test('habilidad de Finn: salto de 2 casillas sobre un bloque', () => {
  const s = two();
  clearAll(s);
  s.grid[1 * W + 2] = T_BLOCK;
  s.players[0].facing = RIGHT;
  step(s, { 1: { dir: 0, bomb: false, ability: true } });
  assert.equal(s.players[0].x, 3);
  assert.ok(s.players[0].cd > 0);
});

test('escudo de Steven aguanta una explosión', () => {
  const s = createGame([{ id: 1, name: 'A', char: 'steven' }, { id: 2, name: 'B', char: 'jake' }], 1);
  clearAll(s);
  step(s, { 1: { dir: 0, bomb: true, ability: true } });
  run(s, FUSE_TICKS);
  assert.equal(s.players[0].alive, true);
  assert.equal(s.players[0].shield, 0);
});

test('muerte súbita termina la partida', () => {
  const s = two();
  run(s, SUDDEN_DEATH_TICK + 5 * 200);
  assert.equal(s.phase, 'over');
});

test('serialización ida y vuelta', () => {
  const s = two();
  const d = decodeState(JSON.parse(JSON.stringify(encodeState(s))));
  assert.deepEqual(d.grid, s.grid);
  assert.deepEqual(d.players, s.players);
});

test('4 bots juegan partidas completas sin colgarse', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const chars = [...CHAR_IDS].sort(() => 0.5 - ((seed * 7919) % 13) / 13);
    const s = createGame([0, 1, 2, 3].map((i) => ({ id: i + 1, name: 'b' + i, char: chars[i] })), seed);
    const brains = s.players.map((p) => createBrain(seed * 10 + p.id));
    let ticks = 0;
    while (s.phase === 'play' && ticks < 6000) {
      const inputs: Record<number, Input> = {};
      s.players.forEach((p, i) => (inputs[p.id] = p.alive ? botInput(s, p, brains[i]) : NO_INPUT));
      step(s, inputs);
      ticks++;
    }
    assert.equal(s.phase, 'over', `seed ${seed}`);
  }
});

test('los bots no se suicidan enseguida', () => {
  let survived = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const s = createGame([{ id: 1, name: 'x', char: 'finn' }, { id: 2, name: 'y', char: 'jake' }], seed);
    const brains = [createBrain(seed), createBrain(seed + 99)];
    for (let t = 0; t < 600; t++) {
      step(s, { 1: botInput(s, s.players[0], brains[0]), 2: botInput(s, s.players[1], brains[1]) });
    }
    survived += s.players.filter((p) => p.alive).length;
  }
  assert.ok(survived >= 12, `sobrevivieron ${survived}/20 tras 30 s`);
});
