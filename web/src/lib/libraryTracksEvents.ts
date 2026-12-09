/**
 * Saved library tracks can change on one surface while another shows whether
 * they are saved: a catalog card's "Save to library" button stays mounted
 * while the Library page or a release page adds or removes tracks. The
 * library store announces every save and removal; listeners refresh.
 */
export const LIBRARY_TRACKS_CHANGED_EVENT = "resonate:library-tracks-changed";

export function notifyLibraryTracksChanged(): void {
  // Some test and worker globals stub `window` without events.
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  window.dispatchEvent(new Event(LIBRARY_TRACKS_CHANGED_EVENT));
}

export function subscribeLibraryTracksChanged(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return () => {};
  window.addEventListener(LIBRARY_TRACKS_CHANGED_EVENT, listener);
  return () => window.removeEventListener(LIBRARY_TRACKS_CHANGED_EVENT, listener);
}
