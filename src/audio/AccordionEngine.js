// Web Audio accordion synthesizer. No samples: everything is synthesized so it works offline.
//
// Signal flow:
//   voices (detuned reed oscillators, shared vibrato LFO)
//     -> voiceBus -> bellows gain (expression) -> soft saturation
//     -> "body" peaking EQ (nasal reed formant) -> resonant low-pass (brightness follows bellows)
//     -> chorus (2 modulated delays + dry) -> master gain -> compressor -> speakers
//   air noise (band-passed white noise, only while notes sound) is mixed in after the bellows.

import { midiToFreq } from './music.js';

/** Reed "registers": each reed is one oscillator. mult = octave (0.5 = 16′, 1 = 8′, 2 = 4′). */
export const REGISTERS = {
  musette: {
    label: 'Musette (3 reeds, wet tuning)',
    reeds: [
      { type: 'sawtooth', mult: 1, detune: 0, gain: 0.42 },
      { type: 'sawtooth', mult: 1, detune: -11, gain: 0.34 },
      { type: 'sawtooth', mult: 1, detune: 12, gain: 0.34 },
    ],
  },
  master: {
    label: 'Master (16′ + 8′ + 4′)',
    reeds: [
      { type: 'sawtooth', mult: 0.5, detune: 0, gain: 0.34 },
      { type: 'sawtooth', mult: 1, detune: 4, gain: 0.42 },
      { type: 'square', mult: 2, detune: -3, gain: 0.12 },
    ],
  },
  clarinet: {
    label: 'Clarinet (single 8′, dry)',
    reeds: [
      { type: 'square', mult: 1, detune: 0, gain: 0.42 },
      { type: 'sawtooth', mult: 1, detune: 3, gain: 0.22 },
    ],
  },
  bandoneon: {
    label: 'Bandoneón (16′ + 8′, dark)',
    reeds: [
      { type: 'sawtooth', mult: 0.5, detune: 0, gain: 0.38 },
      { type: 'triangle', mult: 1, detune: 3, gain: 0.4 },
      { type: 'sawtooth', mult: 1, detune: -4, gain: 0.18 },
    ],
  },
};

function makeSaturationCurve(k = 1.8, n = 1024) {
  const curve = new Float32Array(n);
  const norm = Math.tanh(k);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(k * x) / norm;
  }
  return curve;
}

export class AccordionEngine {
  constructor(opts = {}) {
    this.ctx = null;
    this.voices = new Map(); // midi -> { count, voice }
    this.register = REGISTERS[opts.register] ? opts.register : 'musette';
    this.volume = opts.volume ?? 0.8;
    this.muted = !!opts.muted;
    this.brightness = opts.brightness ?? 0.7;
    this.vibratoCents = opts.vibrato ?? 4;
    this.expression = 0;
    this.bellowsGain = 0;
    this._levelBuf = null;
  }

  get ready() {
    return !!this.ctx;
  }

  get state() {
    return this.ctx ? this.ctx.state : 'not started';
  }

  /** Must be called from a user gesture (tap/click) – creates or resumes the AudioContext. */
  init() {
    if (this.ctx) {
      if (this.ctx.state !== 'running') this.ctx.resume();
      return this.ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('Web Audio API is not supported in this browser.');
    const ctx = new AC({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this._build(ctx);
    if (ctx.state !== 'running') ctx.resume();
    // iOS unlock trick: play one silent sample inside the gesture.
    const buf = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
    return ctx;
  }

  _build(ctx) {
    this.voiceBus = ctx.createGain();
    this.voiceBus.gain.value = 0.2;

    this.bellows = ctx.createGain();
    this.bellows.gain.value = 0;

    this.drive = ctx.createWaveShaper();
    this.drive.curve = makeSaturationCurve(1.8);
    this.drive.oversample = '2x';

    this.body = ctx.createBiquadFilter();
    this.body.type = 'peaking';
    this.body.frequency.value = 1250;
    this.body.Q.value = 1.1;
    this.body.gain.value = 5;

    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.Q.value = 1.6;
    this.tone.frequency.value = 900;

    // Chorus: dry + two slowly modulated short delays.
    const chorusIn = ctx.createGain();
    const dry = ctx.createGain();
    dry.gain.value = 0.82;
    const wet = ctx.createGain();
    wet.gain.value = 0.32;
    for (const { delay, rate, depth } of [
      { delay: 0.012, rate: 0.43, depth: 0.0018 },
      { delay: 0.019, rate: 0.67, depth: 0.0024 },
    ]) {
      const d = ctx.createDelay(0.05);
      d.delayTime.value = delay;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = depth;
      lfo.connect(lfoGain).connect(d.delayTime);
      lfo.start();
      chorusIn.connect(d).connect(wet);
    }
    chorusIn.connect(dry);

    this.master = ctx.createGain();
    this.master.gain.value = this._masterTarget();

    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14;
    this.comp.knee.value = 10;
    this.comp.ratio.value = 4;
    this.comp.attack.value = 0.005;
    this.comp.release.value = 0.15;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;

    this.voiceBus.connect(this.bellows).connect(this.drive).connect(this.body).connect(this.tone).connect(chorusIn);
    dry.connect(this.master);
    wet.connect(this.master);
    this.master.connect(this.comp).connect(ctx.destination);
    this.comp.connect(this.analyser);

    // Shared vibrato LFO -> every oscillator's detune (in cents).
    this.vib = ctx.createOscillator();
    this.vib.frequency.value = 5.3;
    this.vibDepth = ctx.createGain();
    this.vibDepth.gain.value = this.vibratoCents;
    this.vib.connect(this.vibDepth);
    this.vib.start();

    // Air / bellows noise.
    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1500;
    bp.Q.value = 0.7;
    this.air = ctx.createGain();
    this.air.gain.value = 0;
    noise.connect(bp).connect(this.air).connect(this.body);
    noise.start();
  }

  _masterTarget() {
    return this.muted ? 0 : this.volume;
  }

  _makeVoice(midi) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const f = midiToFreq(midi);
    const reg = REGISTERS[this.register];
    const out = ctx.createGain();
    const level = 1 / (1 + Math.max(0, midi - 72) * 0.03); // tame very high notes a bit
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(level, t + 0.03); // reed "speaks" quickly
    const oscs = reg.reeds.map((r) => {
      const o = ctx.createOscillator();
      o.type = r.type;
      o.frequency.value = f * r.mult;
      o.detune.value = r.detune + (Math.random() - 0.5) * 2; // tiny random tuning, like real reeds
      this.vibDepth.connect(o.detune);
      const g = ctx.createGain();
      g.gain.value = r.gain;
      o.connect(g).connect(out);
      o.start(t);
      return o;
    });
    out.connect(this.voiceBus);
    return { out, oscs };
  }

  _killVoice(v, fast = false) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const g = v.out.gain;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t);
    else {
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
    }
    g.setTargetAtTime(0, t, fast ? 0.01 : 0.045);
    const stopAt = t + (fast ? 0.12 : 0.4);
    for (const o of v.oscs) {
      try { o.stop(stopAt); } catch { /* already stopped */ }
    }
    setTimeout(() => {
      for (const o of v.oscs) {
        try { this.vibDepth.disconnect(o.detune); } catch { /* ignore */ }
      }
      v.out.disconnect();
    }, (stopAt - t) * 1000 + 150);
  }

  /** Reference-counted: two buttons sharing a note produce one voice. */
  noteOn(midi) {
    if (!this.ctx) return;
    const entry = this.voices.get(midi);
    if (entry) entry.count++;
    else this.voices.set(midi, { count: 1, voice: this._makeVoice(midi) });
  }

  noteOff(midi) {
    const entry = this.voices.get(midi);
    if (!entry) return;
    entry.count--;
    if (entry.count <= 0) {
      this._killVoice(entry.voice);
      this.voices.delete(midi);
    }
  }

  allNotesOff() {
    for (const entry of this.voices.values()) this._killVoice(entry.voice, true);
    this.voices.clear();
  }

  activeNotes() {
    return [...this.voices.keys()].sort((a, b) => a - b);
  }

  /** x in 0..1 – bellows pressure. Drives loudness, brightness, saturation and air noise. */
  setExpression(x) {
    this.expression = Math.min(1, Math.max(0, x));
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const e = this.expression;
    this.bellowsGain = Math.pow(e, 1.5) * 1.25;
    this.bellows.gain.setTargetAtTime(this.bellowsGain, t, 0.02);
    const cutoff = 650 + (700 + 4800 * this.brightness) * Math.pow(e, 1.1);
    this.tone.frequency.setTargetAtTime(cutoff, t, 0.03);
    this.air.gain.setTargetAtTime(this.voices.size ? e * 0.03 : 0, t, 0.05);
  }

  setVolume(v) {
    this.volume = v;
    this._applyMaster();
  }

  setMuted(m) {
    this.muted = m;
    this._applyMaster();
  }

  _applyMaster() {
    if (this.ctx) this.master.gain.setTargetAtTime(this._masterTarget(), this.ctx.currentTime, 0.03);
  }

  setBrightness(b) {
    this.brightness = b;
    this.setExpression(this.expression);
  }

  setVibrato(cents) {
    this.vibratoCents = cents;
    if (this.ctx) this.vibDepth.gain.setTargetAtTime(cents, this.ctx.currentTime, 0.05);
  }

  setRegister(id) {
    if (!REGISTERS[id] || id === this.register) return;
    this.register = id;
    if (!this.ctx) return;
    for (const [midi, entry] of this.voices) {
      this._killVoice(entry.voice, true);
      entry.voice = this._makeVoice(midi);
    }
  }

  /** Output RMS level in dBFS (for telemetry). */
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
