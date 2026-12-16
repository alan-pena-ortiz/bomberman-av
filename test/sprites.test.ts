import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PU_ART } from '../src/client/pixeldata.ts';
import { charPixels, ART_IDS, SIZE } from '../src/client/chars.ts';
import { CHAR_IDS } from '../src/shared/characters.ts';

test('cada personaje tiene sprite 32x32 propio y bien formado', () => {
  assert.deepEqual([...ART_IDS].sort(), [...CHAR_IDS].sort());
  const seen = new Set<string>();
  for (const id of CHAR_IDS) {
    const px = charPixels(id);
    assert.equal(px.length, SIZE * SIZE, id);
    const filled = px.filter(Boolean).length;
    assert.ok(filled > 250, `${id} casi vacío (${filled})`);
    for (const c of px) if (c) assert.match(c, /^#[0-9a-f]{6}$/, `${id}: color ${c}`);
    const key = px.join(',');
    assert.ok(!seen.has(key), `${id} repite sprite`);
    seen.add(key);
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
