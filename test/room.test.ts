import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../src/server/room.ts';
import { CHAR_IDS } from '../src/shared/characters.ts';
import { RIGHT } from '../src/shared/constants.ts';

// El servidor debe aplicar TODAS las entradas, una vez y en orden, aunque lleguen en ráfaga
// (red con jitter) o tarde: así termina exactamente donde el cliente predijo.
test('las entradas atrasadas o en ráfaga se aplican todas, sin adivinar', () => {
  const room = new Room('TEST', () => {});
  room.addHuman(1, 'A', CHAR_IDS[0], () => {});
  room.addHuman(2, 'B', CHAR_IDS[1], () => {});
  room.start(1);
  room.stop(); // movemos los ticks a mano
  const r = room as unknown as { tick(): void; game: { players: { id: number; x: number }[] } };
  const me = () => r.game.players.find((p) => p.id === 1)!;
  const x0 = me().x;
  const start = structuredClone(r.game); // el mapa es al azar: la referencia usa el mismo
  // 5 ticks sin datos: el jugador no se mueve (no se adivina la dirección)
  for (let i = 0; i < 5; i++) r.tick();
  assert.equal(me().x, x0);
  // llega de golpe una ráfaga de 12 entradas a la derecha
  for (let s = 1; s <= 12; s++) room.input(1, s, RIGHT, false, false);
  for (let i = 0; i < 20; i++) r.tick();
  // mismo resultado que aplicar las 12 entradas seguidas
  const ref = new Room('REF', () => {});
  ref.addHuman(1, 'A', CHAR_IDS[0], () => {});
  ref.addHuman(2, 'B', CHAR_IDS[1], () => {});
  ref.start(1);
  ref.stop();
  const rr = ref as unknown as typeof r;
  rr.game = structuredClone(start);
  for (let s = 1; s <= 12; s++) { ref.input(1, s, RIGHT, false, false); rr.tick(); }
  assert.ok(Math.abs(me().x - rr.game.players.find((p) => p.id === 1)!.x) < 1e-9, `${me().x} vs ref`);
  assert.ok(me().x > x0, 'se movió');
});
