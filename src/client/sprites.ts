import { CHAR_ART, PU_ART, type PixelArt } from './pixeldata.ts';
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
    c = paint(CHAR_ART[id], flip);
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

// ---------------------------------------------------------------- temas de mapa
// Cada ronda cambia el escenario. Todo se dibuja aquí en pixel art de 16x16.

type Tiles = typeof TILES;
type Draw = (g: CanvasRenderingContext2D) => void;
const px = (g: CanvasRenderingContext2D, c: string, pts: number[][]) => {
  g.fillStyle = c;
  for (const [x, y, w = 1, h = 1] of pts) g.fillRect(x, y, w, h);
};
const fill = (c: string): Draw => (g) => px(g, c, [[0, 0, 16, 16]]);

/** Muro genérico con biselado: base, cara, luz, sombra. */
function wallTile(base: string, face: string, light: string, dark: string, extra?: Draw): HTMLCanvasElement {
  return tile((g) => {
    px(g, base, [[0, 0, 16, 16]]);
    px(g, face, [[1, 1, 14, 12]]);
    px(g, light, [[1, 1, 14, 2], [1, 1, 2, 12]]);
    px(g, dark, [[3, 11, 12, 2], [0, 14, 16, 2]]);
    extra?.(g);
  });
}

function themeSet(theme: number): Tiles {
  switch (theme) {
    case 1: // Desierto: arena, muros de piedra arenisca y cajas de madera
      return {
        floorA: tile((g) => { fill('#e9c47e')(g); px(g, '#d9ae62', [[2, 4, 3, 1], [10, 2, 2, 1], [6, 11, 4, 1], [12, 13, 2, 1]]); px(g, '#f6dc9e', [[4, 8], [13, 7], [8, 1]]); }),
        floorB: tile((g) => { fill('#e2b96f')(g); px(g, '#d0a256', [[9, 9, 3, 1], [3, 13, 2, 1], [12, 4, 2, 1]]); px(g, '#f1d290', [[6, 5], [2, 2]]); }),
        shadow: TILES.shadow,
        wall: wallTile('#8a5a2e', '#c48c4c', '#e0ae6c', '#9a6a36', (g) => px(g, '#a8763e', [[5, 5, 6, 1], [3, 8, 4, 1], [9, 8, 4, 1]])),
        block: tile((g) => {
          px(g, '#6b3d16', [[0, 0, 16, 16]]);
          px(g, '#b8752e', [[1, 1, 14, 14]]);
          px(g, '#d89448', [[1, 1, 14, 1], [1, 1, 1, 14]]);
          px(g, '#8a5220', [[1, 5, 14, 1], [1, 10, 14, 1]]);
          px(g, '#6b3d16', [[2, 2, 2, 2], [12, 2, 2, 2], [2, 12, 2, 2], [12, 12, 2, 2]]);
        }),
      };
    case 2: // Hielo: piso brillante, muros de hielo oscuro y bloques de nieve
      return {
        floorA: tile((g) => { fill('#7fc4e6')(g); px(g, '#a8dcf4', [[2, 2, 4, 1], [3, 3, 1, 1], [10, 9, 3, 1]]); px(g, '#68b2d8', [[7, 13, 5, 1], [13, 4, 1, 2]]); }),
        floorB: tile((g) => { fill('#72b8dc')(g); px(g, '#9ad2ee', [[9, 3, 4, 1], [4, 10, 3, 1]]); px(g, '#5ea6ce', [[2, 7, 1, 2]]); }),
        shadow: tile((g) => px(g, 'rgba(20,50,100,0.3)', [[0, 0, 16, 3]])),
        wall: wallTile('#1c3c6a', '#3a6aa8', '#7ab4e4', '#28508a', (g) => px(g, '#d8f2ff', [[4, 4, 1, 3], [5, 3], [10, 6, 2, 1]])),
        block: tile((g) => {
          // montón de nieve con contorno azul
          px(g, '#3a6a9a', [[2, 1, 12, 1], [1, 2, 14, 12], [0, 4, 16, 9], [2, 14, 12, 1]]);
          px(g, '#f4fbff', [[3, 2, 10, 1], [2, 3, 12, 10], [1, 5, 14, 7], [3, 13, 10, 1]]);
          px(g, '#ffffff', [[4, 3, 6, 2], [3, 5, 3, 1]]);
          px(g, '#c4def2', [[2, 10, 12, 2], [3, 12, 10, 1], [10, 6, 2, 1], [6, 8, 1, 1]]);
        }),
      };
    case 3: // Volcán: basalto con grietas de lava y rocas de magma
      return {
        floorA: tile((g) => { fill('#3a2b2e')(g); px(g, '#ff6a1f', [[3, 5, 3, 1], [5, 6, 1, 2], [11, 11, 3, 1]]); px(g, '#4a383a', [[9, 2, 2, 2], [2, 12, 2, 1]]); }),
        floorB: tile((g) => { fill('#33262a')(g); px(g, '#e8501a', [[9, 4, 1, 3], [10, 6, 2, 1]]); px(g, '#45343a', [[3, 10, 2, 2]]); }),
        shadow: TILES.shadow,
        wall: wallTile('#16101a', '#3c3040', '#5a4a60', '#26202a', (g) => px(g, '#ff4a1a', [[4, 9, 3, 1], [10, 4, 1, 2]])),
        block: tile((g) => {
          px(g, '#5a1e0a', [[0, 0, 16, 16]]);
          px(g, '#8a3a16', [[1, 1, 14, 14]]);
          px(g, '#ff8a2a', [[3, 3, 4, 2], [9, 8, 4, 2], [4, 11, 3, 1]]);
          px(g, '#ffd23f', [[4, 3, 2, 1], [10, 8, 2, 1]]);
          px(g, '#b04a1a', [[1, 1, 14, 1], [1, 1, 1, 14]]);
          px(g, '#3a1206', [[0, 15, 16, 1]]);
        }),
      };
    case 4: // Dulce: piso de crema y fresa, muros de chocolate y pasteles
      return {
        floorA: tile((g) => { fill('#ffe0ee')(g); px(g, '#ff9ac6', [[3, 3], [11, 6], [6, 12]]); px(g, '#8ad8ff', [[12, 12], [2, 9]]); px(g, '#ffe14d', [[8, 2], [13, 9]]); }),
        floorB: tile((g) => { fill('#fff2f7')(g); px(g, '#ff9ac6', [[9, 10], [4, 6]]); px(g, '#9aec9a', [[12, 3], [2, 13]]); }),
        shadow: tile((g) => px(g, 'rgba(140,60,90,0.18)', [[0, 0, 16, 3]])),
        wall: wallTile('#3a1e10', '#6e3a1e', '#9a5a30', '#4e2814', (g) => px(g, '#4e2814', [[1, 6, 14, 1], [7, 1, 1, 12]])),
        block: tile((g) => {
          px(g, '#c8507a', [[0, 0, 16, 16]]);
          px(g, '#ffd8a0', [[1, 6, 14, 9]]);
          px(g, '#ff7aa8', [[1, 1, 14, 6], [2, 7, 2, 2], [7, 7, 2, 3], [12, 7, 2, 2]]);
          px(g, '#ffb0cc', [[2, 1, 12, 1]]);
          px(g, '#ffffff', [[4, 3], [10, 2], [7, 4]]);
          px(g, '#e84a3a', [[7, 0, 2, 2]]);
          px(g, '#e0a868', [[1, 12, 14, 1]]);
        }),
      };
    case 5: // Noche: placas metálicas con estrellas, muros con neón y cristales
      return {
        floorA: tile((g) => { fill('#2a2450')(g); px(g, '#352e62', [[0, 0, 16, 1], [0, 0, 1, 16]]); px(g, '#c8c0ff', [[5, 5]]); px(g, '#7a70c8', [[11, 10]]); }),
        floorB: tile((g) => { fill('#241f46')(g); px(g, '#2f2958', [[0, 0, 16, 1], [0, 0, 1, 16]]); px(g, '#ffffff', [[10, 4]]); }),
        shadow: tile((g) => px(g, 'rgba(0,0,0,0.3)', [[0, 0, 16, 3]])),
        wall: wallTile('#0e0c20', '#2e2a50', '#4a4480', '#1c1838', (g) => px(g, '#3cf0ff', [[1, 13, 14, 1]])),
        block: tile((g) => {
          px(g, '#2a3a6a', [[0, 0, 16, 16]]);
          px(g, '#5ad8ff', [[3, 2, 10, 12]]);
          px(g, '#9aeaff', [[4, 2, 4, 12]]);
          px(g, '#e6fbff', [[5, 3, 1, 6]]);
          px(g, '#2a9ad8', [[10, 4, 3, 10]]);
          px(g, '#b08aff', [[1, 9, 3, 5], [12, 11, 3, 3]]);
        }),
      };
    default:
      return TILES;
  }
}

const themeCache = new Map<number, Tiles>();
export function themeTiles(theme: number): Tiles {
  let t = themeCache.get(theme);
  if (!t) themeCache.set(theme, (t = themeSet(theme)));
  return t;
}

/** Nombre, colores de fondo y partículas de cada tema. */
export const THEME_INFO: { name: string; bg: string; bg2: string; accent: string; particle: 'leaf' | 'sand' | 'snow' | 'ember' | 'sprinkle' | 'star' }[] = [
  { name: '🌿 Pradera', bg: '#1b3a2a', bg2: '#122a1e', accent: '#7cff8a', particle: 'leaf' },
  { name: '🏜️ Desierto', bg: '#4a2e1a', bg2: '#33200f', accent: '#ffcf6a', particle: 'sand' },
  { name: '❄️ Hielo', bg: '#16325a', bg2: '#0e2040', accent: '#9ae4ff', particle: 'snow' },
  { name: '🌋 Volcán', bg: '#2a0e0e', bg2: '#170606', accent: '#ff6a1f', particle: 'ember' },
  { name: '🍭 Dulce', bg: '#4a1e44', bg2: '#30122c', accent: '#ff8fc8', particle: 'sprinkle' },
  { name: '🌌 Noche', bg: '#0c0a22', bg2: '#060514', accent: '#8a7aff', particle: 'star' },
];
