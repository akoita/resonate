import { useEffect, useSyncExternalStore } from "react";
import { listSavedPlaylistsAPI } from "./api";
import { subscribeSavedPlaylistsChanged } from "./savedPlaylistsEvents";

/**
 * Which public playlists the signed-in listener has saved to their library,
 * as `source playlist id -> saved record id`. Catalog cards read it to offer
 * "Save to library" or "Remove from library" without each card fetching the
 * list: one request per token, refreshed whenever a surface announces a
 * change through `notifySavedPlaylistsChanged`.
 */
export type SavedPlaylistIndex = ReadonlyMap<string, string>;

const EMPTY: SavedPlaylistIndex = new Map();

let currentToken: string | null = null;
let index: SavedPlaylistIndex = EMPTY;
let loading: Promise<void> | null = null;
let loadedFor: string | null = null;
let generation = 0;
const listeners = new Set<() => void>();
let unsubscribeChanges: (() => void) | null = null;

function emit() {
  for (const listener of listeners) listener();
}

function load(token: string): Promise<void> {
  const run = ++generation;
  loading = listSavedPlaylistsAPI(token)
    .then((saved) => {
      if (run !== generation || token !== currentToken) return;
      index = new Map(saved.map((entry) => [entry.id, entry.savedPlaylistId]));
      loadedFor = token;
      emit();
    })
    .catch(() => {
      // Keep what is known; the next change or token retries.
    })
    .finally(() => {
      if (run === generation) loading = null;
    });
  return loading;
}

/** Point the index at a token (null when signed out) and load it once. */
export function syncSavedPlaylistIndex(token: string | null): void {
  if (token === currentToken && (!token || loading || loadedFor === token)) return;
  if (token !== currentToken) {
    currentToken = token;
    index = EMPTY;
    loadedFor = null;
    generation++;
    loading = null;
    emit();
  }
  if (token) void load(token);
}

/** Record a save or removal right away, before the refresh lands. */
export function setSavedPlaylistEntry(sourcePlaylistId: string, savedPlaylistId: string | null): void {
  const next = new Map(index);
  if (savedPlaylistId) next.set(sourcePlaylistId, savedPlaylistId);
  else next.delete(sourcePlaylistId);
  index = next;
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!unsubscribeChanges) {
    unsubscribeChanges = subscribeSavedPlaylistsChanged(() => {
      if (currentToken) void load(currentToken);
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && unsubscribeChanges) {
      unsubscribeChanges();
      unsubscribeChanges = null;
    }
  };
}

/** The current index, outside React. */
export const readSavedPlaylistIndex = (): SavedPlaylistIndex => index;
const getSnapshot = readSavedPlaylistIndex;
const getServerSnapshot = () => EMPTY;

/** The saved-playlist index for this token; loads it on first use. */
export function useSavedPlaylistIndex(token: string | null, enabled = true): SavedPlaylistIndex {
  useEffect(() => {
    if (enabled) syncSavedPlaylistIndex(token);
  }, [enabled, token]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return enabled && token ? snapshot : EMPTY;
}

/** Test hook: forget the cached index and token. */
export function resetSavedPlaylistIndexForTests(): void {
  currentToken = null;
  index = EMPTY;
  loadedFor = null;
  loading = null;
  generation++;
}
