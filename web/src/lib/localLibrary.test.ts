import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
    const tracks = new Map<string, unknown>();
    const omissions = new Map<string, unknown>();
    const deleteOne = vi.fn();
    const deleteMany = vi.fn();
    const listRemote = vi.fn();
    const getLibraryTrack = vi.fn();
    const getCatalogTrack = vi.fn();
    const saveMany = vi.fn();
    return { tracks, omissions, deleteOne, deleteMany, listRemote, getLibraryTrack, getCatalogTrack, saveMany };
});

vi.mock("localforage", () => ({
    default: {
        createInstance: ({ storeName }: { storeName: string }) => ({
            getItem: async (key: string) => storeName === "tracks" ? mocks.tracks.get(key) ?? null : mocks.omissions.get(key) ?? null,
            setItem: async (key: string, value: unknown) => {
                if (storeName === "libraryOmissions") mocks.omissions.set(key, value);
                if (storeName === "tracks") mocks.tracks.set(key, value);
            },
            keys: async () => storeName === "libraryOmissions" ? [...mocks.omissions.keys()] : [],
            removeItem: async (key: string) => { if (storeName === "tracks") mocks.tracks.delete(key); },
        }),
    },
}));

vi.mock("./api", () => ({
    ApiRequestError: class ApiRequestError extends Error {
        constructor(message: string, readonly status: number) { super(message); }
    },
    deleteLibraryTrackAPI: mocks.deleteOne,
    deleteLibraryTracksAPI: mocks.deleteMany,
    saveLibraryTracksAPI: mocks.saveMany,
    listLibraryTracksAPI: mocks.listRemote,
    getLibraryTrackAPI: mocks.getLibraryTrack,
    getPersonalUploadsAPI: async () => ({ uploads: [] }),
    getTrack: mocks.getCatalogTrack,
    getReleaseTrackStreamUrl: (releaseId: string, trackId: string) => `/stream/${releaseId}/${trackId}`,
    getReleaseArtworkUrl: (releaseId: string) => `/artwork/${releaseId}`,
    getStemPreviewUrl: (stemId: string) => `/preview/${stemId}`,
}));

import { ApiRequestError } from "./api";
import {
    deleteTrack,
    deleteTracks,
    fillMissingTags,
    getTrack,
    getTrackUrl,
    listLocalTrackOmissions,
    LOCAL_TAGS_VERSION,
    missingTagsPatch,
    needsTagRefresh,
    updateLocalTracks,
    withKnownDuration,
} from "./localLibrary";
import type { LocalTrack } from "./localLibrary";

describe("library removal", () => {
    beforeEach(() => {
        mocks.tracks.clear();
        mocks.omissions.clear();
        mocks.deleteOne.mockReset();
        mocks.deleteMany.mockReset();
        mocks.listRemote.mockReset();
        vi.stubGlobal("window", {});
        vi.stubGlobal("localStorage", { getItem: () => "session-token" });
    });

    it("keeps a track cached when its server delete fails", async () => {
        mocks.tracks.set("track-1", { id: "track-1" });
        mocks.deleteOne.mockRejectedValue(new Error("Server unavailable"));

        await expect(deleteTrack("track-1")).rejects.toThrow("Server unavailable");
        expect(mocks.tracks.has("track-1")).toBe(true);
    });

    it("removes a group only after its batch request succeeds", async () => {
        mocks.tracks.set("track-1", { id: "track-1" });
        mocks.tracks.set("track-2", { id: "track-2" });
        mocks.deleteMany.mockRejectedValueOnce(new Error("Server unavailable"));

        await expect(deleteTracks(["track-1", "track-2"])).rejects.toThrow("Server unavailable");
        expect([...mocks.tracks.keys()]).toEqual(["track-1", "track-2"]);

        mocks.deleteMany.mockResolvedValueOnce({ count: 2 });
        await deleteTracks(["track-1", "track-2", "track-1"]);
        expect(mocks.deleteMany).toHaveBeenLastCalledWith(["track-1", "track-2"], "session-token");
        expect(mocks.tracks.size).toBe(0);
    });

    it("records a removed scanned file so the next folder scan skips it", async () => {
        mocks.tracks.set("local-1", { id: "local-1", source: "local", sourcePath: "Music/song.mp3", fileSize: 123 });
        mocks.deleteOne.mockResolvedValue({ id: "local-1" });

        await deleteTrack("local-1");

        expect(await listLocalTrackOmissions()).toEqual(["Music/song.mp3:123"]);
        expect(mocks.tracks.has("local-1")).toBe(false);
    });

    it("removes a local file when the server never had its metadata", async () => {
        mocks.tracks.set("local-unsynced", { id: "local-unsynced", source: "local", sourcePath: "Music/offline.mp3", fileSize: 321 });
        mocks.deleteOne.mockRejectedValue(new ApiRequestError("Not found", 404, null));

        await deleteTrack("local-unsynced");

        expect(mocks.tracks.has("local-unsynced")).toBe(false);
        expect(await listLocalTrackOmissions()).toEqual(["Music/offline.mp3:321"]);
    });

    it("does not report a partial server batch as complete while a requested row remains", async () => {
        mocks.tracks.set("track-1", { id: "track-1" });
        mocks.tracks.set("track-2", { id: "track-2" });
        mocks.deleteMany.mockResolvedValue({ count: 1 });
        mocks.listRemote.mockResolvedValue([{ id: "track-2" }]);

        await expect(deleteTracks(["track-1", "track-2"])).rejects.toThrow("Some library tracks could not be removed");
        expect(mocks.tracks.has("track-2")).toBe(true);
    });
});

describe("getTrack catalog fallback", () => {
    const catalogTrack = {
        id: "trk-1",
        releaseId: "rel-1",
        title: "Signal One",
        position: 1,
        explicit: false,
        artist: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        aiDisclosure: null,
        stems: [
            { id: "stem-o", trackId: "trk-1", type: "ORIGINAL", uri: "gs://o", durationSeconds: 201, isEncrypted: true },
            { id: "stem-v", trackId: "trk-1", type: "vocals", uri: "gs://v", durationSeconds: 201, isEncrypted: true },
        ],
        release: {
            id: "rel-1",
            artistId: "artist-1",
            title: "Signals",
            status: "published",
            type: "single",
            primaryArtist: "Ada Mix",
            genre: "electronic",
            releaseDate: "2025-05-01T00:00:00.000Z",
            explicit: false,
            createdAt: "2025-05-01T00:00:00.000Z",
            artworkMimeType: "image/png",
        },
    };

    beforeEach(() => {
        mocks.tracks.clear();
        mocks.getLibraryTrack.mockReset();
        mocks.getCatalogTrack.mockReset();
        vi.stubGlobal("window", {});
    });

    it("resolves a playlist track outside the library into a playable remote track", async () => {
        vi.stubGlobal("localStorage", { getItem: () => "session-token" });
        mocks.getLibraryTrack.mockRejectedValue(new Error("Not found"));
        mocks.getCatalogTrack.mockResolvedValue(catalogTrack);

        const track = await getTrack("trk-1");

        expect(mocks.getCatalogTrack).toHaveBeenCalledWith("trk-1", "session-token");
        expect(track).toMatchObject({
            id: "trk-1",
            source: "remote",
            catalogTrackId: "trk-1",
            releaseId: "rel-1",
            artistId: "artist-1",
            artist: "Ada Mix",
            album: "Signals",
            genre: "electronic",
            year: 2025,
            duration: 201,
            remoteUrl: "/stream/rel-1/trk-1",
            remoteArtworkUrl: "/artwork/rel-1",
        });
        expect(track?.stems?.find((stem) => stem.id === "stem-v")).toMatchObject({
            uri: "/preview/stem-v",
            isEncrypted: false,
        });
    });

    it("tries the public catalog even when signed out", async () => {
        vi.stubGlobal("localStorage", { getItem: () => null });
        mocks.getCatalogTrack.mockResolvedValue(catalogTrack);

        const track = await getTrack("trk-1");

        expect(mocks.getLibraryTrack).not.toHaveBeenCalled();
        expect(mocks.getCatalogTrack).toHaveBeenCalledWith("trk-1", null);
        expect(track?.remoteUrl).toBe("/stream/rel-1/trk-1");
    });

    it("returns null when the track exists nowhere", async () => {
        vi.stubGlobal("localStorage", { getItem: () => null });
        mocks.getCatalogTrack.mockRejectedValue(new Error("Not found"));

        expect(await getTrack("missing")).toBeNull();
    });
});

describe("getTrackUrl", () => {
    const base: LocalTrack = {
        id: "lib-row-1",
        title: "Butu na moyi",
        artist: null,
        albumArtist: null,
        album: null,
        year: null,
        genre: null,
        duration: null,
        createdAt: "2026-10-31T00:00:00.000Z",
        source: "remote",
        catalogTrackId: "trk_1",
        releaseId: "rel_1",
    };

    it("streams a catalog row that lost its saved URL from the catalog", async () => {
        expect(await getTrackUrl(base)).toBe("/stream/rel_1/trk_1");
    });

    it("still has nothing to play for a stem row or a row without its release", async () => {
        expect(await getTrackUrl({ ...base, stemType: "vocals" })).toBeNull();
        expect(await getTrackUrl({ ...base, releaseId: null })).toBeNull();
    });
});

describe("withKnownDuration", () => {
    const base = { id: "trk-1", title: "Signal One", artist: null, albumArtist: null, album: null, year: null, genre: null, createdAt: "2026-01-01T00:00:00.000Z" };

    beforeEach(() => {
        mocks.getCatalogTrack.mockReset();
        vi.stubGlobal("window", {});
        vi.stubGlobal("localStorage", { getItem: () => null });
    });

    it("keeps a duration the row already has", async () => {
        const track = { ...base, duration: 180, source: "remote" } as LocalTrack;
        expect(await withKnownDuration(track)).toBe(track);
        expect(mocks.getCatalogTrack).not.toHaveBeenCalled();
    });

    it("takes the length from the stems before asking the catalog", async () => {
        const track = { ...base, duration: null, source: "remote", stems: [{ id: "s", uri: "u", type: "ORIGINAL", durationSeconds: 243 }] } as LocalTrack;
        expect((await withKnownDuration(track)).duration).toBe(243);
        expect(mocks.getCatalogTrack).not.toHaveBeenCalled();
    });

    it("asks the catalog for a platform track saved without a length", async () => {
        mocks.getCatalogTrack.mockResolvedValue({ id: "trk-1", stems: [{ id: "s", durationSeconds: 304 }] });
        const track = { ...base, duration: null, source: "remote", catalogTrackId: "trk-1" } as LocalTrack;
        expect((await withKnownDuration(track)).duration).toBe(304);
        expect(mocks.getCatalogTrack).toHaveBeenCalledWith("trk-1", null);
    });

    it("leaves a device file and an unreachable catalog alone", async () => {
        const local = { ...base, duration: null, source: "local" } as LocalTrack;
        expect(await withKnownDuration(local)).toBe(local);
        expect(mocks.getCatalogTrack).not.toHaveBeenCalled();

        mocks.getCatalogTrack.mockRejectedValue(new Error("offline"));
        const remote = { ...base, duration: null, source: "remote", catalogTrackId: "trk-1" } as LocalTrack;
        expect(await withKnownDuration(remote)).toBe(remote);
    });
});

describe("editing your own files", () => {
    const own = (id: string, extra: Partial<LocalTrack> = {}): LocalTrack => ({
        id, source: "local", title: id, artist: "Furax Barbarossa", albumArtist: null, album: "Caravelle",
        year: null, genre: null, duration: 1, createdAt: "2026-01-01", sourcePath: `${id}.wav`, fileSize: 1, ...extra,
    });

    beforeEach(() => {
        mocks.tracks.clear();
        mocks.saveMany.mockReset();
        mocks.saveMany.mockResolvedValue([]);
        vi.stubGlobal("window", {});
        vi.stubGlobal("localStorage", { getItem: () => "session-token" });
    });

    it("saves several tracks in one request and never touches catalog rows", async () => {
        const updated = await updateLocalTracks([
            { track: own("local_a"), edit: { year: 2022, genre: " Rap ", trackNumber: 1 } },
            { track: own("local_b"), edit: { year: 2022, genre: "Rap", trackNumber: 2 } },
        ]);
        expect(updated.map((t) => [t.year, t.genre, t.trackNumber])).toEqual([[2022, "Rap", 1], [2022, "Rap", 2]]);
        expect(mocks.saveMany).toHaveBeenCalledTimes(1);
        const [, sent] = mocks.saveMany.mock.calls[0]!;
        expect(sent[0]).toMatchObject({ id: "local_a", source: "local", year: 2022, trackNumber: 1 });

        await expect(updateLocalTracks([{ track: { ...own("t1"), source: "remote" }, edit: { year: 1 } }]))
            .rejects.toThrow("Only your own files");
    });

    it("keeps a title when an edit clears it", async () => {
        const [updated] = await updateLocalTracks([{ track: own("local_c"), edit: { title: "  " } }]);
        expect(updated?.title).toBe("local_c");
    });

    it("fills only empty fields from re-read tags", () => {
        const patch = missingTagsPatch(own("local_d", { genre: "Mine", trackNumber: null }), {
            genre: "From file", trackNumber: 4, year: 2022, label: null,
        });
        expect(patch).toEqual({ trackNumber: 4, year: 2022 });
    });

    it("reads a file's tags once per device", async () => {
        const track = own("local_e");
        expect(await needsTagRefresh(track)).toBe(true);
        await fillMissingTags([{ track, tags: { trackNumber: 5 } }]);
        expect(mocks.tracks.get("local_e")).toMatchObject({ trackNumber: 5, tagsVersion: LOCAL_TAGS_VERSION });
        expect(await needsTagRefresh(track)).toBe(false);
        expect(mocks.saveMany).toHaveBeenCalledTimes(1);

        // A file without new tags is marked read but not sent.
        await fillMissingTags([{ track: own("local_f"), tags: null }]);
        expect(mocks.saveMany).toHaveBeenCalledTimes(1);
        expect(mocks.tracks.get("local_f")).toMatchObject({ tagsVersion: LOCAL_TAGS_VERSION });
    });
});
