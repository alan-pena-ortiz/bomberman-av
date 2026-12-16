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
      if (hit(L.abil, e.clientX, e.clientY)) {
        this.abilId = e.pointerId;
        this.abilQueued = true;
        this.view.abilDown = true;
        return;
      }
      if (this.joyId === null && e.clientX < L.w * 0.55) {
        this.joyId = e.pointerId;
        this.view.joy = { ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY };
        this.joyDir = NONE;
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joyId || !this.view.joy) return;
      e.preventDefault();
      const j = this.view.joy;
      let dx = e.clientX - j.ox;
      let dy = e.clientY - j.oy;
      const len = Math.hypot(dx, dy);
      const max = 56;
      if (len > max) {
        // Joystick flotante: la base sigue al dedo.
        j.ox = e.clientX - (dx / len) * max;
        j.oy = e.clientY - (dy / len) * max;
        dx = e.clientX - j.ox;
        dy = e.clientY - j.oy;
      }
      j.x = e.clientX;
      j.y = e.clientY;
      if (Math.hypot(dx, dy) < 12) this.joyDir = NONE;
      else {
        const horizNow = this.joyDir === LEFT || this.joyDir === RIGHT;
        const bias = this.joyDir === NONE ? 1 : horizNow ? 0.75 : 1.33; // histéresis
        this.joyDir = Math.abs(dx) > Math.abs(dy) * bias ? (dx > 0 ? RIGHT : LEFT) : dy > 0 ? DOWN : UP;
      }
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
