/**
 * The one place that decides whether a track is a listener's own device file
 * or a platform track (#2508).
 *
 * The two share a client type, so scattered checks on optional fields
 * (`catalogTrackId`, `remoteUrl`, `blobKey`) drift apart and let a local file
 * act like a release. Ask these helpers instead.
 */
type TrackIdentityFields = {
    id: string;
    source?: "local" | "remote";
    catalogTrackId?: string | null;
    blobKey?: string;
    remoteUrl?: string;
};

/** A device-local file the listener added, as opposed to a platform track. */
export function isLocalFileTrack(track: Pick<TrackIdentityFields, "source">): boolean {
    return track.source === "local";
}

/**
 * The catalog track id behind a library entry, or null for a device file or
 * an entry with no catalog identity. Use it for anything that leaves the
 * device: analytics, saved queues, playlists other people see, AI DJ seeds.
 */
export function catalogTrackIdOf(track: TrackIdentityFields): string | null {
    if (isLocalFileTrack(track)) return null;
    if (track.catalogTrackId) return track.catalogTrackId;
    // Rows cached before `source` was recorded: an in-browser copy is local.
    if (track.blobKey) return null;
    return track.source === "remote" || track.remoteUrl ? track.id : null;
}

/**
 * Whether a bare library id names a device file. Device files carry client ids
 * of the form `local_<time>_<random>` (the server enforces the prefix), so a
 * caller holding only an id can still keep it on the device (#2507).
 */
export function isLocalFileTrackId(id: string | null | undefined): boolean {
    return typeof id === "string" && id.startsWith("local_");
}

/** A platform track with a catalog identity. */
export function isCatalogTrack(track: TrackIdentityFields): boolean {
    return catalogTrackIdOf(track) !== null;
}

/**
 * Whether a library row is one of the listener's own files. Unlike
 * {@link isLocalFileTrack} it also counts rows cached before `source` was
 * recorded that hold an in-browser copy.
 */
export function isOwnFileTrack(track: Pick<TrackIdentityFields, "source" | "blobKey">): boolean {
    return isLocalFileTrack(track) || (!track.source && Boolean(track.blobKey));
}

/**
 * The situations a library track can be in. Exactly one holds at a time:
 *
 * - `catalog`: an artist's release on Resonate. Streams on every device, and
 *   its plays count for the artist.
 * - `stem`: a part of a release the listener bought or listed. Also Resonate's.
 * - `device_file`: the listener's own file, read from a folder on a device. It
 *   plays only where that folder is, is private, and is never counted.
 * - `everywhere_file`: the listener's own file with a private online copy that
 *   is ready. It plays on all their devices, is private, and is never counted.
 *
 * A file whose copy is still being sent or prepared, or failed, is a
 * `device_file` until the copy is ready. Moving between the two own-file
 * kinds never changes `source`, the id, or anything about counting.
 */
export type LibraryTrackKind = "catalog" | "stem" | "device_file" | "everywhere_file";

/** The two kinds that are the listener's own music: private and never counted. */
export const OWN_FILE_KINDS: ReadonlySet<LibraryTrackKind> = new Set(["device_file", "everywhere_file"]);

type TrackKindFields = Pick<TrackIdentityFields, "source" | "blobKey"> & {
    stemType?: string | null;
    onlineCopy?: { status: string } | null;
};

/**
 * Which situation a library track is in. Own file or not is decided first and
 * by `source` alone, so no other field (a catalog id, a stream address, an
 * online copy) can move a track across that line.
 */
export function libraryTrackKind(track: TrackKindFields): LibraryTrackKind {
    if (isOwnFileTrack(track)) return track.onlineCopy?.status === "ready" ? "everywhere_file" : "device_file";
    return track.stemType ? "stem" : "catalog";
}

/** The library's "where is it from" filter: everything, platform tracks, or the listener's own files. */
export type LibraryOriginFilter = "all" | "catalog" | "local";

export const LIBRARY_ORIGIN_FILTERS: ReadonlyArray<{ value: LibraryOriginFilter; label: string }> = [
    { value: "all", label: "All" },
    { value: "catalog", label: "Resonate" },
    { value: "local", label: "My files" },
];

export function matchesLibraryOriginFilter(
    track: Pick<TrackIdentityFields, "source" | "blobKey">,
    filter: LibraryOriginFilter,
): boolean {
    if (filter === "all") return true;
    return isOwnFileTrack(track) === (filter === "local");
}
