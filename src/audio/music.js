// Music theory helpers: note naming, scales, chords. Pure functions, no audio.

const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

/** Keys offered in the UI. `flats` decides spelling (B♭ vs A♯). */
export const KEYS = {
  C: { pc: 0, flats: false },
  G: { pc: 7, flats: false },
  D: { pc: 2, flats: false },
  A: { pc: 9, flats: false },
  F: { pc: 5, flats: true },
  'B♭': { pc: 10, flats: true },
};

export const SCALES = {
  major: { label: 'Major · 1.5 octaves', steps: [0, 2, 4, 5, 7, 9, 11], count: 12 },
  pentatonic: { label: 'Major pentatonic · 2 octaves', steps: [0, 2, 4, 7, 9], count: 11 },
  minor: { label: 'Natural minor · 1.5 octaves', steps: [0, 2, 3, 5, 7, 8, 10], count: 12 },
};

const mod12 = (n) => ((n % 12) + 12) % 12;

export const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const pcName = (pc, flats = false) => (flats ? FLATS : SHARPS)[mod12(pc)];
export const noteName = (m, flats = false) => pcName(m, flats) + (Math.floor(m / 12) - 1);

/** Should this key/scale combination be spelled with flats? */
export function useFlats(keyId, scaleId) {
  const key = KEYS[keyId] ?? KEYS.C;
  if (scaleId === 'minor') return key.pc !== 9; // C/G/D/F/B♭ minor are flat keys; A minor has none
  return key.flats;
}

/** Returns [{ midi, degree }] for the playable scale keys. */
export function buildScale(keyId, scaleId) {
  const root = (KEYS[keyId] ?? KEYS.C).pc;
  const { steps, count } = SCALES[scaleId] ?? SCALES.major;
  const baseOctave = root >= 7 ? 3 : 4; // keep the range roughly C4–G5
  const base = 12 * (baseOctave + 1) + root;
  const out = [];
  for (let i = 0; i < count; i++) {
    const oct = Math.floor(i / steps.length);
    const degree = i % steps.length;
    out.push({ midi: base + 12 * oct + steps[degree], degree });
  }
  return out;
}

const QUALITIES = {
  maj: { suffix: '', intervals: [0, 4, 7] },
  min: { suffix: 'm', intervals: [0, 3, 7] },
  dom7: { suffix: '7', intervals: [0, 4, 7, 10] },
};

// Ordered so that the first four in C are exactly C, G, F, Am.
const DEGREES = [
  { offset: 0, quality: 'maj', roman: 'I' },
  { offset: 7, quality: 'maj', roman: 'V' },
  { offset: 5, quality: 'maj', roman: 'IV' },
  { offset: 9, quality: 'min', roman: 'vi' },
  { offset: 2, quality: 'min', roman: 'ii' },
  { offset: 4, quality: 'min', roman: 'iii' },
  { offset: 7, quality: 'dom7', roman: 'V7' },
];

/** Bass note in a low but not muddy range (E2–D♯3), Stradella-style. */
const bassFor = (pc) => 36 + mod12(pc) + (mod12(pc) < 4 ? 12 : 0);

/** Diatonic chord buttons for a major key: bass note + close-voiced triad in C4–B4. */
export function buildChords(keyId) {
  const key = KEYS[keyId] ?? KEYS.C;
  return DEGREES.map((d) => {
    const r = mod12(key.pc + d.offset);
    const q = QUALITIES[d.quality];
    const upper = [...new Set(q.intervals.map((i) => 60 + mod12(r + i)))].sort((a, b) => a - b);
    return {
      id: `chord-${d.roman}`,
      name: pcName(r, key.flats) + q.suffix,
      roman: d.roman,
      quality: d.quality,
      notes: [bassFor(r), ...upper],
    };
  });
}

/** Root + fifth bass drone for the current key. */
export function buildDrone(keyId) {
  const pc = (KEYS[keyId] ?? KEYS.C).pc;
  const root = bassFor(pc);
  return [root, root + 7];
}
