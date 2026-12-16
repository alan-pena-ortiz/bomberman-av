// Sprites 32x32 de los personajes, dibujados con figuras simples
// (elipses, rectángulos, polígonos y líneas) y un contorno automático.
// Es puro: no usa el DOM, así que también se puede probar en Node.
import type { CharId } from '../shared/characters.ts';

export const SIZE = 32;
const K = '#14101c'; // contorno
const W = '#ffffff';

export type Pixels = (string | null)[];

class G {
  p: Pixels = new Array(SIZE * SIZE).fill(null);

  set(x: number, y: number, c: string | null): this {
    x = Math.round(x);
    y = Math.round(y);
    if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) this.p[y * SIZE + x] = c;
    return this;
  }
  get(x: number, y: number): string | null {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return null;
    return this.p[y * SIZE + x];
  }
  rect(x: number, y: number, w: number, h: number, c: string): this {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c);
    return this;
  }
  /** Elipse rellena; el centro va en coordenadas de borde (16 = centro del sprite). */
  ell(cx: number, cy: number, rx: number, ry: number, c: string): this {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(x, y, c);
      }
    return this;
  }
  /** Anillo (solo el borde de una elipse). */
  ring(cx: number, cy: number, rx: number, ry: number, c: string, t = 1): this {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        const ix = (x + 0.5 - cx) / Math.max(0.1, rx - t);
        const iy = (y + 0.5 - cy) / Math.max(0.1, ry - t);
        if (dx * dx + dy * dy <= 1 && ix * ix + iy * iy > 1) this.set(x, y, c);
      }
    return this;
  }
  /** Polígono relleno (prueba en el centro de cada pixel). */
  poly(pts: number[][], c: string): this {
    const ys = pts.map((q) => q[1]);
    const xs = pts.map((q) => q[0]);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++)
      for (let x = Math.floor(Math.min(...xs)); x <= Math.ceil(Math.max(...xs)); x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [xi, yi] = pts[i];
          const [xj, yj] = pts[j];
          if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
        }
        if (inside) this.set(x, y, c);
      }
    return this;
  }
  line(x0: number, y0: number, x1: number, y1: number, c: string): this {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= n; i++) this.set(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, c);
    return this;
  }
  dots(pts: number[][], c: string): this {
    for (const [x, y] of pts) this.set(x, y, c);
    return this;
  }
  /** Recolorea los pixeles de un color dentro de una elipse (para sombras). */
  tint(from: string, to: string, cx: number, cy: number, rx: number, ry: number): this {
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy > 1 && this.get(x, y) === from) this.set(x, y, to);
      }
    return this;
  }
  /** Contorno oscuro alrededor de todo lo dibujado. */
  outline(c = K): this {
    const add: number[] = [];
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        if (this.get(x, y)) continue;
        if (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1)) add.push(y * SIZE + x);
      }
    for (const i of add) this.p[i] = c;
    return this;
  }
  /** Ojo grande: blanco de 3x4 con pupila mirando a la derecha. */
  eye(x: number, y: number, pupil = K, h = 4): this {
    this.rect(x, y, 3, h, W);
    this.rect(x + 1, y + 1, 2, h - 1, pupil);
    this.set(x + 1, y + 1, W);
    return this;
  }
}

// Sombra de la parte inferior: oscurece lo que quede fuera de la elipse de luz.
function shade(g: G, base: string, dark: string, cx: number, cy: number, rx: number, ry: number): void {
  g.tint(base, dark, cx, cy, rx, ry);
}

type Painter = (g: G) => void;

const ART: Record<CharId, Painter> = {
  pip(g) {
    const c = '#5fd35f', d = '#3a9f45', b = '#d9f59a';
    g.ell(10, 8, 4.5, 4.5, c).ell(22, 8, 4.5, 4.5, c);
    g.ell(16, 15, 12.5, 8, c);
    g.ell(16, 25, 7.5, 5, c);
    g.ell(9, 29, 4.5, 2.2, d).ell(23, 29, 4.5, 2.2, d);
    shade(g, c, d, 15, 13, 13, 9.5);
    g.ell(16, 25.5, 4.5, 3.5, b);
    g.rect(9, 20, 14, 2, '#e8413c').rect(20, 22, 3, 3, '#e8413c');
    g.outline();
    g.ell(10, 8, 3, 3, W).rect(10, 7, 2, 3, K).set(10, 7, W);
    g.ell(22, 8, 3, 3, W).rect(22, 7, 2, 3, K).set(22, 7, W);
    g.line(8, 16, 11, 18, K).line(11, 18, 21, 18, K).line(21, 18, 24, 16, K);
    g.dots([[7, 14], [8, 14], [24, 14], [25, 14]], '#ff8fa8');
    g.dots([[14, 12], [18, 12]], d);
  },
  gomi(g) {
    // gota de chicle de menta que infla una bomba de chicle
    const c = '#6fe0c0', d = '#38b096', l = '#c8fff0', bub = '#ff8fc8';
    g.poly([[16, 1], [22, 8], [11, 8]], c);
    g.ell(16, 19, 11.5, 11, c);
    g.poly([[5, 22], [3, 30], [8, 27]], c).poly([[27, 22], [29, 30], [24, 27]], c);
    shade(g, c, d, 14, 15, 11, 11);
    g.ell(25, 22, 5.5, 5.5, bub);
    g.outline();
    g.dots([[23, 19], [22, 20]], '#ffd0e8');
    g.ell(10, 13, 1.5, 2.5, l).dots([[16, 3]], l);
    g.eye(10, 14, K, 5).eye(16, 14, K, 5);
    g.dots([[8, 20], [9, 20]], '#ff8fa8');
    g.dots([[12, 30], [16, 30], [20, 30]], d);
  },
  rolo(g) {
    const s = '#c9a27a', sd = '#9a7350', sk = '#f0c8a0', skd = '#d09a78';
    g.ell(15, 18, 12, 10, s);
    g.rect(4, 18, 23, 6, s);
    g.ell(26, 21, 5, 4.5, sk).poly([[28, 19], [31, 21], [29, 23]], sk);
    g.poly([[23, 17], [24, 12], [26, 17]], sk);
    g.rect(6, 24, 4, 5, skd).rect(12, 24, 4, 5, skd).rect(18, 24, 4, 5, skd);
    g.ell(3, 21, 2.5, 1.5, sk);
    shade(g, s, sd, 14, 15, 12, 8);
    g.outline();
    for (const x of [9, 14, 19]) g.line(x, 9, x, 23, sd).line(x + 1, 9, x + 1, 23, '#e0bc94');
    g.line(4, 23, 23, 23, K);
    g.eye(25, 19, K, 3);
    g.set(30, 21, K);
    g.dots([[24, 23], [25, 23]], '#ff8fa8');
  },
  torti(g) {
    const c = '#8fe08a', d = '#5fb05a', sh = '#8a5a2a', shl = '#b07a3a', b = '#ffe08a';
    g.ell(16, 23, 11, 7, sh);
    g.ell(16, 11, 8.5, 7.5, c);
    g.ell(8, 29, 3.5, 2.2, c).ell(24, 29, 3.5, 2.2, c);
    g.ell(4, 21, 2.5, 3, c).ell(28, 21, 2.5, 3, c);
    g.ell(16, 23.5, 7, 5.5, b);
    shade(g, c, d, 15, 9, 9, 7.5);
    g.line(16, 3, 16, 1, '#3a8a2a').ell(18.5, 1.5, 2.2, 1.3, '#5fd35f');
    g.outline();
    g.dots([[6, 18], [26, 18], [5, 24], [27, 24], [8, 27], [24, 27]], shl);
    g.line(10, 21, 22, 21, '#e0b85a').line(10, 24, 22, 24, '#e0b85a').line(16, 18, 16, 28, '#e0b85a');
    g.eye(11, 9, K, 4).eye(18, 9, K, 4);
    g.dots([[9, 14], [10, 14], [22, 14], [23, 14]], '#ff9aa8');
    g.line(15, 15, 17, 15, K);
  },
  glub(g) {
    const glass = '#cdeeff', gd = '#9ccbe8', o = '#ff9a3a', od = '#e06a1a', suit = '#f4f4fa', sd = '#b8bfd6';
    g.ell(16, 25, 8, 5.5, suit);
    g.rect(9, 27, 5, 4, suit).rect(18, 27, 5, 4, suit);
    g.ell(16, 12.5, 11.5, 11, glass);
    shade(g, suit, sd, 15, 23, 8, 5);
    g.outline();
    g.ring(16, 12.5, 11.5, 11, gd);
    g.dots([[9, 5], [8, 6], [8, 7], [7, 8]], W);
    g.ell(17, 13, 6.5, 5, o).poly([[11, 13], [6, 9], [7, 13], [6, 17]], od);
    g.poly([[15, 8], [19, 6], [20, 9]], od);
    g.eye(18, 11, K, 3);
    g.dots([[22, 15], [21, 16]], K);
    g.dots([[24, 6], [25, 4]], W).ring(25.5, 4.5, 1.5, 1.5, gd);
    g.rect(12, 23, 8, 2, '#4ad0ff').dots([[13, 26], [16, 26], [19, 26]], '#ff4a3a');
    g.line(9, 31, 13, 31, K);
  },
  zum(g) {
    const y = '#ffd23f', yd = '#e0a81a', wing = '#e8f6ff', wd = '#a8d0f0';
    g.ell(7, 15, 4.5, 6, wing).ell(25, 15, 4.5, 6, wing);
    g.line(12, 5, 9, 1, K).line(20, 5, 23, 1, K);
    g.ell(16, 12, 9, 7.5, y);
    g.ell(16, 24, 7.5, 6, y);
    g.poly([[14, 29], [18, 29], [16, 31]], K);
    shade(g, y, yd, 15, 10, 9, 7.5);
    g.outline();
    g.ring(7, 15, 4.5, 6, wd).ring(25, 15, 4.5, 6, wd);
    g.ell(9, 1.5, 1.6, 1.6, K).ell(23, 1.5, 1.6, 1.6, K);
    g.rect(10, 21, 13, 2, '#2a2230').rect(9, 25, 15, 2, '#2a2230');
    g.rect(8, 7, 16, 3, '#ff6a3a').rect(10, 7, 4, 3, '#a8e0ff').rect(18, 7, 4, 3, '#a8e0ff');
    g.eye(11, 11, K, 4).eye(18, 11, K, 4);
    g.line(14, 16, 18, 16, K).dots([[13, 15], [19, 15]], K);
  },
  roco(g) {
    const c = '#9aa0b0', d = '#6a7080', l = '#c4cad8', m = '#6fc04a';
    g.poly([[9, 4], [23, 3], [25, 9], [24, 16], [8, 16], [7, 9]], c);
    g.rect(6, 16, 20, 10, c);
    g.rect(1, 14, 6, 11, c).rect(25, 14, 6, 11, c);
    g.rect(8, 26, 6, 5, d).rect(18, 26, 6, 5, d);
    shade(g, c, d, 15, 12, 13, 13);
    g.outline();
    g.rect(10, 3, 8, 2, m).rect(9, 4, 3, 2, m).dots([[19, 3], [20, 3]], m);
    g.line(9, 8, 23, 8, l);
    g.rect(10, 10, 4, 2, '#ffe14d').rect(18, 10, 4, 2, '#ffe14d');
    g.dots([[12, 10], [20, 10]], '#ff8a1f');
    g.line(12, 14, 20, 14, K);
    g.line(14, 18, 12, 21, d).line(12, 21, 14, 23, d).line(21, 19, 23, 22, d);
    g.line(1, 19, 6, 19, d).line(26, 19, 30, 19, d);
  },
  volt(g) {
    const c = '#4ad0ff', d = '#1a9ad0', m = '#c4ceda', md = '#8a96a8';
    g.line(16, 5, 16, 2, md);
    g.ell(16, 2, 2, 2, '#ff4a3a');
    g.rect(7, 5, 18, 12, c).rect(6, 7, 20, 8, c);
    g.rect(10, 18, 12, 8, m).rect(5, 18, 3, 6, m).rect(24, 18, 3, 6, m);
    g.rect(8, 26, 6, 4, '#3a4050').rect(18, 26, 6, 4, '#3a4050');
    shade(g, c, d, 15, 9, 11, 8);
    shade(g, m, md, 15, 20, 6, 5);
    g.outline();
    g.rect(9, 7, 14, 8, '#14223a');
    g.rect(11, 9, 3, 3, '#7fffd0').rect(18, 9, 3, 3, '#7fffd0');
    g.line(13, 13, 19, 13, '#7fffd0');
    g.poly([[17, 19], [13, 23], [16, 23], [14, 26], [19, 21], [16, 21]], '#ffd23f');
    g.dots([[9, 27], [11, 27], [13, 27], [19, 27], [21, 27], [23, 27]], '#6a7080');
  },
  chomp(g) {
    const c = '#a35cff', d = '#7a35d0', h = '#fff2c0';
    g.poly([[9, 8], [8, 2], [13, 6]], h).poly([[23, 8], [24, 2], [19, 6]], h);
    g.ell(16, 18, 13, 11.5, c);
    g.ell(10, 29, 4, 2.5, d).ell(22, 29, 4, 2.5, d);
    shade(g, c, d, 15, 15, 13, 11);
    g.outline();
    g.ell(16, 12, 5, 4.5, W).ell(17, 12.5, 2.5, 3, K).set(16, 11, W);
    g.ell(16, 21.5, 9, 5, '#5a1030').rect(7, 17, 18, 4, c).rect(8, 20, 16, 1, '#5a1030');
    g.ell(16, 24, 4, 2, '#ff5f8a');
    for (const x of [9, 13, 17, 21]) g.rect(x, 20, 2, 2, W);
    g.dots([[11, 26], [20, 26]], W);
    g.line(7, 20, 25, 20, K);
  },
  tiko(g) {
    const c = '#f4f4fa', d = '#c8cadc', p = '#ffb0c8', v = '#ff8a1f';
    g.ell(11, 6, 2.8, 6, c).ell(21, 6, 2.8, 6, c);
    g.ell(16, 15, 8.5, 7, c);
    g.ell(16, 25, 6.5, 5, c);
    g.ell(10, 29.5, 3.5, 1.8, c).ell(22, 29.5, 3.5, 1.8, c);
    g.rect(10, 21, 12, 6, v).rect(12, 21, 8, 2, c);
    shade(g, c, d, 15, 13, 9, 9);
    g.outline();
    g.line(11, 2, 11, 9, p).line(21, 2, 21, 9, p);
    g.rect(10, 12, 4, 5, W).rect(18, 12, 4, 5, W);
    g.dots([[12, 14], [20, 14]], K);
    g.line(9, 11, 12, 10, K).line(19, 10, 22, 11, K);
    g.dots([[16, 17]], '#ff7aa8');
    g.rect(15, 18, 2, 2, W).line(14, 18, 18, 18, K);
    g.ell(26, 12, 1.5, 2.5, '#7fd0ff').set(26, 10, W);
    g.dots([[15, 23], [15, 25]], '#ffd23f');
  },
  dino(g) {
    const c = '#ff8a3a', d = '#d0601a', b = '#ffe0a0', e = '#fffaf0';
    g.poly([[6, 22], [1, 27], [8, 26]], c);
    g.ell(16, 14, 10.5, 8, c);
    g.ell(16, 24.5, 8, 5.5, c);
    g.ell(10, 29.5, 3.5, 1.8, d).ell(22, 29.5, 3.5, 1.8, d);
    shade(g, c, d, 15, 12, 10.5, 9);
    g.ell(16, 25, 5, 4, b);
    g.poly([[7, 10], [9, 3], [12, 6], [16, 2], [20, 6], [23, 3], [25, 10], [22, 9], [10, 9]], e);
    g.outline();
    g.line(8, 9, 24, 9, '#d8d0c0');
    g.eye(11, 12, K, 4).eye(18, 12, K, 4);
    g.dots([[14, 18], [18, 18]], K).line(13, 19, 19, 19, K);
    g.dots([[8, 17], [9, 17], [23, 17], [24, 17]], '#ff5f5f');
    g.rect(7, 22, 3, 2, c).rect(22, 22, 3, 2, c);
  },
  ulu(g) {
    const c = '#b07ad8', d = '#8050b0', f = '#e8d0f8', o = '#ffb020';
    g.poly([[6, 9], [7, 1], [12, 6]], c).poly([[26, 9], [25, 1], [20, 6]], c);
    g.ell(16, 17, 11.5, 12, c);
    g.ell(5, 20, 3, 6.5, d).ell(27, 20, 3, 6.5, d);
    g.rect(10, 28, 4, 3, o).rect(18, 28, 4, 3, o);
    shade(g, c, d, 15, 15, 11, 12);
    g.outline();
    g.ell(16, 13, 10, 6.5, f);
    g.ell(11.5, 13, 4, 4, W).ell(20.5, 13, 4, 4, W);
    g.ring(11.5, 13, 3, 3, '#ff4fd8').ring(20.5, 13, 3, 3, '#ff4fd8');
    g.ell(11.5, 13, 1.5, 1.5, K).ell(20.5, 13, 1.5, 1.5, K);
    g.poly([[14.5, 17], [17.5, 17], [16, 20.5]], o);
    for (const y of [22, 25]) g.dots([[12, y], [15, y], [18, y], [21, y]], d);
  },
  zigzag(g) {
    const hat = '#5a6aff', hd = '#3a40c0', s = '#ffd8b8', r = '#4a50d8', rd = '#30359a';
    g.poly([[17, 0], [25, 12], [8, 12]], hat);
    g.rect(5, 11, 22, 2, hat);
    g.ell(16, 16, 6.5, 5, s);
    g.poly([[10, 20], [22, 20], [25, 30], [7, 30]], r);
    g.line(26, 14, 26, 25, '#8a5a2a');
    shade(g, hat, hd, 14, 5, 6, 10);
    shade(g, r, rd, 14, 22, 8, 7);
    g.outline();
    g.dots([[14, 6], [19, 9], [13, 10]], '#ffd23f');
    g.dots([[25, 11], [26, 10], [27, 11], [26, 12]], '#ffd23f').set(26, 11, W);
    g.eye(12, 14, K, 3).eye(18, 14, K, 3);
    g.line(15, 19, 17, 19, K);
    g.dots([[11, 18], [21, 18]], '#ff9aa8');
    g.line(16, 21, 16, 29, rd).dots([[15, 23], [15, 26]], '#ffd23f');
  },
  cami(g) {
    const c = '#8fe04a', d = '#5fae2a', b = '#e8f8a0', st = '#40a0e0';
    g.ring(6, 22, 4.5, 4.5, c, 2);
    g.ell(15, 20, 10, 6.5, c);
    g.ell(23, 14, 7.5, 6.5, c);
    g.poly([[17, 9], [21, 5], [27, 7], [26, 10]], c);
    g.rect(9, 25, 3, 5, d).rect(19, 25, 3, 5, d);
    shade(g, c, d, 18, 15, 11, 8);
    g.outline();
    g.ell(15, 23.5, 7, 2.5, b);
    g.dots([[11, 16], [12, 17], [15, 15], [16, 16], [19, 17]], st);
    g.ell(24, 12.5, 3.5, 3.5, c).ring(24, 12.5, 3.5, 3.5, K);
    g.ell(24.5, 12.5, 2, 2, W).rect(25, 12, 2, 2, K);
    g.line(22, 18, 29, 17, K);
    g.dots([[28, 15], [29, 15]], '#ff8fa8');
    g.dots([[8, 30], [12, 30], [18, 30], [22, 30]], K);
  },
  luki(g) {
    const c = '#9a9aaa', d = '#6a6a7a', l = '#e0e0ea', m = '#2a2836', sack = '#b88a4a';
    g.ell(5, 19, 4.5, 6, sack);
    g.ell(27, 24, 3, 6, c);
    g.poly([[8, 8], [9, 2], [13, 6]], c).poly([[24, 8], [23, 2], [19, 6]], c);
    g.ell(16, 12, 9.5, 7, c);
    g.ell(16, 24, 7.5, 6, c);
    g.ell(11, 29.5, 3, 1.8, m).ell(21, 29.5, 3, 1.8, m);
    shade(g, c, d, 15, 10, 9.5, 8);
    g.outline();
    g.dots([[10, 4], [22, 4]], '#ffb0c8');
    g.dots([[27, 20], [28, 20], [26, 25], [27, 25], [28, 25], [27, 29]], m);
    g.rect(7, 10, 18, 5, m).rect(10, 15, 4, 1, m).rect(18, 15, 4, 1, m);
    g.eye(10, 11, K, 3).eye(19, 11, K, 3);
    g.ell(16, 16.5, 3.5, 2.5, l).rect(15, 15, 2, 1, K);
    g.line(15, 18, 18, 17, K);
    g.ell(16, 24.5, 4, 3.5, l);
    g.dots([[4, 13], [5, 13], [6, 13]], d).dots([[4, 18], [5, 19], [6, 18], [5, 20]], '#ffd23f');
  },
  nevado(g) {
    const c = '#eef6ff', d = '#a8c8e8', f = '#7a9ac0';
    g.poly([[9, 6], [8, 1], [12, 4]], '#d8e0ec').poly([[23, 6], [24, 1], [20, 4]], '#d8e0ec');
    g.ell(16, 17, 12.5, 13, c);
    g.poly([[3, 12], [0, 16], [3, 20], [1, 24], [4, 25]], c).poly([[29, 12], [32, 16], [29, 20], [31, 24], [28, 25]], c);
    g.rect(8, 28, 6, 3, c).rect(18, 28, 6, 3, c);
    shade(g, c, d, 14, 14, 12, 12);
    g.outline();
    g.ell(16, 12, 7, 5.5, f);
    g.rect(11, 9, 3, 3, W).rect(18, 9, 3, 3, W).dots([[13, 10], [20, 10]], K);
    g.line(10, 8, 13, 9, K).line(19, 9, 22, 8, K);
    g.ell(16, 15.5, 4, 2.5, '#3a1830').dots([[13, 14], [19, 14]], W).dots([[16, 17]], '#ff5f8a');
    g.dots([[5, 18], [6, 21], [26, 18], [25, 21], [10, 26], [21, 26]], d);
  },
  mecha(g) {
    const r = '#ff4a3a', rd = '#c82a2a', y = '#ffd23f', gy = '#8a8a9a';
    g.line(16, 7, 17, 4, '#c8a878').line(17, 4, 20, 2, '#c8a878');
    g.rect(9, 7, 14, 3, gy);
    g.rect(9, 10, 14, 15, r);
    g.rect(5, 14, 4, 3, r).rect(23, 14, 4, 3, r);
    g.rect(11, 25, 3, 5, K).rect(18, 25, 3, 5, K);
    shade(g, r, rd, 13, 16, 6, 12);
    g.outline();
    g.rect(9, 10, 14, 2, y).rect(9, 22, 14, 2, y);
    g.eye(11, 13, K, 4).eye(17, 13, K, 4);
    g.line(12, 19, 19, 19, K).dots([[11, 18], [20, 18]], K).rect(13, 20, 2, 1, W);
    g.dots([[21, 1], [22, 2], [20, 0], [22, 0]], y).dots([[21, 2], [20, 1]], '#ff8a1f').dots([[23, 1], [19, 0]], W);
    g.rect(10, 29, 5, 2, K).rect(17, 29, 5, 2, K);
  },
  palomo(g) {
    const c = '#a8b8d8', d = '#7888a8', n = '#5fc0a0', cap = '#8a5a2a', o = '#ff9a3a';
    g.poly([[24, 21], [31, 19], [30, 25]], '#e8413c');
    g.ell(16, 18, 10, 10.5, c);
    g.ell(16, 8, 8, 4.5, cap);
    g.ell(5, 21, 3.5, 5.5, d).ell(27, 21, 3, 5.5, d);
    g.rect(11, 28, 3, 3, o).rect(18, 28, 3, 3, o);
    shade(g, c, d, 15, 16, 10, 10);
    g.outline();
    g.rect(9, 9, 6, 4, '#bfe8ff').rect(17, 9, 6, 4, '#bfe8ff').ring(12, 11, 3.5, 2.5, '#3a3040').ring(20, 11, 3.5, 2.5, '#3a3040');
    g.line(8, 9, 24, 9, '#5a3a1a');
    g.eye(12, 14, K, 3).eye(18, 14, K, 3);
    g.poly([[14, 18], [18, 18], [16, 21]], o);
    g.rect(9, 21, 14, 2, n).rect(10, 23, 12, 1, '#a06ac0');
    g.dots([[8, 24], [10, 26], [22, 26], [24, 24]], d);
  },
  prisma(g) {
    const c = '#fff6fc', d = '#e8c8e8', m = '#ffd0e8', gold = '#ffd23f';
    g.poly([[15, 1], [17, 1], [18, 8], [14, 8]], gold);
    g.poly([[9, 9], [9, 3], [13, 7]], c).poly([[23, 9], [23, 3], [19, 7]], c);
    g.ell(16, 14, 9, 8, c);
    g.ell(16, 25, 7, 5.5, c);
    g.rect(10, 28, 4, 3, c).rect(18, 28, 4, 3, c);
    g.poly([[6, 9], [9, 7], [8, 22], [4, 26], [5, 16]], '#ff6a8a');
    g.poly([[4, 26], [8, 22], [9, 26], [6, 30]], '#ffb020');
    shade(g, c, d, 16, 12, 9, 9);
    g.outline();
    g.dots([[15, 3], [16, 5], [15, 7]], '#c89a1a');
    g.line(6, 12, 7, 21, '#ffd23f').line(7, 12, 8, 19, '#5fd35f').line(5, 18, 6, 24, '#4ad0ff').line(7, 24, 8, 28, '#a35cff');
    g.eye(11, 11, K, 4).eye(18, 11, K, 4);
    g.ell(16, 18.5, 5, 3, m).dots([[14, 18], [18, 18]], '#d088b0');
    g.dots([[10, 28], [11, 28], [12, 28], [13, 28], [18, 28], [19, 28], [20, 28], [21, 28]], '#c8a8e0');
  },
  toro(g) {
    const c = '#c0503a', d = '#8a3020', s = '#f0b8a0', hn = '#fff6e0';
    g.poly([[8, 10], [3, 9], [1, 3], [4, 6], [8, 7]], hn).poly([[24, 10], [29, 9], [31, 3], [28, 6], [24, 7]], hn);
    g.ell(16, 12, 9.5, 7.5, c);
    g.ell(16, 24.5, 7.5, 5.5, c);
    g.rect(9, 28, 5, 3, '#2a2030').rect(18, 28, 5, 3, '#2a2030');
    shade(g, c, d, 15, 10, 9, 8);
    g.outline();
    g.ell(16, 17, 6, 3.5, s).dots([[14, 17], [18, 17]], d);
    g.ring(16, 20.5, 2, 1.6, '#ffd23f');
    g.eye(11, 10, K, 3).eye(18, 10, K, 3);
    g.line(10, 8, 14, 10, K).line(18, 10, 22, 8, K);
    g.rect(13, 5, 6, 2, '#2a2030');
  },
  tuerca(g) {
    const c = '#b87a3a', d = '#8a5422', b = '#f0d0a0', hat = '#ffd23f', t = '#5a3a1a';
    g.ell(5, 27, 4, 3, t);
    g.ell(16, 13, 9, 7.5, c);
    g.ell(16, 24, 8, 6, c);
    g.ell(10, 29.5, 3, 1.6, d).ell(22, 29.5, 3, 1.6, d);
    g.ell(16, 7, 8.5, 4.5, hat).rect(6, 7, 20, 2, hat);
    g.line(27, 15, 27, 26, '#a0a8b8').ell(27, 14, 2.5, 2.5, '#a0a8b8');
    shade(g, c, d, 15, 11, 9, 9);
    g.outline();
    g.dots([[27, 13]], K).line(6, 9, 26, 9, '#d0a020');
    g.dots([[3, 26], [5, 27], [7, 26], [4, 28], [6, 28]], '#3a2410');
    g.eye(11, 11, K, 3).eye(18, 11, K, 3);
    g.ell(16, 16.5, 4, 2.5, b).rect(15, 15, 2, 1, K);
    g.rect(14, 18, 4, 3, W).line(16, 18, 16, 20, '#c8c8d0');
    g.ell(16, 24.5, 4.5, 3.5, b);
  },
  zaz(g) {
    const c = '#ff7a1f', d = '#d0560a', w = '#fff4e8';
    g.ell(26, 20, 4.5, 8, c);
    g.poly([[8, 10], [7, 1], [13, 6]], c).poly([[24, 10], [25, 1], [19, 6]], c);
    g.ell(16, 13, 9.5, 7, c);
    g.poly([[7, 14], [16, 21], [25, 14], [16, 17]], c);
    g.ell(15, 24.5, 6.5, 5.5, c);
    g.rect(9, 28, 4, 3, '#2a2030').rect(17, 28, 4, 3, '#2a2030');
    shade(g, c, d, 14, 11, 9, 8);
    g.outline();
    g.ell(26, 26, 3.5, 3, w);
    g.dots([[9, 4], [9, 6], [23, 4], [23, 6]], '#2a2030');
    g.poly([[9, 15], [16, 21], [23, 15], [16, 18]], w);
    g.ell(15, 25, 4, 3.5, w);
    g.rect(16, 19, 2, 2, K);
    g.rect(10, 12, 4, 2, W).rect(18, 12, 4, 2, W).rect(12, 12, 2, 2, K).rect(20, 12, 2, 2, K);
    g.line(10, 11, 14, 11, K).line(18, 11, 22, 11, K);
    g.line(13, 16, 15, 17, K).line(17, 17, 20, 15, K);
  },
  ardi(g) {
    const c = '#c08a5a', d = '#8a5a32', b = '#f4dcc0', m = '#d8a878';
    g.ell(16, 28, 7, 2.5, m);
    g.poly([[2, 13], [8, 15], [16, 16], [24, 15], [30, 13], [28, 24], [16, 26], [4, 24]], m);
    g.ell(9, 6, 3, 3, c).ell(23, 6, 3, 3, c);
    g.ell(16, 12, 8.5, 7, c);
    g.ell(16, 21, 6, 5.5, c);
    shade(g, m, '#b08050', 16, 16, 12, 6);
    shade(g, c, d, 15, 10, 8.5, 8);
    g.outline();
    g.dots([[9, 6], [23, 6]], '#ffb0c8');
    g.ell(16, 21.5, 3.5, 3.5, b);
    g.ell(12, 12, 3, 3, W).ell(20, 12, 3, 3, W);
    g.rect(12, 11, 2, 3, K).rect(20, 11, 2, 3, K).dots([[12, 11], [20, 11]], W);
    g.dots([[16, 15]], '#ff7aa8').line(15, 16, 17, 16, K);
    g.dots([[3, 13], [29, 13]], b);
    for (const x of [8, 12, 20, 24]) g.line(x, 26, x, 28, '#b08050');
  },
  lata(g) {
    const m = '#d0d8e8', md = '#9aa4b8', pl = '#e8413c', sh = '#3a6fd8';
    g.poly([[16, 4], [14, 0], [19, 1], [22, 4]], pl);
    g.rect(9, 4, 14, 13, m).rect(8, 6, 16, 10, m);
    g.rect(9, 17, 14, 9, m);
    g.ell(5, 21, 4, 5, sh);
    g.line(27, 10, 27, 24, '#e0e6f0').rect(25, 22, 5, 1, '#8a5a2a');
    g.rect(10, 26, 5, 5, md).rect(17, 26, 5, 5, md);
    shade(g, m, md, 14, 10, 7, 14);
    g.outline();
    g.rect(9, 10, 14, 3, '#2a2836');
    g.dots([[12, 11], [13, 11], [19, 11], [20, 11]], '#7fd8ff');
    g.line(16, 4, 16, 9, md).line(16, 13, 16, 16, md);
    g.dots([[11, 15], [13, 15], [19, 15], [21, 15]], md);
    g.line(9, 17, 22, 17, K);
    g.rect(14, 19, 4, 4, '#ffd23f');
    g.line(5, 17, 5, 25, '#ffd23f').line(2, 21, 8, 21, '#ffd23f');
  },
  bruma(g) {
    const c = '#9ae8e0', d = '#5ac0c0', l = '#d8fff8';
    g.ell(16, 13, 10.5, 10, c);
    g.rect(6, 13, 21, 12, c);
    g.ell(8.5, 25, 2.8, 3.5, c).ell(14, 26.5, 2.8, 3.5, c).ell(19.5, 25, 2.8, 3.5, c).ell(25, 27, 2.5, 3, c);
    g.ring(21, 2.5, 3, 3, c, 1.2);
    g.ell(29, 9, 1.8, 1.8, l).ell(3, 16, 1.5, 1.5, l);
    shade(g, c, d, 15, 12, 10, 12);
    g.outline();
    g.ell(11, 7, 2, 2.5, l);
    g.rect(10, 12, 4, 5, K).rect(18, 12, 4, 5, K).dots([[11, 13], [19, 13]], W);
    g.ell(16, 20, 2, 1.6, '#2a5a60');
    g.dots([[8, 18], [9, 18], [23, 18], [24, 18]], '#ff9ad8');
  },
};

const cache = new Map<CharId, Pixels>();

/** Pixeles 32x32 del personaje (null = transparente). */
export function charPixels(id: CharId): Pixels {
  let px = cache.get(id);
  if (!px) {
    const g = new G();
    (ART[id] ?? ART.pip)(g);
    px = g.p;
    cache.set(id, px);
  }
  return px;
}

export const ART_IDS = Object.keys(ART) as CharId[];
