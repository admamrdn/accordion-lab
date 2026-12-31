// Strum Camera page (laptop): webcam hand tracking → strums → sent to the phone over the Link.

import '../styles.css';
import './camera.css';
import QRCode from 'qrcode';
import { HandTracker } from './HandTracker.js';
import { Link, newCode } from '../link/Link.js';
import { SettingsPanel } from '../ui/SettingsPanel.js';
import { UkuleleEngine } from '../audio/UkuleleEngine.js';
import { shapeNotes } from '../audio/ukulele.js';

const $ = (id) => document.getElementById(id);
const STORE = 'accordion-lab-camera-v1';
const DEFAULTS = {
  camDirection: 'both', // 'both' | 'down'
  camThreshold: 1.2, // screen heights per second
  camGap: 110, // ms
  camSensitivity: 1,
  camHand: 'auto', // 'auto' | 'Right' | 'Left'
  camSound: 'phone', // 'phone' | 'laptop' | 'both'
  mirror: true,
  volume: 0.8,
};
const s = (() => {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
})();
const save = () => {
  try {
    localStorage.setItem(STORE, JSON.stringify(s));
  } catch {
    /* ignore */
  }
};

const video = $('video');
const tracker = new HandTracker(video, s);
const link = new Link('camera');
const uke = new UkuleleEngine({ volume: s.volume });
let ctx = null;
let chord = { name: 'C', notes: shapeNotes([0, 0, 0, 3]) }; // until the phone tells us
const strums = []; // { dir, vel, t }

// ---------------------------------------------------------------- settings ---------

new SettingsPanel(
  $('camSettings'),
  s,
  [
    {
      section: 'Strumming',
      items: [
        { key: 'camDirection', type: 'select', label: 'Strum on', options: [['both', 'Down and up'], ['down', 'Down only']] },
        { key: 'camThreshold', type: 'range', label: 'Strum threshold', min: 0.3, max: 4, step: 0.05, fmt: (v) => `${v.toFixed(2)} screens/s`, help: 'How fast your hand must move. Raise it if it strums by itself; lower it if gentle strums are missed.' },
        { key: 'camSensitivity', type: 'range', label: 'Loudness sensitivity', min: 0.2, max: 3, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
        { key: 'camGap', type: 'range', label: 'Minimum time between strums', min: 40, max: 400, step: 5, fmt: (v) => `${v} ms` },
        { key: 'camHand', type: 'select', label: 'Strumming hand', options: [['auto', 'Auto (the hand that moves most)'], ['Right', 'Right hand'], ['Left', 'Left hand']], help: 'Pick your strumming hand if the phone hand is in view too.' },
      ],
    },
    {
      section: 'Sound & view',
      items: [
        { key: 'camSound', type: 'select', label: 'Sound plays on', options: [['phone', 'Phone'], ['laptop', 'This laptop'], ['both', 'Both']], help: 'With no phone paired, this laptop plays a C chord so you can test.' },
        { key: 'volume', type: 'range', label: 'Laptop volume', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
        { key: 'mirror', type: 'toggle', label: 'Mirror video', help: 'Like a mirror (recommended).' },
      ],
    },
  ],
  (key, value) => {
    s[key] = value;
    if (key === 'volume') uke.setVolume(value);
    if (key === 'mirror') paintMirror();
    save();
  },
);

const paintMirror = () => document.body.classList.toggle('mirrored', s.mirror);
paintMirror();

// ---------------------------------------------------------------- pairing ----------

const LINK_LABEL = { idle: 'Not paired', connecting: 'Starting…', waiting: 'Waiting for phone', connected: 'Phone connected', error: 'Pairing problem' };
const LINK_STATE = { idle: 'idle', connecting: 'listening', waiting: 'listening', connected: 'active', error: 'denied' };

link.onStatus = (status, message) => {
  $('linkChip').dataset.state = LINK_STATE[status];
  $('linkLabel').textContent = LINK_LABEL[status];
  $('pairStatus').textContent = message;
  document.body.classList.toggle('paired', status === 'connected');
  if (status !== 'connected') paintChord(false);
};

link.onMessage = (m) => {
  if (m?.t === 'chord') {
    if (m.notes?.length) chord = { name: m.name, notes: m.notes, frets: m.frets };
    paintChord(true, m.notes?.length ? m : null);
  }
};

function paintChord(fromPhone, m) {
  $('chordNow').textContent = fromPhone
    ? m ? `Phone is holding: ${m.name}${m.frets ? ` (${m.frets})` : ''}` : 'Phone: no chord held'
    : `Chord: ${chord.name} (no phone yet)`;
}

async function openRoom() {
  const code = newCode();
  $('code').textContent = code;
  const url = new URL(`./?cam=${code}#ukulele`, location.href).href;
  try {
    await QRCode.toCanvas($('qr'), url, { width: 132, margin: 1, color: { dark: '#16100d', light: '#f4e9d8' } });
  } catch {
    /* QR is a convenience; the code still works */
  }
  $('qr').title = url;
  link.host(code);
}
$('newCode').addEventListener('click', openRoom);
openRoom();

// ---------------------------------------------------------------- strums -----------

tracker.onStrum = (dir, vel, speed) => {
  const now = performance.now();
  strums.push({ dir, vel, t: now });
  if (strums.length > 24) strums.shift();
  const toPhone = s.camSound !== 'laptop';
  const sentToPhone = toPhone && link.send({ t: 'strum', dir, vel, speed });
  if (s.camSound !== 'phone' || !sentToPhone) playHere(dir, vel);
  flash(dir, vel);
  paintStrums();
};

function playHere(dir, vel) {
  if (!uke.ready) return;
  const notes = chord.notes.map((midi, i) => ({ midi, i }));
  if (dir === 'up') notes.reverse();
  const t0 = uke.ctx.currentTime + 0.004;
  const spread = (14 * (1.35 - vel)) / 1000;
  notes.forEach((n, k) => uke.pluck(`s${n.i}`, n.midi, vel * (1 - k * 0.05), t0 + k * spread, n.i));
}

function flash(dir, vel) {
  const f = $('flash');
  f.textContent = dir === 'down' ? '▼' : '▲';
  f.dataset.dir = dir;
  f.style.setProperty('--v', vel.toFixed(2));
  f.classList.remove('go');
  void f.offsetWidth; // restart the animation
  f.classList.add('go');
}

function paintStrums() {
  const last = strums[strums.length - 1];
  $('lastArrow').textContent = last ? (last.dir === 'down' ? '▼' : '▲') : '·';
  $('lastArrow').dataset.dir = last?.dir ?? '';
  // Strums per minute from the recent intervals (ignoring pauses over 1.5 s).
  const recent = strums.filter((x) => performance.now() - x.t < 6000);
  const gaps = recent.slice(1).map((x, i) => x.t - recent[i].t).filter((g) => g < 1500);
  $('spm').textContent = gaps.length >= 2 ? Math.round(60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length)) : '—';
  $('timeline').innerHTML = strums
    .slice(-16)
    .map((x) => `<span data-dir="${x.dir}" style="--v:${x.vel.toFixed(2)}">${x.dir === 'down' ? '▼' : '▲'}</span>`)
    .join('');
}

// ---------------------------------------------------------------- start ------------

$('startCam').addEventListener('click', async () => {
  const btn = $('startCam');
  btn.disabled = true;
  // Audio must start inside the click.
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    uke.init(ctx);
    uke.setVolume(s.volume);
  } catch {
    /* sound on the laptop is optional */
  }
  try {
    if (!window.isSecureContext) throw new Error('The camera needs https:// (or localhost).');
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use a camera.');
    btn.textContent = 'Allow the camera…';
    await tracker.startCamera();
    btn.textContent = 'Loading hand tracker…';
    await tracker.load();
    $('stageMsg').hidden = true;
    document.body.classList.add('running');
  } catch (err) {
    btn.disabled = false;
    btn.textContent = 'Try again';
    const denied = err?.name === 'NotAllowedError';
    $('camNote').textContent = denied
      ? 'Camera access was blocked. Allow it from the camera icon in the address bar, then try again.'
      : `Couldn't start: ${err?.message || err}`;
  }
});

// ---------------------------------------------------------------- draw loop --------

const canvas = $('overlay');
const g = canvas.getContext('2d');
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
const trail = [];
let lastHandSend = 0;

function draw(now) {
  const fresh = tracker.tick(now);
  const w = canvas.clientWidth * devicePixelRatio;
  const h = canvas.clientHeight * devicePixelRatio;
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
  g.clearRect(0, 0, w, h);

  // Map normalised video coords to the canvas, matching object-fit: cover.
  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 480;
  const sc = Math.max(w / vw, h / vh);
  const ox = (w - vw * sc) / 2;
  const oy = (h - vh * sc) / 2;
  const P = (p) => [ox + p.x * vw * sc, oy + p.y * vh * sc];

  const res = tracker.result;
  if (res) {
    res.landmarks.forEach((lm) => {
      const isActive = tracker.active?.landmarks === lm;
      g.strokeStyle = isActive ? 'rgba(240,160,75,.95)' : 'rgba(244,233,216,.35)';
      g.lineWidth = (isActive ? 3 : 2) * devicePixelRatio;
      g.beginPath();
      for (const [a, b] of BONES) {
        g.moveTo(...P(lm[a]));
        g.lineTo(...P(lm[b]));
      }
      g.stroke();
    });
  }
  const a = tracker.active;
  if (a && fresh) {
    trail.push({ ...a, t: now });
  }
  while (trail.length && now - trail[0].t > 600) trail.shift();
  trail.forEach((p, i) => {
    const [x, y] = P(p);
    g.fillStyle = `rgba(90,168,240,${(i + 1) / trail.length})`;
    g.beginPath();
    g.arc(x, y, (3 + 5 * ((i + 1) / trail.length)) * devicePixelRatio, 0, Math.PI * 2);
    g.fill();
  });

  // Hand-speed meter + a small live update to the phone (~15 Hz).
  const speed = a ? Math.abs(a.vel) : 0;
  const full = s.camThreshold * 4;
  $('handFill').style.transform = `scaleX(${Math.min(1, speed / full)})`;
  $('handFill').classList.toggle('over', speed > s.camThreshold);
  $('handTick').style.left = '25%';
  $('handVal').textContent = a ? speed.toFixed(1) : 'no hand';
  if (now - lastHandSend > 66) {
    lastHandSend = now;
    link.send({ t: 'hand', present: !!a, n: speed / s.camThreshold });
  }
  $('fps').textContent = tracker.fps ? `${Math.round(tracker.fps)} fps` : '';
  document.body.classList.toggle('no-hand', document.body.classList.contains('running') && !a);
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);

window.strumCamera = { tracker, link, s, strums };
