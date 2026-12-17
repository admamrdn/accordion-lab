// Turns motion intensity into bellows "air pressure" (0..1) with an attack/release envelope,
// so sound swells as you move and decays smoothly toward silence when you hold still.

import { clamp } from './filters.js';

/** m/s² above the threshold that equals full bellows pressure at sensitivity = 1. */
export const FULL_SCALE = 5;

/** Intensity (m/s²) that maps to 100 % – used for meters and the simulator. */
export const fullIntensity = (s) => s.threshold + FULL_SCALE / Math.max(0.05, s.sensitivity);

export class Bellows {
  constructor() {
    this.env = 0; // smoothed pressure actually sent to the audio engine
    this.drive = 0; // instantaneous target before smoothing
  }

  update(dt, settings, intensity) {
    const s = settings;
    this.drive =
      s.bellowsMode === 'free' ? s.freeLevel : clamp(((intensity - s.threshold) * s.sensitivity) / FULL_SCALE);
    const tau = Math.max(0.005, this.drive > this.env ? s.attack : s.release);
    this.env += (this.drive - this.env) * (1 - Math.exp(-dt / tau));
    if (this.env < 1e-4) this.env = 0;
    return this.env;
  }
}
