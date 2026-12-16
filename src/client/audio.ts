/** Efectos de sonido sintetizados con WebAudio (sin archivos). */
export class Sfx {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  muted = localStorage.getItem('muted') === '1';

  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const len = this.ctx.sampleRate * 0.6;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  toggle(): boolean {
    this.muted = !this.muted;
    localStorage.setItem('muted', this.muted ? '1' : '0');
    return this.muted;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0): void {
    const c = this.ctx;
    if (!c || this.muted) return;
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
  click(): void { this.tone(880, 0.04, 'square', 0.06); }
}
