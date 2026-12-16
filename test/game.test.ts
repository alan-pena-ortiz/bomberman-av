import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, tileAt, NO_INPUT } from '../src/shared/game.ts';
import { EVENT_KINDS } from '../src/shared/events.ts';
import { createBrain, botInput } from '../src/shared/bot.ts';
import { W, H, T_WALL, T_EMPTY, T_BLOCK, FUSE_TICKS, RIGHT, LEFT, DOWN, PU_FIRE, SUDDEN_DEATH_TICK, LIVES, RESPAWN_TICKS, BASE_SPEED, TICK_RATE, sec, LAYOUTS, THEMES, SPAWNS, F_PORTAL } from '../src/shared/constants.ts';

/** Ticks para recorrer una casilla a velocidad base. */
const TILE = Math.ceil(1 / BASE_SPEED);
import { CHAR_IDS, type CharId } from '../src/shared/characters.ts';
import type { GameState, Input } from '../src/shared/types.ts';
import { encodeState, decodeState } from '../src/shared/protocol.ts';

const two = () => createGame([{ id: 1, name: 'A', char: 'finn' }, { id: 2, name: 'B', char: 'jake' }], 42, { plain: true });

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
  run(s, TILE, { 1: { dir: RIGHT, bomb: false, ability: false } });
  assert.ok(Math.abs(s.players[0].x - 2) < 0.1, `x=${s.players[0].x}`);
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
  run(s, TILE, { 1: { dir: RIGHT, bomb: false, ability: false } });
  step(s, { 1: { dir: 0, bomb: true, ability: false } });
  assert.equal(s.bombs.length, 2);
  run(s, FUSE_TICKS - 9);
  assert.equal(s.bombs.length, 0, 'la segunda explota en cadena');
});

test('se puede salir de la propia bomba pero no volver a entrar', () => {
  const s = two();
  clearAll(s);
  step(s, { 1: { dir: 0, bomb: true, ability: false } });
  run(s, TILE, { 1: { dir: RIGHT, bomb: false, ability: false } });
  assert.ok(s.players[0].x >= 2, `x=${s.players[0].x}`);
  run(s, TILE, { 1: { dir: LEFT, bomb: false, ability: false } });
  assert.equal(s.players[0].x, 2, 'la bomba bloquea el regreso');
});

test('power-up se recoge', () => {
  const s = two();
  clearAll(s);
  s.powerups.push({ x: 2, y: 1, kind: PU_FIRE });
  run(s, TILE, { 1: { dir: RIGHT, bomb: false, ability: false } });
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
  const s = createGame([{ id: 1, name: 'A', char: 'steven' }, { id: 2, name: 'B', char: 'jake' }], 1, { plain: true });
  clearAll(s);
  step(s, { 1: { dir: 0, bomb: true, ability: true } });
  run(s, FUSE_TICKS);
  assert.equal(s.players[0].alive, true);
  assert.equal(s.players[0].shield, 0);
});

test('muerte súbita termina la partida', () => {
  const s = two();
  run(s, SUDDEN_DEATH_TICK + sec(60));
  assert.equal(s.phase, 'over');
});

test('serialización ida y vuelta', () => {
  const s = two();
  const d = decodeState(JSON.parse(JSON.stringify(encodeState(s))));
  assert.deepEqual(d.grid, s.grid);
  assert.deepEqual(d.players, s.players);
});

test('4 bots juegan partidas completas sin colgarse', () => {
  // Recorre los 25 personajes en grupos de 4.
  for (let seed = 1; seed <= 14; seed++) {
    const chars = [0, 1, 2, 3].map((i) => CHAR_IDS[(seed * 4 + i) % CHAR_IDS.length]);
    const s = createGame([0, 1, 2, 3].map((i) => ({ id: i + 1, name: 'b' + i, char: chars[i] })), seed);
    const brains = s.players.map((p) => createBrain(seed * 10 + p.id));
    let ticks = 0;
    while (s.phase === 'play' && ticks < sec(400)) {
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
    for (let t = 0; t < sec(30); t++) {
      step(s, { 1: botInput(s, s.players[0], brains[0]), 2: botInput(s, s.players[1], brains[1]) });
    }
    survived += s.players.filter((p) => p.alive).length;
  }
  assert.ok(survived >= 12, `sobrevivieron ${survived}/20 tras 30 s`);
});

test('tres vidas: reaparece con invulnerabilidad y queda fuera a la tercera', () => {
  const s = two();
  clearAll(s);
  const a = s.players[0];
  assert.equal(a.lives, LIVES);
  for (let life = LIVES; life >= 1; life--) {
    a.invuln = 0;
    s.flames.push({ x: Math.round(a.x), y: Math.round(a.y), t: 5, spawn: 0 });
    step(s, {});
    assert.equal(a.alive, false);
    assert.equal(a.lives, life - 1);
    run(s, RESPAWN_TICKS + 1);
    if (life > 1) {
      assert.equal(a.alive, true, 'reaparece');
      assert.ok(a.invuln > 0, 'con invulnerabilidad');
      assert.equal(s.phase, 'play');
    }
  }
  assert.equal(a.alive, false);
  run(s, sec(2));
  assert.equal(s.phase, 'over');
  assert.equal(s.winner, 2);
});

test('el ganador es el último con vidas, aunque esté esperando reaparecer', () => {
  const s = two();
  const [a, b] = s.players;
  b.lives = 1;
  a.invuln = b.invuln = 0;
  s.flames.push({ x: Math.round(a.x), y: Math.round(a.y), t: 5, spawn: 0 }, { x: Math.round(b.x), y: Math.round(b.y), t: 5, spawn: 0 });
  step(s, {});
  run(s, sec(2));
  assert.equal(s.phase, 'over');
  assert.equal(s.winner, a.id);
});

function duo(char: CharId, other: CharId = 'finn') {
  const s = createGame([{ id: 1, name: 'A', char }, { id: 2, name: 'B', char: other }], 7, { plain: true });
  clearAll(s);
  return s;
}
const ab = { dir: 0, bomb: false, ability: true };

test('Mandy paraliza a quien está cerca', () => {
  const s = duo('mandy');
  s.players[1].x = 3; s.players[1].y = 1;
  step(s, { 1: ab });
  assert.ok(s.players[1].stun > 0);
  const x = s.players[1].x;
  step(s, { 2: { dir: LEFT, bomb: false, ability: false } });
  assert.equal(s.players[1].x, x, 'no se mueve paralizado');
});

test('Número 1 detona sus bombas a distancia', () => {
  const s = duo('knd1');
  step(s, { 1: { dir: 0, bomb: true, ability: false } });
  run(s, TILE, { 1: { dir: RIGHT, bomb: false, ability: false } });
  run(s, TILE, { 1: { dir: RIGHT, bomb: false, ability: false } });
  assert.equal(s.bombs.length, 1);
  step(s, { 1: ab });
  assert.equal(s.bombs.length, 0);
});

test('Bellota rompe bloques enfrente', () => {
  const s = duo('buttercup');
  s.grid[1 * W + 2] = T_BLOCK;
  s.players[0].facing = RIGHT;
  step(s, { 1: ab });
  assert.equal(tileAt(s, 2, 1), T_EMPTY);
});

test('Rigby intercambia lugar con el rival', () => {
  const s = duo('rigby');
  step(s, { 1: ab });
  assert.deepEqual([s.players[0].x, s.players[0].y], [13, 11]);
  assert.deepEqual([s.players[1].x, s.players[1].y], [1, 1]);
});

test('Número 5 desarma bombas enemigas cercanas', () => {
  const s = duo('knd5');
  s.players[1].x = 3; s.players[1].y = 1;
  step(s, { 2: { dir: 0, bomb: true, ability: false } });
  assert.equal(s.bombs.length, 1);
  step(s, { 1: ab });
  assert.equal(s.bombs.length, 0);
});

test('Coraje corre más rápido con pánico', () => {
  const s = duo('courage');
  step(s, { 1: ab });
  run(s, 10, { 1: { dir: RIGHT, bomb: false, ability: false } });
  assert.ok(s.players[0].x > 1 + 10 * BASE_SPEED * 1.3, `x=${s.players[0].x}`);
});

test('todas las habilidades se pueden usar sin romper nada', () => {
  for (const c of CHAR_IDS) {
    const s = createGame([{ id: 1, name: 'A', char: c }, { id: 2, name: 'B', char: 'finn' }], 3, { plain: true });
    s.players[1].x = 3; s.players[1].y = 1;
    s.powerups.push({ x: 2, y: 1, kind: PU_FIRE });
    s.players[0].facing = RIGHT;
    step(s, { 1: { dir: 0, bomb: true, ability: false } });
    step(s, { 1: ab });
    run(s, sec(4));
    assert.ok(s.players.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)), c);
  }
});

test('mapas: todas las formas y escenarios dejan las salidas libres y todo conectado', () => {
  for (let layout = 0; layout < LAYOUTS; layout++) {
    for (let seed = 1; seed <= 12; seed++) {
      const s = createGame([0, 1, 2, 3].map((i) => ({ id: i + 1, name: 'p' + i, char: CHAR_IDS[i] })), seed * 7 + layout, { layout, theme: seed % THEMES });
      assert.equal(s.layout, layout, `el mapa ${layout} cayó al clásico`);
      assert.equal(s.spawns.length, 4);
      assert.equal(new Set(s.spawns.map(([x, y]) => y * W + x)).size, 4, `salidas repetidas L${layout}`);
      for (const [x, y] of s.spawns) {
        assert.equal(tileAt(s, x, y), T_EMPTY, `salida tapada L${layout}`);
        const exits = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => tileAt(s, x + dx, y + dy) === T_EMPTY).length;
        assert.ok(exits >= 2, `salida sin espacio L${layout} s${seed}`);
      }
      // todo lo que no es muro se alcanza desde la salida 1 (rompiendo bloques)
      const seen = new Set([s.spawns[0][1] * W + s.spawns[0][0]]);
      const queue = [...seen];
      while (queue.length) {
        const c = queue.pop()!;
        for (const d of [1, -1, W, -W]) {
          const n = c + d;
          if (!seen.has(n) && s.grid[n] !== T_WALL) { seen.add(n); queue.push(n); }
        }
      }
      for (let i = 0; i < W * H; i++) if (s.grid[i] !== T_WALL) assert.ok(seen.has(i), `casilla aislada L${layout}`);
      assert.equal(s.portals.length % 2, 0);
      for (const t of s.portals) assert.equal(s.grid[t], T_EMPTY);
    }
  }
});

test('eventos sorpresa: salen los 75 y hacen lo suyo', () => {
  const seen = new Set<string>();
  for (let seed = 1; seed < 1500 && seen.size < EVENT_KINDS.length; seed++) {
    const s = createGame([{ id: 1, name: 'A', char: 'finn' }, { id: 2, name: 'B', char: 'jake' }, { id: 3, name: 'C', char: 'ben' }], seed);
    const brains = s.players.map((p) => createBrain(seed * 3 + p.id));
    while (s.tick < SUDDEN_DEATH_TICK - sec(5) && s.phase === 'play') {
      const blocks = s.grid.filter((t) => t === T_BLOCK).length;
      const pus = s.powerups.length;
      const inputs: Record<number, Input> = {};
      s.players.forEach((p, i) => (inputs[p.id] = p.alive ? botInput(s, p, brains[i]) : NO_INPUT));
      step(s, inputs);
      const ev = s.events.find((e) => e.e === 'event');
      if (!ev || ev.e !== 'event' || !s.ev) continue;
      seen.add(ev.kind);
      if (ev.kind === 'rain') for (const t of s.ev.tiles) assert.ok(s.powerups.some((p) => p.y * W + p.x === t) || s.flames.some((f) => f.y * W + f.x === t), 'lluvia sin poder');
      void pus;
      if (ev.kind === 'quake') assert.ok(s.grid.filter((t) => t === T_BLOCK).length < blocks);
      if (ev.kind === 'allkick') assert.ok(s.players.every((p) => p.kick));
      if (ev.kind === 'meteor' && s.ev.tiles.length) {
        const tiles = [...s.ev.tiles];
        run(s, s.ev.boom - s.tick + 1);
        for (const t of tiles) assert.ok(s.flames.some((f) => f.x + f.y * W === t) || s.grid[t] === T_WALL, 'meteorito sin fuego');
      }
      if (ev.kind === 'storm') {
        const tiles = [...s.ev.tiles];
        run(s, s.ev.boom - s.tick + 1);
        for (const t of tiles) assert.ok(s.flames.some((f) => f.x + f.y * W === t) || s.grid[t] === T_WALL, 'rayo sin fuego');
      }
    }
  }
  assert.deepEqual([...seen].sort(), [...EVENT_KINDS].sort());
});

test('portales: al pisar uno sales por el otro', () => {
  const s = two();
  clearAll(s);
  const a = 1 * W + 5;
  const b = 11 * W + 9;
  s.floor[a] = s.floor[b] = F_PORTAL;
  s.portals = [a, b];
  const p = s.players[0];
  for (let i = 0; i < 4 * TILE && !(p.x === 9 && p.y === 11); i++) step(s, { 1: { dir: RIGHT, bomb: false, ability: false } });
  assert.deepEqual([p.x, p.y], [9, 11]);
  // al salir no rebota de regreso
  step(s, { 1: NO_INPUT });
  assert.deepEqual([p.x, p.y], [9, 11]);
});

test('controles al revés y modo fantasma', () => {
  const s = two();
  clearAll(s);
  const p = s.players[0];
  s.ev = { kind: 'invert', at: 0, boom: 0, until: 1e9, tiles: [], dir: 0 };
  p.x = 3; p.y = 1;
  run(s, 3, { 1: { dir: RIGHT, bomb: false, ability: false } });
  assert.ok(p.x < 3, 'con controles al revés, derecha va a la izquierda');
  s.ev = { kind: 'ghost', at: 0, boom: 0, until: 1e9, tiles: [], dir: 0 };
  s.grid[1 * W + 4] = T_BLOCK;
  p.x = 3; p.y = 1;
  run(s, TILE + 2, { 1: { dir: RIGHT, bomb: false, ability: false } });
  assert.ok(p.x > 3.5, 'el fantasma atraviesa bloques');
});

test('regalos: solo los eliminados, con límite y espera', async () => {
  const { giveGift, GIFTS_PER_ROUND, GIFT_COOLDOWN } = await import('../src/shared/game.ts');
  const { PU_BOMB, PU_HEART } = await import('../src/shared/constants.ts');
  const s = createGame([{ id: 1, name: 'A', char: 'finn' }, { id: 2, name: 'B', char: 'jake' }, { id: 3, name: 'C', char: 'gumball' }], 7, { plain: true });
  const [a, b] = s.players;
  assert.equal(giveGift(s, 1, 2, PU_BOMB), false, 'vivo no regala');
  a.alive = false;
  a.lives = 0;
  const before = b.bombs;
  assert.equal(giveGift(s, 1, 2, PU_BOMB), true);
  assert.equal(b.bombs, before + 1);
  assert.equal(giveGift(s, 1, 2, PU_BOMB), false, 'hay que esperar');
  s.tick += GIFT_COOLDOWN;
  assert.equal(giveGift(s, 1, 2, PU_HEART), true);
  s.tick += GIFT_COOLDOWN;
  assert.equal(giveGift(s, 1, 2, PU_HEART), false, 'solo un corazón');
  assert.equal(giveGift(s, 1, 2, 99), false, 'tipo inválido');
  assert.equal(giveGift(s, 1, 1, PU_BOMB), false, 'a sí mismo no');
  assert.equal(giveGift(s, 1, 3, PU_BOMB), true);
  s.tick += GIFT_COOLDOWN;
  assert.equal(a.gifts, GIFTS_PER_ROUND);
  assert.equal(giveGift(s, 1, 2, PU_BOMB), false, 'se acabaron');
});

test('dificultad de bots: los 4 niveles juegan sin romper nada', () => {
  for (let lv = 0; lv < 4; lv++) {
    const s = createGame(CHAR_IDS.slice(0, 4).map((c, i) => ({ id: i + 1, name: 'b' + i, char: c })), 11 + lv, {});
    const brains = s.players.map((_, i) => createBrain(i * 99 + lv, lv));
    assert.equal(brains[0].level, lv);
    for (let t = 0; t < 60 * 40 && s.phase !== 'over'; t++) {
      const inp: Record<number, Input> = {};
      s.players.forEach((p, i) => (inp[p.id] = p.alive ? botInput(s, p, brains[i]) : NO_INPUT));
      step(s, inp);
    }
  }
});
