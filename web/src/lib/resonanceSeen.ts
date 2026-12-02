/**
 * Whether this browser has opened this year's Resonance, so the sidebar can
 * mark it new until it has been seen. Kept on the device only.
 */
const KEY = "resonate.resonance.seen";

export function resonanceSeen(year: number): boolean {
  try {
    return window.localStorage.getItem(KEY) === String(year);
  } catch {
    return false;
  }
}

export function markResonanceSeen(year: number) {
  try {
    window.localStorage.setItem(KEY, String(year));
    window.dispatchEvent(new Event("resonance-seen"));
  } catch {
    // A private window may refuse storage; the badge just stays.
  }
}

/** Calls back when this device marks a year seen (for useSyncExternalStore). */
export function subscribeResonanceSeen(callback: () => void) {
  window.addEventListener("resonance-seen", callback);
  return () => window.removeEventListener("resonance-seen", callback);
}
