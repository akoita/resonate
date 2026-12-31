import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * #3180: one of the listener's own files while an artist's release plays in
 * its place. It must never be mistaken for any other kind of track: it stays
 * the listener's file, it is only not listed, and anything that names it gets
 * the release, unless the release cannot be reached.
 */
const mocks = vi.hoisted(() => ({
    tracks: new Map<string, unknown>(),
    token: "session-token" as string | null,
    listSwaps: vi.fn(),
    swap: vi.fn(),
    restore: vi.fn(),
    listRemote: vi.fn(),
    getLibraryTrack: vi.fn(),
    getCatalogTrack: vi.fn(),
    deleteOne: vi.fn(),
}));

vi.mock("localforage", () => ({
    default: {
        createInstance: ({ storeName }: { storeName: string }) => ({
            getItem: async (key: string) => storeName === "tracks" ? mocks.tracks.get(key) ?? null : null,
            setItem: async (key: string, value: unknown) => { if (storeName === "tracks") mocks.tracks.set(key, value); },
            keys: async () => [],
            iterate: async () => undefined,
            removeItem: async (key: string) => { if (storeName === "tracks") mocks.tracks.delete(key); },
        }),
    },
}));

vi.mock("./api", () => ({
    ApiRequestError: class ApiRequestError extends Error {},
    listCatalogSwapsAPI: mocks.listSwaps,
    swapForCatalogAPI: mocks.swap,
    restoreOwnFilesAPI: mocks.restore,
    listLibraryTracksAPI: mocks.listRemote,
    getLibraryTrackAPI: mocks.getLibraryTrack,
    deleteLibraryTrackAPI: mocks.deleteOne,
    getPersonalUploadsAPI: async () => ({ uploads: [] }),
    getTrack: mocks.getCatalogTrack,
    getReleaseTrackStreamUrl: (releaseId: string, trackId: string) => `/stream/${releaseId}/${trackId}`,
    getReleaseArtworkUrl: (releaseId: string) => `/artwork/${releaseId}`,
    getStemPreviewUrl: (stemId: string) => `/preview/${stemId}`,
}));

import {
    artistVersionIdFor,
    forgetCatalogSwaps,
    isReplacedByArtistVersion,
    listCatalogSwaps,
    playlistEntriesFor,
    restoreOwnFiles,
    subscribeCatalogSwapsChanged,
    swapForArtistVersions,
    withoutReplacedFiles,
} from "./catalogSwaps";
import { LIBRARY_TRACKS_CHANGED_EVENT } from "./libraryTracksEvents";
import { deleteTrack, getTrack, isOnOtherDevice, listTracks } from "./localLibrary";
import { isLocalFileTrack, isOwnFileTrack } from "./trackIdentity";

const FILE = "local_1_abc";
const RELEASED = "trk_released";
const swapped = (pairs: Array<[string, string]> = [[FILE, RELEASED]]) =>
    mocks.listSwaps.mockResolvedValue({ swaps: pairs.map(([trackId, catalogTrackId]) => ({ trackId, catalogTrackId })) });
const catalogTrack = { id: RELEASED, title: "Moonlight", artist: "Zoé Lune", releaseId: "rel", release: { id: "rel", title: "Night LP" } };
const apiFile = (over: object = {}) => ({
    id: FILE, source: "local", title: "03 moonlihgt", artist: null, createdAt: "2026-01-01T00:00:00Z", ...over,
});

beforeEach(() => {
    mocks.tracks.clear();
    mocks.token = "session-token";
    for (const mock of [mocks.listSwaps, mocks.swap, mocks.restore, mocks.listRemote, mocks.getLibraryTrack, mocks.getCatalogTrack, mocks.deleteOne]) mock.mockReset();
    mocks.listSwaps.mockResolvedValue({ swaps: [] });
    mocks.getLibraryTrack.mockRejectedValue(new Error("not in the library"));
    mocks.getCatalogTrack.mockResolvedValue(null);
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("localStorage", { getItem: () => mocks.token });
    forgetCatalogSwaps();
});

describe("which file is replaced", () => {
    it("is only one of the listener's own files with a release in its place", () => {
        expect(isReplacedByArtistVersion({ source: "local", replacedBy: { catalogTrackId: RELEASED } })).toBe(true);
        expect(isReplacedByArtistVersion({ source: "local" })).toBe(false);
        expect(isReplacedByArtistVersion({ source: "local", replacedBy: { catalogTrackId: "" } })).toBe(false);
        // The field on anything else means nothing: a catalog track or a stem is never "replaced".
        expect(isReplacedByArtistVersion({ source: "remote", replacedBy: { catalogTrackId: RELEASED } })).toBe(false);
        expect(isReplacedByArtistVersion({ source: "local", stemType: "vocals", replacedBy: { catalogTrackId: RELEASED } })).toBe(false);
    });

    it("leaves a replaced file out of what is shown, and nothing else", () => {
        const shown = withoutReplacedFiles([
            { id: "a", source: "local" as const, replacedBy: { catalogTrackId: RELEASED } },
            { id: "b", source: "local" as const },
            { id: "c", source: "remote" as const },
        ]);
        expect(shown.map((track) => track.id)).toEqual(["b", "c"]);
    });
});

describe("the swaps of the account", () => {
    it("are asked once for many songs, and again after a change", async () => {
        swapped();
        expect(await Promise.all([artistVersionIdFor(FILE), artistVersionIdFor("local_2"), listCatalogSwaps()]))
            .toEqual([RELEASED, null, new Map([[FILE, RELEASED]])]);
        expect(mocks.listSwaps).toHaveBeenCalledTimes(1);
        forgetCatalogSwaps();
        await artistVersionIdFor(FILE);
        expect(mocks.listSwaps).toHaveBeenCalledTimes(2);
    });

    it("are never asked for a track that cannot be a file of the listener's", async () => {
        swapped();
        expect(await artistVersionIdFor(RELEASED)).toBeNull();
        expect(await artistVersionIdFor("stem_trk_1_vocals")).toBeNull();
        expect(mocks.listSwaps).not.toHaveBeenCalled();
    });

    it("are none when signed out, and none when the account cannot be reached", async () => {
        swapped();
        mocks.token = null;
        expect(await artistVersionIdFor(FILE)).toBeNull();
        expect(mocks.listSwaps).not.toHaveBeenCalled();
        mocks.token = "session-token";
        mocks.listSwaps.mockRejectedValueOnce(new Error("offline"));
        expect(await artistVersionIdFor(FILE)).toBeNull();
        // A playlist of files asks once, not once per song, while the account is out of reach…
        expect(await artistVersionIdFor("local_2")).toBeNull();
        expect(mocks.listSwaps).toHaveBeenCalledTimes(1);
        // …and asks again after a change.
        forgetCatalogSwaps();
        expect(await artistVersionIdFor(FILE)).toBe(RELEASED);
    });

    it("does not keep a song waiting on an account that does not answer", async () => {
        vi.useFakeTimers();
        try {
            mocks.listSwaps.mockReturnValue(new Promise(() => undefined));
            const asked = artistVersionIdFor(FILE);
            await vi.advanceTimersByTimeAsync(4_000);
            expect(await asked).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it("belong to one session: the next listener on this browser gets their own", async () => {
        swapped();
        expect(await artistVersionIdFor(FILE)).toBe(RELEASED);
        mocks.token = "another-session";
        mocks.listSwaps.mockResolvedValue({ swaps: [] });
        expect(await artistVersionIdFor(FILE)).toBeNull();
    });
});

describe("a track asked for by the file's id", () => {
    beforeEach(() => {
        mocks.tracks.set(FILE, { id: FILE, source: "local", title: "03 moonlihgt", createdAt: "2026-01-01T00:00:00Z" });
    });

    it("is the artist's version while the swap is in force", async () => {
        swapped();
        mocks.getCatalogTrack.mockResolvedValue(catalogTrack);
        const track = await getTrack(FILE);
        expect(track).toMatchObject({ id: RELEASED, source: "remote", catalogTrackId: RELEASED, title: "Moonlight" });
        expect(isLocalFileTrack(track!)).toBe(false);
    });

    it("is the file itself without a swap, for code that manages the file, and when the release cannot be reached", async () => {
        mocks.getCatalogTrack.mockResolvedValue(catalogTrack);
        expect(await getTrack(FILE)).toMatchObject({ id: FILE, source: "local" });
        swapped();
        forgetCatalogSwaps();
        expect(await getTrack(FILE, { ownFile: true })).toMatchObject({ id: FILE, source: "local" });
        mocks.getCatalogTrack.mockResolvedValue(null);
        expect(await getTrack(FILE)).toMatchObject({ id: FILE, source: "local" });
        mocks.getCatalogTrack.mockRejectedValue(new Error("offline"));
        expect(await getTrack(FILE)).toMatchObject({ id: FILE, source: "local" });
    });

    it("never follows a swap to another file", async () => {
        swapped([[FILE, "local_2"]]);
        mocks.tracks.set("local_2", { id: "local_2", source: "local", title: "Another file", createdAt: "2026-01-01T00:00:00Z" });
        expect(await getTrack(FILE)).toMatchObject({ id: FILE });
    });

    it("leaves a catalog track's own id alone", async () => {
        swapped();
        mocks.getCatalogTrack.mockResolvedValue(catalogTrack);
        expect(await getTrack(RELEASED)).toMatchObject({ id: RELEASED });
        expect(mocks.listSwaps).not.toHaveBeenCalled();
    });

    it("deletes the file, not the release that stands in for it", async () => {
        swapped();
        mocks.getCatalogTrack.mockResolvedValue(catalogTrack);
        mocks.deleteOne.mockResolvedValue({ id: FILE });
        await deleteTrack(FILE);
        expect(mocks.deleteOne).toHaveBeenCalledWith(FILE, "session-token");
        expect(mocks.tracks.has(FILE)).toBe(false);
    });
});

describe("the library list", () => {
    it("keeps a replaced file a file of the listener's, marked, with its online copy", async () => {
        const onlineCopy = { id: "u", trackId: FILE, status: "ready" };
        mocks.listRemote.mockResolvedValue([
            apiFile({ replacedBy: { catalogTrackId: RELEASED }, onlineCopy }),
            apiFile({ id: "local_2", replacedBy: null }),
            { id: "row", source: "remote", catalogTrackId: RELEASED, title: "Moonlight", createdAt: "2026-01-02T00:00:00Z", replacedBy: { catalogTrackId: "x" } },
        ]);
        const tracks = await listTracks();
        const file = tracks.find((track) => track.id === FILE)!;
        expect(file).toMatchObject({ source: "local", replacedBy: { catalogTrackId: RELEASED }, onlineCopy: { status: "ready" }, available: true });
        expect([isLocalFileTrack(file), isOwnFileTrack(file), isOnOtherDevice(file), isReplacedByArtistVersion(file)])
            .toEqual([true, true, false, true]);
        // A file without a swap, and the artist's version itself, are not marked, whatever the server sends.
        expect(tracks.filter(isReplacedByArtistVersion).map((track) => track.id)).toEqual([FILE]);
        expect(tracks.find((track) => track.id === "row")!.replacedBy).toBeUndefined();
        expect(withoutReplacedFiles(tracks).map((track) => track.id).sort()).toEqual(["local_2", "row"]);
    });
});

describe("a playlist that holds a swapped file", () => {
    const swapsByFile = new Map([[FILE, RELEASED]]);

    it("is acted on through the file's entry when the song is shown as the artist's version", () => {
        expect([...playlistEntriesFor(["trk_other", FILE], [RELEASED], swapsByFile)]).toEqual([FILE]);
    });

    it("uses the id itself when the playlist holds it, and touches nothing it does not hold", () => {
        // The release was also added on its own: that entry is the one named.
        expect([...playlistEntriesFor([FILE, RELEASED], [RELEASED], swapsByFile)]).toEqual([RELEASED]);
        expect([...playlistEntriesFor([FILE, "trk_other"], [FILE, "trk_other"], swapsByFile)]).toEqual([FILE, "trk_other"]);
        expect([...playlistEntriesFor(["trk_other"], [RELEASED], swapsByFile)]).toEqual([]);
        expect([...playlistEntriesFor([FILE], [RELEASED], new Map())]).toEqual([]);
    });
});

describe("swapping and taking back", () => {
    it("tells the library and the queue what changed, and forgets what it knew", async () => {
        const library = vi.fn();
        const queue = vi.fn();
        window.addEventListener(LIBRARY_TRACKS_CHANGED_EVENT, library);
        const unsubscribe = subscribeCatalogSwapsChanged(queue);
        expect(await artistVersionIdFor(FILE)).toBeNull();

        mocks.swap.mockResolvedValue({ swapped: [FILE] });
        const pairs = [{ trackId: FILE, catalogTrackId: RELEASED }, { trackId: "local_refused", catalogTrackId: "trk_x" }];
        expect(await swapForArtistVersions(pairs, "session-token")).toEqual([pairs[0]]);
        expect(mocks.swap).toHaveBeenCalledWith("session-token", pairs);
        expect(queue).toHaveBeenLastCalledWith({ swapped: [pairs[0]], restored: [] });
        swapped();
        expect(await artistVersionIdFor(FILE)).toBe(RELEASED);

        mocks.restore.mockResolvedValue({ restored: [FILE] });
        expect(await restoreOwnFiles([FILE], "session-token")).toEqual([FILE]);
        expect(queue).toHaveBeenLastCalledWith({ swapped: [], restored: [FILE] });
        mocks.listSwaps.mockResolvedValue({ swaps: [] });
        expect(await artistVersionIdFor(FILE)).toBeNull();
        expect(library).toHaveBeenCalledTimes(2);

        unsubscribe();
        await restoreOwnFiles([FILE], "session-token");
        expect(queue).toHaveBeenCalledTimes(2);
    });

    it("asks the server nothing when there is nothing to do, and says nothing changed when it fails", async () => {
        const queue = vi.fn();
        subscribeCatalogSwapsChanged(queue);
        expect(await swapForArtistVersions([], "session-token")).toEqual([]);
        expect(await restoreOwnFiles([], "session-token")).toEqual([]);
        expect(mocks.swap).not.toHaveBeenCalled();
        mocks.swap.mockRejectedValue(new Error("offline"));
        await expect(swapForArtistVersions([{ trackId: FILE, catalogTrackId: RELEASED }], "session-token")).rejects.toThrow("offline");
        expect(queue).not.toHaveBeenCalled();
    });
});
