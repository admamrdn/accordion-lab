// Shaker percussion synth. No samples: everything is shaped noise.
//
// A real shaker makes its sound when the beads slam into the end of the shell, i.e. when the
// shaker stops or turns around. So each `hit()` is a short, dense burst of bead "grains"
// (band-passed noise clicks), louder and tighter for a harder stop. While the phone is moving
// there is also a quiet "swish" of beads rolling (`setSwish`).
//
// Signal flow:
//   per hit: a few grains (noise → band-pass → gain envelope) [+ tambourine: jingle partials]
//   swish:   looping noise → band-pass → gain (follows motion)
//   → bus → high-pass → master → compressor → speakers

export const SHAKER_SOUNDS = {
  shaker: { label: 'Shaker', freq: 6800, q: 1.4, hp: 3200, decay: 0.055, grains: 5, spread: 0.016, gain: 1 },
  egg: { label: 'Egg shaker', freq: 4300, q: 1.1, hp: 1900, decay: 0.075, grains: 6, spread: 0.022, gain: 1.1 },
  maracas: { label: 'Maracas', freq: 5200, q: 2.2, hp: 2600, decay: 0.045, grains: 4, spread: 0.01, gain: 1.15 },
  tambourine: { label: 'Tambourine', freq: 8200, q: 1.2, hp: 4500, decay: 0.05, grains: 3, spread: 0.008, gain: 0.8, jingles: true },
};

const JINGLES = [5240, 6950, 8380, 10120, 11730]; // inharmonic metal-disc partials (Hz)

export class ShakerEngine {
  constructor(opts = {}) {
    this.ctx = null;
    this.volume = opts.volume ?? 0.8;
    this.muted = !!opts.muted;
    this.sound = opts.shakerSound ?? 'shaker';
    this.hits = 0;
    this._lastHit = -1;
  }

  get ready() {
    return !!this.ctx;
  }

  /** Shares the AudioContext created inside the Start tap. */
  init(ctx) {
    if (this.ctx || !ctx) return;
    this.ctx = ctx;
    // 2 s of white noise, reused by every grain from a random offset.
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this.bus = ctx.createGain();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1500;
    this.hp = hp;
    this.master = ctx.createGain();
    this.master.gain.value = this._masterTarget();
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -10;
    this.comp.ratio.value = 4;
    this.comp.attack.value = 0.001;
    this.comp.release.value = 0.1;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.bus.connect(hp).connect(this.master).connect(this.comp).connect(ctx.destination);
    this.comp.connect(this.analyser);

    // Continuous swish (silent until motion drives it).
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    this.swishBp = ctx.createBiquadFilter();
    this.swishBp.type = 'bandpass';
    this.swishGain = ctx.createGain();
    this.swishGain.gain.value = 0;
    src.connect(this.swishBp).connect(this.swishGain).connect(this.bus);
    src.start();
    this.setSound(this.sound);
  }

  _masterTarget() {
    return this.muted ? 0 : this.volume * 0.55;
  }

  setVolume(v) {
    this.volume = v;
    this.master?.gain.setTargetAtTime(this._masterTarget(), this.ctx.currentTime, 0.02);
  }

  setMuted(m) {
    this.muted = m;
    this.setVolume(this.volume);
  }

  setSound(name) {
    this.sound = SHAKER_SOUNDS[name] ? name : 'shaker';
    if (!this.ctx) return;
    const p = SHAKER_SOUNDS[this.sound];
    this.swishBp.frequency.value = p.freq * 0.9;
    this.swishBp.Q.value = p.q * 0.8;
    this.hp.frequency.value = p.hp * 0.6;
  }

  /** Beads rolling while moving: level 0..1, smoothed. */
  setSwish(level) {
    if (!this.ctx) return;
    const l = Math.min(1, Math.max(0, level));
    this.swishGain.gain.setTargetAtTime(l < 0.01 ? 0 : l * 0.08, this.ctx.currentTime, l < 0.01 ? 0.06 : 0.03);
  }

  /** One shaker hit. velocity 0..1 (harder = louder, brighter, tighter). */
  hit(velocity = 0.7, when = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const p = SHAKER_SOUNDS[this.sound];
    const v = Math.min(1, Math.max(0.05, velocity));
    const t0 = Math.max(ctx.currentTime + 0.002, when);
    const peak = (0.25 + 0.75 * v * v) * p.gain;
    const decay = p.decay * (1.25 - 0.45 * v);
    // A cluster of grains: the first is the main slam, then a few beads arriving just after.
    for (let g = 0; g < p.grains; g++) {
      const dt = g === 0 ? 0 : Math.random() * p.spread * (1.3 - v);
      const amp = g === 0 ? peak : peak * (0.18 + Math.random() * 0.35);
      this._grain(t0 + dt, amp, decay * (g === 0 ? 1 : 0.6), p.freq * (0.85 + Math.random() * 0.3 + 0.15 * v), p.q);
    }
    if (p.jingles) this._jingles(t0, peak * 0.5, v);
    this.hits++;
    this._lastHit = t0;
  }

  _grain(t, amp, decay, freq, q) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.0015);
    g.gain.setTargetAtTime(0, t + 0.0015, decay / 3);
    src.connect(bp).connect(g).connect(this.bus);
    const off = Math.random() * (this.noise.duration - 0.5);
    src.start(t, off, decay * 3 + 0.02);
  }

  _jingles(t, amp, v) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.002);
    g.gain.setTargetAtTime(0, t + 0.002, 0.06 + 0.05 * v);
    g.connect(this.bus);
    for (const f of JINGLES) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = f * (0.99 + Math.random() * 0.02);
      const og = ctx.createGain();
      og.gain.value = 0.12;
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + 0.5);
    }
  }

  /** Smoothed output level in dBFS, for the meters. */
  levelDb() {
    if (!this.analyser) return -Infinity;
    this._buf ??= new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(this._buf);
    let s = 0;
    for (const x of this._buf) s += x * x;
    return 10 * Math.log10(s / this._buf.length + 1e-12);
  }
}
