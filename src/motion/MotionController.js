// Sensor access, permission handling, calibration and motion-intensity estimation.
//
// Pipeline per devicemotion event (~60 Hz):
//   accelerationIncludingGravity (raw, m/s²)
//     − baseline (restAccel from calibration, slowly drift-tracked; or an automatic gravity
//       estimate while uncalibrated)                                  -> |Δ| calibrated delta
//   [or the browser's own gravity-free `acceleration` if motionSource = 'linear']
//   + rotationWeight × |rotationRate| / 100   (swinging the phone also counts as bellows work)
//     -> moving average (window N) -> one-pole low-pass (smoothing)   -> intensity (m/s²)

import { MovingAverage, LowPass, vlen, vsub } from './filters.js';

export const PERM = {
  IDLE: 'idle',
  REQUESTING: 'requesting',
  LISTENING: 'listening',
  ACTIVE: 'active',
  DENIED: 'denied',
  UNAVAILABLE: 'unavailable',
  INSECURE: 'insecure',
  NO_DATA: 'no-data',
};

const CALIB_MAX_STD = 0.8; // m/s² – more jitter than this during capture = "you moved"
const NO_DATA_TIMEOUT = 2500;

export class MotionController {
  constructor(settings) {
    this.settings = settings;
    this.permission = PERM.IDLE;
    this.message = 'Tap Start to enable motion sensors.';
    this.calibration = 'uncalibrated'; // 'uncalibrated' | 'calibrating' | 'calibrated'
    this.rest = null; // calibrated resting acceleration-including-gravity vector
    this.restOrient = null; // { beta, gamma }
    this.gravityEst = null; // automatic baseline when uncalibrated
    this.raw = { x: 0, y: 0, z: 0 };
    this.rawMag = 0;
    this.delta = { x: 0, y: 0, z: 0 };
    this.deltaMag = 0;
    this.linearMag = null;
    this.rotMag = 0;
    this.combined = 0;
    this.intensity = 0;
    this.vertAccel = 0; // acceleration along gravity, m/s² (+ = up)
    this.vertVel = 0; // leaky-integrated vertical velocity, m/s (+ = up)
    this.onSample = null; // called after every sensor sample (strum detection)
    this.orient = { alpha: null, beta: null, gamma: null };
    this.eventRate = 0;
    this.onChange = null;
    this._gotData = false;
    this._count = 0;
    this._rateT = performance.now();
    this._lastT = null;
    this._capture = null;
    this._ma = new MovingAverage(settings.window);
    this._lp = new LowPass(settings.smoothing);
    this._vlp = new LowPass(0.35);
    this._onMotion = this._onMotion.bind(this);
    this._onOrient = this._onOrient.bind(this);
  }

  get active() {
    return this.permission === PERM.ACTIVE;
  }

  get calibrated() {
    return this.calibration === 'calibrated';
  }

  /** Pitch/roll in degrees relative to the calibrated pose (null if unknown). */
  get orientDelta() {
    const o = this.orient;
    if (o.beta == null) return null;
    const base = this.restOrient ?? { beta: 0, gamma: 0 };
    return { pitch: o.beta - base.beta, roll: o.gamma - base.gamma };
  }

  _set(permission, message) {
    this.permission = permission;
    this.message = message;
    this.onChange?.();
  }

  /**
   * Call synchronously inside a click/tap handler. On iOS 13+ Safari, requestPermission()
   * only works when invoked directly from a user gesture, so both requests are started
   * before any `await`.
   */
  requestPermission() {
    if (!window.isSecureContext) {
      this._set(PERM.INSECURE, 'Motion sensors need a secure page (https:// or localhost). Run `npm run dev` and open the https:// address.');
      return Promise.resolve(this.permission);
    }
    if (typeof window.DeviceMotionEvent === 'undefined') {
      this._set(PERM.UNAVAILABLE, 'This browser has no motion-sensor API. Use the bellows simulator.');
      return Promise.resolve(this.permission);
    }
    if (this.permission === PERM.ACTIVE || this.permission === PERM.LISTENING) return Promise.resolve(this.permission);

    this._set(PERM.REQUESTING, 'Requesting motion-sensor permission…');
    const needsMotion = typeof DeviceMotionEvent.requestPermission === 'function';
    const needsOrient =
      typeof window.DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function';
    const motionReq = needsMotion ? DeviceMotionEvent.requestPermission() : Promise.resolve('granted');
    const orientReq = needsOrient ? DeviceOrientationEvent.requestPermission().catch(() => 'denied') : Promise.resolve('granted');

    return Promise.all([motionReq, orientReq])
      .then(([m]) => {
        if (m !== 'granted') {
          this._set(PERM.DENIED, 'Motion access was denied. iOS: close the tab, reopen the page and tap “Allow” (or clear it in Settings › Apps › Safari › Advanced › Website Data). Android/Chrome: Site settings › Motion sensors › Allow.');
        } else {
          this._attach();
        }
        return this.permission;
      })
      .catch((err) => {
        this._set(PERM.DENIED, `Motion permission failed: ${err?.message || err}. Make sure you tapped the button directly.`);
        return this.permission;
      });
  }

  _attach() {
    window.addEventListener('devicemotion', this._onMotion);
    window.addEventListener('deviceorientation', this._onOrient);
    this._set(PERM.LISTENING, 'Waiting for sensor data…');
    setTimeout(() => {
      if (!this._gotData) {
        this._set(PERM.NO_DATA, 'No motion data received (desktop browser or sensors disabled). Use the bellows simulator, or open this page on a phone.');
      }
    }, NO_DATA_TIMEOUT);
  }

  updateFilters() {
    this._ma.setSize(this.settings.window);
    this._lp.a = this.settings.smoothing;
  }

  _onOrient(e) {
    if (e.beta == null) return;
    this.orient = { alpha: e.alpha, beta: e.beta, gamma: e.gamma };
    this._capture?.orient.push({ beta: e.beta, gamma: e.gamma });
  }

  _onMotion(e) {
    const g = e.accelerationIncludingGravity;
    if (!g || g.x == null) return;
    const now = performance.now();
    const dt = this._lastT == null ? 1 / 60 : Math.min(0.2, (now - this._lastT) / 1000);
    this._lastT = now;

    if (!this._gotData) {
      this._gotData = true;
      this._set(PERM.ACTIVE, 'Motion sensors live.');
    }
    this._count++;
    if (now - this._rateT >= 1000) {
      this.eventRate = (this._count * 1000) / (now - this._rateT);
      this._count = 0;
      this._rateT = now;
    }

    const s = this.settings;
    const raw = { x: g.x, y: g.y, z: g.z };
    this.raw = raw;
    this.rawMag = vlen(raw);
    this._capture?.acc.push(raw);

    // Baseline: calibrated rest vector (optionally drift-tracked) or automatic gravity estimate.
    let base;
    if (this.calibrated && this.rest) {
      if (s.driftFollow) {
        const k = 1 - Math.exp(-dt / Math.max(0.5, s.driftTau));
        this.rest = {
          x: this.rest.x + (raw.x - this.rest.x) * k,
          y: this.rest.y + (raw.y - this.rest.y) * k,
          z: this.rest.z + (raw.z - this.rest.z) * k,
        };
      }
      base = this.rest;
    } else {
      if (!this.gravityEst) this.gravityEst = { ...raw };
      const k = 1 - Math.exp(-dt / 0.5);
      this.gravityEst = {
        x: this.gravityEst.x + (raw.x - this.gravityEst.x) * k,
        y: this.gravityEst.y + (raw.y - this.gravityEst.y) * k,
        z: this.gravityEst.z + (raw.z - this.gravityEst.z) * k,
      };
      base = this.gravityEst;
    }
    this.delta = vsub(raw, base);
    this.deltaMag = vlen(this.delta);

    const a = e.acceleration;
    this.linearMag = a && a.x != null ? vlen(a) : null;
    const r = e.rotationRate;
    this.rotMag = r && r.alpha != null ? Math.hypot(r.alpha, r.beta, r.gamma) : 0;

    const accel = s.motionSource === 'linear' && this.linearMag != null ? this.linearMag : this.deltaMag;
    this.combined = accel + (s.rotationWeight * this.rotMag) / 100;
    this.intensity = this._lp.push(this._ma.push(this.combined));

    // Vertical acceleration → strum velocity.
    // Best: the browser's gravity-free acceleration projected on the live gravity direction
    // (accIncludingGravity − acceleration), which stays correct when the wrist tilts mid-strum.
    // Fallback: the calibrated delta projected on the baseline direction.
    let vert;
    if (a && a.x != null) {
      const gv = { x: raw.x - a.x, y: raw.y - a.y, z: raw.z - a.z };
      const gl = Math.hypot(gv.x, gv.y, gv.z) || 1;
      vert = (a.x * gv.x + a.y * gv.y + a.z * gv.z) / gl;
    } else {
      const gl = Math.hypot(base.x, base.y, base.z) || 1;
      vert = (this.delta.x * base.x + this.delta.y * base.y + this.delta.z * base.z) / gl;
    }
    this.vertAccel = this._vlp.push(vert);
    // Integrate with almost no leak during a stroke (no false swing back after it stops), and
    // reset quickly once the phone is still, so drift can't build up between strokes.
    this._stillT = Math.abs(this.vertAccel) < 0.8 ? (this._stillT ?? 0) + dt : 0;
    const tau = this._stillT > 0.06 ? 0.05 : a && a.x != null ? 1.0 : 0.6;
    this.vertVel = this.vertVel * Math.exp(-dt / tau) + this.vertAccel * dt;
    this.onSample?.(now);
  }

  // ---- Calibration -------------------------------------------------------------------

  startCapture() {
    this._capture = { acc: [], orient: [] };
    this._prevCalibration = this.calibration;
    this.calibration = 'calibrating';
    this.onChange?.();
  }

  cancelCapture() {
    this._capture = null;
    this.calibration = this._prevCalibration ?? 'uncalibrated';
    this.onChange?.();
  }

  /** Average the captured samples into restAccel. Returns { ok, reason?, std, samples }. */
  finishCapture() {
    const c = this._capture;
    this._capture = null;
    const restore = () => {
      this.calibration = this._prevCalibration ?? 'uncalibrated';
      this.onChange?.();
    };
    if (!c || c.acc.length < 5) {
      restore();
      return { ok: false, reason: 'no-data', samples: c?.acc.length ?? 0 };
    }
    const n = c.acc.length;
    const mean = c.acc.reduce((m, v) => ({ x: m.x + v.x / n, y: m.y + v.y / n, z: m.z + v.z / n }), { x: 0, y: 0, z: 0 });
    const std = Math.sqrt(c.acc.reduce((sum, v) => sum + vlen(vsub(v, mean)) ** 2, 0) / n);
    if (std > CALIB_MAX_STD) {
      restore();
      return { ok: false, reason: 'moving', std, samples: n };
    }
    this.rest = mean;
    if (c.orient.length) {
      const m = c.orient.length;
      this.restOrient = c.orient.reduce((o, v) => ({ beta: o.beta + v.beta / m, gamma: o.gamma + v.gamma / m }), { beta: 0, gamma: 0 });
    }
    this.calibration = 'calibrated';
    this._ma.reset();
    this._lp.reset();
    this._vlp.reset();
    this.intensity = 0;
    this.vertVel = 0;
    this.onChange?.();
    return { ok: true, std, samples: n, rest: mean };
  }
}
