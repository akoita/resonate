/**
 * The artists of the listener's own files (#3081). An artist here is only a
 * name on their tracks: renaming one edits those tracks, and a picture chosen
 * for one is kept privately for their account so every device shows it. A
 * catalog artist is never changed.
 */
import { useCallback, useEffect, useState } from "react";
import { subscribeAccountChangedElsewhere } from "./accountChanges";
import { API_BASE } from "./api";
import { makeArtworkThumbnail, updateLocalTracks, type LocalTrack } from "./localLibrary";
import { isLocalFileTrack } from "./trackIdentity";

/** Pictures are matched by name, whatever the case (same rule as the server). */
export function artistPictureKey(name: string): string {
    return name.trim().toLowerCase();
}

export type ArtistPictures = Map<string, string>;

async function call(token: string, path: string, init: RequestInit = {}): Promise<Response> {
    const response = await fetch(`${API_BASE}/library/artist-pictures${path}`, {
        ...init,
        headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`Artist picture request failed (${response.status})`);
    return response;
}

export async function listArtistPictures(token: string): Promise<ArtistPictures> {
    const rows = (await (await call(token, "")).json()) as Array<{ name: string; url: string }>;
    return new Map(rows.map((row) => [row.name, `${API_BASE}${row.url}`]));
}

export async function setArtistPicture(token: string, name: string, image: Blob): Promise<void> {
    const thumbnail = await makeArtworkThumbnail(image);
    await call(token, `?name=${encodeURIComponent(name)}`, {
        method: "PUT",
        headers: { "Content-Type": thumbnail.type || "image/jpeg" },
        body: thumbnail,
    });
}

export async function removeArtistPicture(token: string, name: string): Promise<void> {
    await call(token, `?name=${encodeURIComponent(name)}`, { method: "DELETE" });
}

export async function renameArtistPicture(token: string, from: string, to: string): Promise<void> {
    await call(token, "/rename", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from, to }),
    });
}

/**
 * Give one artist of the listener's own files another name: their files that
 * carry it are edited, and where the album artist was the same it follows.
 * Catalog tracks in the list are left alone.
 */
export async function renameLocalArtist(tracks: LocalTrack[], from: string, to: string): Promise<LocalTrack[]> {
    return updateLocalTracks(
        tracks.filter(isLocalFileTrack).map((track) => ({
            track,
            edit: { artist: to, ...(track.albumArtist === from ? { albumArtist: to } : {}) },
        })),
    );
}

/** The pictures this account chose, and a way to read them again after a change. */
export function useArtistPictures(token: string | null): { pictures: ArtistPictures; reload: () => Promise<void> } {
    const [pictures, setPictures] = useState<ArtistPictures>(() => new Map());
    const reload = useCallback(async () => {
        if (!token) return;
        try {
            setPictures(await listArtistPictures(token));
        } catch {
            // Without them an artist shows an album cover, as before.
        }
    }, [token]);
    useEffect(() => {
        void Promise.resolve().then(reload);
        // A picture chosen on another device shows here too.
        return subscribeAccountChangedElsewhere("library", () => void reload());
    }, [reload]);
    return { pictures, reload };
}
