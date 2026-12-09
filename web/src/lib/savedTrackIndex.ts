import { useEffect, useSyncExternalStore } from "react";
import { subscribeLibraryTracksChanged } from "./libraryTracksEvents";
import { listTracks, type LocalTrack } from "./localLibrary";

/**
 * Which catalog tracks are in the listener's library, as
 * `catalog track id -> library row id` (the server gives each saved catalog
 * track its own row id; on this device the two are the same). Release and
 * artist cards read it to show "Save to library" or "Saved" without each card
 * listing the library: one read per token, refreshed whenever the library
 * store announces a change. Signed-out listeners read this device's tracks.
 */
export type SavedTrackIndex = ReadonlyMap<string, string>;

const EMPTY: SavedTrackIndex = new Map();
const SIGNED_OUT = "\u0000signed-out";

let currentKey: string | null = null;
let index: SavedTrackIndex = EMPTY;
let loading: Promise<void> | null = null;
let loadedFor: string | null = null;
let generation = 0;
const listeners = new Set<() => void>();
let unsubscribeChanges: (() => void) | null = null;

function emit() {
  for (const listener of listeners) listener();
}

function entriesOf(tracks: readonly LocalTrack[]): Array<[string, string]> {
  return tracks.map((track) => [track.catalogTrackId ?? track.id, track.id]);
}

function load(key: string): Promise<void> {
  const run = ++generation;
  loading = listTracks()
    .then((tracks) => {
      if (run !== generation || key !== currentKey) return;
      index = new Map(entriesOf(tracks));
      loadedFor = key;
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
export function syncSavedTrackIndex(token: string | null): void {
  const key = token ?? SIGNED_OUT;
  if (key === currentKey && (loading || loadedFor === key)) return;
  if (key !== currentKey) {
    currentKey = key;
    index = EMPTY;
    loadedFor = null;
    generation++;
    loading = null;
    emit();
  }
  void load(key);
}

/** Record saved tracks (as the library returned them) right away, before the refresh lands. */
export function addSavedTracks(tracks: readonly LocalTrack[]): void {
  index = new Map([...index, ...entriesOf(tracks)]);
  emit();
}

/** Record removed catalog tracks right away, before the refresh lands. */
export function removeSavedTracks(catalogTrackIds: readonly string[]): void {
  const next = new Map(index);
  for (const id of catalogTrackIds) next.delete(id);
  index = next;
  emit();
}

/** The library row ids of these catalog tracks, for removal. */
export function savedRowIds(savedIndex: SavedTrackIndex, catalogTrackIds: readonly string[]): string[] {
  return catalogTrackIds.flatMap((id) => {
    const rowId = savedIndex.get(id);
    return rowId ? [rowId] : [];
  });
}

/** True when every one of these tracks is in the library (and there is at least one). */
export function allTracksSaved(savedIndex: SavedTrackIndex, trackIds: readonly string[]): boolean {
  return trackIds.length > 0 && trackIds.every((id) => savedIndex.has(id));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!unsubscribeChanges) {
    unsubscribeChanges = subscribeLibraryTracksChanged(() => {
      if (currentKey) void load(currentKey);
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
export const readSavedTrackIndex = (): SavedTrackIndex => index;
const getServerSnapshot = () => EMPTY;

/** The saved-track index for this token; loads it on first use. */
export function useSavedTrackIndex(token: string | null): SavedTrackIndex {
  useEffect(() => {
    syncSavedTrackIndex(token);
  }, [token]);
  return useSyncExternalStore(subscribe, readSavedTrackIndex, getServerSnapshot);
}

/** Test hook: forget the cached index and token. */
export function resetSavedTrackIndexForTests(): void {
  currentKey = null;
  index = EMPTY;
  loadedFor = null;
  loading = null;
  generation++;
}
