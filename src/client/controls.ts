import { NONE, UP, DOWN, LEFT, RIGHT } from '../shared/constants.ts';
import type { Input } from '../shared/types.ts';
import type { ControlsView, Layout } from './render.ts';

const KEYMAP: Record<string, number> = {
  ArrowUp: UP, KeyW: UP, ArrowDown: DOWN, KeyS: DOWN, ArrowLeft: LEFT, KeyA: LEFT, ArrowRight: RIGHT, KeyD: RIGHT,
};

export class Controls {
  private keys: number[] = [];
  private bombQueued = false;
  private abilQueued = false;
  private joyId: number | null = null;
  private bombId: number | null = null;
  private abilId: number | null = null;
  private joyDir = NONE;
  view: ControlsView = { joy: null, bombDown: false, abilDown: false, touch: false };
  enabled = false;

  constructor(el: HTMLElement, layout: () => Layout, onAny: () => void) {
    const hit = (c: { x: number; y: number; r: number }, x: number, y: number, k = 1.35) => Math.hypot(x - c.x, y - c.y) < c.r * k;

    el.addEventListener('pointerdown', (e) => {
      onAny();
      if (!this.enabled) return;
      e.preventDefault();
      if (e.pointerType !== 'mouse') this.view.touch = true;
      const L = layout();
      if (hit(L.bomb, e.clientX, e.clientY)) {
        this.bombId = e.pointerId;
        this.bombQueued = true;
        this.view.bombDown = true;
        return;
      }
      if (hit(L.abil, e.clientX, e.clientY, 1.2)) {
        this.abilId = e.pointerId;
        this.abilQueued = true;
        this.view.abilDown = true;
        return;
      }
      if (this.joyId === null && e.clientX < L.w * 0.55) {
        this.joyId = e.pointerId;
        // Si tocas sobre el joystick se queda en su lugar; si tocas en otro lado, aparece ahí.
        const onBase = Math.hypot(e.clientX - L.joy.x, e.clientY - L.joy.y) < L.joyR * 1.6;
        const o = onBase ? L.joy : { x: e.clientX, y: e.clientY };
        this.view.joy = { ox: o.x, oy: o.y, x: e.clientX, y: e.clientY };
        this.joyDir = NONE;
        this.aim(layout().joyR);
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joyId || !this.view.joy) return;
      e.preventDefault();
      this.view.joy.x = e.clientX;
      this.view.joy.y = e.clientY;
      this.aim(layout().joyR);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.joyId) {
        this.joyId = null;
        this.view.joy = null;
        this.joyDir = NONE;
      }
      if (e.pointerId === this.bombId) {
        this.bombId = null;
        this.view.bombDown = false;
      }
      if (e.pointerId === this.abilId) {
        this.abilId = null;
        this.view.abilDown = false;
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);

    window.addEventListener('keydown', (e) => {
      onAny();
      if (!this.enabled || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      const d = KEYMAP[e.code];
      if (d) {
        e.preventDefault();
        if (!this.keys.includes(d)) this.keys.push(d);
      } else if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'Enter') {
        e.preventDefault();
        if (!e.repeat) this.bombQueued = true;
      } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyK' || e.code === 'KeyE') {
        if (!e.repeat) this.abilQueued = true;
      }
    });
    window.addEventListener('keyup', (e) => {
      const d = KEYMAP[e.code];
      if (d) this.keys = this.keys.filter((k) => k !== d);
    });
    window.addEventListener('blur', () => this.reset());
    this.view.touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  }

  /** Dirección según la posición del dedo respecto a la base (con histéresis). */
  private aim(R: number): void {
    const j = this.view.joy;
    if (!j) return;
    let dx = j.x - j.ox;
    let dy = j.y - j.oy;
    const len = Math.hypot(dx, dy);
    const max = R * 1.1;
    if (len > max) {
      // si el dedo se sale mucho, la base lo sigue
      j.ox = j.x - (dx / len) * max;
      j.oy = j.y - (dy / len) * max;
      dx = j.x - j.ox;
      dy = j.y - j.oy;
    }
    if (Math.hypot(dx, dy) < 12) this.joyDir = NONE;
    else {
      const horizNow = this.joyDir === LEFT || this.joyDir === RIGHT;
      const bias = this.joyDir === NONE ? 1 : horizNow ? 0.75 : 1.33; // histéresis
      this.joyDir = Math.abs(dx) > Math.abs(dy) * bias ? (dx > 0 ? RIGHT : LEFT) : dy > 0 ? DOWN : UP;
    }
  }

  reset(): void {
    this.keys = [];
    this.bombQueued = this.abilQueued = false;
    this.joyId = this.bombId = this.abilId = null;
    this.joyDir = NONE;
    this.view.joy = null;
    this.view.bombDown = this.view.abilDown = false;
  }

  sample(): Input {
    const dir = this.joyDir !== NONE ? this.joyDir : this.keys[this.keys.length - 1] ?? NONE;
    const out = { dir, bomb: this.bombQueued, ability: this.abilQueued };
    this.bombQueued = this.abilQueued = false;
    return out;
  }
}
