// Small signal-processing helpers for sensor smoothing.

export const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const vlen = (v) => Math.hypot(v.x, v.y, v.z);
export const vsub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/** Simple moving average over the last N samples (removes spiky single-sample jitter). */
export class MovingAverage {
  constructor(n = 5) {
    this.setSize(n);
  }
  setSize(n) {
    this.n = Math.max(1, Math.round(n));
    this.buf = [];
    this.sum = 0;
  }
  push(x) {
    this.buf.push(x);
    this.sum += x;
    while (this.buf.length > this.n) this.sum -= this.buf.shift();
    return this.sum / this.buf.length;
  }
  reset() {
    this.buf = [];
    this.sum = 0;
  }
}

/** One-pole low-pass / exponential moving average. a = 0 (no smoothing) … 0.98 (very smooth). */
export class LowPass {
  constructor(a = 0.6) {
    this.a = a;
    this.y = null;
  }
  push(x) {
    this.y = this.y == null ? x : this.y * this.a + x * (1 - this.a);
    return this.y;
  }
  reset() {
    this.y = null;
  }
}
