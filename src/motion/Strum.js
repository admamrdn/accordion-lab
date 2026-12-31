// Strum detection from the phone's vertical velocity.
//
// MotionController integrates the acceleration along gravity into a (leaky) vertical velocity.
// Moving the phone down makes that velocity negative → DOWN strum (top string G → bottom string A);
// moving it up makes it positive → UP strum (bottom string → top string).
// Velocity is used instead of raw acceleration because a single stroke has an acceleration pulse in
// both directions (start + stop), but its velocity only points one way.

export class StrumDetector {
  constructor() {
    this.armed = true;
    this.lastDir = 0;
    this.lastT = -1e9;
  }

  /**
   * @param {number} now ms
   * @param {number} vel vertical velocity (m/s, + = up)
   * @param {object} s settings: strumThreshold (m/s), strumGap (ms), invertStrum
   * @returns {'up'|'down'|null}
   */
  update(now, vel, s) {
    const v = s.invertStrum ? -vel : vel;
    const thr = s.strumThreshold;
    const dir = Math.sign(v);
    // Re-arm once the stroke has slowed down (hysteresis), so one stroke = one strum.
    if (!this.armed && Math.abs(v) < thr * 0.4) this.armed = true;
    const reversal = !this.armed && dir === -this.lastDir; // continuous down-up-down strumming
    if (Math.abs(v) >= thr && (this.armed || reversal) && now - this.lastT >= s.strumGap) {
      this.armed = false;
      this.lastDir = dir;
      this.lastT = now;
      return dir > 0 ? 'up' : 'down';
    }
    return null;
  }
}
