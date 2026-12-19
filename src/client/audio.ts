/**
 * Sonido: efectos generados con ZzFX (sintetizador por código, sin archivos), con variaciones de tono,
 * panorama según el lado de la pantalla y un compresor para que pegue fuerte sin saturar.
 * Además, música chiptune original que se genera en vivo y acelera en la muerte súbita.
 */
import { ZZFX } from 'zzfx';

// ZzFX crea su propio AudioContext al cargar: se cierra y se usa el nuestro (que sabe revivir en iOS).
try {
  (ZZFX.audioContext as AudioContext).close().catch(() => undefined);
} catch {
  /* nada */
}

type Params = (number | undefined)[];

// Parámetros de ZzFX: volumen, azar, frecuencia, ataque, sostén, caída, forma, curva, deslizar, ...
const S: Record<string, Params> = {
  boom: [1.6, 0.1, 333, 0.01, 0, 0.9, 4, 1.9, , , , , , 0.5, , 0.6],
  boomLow: [1.4, 0.05, 55, 0.01, 0.08, 0.5, 0, 1, -3, , , , , 0.3, , 0.1],
  place: [0.9, 0.05, 150, 0.01, 0.02, 0.06, 1, 1.5, -12],
  pick: [1, 0.05, 1675, , 0.06, 0.24, 1, 1.82, , , 837, 0.06],
  rare: [1.1, 0.05, 539, 0, 0.04, 0.29, 1, 1.92, , , 567, 0.02, 0.02, , , , 0.04],
  die: [1.4, 0.05, 520, 0.02, 0.15, 0.55, 3, 2.2, -6, , , , , 0.4, , 0.2, 0.1],
  ability: [1, 0.05, 260, 0.02, 0.08, 0.22, 1, 1.4, 14, , , , , , , , 0.05],
  kick: [1, 0.05, 140, , 0.02, 0.08, 2, 1.5, 9],
  shield: [1, 0.05, 1200, 0.02, 0.1, 0.3, 0, 1.5, -18, , , , , , 9],
  crush: [0.8, 0.1, 220, 0.01, 0.01, 0.18, 4, 1.2, , , , , , 1.2],
  respawn: [1, 0.05, 392, 0.03, 0.12, 0.3, 1, 1.4, , , 196, 0.08],
  alarm: [0.9, 0, 880, 0.01, 0.12, 0.08, 1, 1, , , -220, 0.12, 0.12, , , , , 0.6],
  warp: [1, 0.05, 300, 0.05, 0.15, 0.3, 0, 1.6, 22, 2],
  zap: [1.3, 0.1, 1e3, 0.01, 0.1, 0.3, 3, 2.6, -14, , , , , 1, , , , 0.5],
  grow: [0.9, 0.05, 180, 0.02, 0.05, 0.12, 1, 1.5, -6],
  click: [0.5, 0, 880, , 0.01, 0.03, 1],
  curse: [1.1, 0.05, 140, 0.05, 0.3, 0.5, 3, 1, -2, , , , , 0.6, 5],
  gift: [1, 0.05, 784, 0.02, 0.15, 0.4, 0, 1.5, , , 392, 0.1, , , , , 0.1],
  pinata: [1.2, 0.1, 600, 0.01, 0.1, 0.4, 1, 2, , , 300, 0.05, 0.05, 0.3],
};

export class Sfx {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null; // efectos
  private mus: GainNode | null = null; // música
  private buffers = new Map<string, AudioBuffer[]>();
  private last = new Map<string, number>();
  muted = localStorage.getItem('muted') === '1';
  musicOn = localStorage.getItem('music') !== '0';
  // secuenciador de música
  private playing = false;
  private intensity = 0;
  private nextNote = 0;
  private step = 0;
  private timer = 0;

  /**
   * Prepara el audio. Se llama en cada toque: iOS deja el AudioContext "suspended" o
   * "interrupted" (al silenciar, al cambiar de app, con una llamada…) y solo deja
   * reanudarlo dentro de un gesto del usuario. Si no revive, se crea uno nuevo.
   */
  unlock(): void {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    if (this.ctx && (this.ctx.state as string) === 'closed') this.ctx = null;
    if (!this.ctx) {
      const c = new AC();
      this.ctx = c;
      this.buffers.clear();
      ZZFX.sampleRate = c.sampleRate;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 10;
      comp.ratio.value = 6;
      comp.attack.value = 0.002;
      comp.release.value = 0.2;
      comp.connect(c.destination);
      this.out = c.createGain();
      this.out.gain.value = 0.55;
      this.out.connect(comp);
      this.mus = c.createGain();
      this.mus.gain.value = 0.16;
      this.mus.connect(comp);
      this.nextNote = 0;
    }
    const c = this.ctx;
    if (c.state !== 'running') {
      const stuck = c;
      c.resume().catch(() => undefined);
      // si sigue sin arrancar, reemplazarlo por uno nuevo
      setTimeout(() => {
        if (this.ctx === stuck && stuck.state !== 'running') {
          stuck.close().catch(() => undefined);
          this.ctx = null;
        }
      }, 400);
    }
    // sonido vacío: en iOS "despierta" la salida de audio
    try {
      const src = c.createBufferSource();
      src.buffer = c.createBuffer(1, 1, 22050);
      src.connect(c.destination);
      src.start(0);
    } catch {
      /* nada */
    }
  }

  /** Reanuda sin crear nada (al volver a la app). */
  wake(): void {
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => undefined);
  }

  toggle(): boolean {
    this.muted = !this.muted;
    localStorage.setItem('muted', this.muted ? '1' : '0');
    if (!this.muted) {
      this.unlock();
      this.click();
    }
    return this.muted;
  }

  toggleMusic(): boolean {
    this.musicOn = !this.musicOn;
    localStorage.setItem('music', this.musicOn ? '1' : '0');
    return this.musicOn;
  }

  /** Tres variantes de cada sonido (ZzFX les da un poco de azar), creadas una sola vez. */
  private buf(name: string): AudioBuffer | null {
    const c = this.ctx;
    if (!c) return null;
    let list = this.buffers.get(name);
    if (!list) {
      list = [];
      for (let i = 0; i < 3; i++) {
        const data = ZZFX.buildSamples(...(S[name] as number[]));
        const b = c.createBuffer(1, data.length, c.sampleRate);
        b.getChannelData(0).set(data);
        list.push(b);
      }
      this.buffers.set(name, list);
    }
    return list[Math.floor(Math.random() * list.length)];
  }

  /** pan: -1 izquierda … 1 derecha (según dónde pasa en el tablero). */
  play(name: string, vol = 1, pan = 0, rate = 1): void {
    const c = this.ctx;
    if (!c || this.muted || !this.out) return;
    if (c.state !== 'running') c.resume().catch(() => undefined);
    // no amontonar el mismo sonido en el mismo instante
    const now = c.currentTime;
    if (now - (this.last.get(name) ?? -1) < 0.03) return;
    this.last.set(name, now);
    const b = this.buf(name);
    if (!b) return;
    const src = c.createBufferSource();
    src.buffer = b;
    src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    const g = c.createGain();
    g.gain.value = vol;
    let node: AudioNode = src.connect(g);
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node = node.connect(p);
    }
    node.connect(this.out);
    src.start();
  }

  /** La música baja un instante con cada explosión (se sienten más). */
  private duck(amount: number, ms: number): void {
    const c = this.ctx;
    if (!c || !this.mus) return;
    const g = this.mus.gain;
    const t = c.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0.16 * (1 - amount), t + 0.02);
    g.linearRampToValueAtTime(0.16, t + ms / 1000);
  }

  boom(pan = 0, big = false): void {
    this.play('boom', big ? 1.2 : 0.9, pan, big ? 0.8 : 1);
    this.play('boomLow', big ? 1.2 : 0.8, pan * 0.5);
    this.duck(big ? 0.85 : 0.55, big ? 700 : 350);
  }
  place(pan = 0): void { this.play('place', 1, pan); }
  pick(rare = false, pan = 0): void { this.play(rare ? 'rare' : 'pick', 1, pan); }
  die(pan = 0): void { this.play('die', 1, pan); this.duck(0.6, 500); }
  ability(pan = 0): void { this.play('ability', 1, pan); }
  kick(pan = 0): void { this.play('kick', 1, pan); }
  shield(pan = 0): void { this.play('shield', 1, pan); }
  crush(pan = 0): void { this.play('crush', 0.8, pan); }
  respawn(): void { this.play('respawn'); }
  alarm(): void { this.play('alarm', 0.9); this.duck(0.4, 600); }
  warp(pan = 0): void { this.play('warp', 1, pan); }
  zap(): void { this.play('zap', 1.1); this.duck(0.7, 500); }
  grow(): void { this.play('grow'); }
  curse(pan = 0): void { this.play('curse', 1, pan); }
  gift(): void { this.play('gift'); }
  pinata(): void { this.play('pinata'); }
  click(): void { this.play('click', 0.7); }
  win(): void {
    const c = this.ctx;
    if (!c || this.muted || !this.out) return;
    [523, 659, 784, 1047, 1319].forEach((f, i) => this.note(f, c.currentTime + i * 0.11, 0.22, 'square', 0.12, this.out!));
  }

  // ------------------------------------------------------------------ música

  /** Se llama cada cuadro: 0 = calma, 1 = evento, 2 = muerte súbita. null = sin partida. */
  music(intensity: number | null): void {
    const want = intensity !== null && this.musicOn && !this.muted && !!this.ctx;
    if (want) this.intensity = intensity!;
    if (want === this.playing) return;
    this.playing = want;
    clearInterval(this.timer);
    if (want) {
      this.nextNote = this.ctx!.currentTime + 0.1;
      this.timer = window.setInterval(() => this.schedule(), 40);
    }
  }

  private note(freq: number, t: number, dur: number, type: OscillatorType, vol: number, dest: AudioNode, slide = 0): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  private hat(t: number, vol: number): void {
    const c = this.ctx!;
    const len = Math.floor(c.sampleRate * 0.04);
    let b = this.buffers.get('_hat')?.[0];
    if (!b) {
      b = c.createBuffer(1, len, c.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      this.buffers.set('_hat', [b]);
    }
    const src = c.createBufferSource();
    src.buffer = b;
    const f = c.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 7000;
    const g = c.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(this.mus!);
    src.start(t);
  }

  /** Programa las notas que tocan en los próximos 150 ms. */
  private schedule(): void {
    const c = this.ctx;
    if (!c || !this.mus || c.state !== 'running') return;
    const bpm = [128, 136, 160][this.intensity] ?? 128;
    const sixteenth = 60 / bpm / 4;
    if (this.nextNote < c.currentTime - 0.2) this.nextNote = c.currentTime + 0.05; // se atrasó (pestaña dormida)
    // progresión en La menor: Am F C G (raíces y arpegios)
    const roots = [110, 87.31, 130.81, 98];
    const chords = [[0, 3, 7, 12], [0, 4, 7, 12], [0, 4, 7, 12], [0, 4, 7, 10]];
    const lead = [12, 15, 19, 15, 17, 15, 12, 10, 12, 15, 19, 22, 19, 17, 15, 12];
    while (this.nextNote < c.currentTime + 0.15) {
      const t = this.nextNote;
      const s = this.step % 16;
      const bar = Math.floor(this.step / 16) % 4;
      const root = roots[bar];
      const semi = (n: number) => root * Math.pow(2, n / 12);
      const hot = this.intensity;
      // bajo: corcheas con salto de octava
      if (s % 2 === 0) this.note(semi(s % 4 === 0 ? 0 : 12), t, sixteenth * 1.8, 'triangle', 0.55, this.mus);
      // bombo y caja
      if (s % 4 === 0) this.note(150, t, 0.12, 'sine', 0.9, this.mus, 40);
      if (s === 4 || s === 12) this.hat(t, 0.5);
      // charles (más en la muerte súbita)
      if (s % 2 === 1 || hot === 2) this.hat(t, hot ? 0.22 : 0.14);
      // arpegio
      const ch = chords[bar];
      this.note(semi(24 + ch[s % 4]), t, sixteenth * 0.9, 'square', hot ? 0.07 : 0.05, this.mus);
      // melodía cuando hay acción
      if (hot >= 1 && s % 2 === 0) this.note(semi(24 + lead[(s + bar * 4) % 16]), t, sixteenth * 1.7, 'sawtooth', 0.05, this.mus);
      this.nextNote += sixteenth;
      this.step++;
    }
  }
}
