// Ukulele tuning and chord shapes. Pure functions, no audio.

/** Standard re-entrant tuning, listed from the top string (4th, nearest your face) to the bottom (1st). */
export const UKE_STRINGS = [67, 60, 64, 69]; // G4 C4 E4 A4
export const UKE_STRING_NAMES = ['G', 'C', 'E', 'A'];

const MAX_FRET = 7;
const MAX_SPAN = 3; // a comfortable stretch for one hand

/**
 * Finds a playable chord shape: one fret per string (top → bottom), every string sounding a chord tone.
 * Prefers shapes that contain every chord tone (root first), sit low on the neck and need little stretch,
 * which reproduces the standard shapes (C 0003, G 0232, Am 2000, F 2010, G7 0212, …).
 * @param {number[]} pcs chord pitch classes, root first
 * @returns {number[]} frets for strings G, C, E, A
 */
export function ukeShape(pcs) {
  const tones = new Set(pcs.map((p) => ((p % 12) + 12) % 12));
  const root = ((pcs[0] % 12) + 12) % 12;
  const options = UKE_STRINGS.map((open) => {
    const frets = [];
    for (let f = 0; f <= MAX_FRET; f++) if (tones.has((open + f) % 12)) frets.push(f);
    return frets;
  });
  let best = null;
  let bestScore = Infinity;
  const walk = (i, frets) => {
    if (i === UKE_STRINGS.length) {
      const fretted = frets.filter((f) => f > 0);
      const span = fretted.length ? Math.max(...fretted) - Math.min(...fretted) : 0;
      if (span > MAX_SPAN) return;
      const covered = new Set(frets.map((f, s) => (UKE_STRINGS[s] + f) % 12));
      let missing = 0;
      for (const t of tones) if (!covered.has(t)) missing++;
      const score =
        missing * 100 +
        (covered.has(root) ? 0 : 60) +
        frets.reduce((a, b) => a + b, 0) +
        span * 3 +
        Math.max(0, ...frets) * 2;
      if (score < bestScore) {
        bestScore = score;
        best = [...frets];
      }
      return;
    }
    for (const f of options[i]) {
      frets.push(f);
      walk(i + 1, frets);
      frets.pop();
    }
  };
  walk(0, []);
  return best ?? [0, 0, 0, 0];
}

/** MIDI notes each string sounds for a shape, top string first. */
export const shapeNotes = (frets, octave = 0) => frets.map((f, i) => UKE_STRINGS[i] + f + 12 * octave);
