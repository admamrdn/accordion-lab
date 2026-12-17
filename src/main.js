// App wiring: connects touch UI, motion controller, bellows model and audio engine.

import './styles.css';
import { AccordionEngine, REGISTERS } from './audio/AccordionEngine.js';
import { KEY_IDS, SCALES, buildScale, keyChords, makeChord, buildDrone, keyLabel, keyName, keyPc, pcName, noteName, useFlats } from './audio/music.js';
import { MotionController, PERM } from './motion/MotionController.js';
import { Bellows, fullIntensity } from './motion/Bellows.js';
import { clamp } from './motion/filters.js';
import { Keyboard } from './ui/Keyboard.js';
import { Telemetry } from './ui/Telemetry.js';
import { SettingsPanel } from './ui/SettingsPanel.js';
import { ChordEditor } from './ui/ChordEditor.js';
import { KeyPicker } from './ui/KeyPicker.js';
import { haptic, hapticsSupported } from './ui/haptics.js';
import { DEFAULTS, loadSettings, saveSettings } from './settings.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const settings = loadSettings();
const engine = new AccordionEngine(settings);
const motion = new MotionController(settings);
const bellows = new Bellows();
const sim = { slider: 0, drag: 0, space: false, shown: false };
let started = false;
let droneOn = false;
let droneNotes = [];
let saveTimer = 0;

const persist = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveSettings(settings), 250);
};

// ---------------------------------------------------------------- keys -----------

const NOTE_HINTS = [..."qwertyuiop[]asdfghjkl;'"];
const CHORD_HINTS = [...'1234567890-='];
const DRONE_HINT = 'z';
const hintMap = new Map(); // keyboard key -> item id

const keyboard = new Keyboard($('keys'), {
  onPress(item) {
    item.notes.forEach((n) => engine.noteOn(n));
    if (settings.haptics) haptic(8);
  },
  onRelease(item) {
    item.notes.forEach((n) => engine.noteOff(n));
  },
  onToggle(item) {
    if (item.id === 'drone') setDrone(!droneOn);
    if (item.action === 'edit-chords') chordEditor.open();
  },
});

function setDrone(on) {
  droneNotes.forEach((n) => engine.noteOff(n));
  droneNotes = [];
  droneOn = on;
  if (on) {
    droneNotes = buildDrone(settings.key);
    droneNotes.forEach((n) => engine.noteOn(n));
  }
  keyboard.setToggle('drone', on);
  if (settings.haptics) haptic(on ? [10, 30, 10] : 8);
}

function buildKeys() {
  hintMap.clear();
  const flats = useFlats(settings.key, settings.scale);
  let items;
  if (settings.playMode === 'notes') {
    if (droneOn) setDrone(false);
    items = buildScale(settings.key, settings.scale).map(({ midi, degree, accidental }, i) => ({
      id: `n${midi}`,
      label: pcName(midi, flats),
      sub: noteName(midi, flats),
      aria: noteName(midi, flats),
      className: [degree === 0 ? 'tonic' : '', accidental ? 'accidental' : ''].join(' '),
      hint: NOTE_HINTS[i],
      notes: [midi],
    }));
    keyboard.render(items, items.length > 13 ? 'notes many' : 'notes');
  } else {
    const custom = settings.chordSource === 'custom';
    const specs = custom ? settings.customChords : keyChords(settings.key, settings.scale);
    items = specs.map((spec, i) => {
      const c = makeChord(spec, i);
      return {
        id: c.id,
        label: c.name,
        sub: custom ? c.tones : c.roman,
        aria: `${c.name} chord`,
        className: `chord q-${c.quality}`,
        hint: CHORD_HINTS[i],
        notes: c.notes,
      };
    });
    const flats = useFlats(settings.key, settings.scale);
    items.push({
      id: 'drone',
      label: 'Drone',
      sub: `${pcName(keyPc(settings.key), flats)} bass + 5th`,
      className: 'drone',
      hint: DRONE_HINT,
      toggle: true,
      aria: 'Bass drone toggle',
    });
    items.push({
      id: 'edit',
      label: 'Edit chords',
      sub: custom ? 'my chords' : `${keyName(settings.key, settings.scale)} chords`,
      className: 'edit',
      action: 'edit-chords',
      aria: 'Edit chord buttons',
    });
    keyboard.render(items, items.length > 8 ? 'chords many' : 'chords');
    if (droneOn) {
      setDrone(true); // re-voice for a new key
    }
    keyboard.setToggle('drone', droneOn);
  }
  items.forEach((it) => it.hint && hintMap.set(it.hint, it.id));
  $('keyBtnLabel').textContent = keyName(settings.key, settings.scale);
}

// ---------------------------------------------------------------- modes ----------

function setupSegmented(el, key, onChange) {
  const buttons = [...el.querySelectorAll('button')];
  const paint = () =>
    buttons.forEach((b) => {
      const on = b.dataset.value === settings[key];
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
  buttons.forEach((b) =>
    b.addEventListener('click', () => {
      if (settings[key] === b.dataset.value) return;
      settings[key] = b.dataset.value;
      paint();
      persist();
      onChange?.();
      if (settings.haptics) haptic(6);
    }),
  );
  paint();
  return paint;
}

const paintPlayMode = setupSegmented($('playModeSeg'), 'playMode', buildKeys);
const paintBellowsMode = setupSegmented($('bellowsModeSeg'), 'bellowsMode', updateStatus);

// ---------------------------------------------------------------- settings -------

const pct = (v) => `${Math.round(v * 100)}%`;
const SCHEMA = [
  {
    section: 'Sound',
    items: [
      { key: 'volume', type: 'range', label: 'Master volume', min: 0, max: 1, step: 0.01, fmt: pct },
      { key: 'muted', type: 'toggle', label: 'Mute' },
      { key: 'register', type: 'select', label: 'Reed register', options: Object.entries(REGISTERS).map(([k, r]) => [k, r.label]) },
      { key: 'brightness', type: 'range', label: 'Brightness', min: 0, max: 1, step: 0.01, fmt: pct, help: 'How much the tone opens up when you push harder.' },
      { key: 'vibrato', type: 'range', label: 'Vibrato depth', min: 0, max: 15, step: 0.5, fmt: (v) => `${v} ¢` },
      { key: 'freeLevel', type: 'range', label: 'Free-play level', min: 0.1, max: 1, step: 0.01, fmt: pct, help: 'Constant bellows pressure used in Free-play mode.' },
    ],
  },
  {
    section: 'Keys',
    items: [
      { key: 'key', type: 'select', label: 'Key', options: KEY_IDS.map((k) => [k, keyLabel(k)]) },
      { key: 'scale', type: 'select', label: 'Scale', options: Object.entries(SCALES).map(([k, s]) => [k, s.label]), help: 'Notes mode uses the scale; Chords mode uses the key’s major or minor chords (unless you set your own).' },
    ],
  },
  {
    section: 'Bellows motion tuning',
    items: [
      { key: 'threshold', type: 'range', label: 'Movement threshold', min: 0, max: 4, step: 0.05, fmt: (v) => `${v.toFixed(2)} m/s²`, help: 'Smoothed motion below this is treated as “still” → no air. Raise it if the phone plays while resting.' },
      { key: 'sensitivity', type: 'range', label: 'Acceleration sensitivity', min: 0.2, max: 4, step: 0.05, fmt: (v) => `${v.toFixed(2)}×`, help: 'How quickly loudness rises above the threshold. 1× = full volume at threshold + 5 m/s².' },
      { key: 'smoothing', type: 'range', label: 'Smoothing (low-pass)', min: 0, max: 0.95, step: 0.01, fmt: (v) => v.toFixed(2), help: 'Higher = steadier but laggier response.' },
      { key: 'window', type: 'range', label: 'Moving-average window', min: 1, max: 20, step: 1, fmt: (v) => `${v} samples` },
      { key: 'attack', type: 'range', label: 'Air attack', min: 0.005, max: 0.3, step: 0.005, fmt: (v) => `${Math.round(v * 1000)} ms`, help: 'How fast the sound swells when you start moving.' },
      { key: 'release', type: 'range', label: 'Air release', min: 0.05, max: 2, step: 0.05, fmt: (v) => `${Math.round(v * 1000)} ms`, help: 'How long the sound takes to die away when you hold still.' },
      { key: 'rotationWeight', type: 'range', label: 'Rotation / swing weight', min: 0, max: 2, step: 0.05, fmt: (v) => v.toFixed(2), help: 'Adds gyroscope rotation (per 100 °/s) to the motion signal.' },
      { key: 'motionSource', type: 'select', label: 'Acceleration source', options: [['calibrated', 'Calibrated (raw − restAccel)'], ['linear', 'Browser linear (gravity removed)']] },
      { key: 'driftFollow', type: 'toggle', label: 'Follow baseline drift', help: 'Slowly re-centres the calibrated baseline so a new resting angle becomes silent.' },
      { key: 'driftTau', type: 'range', label: 'Drift follow time', min: 0.5, max: 15, step: 0.5, fmt: (v) => `${v} s` },
    ],
  },
  {
    section: 'Feedback',
    items: [{ key: 'haptics', type: 'toggle', label: 'Haptic feedback', help: hapticsSupported ? 'Short vibration on key presses.' : 'Not supported by this browser (e.g. iOS Safari).' }],
  },
];

function applySetting(key) {
  switch (key) {
    case 'volume': engine.setVolume(settings.volume); break;
    case 'muted': engine.setMuted(settings.muted); paintMute(); break;
    case 'brightness': engine.setBrightness(settings.brightness); break;
    case 'vibrato': engine.setVibrato(settings.vibrato); break;
    case 'register': engine.setRegister(settings.register); break;
    case 'key': case 'scale': buildKeys(); break;
    case 'window': case 'smoothing': motion.updateFilters(); break;
    case 'playMode': paintPlayMode(); buildKeys(); break;
    case 'bellowsMode': paintBellowsMode(); break;
  }
  updateStatus();
}

const panel = new SettingsPanel($('settingsBody'), settings, SCHEMA, (key, value) => {
  settings[key] = value;
  applySetting(key);
  persist();
});

const keyPicker = new KeyPicker($('keyDialog'), settings, (key) => {
  applySetting(key);
  panel.sync(key);
  persist();
});
const chordEditor = new ChordEditor($('chordDialog'), settings, () => {
  buildKeys();
  persist();
});
$('keyBtn').addEventListener('click', () => keyPicker.open());

for (const d of ['settingsDialog', 'keyDialog', 'chordDialog']) {
  $(d).addEventListener('click', (e) => {
    if (e.target === $(d)) $(d).close(); // tap backdrop to close
  });
}

$('settingsBtn').addEventListener('click', () => $('settingsDialog').showModal());
$('resetBtn').addEventListener('click', () => {
  const { playMode, bellowsMode, customChords, chordSource } = settings;
  Object.assign(settings, DEFAULTS, { playMode, bellowsMode, customChords, chordSource }); // keep the user's chords
  Object.keys(DEFAULTS).forEach(applySetting);
  panel.syncAll();
  persist();
  toast('Settings reset to defaults');
});

function paintMute() {
  $('muteBtn').setAttribute('aria-pressed', String(settings.muted));
  $('muteBtn').classList.toggle('muted', settings.muted);
}
function toggleMute() {
  settings.muted = !settings.muted;
  applySetting('muted');
  panel.sync('muted');
  persist();
}
$('muteBtn').addEventListener('click', toggleMute);

// ---------------------------------------------------------------- start / permissions

$('startBtn').addEventListener('click', async () => {
  // Both calls must happen synchronously inside the tap for iOS.
  const perm = motion.requestPermission();
  try {
    engine.init();
  } catch (err) {
    toast(err.message, 6000);
  }
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iOS 17+: ignore the silent switch
  } catch {
    /* ignore */
  }
  started = true;
  engine.setVolume(settings.volume);
  engine.setMuted(settings.muted);
  $('startOverlay').hidden = true;
  requestWakeLock();
  await perm;
  updateStatus();
});

let wakeLock = null;
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    wakeLock = null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (started) {
      engine.init(); // resume a suspended context
      requestWakeLock();
    }
  } else {
    keyboard.releaseAll();
  }
});
window.addEventListener('pagehide', () => saveSettings(settings)); // don't lose the last change
window.addEventListener('blur', () => {
  keyboard.releaseAll();
  sim.space = false;
});

const SENSOR_LABELS = {
  [PERM.IDLE]: 'Sensors off',
  [PERM.REQUESTING]: 'Requesting…',
  [PERM.LISTENING]: 'Waiting…',
  [PERM.ACTIVE]: 'Motion live',
  [PERM.DENIED]: 'Blocked',
  [PERM.UNAVAILABLE]: 'No sensors',
  [PERM.INSECURE]: 'Needs HTTPS',
  [PERM.NO_DATA]: 'No data',
};
const SENSOR_HINTS = {
  [PERM.REQUESTING]: 'Waiting for motion permission…',
  [PERM.LISTENING]: 'Waiting for sensor data…',
  [PERM.DENIED]: 'Motion access blocked (tap the chip for help).',
  [PERM.UNAVAILABLE]: 'No motion sensors in this browser.',
  [PERM.INSECURE]: 'Sensors need HTTPS (tap the chip for help).',
  [PERM.NO_DATA]: 'No motion data (desktop?).',
};
const CALIB_LABELS = { uncalibrated: 'Uncalibrated', calibrating: 'Calibrating…', calibrated: 'Calibrated' };
// Compact labels for narrow phones (the top bar also holds the key button).
const SENSOR_SHORT = { idle: 'Off', requesting: 'Asking', listening: 'Wait', active: 'Live', denied: 'Blocked', unavailable: 'None', insecure: 'HTTPS', 'no-data': 'No data' };
const CALIB_SHORT = { uncalibrated: 'Not cal.', calibrating: 'Cal…', calibrated: 'Cal ✓' };

function updateStatus() {
  const chip = $('sensorChip');
  chip.dataset.state = motion.permission;
  chip.querySelector('.chip-label').textContent = SENSOR_LABELS[motion.permission];
  chip.querySelector('.chip-short').textContent = SENSOR_SHORT[motion.permission];
  const cchip = $('calibChip');
  cchip.dataset.state = motion.calibration;
  cchip.querySelector('.chip-label').textContent = CALIB_LABELS[motion.calibration];
  cchip.querySelector('.chip-short').textContent = CALIB_SHORT[motion.calibration];
  $('calibBtn').textContent = motion.calibrated ? 'Re-calibrate' : 'Calibrate';
  $('calibBtn').classList.toggle('primary', !motion.calibrated || !motion.active);

  // Show the simulator automatically whenever real motion data is not available.
  const autoSim = started && !motion.active && motion.permission !== PERM.REQUESTING && motion.permission !== PERM.LISTENING;
  setSimVisible(sim.forced ?? autoSim);

  let msg;
  if (!started) msg = 'Tap Start to begin.';
  else if (settings.bellowsMode === 'free') msg = 'Free-play: held keys sound continuously at the Free-play level (Settings).';
  else if (!motion.active) msg = `${SENSOR_HINTS[motion.permission] ?? motion.message} Motion mode is driven by the simulator for now.`;
  else if (!motion.calibrated) msg = 'Hold the phone in your starting position and tap Calibrate. (Auto-baseline is used until then.)';
  else msg = 'Hold a key and push / pull the phone like bellows.';
  $('statusLine').textContent = msg;
}
motion.onChange = updateStatus;

$('sensorChip').addEventListener('click', () => {
  toast(motion.message, 5000);
  if (started && [PERM.IDLE, PERM.DENIED, PERM.NO_DATA].includes(motion.permission)) {
    motion.requestPermission().then(updateStatus); // retry from this tap
  }
});

// ---------------------------------------------------------------- calibration -----

let calibCancelled = false;

async function runCalibration() {
  if (!started) return;
  if (!motion.active) {
    toast('Calibration needs live motion data. On a laptop, use the simulator instead.', 4500);
    return;
  }
  const ov = $('calibOverlay');
  const title = $('calibTitle');
  const text = $('calibText');
  const count = $('calibCount');
  const bar = $('calibProgress');
  calibCancelled = false;
  ov.hidden = false;
  ov.dataset.phase = 'countdown';
  $('calibRetry').hidden = true;
  keyboard.releaseAll();
  title.textContent = 'Get into position';
  text.textContent = 'Hold the phone where you start playing — like gripping the accordion’s side.';
  bar.style.transition = 'none';
  bar.style.width = '0%';

  for (let n = 3; n > 0; n--) {
    count.textContent = n;
    if (settings.haptics) haptic(15);
    await sleep(800);
    if (calibCancelled) return;
  }

  ov.dataset.phase = 'capture';
  title.textContent = 'Hold still…';
  text.textContent = 'Capturing your resting position.';
  count.textContent = '●';
  motion.startCapture();
  requestAnimationFrame(() => {
    bar.style.transition = 'width 1.2s linear';
    bar.style.width = '100%';
  });
  await sleep(1200);
  if (calibCancelled) return;

  const r = motion.finishCapture();
  if (r.ok) {
    ov.dataset.phase = 'done';
    title.textContent = 'Calibrated ✓';
    text.textContent = `Baseline captured from ${r.samples} samples (jitter ${r.std.toFixed(2)} m/s²).`;
    count.textContent = '✓';
    if (settings.haptics) haptic([20, 40, 20]);
    await sleep(900);
    ov.hidden = true;
  } else {
    ov.dataset.phase = 'error';
    title.textContent = r.reason === 'moving' ? 'Too much movement' : 'No sensor data';
    text.textContent =
      r.reason === 'moving'
        ? `The phone moved during capture (jitter ${r.std.toFixed(2)} m/s²). Brace your arms and try again.`
        : 'No motion samples arrived during capture. Check sensor permission.';
    count.textContent = '!';
    $('calibRetry').hidden = false;
    if (settings.haptics) haptic([60, 40, 60]);
  }
  updateStatus();
}

$('calibBtn').addEventListener('click', runCalibration);
$('calibChip').addEventListener('click', runCalibration);
$('calibRetry').addEventListener('click', runCalibration);
$('calibCancel').addEventListener('click', () => {
  calibCancelled = true;
  if (motion.calibration === 'calibrating') motion.cancelCapture();
  $('calibOverlay').hidden = true;
  updateStatus();
});

// ---------------------------------------------------------------- simulator -------

function setSimVisible(v) {
  sim.shown = v;
  $('simPanel').hidden = !v;
  $('simToggle').setAttribute('aria-pressed', String(v));
}
$('simToggle').addEventListener('click', () => {
  sim.forced = !sim.shown;
  setSimVisible(sim.forced);
});
$('simSlider').addEventListener('input', (e) => (sim.slider = parseFloat(e.target.value)));

{
  const pad = $('dragPad');
  let last = null;
  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    pad.setPointerCapture(e.pointerId);
    last = { x: e.clientX, y: e.clientY, t: performance.now() };
  });
  pad.addEventListener('pointermove', (e) => {
    if (!last) return;
    const now = performance.now();
    const dt = Math.max(1, now - last.t) / 1000;
    const speed = Math.hypot(e.clientX - last.x, e.clientY - last.y) / dt; // px/s
    sim.drag = Math.max(sim.drag, clamp(speed / 1500));
    last = { x: e.clientX, y: e.clientY, t: now };
  });
  const end = () => (last = null);
  pad.addEventListener('pointerup', end);
  pad.addEventListener('pointercancel', end);
}

// ---------------------------------------------------------------- computer keyboard

const kbdHeld = new Map(); // key -> item id
const isTyping = (e) => e.target.closest?.('input, select, textarea') || document.querySelector('dialog[open]');

window.addEventListener('keydown', (e) => {
  if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (e.code === 'Space') {
    e.preventDefault();
    sim.space = true;
    return;
  }
  if (e.repeat) return;
  if (k === 'm') return toggleMute();
  if (k === 'c') return runCalibration();
  if (k === 'n') return document.querySelector(`#playModeSeg [data-value="${settings.playMode === 'notes' ? 'chords' : 'notes'}"]`).click();
  if (k === 'b') return document.querySelector(`#bellowsModeSeg [data-value="${settings.bellowsMode === 'motion' ? 'free' : 'motion'}"]`).click();
  const id = hintMap.get(k);
  if (!id || !started) return;
  e.preventDefault();
  if (id === 'drone') return setDrone(!droneOn);
  kbdHeld.set(k, id);
  keyboard.press(id);
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') sim.space = false;
  const k = e.key.toLowerCase();
  const id = kbdHeld.get(k);
  if (id) {
    kbdHeld.delete(k);
    keyboard.release(id);
  }
});

// ---------------------------------------------------------------- toast -----------

let toastTimer = 0;
function toast(msg, ms = 3000) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------------------------------------------------------------- main loop -------

const telemetry = new Telemetry($('telemetry'), $('teleGrid'), $('spark'));
const fmt = (v, d = 2) => (v == null || Number.isNaN(v) ? '—' : v.toFixed(d));
const fmtVec = (v) => (v ? `${fmt(v.x, 1)}, ${fmt(v.y, 1)}, ${fmt(v.z, 1)}` : '—');
const els = {
  motionFill: $('motionFill'),
  tick: $('thresholdTick'),
  motionVal: $('motionVal'),
  airFill: $('airFill'),
  airVal: $('airVal'),
  padGlow: $('padGlow'),
  app: $('app'),
};

let lastT = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  const full = fullIntensity(settings);

  // Simulated intensity (desktop fallback), in the same m/s² units as the sensor path.
  sim.drag *= Math.exp(-dt / 0.25);
  const simNorm = sim.shown ? Math.max(sim.slider, sim.drag, sim.space ? 0.7 : 0) : 0;
  const simIntensity = simNorm * full;
  const sensorIntensity = motion.active ? motion.intensity : 0;
  const intensity = Math.max(sensorIntensity, simIntensity);

  const gain = bellows.update(dt, settings, intensity);
  engine.setExpression(gain);

  // Meters
  const motionN = clamp(intensity / full);
  els.motionFill.style.transform = `scaleX(${motionN})`;
  els.tick.style.left = `${(settings.threshold / full) * 100}%`;
  els.motionVal.textContent = intensity.toFixed(2);
  els.motionFill.classList.toggle('over', settings.bellowsMode === 'motion' && intensity > settings.threshold);
  els.airFill.style.transform = `scaleX(${gain})`;
  els.airVal.textContent = `${Math.round(gain * 100)}%`;
  els.padGlow.style.opacity = sim.drag.toFixed(3);
  els.app.style.setProperty('--air', gain.toFixed(3));
  els.app.classList.toggle('sounding', gain > 0.02 && engine.voices.size > 0);

  telemetry.plot(motionN, settings.threshold / full, gain);
  const od = motion.orientDelta;
  telemetry.update(now, [
    ['Permission', motion.permission, motion.active ? 'good' : motion.permission === PERM.DENIED || motion.permission === PERM.INSECURE ? 'bad' : 'warn'],
    ['Calibration', motion.calibration, motion.calibrated ? 'good' : 'warn'],
    ['Event rate', motion.active ? `${fmt(motion.eventRate, 0)} Hz` : '—'],
    ['Raw accel+g', `${fmtVec(motion.active ? motion.raw : null)}`],
    ['|raw|', motion.active ? `${fmt(motion.rawMag)} m/s²` : '—'],
    ['restAccel', fmtVec(motion.rest)],
    ['|Δ| calibrated', motion.active ? `${fmt(motion.deltaMag)} m/s²` : '—'],
    ['|linear| (browser)', motion.linearMag != null ? `${fmt(motion.linearMag)} m/s²` : 'n/a'],
    ['Rotation rate', motion.active ? `${fmt(motion.rotMag, 0)} °/s` : '—'],
    ['Pitch / roll Δ', od ? `${fmt(od.pitch, 1)}° / ${fmt(od.roll, 1)}°` : '—'],
    ['Sensor intensity', `${fmt(sensorIntensity)} m/s²`],
    ['Sim intensity', sim.shown ? `${fmt(simIntensity)} m/s²` : 'off'],
    ['Threshold', `${fmt(settings.threshold)} m/s²`],
    ['Drive → gain', `${fmt(bellows.drive)} → ${fmt(gain)}`, gain > 0.02 ? 'good' : ''],
    ['Bellows gain node', fmt(engine.bellowsGain, 3)],
    ['Output level', engine.ready ? `${fmt(Math.max(-99, engine.levelDb()), 1)} dBFS` : '—'],
    ['Active notes', engine.activeNotes().map((m) => noteName(m, useFlats(settings.key, settings.scale))).join(' ') || '—'],
    ['Keys held', keyboard.activeLabels().join(' ') + (droneOn ? ' +drone' : '') || '—'],
    ['Modes', `${settings.playMode} · ${settings.bellowsMode}`],
    ['Audio', engine.state],
  ]);

  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- boot ------------

if (!window.isSecureContext) {
  $('startNote').textContent = 'Heads-up: this page is not on HTTPS, so phone motion sensors will be blocked. Sound and the simulator still work.';
}
paintMute();
buildKeys();
updateStatus();
requestAnimationFrame(frame);

// Handy for debugging from the console.
window.accordionLab = { engine, motion, bellows, settings, sim };
