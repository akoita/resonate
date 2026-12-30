/**
 * The listener's own files whose place an artist's release takes (#3180).
 *
 * A swap is one line on the account: "play this release wherever that file
 * is". The file, its online copy and every playlist stay as they were, so the
 * file is back the moment the swap is taken back, or by itself while the
 * release does not play. The server leaves such a swap out of its answers, so
 * nothing here needs to know why a release stopped playing.
 */
import { listCatalogSwapsAPI, restoreOwnFilesAPI, swapForCatalogAPI } from "./api";
import type { CatalogSwap } from "../shared/api/types";
import type { LocalTrack } from "../shared/player/track";
import { notifyLibraryTracksChanged } from "./libraryTracksEvents";
import { isLocalFileTrack } from "./trackIdentity";

/** Shared for a moment: a playlist asks about each of its songs at once. */
const SWAPS_MS = 15_000;
export const CATALOG_SWAPS_CHANGED_EVENT = "resonate:catalog-swaps-changed";

let swaps: { token: string; at: number; byFile: Promise<Map<string, string>> } | null = null;

function getToken(): string | null {
    if (typeof window === "undefined") return null;
    return localStorage.getItem("resonate.token");
}

/** A device that cannot reach the account does not wait on it for each song. */
const SWAPS_WAIT_MS = 4_000;

/** The swaps in force, by file id. Empty when signed out or when the account cannot be reached. */
export async function listCatalogSwaps(): Promise<ReadonlyMap<string, string>> {
    const token = getToken();
    if (!token) return new Map();
    if (!swaps || swaps.token !== token || Date.now() - swaps.at > SWAPS_MS) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const answer = listCatalogSwapsAPI(token).then((found) =>
            new Map(found.swaps.map((swap) => [swap.trackId, swap.catalogTrackId])));
        const tooLate = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("The account took too long to answer")), SWAPS_WAIT_MS);
        });
        swaps = {
            token,
            at: Date.now(),
            // Not knowing is not a swap: the listener's own file plays. The answer, empty
            // or not, is kept for a moment, so a playlist of files asks once, not per song.
            byFile: Promise.race([answer, tooLate])
                .catch(() => new Map<string, string>())
                .finally(() => clearTimeout(timer)),
        };
    }
    return swaps.byFile;
}

/** The release that plays in place of this file right now, when there is one. */
export async function artistVersionIdFor(fileId: string): Promise<string | null> {
    // Only a file of the listener's own can be swapped: nothing to ask for any other id.
    if (!fileId.startsWith("local_")) return null;
    return (await listCatalogSwaps()).get(fileId) ?? null;
}

/**
 * A playlist keeps the file's id while the artist's release plays in its place,
 * and what is on screen carries the release's id. These are the playlist's own
 * entries for the ids a listener acted on: the id itself when the playlist
 * holds it, else the swapped file that the release stands in for there.
 */
export function playlistEntriesFor(
    playlistTrackIds: readonly string[],
    shownIds: readonly string[],
    swapsByFile: ReadonlyMap<string, string>,
): Set<string> {
    const held = new Set(playlistTrackIds);
    const entries = new Set<string>();
    for (const shown of shownIds) {
        if (held.has(shown)) {
            entries.add(shown);
            continue;
        }
        for (const id of playlistTrackIds) if (swapsByFile.get(id) === shown) entries.add(id);
    }
    return entries;
}

/** What is known was read before a change: ask again next time. */
export function forgetCatalogSwaps(): void {
    swaps = null;
}

/**
 * True for one of the listener's own files while an artist's release plays in
 * its place. It is still their file (`source: "local"`, with its online copy);
 * it is only left out of what the Library shows.
 */
export function isReplacedByArtistVersion(track: Pick<LocalTrack, "source" | "stemType" | "replacedBy">): boolean {
    // A separated part of a song is never swapped, whatever the row carries.
    return isLocalFileTrack(track) && !track.stemType && Boolean(track.replacedBy?.catalogTrackId);
}

/** The library as it is shown: without the files an artist's release stands in for. */
export function withoutReplacedFiles<T extends Pick<LocalTrack, "source" | "stemType" | "replacedBy">>(tracks: readonly T[]): T[] {
    return tracks.filter((track) => !isReplacedByArtistVersion(track));
}

function announce(changed: CatalogSwapChange): void {
    forgetCatalogSwaps();
    notifyLibraryTracksChanged();
    if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
    window.dispatchEvent(new CustomEvent<CatalogSwapChange>(CATALOG_SWAPS_CHANGED_EVENT, { detail: changed }));
}

/** `swapped`: file id to release track id. `restored`: file ids that are themselves again. */
export type CatalogSwapChange = { swapped: CatalogSwap[]; restored: string[] };

/** Plays the artists' releases in place of these files. Answers with the pairs that were swapped. */
export async function swapForArtistVersions(pairs: CatalogSwap[], token: string): Promise<CatalogSwap[]> {
    if (pairs.length === 0) return [];
    const { swapped } = await swapForCatalogAPI(token, pairs);
    const done = new Set(swapped);
    const result = pairs.filter((pair) => done.has(pair.trackId));
    announce({ swapped: result, restored: [] });
    return result;
}

/** The listener's own files take their place back. Answers with the ids that were restored. */
export async function restoreOwnFiles(trackIds: string[], token: string): Promise<string[]> {
    if (trackIds.length === 0) return [];
    const { restored } = await restoreOwnFilesAPI(token, trackIds);
    announce({ swapped: [], restored });
    return restored;
}

export function subscribeCatalogSwapsChanged(listener: (change: CatalogSwapChange) => void): () => void {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return () => {};
    const handle = (event: Event) => listener((event as CustomEvent<CatalogSwapChange>).detail);
    window.addEventListener(CATALOG_SWAPS_CHANGED_EVENT, handle);
    return () => window.removeEventListener(CATALOG_SWAPS_CHANGED_EVENT, handle);
}
