// Music theory helpers: note naming, keys, scales, chords and chord-name parsing. Pure functions, no audio.

const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

/** All 12 keys. The id doubles as the default spelling; index = pitch class. */
export const KEY_IDS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

export const SCALES = {
  major: { label: 'Major', short: 'major', family: 'major', steps: [0, 2, 4, 5, 7, 9, 11], count: 12 },
  minor: { label: 'Minor (natural)', short: 'minor', family: 'minor', steps: [0, 2, 3, 5, 7, 8, 10], count: 12 },
  harmonic: { label: 'Harmonic minor', short: 'harm. minor', family: 'minor', steps: [0, 2, 3, 5, 7, 8, 11], count: 12 },
  pentatonic: { label: 'Major pentatonic', short: 'maj. pent.', family: 'major', steps: [0, 2, 4, 7, 9], count: 11 },
  minorPent: { label: 'Minor pentatonic', short: 'min. pent.', family: 'minor', steps: [0, 3, 5, 7, 10], count: 11 },
  blues: { label: 'Blues', short: 'blues', family: 'minor', steps: [0, 3, 5, 6, 7, 10], count: 13 },
  chromatic: { label: 'Chromatic (all 12 notes)', short: 'chromatic', family: 'major', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], count: 18 },
};

export const QUALITIES = {
  maj: { suffix: '', label: 'Major', intervals: [0, 4, 7] },
  min: { suffix: 'm', label: 'Minor', intervals: [0, 3, 7] },
  dom7: { suffix: '7', label: '7', intervals: [0, 4, 7, 10] },
  min7: { suffix: 'm7', label: 'm7', intervals: [0, 3, 7, 10] },
  maj7: { suffix: 'maj7', label: 'maj7', intervals: [0, 4, 7, 11] },
  dim: { suffix: 'dim', label: 'dim', intervals: [0, 3, 6] },
  sus2: { suffix: 'sus2', label: 'sus2', intervals: [0, 2, 7] },
  sus4: { suffix: 'sus4', label: 'sus4', intervals: [0, 5, 7] },
  aug: { suffix: 'aug', label: 'aug', intervals: [0, 4, 8] },
};

const mod12 = (n) => ((n % 12) + 12) % 12;
const FLAT_MAJORS = new Set([5, 10, 3, 8, 1]); // F, B♭, E♭, A♭, D♭ major

export const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const pcName = (pc, flats = false) => (flats ? FLATS : SHARPS)[mod12(pc)];
export const noteName = (m, flats = false) => pcName(m, flats) + (Math.floor(m / 12) - 1);

/** True for the piano's black keys. */
export const isSharp = (pc) => [1, 3, 6, 8, 10].includes(mod12(pc));

export const keyPc = (keyId) => Math.max(0, KEY_IDS.indexOf(keyId));
export const scaleOf = (scaleId) => SCALES[scaleId] ?? SCALES.major;

/** "C♯ / D♭" style label for key pickers. */
export function keyLabel(keyId) {
  const pc = keyPc(keyId);
  return SHARPS[pc] === FLATS[pc] ? SHARPS[pc] : `${SHARPS[pc]} / ${FLATS[pc]}`;
}

/** Spell with flats when the key signature (of the relative major, for minor scales) has flats. */
export function useFlats(keyId, scaleId) {
  const pc = keyPc(keyId);
  return FLAT_MAJORS.has(scaleOf(scaleId).family === 'minor' ? mod12(pc + 3) : pc);
}

/** e.g. "F♯ minor", "B♭ blues". */
export function keyName(keyId, scaleId) {
  return `${pcName(keyPc(keyId), useFlats(keyId, scaleId))} ${scaleOf(scaleId).short}`;
}

/** Returns [{ midi, degree, accidental }] for the playable scale keys. */
export function buildScale(keyId, scaleId) {
  const root = keyPc(keyId);
  const { steps, count } = scaleOf(scaleId);
  const major = SCALES.major.steps;
  const baseOctave = root >= 7 ? 3 : 4; // keep the range roughly C4–G5
  const base = 12 * (baseOctave + 1) + root;
  const out = [];
  for (let i = 0; i < count; i++) {
    const oct = Math.floor(i / steps.length);
    const degree = i % steps.length;
    const step = steps[degree];
    out.push({ midi: base + 12 * oct + step, degree, accidental: steps.length === 12 && !major.includes(step) });
  }
  return out;
}

const MAJOR_DEGREES = [
  { offset: 0, quality: 'maj', roman: 'I' },
  { offset: 7, quality: 'maj', roman: 'V' },
  { offset: 5, quality: 'maj', roman: 'IV' },
  { offset: 9, quality: 'min', roman: 'vi' },
  { offset: 2, quality: 'min', roman: 'ii' },
  { offset: 4, quality: 'min', roman: 'iii' },
  { offset: 7, quality: 'dom7', roman: 'V7' },
];
// Minor keys use the major V (harmonic minor), as most folk / accordion music does.
const MINOR_DEGREES = [
  { offset: 0, quality: 'min', roman: 'i' },
  { offset: 7, quality: 'maj', roman: 'V' },
  { offset: 5, quality: 'min', roman: 'iv' },
  { offset: 8, quality: 'maj', roman: 'VI' },
  { offset: 3, quality: 'maj', roman: 'III' },
  { offset: 10, quality: 'maj', roman: 'VII' },
  { offset: 7, quality: 'dom7', roman: 'V7' },
];

/** Chord specs ({ root, quality, roman, flats }) that belong to the current key. */
export function keyChords(keyId, scaleId) {
  const pc = keyPc(keyId);
  const flats = useFlats(keyId, scaleId);
  const degrees = scaleOf(scaleId).family === 'minor' ? MINOR_DEGREES : MAJOR_DEGREES;
  return degrees.map((d) => ({ root: mod12(pc + d.offset), quality: d.quality, roman: d.roman, flats }));
}

/** Bass note in a low but not muddy range (E2–D♯3), Stradella-style. */
const bassFor = (pc) => 36 + mod12(pc) + (mod12(pc) < 4 ? 12 : 0);

export function chordName({ root, quality, bass = null, flats = false }) {
  const q = QUALITIES[quality] ?? QUALITIES.maj;
  return pcName(root, flats) + q.suffix + (bass != null && bass !== root ? `/${pcName(bass, flats)}` : '');
}

/** Turns a chord spec into a playable button: bass note + close-voiced chord in C4–B4. */
export function makeChord(spec, index = 0) {
  const q = QUALITIES[spec.quality] ?? QUALITIES.maj;
  const r = mod12(spec.root);
  const upper = [...new Set(q.intervals.map((i) => 60 + mod12(r + i)))].sort((a, b) => a - b);
  return {
    id: `chord-${index}-${r}-${spec.quality}-${spec.bass ?? ''}`,
    name: chordName(spec),
    quality: spec.quality,
    roman: spec.roman ?? '',
    tones: q.intervals.map((i) => pcName(r + i, spec.flats)).join(' '),
    notes: [bassFor(spec.bass ?? r), ...upper],
  };
}

/** Pitch classes of a chord spec, root first. */
export function chordPcs(spec) {
  const q = QUALITIES[spec.quality] ?? QUALITIES.maj;
  return q.intervals.map((i) => mod12(spec.root + i));
}

/** Root + fifth bass drone for the current key. */
export function buildDrone(keyId) {
  const root = bassFor(keyPc(keyId));
  return [root, root + 7];
}

// ---- Chord-name parsing: "C", "F#m", "Bb7", "Ebmaj7", "Bdim", "Gsus4", "C/G" ----

const SUFFIXES = {
  '': 'maj', maj: 'maj', M: 'maj', major: 'maj',
  m: 'min', min: 'min', '-': 'min', minor: 'min',
  7: 'dom7', dom7: 'dom7',
  m7: 'min7', min7: 'min7', '-7': 'min7',
  maj7: 'maj7', M7: 'maj7', 'Δ': 'maj7', 'Δ7': 'maj7', ma7: 'maj7',
  dim: 'dim', '°': 'dim', o: 'dim',
  sus2: 'sus2', sus4: 'sus4', sus: 'sus4',
  aug: 'aug', '+': 'aug',
};
const LETTERS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const ACCIDENTAL = { '#': 1, '♯': 1, b: -1, '♭': -1, '': 0 };

/** Parse one chord symbol. Returns a spec or null. */
export function parseChord(text, defaultFlats = false) {
  const m = String(text).trim().match(/^([A-Ga-g])([#♯b♭]?)([^/]*)(?:\/([A-Ga-g])([#♯b♭]?))?$/);
  if (!m) return null;
  const [, letter, acc, rawSuffix, bassLetter, bassAcc = ''] = m;
  const suffix = rawSuffix.trim();
  const quality = SUFFIXES[suffix] ?? SUFFIXES[suffix.toLowerCase()];
  if (!quality) return null;
  const root = mod12(LETTERS[letter.toUpperCase()] + ACCIDENTAL[acc]);
  const flats = acc ? ACCIDENTAL[acc] < 0 : bassAcc ? ACCIDENTAL[bassAcc] < 0 : defaultFlats;
  const bass = bassLetter ? mod12(LETTERS[bassLetter.toUpperCase()] + ACCIDENTAL[bassAcc]) : null;
  return { root, quality, flats, ...(bass != null && bass !== root ? { bass } : {}) };
}

/** Parse "C G Am F" / "C, G, Am, F" / "C | G | Am | F". Returns { chords, errors }. */
export function parseProgression(text, defaultFlats = false) {
  const chords = [];
  const errors = [];
  for (const token of String(text).split(/[\s,|]+/).filter(Boolean)) {
    const c = parseChord(token, defaultFlats);
    c ? chords.push(c) : errors.push(token);
  }
  return { chords, errors };
}

// ---- Note-name parsing: "G4", "F#", "Bb3", "D♯5" ----

export const NOTE_MIN = 36; // C2
export const NOTE_MAX = 95; // B6

/** Parse one note name (octave 4 = middle C's octave, used when none is given). Returns { midi, flats } or null. */
export function parseNote(text, defaultFlats = false) {
  // A capital B also counts as a flat: phone keyboards that type in capitals turn "Bb" into "BB".
  const m = String(text).trim().match(/^([A-Ga-g])([#♯b♭B]?)(\d?)$/);
  if (!m) return null;
  const shift = ACCIDENTAL[m[2] === 'B' ? 'b' : m[2]];
  const midi = 12 * ((m[3] === '' ? 4 : +m[3]) + 1) + LETTERS[m[1].toUpperCase()] + shift;
  if (midi < NOTE_MIN || midi > NOTE_MAX) return null;
  return { midi, flats: shift ? shift < 0 : defaultFlats };
}

/** Parse "G4 D5 A4" / "G#, D#5, A#". Returns { notes, errors }. */
export function parseNotes(text, defaultFlats = false) {
  const notes = [];
  const errors = [];
  for (const token of String(text).split(/[\s,|]+/).filter(Boolean)) {
    const n = parseNote(token, defaultFlats);
    n ? notes.push(n) : errors.push(token);
  }
  return { notes, errors };
}
