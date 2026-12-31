/**
 * Playlist Store - IndexedDB storage for user playlists and folders
 * Uses localforage for cross-browser IndexedDB abstraction
 */
import { listCatalogSwaps, playlistEntriesFor, withoutReplacedFiles } from "./catalogSwaps";
import localforage from "localforage";
import type { LocalTrack } from "./localLibrary";
import {
    createPlaylistAPI,
    listPlaylistsAPI,
    updatePlaylistAPI,
    setPlaylistVisibilityAPI,
    deletePlaylistAPI,
    createFolderAPI,
    listFoldersAPI,
    updateFolderAPI,
    deleteFolderAPI,
} from "./api";
import { recordProductAnalyticsFromBrowser } from "./productAnalytics";
import { isLocalFileTrackId } from "./trackIdentity";

// Configure localforage instances
const playlistStore = localforage.createInstance({
    name: "resonate",
    storeName: "playlists",
});

const folderStore = localforage.createInstance({
    name: "resonate",
    storeName: "playlistFolders",
});

function getToken(): string | null {
    if (typeof window === "undefined") return null;
    return localStorage.getItem("resonate.token");
}

// ============================================
// Types
// ============================================

export type PlaylistVisibility = "private" | "public";

export interface Playlist {
    id: string;
    name: string;
    trackIds: string[];
    folderId: string | null; // null = root level
    visibility: PlaylistVisibility; // "private" (default) | "public"
    /** "resonance" for a year saved from Resonance: its name and songs are fixed. */
    kind?: "user" | "resonance";
    recapYear?: number | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * A playlist Resonance made from the listener's year. Its owner can move,
 * share, play or delete it, but not rename it or change its songs: it stays a
 * record of that year (the backend refuses those edits too).
 */
export function isReadOnlyPlaylist(playlist: Pick<Playlist, "kind"> | null | undefined): boolean {
    return Boolean(playlist?.kind && playlist.kind !== "user");
}

export interface PlaylistFolder {
    id: string;
    name: string;
    createdAt: string;
}

/** Map a backend playlist payload into the local Playlist shape (visibility defaults to private). */
function mapApiPlaylist(p: {
    id: string;
    name: string;
    trackIds: string[];
    folderId?: string | null;
    visibility?: PlaylistVisibility;
    kind?: string;
    recapYear?: number | null;
    createdAt: string;
    updatedAt: string;
}): Playlist {
    return {
        id: p.id,
        name: p.name,
        trackIds: p.trackIds,
        folderId: p.folderId ?? null,
        visibility: p.visibility ?? "private",
        kind: p.kind === "resonance" ? "resonance" : "user",
        recapYear: p.recapYear ?? null,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
    };
}

// ============================================
// Playlist CRUD
// ============================================

/**
 * Create a new playlist
 */
export async function createPlaylist(
    name: string,
    folderId: string | null = null
): Promise<Playlist> {
    const token = getToken();
    if (token) {
        try {
            const apiPlaylist = await createPlaylistAPI(token, { name, folderId: folderId ?? undefined });
            const playlist: Playlist = mapApiPlaylist(apiPlaylist);
            await playlistStore.setItem(playlist.id, playlist);
            reportPlaylistEvent("playlist.created", playlist);
            return playlist;
        } catch (err) {
            console.error("Failed to create playlist on backend", err);
        }
    }

    const id = `playlist_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
    const now = new Date().toISOString();

    const playlist: Playlist = {
        id,
        name,
        trackIds: [],
        folderId,
        visibility: "private",
        createdAt: now,
        updatedAt: now,
    };

    await playlistStore.setItem(id, playlist);
    reportPlaylistEvent("playlist.created", playlist);
    return playlist;
}

/**
 * Get a playlist by ID
 */
export async function getPlaylist(id: string): Promise<Playlist | null> {
    return playlistStore.getItem<Playlist>(id);
}

/**
 * Rename a playlist
 */
export async function renamePlaylist(
    id: string,
    newName: string
): Promise<Playlist | null> {
    if (isReadOnlyPlaylist(await getPlaylist(id))) return null;
    const token = getToken();
    if (token && !id.startsWith("playlist_")) {
        try {
            const apiPlaylist = await updatePlaylistAPI(id, token, { name: newName });
            const playlist: Playlist = mapApiPlaylist(apiPlaylist);
            await playlistStore.setItem(id, playlist);
            reportPlaylistEvent("playlist.updated", playlist, { field: "name" });
            return playlist;
        } catch (err) {
            console.error("Failed to rename playlist on backend", err);
        }
    }

    const playlist = await getPlaylist(id);
    if (!playlist) return null;

    playlist.name = newName;
    playlist.updatedAt = new Date().toISOString();
    await playlistStore.setItem(id, playlist);
    reportPlaylistEvent("playlist.updated", playlist, { field: "name" });
    return playlist;
}

/**
 * Delete a playlist
 */
export async function deletePlaylist(id: string): Promise<void> {
    const token = getToken();
    if (token && !id.startsWith("playlist_")) {
        try {
            await deletePlaylistAPI(id, token);
        } catch (err) {
            console.error("Failed to delete playlist on backend", err);
        }
    }
    await playlistStore.removeItem(id);
}

/**
 * Change a playlist's visibility (private ⇄ public). Requires the playlist to be
 * backend-synced (public sharing is meaningless for local-only playlists).
 */
export async function setPlaylistVisibility(
    id: string,
    visibility: PlaylistVisibility
): Promise<Playlist | null> {
    const token = getToken();
    if (!token || id.startsWith("playlist_")) {
        // Local-only playlist: cannot be shared until it is synced to the backend.
        return getPlaylist(id);
    }
    try {
        const apiPlaylist = await setPlaylistVisibilityAPI(id, token, visibility);
        const playlist = mapApiPlaylist(apiPlaylist);
        await playlistStore.setItem(id, playlist);
        recordProductAnalyticsFromBrowser("playlist.visibility_changed", {
            source: "playlist_store",
            subjectType: "playlist",
            subjectId: id,
            payload: { playlistId: id, visibility, trackCount: playlist.trackIds.length },
        });
        return playlist;
    } catch (err) {
        console.error("Failed to change playlist visibility on backend", err);
        return getPlaylist(id);
    }
}

/**
 * Move playlist to a different folder (or root if folderId is null)
 */
export async function movePlaylistToFolder(
    playlistId: string,
    folderId: string | null
): Promise<Playlist | null> {
    const token = getToken();
    if (token && !playlistId.startsWith("playlist_")) {
        try {
            const apiPlaylist = await updatePlaylistAPI(playlistId, token, { folderId });
            const playlist: Playlist = mapApiPlaylist(apiPlaylist);
            await playlistStore.setItem(playlistId, playlist);
            reportPlaylistEvent("playlist.updated", playlist, { field: "folder" });
            return playlist;
        } catch (err) {
            console.error("Failed to move playlist on backend", err);
        }
    }

    const playlist = await getPlaylist(playlistId);
    if (!playlist) return null;

    playlist.folderId = folderId;
    playlist.updatedAt = new Date().toISOString();
    await playlistStore.setItem(playlistId, playlist);
    reportPlaylistEvent("playlist.updated", playlist, { field: "folder" });
    return playlist;
}

/**
 * List all playlists
 */
export async function listPlaylists(): Promise<Playlist[]> {
    // Try backend API first (authoritative source)
    const token = getToken();
    if (token) {
        try {
            const apiPlaylists = await listPlaylistsAPI(token);
            // Sync into local IndexedDB cache
            for (const p of apiPlaylists) {
                await playlistStore.setItem(p.id, mapApiPlaylist(p));
            }
            return apiPlaylists.map(mapApiPlaylist).sort(
                (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
            );
        } catch (err) {
            console.warn("[Playlists] Failed to list from API, falling back to IndexedDB:", err);
        }
    }

    // Fallback: read from IndexedDB (offline / unauthenticated)
    const playlists: Playlist[] = [];
    await playlistStore.iterate<Playlist, void>((value) => {
        playlists.push(value);
    });
    return playlists.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
}

/**
 * Get playlists in a specific folder (or root-level playlists if folderId is null)
 */
export async function getPlaylistsInFolder(
    folderId: string | null
): Promise<Playlist[]> {
    const all = await listPlaylists();
    return all.filter((p) => p.folderId === folderId);
}

// ============================================
// Folder CRUD
// ============================================

/**
 * Create a new folder
 */
export async function createFolder(name: string): Promise<PlaylistFolder> {
    const token = getToken();
    if (token) {
        try {
            const apiFolder = await createFolderAPI(token, name);
            const folder: PlaylistFolder = {
                id: apiFolder.id,
                name: apiFolder.name,
                createdAt: apiFolder.createdAt,
            };
            await folderStore.setItem(folder.id, folder);
            return folder;
        } catch (err) {
            console.error("Failed to create folder on backend", err);
        }
    }

    const id = `folder_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
    const folder: PlaylistFolder = {
        id,
        name,
        createdAt: new Date().toISOString(),
    };
    await folderStore.setItem(id, folder);
    return folder;
}

/**
 * Get a folder by ID
 */
export async function getFolder(id: string): Promise<PlaylistFolder | null> {
    return folderStore.getItem<PlaylistFolder>(id);
}

/**
 * Rename a folder
 */
export async function renameFolder(
    id: string,
    newName: string
): Promise<PlaylistFolder | null> {
    const token = getToken();
    if (token && !id.startsWith("folder_")) {
        try {
            const apiFolder = await updateFolderAPI(id, token, newName);
            const folder: PlaylistFolder = {
                id: apiFolder.id,
                name: apiFolder.name,
                createdAt: apiFolder.createdAt,
            };
            await folderStore.setItem(id, folder);
            return folder;
        } catch (err) {
            console.error("Failed to rename folder on backend", err);
        }
    }

    const folder = await getFolder(id);
    if (!folder) return null;

    folder.name = newName;
    await folderStore.setItem(id, folder);
    return folder;
}

/**
 * Delete a folder and optionally move its playlists to root
 */
export async function deleteFolder(
    id: string,
    movePlaylistsToRoot: boolean = true
): Promise<void> {
    const token = getToken();
    if (token && !id.startsWith("folder_")) {
        try {
            await deleteFolderAPI(id, token);
        } catch (err) {
            console.error("Failed to delete folder on backend", err);
        }
    }

    if (movePlaylistsToRoot) {
        const playlists = await getPlaylistsInFolder(id);
        for (const playlist of playlists) {
            await movePlaylistToFolder(playlist.id, null);
        }
    }
    await folderStore.removeItem(id);
}

/**
 * List all folders
 */
export async function listFolders(): Promise<PlaylistFolder[]> {
    const folders: PlaylistFolder[] = [];
    await folderStore.iterate<PlaylistFolder, void>((value) => {
        folders.push(value);
    });
    return folders.sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
}

// ============================================
// Sync Management
// ============================================

/**
 * Sync playlists and folders with the backend
 */
export async function syncPlaylists(): Promise<void> {
    const token = getToken();
    if (!token) return;

    try {
        const [apiPlaylists, apiFolders] = await Promise.all([
            listPlaylistsAPI(token),
            listFoldersAPI(token)
        ]);

        // Overwrite local with backend truth
        await playlistStore.clear();
        for (const p of apiPlaylists) {
            await playlistStore.setItem(p.id, mapApiPlaylist(p));
        }

        await folderStore.clear();
        for (const f of apiFolders) {
            const folder: PlaylistFolder = {
                id: f.id,
                name: f.name,
                createdAt: f.createdAt,
            };
            await folderStore.setItem(f.id, folder);
        }
    } catch (err) {
        console.error("Failed to sync with backend", err);
    }
}

// ============================================
// Track Management
// ============================================

/**
 * Add a track to a playlist
 */
export async function addTrackToPlaylist(
    playlistId: string,
    trackId: string,
    index?: number
): Promise<Playlist | null> {
    const playlist = await getPlaylist(playlistId);
    if (!playlist || isReadOnlyPlaylist(playlist)) return null;

    // Avoid duplicates
    if (!playlist.trackIds.includes(trackId)) {
        if (typeof index === 'number' && index >= 0 && index <= playlist.trackIds.length) {
            playlist.trackIds.splice(index, 0, trackId);
        } else {
            playlist.trackIds.push(trackId);
        }
        playlist.updatedAt = new Date().toISOString();

        const token = getToken();
        if (token && !playlistId.startsWith("playlist_")) {
            try {
                const apiPlaylist = await updatePlaylistAPI(playlistId, token, { trackIds: playlist.trackIds });
                // We trust the local update as well, but API is truth
                playlist.updatedAt = apiPlaylist.updatedAt;
            } catch (err) {
                console.error("Failed to update track list on backend", err);
            }
        }

        await playlistStore.setItem(playlistId, playlist);
        reportPlaylistEvent("playlist.track_added", playlist, {
            // A device file's id never leaves the device (#2507).
            trackId: isLocalFileTrackId(trackId) ? undefined : trackId,
            addedCount: 1,
            position: typeof index === "number" ? index : playlist.trackIds.length - 1,
        });
    }
    return playlist;
}

/**
 * Add multiple tracks to a playlist
 */
export async function addTracksToPlaylist(
    playlistId: string,
    trackIds: string[],
    index?: number
): Promise<Playlist | null> {
    const playlist = await getPlaylist(playlistId);
    if (!playlist || isReadOnlyPlaylist(playlist)) return null;

    const existingSet = new Set(playlist.trackIds);
    const newTrackIds: string[] = [];
    for (const trackId of trackIds) {
        if (!existingSet.has(trackId)) {
            newTrackIds.push(trackId);
            existingSet.add(trackId);
        }
    }

    if (newTrackIds.length > 0) {
        if (typeof index === 'number' && index >= 0 && index <= playlist.trackIds.length) {
            playlist.trackIds.splice(index, 0, ...newTrackIds);
        } else {
            playlist.trackIds.push(...newTrackIds);
        }
        playlist.updatedAt = new Date().toISOString();

        const token = getToken();
        if (token && !playlistId.startsWith("playlist_")) {
            try {
                const apiPlaylist = await updatePlaylistAPI(playlistId, token, { trackIds: playlist.trackIds });
                playlist.updatedAt = apiPlaylist.updatedAt;
            } catch (err) {
                console.error("Failed to update track list on backend", err);
            }
        }

        await playlistStore.setItem(playlistId, playlist);
        reportPlaylistEvent("playlist.track_added", playlist, {
            addedCount: newTrackIds.length,
            position: typeof index === "number" ? index : playlist.trackIds.length - newTrackIds.length,
        });
    }

    return playlist;
}

/** A track as a playlist sees it: its own id plus its catalog id, if any. */
export type PlaylistTrackRef = { id: string; catalogTrackId?: string | null };

/**
 * The refs not already in `existingIds`. A saved catalog track has two ids —
 * its library id and its catalog id — and a playlist may hold either, so a
 * track counts as present when either one is. Duplicates within `refs` are
 * dropped too.
 */
export function newPlaylistTrackRefs(existingIds: readonly string[], refs: readonly PlaylistTrackRef[]) {
    const seen = new Set(existingIds);
    const fresh: PlaylistTrackRef[] = [];
    for (const ref of refs) {
        const keys = [ref.id, ref.catalogTrackId].filter((key): key is string => Boolean(key));
        if (keys.some((key) => seen.has(key))) continue;
        for (const key of keys) seen.add(key);
        fresh.push(ref);
    }
    return fresh;
}

/**
 * Add tracks, skipping any the playlist already holds under either of the
 * track's ids. Returns the playlist and how many tracks were actually added.
 */
export async function addTrackRefsToPlaylist(
    playlistId: string,
    refs: readonly PlaylistTrackRef[],
    index?: number
): Promise<{ playlist: Playlist; added: number } | null> {
    const playlist = await getPlaylist(playlistId);
    if (!playlist || isReadOnlyPlaylist(playlist)) return null;
    const fresh = newPlaylistTrackRefs(playlist.trackIds, refs);
    if (fresh.length === 0) return { playlist, added: 0 };
    const updated = await addTracksToPlaylist(playlistId, fresh.map((ref) => ref.id), index);
    return updated ? { playlist: updated, added: fresh.length } : null;
}

/**
 * Remove a track from a playlist
 */
export async function removeTrackFromPlaylist(
    playlistId: string,
    trackId: string
): Promise<Playlist | null> {
    const playlist = await getPlaylist(playlistId);
    if (!playlist || isReadOnlyPlaylist(playlist)) return null;

    const removing = playlistEntriesFor(playlist.trackIds, [trackId], await listCatalogSwaps());
    playlist.trackIds = playlist.trackIds.filter((id) => !removing.has(id));
    playlist.updatedAt = new Date().toISOString();

    const token = getToken();
    if (token && !playlistId.startsWith("playlist_")) {
        try {
            const apiPlaylist = await updatePlaylistAPI(playlistId, token, { trackIds: playlist.trackIds });
            playlist.updatedAt = apiPlaylist.updatedAt;
        } catch (err) {
            console.error("Failed to update track list on backend", err);
        }
    }

    await playlistStore.setItem(playlistId, playlist);
    reportPlaylistEvent("playlist.track_removed", playlist, {
        trackId,
        trackCount: playlist.trackIds.length,
    });
    return playlist;
}

/**
 * Remove several tracks from a playlist in one write (a multi-selection).
 * Every entry of each given id goes, as for `removeTrackFromPlaylist`.
 */
export async function removeTracksFromPlaylist(
    playlistId: string,
    trackIds: readonly string[]
): Promise<Playlist | null> {
    const playlist = await getPlaylist(playlistId);
    if (!playlist || isReadOnlyPlaylist(playlist)) return null;
    if (trackIds.length === 0) return playlist;
    // A song shown as the artist's version is kept under the id of the listener's file.
    const removing = playlistEntriesFor(playlist.trackIds, trackIds, await listCatalogSwaps());
    if (removing.size === 0) return playlist;

    playlist.trackIds = playlist.trackIds.filter((id) => !removing.has(id));
    playlist.updatedAt = new Date().toISOString();

    const token = getToken();
    if (token && !playlistId.startsWith("playlist_")) {
        try {
            const apiPlaylist = await updatePlaylistAPI(playlistId, token, { trackIds: playlist.trackIds });
            playlist.updatedAt = apiPlaylist.updatedAt;
        } catch (err) {
            console.error("Failed to update track list on backend", err);
        }
    }

    await playlistStore.setItem(playlistId, playlist);
    for (const trackId of removing) {
        reportPlaylistEvent("playlist.track_removed", playlist, {
            trackId,
            trackCount: playlist.trackIds.length,
        });
    }
    return playlist;
}

/**
 * Reorder tracks in a playlist
 */
export async function reorderTracks(
    playlistId: string,
    newTrackIds: string[]
): Promise<Playlist | null> {
    const playlist = await getPlaylist(playlistId);
    if (!playlist || isReadOnlyPlaylist(playlist)) return null;

    playlist.trackIds = newTrackIds;
    playlist.updatedAt = new Date().toISOString();

    const token = getToken();
    if (token && !playlistId.startsWith("playlist_")) {
        try {
            const apiPlaylist = await updatePlaylistAPI(playlistId, token, { trackIds: playlist.trackIds });
            playlist.updatedAt = apiPlaylist.updatedAt;
        } catch (err) {
            console.error("Failed to update track list on backend", err);
        }
    }

    await playlistStore.setItem(playlistId, playlist);
    reportPlaylistEvent("playlist.updated", playlist, {
        field: "order",
        trackCount: playlist.trackIds.length,
    });
    return playlist;
}

/**
 * Add tracks to a playlist based on criteria (album, artist, etc.)
 */
export async function addTracksByCriteria(
    playlistId: string,
    criteria: { album?: string; artist?: string }
): Promise<Playlist | null> {
    const playlist = await getPlaylist(playlistId);
    if (!playlist || isReadOnlyPlaylist(playlist)) return null;

    // Import listTracks to get all library tracks
    const { listTracks } = await import("./localLibrary");
    // What the Library shows: a file an artist's release stands in for is not listed.
    const allTracks = withoutReplacedFiles(await listTracks());

    const tracksToAdd = allTracks.filter(t => {
        if (criteria.album && t.album === criteria.album && t.artist === criteria.artist) return true;
        if (criteria.artist && !criteria.album && t.artist === criteria.artist) return true;
        return false;
    });

    if (tracksToAdd.length === 0) return playlist;

    return addTracksToPlaylist(playlistId, tracksToAdd.map(t => t.id));
}

function reportPlaylistEvent(
    eventName:
        | "playlist.created"
        | "playlist.updated"
        | "playlist.track_added"
        | "playlist.track_removed",
    playlist: Playlist,
    extra: Record<string, string | number | boolean | undefined> = {},
) {
    recordProductAnalyticsFromBrowser(eventName, {
        source: "playlist_store",
        subjectType: "playlist",
        subjectId: playlist.id,
        payload: {
            playlistId: playlist.id,
            trackCount: playlist.trackIds.length,
            hasFolder: Boolean(playlist.folderId),
            localOnly: playlist.id.startsWith("playlist_"),
            ...extra,
        },
    });
}

/** Queue snapshots are one write; an authenticated failure never falls back to a different playlist. */
export async function createQueuePlaylist(name: string, folderId: string | null, trackIds: string[],
    context: { sourceKind: "ad_hoc" | "modified_playlist"; queueCount: number; omittedCount: number }, tracks: LocalTrack[] = []): Promise<Playlist> {
    if (!name.trim() || !trackIds.length) throw new Error("Enter a name and select valid tracks.");
    const token = getToken();
    if (token) {
        const playlist = mapApiPlaylist(await createPlaylistAPI(token, {
            name: name.trim(), folderId: folderId ?? undefined, trackIds,
            queueContext: { origin: "player_queue", ...context },
        }));
        // The server already committed and emitted the canonical event. A cache
        // failure must not invite a duplicate retry of that successful operation.
        await playlistStore.setItem(playlist.id, playlist).catch(() => undefined);
        return playlist;
    }
    const metadataStore = localforage.createInstance({ name: "resonate", storeName: "tracks" });
    for (const track of tracks) {
        const id = track.catalogTrackId || track.id;
        if (trackIds.includes(id)) await metadataStore.setItem(id, { ...track, id });
    }
    const now = new Date().toISOString();
    const playlist: Playlist = { id: `playlist_${crypto.randomUUID()}`, name: name.trim(), folderId,
        trackIds, visibility: "private", createdAt: now, updatedAt: now };
    await playlistStore.setItem(playlist.id, playlist);
    return playlist; // Signed-out analytics follow the existing no-upload policy.
}

/**
 * #2751: save an AI DJ session's picks as a new private playlist, in one server write.
 * The DJ requires sign-in, so there is no local fallback: a failure is reported, never hidden.
 */
export async function createSessionPlaylist(name: string, trackIds: readonly string[]): Promise<Playlist> {
    const ids = [...new Set(trackIds)];
    if (!name.trim() || !ids.length) throw new Error("This session has no tracks to save.");
    const token = getToken();
    if (!token) throw new Error("Sign in to save playlists.");
    let playlist: Playlist;
    try {
        playlist = mapApiPlaylist(await createPlaylistAPI(token, { name: name.trim(), trackIds: ids }));
    } catch (error) {
        // A pick removed from the catalogue since the session: save the rest, once.
        const invalid = invalidTrackIdsOf(error);
        const rest = ids.filter((id) => !invalid.has(id));
        if (invalid.size === 0 || rest.length === 0 || rest.length === ids.length) throw error;
        playlist = mapApiPlaylist(await createPlaylistAPI(token, { name: name.trim(), trackIds: rest }));
    }
    // The server already emitted the canonical event; a cache failure must not invite a retry.
    await playlistStore.setItem(playlist.id, playlist).catch(() => undefined);
    return playlist;
}

function invalidTrackIdsOf(error: unknown): Set<string> {
    const details = error && typeof error === "object" && "details" in error ? (error as { details: unknown }).details : null;
    const ids = details && typeof details === "object" && "invalidTrackIds" in details
        ? (details as { invalidTrackIds: unknown }).invalidTrackIds
        : null;
    return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : []);
}
