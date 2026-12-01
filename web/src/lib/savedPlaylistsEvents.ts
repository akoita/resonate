/**
 * Saved playlists (someone else's public playlists kept in the library) can
 * change on one surface while another shows them: the Session Dock's
 * Playlists tab stays mounted while the Library or a playlist page saves or
 * removes one. Surfaces that change the list announce it; lists refresh.
 */
export const SAVED_PLAYLISTS_CHANGED_EVENT = "resonate:saved-playlists-changed";

export function notifySavedPlaylistsChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(SAVED_PLAYLISTS_CHANGED_EVENT));
}

export function subscribeSavedPlaylistsChanged(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(SAVED_PLAYLISTS_CHANGED_EVENT, listener);
  return () => window.removeEventListener(SAVED_PLAYLISTS_CHANGED_EVENT, listener);
}
