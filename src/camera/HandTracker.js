// Webcam hand tracking (MediaPipe Hand Landmarker) → vertical hand speed → strums.
//
// For each video frame we take the palm centre (mean of wrist + the four knuckles), smooth it,
// and differentiate it into a vertical speed in "screen heights per second" (+ = hand moving up).
// That speed feeds the same StrumDetector the phone's motion sensors use, so the down / up,
// one-stroke-one-strum and minimum-gap rules are identical.

import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { StrumDetector } from '../motion/Strum.js';

const BASE = new URL('./mediapipe/', document.baseURI).href;
const CDN_WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const CDN_MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const PALM = [0, 5, 9, 13, 17]; // wrist + knuckles: steadier than a fingertip

async function exists(url) {
  try {
    const r = await fetch(url, { method: 'HEAD' });
    return r.ok;
  } catch {
    return false;
  }
}

export class HandTracker {
  constructor(video, settings) {
    this.video = video;
    this.s = settings;
    this.landmarker = null;
    this.hands = new Map(); // 'Left' | 'Right' -> state
    this.active = null; // the strumming hand being followed
    this.detector = new StrumDetector();
    this.onStrum = null; // (dir, velocity, speed) => void
    this.result = null;
    this.fps = 0;
    this._lastVideoTime = -1;
    this._frames = 0;
    this._fpsT = performance.now();
  }

  async load(onProgress) {
    onProgress?.('Loading hand tracker…');
    const localWasm = await exists(`${BASE}vision_wasm_internal.wasm`);
    const fileset = await FilesetResolver.forVisionTasks(localWasm ? BASE.replace(/\/$/, '') : CDN_WASM);
    const model = (await exists(`${BASE}hand_landmarker.task`)) ? `${BASE}hand_landmarker.task` : CDN_MODEL;
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: model, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    try {
      this.landmarker = await HandLandmarker.createFromOptions(fileset, opts('GPU'));
    } catch {
      this.landmarker = await HandLandmarker.createFromOptions(fileset, opts('CPU'));
    }
  }

  async startCamera() {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 }, facingMode: 'user' },
      audio: false,
    });
    this.video.srcObject = stream;
    await this.video.play();
  }

  stopCamera() {
    this.video.srcObject?.getTracks().forEach((t) => t.stop());
    this.video.srcObject = null;
  }

  /** Call every animation frame. Returns true when a new video frame was processed. */
  tick(now) {
    const v = this.video;
    if (!this.landmarker || v.readyState < 2 || v.currentTime === this._lastVideoTime) return false;
    this._lastVideoTime = v.currentTime;
    this.result = this.landmarker.detectForVideo(v, now);
    this._frames++;
    if (now - this._fpsT >= 1000) {
      this.fps = (this._frames * 1000) / (now - this._fpsT);
      this._frames = 0;
      this._fpsT = now;
    }
    this._update(now);
    return true;
  }

  _update(now) {
    const r = this.result;
    const seen = new Set();
    r.landmarks.forEach((lm, i) => {
      const label = r.handedness[i]?.[0]?.categoryName ?? (i ? 'Left' : 'Right');
      if (seen.has(label)) return;
      seen.add(label);
      const y = PALM.reduce((a, k) => a + lm[k].y, 0) / PALM.length;
      const x = PALM.reduce((a, k) => a + lm[k].x, 0) / PALM.length;
      let h = this.hands.get(label);
      if (!h || now - h.t > 250) h = { y, x, sy: y, vel: 0, energy: 0, t: now };
      const dt = Math.max(1, now - h.t) / 1000;
      const sy = h.sy * 0.35 + y * 0.65; // light smoothing of the position
      const vel = -(sy - h.sy) / dt; // screen heights / s, + = up
      h.vel = h.vel * 0.3 + vel * 0.7;
      h.energy = h.energy * Math.exp(-dt / 0.6) + Math.abs(h.vel) * dt;
      Object.assign(h, { x, y, sy, t: now, landmarks: lm });
      this.hands.set(label, h);
    });
    for (const [label, h] of this.hands) if (!seen.has(label) && now - h.t > 250) this.hands.delete(label);

    // Which hand strums: a fixed one, or (auto) whichever has been moving most.
    const want = this.s.camHand;
    let active = null;
    if (want === 'Left' || want === 'Right') active = this.hands.get(want) ?? null;
    else for (const h of this.hands.values()) if (!active || h.energy > active.energy) active = h;
    this.active = active && seen.size ? active : null;
    if (!this.active) return;

    const cfg = {
      strumThreshold: this.s.camThreshold,
      strumGap: this.s.camGap,
      strumDirection: this.s.camDirection,
      invertStrum: false,
    };
    const dir = this.detector.update(now, this.active.vel, cfg);
    if (dir) {
      const speed = Math.abs(this.active.vel);
      const velocity = Math.min(1, Math.max(0.2, 0.45 + ((speed - cfg.strumThreshold) / (cfg.strumThreshold * 2.5)) * 0.55 * this.s.camSensitivity));
      this.onStrum?.(dir, velocity, speed);
    }
  }
}
