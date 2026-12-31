// Copies the MediaPipe hand-tracking runtime into public/ so the site hosts it itself
// (no dependence on a CDN during class), and downloads the hand model once.
// Runs automatically after `npm install`. Failing to download the model is not fatal:
// the camera page then loads it from Google's official URL instead.
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'mediapipe');
mkdirSync(out, { recursive: true });

const wasmDir = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  copyFileSync(join(wasmDir, f), join(out, f));
}
console.log('mediapipe: runtime copied to public/mediapipe');

const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const model = join(out, 'hand_landmarker.task');
if (existsSync(model) && statSync(model).size > 1e6) {
  console.log('mediapipe: hand model already present');
} else {
  try {
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    writeFileSync(model, Buffer.from(await res.arrayBuffer()));
    console.log('mediapipe: hand model downloaded');
  } catch (err) {
    console.warn(`mediapipe: could not download the hand model (${err.message}); the camera page will load it from Google instead.`);
  }
}
