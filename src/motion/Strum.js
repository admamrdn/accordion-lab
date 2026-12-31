// Strum detection from the phone's vertical velocity.
//
// MotionController integrates the acceleration along gravity into a (leaky) vertical velocity.
// Moving the phone down makes that velocity negative → DOWN strum (top string G → bottom string A);
// moving it up makes it positive → UP strum (bottom string → top string).
// With strumDirection = 'down' (the default) only down-strums sound; moving back up just re-arms.
// Velocity is used instead of raw acceleration because a single stroke has an acceleration pulse in
// both directions (start + stop), but its velocity only points one way.

export class StrumDetector {
  constructor() {
    this.armed = true;
    this.lastDir = 0;
    this.lastT = -1e9;
    this.quietSince = null;
  }

  /**
   * @param {number} now ms
   * @param {number} vel vertical velocity (m/s, + = up)
   * @param {object} s settings: strumThreshold (m/s), strumGap (ms), strumDirection ('down' | 'both'), invertStrum
   * @returns {'up'|'down'|null}
   */
  update(now, vel, s) {
    const v = s.invertStrum ? -vel : vel;
    const thr = s.strumThreshold;
    const dir = Math.sign(v);
    // Re-arm once the phone has been nearly still for a moment (not just passing through zero
    // speed, which happens in the rebound of every stroke), so one stroke = one strum.
    if (Math.abs(v) < thr * 0.4) {
      this.quietSince ??= now;
      if (!this.armed && now - this.quietSince >= 80) this.armed = true;
    } else this.quietSince = null;
    if (Math.abs(v) < thr || dir === 0) return null;
    // Continuous down-up-down strumming re-arms on a direction change, but only for a clear
    // opposite stroke: the small rebound when your hand stops must not count as a strum.
    const reversal = dir === -this.lastDir && Math.abs(v) >= thr * 1.5;
    if (!this.armed && !reversal) return null;
    // This stroke is now used up, whether or not it makes a sound (no second strum later in it).
    this.armed = false;
    this.lastDir = dir;
    const name = dir > 0 ? 'up' : 'down';
    const downOnly = s.strumDirection !== 'both';
    if (downOnly && name === 'up') return null; // moving back up just resets for the next down-strum
    const gap = downOnly ? Math.max(s.strumGap, 160) : s.strumGap;
    if (now - this.lastT < gap) return null;
    this.lastT = now;
    return name;
  }
}
