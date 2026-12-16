import { W, H, SLOT_COLORS, T_WALL, T_BLOCK, SUDDEN_DEATH_TICK, TICK_RATE, WINS_TO_MATCH, LIVES, sec } from '../shared/constants.ts';
import { getChar } from '../shared/characters.ts';
import type { GameState, Player } from '../shared/types.ts';
import { TILES, charSprite, puSprite } from './sprites.ts';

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
    const side = Math.max(130, Math.min(230, w * 0.2));
    const T = Math.max(8, Math.floor(Math.min((h - ins.t - ins.b - 10) / H, (w - ins.l - ins.r - 2 * side) / W)));
    const bw = T * W;
    const bh = T * H;
    const bx = Math.round((w - bw) / 2);
    const by = Math.round(ins.t + (h - ins.t - ins.b - bh) / 2);
    const rightW = w - ins.r - (bx + bw);
    const r = Math.max(34, Math.min(62, rightW * 0.3));
    const bomb = { x: w - ins.r - r - 16, y: h - ins.b - r - 18, r };
    const ar = r * 0.7;
    const abil = { x: bomb.x - r * 0.35, y: bomb.y - r - ar - 18, r: ar };
    return {
      w, h, T, bx, by, landscape,
      hud: { x: ins.l + 8, y: by, w: bx - ins.l - 16, h: bh },
      joy: { x: (ins.l + bx) / 2, y: h - ins.b - 72 },
      bomb, abil,
    };
  }
  const hudH = 54;
  const T = Math.max(8, Math.floor(Math.min((w - ins.l - ins.r - 6) / W, (h - ins.t - ins.b - hudH - 200) / H)));
  const bw = T * W;
  const bh = T * H;
  const bx = Math.round((w - bw) / 2);
  const by = ins.t + hudH;
  const top = by + bh;
  const bottom = h - ins.b;
  const mid = (top + bottom) / 2;
  const r = Math.max(34, Math.min(58, (bottom - top) * 0.3));
  const bomb = { x: w - ins.r - r - 22, y: mid + r * 0.35, r };
  const ar = r * 0.7;
  const abil = { x: bomb.x - r - ar - 10, y: bomb.y - r * 0.75, r: ar };
  return {
    w, h, T, bx, by, landscape,
    hud: { x: ins.l + 6, y: ins.t + 4, w: w - ins.l - ins.r - 112, h: hudH - 8 },
    joy: { x: w * 0.26, y: mid },
    bomb, abil,
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class Renderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  layout: Layout;
  private dpr = 1;
  private board = document.createElement('canvas');
  private boardKey = '';
  private hud = document.createElement('canvas');
  private hudKey = '';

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
    ctx.fillStyle = '#1b1530';
    ctx.fillRect(0, 0, L.w, L.h);

    // Tablero: se redibuja solo cuando cambia (bloques rotos, muerte súbita).
    const key = s.grid.join('') + T + this.dpr;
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
          if (t === T_WALL) g.drawImage(TILES.wall, px, py, T, T);
          else {
            g.drawImage((x + y) % 2 ? TILES.floorA : TILES.floorB, px, py, T, T);
            if (t === T_BLOCK) g.drawImage(TILES.block, px, py, T, T);
            else if (y > 0 && s.grid[(y - 1) * W + x] !== 0) g.drawImage(TILES.shadow, px, py, T, T);
          }
        }
      }
    }
    ctx.drawImage(this.board, bx, by, W * T, H * T);

    // Power-ups
    for (const pu of s.powerups) {
      const px = bx + pu.x * T;
      const py = by + pu.y * T;
      const bob = Math.sin(v.now / 200 + pu.x) * T * 0.04;
      ctx.fillStyle = '#1e2a5a';
      ctx.fillRect(px + T * 0.1, py + T * 0.1 + bob, T * 0.8, T * 0.8);
      ctx.strokeStyle = Math.floor(v.now / 250) % 2 ? '#ffd23f' : '#ffffff';
      ctx.lineWidth = Math.max(1, T * 0.06);
      ctx.strokeRect(px + T * 0.1, py + T * 0.1 + bob, T * 0.8, T * 0.8);
      ctx.drawImage(puSprite(pu.kind), px + T * 0.18, py + T * 0.18 + bob, T * 0.64, T * 0.64);
    }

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
      ctx.globalAlpha = 1;
    }
    if (s.tick >= SUDDEN_DEATH_TICK && s.tick < SUDDEN_DEATH_TICK + sec(2.5) && Math.floor(v.now / 200) % 2) {
      this.banner('¡MUERTE SÚBITA!', bx + (W * T) / 2, by + (H * T) / 2, T * 0.9, '#ff5252');
    }

    this.drawHud(v);
    this.drawControls(v);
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
    // Cami camuflada: casi invisible para los demás, translúcido para sí mismo.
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
    if (p.char === 'torti' && p.invuln > 0) {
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
          const rowH = Math.min(46, (hud.h - 40) / Math.max(n, 1));
          g.font = '800 20px system-ui, sans-serif';
          g.fillStyle = secs > 0 ? '#ffffff' : '#ff5252';
          g.fillText('⏱ ' + timer, hud.x, hud.y + 14);
          players.forEach((p, i) => this.hudChip(v, p, hud.x, hud.y + 36 + i * rowH, hud.w, rowH - 6));
        } else {
          const cw = hud.w / Math.max(n, 1);
          players.forEach((p, i) => this.hudChip(v, p, hud.x + i * cw, hud.y, cw - 4, hud.h));
        }
      } finally {
        this.ctx = real;
      }
    }
    this.ctx.drawImage(this.hud, area.x, area.y, area.w, area.h);
  }

  private hudChip(v: View, p: Player, x: number, y: number, w: number, h: number): void {
    const { ctx } = this;
    ctx.globalAlpha = p.alive ? 1 : p.lives > 0 ? 0.7 : 0.4;
    ctx.fillStyle = p.id === v.meId ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = SLOT_COLORS[p.slot];
    ctx.fillRect(x, y, 4, h);
    const ps = Math.min(h - 6, 40);
    ctx.drawImage(charSprite(p.char), x + 7, y + (h - ps) / 2, ps, ps);
    const tx = x + 11 + ps;
    const tw = w - (tx - x) - 4;
    const fs = Math.max(9, Math.min(14, h * 0.3));
    ctx.font = `700 ${fs}px system-ui, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    let name = p.name;
    while (name.length > 1 && ctx.measureText(name).width > tw) name = name.slice(0, -1);
    ctx.fillText(name, tx, y + h * 0.3);
    ctx.font = `600 ${fs * 0.9}px system-ui, sans-serif`;
    const wins = v.wins[p.id] ?? 0;
    let cx = tx;
    const sy = y + h * 0.72;
    const glyph = (ch: string, color: string) => {
      ctx.fillStyle = color;
      ctx.fillText(ch, cx, sy);
      cx += ctx.measureText(ch).width;
    };
    if (p.lives > 0 || p.alive) {
      for (let i = 0; i < LIVES; i++) glyph('♥', i < p.lives ? '#ff4d6d' : 'rgba(255,255,255,0.2)');
      cx += 3;
    }
    for (let i = 0; i < WINS_TO_MATCH; i++) glyph('★', i < wins ? '#ffd23f' : 'rgba(255,255,255,0.22)');
    let text = p.alive ? ` 💣${p.bombs} 🔥${p.fire}` : p.lives > 0 ? ' ⏳' : ' ✖ fuera';
    while (text.length > 1 && ctx.measureText(text).width > tw - (cx - tx)) text = text.slice(0, -1);
    ctx.fillStyle = p.alive ? '#ffd23f' : '#ff8080';
    ctx.fillText(text, cx, sy);
    ctx.globalAlpha = 1;
  }

  private drawControls(v: View): void {
    const c = v.controls;
    if (!c.touch) return;
    const { ctx } = this;
    const L = this.layout;
    const me = v.s.players.find((p) => p.id === v.meId);

    // Joystick
    const jo = c.joy ? { x: c.joy.ox, y: c.joy.oy } : L.joy;
    ctx.globalAlpha = c.joy ? 0.5 : 0.22;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(jo.x, jo.y, 56, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = c.joy ? 0.9 : 0.4;
    ctx.beginPath();
    ctx.arc(c.joy ? c.joy.x : jo.x, c.joy ? c.joy.y : jo.y, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Botón bomba
    const b = L.bomb;
    ctx.fillStyle = c.bombDown ? '#ff8a3d' : '#ff5a1f';
    ctx.strokeStyle = '#14101c';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.drawImage(puSprite(1), b.x - b.r * 0.55, b.y - b.r * 0.55, b.r * 1.1, b.r * 1.1);

    // Botón habilidad
    if (me) {
      const a = L.abil;
      const def = getChar(me.char);
      const ready = me.cd === 0 && me.alive;
      ctx.fillStyle = c.abilDown ? '#7c5cff' : ready ? '#5b3cf0' : '#3a3358';
      ctx.beginPath();
      ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = ready ? 1 : 0.45;
      ctx.drawImage(charSprite(me.char), a.x - a.r * 0.62, a.y - a.r * 0.62, a.r * 1.24, a.r * 1.24);
      ctx.globalAlpha = 1;
      if (!ready && me.alive) {
        const frac = me.cd / sec(def.cooldown);
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.arc(a.x, a.y, a.r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
        ctx.closePath();
        ctx.fill();
      }
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(def.ability, a.x, a.y + a.r + 10);
    }
  }
}
