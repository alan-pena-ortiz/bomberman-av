import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAR_ART, PU_ART } from '../src/client/pixeldata.ts';
import { CHAR_IDS } from '../src/shared/characters.ts';

test('cada personaje tiene sprite 16x16 con paleta completa', () => {
  for (const id of CHAR_IDS) {
    const art = CHAR_ART[id];
    assert.equal(art.rows.length, 16, id);
    art.rows.forEach((r, i) => {
      assert.equal(r.length, 16, `${id} fila ${i}: "${r}"`);
      for (const ch of r) if (ch !== '.') assert.ok(art.pal[ch], `${id} fila ${i}: color '${ch}' sin paleta`);
    });
  }
});

test('íconos de power-up 8x8', () => {
  for (const [k, art] of Object.entries(PU_ART)) {
    assert.equal(art.rows.length, 8, k);
    art.rows.forEach((r) => {
      assert.equal(r.length, 8, `pu ${k}: "${r}"`);
      for (const ch of r) if (ch !== '.') assert.ok(art.pal[ch], `pu ${k} '${ch}'`);
    });
  }
});
