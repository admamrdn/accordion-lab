// Persistent user settings (localStorage). Every tunable lives here.

const STORAGE_KEY = 'accordion-lab-settings-v1';

export const DEFAULTS = {
  // modes
  playMode: 'notes', // 'notes' | 'chords'
  bellowsMode: 'motion', // 'motion' (primary, sensor-gated) | 'free' (continuous, for desktop tests)
  // music
  key: 'C', // any of KEY_IDS in audio/music.js
  scale: 'major',
  register: 'musette',
  chordSource: 'key', // 'key' (diatonic chords of the key) | 'custom'
  customChords: [], // [{ root: 0-11, quality: 'maj'|'min'|'dom7'|…, flats, bass? }]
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
  release: 0.35, // s – how fast sound dies when you stop moving
  rotationWeight: 0.3, // how much swinging/rotation counts (per 100 °/s)
  motionSource: 'calibrated', // 'calibrated' (accIncludingGravity − restAccel) | 'linear' (browser gravity-free accel)
  driftFollow: true, // slowly re-centre the baseline so a new resting pose goes silent
  driftTau: 3, // s
  // feedback
  haptics: true,
};

export function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const s = { ...DEFAULTS, ...saved };
    if (!Array.isArray(s.customChords)) s.customChords = [];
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
