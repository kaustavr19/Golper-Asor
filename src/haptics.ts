// A light tap on touch devices that support it (Android browsers; iOS Safari
// has no vibration API, so this quietly does nothing there).
type Strength = "light" | "medium";

const PATTERNS: Record<Strength, number | number[]> = { light: 8, medium: 16 };

export function haptic(strength: Strength = "light") {
  if (typeof navigator === "undefined" || !("vibrate" in navigator)) return;
  if (!window.matchMedia("(pointer: coarse)").matches) return;
  try {
    navigator.vibrate(PATTERNS[strength]);
  } catch {
    // Some browsers throw before the first user gesture; a missed tap is fine.
  }
}
