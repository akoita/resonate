/**
 * What a signed-in person keeps (their library, their playlists) can change on
 * another of their devices, or through an assistant acting for them, while a
 * list of it is on screen here. The server says which area changed and nothing
 * more; surfaces that show that area read it again. Nobody should have to
 * leave a page and come back, or reload it, to see what they did elsewhere.
 */
export type AccountArea = "library" | "playlists";

export const ACCOUNT_AREAS: readonly AccountArea[] = ["library", "playlists"];

const EVENT_PREFIX = "resonate:account-changed-elsewhere:";

/** Called by the live-updates connection; surfaces only subscribe. */
export function announceAccountChangedElsewhere(area: AccountArea): void {
  // Some test and worker globals stub `window` without events.
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  window.dispatchEvent(new Event(EVENT_PREFIX + area));
}

export function subscribeAccountChangedElsewhere(area: AccountArea, listener: () => void): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return () => {};
  window.addEventListener(EVENT_PREFIX + area, listener);
  return () => window.removeEventListener(EVENT_PREFIX + area, listener);
}
