// Plucked-string ukulele synth (Karplus–Strong), rendered into cached AudioBuffers. No samples needed.
//
// Signal flow:
//   per pluck: AudioBufferSource (KS string, pitch-corrected by playbackRate) -> gain (velocity / damping)
//              -> stereo pan (string position)
//   -> string bus -> high-pass 80 Hz -> body resonances (peaking 420 Hz, 2.4 kHz) -> low-pass
//   -> dry + small synthetic room (convolver) -> master -> compressor -> speakers

import { midiToFreq } from './music.js';

const PANS = [-0.22, -0.07, 0.07, 0.22]; // strings G C E A

export class UkuleleEngine {
  constructor(opts = {}) {
    this.ctx = null;
    this.volume = opts.volume ?? 0.8;
    this.muted = !!opts.muted;
    this.sustain = opts.ukeSustain ?? 1;
    this.cache = new Map(); // `${midi}|${layer}|${sustain}` -> { buffer, rate }
    this.voices = new Map(); // slot -> { src, gain, midi, ends }
    this._levelBuf = null;
  }

  get ready() {
    return !!this.ctx;
  }

  /** Shares the AudioContext the accordion engine created inside the Start tap. */
  init(ctx) {
    if (this.ctx || !ctx) return;
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.9;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 80;
    const body = ctx.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = 420;
    body.Q.value = 1.3;
    body.gain.value = 5;
    const top = ctx.createBiquadFilter();
    top.type = 'peaking';
    top.frequency.value = 2400;
    top.Q.value = 1;
    top.gain.value = 2.5;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 7500;

    const room = ctx.createConvolver();
    room.buffer = this._roomIR(0.5);
    const wet = ctx.createGain();
    wet.gain.value = 0.16;

    this.master = ctx.createGain();
    this.master.gain.value = this._masterTarget();
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -12;
    this.comp.ratio.value = 3;
    this.comp.attack.value = 0.003;
    this.comp.release.value = 0.2;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;

    this.bus.connect(hp).connect(body).connect(top).connect(lp);
    lp.connect(this.master);
    lp.connect(room).connect(wet).connect(this.master);
    this.master.connect(this.comp).connect(ctx.destination);
    this.comp.connect(this.analyser);

    // Pre-render the open strings so the first strum is instant.
    for (const m of [60, 64, 67, 69]) this._buffer(m, 1);
  }

  _roomIR(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    return ir;
  }

  /** Karplus–Strong string. layer 0..2 = soft / medium / hard pick (darker → brighter excitation). */
  _buffer(midi, layer) {
    const key = `${midi}|${layer}|${this.sustain}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const sr = this.ctx.sampleRate;
    const freq = midiToFreq(midi);
    const exact = sr / freq; // ideal period in samples
    const N = Math.max(2, Math.round(exact - 0.5)); // the 2-tap average adds half a sample of delay
    const rate = (N + 0.5) / exact; // playbackRate that puts the pitch exactly in tune
    const t60 = 1.7 * this.sustain * Math.pow(392 / freq, 0.4); // nylon strings: short-ish, lower rings longer
    const len = Math.floor(sr * Math.min(4.5, t60 * 1.15 + 0.1));
    const out = new Float32Array(len);

    // Excitation: band-limited noise burst, brightness by pick strength, with a pluck-position comb.
    const bright = [0.3, 0.55, 0.85][layer];
    const ex = new Float32Array(N);
    let lp = 0;
    let mean = 0;
    for (let i = 0; i < N; i++) {
      lp += (Math.random() * 2 - 1 - lp) * bright;
      ex[i] = lp;
      mean += lp / N;
    }
    const P = Math.max(1, Math.round(N * 0.18)); // plucked ~1/5 along the string
    for (let i = 0; i < N; i++) out[i] = ex[i] - mean - 0.5 * (ex[(i - P + N) % N] - mean);

    const g = Math.pow(0.001, 1 / (t60 * freq)); // loop gain per period for the wanted T60
    for (let i = N; i < len; i++) out[i] = g * 0.5 * (out[i - N] + (i - N - 1 >= 0 ? out[i - N - 1] : 0));

    // Normalise and fade the tail so the buffer end is silent.
    let peak = 0;
    for (let i = 0; i < Math.min(len, N * 6); i++) peak = Math.max(peak, Math.abs(out[i]));
    const scale = peak > 0 ? 0.8 / peak : 1;
    const fade = Math.floor(sr * 0.08);
    for (let i = 0; i < len; i++) out[i] *= scale * (i > len - fade ? (len - i) / fade : 1);

    const buffer = this.ctx.createBuffer(1, len, sr);
    buffer.copyToChannel(out, 0);
    const entry = { buffer, rate };
    this.cache.set(key, entry);
    return entry;
  }

  /**
   * Pluck one string (slot) – a new pluck on a slot cuts off what that slot was ringing, like a real string.
   * @param {string} slot e.g. 's0'..'s3' for strings G C E A, or 'n64' for a single note
   * @param {number} stringIndex 0..3 for stereo placement
   */
  pluck(slot, midi, velocity, when, stringIndex = 1.5) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = Math.max(when, ctx.currentTime);
    this.damp(slot, t, 0.012);
    const layer = velocity < 0.4 ? 0 : velocity < 0.75 ? 1 : 2;
    const { buffer, rate } = this._buffer(midi, layer);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.value = 0.18 + 0.82 * velocity;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pan) {
      pan.pan.value = PANS[Math.round(stringIndex)] ?? 0;
      src.connect(gain).connect(pan).connect(this.bus);
    } else {
      src.connect(gain).connect(this.bus);
    }
    src.start(t);
    const voice = { src, gain, midi, ends: t + buffer.duration / rate };
    this.voices.set(slot, voice);
    src.onended = () => {
      if (this.voices.get(slot) === voice) this.voices.delete(slot);
      src.disconnect();
      gain.disconnect();
      pan?.disconnect();
    };
  }

  /** Mute a ringing slot (lifting a finger / palm on the string). */
  damp(slot, when = this.ctx?.currentTime ?? 0, tau = 0.06) {
    const v = this.voices.get(slot);
    if (!v || !this.ctx) return;
    const t = Math.max(when, this.ctx.currentTime);
    v.gain.gain.setTargetAtTime(0, t, tau);
    try {
      v.src.stop(t + tau * 8);
    } catch {
      /* already stopped */
    }
    this.voices.delete(slot);
  }

  dampAll() {
    for (const slot of [...this.voices.keys()]) this.damp(slot, undefined, 0.02);
  }

  activeNotes() {
    const now = this.ctx?.currentTime ?? 0;
    return [...this.voices.values()].filter((v) => v.ends > now).map((v) => v.midi).sort((a, b) => a - b);
  }

  setSustain(s) {
    this.sustain = s;
    this.cache.clear();
  }

  setVolume(v) {
    this.volume = v;
    this._applyMaster();
  }

  setMuted(m) {
    this.muted = m;
    this._applyMaster();
  }

  _masterTarget() {
    return this.muted ? 0 : this.volume;
  }

  _applyMaster() {
    if (this.ctx) this.master.gain.setTargetAtTime(this._masterTarget(), this.ctx.currentTime, 0.03);
  }

  levelDb() {
    if (!this.analyser) return -Infinity;
    if (!this._levelBuf) this._levelBuf = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(this._levelBuf);
    let sum = 0;
    for (const s of this._levelBuf) sum += s * s;
    const rms = Math.sqrt(sum / this._levelBuf.length);
    return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
  }
}
