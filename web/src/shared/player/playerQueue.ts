import type { LocalTrack } from "./track";

export interface QueueBatchResult {
  queue: LocalTrack[];
  added: LocalTrack[];
  skipped: LocalTrack[];
}

/** Add unique tracks in input order, keeping the existing queue unchanged. */
export function appendQueueTracks(
  queue: readonly LocalTrack[],
  tracks: readonly LocalTrack[],
): QueueBatchResult {
  return addQueueTracksAt(queue, tracks, queue.length);
}

/**
 * Add unique tracks immediately after the current item. `currentIndex` is
 * clamped so an empty queue or stale persisted index remains safe.
 */
export function insertQueueTracksNext(
  queue: readonly LocalTrack[],
  currentIndex: number,
  tracks: readonly LocalTrack[],
): QueueBatchResult {
  const insertionIndex = Math.min(
    queue.length,
    Math.max(0, Math.trunc(currentIndex) + 1),
  );
  const incoming = uniqueTracks(tracks);
  const currentTrackId = queue[Math.max(0, insertionIndex - 1)]?.id;
  const requestedIds = new Set(incoming.map((track) => track.id));
  if (currentTrackId) requestedIds.delete(currentTrackId);

  const requested = incoming
    .filter((track) => track.id !== currentTrackId)
    .map((track) => queue.find((queued) => queued.id === track.id) ?? track);
  const withoutRequested = queue.filter((track) => !requestedIds.has(track.id));
  const adjustedInsertionIndex = Math.min(insertionIndex, withoutRequested.length);
  const nextQueue = [
    ...withoutRequested.slice(0, adjustedInsertionIndex),
    ...requested,
    ...withoutRequested.slice(adjustedInsertionIndex),
  ];
  const unchanged = nextQueue.length === queue.length
    && nextQueue.every((track, index) => track.id === queue[index]?.id);

  return {
    queue: nextQueue,
    added: unchanged ? [] : requested,
    skipped: [
      ...incoming.filter((track) => track.id === currentTrackId),
      ...(unchanged ? requested : []),
    ],
  };
}

export interface QueueRemovalResult {
  queue: LocalTrack[];
  /** Index of the track that should now be current, or -1 when empty. */
  currentIndex: number;
  /** The track that was current was among the removed ones. */
  currentRemoved: boolean;
}

/**
 * Remove several queue positions at once. The current track keeps playing
 * when it survives; when it is removed, the first surviving track after it
 * (else the last one) becomes current, as for a single removal.
 */
export function removeQueueIndices(
  queue: readonly LocalTrack[],
  currentIndex: number,
  indices: readonly number[],
): QueueRemovalResult {
  const removed = new Set(indices.filter((index) => index >= 0 && index < queue.length));
  const nextQueue = queue.filter((_, index) => !removed.has(index));
  if (nextQueue.length === 0) return { queue: [], currentIndex: -1, currentRemoved: removed.has(currentIndex) };
  if (currentIndex < 0) return { queue: nextQueue, currentIndex: -1, currentRemoved: false };
  const removedBefore = [...removed].filter((index) => index < currentIndex).length;
  const currentRemoved = removed.has(currentIndex);
  const shifted = Math.max(0, currentIndex - removedBefore);
  return {
    queue: nextQueue,
    currentIndex: Math.min(shifted, nextQueue.length - 1),
    currentRemoved,
  };
}

/** Every queue position except the current track: what Clear queue removes. */
export function clearQueueIndices(queueLength: number, currentIndex: number): number[] {
  const indices: number[] = [];
  for (let index = 0; index < queueLength; index += 1) {
    if (index !== currentIndex) indices.push(index);
  }
  return indices;
}

/**
 * Undo for Clear queue stays on offer only while the queue is still exactly
 * what the clear left: the kept track alone, or nothing. Any later add,
 * removal or new play makes the snapshot stale, so Undo goes away.
 */
export function canUndoQueueClear(
  keptTrackId: string | null,
  queue: readonly LocalTrack[],
): boolean {
  if (keptTrackId === null) return queue.length === 0;
  return queue.length === 1 && queue[0].id === keptTrackId;
}

function addQueueTracksAt(
  queue: readonly LocalTrack[],
  tracks: readonly LocalTrack[],
  insertionIndex: number,
): QueueBatchResult {
  const seenIds = new Set(queue.map((track) => track.id));
  const added: LocalTrack[] = [];
  const skipped: LocalTrack[] = [];

  for (const track of tracks) {
    if (seenIds.has(track.id)) {
      skipped.push(track);
      continue;
    }
    seenIds.add(track.id);
    added.push(track);
  }

  return {
    queue: [
      ...queue.slice(0, insertionIndex),
      ...added,
      ...queue.slice(insertionIndex),
    ],
    added,
    skipped,
  };
}

export interface ShuffleCycleState {
  /** Playback route, including entries from earlier completed cycles. */
  history: string[];
  /** Currently selected entry in history, or -1 before playback starts. */
  position: number;
  /** Unique IDs already played in the active shuffle cycle. */
  played: string[];
}

export interface ShuffleNavigationResult {
  trackId: string | null;
  state: ShuffleCycleState;
}

export type ShuffleRandom = () => number;

export function createShuffleCycleState(
  currentTrackId: string | null = null,
): ShuffleCycleState {
  return currentTrackId
    ? { history: [currentTrackId], position: 0, played: [currentTrackId] }
    : { history: [], position: -1, played: [] };
}

/**
 * Reconcile persisted shuffle state against the live queue. Removed tracks are
 * discarded; the current track is always recorded as played.
 */
export function reconcileShuffleCycle(
  state: ShuffleCycleState,
  eligibleTrackIds: readonly string[],
  currentTrackId: string | null,
): ShuffleCycleState {
  const eligible = uniqueIds(eligibleTrackIds);
  const eligibleSet = new Set(eligible);
  const history = state.history.filter((id) => eligibleSet.has(id));
  const played = uniqueIds(state.played.filter((id) => eligibleSet.has(id)));
  let position = history.length === 0
    ? -1
    : Math.min(Math.max(Math.trunc(state.position), 0), history.length - 1);

  if (currentTrackId && eligibleSet.has(currentTrackId)) {
    const currentPosition = findClosestHistoryPosition(
      history,
      currentTrackId,
      position,
    );
    if (currentPosition >= 0) {
      position = currentPosition;
    } else {
      history.splice(position + 1);
      history.push(currentTrackId);
      position = history.length - 1;
    }
    if (!played.includes(currentTrackId)) played.push(currentTrackId);
  }

  return { history, position, played };
}

export function shuffleNext(
  state: ShuffleCycleState,
  eligibleTrackIds: readonly string[],
  currentTrackId: string | null,
  options: { repeatAll?: boolean; random?: ShuffleRandom } = {},
): ShuffleNavigationResult {
  const eligible = uniqueIds(eligibleTrackIds);
  const reconciled = reconcileShuffleCycle(state, eligible, currentTrackId);

  // Moving back does not erase the known future route. Next retraces it first.
  if (reconciled.position + 1 < reconciled.history.length) {
    const position = reconciled.position + 1;
    return {
      trackId: reconciled.history[position],
      state: { ...reconciled, position },
    };
  }

  let played = reconciled.played;
  let candidates = eligible.filter((id) => !played.includes(id));
  if (candidates.length === 0 && options.repeatAll && eligible.length > 0) {
    // A new cycle must include every item again. Avoid an immediate repeat,
    // but don't mark the previous cycle's final item as already heard.
    played = [];
    candidates = eligible.filter((id) => id !== currentTrackId);
    if (candidates.length === 0 && eligible.length === 1) {
      candidates = eligible;
    }
  }

  if (candidates.length === 0) {
    return { trackId: null, state: { ...reconciled, played } };
  }

  const trackId = candidates[randomIndex(options.random ?? Math.random, candidates.length)];
  const history = reconciled.history.slice(0, reconciled.position + 1);
  history.push(trackId);
  return {
    trackId,
    state: {
      history,
      position: history.length - 1,
      played: uniqueIds([...played, trackId]),
    },
  };
}

export function shufflePrevious(
  state: ShuffleCycleState,
  eligibleTrackIds: readonly string[],
  currentTrackId: string | null,
): ShuffleNavigationResult {
  const reconciled = reconcileShuffleCycle(
    state,
    eligibleTrackIds,
    currentTrackId,
  );
  if (reconciled.position <= 0) {
    return { trackId: null, state: reconciled };
  }
  const position = reconciled.position - 1;
  return {
    trackId: reconciled.history[position],
    state: { ...reconciled, position },
  };
}

function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

function uniqueTracks(tracks: readonly LocalTrack[]): LocalTrack[] {
  const seen = new Set<string>();
  return tracks.filter((track) => {
    if (seen.has(track.id)) return false;
    seen.add(track.id);
    return true;
  });
}

function findClosestHistoryPosition(
  history: readonly string[],
  trackId: string,
  position: number,
): number {
  if (history[position] === trackId) return position;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (history[index] === trackId) return index;
  }
  return -1;
}

function randomIndex(random: ShuffleRandom, length: number): number {
  const value = random();
  if (!Number.isFinite(value)) return 0;
  return Math.min(length - 1, Math.max(0, Math.floor(value * length)));
}

export interface QueuePositionResult {
  queue: LocalTrack[];
  /** Where the track that was current now sits, or -1 when none was. */
  currentIndex: number;
}

/**
 * Move one queue row to a gap. `gap` counts the spaces between rows in the
 * queue as it is now: 0 is before the first row, `queue.length` after the
 * last. The current track keeps playing wherever it ends up.
 */
export function moveQueueTrack(
  queue: readonly LocalTrack[],
  currentIndex: number,
  from: number,
  gap: number,
): QueuePositionResult {
  const currentTrackId = queue[currentIndex]?.id ?? null;
  if (from < 0 || from >= queue.length) return { queue: [...queue], currentIndex };
  const clampedGap = Math.min(queue.length, Math.max(0, Math.trunc(gap)));
  const target = clampedGap > from ? clampedGap - 1 : clampedGap;
  if (target === from) return { queue: [...queue], currentIndex };
  const next = [...queue];
  const [moved] = next.splice(from, 1);
  next.splice(target, 0, moved);
  return {
    queue: next,
    currentIndex: currentTrackId ? next.findIndex((track) => track.id === currentTrackId) : -1,
  };
}

/**
 * Put tracks at a gap in the queue (see `moveQueueTrack`). A track that is
 * already queued moves there instead of appearing twice; the current track
 * stays where it is.
 */
export function insertQueueTracksAtGap(
  queue: readonly LocalTrack[],
  currentIndex: number,
  tracks: readonly LocalTrack[],
  gap: number,
): QueueBatchResult & { currentIndex: number } {
  const currentTrackId = queue[currentIndex]?.id ?? null;
  const clampedGap = Math.min(queue.length, Math.max(0, Math.trunc(gap)));
  const incoming = uniqueTracks(tracks).filter((track) => track.id !== currentTrackId);
  const skipped = uniqueTracks(tracks).filter((track) => track.id === currentTrackId);
  const requestedIds = new Set(incoming.map((track) => track.id));
  const requested = incoming.map((track) => queue.find((queued) => queued.id === track.id) ?? track);
  const removedBeforeGap = queue.slice(0, clampedGap).filter((track) => requestedIds.has(track.id)).length;
  const withoutRequested = queue.filter((track) => !requestedIds.has(track.id));
  const at = clampedGap - removedBeforeGap;
  const nextQueue = [...withoutRequested.slice(0, at), ...requested, ...withoutRequested.slice(at)];
  const unchanged = nextQueue.length === queue.length
    && nextQueue.every((track, index) => track.id === queue[index]?.id);
  return {
    queue: nextQueue,
    added: unchanged ? [] : requested,
    skipped: [...skipped, ...(unchanged ? requested : [])],
    currentIndex: currentTrackId ? nextQueue.findIndex((track) => track.id === currentTrackId) : -1,
  };
}

/** Past this point in a song, Previous starts the song again instead of leaving it. */
export const PREVIOUS_RESTART_AFTER_SECONDS = 3;

/**
 * What one press of Previous does: start the playing song again, or, when it
 * has only just begun, go to the song before it.
 */
export function previousPressAction(
  currentTimeSeconds: number | null | undefined,
): "restart" | "previous" {
  return typeof currentTimeSeconds === "number" &&
    Number.isFinite(currentTimeSeconds) &&
    currentTimeSeconds > PREVIOUS_RESTART_AFTER_SECONDS
    ? "restart"
    : "previous";
}
