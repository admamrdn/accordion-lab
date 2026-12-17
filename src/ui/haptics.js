// Subtle haptic feedback. Android Chrome supports navigator.vibrate; iOS Safari silently ignores it.
export const hapticsSupported = typeof navigator !== 'undefined' && 'vibrate' in navigator;

export function haptic(pattern = 10) {
  if (!hapticsSupported) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    /* ignore */
  }
}
