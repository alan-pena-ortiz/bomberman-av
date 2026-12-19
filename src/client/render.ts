import { ITEM_NAMES, CURSE_NAMES } from '../shared/constants.ts';
import { W, H, SLOT_COLORS, T_WALL, T_BLOCK, SUDDEN_DEATH_TICK, TICK_RATE, WINS_TO_MATCH, LIVES, sec, F_ICE, F_MUD, F_BUSH, F_VOID, DX, DY } from '../shared/constants.ts';
import { EVENT_INFO, evOn } from '../shared/events.ts';
import { LAYOUT_NAMES, RULE_NAMES } from '../shared/maps.ts';
import { getChar } from '../shared/characters.ts';
import type { GameState, Player } from '../shared/types.ts';
import { charSprite, puSprite, themeTiles, THEME_INFO } from './sprites.ts';
import type { World3D } from './world3d.ts';

export interface Circle { x: number; y: number; r: number }

export interface Layout {
  w: number;
  h: number;
  T: number;
  bx: number;
  by: number;
  landscape: boolean;
  hud: { x: number; y: number; w: number; h: number };
  joy: { x: number; y: number };
  joyR: number;
  bomb: Circle;
  abil: Circle;
}

export interface ControlsView {
  joy: { ox: number; oy: number; x: number; y: number } | null;
  bombDown: boolean;
  abilDown: boolean;
  touch: boolean;
}

export interface View {
  s: GameState;
  prev: Pick<GameState, 'bombs' | 'players'> | null;
  alpha: number;
  meId: number | null;
  /** Posición a dibujar (predicción propia / interpolación de red); null = usar el estado. */
  posOf?: (p: Player) => { x: number; y: number } | null;
  /** Bombas recién puestas que el servidor aún no confirma (para que se vean al instante). */
  ghostBombs?: { x: number; y: number }[];
  wins: Record<number, number>;
  round: number;
  controls: ControlsView;
  now: number;
}

function readInsets() {
  const el = document.getElementById('safe');
  if (!el) return { t: 0, r: 0, b: 0, l: 0 };
  const cs = getComputedStyle(el);
  return {
    t: parseFloat(cs.paddingTop) || 0,
    r: parseFloat(cs.paddingRight) || 0,
    b: parseFloat(cs.paddingBottom) || 0,
    l: parseFloat(cs.paddingLeft) || 0,
  };
}

export function computeLayout(w: number, h: number): Layout {
  const ins = readInsets();
  const landscape = w > h;
  if (landscape) {
    const side = Math.max(150, Math.min(230, w * 0.21));
    const T = Math.max(8, Math.floor(Math.min((h - ins.t - ins.b - 10) / H, (w - ins.l - ins.r - 2 * side) / W)));
    const bw = T * W;
    const bh = T * H;
    const bx = Math.round((w - bw) / 2);
    const by = Math.round(ins.t + (h - ins.t - ins.b - bh) / 2);
    const leftW = bx - ins.l;
    const rightW = w - ins.r - (bx + bw);
    // Simétrico: joystick y bomba del mismo tamaño, a la misma altura y centrados en su columna.
    const R = Math.max(38, Math.min(54, Math.min(leftW, rightW) * 0.3));
    const cy = h - ins.b - R - 16;
    const ra = Math.round(R * 0.7);
    const bombX = bx + bw + rightW / 2;
    return {
      w, h, T, bx, by, landscape,
      hud: { x: ins.l + 8, y: by, w: leftW - 16, h: Math.max(60, cy - R - 16 - by) },
      joy: { x: ins.l + leftW / 2, y: cy },
      joyR: R,
      bomb: { x: bombX, y: cy, r: R },
      abil: { x: bombX, y: cy - R - ra - 30, r: ra },
    };
  }
  // Vertical: HUD 2x2 arriba, tablero, reloj y una fila simétrica de controles:
  // joystick a la izquierda, habilidad al centro y bomba a la derecha, todos a la misma altura.
  const hudH = 2 * 42 + 4 + 8;
  const T = Math.max(8, Math.floor(Math.min((w - ins.l - ins.r - 6) / W, (h - ins.t - ins.b - hudH - 24 - 190) / H)));
  const bw = T * W;
  const bh = T * H;
  const bx = Math.round((w - bw) / 2);
  const by = ins.t + hudH;
  const top = by + bh + 24;
  const bottom = h - ins.b;
  const room = bottom - top;
  const R = Math.max(42, Math.min(60, room * 0.24, (w - ins.l - ins.r) * 0.15));
  const cy = Math.round(Math.min((top + bottom) / 2 + 10, bottom - R - 12));
  const m = 22;
  return {
    w, h, T, bx, by, landscape,
    hud: { x: ins.l + 6, y: ins.t + 4, w: w - ins.l - ins.r - 158, h: hudH - 8 },
    joy: { x: ins.l + m + R, y: cy },
    joyR: R,
    bomb: { x: w - ins.r - m - R, y: cy, r: R },
    abil: { x: (ins.l + w - ins.r) / 2, y: cy, r: Math.round(R * 0.7) },
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class Renderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  layout: Layout;
  private dpr = 1;
  private board = document.createElement('canvas');
  private boardKey = '';
  private hud = document.createElement('canvas');
  private hudKey = '';
  // efectos
  private lastNow = 0;
  private lastTick = -1;
  private shakeAmt = 0;
  private prevGrid: number[] | null = null;
  private fx: { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number; g: number }[] = [];
  private amb: { x: number; y: number; vx: number; vy: number; s: number; ph: number }[] = [];
  private ambKey = '';
  private flash = 0; // destello blanco (rayos, cambio de lugares)
  private pAlpha = 1; // transparencia de los jugadores (modo fantasma)
  private confettiDone = false;
  private wind: { x: number; y: number; l: number }[] = [];
  private texts: { x: number; y: number; text: string; life: number; color: string }[] = [];
  // modo 3D: el mundo lo dibuja World3D en su lienzo; aquí quedan el fondo (otro lienzo), textos y HUD
  private w3d: World3D | null = null;
  private bgCanvas: HTMLCanvasElement | null = null;
  private layers3d = false;
  private rings: { x: number; y: number; t: number; big: boolean }[] = [];
  private glowSpr: HTMLCanvasElement | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.layout = computeLayout(innerWidth, innerHeight);
    this.resize();
  }

  resize(): void {
    // 2x es suficiente para pixel art y la mitad de trabajo que 3x en iPhone.
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.boardKey = this.hudKey = '';
    const w = innerWidth;
    const h = innerHeight;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.layout = computeLayout(w, h);
    if (this.bgCanvas) {
      this.bgCanvas.width = Math.round(w * this.dpr);
      this.bgCanvas.height = Math.round(h * this.dpr);
      this.bgCanvas.style.width = w + 'px';
      this.bgCanvas.style.height = h + 'px';
    }
    this.w3d?.resize(w, h, this.dpr);
  }

  /** Activa (o quita, con null) el modo 3D. */
  attach3d(w: World3D | null, bg: HTMLCanvasElement | null): void {
    this.show3d(false);
    this.w3d = w;
    this.bgCanvas = bg;
    this.resize();
  }

  get is3d(): boolean {
    return !!this.w3d;
  }

  private show3d(on: boolean): void {
    if (this.layers3d === on) return;
    this.layers3d = on;
    if (this.w3d) this.w3d.canvas.style.display = on ? 'block' : 'none';
    if (this.bgCanvas) this.bgCanvas.style.display = on ? 'block' : 'none';
  }

  backdrop(now: number): void {
    this.show3d(false);
    const { ctx } = this;
    const { w, h } = this.layout;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#1b1530';
    ctx.fillRect(0, 0, w, h);
    const S = 48;
    const off = (now / 40) % S;
    ctx.globalAlpha = 0.07;
    for (let y = -S; y < h + S; y += S) {
      for (let x = -S; x < w + S; x += S) {
        if (((x + y) / S) % 2 === 0) ctx.drawImage(puSprite(1), x + off, y + off, S * 0.6, S * 0.6);
      }
    }
    ctx.globalAlpha = 1;
  }

  draw(v: View): void {
    if (this.w3d) {
      this.draw3d(v);
      return;
    }
    this.show3d(false);
    const base = this.layout;
    this.layout = this.zoomed(v.s, base);
    try {
      this.drawWorld(v, base);
    } finally {
      this.layout = base;
    }
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawHud(v);
    this.drawControls(v);
  }

  private zoomKey = '';
  private zoomBox = { x0: 0, y0: 0, x1: W - 1, y1: H - 1, rect: true };
  /** Mapas chicos o con forma: la cámara se acerca para que se vean grandes. */
  private zoomed(s: GameState, base: Layout): Layout {
    const floor = s.floor ?? [];
    const key = floor.join('');
    if (key !== this.zoomKey) {
      this.zoomKey = key;
      let x0 = W, y0 = H, x1 = -1, y1 = -1;
      for (let i = 0; i < W * H; i++) {
        if (floor[i] === F_VOID) continue;
        const x = i % W;
        const y = Math.floor(i / W);
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
      if (x1 < 0) { x0 = 0; y0 = 0; x1 = W - 1; y1 = H - 1; }
      let rect = true;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (floor[y * W + x] === F_VOID) rect = false;
      this.zoomBox = { x0, y0, x1, y1, rect };
    }
    const z = this.zoomBox;
    const bw = z.x1 - z.x0 + 1;
    const bh = z.y1 - z.y0 + 1;
    const k = Math.min(W / bw, H / bh, 1.6);
    if (k <= 1.001) return base;
    const T = base.T * k;
    return {
      ...base,
      T,
      bx: base.bx + (W * base.T - bw * T) / 2 - z.x0 * T,
      by: base.by + (H * base.T - bh * T) / 2 - z.y0 * T,
    };
  }

  /** Pinta solo las casillas del mapa (no el vacío de alrededor). */
  private fillPlayable(s: GameState, color: string): void {
    const { ctx } = this;
    const { T, bx, by } = this.layout;
    const floor = s.floor ?? [];
    ctx.fillStyle = color;
    for (let i = 0; i < W * H; i++) if (floor[i] !== F_VOID) ctx.fillRect(bx + (i % W) * T, by + Math.floor(i / W) * T, T + 0.5, T + 0.5);
  }

  private drawWorld(v: View, base: Layout): void {
    const { ctx } = this;
    const { T, bx, by } = this.layout;
    const s = v.s;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    const theme = s.theme ?? 0;
    const info = THEME_INFO[theme] ?? THEME_INFO[0];
    const tiles = themeTiles(theme);
    const dt = Math.min(0.05, Math.max(0, (v.now - this.lastNow) / 1000));
    this.lastNow = v.now;
    this.themeBackdrop(info, v.now, dt);
    this.gameEffects(v, s, dt);

    ctx.save();
    ctx.beginPath();
    ctx.rect(base.bx - 8, base.by - 8, W * base.T + 16, H * base.T + 16);
    ctx.clip();
    // Sacudida de cámara (explosiones, terremoto): solo mueve el tablero.
    const sh = this.shakeAmt;
    if (sh > 0.2) ctx.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);
    this.shakeAmt *= Math.pow(0.0015, dt);

    // marco del tablero con el color del tema (en mapas con forma, una sombra por casilla)
    const zb = this.zoomBox;
    const fx0 = bx + zb.x0 * T;
    const fy0 = by + zb.y0 * T;
    const fw = (zb.x1 - zb.x0 + 1) * T;
    const fh = (zb.y1 - zb.y0 + 1) * T;
    if (zb.rect) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(fx0 - 3, fy0 + 4, fw + 6, fh + 3);
      ctx.strokeStyle = info.accent;
      ctx.globalAlpha = 0.55 + 0.25 * Math.sin(v.now / 600);
      ctx.lineWidth = 3;
      ctx.strokeRect(fx0 - 2.5, fy0 - 2.5, fw + 5, fh + 5);
      ctx.globalAlpha = 1;
    } else {
      const fl = s.floor ?? [];
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      for (let i = 0; i < W * H; i++) if (fl[i] !== F_VOID) ctx.fillRect(bx + (i % W) * T + 3, by + Math.floor(i / W) * T + 5, T, T);
      ctx.shadowColor = info.accent;
      ctx.shadowBlur = 0;
    }

    // Tablero: se redibuja solo cuando cambia (bloques rotos, muerte súbita, tema).
    const floor = s.floor ?? [];
    const key = s.grid.join('') + T + this.dpr + '|' + theme + '|' + floor.join('');
    if (key !== this.boardKey) {
      this.boardKey = key;
      const c = this.board;
      c.width = W * T * this.dpr;
      c.height = H * T * this.dpr;
      const g = c.getContext('2d')!;
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      g.imageSmoothingEnabled = false;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const t = s.grid[y * W + x];
          const px = x * T;
          const py = y * T;
          if (floor[y * W + x] === F_VOID) continue;
          if (t === T_WALL) g.drawImage(tiles.wall, px, py, T, T);
          else {
            g.drawImage((x + y) % 2 ? tiles.floorA : tiles.floorB, px, py, T, T);
            const fl = floor[y * W + x];
            if (fl === F_ICE) {
              g.fillStyle = 'rgba(190,240,255,0.55)';
              g.fillRect(px, py, T, T);
              g.fillStyle = 'rgba(255,255,255,0.7)';
              g.fillRect(px + T * 0.15, py + T * 0.2, T * 0.35, T * 0.06);
              g.fillRect(px + T * 0.55, py + T * 0.65, T * 0.25, T * 0.06);
            } else if (fl === F_MUD) {
              g.fillStyle = 'rgba(90,55,25,0.75)';
              g.beginPath();
              g.ellipse(px + T / 2, py + T / 2, T * 0.5, T * 0.42, 0, 0, Math.PI * 2);
              g.fill();
              g.fillStyle = 'rgba(140,95,50,0.8)';
              g.fillRect(px + T * 0.25, py + T * 0.35, T * 0.12, T * 0.08);
              g.fillRect(px + T * 0.6, py + T * 0.55, T * 0.1, T * 0.07);
            } else if (fl === F_BUSH) {
              g.fillStyle = 'rgba(20,70,25,0.45)';
              g.fillRect(px, py, T, T);
            }
            if (t === T_BLOCK) g.drawImage(tiles.block, px, py, T, T);
            else if (y > 0 && s.grid[(y - 1) * W + x] !== 0) g.drawImage(tiles.shadow, px, py, T, T);
          }
        }
      }
    }
    ctx.drawImage(this.board, bx, by, W * T, H * T);
    this.drawPortals(v, s);
    if (evOn(s, 'rink')) {
      this.fillPlayable(s, `rgba(180,235,255,${0.22 + 0.05 * Math.sin(v.now / 300)})`);
    }
    if (evOn(s, 'jackpot')) {
      // destellos dorados sobre los bloques
      for (let i = 0; i < W * H; i++) {
        if (s.grid[i] !== T_BLOCK) continue;
        const ph = (v.now / 400 + i * 1.7) % 3;
        if (ph > 0.6) continue;
        ctx.fillStyle = `rgba(255,225,80,${0.9 - ph})`;
        const sx = bx + ((i % W) + 0.2 + ((i * 7) % 6) / 10) * T;
        const sy = by + (Math.floor(i / W) + 0.2 + ((i * 3) % 6) / 10) * T;
        ctx.fillRect(sx - 1, sy - T * 0.1, 2, T * 0.2);
        ctx.fillRect(sx - T * 0.1, sy - 1, T * 0.2, 2);
      }
    }

    // Power-ups
    for (const pu of s.powerups) {
      const px = bx + pu.x * T;
      const py = by + pu.y * T;
      const bob = Math.sin(v.now / 200 + pu.x) * T * 0.07;
      // halo que late para que se note que se puede agarrar
      const glow = ctx.createRadialGradient(px + T / 2, py + T / 2, T * 0.1, px + T / 2, py + T / 2, T * 0.75);
      glow.addColorStop(0, `rgba(255,230,120,${0.45 + 0.2 * Math.sin(v.now / 180 + pu.y)})`);
      glow.addColorStop(1, 'rgba(255,230,120,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(px - T * 0.25, py - T * 0.25, T * 1.5, T * 1.5);
      const rare = pu.kind >= 6;
      ctx.fillStyle = rare ? '#3a1a5a' : '#1e2a5a';
      ctx.fillRect(px + T * 0.1, py + T * 0.1 + bob, T * 0.8, T * 0.8);
      ctx.strokeStyle = rare ? `hsl(${(v.now / 4 + pu.x * 40) % 360}, 90%, 65%)` : Math.floor(v.now / 250) % 2 ? '#ffd23f' : '#ffffff';
      ctx.lineWidth = Math.max(1, T * 0.06);
      ctx.strokeRect(px + T * 0.1, py + T * 0.1 + bob, T * 0.8, T * 0.8);
      ctx.drawImage(puSprite(pu.kind), px + T * 0.18, py + T * 0.18 + bob, T * 0.64, T * 0.64);
      // destello que gira
      const a = v.now / 300 + pu.x * 2;
      const sx = px + T / 2 + Math.cos(a) * T * 0.45;
      const sy = py + T / 2 + bob + Math.sin(a) * T * 0.45;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sx - 1, sy - T * 0.08, 2, T * 0.16);
      ctx.fillRect(sx - T * 0.08, sy - 1, T * 0.16, 2);
    }

    this.drawMapEvent(v, s);


    // Bombas
    const prevBombs = new Map((v.prev?.bombs ?? []).map((b) => [b.id, b]));
    const ghosts = (v.ghostBombs ?? []).map((g, i) => ({ id: -1 - i, x: g.x, y: g.y, fuse: 999 }));
    for (const b of [...s.bombs, ...ghosts]) {
      const pb = prevBombs.get(b.id);
      const x = pb ? lerp(pb.x, b.x, v.alpha) : b.x;
      const y = pb ? lerp(pb.y, b.y, v.alpha) : b.y;
      const cx = bx + (x + 0.5) * T;
      const cy = by + (y + 0.5) * T;
      const late = b.fuse < sec(0.75);
      const rate = late ? 40 : 90;
      const pulse = 1 + Math.sin(v.now / rate) * 0.07;
      const real = s.bombs.find((o) => o.id === b.id);
      const big = !!real && real.owner === 0 && real.range >= 5;
      const r = T * (big ? 0.5 : 0.36) * pulse;
      if (big) {
        // la bomba gigante marca su alcance
        ctx.fillStyle = `rgba(255,30,30,${0.3 + 0.15 * Math.sin(v.now / 90)})`;
        ctx.strokeStyle = 'rgba(255,90,90,0.8)';
        ctx.lineWidth = 1.5;
        for (let d = 1; d <= 4; d++) {
          for (let i = 1; i <= real.range; i++) {
            const tx = b.x + DX[d] * i;
            const ty = b.y + DY[d] * i;
            if (tx < 0 || ty < 0 || tx >= W || ty >= H) break;
            const t = s.grid[ty * W + tx];
            if (t === T_WALL) break;
            ctx.fillRect(bx + tx * T, by + ty * T, T, T);
            ctx.strokeRect(bx + tx * T + 2, by + ty * T + 2, T - 4, T - 4);
            if (t === T_BLOCK) break;
          }
        }
      }
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + T * 0.32, T * 0.3, T * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = evOn(s, 'freeze') ? '#5a9ad8' : late && Math.floor(v.now / 80) % 2 ? '#5a1010' : '#1d1d2b';
      ctx.beginPath();
      ctx.arc(cx, cy + T * 0.05, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.arc(cx - r * 0.35, cy - r * 0.3, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#c8a26a';
      ctx.lineWidth = Math.max(1, T * 0.07);
      ctx.beginPath();
      ctx.moveTo(cx + r * 0.4, cy - r * 0.7);
      ctx.quadraticCurveTo(cx + r * 0.7, cy - r * 1.3, cx + r * 0.95, cy - r * 1.05);
      ctx.stroke();
      ctx.fillStyle = Math.floor(v.now / 60) % 2 ? '#ffd23f' : '#ff6a00';
      ctx.beginPath();
      ctx.arc(cx + r * 0.95, cy - r * 1.05, T * 0.08 * (1 + Math.random() * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }

    // Llamas
    const fset = new Set(s.flames.map((f) => f.y * W + f.x));
    for (const f of s.flames) {
      const px = bx + f.x * T;
      const py = by + f.y * T;
      const l = fset.has(f.y * W + f.x - 1);
      const r = fset.has(f.y * W + f.x + 1);
      const u = fset.has((f.y - 1) * W + f.x);
      const d = fset.has((f.y + 1) * W + f.x);
      ctx.globalAlpha = Math.min(1, f.t / 4);
      const flick = 1 + Math.sin(v.now / 30 + f.x * 3 + f.y) * 0.06;
      const bands: [string, number][] = [['#ff4b1f', 0.82], ['#ffb12b', 0.52], ['#fff6c8', 0.24]];
      for (const [col, k] of bands) {
        const thick = T * k * flick;
        const inset = (T - thick) / 2;
        ctx.fillStyle = col;
        const horiz = l || r || (!u && !d);
        const vert = u || d || (!l && !r);
        if (horiz) ctx.fillRect(px + (l ? 0 : inset), py + inset, T - (l ? 0 : inset) - (r ? 0 : inset), thick);
        if (vert) ctx.fillRect(px + inset, py + (u ? 0 : inset), thick, T - (u ? 0 : inset) - (d ? 0 : inset));
      }
    }
    ctx.globalAlpha = 1;
    // brillo del fuego y ondas expansivas (mezcla aditiva)
    if (s.flames.length || this.rings.length) {
      if (!this.glowSpr) {
        const c = document.createElement('canvas');
        c.width = c.height = 64;
        const g = c.getContext('2d')!;
        const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
        gr.addColorStop(0, 'rgba(255,170,60,0.55)');
        gr.addColorStop(1, 'rgba(255,90,20,0)');
        g.fillStyle = gr;
        g.fillRect(0, 0, 64, 64);
        this.glowSpr = c;
      }
      ctx.globalCompositeOperation = 'lighter';
      for (const f of s.flames) {
        ctx.globalAlpha = Math.min(1, f.t / 6) * 0.8;
        ctx.drawImage(this.glowSpr, bx + (f.x - 0.6) * T, by + (f.y - 0.6) * T, T * 2.2, T * 2.2);
      }
      for (const r of this.rings) {
        const k = r.t / (r.big ? 0.48 : 0.34);
        const rad = T * (0.3 + (r.big ? 2.6 : 1.7) * (1 - (1 - k) * (1 - k)));
        ctx.globalAlpha = (1 - k) * 0.9;
        ctx.strokeStyle = '#ffb04a';
        ctx.lineWidth = Math.max(2, T * 0.18 * (1 - k));
        ctx.beginPath();
        ctx.ellipse(bx + r.x * T, by + r.y * T, rad, rad, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    // Jugadores
    const prevPlayers = new Map((v.prev?.players ?? []).map((p) => [p.id, p]));
    const drawList = s.players
      .map((p) => {
        let x = p.x;
        let y = p.y;
        const ext = p.alive ? v.posOf?.(p) : null;
        if (ext) ({ x, y } = ext);
        else {
          const pp = prevPlayers.get(p.id);
          if (pp && Math.abs(pp.x - p.x) + Math.abs(pp.y - p.y) < 1.5) {
            x = lerp(pp.x, p.x, v.alpha);
            y = lerp(pp.y, p.y, v.alpha);
          }
        }
        return { p, x, y };
      })
      .sort((a, b) => a.y - b.y);
    this.pAlpha = evOn(s, 'ghost') ? 0.55 + 0.15 * Math.sin(v.now / 150) : 1;
    for (const { p, x, y } of drawList) this.drawPlayer(v, p, x, y);
    this.pAlpha = 1;
    this.drawBushes(v, s, drawList);
    this.drawEventExtras(v, s);

    // Partículas (escombros, chispas)
    for (const f of this.fx) {
      ctx.globalAlpha = Math.max(0, f.life / f.max);
      ctx.fillStyle = f.color;
      ctx.fillRect(bx + f.x * T - f.size / 2, by + f.y * T - f.size / 2, f.size, f.size);
    }
    ctx.globalAlpha = 1;

    // Maldición activa: un icono que flota sobre la cabeza
    for (const { p, x, y } of drawList) {
      if (!p.alive || !p.curse) continue;
      const icon = (CURSE_NAMES[p.curse] ?? '').split(' ')[0];
      const bob = Math.sin(v.now / 140) * T * 0.06;
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = 'rgba(80, 20, 120, 0.75)';
      ctx.beginPath();
      ctx.arc(bx + (x + 0.5) * T, by + (y - 0.35) * T + bob, T * 0.26, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.font = `${Math.round(T * 0.36)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(icon, bx + (x + 0.5) * T, by + (y - 0.35) * T + bob);
    }
    // Textos flotantes (objetos, maldiciones, regalos)
    for (const t of this.texts) {
      ctx.globalAlpha = Math.min(1, t.life / 0.5);
      this.banner(t.text, bx + t.x * T, by + t.y * T, T * 0.36, t.color);
    }
    ctx.globalAlpha = 1;

    this.drawOverlays(v, s, drawList);

    this.boardTexts(v, s, info);

    ctx.restore();
  }

  /** Modo 3D: fondo en su lienzo, el mundo en WebGL y encima textos, partículas y HUD proyectados. */
  private draw3d(v: View): void {
    const w3 = this.w3d!;
    this.show3d(true);
    const L = this.layout;
    const s = v.s;
    const { ctx } = this;
    const info = THEME_INFO[s.theme ?? 0] ?? THEME_INFO[0];
    const dt = Math.min(0.05, Math.max(0, (v.now - this.lastNow) / 1000));
    this.lastNow = v.now;
    if (this.bgCanvas) {
      const main = this.ctx;
      this.ctx = this.bgCanvas.getContext('2d')!;
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.themeBackdrop(info, v.now, dt);
      this.ctx = main;
    }
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, L.w, L.h);
    ctx.imageSmoothingEnabled = false;
    this.gameEffects(v, s, dt);
    const sh = this.shakeAmt;
    const shake = sh > 0.2 ? { x: (Math.random() - 0.5) * sh, y: (Math.random() - 0.5) * sh } : { x: 0, y: 0 };
    this.shakeAmt *= Math.pow(0.0015, dt);
    w3.render(v, L, shake);
    this.overlay3d(v, s, w3);
    if (w3.fpOn) this.radar(v, s, w3.fpAngle);
    this.boardTexts(v, s, info);
    this.eventBanner(s);
    this.drawHud(v);
    this.drawControls(v);
  }

  private overlay3d(v: View, s: GameState, w3: World3D): void {
    const { ctx } = this;
    const T = this.layout.T;
    // partículas (escombros, chispas, confeti)
    for (const f of this.fx) {
      const p = w3.project(f.x, f.y, 0.55);
      const size = Math.max(2, (f.size / T) * p.s);
      ctx.globalAlpha = Math.max(0, f.life / f.max);
      ctx.fillStyle = f.color;
      ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
    const prev = new Map((v.prev?.players ?? []).map((p) => [p.id, p]));
    for (const p of s.players) {
      if (!p.alive) continue;
      if (w3.fpOn && p.id === v.meId) continue; // en primera persona mi cabeza está en la cámara
      let x = p.x;
      let y = p.y;
      const ext = v.posOf?.(p);
      if (ext) ({ x, y } = ext);
      else {
        const pp = prev.get(p.id);
        if (pp && Math.abs(pp.x - p.x) + Math.abs(pp.y - p.y) < 1.5) {
          x = lerp(pp.x, p.x, v.alpha);
          y = lerp(pp.y, p.y, v.alpha);
        }
      }
      const lift = p.fly > 0 ? 0.4 : 0;
      const head = w3.project(x + 0.5, y + 0.58, 1.3 + lift);
      if (p.stun > 0) {
        ctx.fillStyle = '#ffe14d';
        ctx.font = `900 ${Math.round(head.s * 0.34)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let i = 0; i < 3; i++) {
          const a = v.now / 160 + (i * Math.PI * 2) / 3;
          ctx.fillText('★', head.x + Math.cos(a) * head.s * 0.38, head.y + Math.sin(a) * head.s * 0.12);
        }
      }
      if (p.curse) {
        const icon = (CURSE_NAMES[p.curse] ?? '').split(' ')[0];
        const cy = head.y - head.s * 0.35 + Math.sin(v.now / 140) * head.s * 0.06;
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = 'rgba(80, 20, 120, 0.75)';
        ctx.beginPath();
        ctx.arc(head.x, cy, head.s * 0.26, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.font = `${Math.round(head.s * 0.36)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(icon, head.x, cy);
      }
      if (p.id === v.meId && !p.curse) {
        const ty = head.y - head.s * 0.05 + Math.sin(v.now / 150) * head.s * 0.05;
        const k = head.s * 0.16;
        ctx.fillStyle = SLOT_COLORS[p.slot];
        ctx.strokeStyle = '#14101c';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(head.x - k, ty - k);
        ctx.lineTo(head.x + k, ty - k);
        ctx.lineTo(head.x, ty);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
    // textos flotantes (objetos, maldiciones, regalos)
    for (const t of this.texts) {
      const p = w3.project(t.x, t.y + 0.7, 1.2);
      ctx.globalAlpha = Math.min(1, t.life / 0.5);
      this.banner(t.text, p.x, p.y, Math.max(11, p.s * 0.36), t.color);
    }
    ctx.globalAlpha = 1;
    // capas de pantalla sobre el tablero
    const r = w3.screenRect();
    const ev = s.ev;
    if (evOn(s, 'invert')) {
      ctx.strokeStyle = `rgba(255,122,216,${0.5 + 0.4 * Math.sin(v.now / 120)})`;
      ctx.lineWidth = 5;
      ctx.strokeRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
    }
    if (ev && (ev.kind === 'wind' || ev.kind === 'tilt') && evOn(s, ev.kind)) {
      if (this.wind.length < 40) this.wind.push({ x: Math.random() * W, y: Math.random() * H, l: 0.5 + Math.random() });
      const dx = DX[ev.dir];
      const dy = DY[ev.dir];
      ctx.strokeStyle = 'rgba(230,250,255,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (const w of this.wind) {
        w.x += dx * 0.25;
        w.y += dy * 0.25;
        if (w.x < -1 || w.x > W + 1 || w.y < -1 || w.y > H + 1) {
          w.x = dx > 0 ? -0.5 : dx < 0 ? W + 0.5 : Math.random() * W;
          w.y = dy > 0 ? -0.5 : dy < 0 ? H + 0.5 : Math.random() * H;
        }
        const a = w3.project(w.x, w.y, 0.7);
        const b = w3.project(w.x - dx * w.l, w.y - dy * w.l, 0.7);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
    } else this.wind.length = 0;
    if (this.flash > 0.01) {
      ctx.fillStyle = `rgba(255,255,255,${this.flash * 0.6})`;
      ctx.fillRect(r.x - 10, r.y - 10, r.w + 20, r.h + 20);
      this.flash *= 0.85;
    }
  }

  /**
   * Primera persona: minimapa redondo que gira contigo (arriba = hacia donde miras), con muros, bloques,
   * bombas, fuego, objetos, avisos de eventos y los demás jugadores.
   */
  private radar(v: View, s: GameState, yaw: number): void {
    const { ctx } = this;
    const L = this.layout;
    const me = s.players.find((p) => p.id === v.meId);
    if (!me) return;
    const pos = v.posOf?.(me) ?? me;
    const R = Math.round(Math.min(78, Math.max(52, Math.min(L.w, L.h) * 0.17)));
    const cx = L.landscape ? L.w / 2 : L.bx + W * L.T - R - 8;
    const cy = L.landscape ? R + 10 : L.by + R + 8;
    const VIEW = 5.5; // casillas de radio
    const k = R / VIEW;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(12, 10, 20, 0.72)';
    ctx.fill();
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(yaw);
    ctx.translate(-(pos.x + 0.5) * k, -(pos.y + 0.5) * k);
    const floor = s.floor ?? [];
    const x0 = Math.max(0, Math.floor(pos.x - VIEW - 2));
    const x1 = Math.min(W - 1, Math.ceil(pos.x + VIEW + 2));
    const y0 = Math.max(0, Math.floor(pos.y - VIEW - 2));
    const y1 = Math.min(H - 1, Math.ceil(pos.y + VIEW + 2));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x;
        if (floor[i] === F_VOID) continue;
        const t = s.grid[i];
        ctx.fillStyle = t === T_WALL ? '#8c8aa8' : t === T_BLOCK ? '#c0743c' : 'rgba(70, 90, 70, 0.55)';
        ctx.fillRect(x * k, y * k, k + 0.5, k + 0.5);
      }
    }
    const ev = s.ev;
    if (ev && s.tick <= ev.boom && ev.boom > ev.at) {
      ctx.fillStyle = `rgba(255, 50, 30, ${0.35 + 0.3 * Math.sin(v.now / 90)})`;
      for (const t of ev.tiles) ctx.fillRect((t % W) * k, Math.floor(t / W) * k, k, k);
    }
    ctx.fillStyle = '#ff9a1f';
    for (const f of s.flames) ctx.fillRect(f.x * k + 1, f.y * k + 1, k - 2, k - 2);
    for (const pu of s.powerups) {
      ctx.fillStyle = '#ffe36b';
      ctx.fillRect((pu.x + 0.3) * k, (pu.y + 0.3) * k, k * 0.4, k * 0.4);
    }
    for (const b of s.bombs) {
      ctx.fillStyle = b.fuse < sec(0.8) && Math.floor(v.now / 90) % 2 ? '#ff3b2f' : '#0b0b10';
      ctx.beginPath();
      ctx.arc((b.x + 0.5) * k, (b.y + 0.5) * k, k * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    for (const p of s.players) {
      if (!p.alive || p.id === me.id) continue;
      if (p.hide > 0) continue; // escondido en un arbusto o invisible
      const pp = v.posOf?.(p) ?? p;
      ctx.fillStyle = SLOT_COLORS[p.slot];
      ctx.beginPath();
      ctx.arc((pp.x + 0.5) * k, (pp.y + 0.5) * k, k * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#14101c';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
    // yo: flecha fija al centro apuntando hacia arriba (hacia donde miro) y el cono de visión
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, R, -Math.PI / 2 - 0.62, -Math.PI / 2 + 0.62);
    ctx.closePath();
    ctx.fill();
    const a = k * 0.55;
    ctx.fillStyle = me.alive ? SLOT_COLORS[me.slot] : '#888';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -a);
    ctx.lineTo(a * 0.75, a * 0.7);
    ctx.lineTo(0, a * 0.35);
    ctx.lineTo(-a * 0.75, a * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();
    // la bomba a mis pies no se ve en primera persona: aviso bajo el radar
    const under = s.bombs.find((b) => Math.abs(b.x - pos.x) < 0.6 && Math.abs(b.y - pos.y) < 0.6);
    if (under && me.alive) {
      const hot = under.fuse < sec(1);
      ctx.globalAlpha = hot && Math.floor(v.now / 120) % 2 ? 0.55 : 1;
      this.banner('💣 ¡Bomba a tus pies!', cx, cy + R + 14, 12, hot ? '#ff6a5a' : '#ffd23f');
      ctx.globalAlpha = 1;
    }
  }

  /** Letreros sobre el tablero: vidas al morir, ronda, regla especial y muerte súbita. */
  private boardTexts(v: View, s: GameState, info: (typeof THEME_INFO)[number]): void {
    const { ctx } = this;
    const { T, bx, by } = this.layout;
    // Aviso de vidas al morir
    const me = s.players.find((p) => p.id === v.meId);
    if (me && !me.alive && s.phase === 'play' && s.tick - me.deadAt > sec(0.4)) {
      const msg = me.lives > 0 ? `💔 Te ${me.lives === 1 ? 'queda 1 vida' : `quedan ${me.lives} vidas`}` : '☠ Eliminado';
      this.banner(msg, bx + (W * T) / 2, by + H * T * 0.3, T * 0.75, me.lives > 0 ? '#ff8fa3' : '#cccccc');
    }

    // Cartel de ronda
    if (s.tick < sec(2.2)) {
      ctx.globalAlpha = Math.min(1, (sec(2.2) - s.tick) / sec(0.6));
      const mid = by + (H * T) / 2;
      this.banner(s.tick < sec(1.5) ? `RONDA ${v.round}` : '¡YA!', bx + (W * T) / 2, mid - T * 0.4, T * 1.3);
      if (s.tick < sec(1.5)) {
        const layout = LAYOUT_NAMES[s.layout ?? 0] ?? '';
        this.banner(`${info.name} · ${layout}`, bx + (W * T) / 2, mid + T * 0.85, T * 0.6, info.accent);
      }
      ctx.globalAlpha = 1;
    }
    // regla especial de la ronda
    const rule = RULE_NAMES[s.rule ?? 0];
    if (rule && s.tick < sec(4)) {
      ctx.globalAlpha = Math.min(1, (sec(4) - s.tick) / sec(0.6));
      this.pill(rule, bx + (W * T) / 2, by + H * T * 0.82, T * 0.42, '#ffe14d');
      ctx.globalAlpha = 1;
    }
    if (s.tick >= SUDDEN_DEATH_TICK && s.tick < SUDDEN_DEATH_TICK + sec(2.5) && Math.floor(v.now / 200) % 2) {
      this.banner('¡MUERTE SÚBITA!', bx + (W * T) / 2, by + (H * T) / 2, T * 0.9, '#ff5252');
    }

  }

  /** Fondo del tema con degradado y partículas ambientales (hojas, arena, nieve, brasas...). */
  private themeBackdrop(info: (typeof THEME_INFO)[number], now: number, dt: number): void {
    const { ctx } = this;
    const { w, h } = this.layout;
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, info.bg);
    grad.addColorStop(1, info.bg2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    const key = info.particle + w + 'x' + h;
    if (key !== this.ambKey) {
      this.ambKey = key;
      const n = info.particle === 'star' || info.particle === 'warp' ? 60 : info.particle === 'bat' ? 10 : 36;
      this.amb = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, vx: 0, vy: 0, s: 1 + Math.random() * 2, ph: Math.random() * 6.28 }));
    }
    for (const p of this.amb) {
      let vx = 0;
      let vy = 0;
      let color = '#ffffff';
      let size = p.s * 2;
      let alpha = 0.5;
      switch (info.particle) {
        case 'leaf': vx = 14 + Math.sin(now / 900 + p.ph) * 18; vy = 16; color = p.ph > 3 ? '#7cff8a' : '#3fbf5a'; size = p.s * 2.5; break;
        case 'sand': vx = 70 * p.s; vy = Math.sin(now / 500 + p.ph) * 8; color = '#ffcf6a'; size = p.s * 1.5; alpha = 0.4; break;
        case 'snow': vx = Math.sin(now / 700 + p.ph) * 14; vy = 22 * p.s; color = '#ffffff'; size = p.s * 2.2; alpha = 0.75; break;
        case 'ember': vx = Math.sin(now / 400 + p.ph) * 10; vy = -30 * p.s; color = p.ph > 3 ? '#ff6a1f' : '#ffd23f'; size = p.s * 1.8; alpha = 0.8; break;
        case 'sprinkle': vx = 6; vy = 18 * p.s; color = ['#ff8fc8', '#8ad8ff', '#ffe14d', '#9aec9a'][Math.floor(p.ph) % 4]; size = p.s * 2; alpha = 0.7; break;
        case 'star': alpha = 0.3 + 0.7 * Math.abs(Math.sin(now / 600 + p.ph)); color = p.ph > 4 ? '#c8c0ff' : '#ffffff'; size = p.s * 1.4; break;
        case 'bubble': vx = Math.sin(now / 600 + p.ph) * 10; vy = -18 * p.s; color = '#bff4ff'; size = p.s * 2.4; alpha = 0.45; break;
        case 'warp': vy = 60 * p.s; color = p.ph > 4 ? '#ffb070' : '#ffffff'; size = p.s * 1.2; alpha = 0.8; break;
        case 'firefly': vx = Math.sin(now / 900 + p.ph * 3) * 20; vy = Math.cos(now / 1100 + p.ph) * 14; color = '#e8ff7a'; size = p.s * 1.6; alpha = 0.3 + 0.7 * Math.abs(Math.sin(now / 400 + p.ph)); break;
        case 'bat': vx = 40 + p.s * 10; vy = Math.sin(now / 200 + p.ph) * 25; color = '#0a0410'; size = p.s * 2.6; alpha = 0.85; break;
      }
      p.x += vx * dt;
      p.y += vy * dt;
      if (p.x > w + 10) p.x = -10;
      if (p.x < -10) p.x = w + 10;
      if (p.y > h + 10) p.y = -10;
      if (p.y < -10) p.y = h + 10;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      if (info.particle === 'warp') ctx.fillRect(p.x, p.y, Math.max(1, size * 0.6), size * 6);
      else if (info.particle === 'bat') {
        const flap = Math.sin(now / 60 + p.ph) * size * 0.5;
        ctx.fillRect(p.x - size, p.y - flap, size, size * 0.4);
        ctx.fillRect(p.x + size * 0.4, p.y - flap, size, size * 0.4);
        ctx.fillRect(p.x, p.y, size * 0.6, size * 0.6);
      } else if (info.particle === 'bubble') {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, size, 0, Math.PI * 2);
        ctx.stroke();
      } else ctx.fillRect(p.x, p.y, size, size);
    }
    ctx.globalAlpha = 1;
  }

  /** Sacudidas y escombros según lo que pasó en el juego. */
  private gameEffects(v: View, s: GameState, dt: number): void {
    if (s.tick !== this.lastTick) {
      if (s.tick < this.lastTick) this.prevGrid = null; // ronda nueva
      this.lastTick = s.tick;
      let booms = 0;
      for (const e of s.events) {
        if (e.e === 'boom') booms++;
        if (e.e === 'event' && e.kind === 'quake') this.shakeAmt = Math.max(this.shakeAmt, 16);
        if (e.e === 'event' && ['rain', 'treasure', 'heart', 'blessing', 'portals'].includes(e.kind) && s.ev) {
          for (const t of s.ev.tiles) this.burst(t % W + 0.5, Math.floor(t / W) + 0.5, ['#ffe14d', '#ffffff', '#ff8fc8', '#7cf0ff'], 14, 2.5);
        }
        if (e.e === 'event' && e.kind === 'bombrain' && s.ev) for (const t of s.ev.tiles) this.burst(t % W + 0.5, Math.floor(t / W) + 0.5, ['#ff5252', '#ffffff'], 8, 2);
        if (e.e === 'evhit' && e.kind === 'storm') { this.flash = 1; this.shakeAmt = Math.max(this.shakeAmt, 14); }
        if (e.e === 'evhit' && e.kind === 'swap') {
          this.flash = 0.7;
          for (const p of s.players) if (p.alive) this.burst(p.x + 0.5, p.y + 0.5, ['#d08aff', '#ffffff', '#7cf0ff'], 16, 3);
        }
        if (e.e === 'evhit' && e.kind === 'meteor') this.shakeAmt = Math.max(this.shakeAmt, 14);
        if (e.e === 'warp') {
          const p = s.players.find((o) => o.id === e.id);
          if (p) this.burst(p.x + 0.5, p.y + 0.5, ['#b08aff', '#ffffff', '#4ad8ff'], 14, 2.5);
        }
        if (e.e === 'boom') {
          this.burst(e.x + 0.5, e.y + 0.5, ['#ffd23f', '#ff6a1f', '#ffffff'], 6, 3);
          if (!this.w3d && this.rings.length < 30) this.rings.push({ x: e.x + 0.5, y: e.y + 0.5, t: 0, big: s.events.filter((o) => o.e === 'boom').length >= 3 });
        }
        if (e.e === 'pick' && (e.kind >= 6 || e.id === v.meId)) {
          const p = s.players.find((o) => o.id === e.id);
          if (p) this.floatText(p.x + 0.5, p.y - 0.2, ITEM_NAMES[e.kind] ?? '', e.kind === 11 || e.kind === 12 ? '#ff8a8a' : '#ffe14d');
        }
        if (e.e === 'curse') {
          const p = s.players.find((o) => o.id === e.id);
          if (p) {
            this.floatText(p.x + 0.5, p.y - 0.6, CURSE_NAMES[e.curse] ?? '', '#d08aff');
            this.burst(p.x + 0.5, p.y + 0.5, ['#7a2aff', '#2a1a3a', '#d08aff'], 16, 2.5);
          }
        }
        if (e.e === 'gift') {
          const p = s.players.find((o) => o.id === e.to);
          if (p) {
            this.floatText(p.x + 0.5, p.y - 0.4, '🎁 ' + (ITEM_NAMES[e.kind] ?? ''), '#7cff8a');
            this.burst(p.x + 0.5, p.y + 0.5, ['#ffe14d', '#ff8fc8', '#7cff8a', '#ffffff'], 26, 3.5);
          }
        }
      }
      if (booms) this.shakeAmt = Math.max(this.shakeAmt, Math.min(12, 4 + booms * 2.5));
      const g = s.grid;
      const blockCol = ['#d0843f', '#b8752e', '#f2faff', '#ff8a2a', '#ff7aa8', '#5ad8ff', '#e8c070', '#e08a2a', '#c0602a', '#ff8a1a'][s.theme ?? 0] ?? '#d0843f';
      if (this.prevGrid && this.prevGrid.length === g.length) {
        for (let i = 0; i < g.length; i++) {
          if (this.prevGrid[i] === T_BLOCK && g[i] !== T_BLOCK && g[i] !== T_WALL) this.burst(i % W + 0.5, Math.floor(i / W) + 0.5, [blockCol, '#3a2a1a', blockCol], 10, 4);
        }
      }
      this.prevGrid = g.slice();
      // confeti para quien gana la ronda
      if (s.tick < 5) this.confettiDone = false;
      const inGame = s.players.filter((p) => p.alive || p.lives > 0);
      if (!this.confettiDone && s.ending > 0 && inGame.length === 1 && s.players.length > 1) {
        this.confettiDone = true;
        const w = inGame[0];
        const cols = ['#ff5252', '#ffe14d', '#40c4ff', '#69f0ae', '#ff8fc8', '#ffffff', '#b08aff'];
        for (let i = 0; i < 140; i++) {
          const max = 2.5 + Math.random() * 1.5;
          this.fx.push({ x: Math.random() * W, y: -1 - Math.random() * 3, vx: (Math.random() - 0.5) * 2, vy: 2 + Math.random() * 3, life: max, max, color: cols[i % cols.length], size: this.layout.T * (0.12 + Math.random() * 0.1), g: 1.5 });
        }
        this.burst(w.x + 0.5, w.y + 0.5, cols, 30, 5);
      }
    }
    for (const f of this.fx) {
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.vy += f.g * dt;
      f.life -= dt;
    }
    this.fx = this.fx.filter((f) => f.life > 0);
    for (const t of this.texts) { t.life -= dt; t.y -= dt * 0.8; }
    for (const r of this.rings) r.t += dt;
    this.rings = this.rings.filter((r) => r.t < (r.big ? 0.48 : 0.34));
    this.texts = this.texts.filter((t) => t.life > 0);
    void v;
  }

  private floatText(x: number, y: number, text: string, color: string): void {
    if (!text || this.texts.length > 12) return;
    this.texts.push({ x, y, text, life: 1.6, color });
  }

  private burst(x: number, y: number, colors: string[], n: number, speed: number): void {
    if (this.fx.length > 600) return;
    const T = this.layout.T;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.8);
      const max = 0.4 + Math.random() * 0.5;
      this.fx.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.5, life: max, max, color: colors[i % colors.length], size: Math.max(2, T * (0.08 + Math.random() * 0.1)), g: 9 });
    }
  }

  /** Portales: remolinos de colores que giran. */
  private drawPortals(v: View, s: GameState): void {
    const ports = s.portals ?? [];
    if (!ports.length) return;
    const { ctx } = this;
    const { T, bx, by } = this.layout;
    const cols = ['#b08aff', '#4ad8ff', '#ff9a3a', '#7cff8a', '#ff7ad8', '#ffe14d'];
    ports.forEach((t, i) => {
      const cx = bx + ((t % W) + 0.5) * T;
      const cy = by + (Math.floor(t / W) + 0.5) * T;
      const col = cols[(i >> 1) % cols.length];
      const g = ctx.createRadialGradient(cx, cy, T * 0.05, cx, cy, T * 0.5);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.35, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - T / 2, cy - T / 2, T, T);
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.5, T * 0.07);
      for (let k = 0; k < 3; k++) {
        const a = v.now / 250 + (k * Math.PI * 2) / 3 + i;
        ctx.beginPath();
        ctx.arc(cx, cy, T * (0.18 + k * 0.1), a, a + Math.PI * 0.9);
        ctx.stroke();
      }
    });
  }

  /** Arbustos encima de los jugadores: te puedes esconder (tú te ves a medias). */
  private drawBushes(v: View, s: GameState, list: { p: Player; x: number; y: number }[]): void {
    const floor = s.floor ?? [];
    const { ctx } = this;
    const { T, bx, by } = this.layout;
    const me = list.find((d) => d.p.id === v.meId && d.p.alive);
    const mine = me ? Math.round(me.y) * W + Math.round(me.x) : -1;
    for (let i = 0; i < floor.length; i++) {
      if (floor[i] !== F_BUSH || s.grid[i] !== 0) continue;
      const px = bx + (i % W) * T;
      const py = by + Math.floor(i / W) * T;
      const sway = Math.sin(v.now / 500 + i) * T * 0.04;
      ctx.globalAlpha = i === mine ? 0.45 : 0.95;
      const leaves: [number, number, number, string][] = [
        [0.25, 0.55, 0.32, '#1f6a2a'], [0.75, 0.55, 0.32, '#1f6a2a'], [0.5, 0.35, 0.34, '#2a8a36'],
        [0.3, 0.3, 0.22, '#3aa848'], [0.7, 0.3, 0.22, '#3aa848'], [0.5, 0.65, 0.3, '#2a8a36'],
      ];
      for (const [lx, ly, r, c] of leaves) {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(px + lx * T + sway, py + ly * T, r * T, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#6ad070';
      ctx.fillRect(px + T * 0.42 + sway, py + T * 0.2, T * 0.08, T * 0.08);
      ctx.fillRect(px + T * 0.66 + sway, py + T * 0.42, T * 0.07, T * 0.07);
    }
    ctx.globalAlpha = 1;
  }

  /** Avisos, marcas y capas de los eventos sorpresa. */
  /** Avisos y dibujos de los eventos que no tienen el suyo propio. */
  private drawEventExtras(v: View, s: GameState): void {
    const ev = s.ev;
    if (!ev) return;
    const { ctx } = this;
    const { T, bx, by } = this.layout;
    const warn = s.tick <= ev.boom && ev.boom > ev.at;
    const left = ev.boom - s.tick;
    const pulse = 0.5 + 0.5 * Math.sin(v.now / (left < sec(0.8) ? 50 : 110));
    const since = s.tick - ev.boom;
    const tileRect = (t: number, col: string) => {
      ctx.fillStyle = col;
      ctx.fillRect(bx + (t % W) * T, by + Math.floor(t / W) * T, T, T);
    };
    const DANGER = ['sniper', 'firecross', 'lavariver', 'boulder', 'carpet', 'fireworks', 'blockbombs', 'trap'];
    if (warn && DANGER.includes(ev.kind)) {
      for (const t of ev.tiles) tileRect(t, `rgba(255,60,40,${0.14 + 0.26 * pulse})`);
      if (ev.kind === 'sniper' || ev.kind === 'fireworks') {
        ctx.strokeStyle = '#ff3b3b';
        ctx.lineWidth = Math.max(2, T * 0.07);
        for (const t of ev.tiles) {
          const cx = bx + ((t % W) + 0.5) * T;
          const cy = by + (Math.floor(t / W) + 0.5) * T;
          ctx.beginPath();
          ctx.arc(cx, cy, T * (0.22 + 0.12 * pulse), 0, Math.PI * 2);
          ctx.moveTo(cx - T * 0.45, cy);
          ctx.lineTo(cx + T * 0.45, cy);
          ctx.moveTo(cx, cy - T * 0.45);
          ctx.lineTo(cx, cy + T * 0.45);
          ctx.stroke();
        }
      }
      if (ev.kind === 'boulder' && ev.tiles.length) {
        // flecha al inicio de la fila
        const t = ev.tiles[0];
        const cx = bx + ((t % W) + 0.5) * T;
        const cy = by + (Math.floor(t / W) + 0.5) * T;
        const d = DX[ev.dir] || 1;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(cx + d * T * 0.4, cy);
        ctx.lineTo(cx - d * T * 0.2, cy - T * 0.3);
        ctx.lineTo(cx - d * T * 0.2, cy + T * 0.3);
        ctx.fill();
      }
    }
    // carrera de la alfombra/fuegos: lo que falta por caer queda marcado
    if (!warn && (ev.kind === 'carpet' || ev.kind === 'fireworks') && s.tick < ev.until) {
      const step = ev.kind === 'carpet' ? sec(0.2) : sec(0.35);
      ev.tiles.forEach((t, i) => { if (i * step > since) tileRect(t, `rgba(255,60,40,${0.1 + 0.12 * pulse})`); });
    }
    if (warn && ev.kind === 'tempwalls') {
      ctx.setLineDash([T * 0.15, T * 0.1]);
      ctx.strokeStyle = '#c8d0ff';
      ctx.lineWidth = 2;
      for (const t of ev.tiles) {
        tileRect(t, `rgba(160,170,220,${0.15 + 0.3 * pulse})`);
        ctx.strokeRect(bx + (t % W) * T + 3, by + Math.floor(t / W) * T + 3, T - 6, T - 6);
      }
      ctx.setLineDash([]);
    }
    // roca rodando
    if (ev.kind === 'boulder' && !warn && s.tick < ev.until) {
      const f = since / sec(0.18);
      const i = Math.min(ev.tiles.length - 1, Math.floor(f));
      const t = ev.tiles[i];
      if (t !== undefined) {
        const cx = bx + ((t % W) + 0.5 + DX[ev.dir] * (f - i - 0.5)) * T;
        const cy = by + (Math.floor(t / W) + 0.5) * T;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(f * 1.6 * (DX[ev.dir] || 1));
        ctx.fillStyle = '#7a6a5a';
        ctx.strokeStyle = '#14101c';
        ctx.lineWidth = Math.max(2, T * 0.06);
        ctx.beginPath();
        ctx.arc(0, 0, T * 0.46, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#5a4a3a';
        ctx.fillRect(-T * 0.2, -T * 0.25, T * 0.16, T * 0.16);
        ctx.fillRect(T * 0.08, T * 0.05, T * 0.2, T * 0.14);
        ctx.restore();
      }
    }
    // tornado
    if (ev.kind === 'tornado' && ev.tiles.length && s.tick < ev.until) {
      const t = ev.tiles[0];
      const cx = bx + ((t % W) + 0.5) * T;
      const cy = by + (Math.floor(t / W) + 0.5) * T;
      ctx.globalAlpha = warn ? 0.35 + 0.3 * pulse : 0.85;
      ctx.strokeStyle = '#d8e8f0';
      ctx.lineWidth = Math.max(2, T * 0.07);
      for (let k = 0; k < 5; k++) {
        const r = T * (0.12 + k * 0.09);
        const yy = cy + T * 0.35 - k * T * 0.18;
        const a = v.now / 90 + k;
        ctx.beginPath();
        ctx.ellipse(cx + Math.sin(a) * T * 0.06, yy, r, r * 0.35, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // piñata colgando sobre su bloque
    if (ev.kind === 'pinata' && ev.tiles.length && s.grid[ev.tiles[0]] === T_BLOCK) {
      const t = ev.tiles[0];
      const px = bx + (t % W) * T;
      const py = by + Math.floor(t / W) * T;
      const sw = Math.sin(v.now / 250) * T * 0.05;
      const cols = ['#ff5aa8', '#ffe14d', '#40c4ff', '#69f0ae', '#ff8a3a'];
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = cols[i];
        ctx.fillRect(px + T * 0.12 + sw, py + T * (0.12 + i * 0.15), T * 0.76, T * 0.15);
      }
      ctx.strokeStyle = '#14101c';
      ctx.lineWidth = 2;
      ctx.strokeRect(px + T * 0.12 + sw, py + T * 0.12, T * 0.76, T * 0.75);
      ctx.fillStyle = '#14101c';
      ctx.fillRect(px + T * 0.3 + sw, py + T * 0.3, T * 0.08, T * 0.08);
    }
    // lava en cuadros: aviso de qué color se quema después
    if (ev.kind === 'floorlava' && s.tick < ev.until) {
      const ph = warn ? 0 : Math.floor(since / sec(1.2)) + 1;
      const tLeft = warn ? left : sec(1.2) - (since % sec(1.2));
      if (ph < 4 && tLeft < sec(0.9)) {
        for (let i = 0; i < W * H; i++) {
          const x = i % W;
          const y = Math.floor(i / W);
          if (s.grid[i] === 0 && (x + y) % 2 === ph % 2) tileRect(i, `rgba(255,90,20,${0.12 + 0.22 * pulse})`);
        }
      }
    }
  }

  private drawMapEvent(v: View, s: GameState): void {
    const ev = s.ev;
    if (!ev) return;
    const { ctx } = this;
    const { T, bx, by } = this.layout;
    const warn = s.tick <= ev.boom && ev.boom > ev.at;
    const left = ev.boom - s.tick;
    const fast = left < sec(0.8);
    const pulse = 0.5 + 0.5 * Math.sin(v.now / (fast ? 50 : 110));
    if (warn && ev.kind === 'meteor') {
      for (const t of ev.tiles) {
        const cx = bx + ((t % W) + 0.5) * T;
        const cy = by + (Math.floor(t / W) + 0.5) * T;
        ctx.fillStyle = `rgba(255,40,40,${0.18 + 0.25 * pulse})`;
        ctx.fillRect(cx - T / 2, cy - T / 2, T, T);
        ctx.strokeStyle = '#ff3b3b';
        ctx.lineWidth = Math.max(2, T * 0.08);
        ctx.beginPath();
        ctx.arc(cx, cy, T * (0.25 + 0.15 * pulse), 0, Math.PI * 2);
        ctx.moveTo(cx - T * 0.45, cy);
        ctx.lineTo(cx + T * 0.45, cy);
        ctx.moveTo(cx, cy - T * 0.45);
        ctx.lineTo(cx, cy + T * 0.45);
        ctx.stroke();
        const fall = sec(0.7);
        if (left < fall) {
          const k = 1 - left / fall;
          const mx = cx + (1 - k) * T * 3;
          const my = cy - (1 - k) * T * 7;
          for (let i = 4; i >= 1; i--) {
            ctx.globalAlpha = 0.18 * (5 - i);
            ctx.fillStyle = i > 2 ? '#ff6a1f' : '#ffd23f';
            ctx.beginPath();
            ctx.arc(mx + i * T * 0.22, my - i * T * 0.5, T * (0.32 - i * 0.04), 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#5a3a2a';
          ctx.strokeStyle = '#14101c';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(mx, my, T * 0.34, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }
    if (warn && ev.kind === 'grow') {
      ctx.setLineDash([T * 0.15, T * 0.1]);
      for (const t of ev.tiles) {
        const px = bx + (t % W) * T;
        const py = by + Math.floor(t / W) * T;
        ctx.fillStyle = `rgba(224,160,96,${0.15 + 0.3 * pulse})`;
        ctx.fillRect(px + 2, py + 2, T - 4, T - 4);
        ctx.strokeStyle = '#ffcf8a';
        ctx.lineWidth = 2;
        ctx.strokeRect(px + 3, py + 3, T - 6, T - 6);
      }
      ctx.setLineDash([]);
    }
    if (warn && ev.kind === 'storm') {
      for (const t of ev.tiles) {
        const px = bx + (t % W) * T;
        const py = by + Math.floor(t / W) * T;
        ctx.fillStyle = `rgba(140,215,255,${0.15 + 0.35 * pulse})`;
        ctx.fillRect(px, py, T, T);
      }
      // nubes que anuncian dónde cae el rayo
      if (fast) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(2, T * 0.08);
        for (const t of ev.tiles) {
          if (Math.random() > 0.15) continue;
          const px = bx + ((t % W) + 0.5) * T;
          const py = by + Math.floor(t / W) * T;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px - T * 0.2, py + T * 0.5);
          ctx.lineTo(px + T * 0.1, py + T * 0.5);
          ctx.lineTo(px - T * 0.1, py + T);
          ctx.stroke();
        }
      }
    }
    if (warn && ev.kind === 'swap') {
      for (const p of s.players) {
        if (!p.alive) continue;
        const cx = bx + (p.x + 0.5) * T;
        const cy = by + (p.y + 0.5) * T;
        ctx.strokeStyle = `rgba(208,138,255,${0.5 + 0.5 * pulse})`;
        ctx.lineWidth = Math.max(2, T * 0.08);
        ctx.beginPath();
        ctx.arc(cx, cy, T * (0.55 + 0.1 * pulse), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  /** Niebla, viento, tintes, letrero del evento y el contador del efecto. */
  private drawOverlays(v: View, s: GameState, list: { p: Player; x: number; y: number }[]): void {
    const { ctx } = this;
    const { T, bx, by } = this.layout;
    const ev = s.ev;
    const BW = W * T;
    const BH = H * T;
    if (ev && (evOn(s, 'fog') || evOn(s, 'blackout'))) {
      const dark = ev.kind === 'blackout';
      const me = list.find((d) => d.p.id === v.meId && d.p.alive);
      const fade = Math.min(1, (s.tick - ev.at) / sec(0.8), (ev.until - s.tick) / sec(0.8));
      ctx.save();
      ctx.beginPath();
      ctx.rect(bx, by, BW, BH);
      ctx.clip();
      if (me) {
        const cx = bx + (me.x + 0.5) * T;
        const cy = by + (me.y + 0.5) * T;
        const g = ctx.createRadialGradient(cx, cy, T * (dark ? 0.7 : 1.4), cx, cy, T * (dark ? 1.9 : 3.2));
        g.addColorStop(0, 'rgba(10,12,24,0)');
        g.addColorStop(1, `rgba(${dark ? '2,2,6' : '10,12,24'},${(dark ? 0.98 : 0.94) * fade})`);
        ctx.fillStyle = g;
      } else ctx.fillStyle = `rgba(10,12,24,${0.7 * fade})`;
      ctx.fillRect(bx, by, BW, BH);
      // las llamas se ven a través de la niebla
      for (const f of s.flames) {
        ctx.fillStyle = 'rgba(255,140,40,0.35)';
        ctx.fillRect(bx + f.x * T, by + f.y * T, T, T);
      }
      ctx.restore();
    }
    if (ev && evOn(s, 'spotlight')) {
      // todo a oscuras menos un reflector que barre el mapa
      const fade = Math.min(1, (s.tick - ev.boom) / sec(0.6), (ev.until - s.tick) / sec(0.6));
      const k = (s.tick - ev.boom) / TICK_RATE;
      const cx = bx + (W / 2 + Math.sin(k * 0.9) * (W / 2 - 1.5)) * T;
      const cy = by + (H / 2 + Math.sin(k * 1.37 + 1) * (H / 2 - 1.5)) * T;
      ctx.save();
      ctx.beginPath();
      ctx.rect(bx, by, BW, BH);
      ctx.clip();
      const g = ctx.createRadialGradient(cx, cy, T * 1.6, cx, cy, T * 2.6);
      g.addColorStop(0, 'rgba(255,250,200,0.08)');
      g.addColorStop(0.01, 'rgba(8,8,16,0)');
      g.addColorStop(1, `rgba(8,8,16,${0.88 * fade})`);
      ctx.fillStyle = g;
      ctx.fillRect(bx, by, BW, BH);
      for (const f of s.flames) {
        ctx.fillStyle = 'rgba(255,140,40,0.35)';
        ctx.fillRect(bx + f.x * T, by + f.y * T, T, T);
      }
      // cada jugador tiene una lucecita para no perderse
      for (const d of list) {
        if (!d.p.alive) continue;
        ctx.fillStyle = `rgba(255,240,180,${0.18 * fade})`;
        ctx.beginPath();
        ctx.arc(bx + (d.x + 0.5) * T, by + (d.y + 0.5) * T, T * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    if (evOn(s, 'slowmo')) {
      this.fillPlayable(s, 'rgba(120,200,255,0.12)');
    }
    if (evOn(s, 'paralysis')) this.fillPlayable(s, 'rgba(255,240,120,0.12)');
    if (evOn(s, 'truce')) this.fillPlayable(s, 'rgba(255,255,255,0.10)');
    if (evOn(s, 'invert')) {
      ctx.strokeStyle = `rgba(255,122,216,${0.5 + 0.4 * Math.sin(v.now / 120)})`;
      ctx.lineWidth = 5;
      ctx.strokeRect(bx + 2, by + 2, BW - 4, BH - 4);
    }
    if (ev && (ev.kind === 'wind' || ev.kind === 'tilt') && evOn(s, ev.kind)) {
      if (this.wind.length < 40) this.wind.push({ x: Math.random() * W, y: Math.random() * H, l: 0.5 + Math.random() });
      const dx = DX[ev.dir];
      const dy = DY[ev.dir];
      ctx.strokeStyle = 'rgba(230,250,255,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (const w of this.wind) {
        w.x += dx * 0.25;
        w.y += dy * 0.25;
        if (w.x < -1 || w.x > W + 1 || w.y < -1 || w.y > H + 1) {
          w.x = dx > 0 ? -0.5 : dx < 0 ? W + 0.5 : Math.random() * W;
          w.y = dy > 0 ? -0.5 : dy < 0 ? H + 0.5 : Math.random() * H;
        }
        ctx.moveTo(bx + w.x * T, by + w.y * T);
        ctx.lineTo(bx + (w.x - dx * w.l) * T, by + (w.y - dy * w.l) * T);
      }
      ctx.stroke();
    } else this.wind.length = 0;
    if (this.flash > 0.01) {
      this.fillPlayable(s, `rgba(255,255,255,${this.flash * 0.7})`);
      this.flash *= 0.85;
    }
    this.eventBanner(s);
  }

  /** Letrero del evento al empezar y su cuenta regresiva o lo que le queda. */
  private eventBanner(s: GameState): void {
    const { ctx } = this;
    const { T, bx, by } = this.layout;
    const BW = W * T;
    const BH = H * T;
    const ev = s.ev;
    if (!ev) return;
    const info = EVENT_INFO[ev.kind];
    if (!info) return;
    // letrero grande al empezar
    const since = s.tick - ev.at;
    if (since < sec(2)) {
      const pop = Math.min(1, since / sec(0.2));
      ctx.globalAlpha = since > sec(1.6) ? Math.max(0, (sec(2) - since) / sec(0.4)) : 1;
      this.banner(info.name, bx + BW / 2, by + BH * 0.18, Math.min(T * 0.62, (BW * 0.95) / Math.max(10, info.name.length) * 1.6) * (0.6 + 0.4 * pop), info.color);
      ctx.globalAlpha = 1;
    }
    // cuenta regresiva del aviso, o lo que le queda al efecto
    if (s.tick <= ev.boom && ev.boom > ev.at) {
      const n = Math.ceil((ev.boom - s.tick) / TICK_RATE);
      if (since >= sec(0.6)) this.banner(String(n), bx + BW / 2, by + BH * 0.3, T * 1.1, info.color);
    } else if (ev.until > ev.at && s.tick < ev.until) {
      const left = (ev.until - s.tick) / (ev.until - ev.boom);
      const secs = Math.ceil((ev.until - s.tick) / TICK_RATE);
      const label = info.name.replace(/[¡!]/g, '').trim();
      this.pill(`${label} · ${secs}`, bx + BW / 2, by + T * 0.55, T * 0.36, info.color, left);
    }
  }

  /** Etiqueta redondeada con barra de progreso opcional. */
  private pill(text: string, x: number, y: number, size: number, color: string, progress = -1): void {
    const { ctx } = this;
    ctx.font = `800 ${Math.round(size)}px system-ui, sans-serif`;
    const w = Math.min(ctx.measureText(text).width + size * 1.4, W * this.layout.T * 0.96);
    const h = size * 1.7;
    ctx.fillStyle = 'rgba(14,10,28,0.78)';
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
    ctx.fill();
    if (progress >= 0) {
      ctx.fillStyle = color;
      ctx.globalAlpha *= 0.35;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - h / 2, Math.max(h, w * progress), h, h / 2);
      ctx.fill();
      ctx.globalAlpha /= 0.35;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 1, w - size);
  }

  private banner(text: string, x: number, y: number, size: number, color = '#ffd23f'): void {
    const { ctx } = this;
    ctx.font = `900 ${Math.round(size)}px "Arial Black", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = size * 0.18;
    ctx.strokeStyle = '#14101c';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  private drawPlayer(v: View, p: Player, x: number, y: number): void {
    const { ctx } = this;
    const { T, bx, by } = this.layout;
    const cx = bx + (x + 0.5) * T;
    const cy = by + (y + 0.5) * T;
    const S = T * 1.12;
    const flip = p.facing === 3;
    if (!p.alive) {
      const age = v.s.tick - p.deadAt;
      const life = sec(1.2);
      if (p.deadAt < 0 || age > life) return;
      ctx.globalAlpha = Math.max(0, 1 - age / life);
      ctx.drawImage(charSprite(p.char, flip), cx - S / 2, cy - S * 0.62 - (age / life) * T, S, S);
      ctx.globalAlpha = 1;
      return;
    }
    const bob = p.moving && p.stun === 0 ? Math.abs(Math.sin(v.now / 85)) * T * 0.08 : 0;
    const lift = p.fly > 0 ? T * 0.35 : 0;
    // Jerry escondido: casi invisible para los demás, translúcido para sí mismo.
    const vis = (p.hide > 0 ? (p.id === v.meId ? 0.45 : 0.07 + Math.abs(Math.sin(v.now / 300)) * 0.06) : 1) * this.pAlpha;
    ctx.globalAlpha = vis;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + T * 0.36, T * 0.32, T * 0.11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = SLOT_COLORS[p.slot];
    ctx.lineWidth = Math.max(1.5, T * 0.07);
    ctx.beginPath();
    ctx.ellipse(cx, cy + T * 0.36, T * 0.36, T * 0.13, 0, 0, Math.PI * 2);
    ctx.stroke();

    if (p.boost > 0) {
      // estela de velocidad
      const dx = p.facing === 3 ? 1 : p.facing === 4 ? -1 : 0;
      const dy = p.facing === 1 ? 1 : p.facing === 2 ? -1 : 0;
      for (let i = 2; i >= 1; i--) {
        ctx.globalAlpha = vis * 0.18 * (3 - i);
        ctx.drawImage(charSprite(p.char, flip), cx - S / 2 + dx * T * 0.22 * i, cy - S * 0.62 - bob - lift + dy * T * 0.22 * i, S, S);
      }
      ctx.globalAlpha = vis;
    }
    if (p.invuln > 0 && Math.floor(v.now / 70) % 2) ctx.globalAlpha = vis * 0.45;
    else ctx.globalAlpha = vis;
    if (p.char === 'ben' && p.invuln > 0) {
      ctx.fillStyle = 'rgba(57,255,20,0.35)';
      ctx.beginPath();
      ctx.arc(cx, cy - T * 0.1 - bob, T * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.drawImage(charSprite(p.char, flip), cx - S / 2, cy - S * 0.62 - bob - lift, S, S);
    ctx.globalAlpha = 1;
    if (this.pAlpha < 1) ctx.globalAlpha = 1;
    if (p.stun > 0) {
      // estrellitas de mareo
      ctx.fillStyle = '#ffe14d';
      ctx.font = `900 ${Math.round(T * 0.34)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < 3; i++) {
        const a = v.now / 160 + (i * Math.PI * 2) / 3;
        ctx.fillText('★', cx + Math.cos(a) * T * 0.38, cy - S * 0.7 - lift + Math.sin(a) * T * 0.12);
      }
    }
    if (p.shield > 0) {
      ctx.strokeStyle = `rgba(255,140,200,${0.55 + Math.sin(v.now / 120) * 0.25})`;
      ctx.fillStyle = 'rgba(255,170,220,0.18)';
      ctx.lineWidth = Math.max(2, T * 0.08);
      ctx.beginPath();
      ctx.arc(cx, cy - T * 0.12 - bob, T * 0.66, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    if (p.id === v.meId) {
      const ty = cy - S * 0.62 - bob - lift - T * 0.18 + Math.sin(v.now / 150) * T * 0.05;
      ctx.fillStyle = SLOT_COLORS[p.slot];
      ctx.strokeStyle = '#14101c';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - T * 0.16, ty - T * 0.16);
      ctx.lineTo(cx + T * 0.16, ty - T * 0.16);
      ctx.lineTo(cx, ty);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  /** El HUD (texto + emojis, caro en iPhone) se dibuja en una capa aparte y solo cuando cambia. */
  private drawHud(v: View): void {
    const L = this.layout;
    const { hud } = L;
    const s = v.s;
    const players = [...s.players].sort((a, b) => a.slot - b.slot);
    const n = players.length;
    const secs = Math.max(0, Math.ceil((SUDDEN_DEATH_TICK - s.tick) / TICK_RATE));
    const timer = secs > 0 ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : '¡SÚBITA!';
    const area = hud;
    if (!L.landscape) {
      this.ctx.font = '800 13px system-ui, sans-serif';
      this.ctx.textAlign = 'center';
      this.ctx.textBaseline = 'middle';
      this.ctx.fillStyle = secs > 0 ? '#ffffff' : '#ff5252';
      this.ctx.fillText('⏱ ' + timer, L.w / 2, L.by + H * L.T + 12);
    }
    const key = JSON.stringify([
      L.landscape ? timer : '', v.meId, v.wins, L.w, L.h, this.dpr,
      players.map((p) => [p.id, p.name, p.char, p.alive, p.lives, p.bombs, p.fire]),
    ]);
    if (key !== this.hudKey) {
      this.hudKey = key;
      const c = this.hud;
      c.width = Math.ceil(area.w * this.dpr);
      c.height = Math.ceil(area.h * this.dpr);
      const g = c.getContext('2d')!;
      g.setTransform(this.dpr, 0, 0, this.dpr, -area.x * this.dpr, -area.y * this.dpr);
      g.imageSmoothingEnabled = false;
      const real = this.ctx;
      this.ctx = g;
      try {
        g.textBaseline = 'middle';
        g.textAlign = 'left';
        if (L.landscape) {
          g.font = '800 20px system-ui, sans-serif';
          g.fillStyle = secs > 0 ? '#ffffff' : '#ff5252';
          g.fillText('⏱ ' + timer, hud.x, hud.y + 12);
          const rowH = Math.min(48, (hud.h - 30) / Math.max(n, 1));
          players.forEach((p, i) => this.hudChip(v, p, hud.x, hud.y + 30 + i * rowH, hud.w, rowH - 5));
        } else {
          // tarjetas en 2 columnas para que quepan nombre y vidas
          const cols = 2;
          const rows = Math.ceil(n / cols);
          const cw = (hud.w - 4) / cols;
          const ch = (hud.h - 4 * (rows - 1)) / Math.max(rows, 2);
          players.forEach((p, i) => this.hudChip(v, p, hud.x + (i % cols) * (cw + 4), hud.y + Math.floor(i / cols) * (ch + 4), cw, ch));
        }
      } finally {
        this.ctx = real;
      }
    }
    this.ctx.drawImage(this.hud, area.x, area.y, area.w, area.h);
  }

  private hudChip(v: View, p: Player, x: number, y: number, w: number, h: number): void {
    const { ctx } = this;
    const me = p.id === v.meId;
    const out = !p.alive && p.lives <= 0;
    ctx.globalAlpha = out ? 0.45 : p.alive ? 1 : 0.75;
    roundRect(ctx, x, y, w, h, 8);
    ctx.fillStyle = me ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.07)';
    ctx.fill();
    ctx.lineWidth = me ? 2 : 1.5;
    ctx.strokeStyle = me ? SLOT_COLORS[p.slot] : 'rgba(255,255,255,0.08)';
    ctx.stroke();
    ctx.fillStyle = SLOT_COLORS[p.slot];
    roundRect(ctx, x, y, 5, h, 3);
    ctx.fill();
    const ps = Math.min(h - 8, 36);
    ctx.drawImage(charSprite(p.char), x + 9, y + (h - ps) / 2, ps, ps);
    const tx = x + 15 + ps;
    const tw = x + w - 6 - tx;
    const fs = Math.max(10, Math.min(14, h * 0.32));
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    // línea 1: nombre (recortado con "…")
    ctx.font = `800 ${fs}px system-ui, sans-serif`;
    ctx.fillStyle = '#ffffff';
    let name = p.name;
    if (ctx.measureText(name).width > tw) {
      while (name.length > 1 && ctx.measureText(name + '…').width > tw) name = name.slice(0, -1);
      name += '…';
    }
    ctx.fillText(name, tx, y + h * 0.32);
    // línea 2: vidas y rondas ganadas; a la derecha el estado
    const sy = y + h * 0.72;
    const gs = fs * 0.95;
    ctx.font = `700 ${gs}px system-ui, sans-serif`;
    let cx = tx;
    const glyph = (ch: string, color: string, gap = 1) => {
      ctx.fillStyle = color;
      ctx.fillText(ch, cx, sy);
      cx += ctx.measureText(ch).width + gap;
    };
    for (let i = 0; i < Math.max(LIVES, p.lives); i++) glyph('♥', i < p.lives ? (i >= LIVES ? '#ff9ab0' : '#ff4d6d') : 'rgba(255,255,255,0.18)');
    cx += 4;
    const wins = v.wins[p.id] ?? 0;
    for (let i = 0; i < WINS_TO_MATCH; i++) glyph('★', i < wins ? '#ffd23f' : 'rgba(255,255,255,0.2)');
    const status = out ? 'fuera' : !p.alive ? '⏳' : '';
    if (status) {
      ctx.textAlign = 'right';
      ctx.fillStyle = out ? '#ff8080' : '#ffd23f';
      ctx.font = `800 ${gs * 0.9}px system-ui, sans-serif`;
      if (x + w - 6 - ctx.measureText(status).width > cx) ctx.fillText(status, x + w - 6, sy);
      ctx.textAlign = 'left';
    }
    ctx.globalAlpha = 1;
  }

  private drawControls(v: View): void {
    const c = v.controls;
    if (!c.touch) return;
    const { ctx } = this;
    const L = this.layout;
    const me = v.s.players.find((p) => p.id === v.meId);

    // Joystick: base circular con flechas y una perilla que sigue al dedo.
    const R = L.joyR;
    const base = c.joy ? { x: c.joy.ox, y: c.joy.oy } : L.joy;
    const knob = c.joy ? { x: c.joy.x, y: c.joy.y } : base;
    const kd = Math.hypot(knob.x - base.x, knob.y - base.y);
    const lim = R * 0.62;
    const kx = kd > lim ? base.x + ((knob.x - base.x) / kd) * lim : knob.x;
    const ky = kd > lim ? base.y + ((knob.y - base.y) / kd) * lim : knob.y;
    ctx.globalAlpha = c.joy ? 1 : 0.8;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(base.x, base.y, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const ax = base.x + Math.cos(ang) * R * 0.8;
      const ay = base.y + Math.sin(ang) * R * 0.8;
      const s2 = R * 0.11;
      ctx.beginPath();
      ctx.moveTo(ax + Math.cos(ang) * s2, ay + Math.sin(ang) * s2);
      ctx.lineTo(ax + Math.cos(ang + 2.2) * s2, ay + Math.sin(ang + 2.2) * s2);
      ctx.lineTo(ax + Math.cos(ang - 2.2) * s2, ay + Math.sin(ang - 2.2) * s2);
      ctx.closePath();
      ctx.fill();
    }
    const kr = R * 0.46;
    const kg = ctx.createRadialGradient(kx - kr * 0.3, ky - kr * 0.35, kr * 0.1, kx, ky, kr);
    kg.addColorStop(0, '#ffffff');
    kg.addColorStop(1, '#b9b4d6');
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.arc(kx, ky + 3, kr, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = kg;
    ctx.strokeStyle = '#14101c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(kx, ky, kr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Botón de bomba
    const b = L.bomb;
    const pressB = c.bombDown ? 2 : 0;
    this.roundButton(b.x, b.y + pressB, b.r, c.bombDown ? '#ff8a3d' : '#ff5a1f', '#c23d0a');
    this.bombIcon(b.x, b.y + pressB, b.r * 0.5);
    if (me && me.alive) {
      const left = Math.max(0, me.bombs - v.s.bombs.filter((bb) => bb.owner === me.id).length);
      this.badge(b.x + b.r * 0.72, b.y - b.r * 0.72, String(left), left > 0 ? '#14101c' : '#7a1f1f');
    }

    // Botón de habilidad: rayo + nombre; se llena mientras recarga.
    if (me) {
      const a = L.abil;
      const def = getChar(me.char);
      const ready = me.cd === 0 && me.alive;
      const pressA = c.abilDown ? 2 : 0;
      if (ready) {
        ctx.strokeStyle = 'rgba(180,150,255,' + (0.35 + 0.35 * Math.abs(Math.sin(v.now / 350))) + ')';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(a.x, a.y, a.r + 5, 0, Math.PI * 2);
        ctx.stroke();
      }
      this.roundButton(a.x, a.y + pressA, a.r, ready ? (c.abilDown ? '#8d74ff' : '#6a4cff') : '#3a3358', ready ? '#4326c8' : '#26213a');
      if (!ready && me.alive) {
        const frac = me.cd / sec(def.cooldown);
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.arc(a.x, a.y, a.r - 2, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
        ctx.closePath();
        ctx.fill();
        ctx.font = `900 ${Math.round(a.r * 0.62)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(String(Math.ceil(me.cd / TICK_RATE)), a.x, a.y + 1);
      } else this.boltIcon(a.x, a.y + pressA, a.r * 0.55, ready ? '#ffe14d' : '#8a84a8');
      ctx.font = '800 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(20,16,28,0.85)';
      ctx.strokeText(def.ability, a.x, a.y - a.r - 8);
      ctx.fillStyle = ready ? '#ffffff' : '#a9a3c6';
      ctx.fillText(def.ability, a.x, a.y - a.r - 8);
      ctx.textBaseline = 'middle';
    }
  }

  private roundButton(x: number, y: number, r: number, fill: string, dark: string): void {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.arc(x, y + 4, r, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createLinearGradient(x, y - r, x, y + r);
    g.addColorStop(0, fill);
    g.addColorStop(1, dark);
    ctx.fillStyle = g;
    ctx.strokeStyle = '#14101c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r - 5, Math.PI * 1.1, Math.PI * 1.6);
    ctx.stroke();
  }

  private bombIcon(x: number, y: number, r: number): void {
    const { ctx } = this;
    const cy = y + r * 0.15;
    ctx.strokeStyle = '#3a2a1a';
    ctx.lineWidth = Math.max(2, r * 0.14);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x + r * 0.5, cy - r * 0.6);
    ctx.quadraticCurveTo(x + r * 0.75, cy - r * 1.05, x + r * 1.05, cy - r * 0.95);
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.fillStyle = '#1d1a2b';
    ctx.beginPath();
    ctx.arc(x - r * 0.05, cy, r * 0.82, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1d1a2b';
    ctx.fillRect(x + r * 0.28, cy - r * 0.78, r * 0.34, r * 0.3);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.arc(x - r * 0.35, cy - r * 0.3, r * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath();
    ctx.arc(x + r * 1.08, cy - r * 0.98, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  private boltIcon(x: number, y: number, r: number, color: string): void {
    const { ctx } = this;
    const pts = [[0.15, -1], [-0.6, 0.12], [-0.05, 0.12], [-0.2, 1], [0.6, -0.2], [0.05, -0.2], [0.3, -1]];
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * r, y + py * r) : ctx.moveTo(x + px * r, y + py * r)));
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.strokeStyle = '#14101c';
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.fill();
    ctx.stroke();
    ctx.lineJoin = 'miter';
  }

  private badge(x: number, y: number, text: string, bg: string): void {
    const { ctx } = this;
    ctx.fillStyle = bg;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.font = '900 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, x, y + 0.5);
  }
}
