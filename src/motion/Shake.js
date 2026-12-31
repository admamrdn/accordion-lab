// Shake detection for the shaker. A real shaker sounds when the beads hit the end of the shell,
// which is when the shaker stops or reverses: that is a peak in the phone's acceleration.
// So: whenever |acceleration| rises above the threshold we wait for its peak (the hardest point
// of the stop), fire one hit there with a velocity from the peak size, then wait for the
// acceleration to drop again before the next hit. Shaking back and forth gives two hits per
// cycle (one at each end), like a real shaker.

export class ShakeDetector {
  constructor() {
    this.reset();
  }

  reset() {
    this.armed = true;
    this.peak = 0;
    this.peakT = 0;
    this.rising = false;
    this.lastT = -1e9;
    this.lastPeak = 0;
  }

  /**
   * @param {number} now ms
   * @param {number} a |acceleration| without gravity, m/s²
   * @param {object} s settings: shakeThreshold (m/s²), shakeGap (ms), shakeSensitivity
   * @returns {number|null} hit velocity 0..1, or null
   */
  update(now, a, s) {
    const thr = s.shakeThreshold;
    if (!this.armed) {
      // Re-arm once the acceleration has fallen well below the last hit (mid-stroke, between
      // two stops). Relative to the peak, so fast hard shaking that never gets near zero still works.
      if (a < Math.max(thr * 0.55, this.lastPeak * 0.4)) this.armed = true;
      return null;
    }
    if (!this.rising) {
      if (a >= thr && now - this.lastT >= s.shakeGap) {
        this.rising = true;
        this.peak = a;
        this.peakT = now;
      }
      return null;
    }
    // Rising: keep following the peak; fire as soon as it turns down (or after 45 ms at most).
    if (a > this.peak && now - this.peakT < 45) {
      this.peak = a;
      return null;
    }
    this.rising = false;
    this.armed = false;
    this.lastT = now;
    this.lastPeak = this.peak;
    const over = (this.peak - thr) / (thr * 5);
    return Math.min(1, Math.max(0.15, 0.4 + over * 0.6 * s.shakeSensitivity));
  }
}
