// Synthesized sound effects with WebAudio. No audio files are needed.

export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.beam = null;
    this.boost = null;
    this.muted = false;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);

    // Shared noise buffer for explosions and wind.
    const len = this.ctx.sampleRate * 1.5;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  tone({ type = 'sine', f0 = 440, f1 = f0, dur = 0.15, gain = 0.2, delay = 0 }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noise({ dur = 0.4, gain = 0.3, f0 = 1400, f1 = 120, type = 'lowpass', q = 0.7, delay = 0 }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const flt = this.ctx.createBiquadFilter();
    flt.type = type;
    flt.Q.value = q;
    flt.frequency.setValueAtTime(f0, t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  play(name, vol = 1) {
    if (!this.ctx || this.muted) return;
    switch (name) {
      case 'repulsor':
        this.tone({ type: 'sawtooth', f0: 1500, f1: 240, dur: 0.16, gain: 0.12 * vol });
        this.tone({ type: 'square', f0: 900, f1: 160, dur: 0.1, gain: 0.05 * vol });
        break;
      case 'missile':
        this.noise({ dur: 0.55, gain: 0.22 * vol, f0: 600, f1: 3200, type: 'bandpass', q: 1.4 });
        this.tone({ type: 'sawtooth', f0: 180, f1: 620, dur: 0.35, gain: 0.08 * vol });
        break;
      case 'explosion':
        this.noise({ dur: 0.9, gain: 0.5 * vol, f0: 1800, f1: 60 });
        this.tone({ type: 'sine', f0: 140, f1: 32, dur: 0.6, gain: 0.35 * vol });
        break;
      case 'bigExplosion':
        this.noise({ dur: 1.8, gain: 0.7 * vol, f0: 2200, f1: 40 });
        this.tone({ type: 'sine', f0: 110, f1: 24, dur: 1.3, gain: 0.5 * vol });
        this.noise({ dur: 1.2, gain: 0.3 * vol, f0: 900, f1: 60, delay: 0.18 });
        break;
      case 'hit':
        this.tone({ type: 'square', f0: 320, f1: 90, dur: 0.12, gain: 0.16 * vol });
        this.noise({ dur: 0.12, gain: 0.16 * vol, f0: 900, f1: 200 });
        break;
      case 'playerHit':
        this.tone({ type: 'sawtooth', f0: 200, f1: 70, dur: 0.22, gain: 0.2 * vol });
        this.noise({ dur: 0.2, gain: 0.2 * vol, f0: 700, f1: 120 });
        break;
      case 'shieldHit':
        this.tone({ type: 'sine', f0: 1200, f1: 500, dur: 0.18, gain: 0.12 * vol });
        break;
      case 'shieldOn':
        this.tone({ type: 'sine', f0: 300, f1: 900, dur: 0.3, gain: 0.12 * vol });
        break;
      case 'ring':
        this.tone({ type: 'triangle', f0: 880, f1: 880, dur: 0.22, gain: 0.2 * vol });
        this.tone({ type: 'triangle', f0: 1320, f1: 1320, dur: 0.3, gain: 0.18 * vol, delay: 0.08 });
        break;
      case 'kill':
        this.tone({ type: 'triangle', f0: 660, f1: 990, dur: 0.2, gain: 0.16 * vol });
        this.tone({ type: 'triangle', f0: 990, f1: 1320, dur: 0.25, gain: 0.14 * vol, delay: 0.09 });
        break;
      case 'ui':
        this.tone({ type: 'triangle', f0: 620, f1: 880, dur: 0.1, gain: 0.12 * vol });
        break;
      case 'alarm':
        this.tone({ type: 'square', f0: 520, f1: 390, dur: 0.3, gain: 0.09 * vol });
        this.tone({ type: 'square', f0: 520, f1: 390, dur: 0.3, gain: 0.09 * vol, delay: 0.36 });
        break;
      case 'complete':
        [523, 659, 784, 1047].forEach((f, i) =>
          this.tone({ type: 'triangle', f0: f, f1: f, dur: 0.5, gain: 0.16 * vol, delay: i * 0.13 })
        );
        break;
      case 'empty':
        this.tone({ type: 'square', f0: 180, f1: 140, dur: 0.08, gain: 0.08 * vol });
        break;
      default:
        break;
    }
  }

  // Continuous loops.
  startBeam() {
    if (!this.ctx || this.beam) return;
    const o = this.ctx.createOscillator();
    const o2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const flt = this.ctx.createBiquadFilter();
    o.type = 'sawtooth';
    o.frequency.value = 110;
    o2.type = 'sine';
    o2.frequency.value = 660;
    flt.type = 'lowpass';
    flt.frequency.value = 2400;
    g.gain.value = 0.0001;
    g.gain.exponentialRampToValueAtTime(0.16, this.ctx.currentTime + 0.08);
    o.connect(flt);
    o2.connect(flt);
    flt.connect(g).connect(this.master);
    o.start();
    o2.start();
    this.beam = { o, o2, g };
  }

  stopBeam() {
    if (!this.beam) return;
    const { o, o2, g } = this.beam;
    const t = this.ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.stop(t + 0.2);
    o2.stop(t + 0.2);
    this.beam = null;
  }

  setBoost(on) {
    if (!this.ctx) return;
    if (on && !this.boost) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = 480;
      flt.Q.value = 0.6;
      const g = this.ctx.createGain();
      g.gain.value = 0.0001;
      g.gain.exponentialRampToValueAtTime(0.22, this.ctx.currentTime + 0.18);
      src.connect(flt).connect(g).connect(this.master);
      src.start();
      this.boost = { src, g };
    } else if (!on && this.boost) {
      const { src, g } = this.boost;
      const t = this.ctx.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      src.stop(t + 0.3);
      this.boost = null;
    }
  }
}
