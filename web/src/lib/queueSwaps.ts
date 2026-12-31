/**
 * The queue follows a swap (#3180): a file the listener just swapped for the
 * artist's release gives its place in the queue to that release, so the next
 * time it comes up the play counts for the artist.
 */
import type { LocalTrack } from "../shared/player/track";

/**
 * The queue with each of these files replaced, in place, by the artist's
 * version. The track that is playing is left alone: nothing is cut off, and
 * it is the artist's version the next time. A release already in the queue is
 * not added twice: the file's line goes instead.
 */
export function replaceQueueTracks(
    queue: readonly LocalTrack[],
    currentIndex: number,
    artistVersions: ReadonlyMap<string, LocalTrack>,
): { queue: LocalTrack[]; currentIndex: number; changed: boolean } {
    const current = queue[currentIndex] ?? null;
    const present = new Set(queue.filter((track, index) => index === currentIndex || !artistVersions.has(track.id)).map((track) => track.id));
    const next: LocalTrack[] = [];
    let changed = false;
    for (const [index, track] of queue.entries()) {
        const artistVersion = index === currentIndex ? undefined : artistVersions.get(track.id);
        if (!artistVersion) {
            next.push(track);
            continue;
        }
        changed = true;
        if (present.has(artistVersion.id)) continue;
        present.add(artistVersion.id);
        next.push(artistVersion);
    }
    if (!changed) return { queue: [...queue], currentIndex, changed: false };
    return { queue: next, currentIndex: current ? next.indexOf(current) : currentIndex, changed: true };
}
