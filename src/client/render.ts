import { W, H, SLOT_COLORS, T_WALL, T_BLOCK, SUDDEN_DEATH_TICK, TICK_RATE, WINS_TO_MATCH, LIVES, sec } from '../shared/constants.ts';
import { getChar } from '../shared/characters.ts';
import type { GameState, Player } from '../shared/types.ts';
import { charSprite, puSprite, themeTiles, THEME_INFO } from './sprites.ts';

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
    hud: { x: ins.l + 6, y: ins.t + 4, w: w - ins.l - ins.r - 112, h: hudH - 8 },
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
  }

  backdrop(now: number): void {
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
    const { ctx } = this;
    const L = this.layout;
    const { T, bx, by } = L;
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

    // Sacudida de cámara (explosiones, terremoto): solo mueve el tablero.
    const sh = this.shakeAmt;
    if (sh > 0.2) ctx.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);
    this.shakeAmt *= Math.pow(0.0015, dt);

    // marco del tablero con el color del tema
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(bx - 3, by + 4, W * T + 6, H * T + 3);
    ctx.strokeStyle = info.accent;
    ctx.globalAlpha = 0.55 + 0.25 * Math.sin(v.now / 600);
    ctx.lineWidth = 3;
    ctx.strokeRect(bx - 2.5, by - 2.5, W * T + 5, H * T + 5);
    ctx.globalAlpha = 1;

    // Tablero: se redibuja solo cuando cambia (bloques rotos, muerte súbita, tema).
    const key = s.grid.join('') + T + this.dpr + '|' + theme;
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
          if (t === T_WALL) g.drawImage(tiles.wall, px, py, T, T);
          else {
            g.drawImage((x + y) % 2 ? tiles.floorA : tiles.floorB, px, py, T, T);
            if (t === T_BLOCK) g.drawImage(tiles.block, px, py, T, T);
            else if (y > 0 && s.grid[(y - 1) * W + x] !== 0) g.drawImage(tiles.shadow, px, py, T, T);
          }
        }
      }
    }
    ctx.drawImage(this.board, bx, by, W * T, H * T);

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
      ctx.fillStyle = '#1e2a5a';
      ctx.fillRect(px + T * 0.1, py + T * 0.1 + bob, T * 0.8, T * 0.8);
      ctx.strokeStyle = Math.floor(v.now / 250) % 2 ? '#ffd23f' : '#ffffff';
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
      const r = T * 0.36 * pulse;
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + T * 0.32, T * 0.3, T * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = late && Math.floor(v.now / 80) % 2 ? '#5a1010' : '#1d1d2b';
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
    for (const { p, x, y } of drawList) this.drawPlayer(v, p, x, y);

    // Partículas (escombros, chispas)
    for (const f of this.fx) {
      ctx.globalAlpha = Math.max(0, f.life / f.max);
      ctx.fillStyle = f.color;
      ctx.fillRect(bx + f.x * T - f.size / 2, by + f.y * T - f.size / 2, f.size, f.size);
    }
    ctx.globalAlpha = 1;

    // Aviso de vidas al morir
    const me = s.players.find((p) => p.id === v.meId);
    if (me && !me.alive && s.phase === 'play' && s.tick - me.deadAt > sec(0.4)) {
      const msg = me.lives > 0 ? `💔 Te ${me.lives === 1 ? 'queda 1 vida' : `quedan ${me.lives} vidas`}` : '☠ Eliminado';
      this.banner(msg, bx + (W * T) / 2, by + H * T * 0.3, T * 0.75, me.lives > 0 ? '#ff8fa3' : '#cccccc');
    }

    // Cartel de ronda
    if (s.tick < sec(2)) {
      ctx.globalAlpha = Math.min(1, (sec(2) - s.tick) / sec(0.75));
      this.banner(s.tick < sec(1.25) ? `RONDA ${v.round}` : '¡YA!', bx + (W * T) / 2, by + (H * T) / 2, T * 1.3);
      if (s.tick < sec(1.25)) this.banner(info.name, bx + (W * T) / 2, by + (H * T) / 2 + T * 1.25, T * 0.7, info.accent);
      ctx.globalAlpha = 1;
    }
    if (s.tick >= SUDDEN_DEATH_TICK && s.tick < SUDDEN_DEATH_TICK + sec(2.5) && Math.floor(v.now / 200) % 2) {
      this.banner('¡MUERTE SÚBITA!', bx + (W * T) / 2, by + (H * T) / 2, T * 0.9, '#ff5252');
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawHud(v);
    this.drawControls(v);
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
      const n = info.particle === 'star' ? 60 : 36;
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
      }
      p.x += vx * dt;
      p.y += vy * dt;
      if (p.x > w + 10) p.x = -10;
      if (p.x < -10) p.x = w + 10;
      if (p.y > h + 10) p.y = -10;
      if (p.y < -10) p.y = h + 10;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.fillRect(p.x, p.y, size, size);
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
        if (e.e === 'event' && e.kind === 'rain' && s.ev) for (const t of s.ev.tiles) this.burst(t % W + 0.5, Math.floor(t / W) + 0.5, ['#ffe14d', '#ffffff', '#ff8fc8'], 14, 2.5);
        if (e.e === 'boom') this.burst(e.x + 0.5, e.y + 0.5, ['#ffd23f', '#ff6a1f', '#ffffff'], 6, 3);
      }
      if (booms) this.shakeAmt = Math.max(this.shakeAmt, Math.min(12, 4 + booms * 2.5));
      const g = s.grid;
      const blockCol = ['#d0843f', '#b8752e', '#f2faff', '#ff8a2a', '#ff7aa8', '#5ad8ff'][s.theme ?? 0] ?? '#d0843f';
      if (this.prevGrid && this.prevGrid.length === g.length) {
        for (let i = 0; i < g.length; i++) {
          if (this.prevGrid[i] === T_BLOCK && g[i] !== T_BLOCK && g[i] !== T_WALL) this.burst(i % W + 0.5, Math.floor(i / W) + 0.5, [blockCol, '#3a2a1a', blockCol], 10, 4);
        }
      }
      this.prevGrid = g.slice();
    }
    for (const f of this.fx) {
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.vy += f.g * dt;
      f.life -= dt;
    }
    this.fx = this.fx.filter((f) => f.life > 0);
    void v;
  }

  private burst(x: number, y: number, colors: string[], n: number, speed: number): void {
    if (this.fx.length > 400) return;
    const T = this.layout.T;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.8);
      const max = 0.4 + Math.random() * 0.5;
      this.fx.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.5, life: max, max, color: colors[i % colors.length], size: Math.max(2, T * (0.08 + Math.random() * 0.1)), g: 9 });
    }
  }

  /** Avisos y animaciones de los eventos sorpresa. */
  private drawMapEvent(v: View, s: GameState): void {
    const ev = s.ev;
    if (!ev) return;
    const { ctx } = this;
    const { T, bx, by } = this.layout;
    const since = s.tick - ev.at;
    if (ev.kind === 'meteor' && s.tick <= ev.boom) {
      const left = ev.boom - s.tick; // ticks que faltan
      for (const t of ev.tiles) {
        const cx = bx + (t % W + 0.5) * T;
        const cy = by + (Math.floor(t / W) + 0.5) * T;
        const pulse = 0.5 + 0.5 * Math.sin(v.now / (left < sec(0.8) ? 50 : 110));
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
        // el meteorito cae en los últimos 0.7 s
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
          ctx.fillStyle = '#8a6a50';
          ctx.fillRect(mx - T * 0.15, my - T * 0.15, T * 0.12, T * 0.12);
        }
      }
    }
    if (since < sec(2)) {
      const text = ev.kind === 'meteor' ? '☄️ ¡LLUVIA DE METEORITOS!' : ev.kind === 'rain' ? '🎁 ¡LLUVIA DE PODERES!' : '🌍 ¡TERREMOTO!';
      const color = ev.kind === 'meteor' ? '#ff6a6a' : ev.kind === 'rain' ? '#ffe14d' : '#ffb36a';
      const pop = Math.min(1, since / sec(0.2));
      ctx.globalAlpha = since > sec(1.6) ? Math.max(0, (sec(2) - since) / sec(0.4)) : 1;
      this.banner(text, bx + (W * T) / 2, by + H * T * 0.18, T * 0.62 * (0.6 + 0.4 * pop), color);
      ctx.globalAlpha = 1;
    }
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
    const vis = p.hide > 0 ? (p.id === v.meId ? 0.45 : 0.07 + Math.abs(Math.sin(v.now / 300)) * 0.06) : 1;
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
    if (p.char === 'ben' && p.invuln > 0) {
      ctx.fillStyle = 'rgba(57,255,20,0.35)';
      ctx.beginPath();
      ctx.arc(cx, cy - T * 0.1 - bob, T * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.drawImage(charSprite(p.char, flip), cx - S / 2, cy - S * 0.62 - bob - lift, S, S);
    ctx.globalAlpha = 1;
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
    for (let i = 0; i < LIVES; i++) glyph('♥', i < p.lives ? '#ff4d6d' : 'rgba(255,255,255,0.18)');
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
