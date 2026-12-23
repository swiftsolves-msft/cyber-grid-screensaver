// Small synthesised effects. Silent until the viewer turns sound on.
export class Sound {
  on = false;
  toggle() {
    this.on = !this.on;
    if (this.on && !this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.out = this.ctx.createGain(); this.out.gain.value = 0.22; this.out.connect(this.ctx.destination);
    }
    this.ctx?.[this.on ? 'resume' : 'suspend']();
    return this.on;
  }
  tone(type, from, to, length, gain) {
    if (!this.on) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g).connect(this.out); o.start(t); o.stop(t + length);
  }
  charge() { this.tone('sine', 180, 1100, 0.36, 0.25); }
  blast() { this.tone('sine', 170, 34, 0.6, 1); this.tone('triangle', 2400, 260, 0.22, 0.3); }
  zap() { this.tone('sawtooth', 1900, 240, 0.16, 0.12); }
  arrive() { this.tone('sine', 660, 990, 0.18, 0.07); }
  breach() { this.tone('sawtooth', 220, 70, 0.7, 0.28); }
}
