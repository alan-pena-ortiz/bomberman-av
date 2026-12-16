import { PU_ART, type PixelArt } from './pixeldata.ts';
import { charPixels, SIZE } from './chars.ts';
import type { CharId } from '../shared/characters.ts';

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function paint(art: PixelArt, flip = false): HTMLCanvasElement {
  const n = art.rows.length;
  const c = canvas(art.rows[0].length, n);
  const ctx = c.getContext('2d')!;
  art.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const col = art.pal[row[x]];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(flip ? row.length - 1 - x : x, y, 1, 1);
    }
  });
  return c;
}

const charCache = new Map<string, HTMLCanvasElement>();
export function charSprite(id: CharId, flip = false): HTMLCanvasElement {
  const key = id + (flip ? '-f' : '');
  let c = charCache.get(key);
  if (!c) {
    c = canvas(SIZE, SIZE);
    const ctx = c.getContext('2d')!;
    const px = charPixels(id);
    for (let i = 0; i < px.length; i++) {
      const col = px[i];
      if (!col) continue;
      const x = i % SIZE;
      ctx.fillStyle = col;
      ctx.fillRect(flip ? SIZE - 1 - x : x, Math.floor(i / SIZE), 1, 1);
    }
    charCache.set(key, c);
  }
  return c;
}

const puCache = new Map<number, HTMLCanvasElement>();
export function puSprite(kind: number): HTMLCanvasElement {
  let c = puCache.get(kind);
  if (!c) {
    c = paint(PU_ART[kind] ?? PU_ART[1]);
    puCache.set(kind, c);
  }
  return c;
}

/** Retrato escalado para la interfaz (tarjetas, lobby). */
export function portrait(id: CharId, size = 48): HTMLCanvasElement {
  const c = canvas(size, size);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(charSprite(id), 0, 0, size, size);
  c.className = 'pix';
  return c;
}

function tile(draw: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = canvas(16, 16);
  draw(c.getContext('2d')!);
  return c;
}

export const TILES = {
  floorA: tile((g) => {
    g.fillStyle = '#3f9b48';
    g.fillRect(0, 0, 16, 16);
    g.fillStyle = '#4aab52';
    for (const [x, y] of [[2, 3], [9, 2], [12, 10], [5, 12], [7, 7]]) g.fillRect(x, y, 1, 2);
  }),
  floorB: tile((g) => {
    g.fillStyle = '#389040';
    g.fillRect(0, 0, 16, 16);
    g.fillStyle = '#43a04b';
    for (const [x, y] of [[3, 9], [11, 4], [8, 13], [13, 13]]) g.fillRect(x, y, 1, 2);
  }),
  shadow: tile((g) => {
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.fillRect(0, 0, 16, 3);
  }),
  wall: tile((g) => {
    g.fillStyle = '#55556e';
    g.fillRect(0, 0, 16, 16);
    g.fillStyle = '#8c8ca8';
    g.fillRect(1, 1, 14, 12);
    g.fillStyle = '#b4b4cc';
    g.fillRect(1, 1, 14, 2);
    g.fillRect(1, 1, 2, 12);
    g.fillStyle = '#6a6a86';
    g.fillRect(3, 11, 12, 2);
    g.fillStyle = '#3c3c50';
    g.fillRect(0, 14, 16, 2);
  }),
  block: tile((g) => {
    g.fillStyle = '#8a4f20';
    g.fillRect(0, 0, 16, 16);
    g.fillStyle = '#d0843f';
    const bricks = [[0, 0, 7], [8, 0, 8], [0, 5, 3], [4, 5, 8], [13, 5, 3], [0, 10, 7], [8, 10, 8]];
    for (const [x, y, w] of bricks) g.fillRect(x, y, w - 1, 4);
    g.fillStyle = '#e8a060';
    for (const [x, y, w] of bricks) g.fillRect(x, y, w - 1, 1);
    g.fillStyle = '#5c3010';
    g.fillRect(0, 15, 16, 1);
  }),
};
