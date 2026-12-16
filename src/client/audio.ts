/** Efectos de sonido sintetizados con WebAudio (sin archivos). */
export class Sfx {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  muted = localStorage.getItem('muted') === '1';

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
      this.ctx = new AC();
      const len = this.ctx.sampleRate * 0.6;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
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

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0): void {
    const c = this.ctx;
    if (!c || this.muted) return;
    if (c.state !== 'running') c.resume().catch(() => undefined);
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private burst(dur: number, vol: number, freq: number): void {
    const c = this.ctx;
    if (!c || !this.noise || this.muted) return;
    if (c.state !== 'running') c.resume().catch(() => undefined);
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(80, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(c.destination);
    src.start(t);
    src.stop(t + dur);
  }

  boom(): void { this.burst(0.5, 0.55, 1800); this.tone(90, 0.3, 'sine', 0.4, 40); }
  place(): void { this.tone(220, 0.08, 'square', 0.12, 160); }
  pick(): void { [660, 880, 1320].forEach((f, i) => this.tone(f, 0.08, 'square', 0.1, undefined, i * 0.06)); }
  die(): void { this.tone(500, 0.6, 'sawtooth', 0.15, 60); }
  ability(): void { this.tone(300, 0.25, 'triangle', 0.2, 1200); }
  kick(): void { this.tone(140, 0.1, 'square', 0.15, 280); }
  shield(): void { this.tone(1200, 0.3, 'sine', 0.2, 400); }
  crush(): void { this.burst(0.15, 0.25, 600); }
  win(): void { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.18, 'square', 0.12, undefined, i * 0.12)); }
  respawn(): void { [392, 523, 659].forEach((f, i) => this.tone(f, 0.12, 'triangle', 0.14, undefined, i * 0.07)); }
  alarm(): void { [880, 660, 880, 660].forEach((f, i) => this.tone(f, 0.12, 'square', 0.1, undefined, i * 0.14)); }
  warp(): void { this.tone(300, 0.25, 'sine', 0.18, 1400); this.tone(900, 0.2, 'triangle', 0.08, 200, 0.05); }
  zap(): void { this.burst(0.35, 0.5, 6000); this.tone(1800, 0.2, 'sawtooth', 0.12, 120); }
  grow(): void { this.tone(180, 0.15, 'square', 0.12, 120); }
  click(): void { this.tone(880, 0.04, 'square', 0.06); }
}
