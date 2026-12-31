// App wiring: connects touch UI, motion controller, bellows / strum models and the two instrument engines.

import './styles.css';
import { AccordionEngine, REGISTERS } from './audio/AccordionEngine.js';
import { UkuleleEngine } from './audio/UkuleleEngine.js';
import { ShakerEngine, SHAKER_SOUNDS } from './audio/ShakerEngine.js';
import { ShakeDetector } from './motion/Shake.js';
import { ukeShape, shapeNotes, UKE_STRINGS } from './audio/ukulele.js';
import { StrumDetector } from './motion/Strum.js';
import { Link, cleanCode } from './link/Link.js';
import { KEY_IDS, SCALES, buildScale, keyChords, makeChord, buildDrone, chordPcs, keyLabel, keyName, keyPc, isSharp, pcName, noteName, useFlats } from './audio/music.js';
import { MotionController, PERM } from './motion/MotionController.js';
import { Bellows, fullIntensity } from './motion/Bellows.js';
import { clamp } from './motion/filters.js';
import { Keyboard } from './ui/Keyboard.js';
import { Telemetry } from './ui/Telemetry.js';
import { SettingsPanel } from './ui/SettingsPanel.js';
import { ChordEditor } from './ui/ChordEditor.js';
import { NoteEditor } from './ui/NoteEditor.js';
import { KeyPicker } from './ui/KeyPicker.js';
import { haptic, hapticsSupported } from './ui/haptics.js';
import { DEFAULTS, loadSettings, saveSettings } from './settings.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const settings = loadSettings();
// A link ending in #ukulele or #accordion opens that instrument directly.
const HASH_INSTRUMENT = { '#ukulele': 'ukulele', '#accordion': 'accordion', '#shaker': 'shaker' }[location.hash];
if (HASH_INSTRUMENT) settings.instrument = HASH_INSTRUMENT;
// The Strum Camera's QR code opens ?cam=CODE#ukulele: join that laptop straight away.
const CAM_CODE = cleanCode(new URLSearchParams(location.search).get('cam') ?? '');
if (CAM_CODE) {
  settings.instrument = 'ukulele';
  settings.bellowsMode = 'camera';
  history.replaceState(null, '', `${location.pathname}#ukulele`);
}
const camLink = new Link('player');
const camHand = { present: false, n: 0, t: -1e9 };
const isUke = () => settings.instrument === 'ukulele';
const isShaker = () => settings.instrument === 'shaker';
const engine = new AccordionEngine(settings);
const uke = new UkuleleEngine(settings);
const shaker = new ShakerEngine(settings);
const shakeSensor = new ShakeDetector();
const lastHit = { vel: 0, t: -1e9 };
const strumSensor = new StrumDetector();
const strumSim = new StrumDetector();
const held = []; // held key items in press order (ukulele strums the most recent chord)
const lastStrum = { dir: null, vel: 0, t: -1e9 };
const motion = new MotionController(settings);
const bellows = new Bellows();
const sim = { slider: 0, drag: 0, space: false, shown: false, vel: 0 };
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
    if (isShaker()) {
      if (item.id === 'shake') shakeHit(settings.freeLevel);
      return;
    }
    if (settings.haptics) haptic(8);
    if (isUke()) {
      held.push(item);
      if (settings.bellowsMode === 'free') strum('down', settings.freeLevel); // tap-to-strum
      sendChord();
      return;
    }
    item.notes.forEach((n) => engine.noteOn(n));
  },
  onRelease(item) {
    if (isShaker()) return;
    if (isUke()) {
      const i = held.indexOf(item);
      if (i >= 0) held.splice(i, 1);
      sendChord();
      if (settings.muteOnRelease) {
        // Lifting the fretting hand mutes the strings, unless another key still holds them.
        if (item.strings) {
          if (!held.some((h) => h.strings)) item.strings.forEach((_, s) => uke.damp(`s${s}`));
        } else item.notes.forEach((n) => uke.damp(`n${n}`));
      }
      return;
    }
    item.notes.forEach((n) => engine.noteOff(n));
  },
  onToggle(item) {
    if (item.id === 'drone') setDrone(!droneOn);
    if (item.action === 'edit-chords') chordEditor.open();
    if (item.action === 'edit-notes') noteEditor.open();
    if (item.sound) {
      settings.shakerSound = item.sound;
      shaker.setSound(item.sound);
      paintShakerSounds();
      persist();
      shakeHit(0.7);
    }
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

const OCTAVE_MIN = -2;
const OCTAVE_MAX = 2;

function setOctave(o) {
  const next = Math.max(OCTAVE_MIN, Math.min(OCTAVE_MAX, Math.round(o)));
  if (next === settings.octave) return;
  settings.octave = next;
  buildKeys(); // releases held keys first, so nothing gets stuck
  persist();
  if (settings.haptics) haptic(8);
}

function paintOctave() {
  const o = settings.octave;
  $('octVal').textContent = o > 0 ? `+${o}` : String(o);
  $('octDown').disabled = o <= OCTAVE_MIN;
  $('octUp').disabled = o >= OCTAVE_MAX;
}

$('octDown').addEventListener('click', () => setOctave(settings.octave - 1));
$('octUp').addEventListener('click', () => setOctave(settings.octave + 1));

function buildKeys() {
  hintMap.clear();
  held.length = 0;
  if (isShaker()) {
    if (droneOn) setDrone(false);
    keyboard.render(
      [
        { id: 'shake', label: 'Shake the phone', sub: 'or tap here', className: 'shaker-pad', aria: 'Shaker: tap to play', hint: 'space' },
        ...Object.entries(SHAKER_SOUNDS).map(([k, p]) => ({ id: `snd-${k}`, label: p.label, className: 'shaker-sound', toggle: true, sound: k, aria: `${p.label} sound` })),
      ],
      'shaker',
    );
    paintShakerSounds();
    paintOctave();
    return;
  }
  const flats = useFlats(settings.key, settings.scale);
  let items;
  if (settings.playMode === 'notes') {
    if (droneOn) setDrone(false);
    const shift = 12 * settings.octave;
    const custom = settings.noteSource === 'custom';
    const notes = custom
      ? settings.customNotes.map((n) => ({ ...n, accidental: isSharp(n.midi) }))
      : buildScale(settings.key, settings.scale).map((n) => ({ ...n, flats }));
    items = notes.map(({ midi: base, flats: fl, degree, accidental }, i) => {
      const midi = base + shift;
      return {
        id: `n${i}-${midi}`, // index first: a custom set may repeat a note
        label: pcName(midi, fl),
        sub: noteName(midi, fl),
        aria: noteName(midi, fl),
        className: [degree === 0 ? 'tonic' : '', accidental ? 'accidental' : ''].join(' '),
        hint: NOTE_HINTS[i],
        notes: [midi],
      };
    });
    const layout = items.length > 13 ? 'notes many' : 'notes';
    items.push({
      id: 'edit',
      label: 'Edit notes',
      sub: custom ? 'my notes' : keyName(settings.key, settings.scale),
      className: 'edit',
      action: 'edit-notes',
      aria: 'Edit note buttons',
    });
    keyboard.render(items, layout);
  } else {
    const custom = settings.chordSource === 'custom';
    const specs = custom ? settings.customChords : keyChords(settings.key, settings.scale);
    items = specs.map((spec, i) => {
      const c = makeChord(spec, i);
      const shape = isUke() ? ukeShape(chordPcs(spec)) : null;
      return {
        id: c.id,
        label: c.name,
        sub: shape ? shape.join(' ') : custom ? c.tones : c.roman,
        strings: shape ? shapeNotes(shape, settings.octave) : null,
        aria: `${c.name} chord`,
        className: `chord q-${c.quality}`,
        hint: CHORD_HINTS[i],
        notes: c.notes.map((n, j) => n + 12 * (j === 0 ? Math.max(-1, settings.octave) : settings.octave)),
      };
    });
    if (!isUke()) items.push({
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
    if (droneOn && isUke()) setDrone(false);
    if (droneOn) {
      setDrone(true); // re-voice for a new key
    }
    keyboard.setToggle('drone', droneOn);
  }
  items.forEach((it) => it.hint && hintMap.set(it.hint, it.id));
  $('keyBtnLabel').textContent = keyName(settings.key, settings.scale);
  paintOctave();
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
const paintBellowsMode = setupSegmented($('bellowsModeSeg'), 'bellowsMode', () => {
  updateStatus();
  updateMotionLabel();
  if (settings.bellowsMode === 'camera' && !camLink.connected) openCamDialog();
});
$('bellowsModeSeg').querySelector('[data-value="camera"]').addEventListener('click', () => {
  if (settings.bellowsMode === 'camera' && !$('camDialog').open) openCamDialog();
});
const paintInstrument = setupSegmented($('instrumentSeg'), 'instrument', () => applyInstrument(true));

function paintShakerSounds() {
  for (const k of Object.keys(SHAKER_SOUNDS)) keyboard.setToggle(`snd-${k}`, settings.shakerSound === k);
}

/** One shaker hit (from a shake, a tap, Space or the simulator). */
function shakeHit(velocity) {
  if (!shaker.ready) return;
  const v = clamp(velocity, 0.05, 1);
  shaker.hit(v);
  Object.assign(lastHit, { vel: v, t: performance.now() });
  keyboard.flash?.('shake');
  if (settings.haptics) haptic(Math.round(6 + 10 * v));
}

const INSTRUMENT_TEXT = {
  accordion: { title: 'Accordion Lab', motion: ['Motion bellows', 'Motion'], free: ['Free-play', 'Free'] },
  ukulele: { title: 'Ukulele Lab', motion: ['Motion strum', 'Motion'], free: ['Tap strum', 'Tap'] },
  shaker: { title: 'Shaker Lab', motion: ['Shake to play', 'Shake'], free: ['Tap only', 'Tap'] },
};

/** Switch instrument: silence the other one, re-label the UI and rebuild the keys. */
function applyInstrument(fromUser = false) {
  keyboard.releaseAll();
  if (!isUke() && settings.bellowsMode === 'camera') {
    settings.bellowsMode = 'motion';
    paintBellowsMode?.();
  }
  engine.allNotesOff();
  uke.dampAll();
  shaker.setSwish(0);
  shakeSensor.reset();
  if (droneOn) setDrone(false);
  const t = INSTRUMENT_TEXT[settings.instrument] ?? INSTRUMENT_TEXT.accordion;
  document.body.dataset.instrument = settings.instrument;
  document.title = `${t.title} — multimodal phone instrument`;
  $('brandTitle').textContent = t.title;
  for (const [mode, [long, short]] of Object.entries({ motion: t.motion, free: t.free })) {
    const b = $('bellowsModeSeg').querySelector(`[data-value="${mode}"]`);
    b.querySelector('.lbl-long').textContent = long;
    b.querySelector('.lbl-short').textContent = short;
  }
  $('airLabel').textContent = isShaker() ? 'Hit' : isUke() ? 'Strum' : 'Air';
  updateMotionLabel();
  $('simTitle').textContent = isShaker() ? 'Shake simulator' : isUke() ? 'Strum simulator' : 'Bellows simulator';
  $('simHint').innerHTML = isShaker()
    ? 'Scrub the pad back and forth (a hit at each turn), or press <kbd>Space</kbd>'
    : isUke()
      ? 'Swipe the pad down / up, tap the buttons, or press <kbd>Space</kbd> / <kbd>Shift</kbd>+<kbd>Space</kbd>'
      : 'Drag the pad, hold <kbd>Space</kbd>, or set the slider';
  $('dragPadLabel').textContent = isShaker() ? '⇆ scrub back & forth to shake' : isUke() ? '⇅ swipe down or up to strum' : '⇆ drag back & forth to pump';
  if (fromUser) history.replaceState(null, '', `#${settings.instrument}`);
  paintInstrument?.();
  buildKeys();
  updateStatus();
}

/** Strum the strings of the most recently held chord (or held notes). dir 'down' = top string G → bottom A. */
function strum(dir, velocity) {
  if (!uke.ready) return;
  const top = held[held.length - 1];
  let plucks;
  if (top?.strings) {
    plucks = top.strings.map((midi, s) => ({ slot: `s${s}`, midi, s }));
  } else if (held.length) {
    const notes = [...new Set(held.flatMap((h) => h.notes))].sort((a, b) => a - b);
    plucks = notes.map((midi, i) => ({ slot: `n${midi}`, midi, s: notes.length > 1 ? (i * 3) / (notes.length - 1) : 1.5 }));
  } else if (settings.openStrings) {
    plucks = UKE_STRINGS.map((midi, s) => ({ slot: `s${s}`, midi: midi + 12 * settings.octave, s }));
  } else return;
  if (dir === 'up') plucks.reverse();
  const v = clamp(velocity, 0.1, 1);
  const spread = (settings.strumSpread * (1.35 - v)) / 1000; // harder strum = tighter spread
  const t0 = uke.ctx.currentTime + 0.004;
  plucks.forEach((p, i) => uke.pluck(p.slot, p.midi, v * (1 - i * 0.05), t0 + i * spread, p.s));
  Object.assign(lastStrum, { dir, vel: v, t: performance.now() });
  if (settings.haptics) haptic(dir === 'down' ? 12 : [6, 20, 6]);
}

// ---------------------------------------------------------------- camera link ------

/** Tell the laptop which chord is held (it shows it, and can play it too). */
function sendChord() {
  if (!camLink.connected) return;
  const top = held[held.length - 1];
  camLink.send(
    top
      ? { t: 'chord', name: top.label, frets: top.strings ? top.sub : null, notes: top.strings ?? [...new Set(held.flatMap((h) => h.notes))] }
      : { t: 'chord', name: null, notes: [] },
  );
}

const CAM_STATUS = { idle: 'Not connected.', connecting: 'Connecting…', waiting: 'Waiting…', connected: 'Connected ✓', error: '' };
camLink.onStatus = (status, message) => {
  $('camStatus').textContent = status === 'connected' ? 'Connected ✓ Hold a chord and strum in front of the laptop.' : message || CAM_STATUS[status];
  $('camStatus').dataset.tone = status === 'connected' ? 'good' : status === 'error' ? 'bad' : '';
  if (status === 'connected') {
    toast('Camera connected');
    if (settings.haptics) haptic([10, 40, 10]);
    sendChord();
  }
  if (status === 'error' && settings.bellowsMode === 'camera') toast(message, 4500);
  updateStatus();
};
camLink.onMessage = (m) => {
  if (m?.t === 'strum') {
    if (isUke() && settings.bellowsMode === 'camera') strum(m.dir, m.vel);
  } else if (m?.t === 'hand') {
    Object.assign(camHand, { present: m.present, n: m.n, t: performance.now() });
  }
};

function openCamDialog() {
  $('camUrl').textContent = new URL('./camera.html', location.href).href.replace(/^https?:\/\//, '');
  if (camLink.code) $('camCode').value = camLink.code;
  $('camDialog').showModal();
}
$('camConnect').addEventListener('click', () => {
  const code = cleanCode($('camCode').value);
  $('camCode').value = code;
  camLink.join(code);
});
$('camCode').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    $('camConnect').click();
  }
});
$('camDisconnect').addEventListener('click', () => {
  camLink.close();
  $('camStatus').textContent = 'Not connected.';
});

function updateMotionLabel() {
  $('motionLabel').textContent = isUke() && settings.bellowsMode === 'camera' ? 'Hand' : 'Motion';
}

// Sensor strums: checked on every motion sample for good timing.
motion.onSample = (now) => {
  if (isShaker()) {
    if (settings.bellowsMode !== 'motion') return;
    const v = shakeSensor.update(now, motion.linearMag ?? motion.deltaMag, settings);
    if (v != null) shakeHit(v);
    return;
  }
  if (!isUke() || settings.bellowsMode !== 'motion') return;
  const dir = strumSensor.update(now, motion.vertVel, settings);
  if (dir) strum(dir, 0.25 + (Math.abs(motion.vertAccel) * settings.strumSensitivity) / 16);
};

// ---------------------------------------------------------------- settings -------

const pct = (v) => `${Math.round(v * 100)}%`;
const SCHEMA = [
  {
    section: 'Sound',
    items: [
      { key: 'instrument', type: 'select', label: 'Instrument', options: [['accordion', 'Accordion'], ['ukulele', 'Ukulele'], ['shaker', 'Shaker']] },
      { key: 'volume', type: 'range', label: 'Master volume', min: 0, max: 1, step: 0.01, fmt: pct },
      { key: 'muted', type: 'toggle', label: 'Mute' },
      { key: 'register', type: 'select', label: 'Reed register', options: Object.entries(REGISTERS).map(([k, r]) => [k, r.label]) },
      { key: 'brightness', type: 'range', label: 'Brightness', min: 0, max: 1, step: 0.01, fmt: pct, help: 'How much the tone opens up when you push harder.' },
      { key: 'vibrato', type: 'range', label: 'Vibrato depth', min: 0, max: 15, step: 0.5, fmt: (v) => `${v} ¢` },
      { key: 'freeLevel', type: 'range', label: 'Free-play level', min: 0.1, max: 1, step: 0.01, fmt: pct, help: 'Accordion: constant bellows pressure in Free-play. Ukulele / Shaker: loudness of a tap.' },
    ],
  },
  {
    section: 'Keys',
    items: [
      { key: 'key', type: 'select', label: 'Key', options: KEY_IDS.map((k) => [k, keyLabel(k)]) },
      { key: 'scale', type: 'select', label: 'Scale', options: Object.entries(SCALES).map(([k, s]) => [k, s.label]), help: 'Notes mode uses the scale; Chords mode uses the key’s major or minor chords (unless you set your own notes or chords).' },
    ],
  },
  {
    section: 'Bellows motion tuning',
    items: [
      { key: 'threshold', type: 'range', label: 'Movement threshold', min: 0, max: 4, step: 0.05, fmt: (v) => `${v.toFixed(2)} m/s²`, help: 'Smoothed motion below this is treated as “still” → no air. Raise it if the phone plays while resting.' },
      { key: 'sensitivity', type: 'range', label: 'Acceleration sensitivity', min: 0.2, max: 4, step: 0.05, fmt: (v) => `${v.toFixed(2)}×`, help: 'How quickly loudness rises above the threshold. 1× = full volume at threshold + 5 m/s².' },
      { key: 'smoothing', type: 'range', label: 'Smoothing (low-pass)', min: 0, max: 0.95, step: 0.01, fmt: (v) => v.toFixed(2), help: 'Higher = steadier but laggier. Also slows the fade: lower it (and the window) for a faster stop.' },
      { key: 'window', type: 'range', label: 'Moving-average window', min: 1, max: 20, step: 1, fmt: (v) => `${v} samples` },
      { key: 'attack', type: 'range', label: 'Air attack', min: 0.005, max: 0.3, step: 0.005, fmt: (v) => `${Math.round(v * 1000)} ms`, help: 'How fast the sound swells when you start moving.' },
      { key: 'release', type: 'range', label: 'Fade-out time (air release)', min: 0.02, max: 2, step: 0.01, fmt: (v) => `${Math.round(v * 1000)} ms`, help: 'How long the sound takes to die away after you stop moving. Lower = faster fade. ~100 ms is snappy, ~800 ms is lush.' },
      { key: 'rotationWeight', type: 'range', label: 'Rotation / swing weight', min: 0, max: 2, step: 0.05, fmt: (v) => v.toFixed(2), help: 'Adds gyroscope rotation (per 100 °/s) to the motion signal.' },
      { key: 'motionSource', type: 'select', label: 'Acceleration source', options: [['calibrated', 'Calibrated (raw − restAccel)'], ['linear', 'Browser linear (gravity removed)']] },
      { key: 'driftFollow', type: 'toggle', label: 'Follow baseline drift', help: 'Slowly re-centres the calibrated baseline so a new resting angle becomes silent.' },
      { key: 'driftTau', type: 'range', label: 'Drift follow time', min: 0.5, max: 15, step: 0.5, fmt: (v) => `${v} s` },
    ],
  },
  {
    section: 'Ukulele strum tuning',
    items: [
      { key: 'strumDirection', type: 'select', label: 'Strum on', options: [['down', 'Down only (moving up is silent)'], ['both', 'Down and up']], help: 'Down only is the most reliable. Down and up lets you strum both ways, like real down-up strumming.' },
      { key: 'strumThreshold', type: 'range', label: 'Strum threshold', min: 0.05, max: 1.5, step: 0.01, fmt: (v) => `${v.toFixed(2)} m/s`, help: 'How fast the phone must move up or down to strum. Raise it if it strums by itself; lower it if gentle strums are missed.' },
      { key: 'strumSensitivity', type: 'range', label: 'Strum loudness sensitivity', min: 0.2, max: 3, step: 0.05, fmt: (v) => `${v.toFixed(2)}×`, help: 'How quickly strums get louder as you strum harder.' },
      { key: 'strumGap', type: 'range', label: 'Minimum time between strums', min: 30, max: 400, step: 5, fmt: (v) => `${v} ms`, help: 'Stops one stroke from strumming twice. Lower it for very fast strumming.' },
      { key: 'strumSpread', type: 'range', label: 'Strum spread', min: 0, max: 40, step: 1, fmt: (v) => `${v} ms`, help: 'Delay between strings in a gentle strum (hard strums are tighter). 0 = all strings at once.' },
      { key: 'ukeSustain', type: 'range', label: 'Ring time', min: 0.3, max: 2.5, step: 0.05, fmt: (v) => `${v.toFixed(2)}×`, help: 'How long the strings ring.' },
      { key: 'muteOnRelease', type: 'toggle', label: 'Mute when you let go', help: 'Releasing a chord button mutes the strings, like lifting your fretting fingers.' },
      { key: 'openStrings', type: 'toggle', label: 'Strum open strings with no chord', help: 'Off: nothing sounds unless you hold a chord or note.' },
      { key: 'invertStrum', type: 'toggle', label: 'Swap up / down', help: 'Turn on if moving down plays an up-strum on your phone.' },
    ],
  },
  {
    section: 'Shaker tuning',
    items: [
      { key: 'shakerSound', type: 'select', label: 'Shaker sound', options: Object.entries(SHAKER_SOUNDS).map(([k, p]) => [k, p.label]) },
      { key: 'shakeThreshold', type: 'range', label: 'Shake threshold', min: 1, max: 25, step: 0.5, fmt: (v) => `${v.toFixed(1)} m/s²`, help: 'How sharply the phone must stop or turn to make a hit. Raise it if it plays when you only move the phone; lower it for soft shakes.' },
      { key: 'shakeSensitivity', type: 'range', label: 'Hit loudness sensitivity', min: 0.2, max: 3, step: 0.05, fmt: (v) => `${v.toFixed(2)}×`, help: 'How quickly hits get louder as you shake harder.' },
      { key: 'shakeGap', type: 'range', label: 'Minimum time between hits', min: 30, max: 300, step: 5, fmt: (v) => `${v} ms`, help: 'Stops one stop from playing twice. Lower it for very fast shaking.' },
      { key: 'swish', type: 'range', label: 'Bead swish while moving', min: 0, max: 1, step: 0.01, fmt: pct, help: 'The soft rolling sound between hits. 0 = only the hits.' },
    ],
  },
  {
    section: 'Testing',
    items: [{ key: 'alwaysSim', type: 'toggle', label: 'Always show the motion simulator', help: 'Normally it only appears when no motion sensors are available.' }],
  },
  {
    section: 'Feedback',
    items: [{ key: 'haptics', type: 'toggle', label: 'Haptic feedback', help: hapticsSupported ? 'Short vibration on key presses.' : 'Not supported by this browser (e.g. iOS Safari).' }],
  },
];

function applySetting(key) {
  switch (key) {
    case 'volume': engine.setVolume(settings.volume); uke.setVolume(settings.volume); shaker.setVolume(settings.volume); break;
    case 'shakerSound': shaker.setSound(settings.shakerSound); paintShakerSounds(); break;
    case 'muted': engine.setMuted(settings.muted); uke.setMuted(settings.muted); shaker.setMuted(settings.muted); paintMute(); break;
    case 'ukeSustain': uke.setSustain(settings.ukeSustain); break;
    case 'instrument': applyInstrument(true); break;
    case 'brightness': engine.setBrightness(settings.brightness); break;
    case 'vibrato': engine.setVibrato(settings.vibrato); break;
    case 'register': engine.setRegister(settings.register); break;
    case 'key': case 'scale': buildKeys(); break;
    case 'window': case 'smoothing': motion.updateFilters(); break;
    case 'playMode': paintPlayMode(); buildKeys(); break;
    case 'bellowsMode': paintBellowsMode(); break;
  }
  if (key === 'instrument') return;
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
const noteEditor = new NoteEditor($('noteDialog'), settings, () => {
  buildKeys();
  persist();
});
$('keyBtn').addEventListener('click', () => keyPicker.open());

for (const d of ['settingsDialog', 'keyDialog', 'chordDialog', 'noteDialog', 'camDialog']) {
  $(d).addEventListener('click', (e) => {
    if (e.target === $(d)) $(d).close(); // tap backdrop to close
  });
}

$('settingsBtn').addEventListener('click', () => $('settingsDialog').showModal());
$('resetBtn').addEventListener('click', () => {
  const { playMode, bellowsMode, customChords, chordSource, customNotes, noteSource, instrument } = settings;
  Object.assign(settings, DEFAULTS, { playMode, bellowsMode, customChords, chordSource, customNotes, noteSource, instrument }); // keep the user's chords and notes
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
  uke.init(engine.ctx);
  shaker.init(engine.ctx);
  shaker.setVolume(settings.volume);
  shaker.setMuted(settings.muted);
  started = true;
  engine.setVolume(settings.volume);
  engine.setMuted(settings.muted);
  uke.setVolume(settings.volume);
  uke.setMuted(settings.muted);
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
  setSimVisible(settings.alwaysSim || autoSim);

  let msg;
  if (!started) msg = 'Tap Start to begin.';
  else if (isShaker() && settings.bellowsMode === 'free') msg = 'Tap only: tap the big pad to play (shaking is ignored).';
  else if (isShaker() && !motion.active) msg = `${SENSOR_HINTS[motion.permission] ?? motion.message} Tap the pad or use the simulator.`;
  else if (isShaker()) msg = 'Shake the phone: every sharp stop or turn is a hit. Tap the pad to play too.';
  else if (isUke() && settings.bellowsMode === 'camera')
    msg = camLink.connected
      ? 'Camera strumming: hold chords here and strum in front of the laptop camera.'
      : camLink.status === 'connecting'
        ? 'Connecting to the laptop camera…'
        : 'Camera not connected. Tap Cam again to pair with the laptop.';
  else if (settings.bellowsMode === 'free')
    msg = isUke() ? 'Tap strum: every key press strums once (down).' : 'Free-play: held keys sound continuously at the Free-play level (Settings).';
  else if (!motion.active) msg = `${SENSOR_HINTS[motion.permission] ?? motion.message} Use the simulator for now.`;
  else if (!motion.calibrated) msg = 'Hold the phone in your starting position and tap Calibrate. (Auto-baseline is used until then.)';
  else
    msg = !isUke()
      ? 'Hold a key and push / pull the phone like bellows.'
      : settings.strumDirection === 'both'
        ? 'Hold a chord and move the phone down / up to strum.'
        : 'Hold a chord and move the phone down to strum (moving up is silent).';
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
  text.textContent = isShaker()
    ? 'Hold the phone the way you will shake it, and keep it still.'
    : isUke()
    ? 'Hold the phone in your strumming hand, in the middle of your strum, screen facing you.'
    : 'Hold the phone where you start playing — like gripping the accordion’s side.';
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
}
$('strumDownBtn').addEventListener('click', () => strum('down', 0.75));
$('strumUpBtn').addEventListener('click', () => strum('up', 0.75));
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
    // Ukulele: vertical swipe speed acts as the phone's vertical velocity (screen-down = phone-down).
    const vy = -(e.clientY - last.y) / dt / 1000;
    sim.vel = sim.vel * 0.5 + vy * 0.5;
    if (isShaker()) {
      const vx = (e.clientX - last.x) / dt / 1000; // px/ms
      const turned = Math.sign(vx) !== 0 && Math.sign(vx) === -Math.sign(sim.vx ?? 0) && Math.abs(sim.vxPeak ?? 0) > 0.6;
      if (turned && now - (sim.hitT ?? 0) > 70) {
        shakeHit(clamp(0.3 + Math.abs(sim.vxPeak) * 0.25, 0.2, 1));
        sim.hitT = now;
        sim.vxPeak = 0;
      }
      if (Math.sign(vx) !== 0) {
        if (Math.sign(vx) !== Math.sign(sim.vx ?? 0)) sim.vxPeak = 0;
        sim.vx = vx;
        sim.vxPeak = Math.max(Math.abs(sim.vxPeak ?? 0), Math.abs(vx));
      }
    }
    if (isUke()) {
      const dir = strumSim.update(now, sim.vel, { ...settings, invertStrum: false, strumThreshold: 0.25 });
      if (dir) strum(dir, clamp(Math.abs(sim.vel) * 0.5, 0.2, 1));
    }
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
    if (isShaker()) {
      if (!e.repeat) shakeHit(e.shiftKey ? 0.45 : 0.8);
    } else if (isUke()) {
      if (!e.repeat) strum(e.shiftKey ? 'up' : 'down', 0.75);
    } else sim.space = true;
    return;
  }
  if (e.repeat) return;
  if (k === 'm') return toggleMute();
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    return setOctave(settings.octave + (e.key === 'ArrowUp' ? 1 : -1));
  }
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

  const gain = isUke() || isShaker() ? 0 : bellows.update(dt, settings, intensity);
  // Shaker swish follows how much the phone is moving.
  if (isShaker() && shaker.ready) {
    // Only real movement counts: gravity-free acceleration above 3 m/s² (a resting or slowly
    // tilting phone stays silent), full swish at 15 m/s².
    const a = motion.active && settings.bellowsMode === 'motion' ? motion.linearMag ?? motion.deltaMag : 0;
    const moving = clamp((a - 3) / 12);
    shaker.setSwish((moving + sim.drag * 0.6) * settings.swish);
  }
  engine.setExpression(gain);
  sim.vel *= Math.exp(-dt / 0.08);

  // Meters
  let motionN, tickN, flash;
  if (isShaker()) {
    const a = motion.active ? motion.linearMag ?? motion.deltaMag : 0;
    const aFull = settings.shakeThreshold * 2.5;
    motionN = clamp(a / aFull);
    tickN = 0.4;
    flash = lastHit.vel * Math.exp(-(now - lastHit.t) / 120);
    els.motionVal.textContent = motion.active ? a.toFixed(1) : '—';
    els.motionFill.classList.toggle('over', a > settings.shakeThreshold);
    els.airFill.style.transform = `scaleX(${flash})`;
    els.airVal.textContent = shaker.hits ? `${shaker.hits}` : '—';
    els.app.style.setProperty('--air', flash.toFixed(3));
  } else if (isUke() && settings.bellowsMode === 'camera') {
    const fresh = camLink.connected && now - camHand.t < 500 && camHand.present;
    motionN = fresh ? clamp(camHand.n / 4) : 0;
    tickN = 0.25;
    flash = lastStrum.vel * Math.exp(-(now - lastStrum.t) / 350);
    els.motionVal.textContent = !camLink.connected ? 'off' : fresh ? camHand.n.toFixed(1) + '×' : 'no hand';
    els.motionFill.classList.toggle('over', fresh && camHand.n > 1);
    els.airFill.style.transform = `scaleX(${flash})`;
    els.airVal.textContent = lastStrum.dir ? `${lastStrum.dir === 'down' ? '▼' : '▲'}${Math.round(lastStrum.vel * 100)}` : '—';
    els.app.style.setProperty('--air', flash.toFixed(3));
  } else if (isUke()) {
    const v = motion.active ? Math.abs(motion.vertVel) : Math.abs(sim.vel);
    const vFull = settings.strumThreshold * 4;
    motionN = clamp(v / vFull);
    tickN = 0.25;
    flash = lastStrum.vel * Math.exp(-(now - lastStrum.t) / 350);
    els.motionVal.textContent = `${v.toFixed(2)}`;
    els.motionFill.classList.toggle('over', v > settings.strumThreshold);
    els.airFill.style.transform = `scaleX(${flash})`;
    els.airVal.textContent = lastStrum.dir ? `${lastStrum.dir === 'down' ? '▼' : '▲'}${Math.round(lastStrum.vel * 100)}` : '—';
    els.app.style.setProperty('--air', flash.toFixed(3));
  } else {
    motionN = clamp(intensity / full);
    tickN = settings.threshold / full;
    flash = gain;
    els.motionVal.textContent = intensity.toFixed(2);
    els.motionFill.classList.toggle('over', settings.bellowsMode === 'motion' && intensity > settings.threshold);
    els.airFill.style.transform = `scaleX(${gain})`;
    els.airVal.textContent = `${Math.round(gain * 100)}%`;
    els.app.style.setProperty('--air', gain.toFixed(3));
  }
  els.motionFill.style.transform = `scaleX(${motionN})`;
  els.tick.style.left = `${tickN * 100}%`;
  els.padGlow.style.opacity = sim.drag.toFixed(3);
  els.app.classList.toggle('sounding', isUke() || isShaker() ? flash > 0.05 : gain > 0.02 && engine.voices.size > 0);

  telemetry.plot(motionN, tickN, flash);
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
    ['Instrument', settings.instrument],
    ['Vertical accel', motion.active ? `${fmt(motion.vertAccel)} m/s²` : '—'],
    ['Vertical velocity', motion.active ? `${fmt(motion.vertVel)} m/s` : isUke() ? `sim ${fmt(sim.vel)}` : '—'],
    ['Strum threshold', `${fmt(settings.strumThreshold)} m/s`],
    ['Shake accel', motion.active ? `${fmt(motion.linearMag ?? motion.deltaMag)} m/s² (thr ${fmt(settings.shakeThreshold, 1)})` : '—'],
    ['Shaker hits', `${shaker.hits}${lastHit.t > 0 ? ` · last ${Math.round(lastHit.vel * 100)}%` : ''}`],
    ['Camera link', camLink.status + (camLink.code ? ` · ${camLink.code}` : '')],
    ['Last strum', lastStrum.dir ? `${lastStrum.dir} @ ${Math.round(lastStrum.vel * 100)}% · ${fmt((now - lastStrum.t) / 1000, 1)} s ago` : '—'],
    ['Drive → gain', `${fmt(bellows.drive)} → ${fmt(gain)}`, gain > 0.02 ? 'good' : ''],
    ['Bellows gain node', fmt(engine.bellowsGain, 3)],
    ['Output level', engine.ready ? `${fmt(Math.max(-99, isShaker() ? shaker.levelDb() : isUke() ? uke.levelDb() : engine.levelDb()), 1)} dBFS` : '—'],
    ['Active notes', (isUke() ? uke.activeNotes() : engine.activeNotes()).map((m) => noteName(m, useFlats(settings.key, settings.scale))).join(' ') || '—'],
    ['Keys held', keyboard.activeLabels().join(' ') + (droneOn ? ' +drone' : '') || '—'],
    ['Modes', `${settings.playMode} · ${settings.bellowsMode}`],
    ['Audio', engine.state],
  ]);

  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- no zooming ------
// iOS Safari ignores `user-scalable=no`, so double-tap zoom and pinch zoom are blocked here.
// Pointer events (which the keys use) still fire when the touch's default action is cancelled.
for (const el of [$('keys'), $('dragPad')]) {
  el?.addEventListener('touchstart', (e) => e.cancelable && e.preventDefault(), { passive: false });
}
// Elsewhere (dialogs need to scroll), only stop the second tap of a double-tap from zooming.
let lastTouchEnd = 0;
document.addEventListener(
  'touchend',
  (e) => {
    const now = performance.now();
    if (now - lastTouchEnd < 350 && !e.target.closest?.('input, select, textarea')) {
      e.preventDefault(); // stops the zoom…
      e.target.closest?.('button')?.click(); // …but a quick second tap on a button still counts
    }
    lastTouchEnd = now;
  },
  { passive: false },
);
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });

// ---------------------------------------------------------------- boot ------------

if (!window.isSecureContext) {
  $('startNote').textContent = 'Heads-up: this page is not on HTTPS, so phone motion sensors will be blocked. Sound and the simulator still work.';
}
paintMute();
applyInstrument();
if (CAM_CODE) camLink.join(CAM_CODE); // opened from the Strum Camera's QR code
requestAnimationFrame(frame);

// Handy for debugging from the console.
window.accordionLab = { engine, uke, shaker, shakeHit, lastHit, motion, bellows, settings, sim, strum, lastStrum, camLink };
