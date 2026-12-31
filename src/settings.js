// Persistent user settings (localStorage). Every tunable lives here.

const STORAGE_KEY = 'accordion-lab-settings-v1';

export const DEFAULTS = {
  // modes
  instrument: 'accordion', // 'accordion' | 'ukulele'
  playMode: 'notes', // 'notes' | 'chords'
  bellowsMode: 'motion', // 'motion' (primary, sensor-gated) | 'free' (continuous, for desktop tests)
  // music
  key: 'C', // any of KEY_IDS in audio/music.js
  octave: 0, // −2 … +2, shifts every key and chord
  scale: 'major',
  register: 'musette',
  chordSource: 'key', // 'key' (diatonic chords of the key) | 'custom'
  customChords: [], // [{ root: 0-11, quality: 'maj'|'min'|'dom7'|…, flats, bass? }]
  noteSource: 'scale', // 'scale' (notes of the key's scale) | 'custom'
  customNotes: [], // [{ midi, flats }]
  // sound
  volume: 0.8,
  muted: false,
  brightness: 0.7,
  vibrato: 4,
  freeLevel: 0.7,
  // motion tuning
  threshold: 0.6, // m/s² of smoothed motion needed before any air flows
  sensitivity: 1.0, // how fast pressure rises above threshold (1 = full at threshold + 5 m/s²)
  smoothing: 0.6, // low-pass coefficient 0..0.95
  window: 5, // moving-average samples
  attack: 0.04, // s – how fast sound swells
  release: 0.2, // s – fade-out time: how fast sound dies when you stop moving
  rotationWeight: 0.3, // how much swinging/rotation counts (per 100 °/s)
  motionSource: 'calibrated', // 'calibrated' (accIncludingGravity − restAccel) | 'linear' (browser gravity-free accel)
  driftFollow: true, // slowly re-centre the baseline so a new resting pose goes silent
  driftTau: 3, // s
  // ukulele strum tuning
  shakerSound: 'shaker', // shaker | egg | maracas | tambourine
  shakeThreshold: 6, // m/s² of acceleration that counts as a shake hit
  shakeGap: 70, // ms between hits at least
  shakeSensitivity: 1,
  swish: 0.15, // level of the beads-rolling sound while moving
  strumDirection: 'down', // 'down' = only down-strums sound | 'both' = down and up
  strumThreshold: 0.3, // m/s of vertical phone speed that counts as a strum
  strumGap: 90, // ms – minimum time between two strums
  strumSensitivity: 1, // how quickly strums get loud as you strum harder
  strumSpread: 14, // ms between strings in a gentle strum (hard strums are tighter)
  invertStrum: false, // swap up/down if your phone reports the opposite direction
  ukeSustain: 1, // × how long strings ring
  muteOnRelease: true, // releasing a chord button mutes the strings
  openStrings: false, // strumming with no chord held plays the open strings (G C E A)
  // testing
  alwaysSim: false, // show the motion simulator even when sensors work
  // feedback
  haptics: true,
};

export function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (saved.swish === 0.35) delete saved.swish; // old, too-loud default
    if (saved.release === 0.35) delete saved.release; // old default -> new, faster default
    const s = { ...DEFAULTS, ...saved };
    if (!Array.isArray(s.customChords)) s.customChords = [];
    if (!Array.isArray(s.customNotes)) s.customNotes = [];
    return s;
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* private mode etc. */
  }
}
