/**
 * Local Library - Hybrid storage for user library tracks
 *
 * Track metadata → PostgreSQL via Library API (authoritative source)
 * File handles   → IndexedDB (device-local only). The audio stays on disk:
 *                  Resonate keeps a File System Access handle and reads the
 *                  file when it plays, so the library never copies audio into
 *                  browser storage (#2503).
 * Audio blobs    → IndexedDB, legacy only: copies made before #2503. They are
 *                  dropped as soon as a rescan links the file on disk.
 * Artwork        → IndexedDB (device-local only), stored as a small thumbnail
 * Online copies  → Resonate, only for files the listener chose to play on all
 *                  their devices (#3081). See personalUploads.ts.
 * Player state   → IndexedDB (device-local only)
 *
 * Uses localforage for cross-browser IndexedDB abstraction
 */
import { creditedArtistForName } from "./artistRoutes";
import localforage from "localforage";
import {
    saveLibraryTrackAPI,
    saveLibraryTracksAPI,
    listLibraryTracksAPI,
    getLibraryTrackAPI,
    getPersonalUploadsAPI,
    deleteLibraryTrackAPI,
    deleteLibraryTracksAPI,
    ApiRequestError,
    clearLocalLibraryAPI,
    APILibraryTrack,
    getStemPreviewUrl,
    getTrack as getCatalogTrack,
    getReleaseArtworkUrl,
    getReleaseTrackStreamUrl,
    API_BASE,
    type PersonalUpload,
    type Track as CatalogTrack,
} from "./api";
import type { LocalTrack, TrackPlayback } from "../shared/player/track";
import { sanitizeStemUrl } from "./urlUtils";
import { notifyLibraryTracksChanged } from "./libraryTracksEvents";
import { artistVersionIdFor } from "./catalogSwaps";
import { catalogTrackIdOf, isLocalFileTrack, isOwnFileTrack } from "./trackIdentity";
import { onlineCopyUrl } from "./onlineCopyLinks";
import { getUniqueLibrarySourceHandles } from "./librarySettings";

const isMixerStemType = (type?: string | null) => {
    const normalized = type?.trim().toLowerCase();
    return !!normalized && normalized !== "original" && normalized !== "master";
};

// Configure localforage stores (blobs + artwork + player only)
const trackStore = localforage.createInstance({
    name: "resonate",
    storeName: "tracks",
});

const blobStore = localforage.createInstance({
    name: "resonate",
    storeName: "audioBlobs",
});

const artworkStore = localforage.createInstance({
    name: "resonate",
    storeName: "artwork",
});

const playerStore = localforage.createInstance({
    name: "resonate",
    storeName: "player",
});

const omissionStore = localforage.createInstance({
    name: "resonate",
    storeName: "libraryOmissions",
});

/** Track id → FileSystemFileHandle for files that live on this device. */
const fileHandleStore = localforage.createInstance({
    name: "resonate",
    storeName: "fileHandles",
});

function localSourceKey(track: LocalTrack): string | null {
    return track.source === "local" && track.sourcePath && track.fileSize != null
        ? `${track.sourcePath}:${track.fileSize}`
        : null;
}

/** File signatures deliberately removed from this device's scanned library. */
export async function listLocalTrackOmissions(): Promise<string[]> {
    return omissionStore.keys();
}

function getToken(): string | null {
    if (typeof window === "undefined") return null;
    return localStorage.getItem("resonate.token");
}

export interface PlayerState {
    queueSource?: import("./listeningSession").QueueSource;
    queue: LocalTrack[];
    currentIndex: number;
    volume: number;
    muted?: boolean;
    previousNonZeroVolume?: number;
    shuffle: boolean;
    shuffleCycle?: {
        history: string[];
        position: number;
        played: string[];
    };
    repeatMode: "none" | "one" | "all";
}

export type { LocalPlaybackProblem, LocalTrack, TrackPlayback } from "../shared/player/track";

export { isLocalFileTrack };

/**
 * A local file whose library row exists, but whose file lives on another
 * device. One that is online, or on its way there, is not lost to this device;
 * one whose copy failed is, like a file that never had one.
 */
export function isOnOtherDevice(track: Pick<LocalTrack, "source" | "available" | "onlineCopy">): boolean {
    return isLocalFileTrack(track) && track.available === false
        && (!track.onlineCopy || track.onlineCopy.status === "failed");
}

/** The track without what is only true now, on this device: never stored. */
function storable(track: LocalTrack): LocalTrack {
    const {
        available: _available, onThisDevice: _onThisDevice, onlineCopy: _onlineCopy, replacedBy: _replacedBy, ...rest
    } = track;
    void _replacedBy;
    void _available;
    void _onThisDevice;
    void _onlineCopy;
    return rest;
}

/** The track as it stands here: it plays from this device, or from its online copy. */
function withPresence(track: LocalTrack, onThisDevice: boolean): LocalTrack {
    return { ...track, onThisDevice, available: onThisDevice || track.onlineCopy?.status === "ready" };
}

/**
 * Convert an API LibraryTrack to a LocalTrack
 */
/** Tags only the listener's own files carry; a catalog track's belong to its release. */
export const LOCAL_TAG_FIELDS = ["trackNumber", "discNumber", "label", "copyright", "isrc", "composer", "producer"] as const;

function apiTrackToLocal(apiTrack: APILibraryTrack): LocalTrack {
    return {
        id: apiTrack.id,
        title: apiTrack.title,
        artist: apiTrack.artist ?? null,
        albumArtist: apiTrack.albumArtist ?? null,
        album: apiTrack.album ?? null,
        year: apiTrack.year ?? null,
        genre: apiTrack.genre ?? null,
        duration: apiTrack.duration ?? null,
        ...(apiTrack.source === "local"
            ? {
                ...Object.fromEntries(LOCAL_TAG_FIELDS.map((field) => [field, apiTrack[field] ?? null])),
                onlineCopy: apiTrack.onlineCopy ?? null,
                ...(apiTrack.replacedBy?.catalogTrackId ? { replacedBy: { catalogTrackId: apiTrack.replacedBy.catalogTrackId } } : {}),
            }
            : {}),
        createdAt: apiTrack.createdAt,
        sourcePath: apiTrack.sourcePath ?? undefined,
        fileSize: apiTrack.fileSize ?? undefined,
        sourceFolder: apiTrack.sourceFolder ?? undefined,
        catalogTrackId: apiTrack.catalogTrackId ?? null,
        releaseId: apiTrack.releaseId ?? null,
        creditedArtistId: apiTrack.creditedArtistId ?? null,
        creditedArtistName: apiTrack.creditedArtistName ?? null,
        remoteUrl: apiTrack.remoteUrl ?? undefined,
        // Rows saved by the server (assistant saves, playlist copies) hold a
        // path on the API; an <img> would resolve it against this site.
        remoteArtworkUrl: apiTrack.remoteArtworkUrl?.startsWith("/")
            ? `${API_BASE}${apiTrack.remoteArtworkUrl}`
            : apiTrack.remoteArtworkUrl ?? undefined,
        source: apiTrack.source,
        stemType: apiTrack.stemType ?? undefined,
        tokenId: apiTrack.tokenId ?? undefined,
        listingId: apiTrack.listingId ?? undefined,
        purchaseDate: apiTrack.purchaseDate ?? undefined,
        isOwned: apiTrack.isOwned ?? false,
        previewUrl: apiTrack.previewUrl ?? undefined,
    };
}

/**
 * Convert a LocalTrack to the API input shape
 */
function localTrackToApi(
    track: LocalTrack,
    source: "local" | "remote" = "local"
): Omit<APILibraryTrack, "userId" | "createdAt" | "updatedAt"> {
    return {
        id: track.id,
        source,
        title: track.title,
        artist: track.artist,
        albumArtist: track.albumArtist,
        album: track.album,
        year: track.year,
        genre: track.genre,
        duration: track.duration,
        // Local tags are sent only when known, so a row cached before they
        // existed never erases what another device read.
        ...(source === "local"
            ? Object.fromEntries(LOCAL_TAG_FIELDS.filter((f) => track[f] !== undefined).map((f) => [f, track[f]]))
            : {}),
        sourcePath: track.sourcePath ?? null,
        fileSize: track.fileSize ?? null,
        // Omitted, not null, when unknown: an older row keeps the folder
        // another device recorded.
        ...(track.sourceFolder ? { sourceFolder: track.sourceFolder } : {}),
        catalogTrackId: track.catalogTrackId ?? null,
        remoteUrl: track.remoteUrl ?? null,
        remoteArtworkUrl: track.remoteArtworkUrl ?? null,
        stemType: track.stemType ?? null,
        tokenId: track.tokenId ?? null,
        listingId: track.listingId ?? null,
        purchaseDate: track.purchaseDate ?? null,
        isOwned: track.isOwned ?? false,
        previewUrl: track.previewUrl ?? null,
    };
}

/** Longest edge of the artwork thumbnail kept per local track. */
const ARTWORK_THUMBNAIL_EDGE = 320;
/** Artwork below this size is kept as-is; it is already thumbnail-sized. */
const ARTWORK_KEEP_AS_IS_BYTES = 48 * 1024;

/**
 * Shrink embedded cover art before keeping it on the device. A 3000 px cover
 * per track adds up to hundreds of megabytes over a large library, and the
 * library only ever shows it at thumbnail size. Falls back to the original
 * when the browser cannot decode or re-encode it.
 */
export async function makeArtworkThumbnail(blob: Blob): Promise<Blob> {
    if (blob.size <= ARTWORK_KEEP_AS_IS_BYTES) return blob;
    if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas === "undefined") return blob;
    try {
        const bitmap = await createImageBitmap(blob);
        const scale = Math.min(1, ARTWORK_THUMBNAIL_EDGE / Math.max(bitmap.width, bitmap.height));
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext("2d");
        if (!context) return blob;
        context.drawImage(bitmap, 0, 0, width, height);
        bitmap.close?.();
        const thumbnail = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.82 });
        return thumbnail.size < blob.size ? thumbnail : blob;
    } catch {
        return blob;
    }
}

export function newLocalTrackId(): string {
    return `local_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
}

/**
 * Save a local track (from a folder scan) to the library.
 *
 * Only a handle to the file is kept on this device — never a copy of the
 * audio — and only metadata goes to the API. The file plays on this device
 * alone; every other device sees the row as "on another device".
 */
export async function saveTrack(
    source: { handle: FileSystemFileHandle },
    metadata: Omit<LocalTrack, "id" | "blobKey" | "artworkKey" | "createdAt" | "source">,
    artworkBlob?: Blob | null
): Promise<LocalTrack> {
    const id = newLocalTrackId();

    let artworkKey: string | null = null;
    if (artworkBlob) {
        artworkKey = `artwork_${id}`;
        await artworkStore.setItem(artworkKey, await makeArtworkThumbnail(artworkBlob));
    }

    const track: LocalTrack = {
        id,
        ...metadata,
        artworkKey,
        source: "local",
        createdAt: new Date().toISOString(),
        tagsVersion: LOCAL_TAGS_VERSION,
    };

    // Device cache first, so the row stays playable here even if the API is down.
    await fileHandleStore.setItem(id, source.handle);
    await trackStore.setItem(id, track);

    const token = getToken();
    if (token) {
        try {
            const apiTrack = await saveLibraryTrackAPI(token, localTrackToApi(track, "local"));
            if (apiTrack.id !== id) {
                track.id = apiTrack.id;
                await moveDeviceEntry(id, apiTrack.id, track);
            }
        } catch (err) {
            console.warn("[Library] Failed to save track to API, kept on this device:", err);
        }
    }

    return withPresence(track, true);
}

/**
 * Save a file the listener is putting online to the library, without linking
 * it on this device: a file picked in the browser cannot be read again later.
 * Unlike {@link saveTrack} the row must reach the account, since the online
 * copy hangs on it. Adding a file by hand also undoes an earlier removal.
 */
export async function saveTrackForOnlineCopy(
    token: string,
    /** From {@link newLocalTrackId}. The same one on every try, so a lost answer is recognised. */
    id: string,
    metadata: Omit<LocalTrack, "id" | "blobKey" | "artworkKey" | "createdAt" | "source">,
    thumbnail?: Blob | null,
): Promise<{ track: LocalTrack; created: boolean }> {
    const draft: LocalTrack = {
        id,
        ...metadata,
        source: "local",
        createdAt: new Date().toISOString(),
        tagsVersion: LOCAL_TAGS_VERSION,
    };
    const saved = await saveLibraryTrackAPI(token, localTrackToApi(draft, "local"));
    const track: LocalTrack = { ...draft, id: saved.id };
    try {
        if (thumbnail) {
            const artworkKey = `artwork_${track.id}`;
            await artworkStore.setItem(artworkKey, thumbnail);
            track.artworkKey = artworkKey;
        }
        await trackStore.setItem(track.id, track);
        const omissionKey = localSourceKey(track);
        if (omissionKey) await omissionStore.removeItem(omissionKey);
    } catch (error) {
        // A full or blocked browser store costs this device its cover, not the song.
        console.warn("[Library] Could not keep a new song on this device:", error);
    }
    return {
        track: { ...withPresence(track, false), onlineCopy: saved.onlineCopy ?? null },
        // The account keeps its own id for a file it already knew.
        created: saved.id === id,
    };
}

/**
 * The account's own files, straight from the account. Unlike {@link listTracks}
 * it fails when the account cannot answer, so a file is never taken for new
 * because of a passing problem.
 */
export async function listAccountFiles(token: string): Promise<LocalTrack[]> {
    const rows = await listLibraryTracksAPI(token, "local");
    return rows.map(apiTrackToLocal);
}

/** The cover this device keeps for a local track, if any. */
export async function getArtworkBlob(track: LocalTrack): Promise<Blob | null> {
    const artworkKey = track.artworkKey ?? (await trackStore.getItem<LocalTrack>(track.id))?.artworkKey;
    return artworkKey ? artworkStore.getItem<Blob>(artworkKey) : null;
}

/** Take back a library row whose file never made it online. */
export async function discardUnsentTrack(token: string, trackId: string): Promise<void> {
    await deleteLibraryTrackAPI(trackId, token);
    await removeCachedTrack(trackId);
}

async function moveDeviceEntry(fromId: string, toId: string, track: LocalTrack): Promise<void> {
    const handle = await fileHandleStore.getItem<FileSystemFileHandle>(fromId);
    if (handle) await fileHandleStore.setItem(toId, handle);
    await fileHandleStore.removeItem(fromId);
    await trackStore.removeItem(fromId);
    await trackStore.setItem(toId, track);
}

/**
 * Link a file on disk to a library row that already exists — a rescan of the
 * same folder, or the same folder added on a second device. The row becomes
 * playable here, and any legacy in-browser copy of the audio is dropped.
 */
export async function attachFileHandle(track: LocalTrack, handle: FileSystemFileHandle): Promise<void> {
    if (!isLocalFileTrack(track)) return;
    await fileHandleStore.setItem(track.id, handle);
    const cached = await trackStore.getItem<LocalTrack>(track.id);
    if (cached?.blobKey) {
        await blobStore.removeItem(cached.blobKey);
        const { blobKey: _legacyBlobKey, ...rest } = cached;
        void _legacyBlobKey;
        await trackStore.setItem(track.id, rest);
    } else if (!cached) {
        await trackStore.setItem(track.id, storable(track));
    }
}

/**
 * Record which library folder holds files imported before folder names were
 * synced, so the account's other devices can offer to add that folder. One
 * batch per scan; a failure only means the hint waits for the next scan.
 */
export async function recordSourceFolders(entries: Array<{ track: LocalTrack; folder: string }>): Promise<void> {
    const updated: LocalTrack[] = [];
    for (const { track, folder } of entries) {
        if (!isLocalFileTrack(track) || !track.id || track.sourceFolder) continue;
        const cached = await trackStore.getItem<LocalTrack>(track.id);
        const base = storable({ ...(cached ?? {}), ...track, sourceFolder: folder });
        await trackStore.setItem(track.id, base);
        updated.push(base);
    }
    const token = getToken();
    if (!token || updated.length === 0) return;
    try {
        await saveLibraryTracksAPI(token, updated.map((t) => localTrackToApi(t, "local")));
    } catch (err) {
        console.warn("[Library] Could not record library folder names:", err);
    }
}

/** The handle that links a local track to its file on this device, if any. */
export async function getFileHandle(trackId: string): Promise<FileSystemFileHandle | null> {
    return fileHandleStore.getItem<FileSystemFileHandle>(trackId);
}

/** The fields a listener may edit on one of their own files. */
export const EDITABLE_LOCAL_FIELDS = [
    "title", "artist", "albumArtist", "album", "year", "genre", ...LOCAL_TAG_FIELDS,
] as const;
export type EditableLocalField = (typeof EDITABLE_LOCAL_FIELDS)[number];
export type LocalTrackEdit = Partial<Pick<LocalTrack, EditableLocalField>>;

/** Trim text and drop empty values; a track always keeps a title. */
export function normalizeLocalEdit(edit: LocalTrackEdit): LocalTrackEdit {
    const patch: LocalTrackEdit = {};
    for (const key of EDITABLE_LOCAL_FIELDS) {
        const value = edit[key];
        if (value === undefined) continue;
        const normalized = typeof value === "string" ? value.trim() || null : value;
        if (key === "title" && !normalized) continue;
        (patch as Record<string, unknown>)[key] = normalized;
    }
    return patch;
}

/**
 * Bump when tag reading learns new fields: each device then reads the tags of
 * files it imported earlier once more, on the next scan of their folder.
 */
export const LOCAL_TAGS_VERSION = 2;

/** Which cover an online copy shows: the `v` of its address changes with the picture. */
function onlineCoverVersion(artworkUrl: string | null | undefined): string | null {
    return artworkUrl ? new URLSearchParams(artworkUrl.split("?")[1] ?? "").get("v") : null;
}

/**
 * Sends a cover the listener chose to the online copy of a song, so that their
 * other devices show it too. Answers the version of the cover the online copy
 * now shows; when sending fails, the one it showed before, which this device's
 * cover is newer than.
 */
async function sendCoverToOnlineCopy(track: LocalTrack, thumbnail: Blob, token: string | null): Promise<string | null> {
    const copy = track.onlineCopy;
    if (!copy) return null;
    const before = onlineCoverVersion(copy.artworkUrl);
    if (!token) return before;
    try {
        const response = await fetch(`${API_BASE}/library/uploads/${encodeURIComponent(copy.id)}/artwork`, {
            method: "PUT",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": thumbnail.type || "image/jpeg" },
            body: thumbnail,
        });
        if (!response.ok) return before;
        const saved = (await response.json()) as { artworkUrl?: string | null };
        if (saved.artworkUrl) track.onlineCopy = { ...copy, artworkUrl: saved.artworkUrl };
        return onlineCoverVersion(saved.artworkUrl) ?? before;
    } catch {
        return before;
    }
}

async function storeArtwork(trackId: string, previousKey: string | null, thumbnail: Blob): Promise<string> {
    const artworkKey = `artwork_${trackId}_${Date.now()}`;
    await artworkStore.setItem(artworkKey, thumbnail);
    if (previousKey) {
        await artworkStore.removeItem(previousKey);
        const url = artworkUrlCache.get(previousKey);
        if (url) URL.revokeObjectURL(url);
        artworkUrlCache.delete(previousKey);
    }
    return artworkKey;
}

/**
 * Edit the listener's own files: their tags in Resonate, and their cover on
 * this device and, for a song kept online, on its online copy so that every
 * device shows it. The files on disk are never written. Each track gets its own
 * edit (a track number differs per track, an album name does not), and the
 * whole batch reaches the API in one request. Catalog tracks are never edited
 * here; a release's metadata belongs to its artist.
 */
export async function updateLocalTracks(
    edits: Array<{ track: LocalTrack; edit: LocalTrackEdit }>,
    artworkBlob?: Blob | null,
): Promise<LocalTrack[]> {
    if (edits.some(({ track }) => !isLocalFileTrack(track))) throw new Error("Only your own files can be edited");
    const thumbnail = artworkBlob ? await makeArtworkThumbnail(artworkBlob) : null;
    const updated: LocalTrack[] = [];
    const changed: LocalTrack[] = [];
    const token = getToken();
    for (const { track, edit } of edits) {
        const cached = await trackStore.getItem<LocalTrack>(track.id);
        const base = storable({ ...(cached ?? {}), ...track });
        const patch = normalizeLocalEdit(edit);
        const artworkKey = thumbnail
            ? await storeArtwork(track.id, base.artworkKey ?? null, thumbnail)
            : base.artworkKey ?? null;
        const next: LocalTrack = { ...base, ...patch, artworkKey, source: "local" };
        if (thumbnail) next.coverOnlineVersion = await sendCoverToOnlineCopy(track, thumbnail, token);
        await trackStore.setItem(track.id, next);
        if (Object.keys(patch).length > 0) changed.push(next);
        const { available, onThisDevice, onlineCopy } = track;
        updated.push({ ...next, available, onThisDevice, onlineCopy });
    }

    if (token && changed.length > 0) {
        await saveLibraryTracksAPI(token, changed.map((t) => localTrackToApi(t, "local")));
    }
    return updated;
}

/** Edit one of the listener's own files. See updateLocalTracks. */
export async function updateLocalTrack(
    track: LocalTrack,
    edit: LocalTrackEdit,
    artworkBlob?: Blob | null,
): Promise<LocalTrack> {
    const [updated] = await updateLocalTracks([{ track, edit }], artworkBlob);
    return updated!;
}

/** Whether this device still has to read the newer tags of an imported file. */
export async function needsTagRefresh(track: LocalTrack): Promise<boolean> {
    if (!isLocalFileTrack(track) || !track.id) return false;
    const cached = await trackStore.getItem<LocalTrack>(track.id);
    return (cached?.tagsVersion ?? 0) < LOCAL_TAGS_VERSION;
}

/** Tags a refresh may fill in. Names the listener sees first (title, artist, album) are left as they are. */
const REFRESHABLE_TAGS = ["albumArtist", "year", "genre", ...LOCAL_TAG_FIELDS] as const;

function isEmpty(value: unknown): boolean {
    return value === undefined || value === null || value === "";
}

/** The tags read from a file that fill a row's empty fields; never one already set. */
export function missingTagsPatch(
    track: LocalTrack,
    tags: Partial<Record<(typeof REFRESHABLE_TAGS)[number], string | number | null>>,
): LocalTrackEdit {
    const patch: Record<string, unknown> = {};
    for (const field of REFRESHABLE_TAGS) {
        if (isEmpty(track[field]) && !isEmpty(tags[field])) patch[field] = tags[field];
    }
    return patch as LocalTrackEdit;
}

/**
 * Fill in tags read again from files imported earlier: only fields that are
 * still empty, so nothing the listener edited is replaced. Marks each file as
 * read on this device either way, and sends the batch in one request.
 */
export async function fillMissingTags(
    entries: Array<{ track: LocalTrack; tags: Parameters<typeof missingTagsPatch>[1] | null }>,
): Promise<LocalTrack[]> {
    const changed: LocalTrack[] = [];
    for (const { track, tags } of entries) {
        const cached = await trackStore.getItem<LocalTrack>(track.id);
        const base = storable({ ...(cached ?? {}), ...track });
        const patch = tags ? normalizeLocalEdit(missingTagsPatch(base, tags)) : {};
        const next: LocalTrack = { ...base, ...patch, tagsVersion: LOCAL_TAGS_VERSION };
        await trackStore.setItem(track.id, next);
        if (Object.keys(patch).length > 0) changed.push(next);
    }
    const token = getToken();
    if (token && changed.length > 0) {
        try {
            await saveLibraryTracksAPI(token, changed.map((t) => localTrackToApi(t, "local")));
        } catch (err) {
            console.warn("[Library] Could not save tags read from files:", err);
        }
    }
    return changed;
}

/** Whether this device links a local track's file, or holds a legacy copy. */
async function isFileOnThisDevice(track: LocalTrack): Promise<boolean> {
    if (await fileHandleStore.getItem(track.id)) return true;
    const blobKey = track.blobKey ?? (await trackStore.getItem<LocalTrack>(track.id))?.blobKey;
    return blobKey ? (await blobStore.keys()).includes(blobKey) : false;
}

/** Say whether a local track plays here: from this device, or from its online copy. */
async function withDeviceAvailability(track: LocalTrack): Promise<LocalTrack> {
    if (!isLocalFileTrack(track)) return track;
    return withPresence(track, await isFileOnThisDevice(track));
}

/** The account's own row for a local track, or null when it is gone or unreachable. */
async function fetchLocalRow(id: string): Promise<LocalTrack | null> {
    const token = getToken();
    if (!token) return null;
    try {
        return apiTrackToLocal(await getLibraryTrackAPI(id, token));
    } catch {
        return null;
    }
}

const ONLINE_COPIES_MS = 5_000;
let onlineCopies: { token: string; at: number; byTrack: Promise<Map<string, PersonalUpload>> } | null = null;

/**
 * Every online copy of the account by library row, in one request that is
 * shared for a moment: a playlist asks about each of its songs at once.
 */
async function listOnlineCopies(): Promise<Map<string, PersonalUpload> | null> {
    const token = getToken();
    if (!token) return null;
    if (!onlineCopies || onlineCopies.token !== token || Date.now() - onlineCopies.at > ONLINE_COPIES_MS) {
        onlineCopies = {
            token,
            at: Date.now(),
            byTrack: getPersonalUploadsAPI(token).then(({ uploads }) =>
                new Map(uploads.map((upload) => [upload.trackId, upload]))),
        };
    }
    const asked = onlineCopies;
    try {
        return await asked.byTrack;
    } catch {
        if (onlineCopies === asked) onlineCopies = null;
        return null;
    }
}

/** Ids of local tracks this device can reach (linked file or legacy copy). */
async function listDeviceTrackIds(): Promise<Set<string>> {
    const ids = new Set<string>(await fileHandleStore.keys());
    // Compare keys only: reading a legacy blob would pull the audio into memory.
    const legacyBlobKeys = new Set(await blobStore.keys());
    if (legacyBlobKeys.size > 0) {
        await trackStore.iterate<LocalTrack, void>((value, key) => {
            if (value?.blobKey && legacyBlobKeys.has(value.blobKey)) ids.add(key);
        });
    }
    return ids;
}

/**
 * Save track metadata to the API (for remote catalog tracks saved to library).
 * NO blob is saved locally — remote tracks stream from the platform.
 */
export async function saveTrackMetadata(track: LocalTrack): Promise<LocalTrack> {
    const token = getToken();
    if (token) {
        try {
            const apiTrack = await saveLibraryTrackAPI(
                token,
                localTrackToApi(track, track.source ?? "remote")
            );
            notifyLibraryTracksChanged();
            return apiTrackToLocal(apiTrack);
        } catch (err) {
            console.warn("[Library] Failed to save track metadata to API:", err);
        }
    }
    // Fallback: save to IndexedDB
    await trackStore.setItem(track.id, track);
    notifyLibraryTracksChanged();
    return track;
}

/** Save a catalog track using authenticated server truth without local fallback. */
export async function saveTrackMetadataAuthenticated(
    track: LocalTrack,
    token: string,
): Promise<LocalTrack> {
    const apiTrack = await saveLibraryTrackAPI(
        token,
        localTrackToApi(track, track.source ?? "remote"),
    );
    notifyLibraryTracksChanged();
    return apiTrackToLocal(apiTrack);
}

/**
 * Save multiple track metadata entries to the API (batch)
 */
export async function saveTracksMetadata(
    tracks: LocalTrack[],
    source: "local" | "remote" = "remote"
): Promise<LocalTrack[]> {
    // Device files are saved by the folder scan, under their own source. A
    // queue or DJ set that contains one must never re-save it as a catalog
    // row (#2505); the server would reject the whole batch.
    const catalogTracks = source === "remote" ? tracks.filter((t) => !isLocalFileTrack(t)) : tracks;
    if (catalogTracks.length === 0) return tracks;
    const token = getToken();
    if (token) {
        try {
            const apiTracks = await saveLibraryTracksAPI(
                token,
                catalogTracks.map((t) => localTrackToApi(t, source))
            );
            notifyLibraryTracksChanged();
            return apiTracks.map(apiTrackToLocal);
        } catch (err) {
            console.warn("[Library] Failed to batch-save to API:", err);
        }
    }
    // Fallback: save each to IndexedDB
    for (const track of tracks) {
        await trackStore.setItem(track.id, track);
    }
    notifyLibraryTracksChanged();
    return tracks;
}

/**
 * Get a track by ID.
 *
 * For one of the listener's own files that an artist's release stands in for
 * (#3180), this answers with the release: a playlist, the queue or an album
 * that names the file plays the artist's version at the same place. When the
 * release cannot be reached, the file itself is the answer. `ownFile: true`
 * always answers with the file, for code that manages it (delete, restore).
 */
export async function getTrack(id: string, options: { ownFile?: boolean } = {}): Promise<LocalTrack | null> {
    if (!options.ownFile) {
        const artistVersionId = await artistVersionIdFor(id);
        if (artistVersionId) {
            const artistVersion = await getTrack(artistVersionId, { ownFile: true });
            if (artistVersion && !isLocalFileTrack(artistVersion)) return artistVersion;
        }
    }
    // Try IndexedDB first (fast, works offline)
    const localTrack = await trackStore.getItem<LocalTrack>(id);
    if (localTrack) {
        const known = await withDeviceAvailability(await enrichStemTrackUrl(localTrack));
        if (!isLocalFileTrack(known) || known.onThisDevice) return known;
        // The file is not here: only the account knows whether it is online.
        const copies = await listOnlineCopies();
        return copies ? withPresence({ ...known, onlineCopy: copies.get(id) ?? null }, false) : known;
    }

    // Fallback 1: try Library API
    const token = getToken();
    if (token) {
        try {
            const apiTrack = await getLibraryTrackAPI(id, token);
            const track = apiTrackToLocal(apiTrack);
            return withDeviceAvailability(await enrichStemTrackUrl(track));
        } catch {
            // not in user's library — try catalog next
        }
    }

    // Fallback 2: try Catalog API (platform tracks referenced by playlists,
    // Sonic Radar discoveries, …). Public catalog reads work without a token,
    // so a playlist entry that was never saved to the library still resolves.
    try {
        const catalogTrack = await getCatalogTrack(id, token);
        if (catalogTrack) return catalogTrackToLocal(catalogTrack);
    } catch {
        // not found anywhere
    }

    return null;
}

function knownDuration(value: number | null | undefined): number | null {
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/** The longest stem duration, which is the track's length when the row has none. */
function stemDuration(track: { stems?: ReadonlyArray<{ durationSeconds?: number | null }> | null }): number | null {
    const lengths = (track.stems ?? [])
        .map((stem) => knownDuration(stem.durationSeconds))
        .filter((value): value is number => value !== null);
    return lengths.length > 0 ? Math.max(...lengths) : null;
}

/**
 * The track with its length filled in when the stored copy lacks one.
 *
 * Catalog tracks saved to the browser before their duration was recorded
 * show "--:--" in a playlist while the shared page, read from the server,
 * shows the real length. Use the stems' length first, then ask the catalog.
 * Device files and anything the catalog cannot answer are returned unchanged.
 */
export async function withKnownDuration(track: LocalTrack): Promise<LocalTrack> {
    if (knownDuration(track.duration) !== null) return track;
    const fromStems = stemDuration(track);
    if (fromStems !== null) return { ...track, duration: fromStems };
    const catalogId = catalogTrackIdOf(track);
    if (!catalogId) return track;
    try {
        const catalogTrack = await getCatalogTrack(catalogId, getToken());
        const fromCatalog = catalogTrack ? stemDuration(catalogTrack) : null;
        return fromCatalog !== null ? { ...track, duration: fromCatalog } : track;
    } catch {
        return track;
    }
}

/**
 * Map a catalog track to a fully playable remote LocalTrack (stream URL,
 * release/artist ids, duration). Mirrors the release-page and artist-playback
 * mappers so a playlist entry plays the same way as a release track.
 */
export function catalogTrackToLocal(catalogTrack: CatalogTrack): LocalTrack {
    const release = catalogTrack.release;
    const releaseId = release?.id || catalogTrack.releaseId || null;
    const artist =
        catalogTrack.artist?.trim() ||
        release?.primaryArtist?.trim() ||
        release?.artist?.displayName?.trim() ||
        null;
    // The shown name's own credit, so artist links and Follow open the artist,
    // not the uploading account behind `artistId` (#1419).
    const credited = creditedArtistForName(artist, release?.artistCredits);
    return {
        id: catalogTrack.id,
        title: catalogTrack.title,
        artist,
        creditedArtistId: credited?.id ?? null,
        creditedArtistName: credited?.name ?? null,
        albumArtist: release?.primaryArtist || release?.artist?.displayName || null,
        album: release?.title || null,
        year: release?.releaseDate ? new Date(release.releaseDate).getFullYear() : null,
        genre: release?.genre || null,
        duration: catalogTrack.stems?.[0]?.durationSeconds ?? null,
        createdAt: catalogTrack.createdAt || new Date().toISOString(),
        source: "remote",
        catalogTrackId: catalogTrack.id,
        releaseId,
        artistId: release?.artist?.id || release?.artistId || null,
        aiDisclosure: catalogTrack.aiDisclosure ?? null,
        remoteUrl: releaseId ? getReleaseTrackStreamUrl(releaseId, catalogTrack.id) : undefined,
        remoteArtworkUrl: release?.artworkUrl || (release?.artworkMimeType
            ? getReleaseArtworkUrl(release.id, {
                artworkRevision: release.artworkRevision,
            })
            : undefined),
        stems: catalogTrack.stems?.map(s => ({
            id: s.id,
            uri: isMixerStemType(s.type) ? getStemPreviewUrl(s.id) : s.uri,
            type: s.type,
            durationSeconds: s.durationSeconds,
            isEncrypted: isMixerStemType(s.type) ? false : s.isEncrypted,
            encryptionMetadata: isMixerStemType(s.type) ? null : s.encryptionMetadata,
        })),
    };
}

/**
 * For stem library tracks (e.g. Sonic Radar purchases) that have stemType
 * but no remoteUrl, resolve the preview URL by looking up the actual stem
 * from the catalog API. This self-heals entries saved without URLs.
 */
async function enrichStemTrackUrl(track: LocalTrack): Promise<LocalTrack> {
    // Only enrich if it's a stem track without a playable URL
    if (!track.stemType || track.remoteUrl || track.previewUrl || track.blobKey) {
        return track;
    }

    // Extract the track ID from the synthetic stem library ID
    // Format: stem_trk_<timestamp>_<hash>_<stemType> → trk_<timestamp>_<hash>
    const stemTypeSlug = track.stemType.toLowerCase().replace(/\s+/g, '_');
    const suffixToRemove = `_${stemTypeSlug}`;
    const prefixToRemove = 'stem_';
    let catalogTrackId: string | null = null;

    if (track.id.startsWith(prefixToRemove) && track.id.endsWith(suffixToRemove)) {
        catalogTrackId = track.id.slice(prefixToRemove.length, -suffixToRemove.length);
    }

    if (!catalogTrackId) return track;

    try {
        const token = getToken();
        const catalogTrack = await getCatalogTrack(catalogTrackId, token);
        if (catalogTrack?.stems) {
            track.catalogTrackId = catalogTrackId;
            const matchingStem = catalogTrack.stems.find(
                s => s.type.toLowerCase() === stemTypeSlug
            );
            if (matchingStem) {
                const url = getStemPreviewUrl(matchingStem.id);
                track.remoteUrl = url;
                track.previewUrl = url;
                // Also set duration if available
                if (!track.duration && matchingStem.durationSeconds) {
                    track.duration = matchingStem.durationSeconds;
                }
            }
        }
    } catch (err) {
        console.warn('[Library] Failed to enrich stem track URL:', err);
    }

    return track;
}

/**
 * Get the legacy in-browser copy of a track's audio (imports made before
 * #2503). New imports never create one.
 */
export async function getTrackBlob(blobKey: string): Promise<Blob | null> {
    return blobStore.getItem<Blob>(blobKey);
}

/**
 * Object URLs for local files. A URL made from a File on disk does not copy the
 * audio, but each one pins the File until revoked, so only the few most recent
 * stay alive.
 */
const LOCAL_URL_CACHE_LIMIT = 4;
const trackUrlCache = new Map<string, { url: string; lastModified: number; size: number }>();

function rememberTrackUrl(id: string, entry: { url: string; lastModified: number; size: number }) {
    const previous = trackUrlCache.get(id);
    if (previous && previous.url !== entry.url) URL.revokeObjectURL(previous.url);
    trackUrlCache.delete(id);
    trackUrlCache.set(id, entry);
    while (trackUrlCache.size > LOCAL_URL_CACHE_LIMIT) {
        const [oldestId, oldest] = trackUrlCache.entries().next().value as [string, { url: string }];
        URL.revokeObjectURL(oldest.url);
        trackUrlCache.delete(oldestId);
    }
}

type ReadPermissionHandle = FileSystemFileHandle & {
    queryPermission?: (descriptor: { mode: "read" }) => Promise<PermissionState>;
    requestPermission?: (descriptor: { mode: "read" }) => Promise<PermissionState>;
};

async function ensureReadPermission(handle: Pick<ReadPermissionHandle, "queryPermission" | "requestPermission">): Promise<boolean> {
    if (typeof handle.queryPermission !== "function") return true;
    if ((await handle.queryPermission({ mode: "read" })) === "granted") return true;
    if (typeof handle.requestPermission !== "function") return false;
    try {
        // Needs a user gesture; pressing play is one.
        return (await handle.requestPermission({ mode: "read" })) === "granted";
    } catch {
        return false;
    }
}

/** Whether the browser may read the file right now, without asking the listener. */
async function isReadAllowed(handle: ReadPermissionHandle): Promise<boolean> {
    if (typeof handle.queryPermission !== "function") return true;
    return (await handle.queryPermission({ mode: "read" })) === "granted";
}

/** Play the online copy, or say why it cannot play; null when there is none. */
async function resolveOnlineCopy(track: LocalTrack): Promise<TrackPlayback | null> {
    // A queue saved earlier may predate the online copy, or outlive it.
    let copy = track.onlineCopy?.status === "ready"
        ? track.onlineCopy
        : (await fetchLocalRow(track.id))?.onlineCopy ?? null;
    for (let attempt = 0; copy; attempt++) {
        if (copy.status === "uploading" || copy.status === "processing") return { url: null, problem: "preparing" };
        const token = getToken();
        if (copy.status !== "ready" || !token) return null;
        try {
            return { url: await onlineCopyUrl(copy.id, token), problem: null };
        } catch (error) {
            const gone = error instanceof ApiRequestError && (error.status === 404 || error.status === 409);
            if (!gone) return { url: null, problem: "unreachable" };
            if (attempt > 0) return null;
            copy = (await fetchLocalRow(track.id))?.onlineCopy ?? null;
        }
    }
    return null;
}

async function resolveLocalFileUrl(track: LocalTrack): Promise<TrackPlayback> {
    const handle = await fileHandleStore.getItem<ReadPermissionHandle>(track.id);
    if (handle) {
        if (!(await isReadAllowed(handle))) {
            // Playing the online copy asks nothing of the listener.
            const online = track.onlineCopy === null ? null : await resolveOnlineCopy(track);
            if (online?.url) return online;
            if (!(await ensureReadPermission(handle))) return { url: null, problem: "needs_permission" };
        }
        let file: File;
        try {
            file = await handle.getFile();
        } catch (error) {
            const name = (error as { name?: string })?.name;
            const problem = name === "NotAllowedError" || name === "SecurityError" ? "needs_permission" : "missing";
            const online = await resolveOnlineCopy(track);
            return online?.url ? online : { url: null, problem };
        }
        const cached = trackUrlCache.get(track.id);
        if (cached && cached.lastModified === file.lastModified && cached.size === file.size) {
            return { url: cached.url, problem: null };
        }
        const url = URL.createObjectURL(file);
        rememberTrackUrl(track.id, { url, lastModified: file.lastModified, size: file.size });
        return { url, problem: null };
    }

    // Legacy: a copy made before #2503.
    const blobKey = track.blobKey ?? (await trackStore.getItem<LocalTrack>(track.id))?.blobKey;
    if (blobKey) {
        const cached = trackUrlCache.get(track.id);
        if (cached) return { url: cached.url, problem: null };
        const blob = await getTrackBlob(blobKey);
        if (blob) {
            const url = URL.createObjectURL(blob);
            rememberTrackUrl(track.id, { url, lastModified: 0, size: blob.size });
            return { url, problem: null };
        }
    }
    return (await resolveOnlineCopy(track)) ?? { url: null, problem: "other_device" };
}

/**
 * Ask once for the folders that hold these files, while the listener's click
 * still counts: browsers refuse to ask later, when a file's turn comes.
 */
export async function requestReadAccess(tracks: readonly LocalTrack[]): Promise<void> {
    const wanted = new Set(tracks.map((track) => track.sourceFolder).filter(Boolean));
    try {
        for (const folder of await getUniqueLibrarySourceHandles()) {
            if (wanted.has(folder.name)) await ensureReadPermission(folder);
        }
    } catch {
        // Each file is still asked for when it is read.
    }
}

/** The listener's file itself, when this device can read it; asks for permission if needed. */
export async function readLocalFile(track: LocalTrack): Promise<Blob | null> {
    const handle = await fileHandleStore.getItem<ReadPermissionHandle>(track.id);
    if (handle) {
        if (!(await ensureReadPermission(handle))) return null;
        try {
            return await handle.getFile();
        } catch {
            return null;
        }
    }
    const blobKey = track.blobKey ?? (await trackStore.getItem<LocalTrack>(track.id))?.blobKey;
    return blobKey ? getTrackBlob(blobKey) : null;
}

/**
 * Resolve what the player should load for a track, and why not when nothing.
 * Local files play from this device when it links them, otherwise from their
 * online copy; everything else streams from the platform.
 */
export async function resolveTrackPlayback(track: LocalTrack): Promise<TrackPlayback> {
    // Own file or not is decided first and by one rule (rows cached before
    // `source` was recorded included), so no address a row carries can make a
    // listener's file stream as a release.
    if (isOwnFileTrack(track)) return resolveLocalFileUrl(track);
    if (track.remoteUrl) return { url: sanitizeStemUrl(track.remoteUrl) || track.remoteUrl, problem: null };
    if (track.previewUrl) return { url: sanitizeStemUrl(track.previewUrl) || track.previewUrl, problem: null };
    // A whole catalog track whose saved row lost its URL still streams from
    // the catalog: never tell the listener it has no audio.
    if (track.source === "remote" && !track.stemType && track.catalogTrackId && track.releaseId) {
        return { url: getReleaseTrackStreamUrl(track.releaseId, track.catalogTrackId), problem: null };
    }
    return { url: null, problem: "no_audio" };
}

/**
 * Get a playable URL for a track. Prefer {@link resolveTrackPlayback} where the
 * reason for a failure matters.
 */
export async function getTrackUrl(track: LocalTrack): Promise<string | null> {
    return (await resolveTrackPlayback(track)).url;
}

// In-memory cache for artwork URLs to avoid recreating object URLs
const artworkUrlCache = new Map<string, string>();

/**
 * Get artwork URL for a track (creates object URL from artwork blob)
 * Uses in-memory cache to avoid recreating URLs on each call
 */
export async function getArtworkUrl(track: LocalTrack): Promise<string | null> {
    if (track.remoteArtworkUrl) return track.remoteArtworkUrl.startsWith("/")
        ? sanitizeStemUrl(track.remoteArtworkUrl) ?? null : track.remoteArtworkUrl;
    const onlineUrl = track.onlineCopy?.artworkUrl ? `${API_BASE}${track.onlineCopy.artworkUrl}` : null;
    if (!track.artworkKey) return onlineUrl;
    // A cover chosen on another device replaces the one kept here. This device's
    // own cover stays in front only while it is the one the online copy shows,
    // or a newer one that has not reached it yet.
    if (onlineUrl && onlineCoverVersion(onlineUrl) !== (track.coverOnlineVersion ?? null)) return onlineUrl;

    // Check cache first
    const cached = artworkUrlCache.get(track.artworkKey);
    if (cached) return cached;

    const blob = await artworkStore.getItem<Blob>(track.artworkKey);
    if (!blob) return onlineUrl;

    const url = URL.createObjectURL(blob);
    artworkUrlCache.set(track.artworkKey, url);
    return url;
}

/**
 * List all tracks in the user's library.
 * Fetches from the API; for local tracks, checks blob availability.
 */
export async function listTracks(): Promise<LocalTrack[]> {
    const token = getToken();

    if (token) {
        try {
            const apiTracks = await listLibraryTracksAPI(token);
            const tracks = apiTracks.map(apiTrackToLocal);
            await pruneRemoteCacheNotInApi(tracks);

            // The API knows a local track exists; only this device knows
            // whether it links the file. Merge the device cache back in
            // (artwork, legacy copy). The rest play from their online copy,
            // or are "on another device".
            const deviceIds = await listDeviceTrackIds();
            for (const track of tracks) {
                if (isLocalFileTrack(track)) {
                    Object.assign(track, withPresence(track, deviceIds.has(track.id)));
                    if (track.available) {
                        const cached = await trackStore.getItem<LocalTrack>(track.id);
                        if (cached?.artworkKey) track.artworkKey = cached.artworkKey;
                        if (cached?.coverOnlineVersion) track.coverOnlineVersion = cached.coverOnlineVersion;
                        if (cached?.blobKey) track.blobKey = cached.blobKey;
                    }
                } else {
                    // Remote tracks are always available
                    track.available = true;
                }
            }

            return tracks.sort(
                (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
            );
        } catch (err) {
            console.warn("[Library] Failed to list from API, falling back to IndexedDB:", err);
        }
    }

    // Fallback: read from IndexedDB (offline / unauthenticated). When an
    // authenticated API read fails, keep remote catalog rows out of the
    // fallback so deleted backend content is not resurrected from cache.
    const tracks: LocalTrack[] = [];
    const deviceIds = await listDeviceTrackIds();
    await trackStore.iterate<LocalTrack, void>((value) => {
        if (!token || value.source !== "remote") {
            tracks.push(isLocalFileTrack(value)
                ? withPresence(value, deviceIds.has(value.id))
                : { ...value, available: true });
        }
    });
    return tracks.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
}

async function pruneRemoteCacheNotInApi(apiTracks: LocalTrack[]): Promise<void> {
    const apiTrackIds = new Set(apiTracks.map((track) => track.id));
    const staleRemoteCacheIds: string[] = [];

    await trackStore.iterate<LocalTrack, void>((value, key) => {
        if (value.source === "remote" && !apiTrackIds.has(value.id)) {
            staleRemoteCacheIds.push(key);
        }
    });

    await Promise.all(staleRemoteCacheIds.map((id) => trackStore.removeItem(id)));
}

/**
 * Delete a track from the library
 */
export async function deleteTrack(id: string, knownTrack?: LocalTrack): Promise<void> {
    // The file itself, never the release that may stand in for it.
    const track = knownTrack ?? await getTrack(id, { ownFile: true });
    const token = getToken();
    if (token) {
        try {
            await deleteLibraryTrackAPI(id, token);
        } catch (error) {
            // A local file may never have synced, or a stale server row may
            // already be gone. In either case there is nothing left to delete.
            if (!(error instanceof ApiRequestError && error.status === 404)) throw error;
        }
    }
    const omissionKey = track ? localSourceKey(track) : null;
    if (omissionKey) await omissionStore.setItem(omissionKey, true);
    try {
        await removeCachedTrack(id);
    } catch (error) {
        if (!token) throw error;
        console.warn("[Library] Server delete succeeded; local cache cleanup failed:", error);
    } finally {
        notifyLibraryTracksChanged();
    }
}

async function removeCachedTrack(id: string): Promise<void> {
    const track = await trackStore.getItem<LocalTrack>(id);
    if (track?.blobKey) await blobStore.removeItem(track.blobKey);
    if (track?.artworkKey) await artworkStore.removeItem(track.artworkKey);
    await fileHandleStore.removeItem(id);
    const cachedUrl = trackUrlCache.get(id);
    if (cachedUrl) {
        URL.revokeObjectURL(cachedUrl.url);
        trackUrlCache.delete(id);
    }
    await trackStore.removeItem(id);
}

/** Remove multiple saved tracks after the server confirms the request. */
export async function deleteTracks(ids: string[], knownTracks: LocalTrack[] = []): Promise<void> {
    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length === 0) return;
    const knownById = new Map(knownTracks.map(track => [track.id, track]));
    const cached = await Promise.all(uniqueIds.map(id => knownById.get(id) ?? trackStore.getItem<LocalTrack>(id)));
    const token = getToken();
    if (token) {
        const result = await deleteLibraryTracksAPI(uniqueIds, token);
        if (result.count !== uniqueIds.length) {
            // A partial count can mean some rows were already absent. Verify
            // that none remain before treating the batch as complete.
            const remaining = await listLibraryTracksAPI(token);
            const remainingIds = new Set(remaining.map(track => track.id));
            if (uniqueIds.some(id => remainingIds.has(id))) {
                throw new Error("Some library tracks could not be removed");
            }
        }
    }
    await Promise.all(cached.map(async track => {
        const key = track ? localSourceKey(track) : null;
        if (key) await omissionStore.setItem(key, true);
    }));
    const cleanup = await Promise.allSettled(uniqueIds.map(removeCachedTrack));
    notifyLibraryTracksChanged();
    const failure = cleanup.find((result): result is PromiseRejectedResult => result.status === "rejected");
    if (failure) {
        if (!token) throw failure.reason;
        console.warn("[Library] Server batch delete succeeded; local cache cleanup failed:", failure.reason);
    }
}

/**
 * Clear all local tracks from the library (IndexedDB + backend API)
 */
export async function clearLibrary(): Promise<void> {
    const token = getToken();
    if (token) await clearLocalLibraryAPI(token);
    await trackStore.clear();
    await blobStore.clear();
    await artworkStore.clear();
    await fileHandleStore.clear();
    await omissionStore.clear();
    for (const { url } of trackUrlCache.values()) URL.revokeObjectURL(url);
    trackUrlCache.clear();
    notifyLibraryTracksChanged();
}

/**
 * Save player state to IndexedDB
 */
export async function savePlayerState(state: PlayerState): Promise<void> {
    await playerStore.setItem("current_state", state);
}

/**
 * Load player state from IndexedDB
 */
export async function loadPlayerState(): Promise<PlayerState | null> {
    return playerStore.getItem<PlayerState>("current_state");
}
