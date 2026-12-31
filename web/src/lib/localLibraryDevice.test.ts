import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * #2503 — local files are linked by handle, never copied into the browser, and
 * play only on the device that links them.
 */
const mocks = vi.hoisted(() => {
    const stores = new Map<string, Map<string, unknown>>();
    const store = (name: string) => {
        if (!stores.has(name)) stores.set(name, new Map());
        return stores.get(name)!;
    };
    return {
        stores,
        store,
        listRemote: vi.fn(),
        saveRemote: vi.fn(),
        getRemote: vi.fn(),
        link: vi.fn(),
        copies: vi.fn(),
    };
});

vi.mock("localforage", () => ({
    default: {
        createInstance: ({ storeName }: { storeName: string }) => {
            const data = () => mocks.store(storeName);
            return {
                getItem: async (key: string) => data().get(key) ?? null,
                setItem: async (key: string, value: unknown) => { data().set(key, value); return value; },
                removeItem: async (key: string) => { data().delete(key); },
                keys: async () => [...data().keys()],
                clear: async () => { data().clear(); },
                iterate: async (fn: (value: unknown, key: string) => void) => {
                    for (const [key, value] of data()) fn(value, key);
                },
            };
        },
    },
}));

vi.mock("./api", () => ({
    API_BASE: "https://api.test",
    ApiRequestError: class ApiRequestError extends Error {
        constructor(message: string, readonly status: number) { super(message); }
    },
    getPersonalUploadLinkAPI: mocks.link,
    getPersonalUploadsAPI: mocks.copies,
    listLibraryTracksAPI: mocks.listRemote,
    saveLibraryTrackAPI: mocks.saveRemote,
    getLibraryTrackAPI: mocks.getRemote,
    getTrack: vi.fn(),
    getReleaseTrackStreamUrl: (releaseId: string, trackId: string) => `/stream/${releaseId}/${trackId}`,
    getReleaseArtworkUrl: (releaseId: string) => `/artwork/${releaseId}`,
    getStemPreviewUrl: (stemId: string) => `/preview/${stemId}`,
}));

import { ApiRequestError, type PersonalUploadStatus } from "./api";
import {
    attachFileHandle,
    getArtworkUrl,
    getTrack,
    isOnOtherDevice,
    listTracks,
    resolveTrackPlayback,
    saveTrack,
    updateLocalTracks,
    saveTrackForOnlineCopy,
    type LocalTrack,
} from "./localLibrary";

function fileHandle(options: { permission?: PermissionState; getFile?: () => Promise<File> } = {}) {
    return {
        kind: "file",
        name: "song.mp3",
        queryPermission: vi.fn(async () => options.permission ?? "granted"),
        requestPermission: vi.fn(async () => options.permission ?? "granted"),
        getFile: options.getFile ?? (async () => ({ size: 10, lastModified: 1 }) as unknown as File),
    } as unknown as FileSystemFileHandle;
}

const apiRow = (overrides: Record<string, unknown>) => ({
    userId: "user-1",
    title: "Song",
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
});

let objectUrlCount = 0;

beforeEach(() => {
    mocks.stores.clear();
    mocks.listRemote.mockReset();
    mocks.saveRemote.mockReset();
    mocks.getRemote.mockReset();
    mocks.link.mockReset();
    objectUrlCount = 0;
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", { getItem: () => "session-token" });
    vi.stubGlobal("URL", Object.assign(URL, {
        createObjectURL: vi.fn(() => `blob:local-${++objectUrlCount}`),
        revokeObjectURL: vi.fn(),
    }));
});

describe("signed-in library on a device (#2504)", () => {
    it("marks a local track available only on the device that links its file", async () => {
        mocks.store("fileHandles").set("local-here", fileHandle());
        mocks.listRemote.mockResolvedValue([
            apiRow({ id: "local-here", source: "local" }),
            apiRow({ id: "local-elsewhere", source: "local" }),
            apiRow({ id: "remote-1", source: "remote", catalogTrackId: "trk_1" }),
        ]);

        const tracks = await listTracks();
        const byId = new Map(tracks.map((track) => [track.id, track]));

        expect(byId.get("local-here")?.available).toBe(true);
        expect(byId.get("local-elsewhere")?.available).toBe(false);
        expect(byId.get("remote-1")?.available).toBe(true);
    });

    it("points a cover the server saved as a path at the API", async () => {
        mocks.listRemote.mockResolvedValue([
            apiRow({ id: "by-assistant", source: "remote", catalogTrackId: "trk_1", remoteArtworkUrl: "/catalog/releases/rel_1/artwork" }),
            apiRow({ id: "by-web", source: "remote", catalogTrackId: "trk_2", remoteArtworkUrl: "https://cdn.test/cover.jpg" }),
        ]);

        const byId = new Map((await listTracks()).map((track) => [track.id, track]));

        expect(byId.get("by-assistant")?.remoteArtworkUrl).toBe("https://api.test/catalog/releases/rel_1/artwork");
        expect(byId.get("by-web")?.remoteArtworkUrl).toBe("https://cdn.test/cover.jpg");
    });

    it("still finds a legacy in-browser copy without loading the audio", async () => {
        mocks.store("tracks").set("legacy-1", { id: "legacy-1", source: "local", blobKey: "blob_legacy-1" });
        mocks.store("audioBlobs").set("blob_legacy-1", new Blob(["x"]));
        mocks.listRemote.mockResolvedValue([apiRow({ id: "legacy-1", source: "local" })]);

        const [track] = await listTracks();
        expect(track?.available).toBe(true);
        expect(track?.blobKey).toBe("blob_legacy-1");
    });
});

describe("saving a scanned file", () => {
    it("keeps a handle to the file, never a copy of the audio", async () => {
        mocks.saveRemote.mockImplementation(async (_token: string, track: { id: string }) => apiRow({ ...track }));
        const handle = fileHandle();

        const track = await saveTrack({ handle }, {
            title: "Song", artist: null, albumArtist: null, album: null, year: null, genre: null, duration: 180,
            sourcePath: "Music/song.mp3", fileSize: 10,
        });

        expect(mocks.store("fileHandles").get(track.id)).toBe(handle);
        expect(mocks.store("audioBlobs").size).toBe(0);
        expect(mocks.saveRemote.mock.calls[0]?.[1]).toMatchObject({ source: "local", sourcePath: "Music/song.mp3" });
        expect(track.available).toBe(true);
    });
});

describe("resolving playback", () => {
    const local = (overrides: Partial<LocalTrack> = {}): LocalTrack => ({
        id: "local-1", title: "Song", artist: null, albumArtist: null, album: null, year: null, genre: null,
        duration: null, createdAt: "2026-11-01T00:00:00.000Z", source: "local", ...overrides,
    });

    it("reads a linked file from disk", async () => {
        mocks.store("fileHandles").set("local-1", fileHandle());
        await expect(resolveTrackPlayback(local())).resolves.toEqual({ url: "blob:local-1", problem: null });
    });

    it("says the file is on another device when nothing links it here", async () => {
        await expect(resolveTrackPlayback(local())).resolves.toEqual({ url: null, problem: "other_device" });
    });

    it("asks for permission when the browser has not been allowed to read it", async () => {
        mocks.store("fileHandles").set("local-1", fileHandle({ permission: "denied" }));
        await expect(resolveTrackPlayback(local())).resolves.toEqual({ url: null, problem: "needs_permission" });
    });

    it("reports a moved or deleted file", async () => {
        const gone = Object.assign(new Error("gone"), { name: "NotFoundError" });
        mocks.store("fileHandles").set("local-1", fileHandle({ getFile: async () => { throw gone; } }));
        await expect(resolveTrackPlayback(local())).resolves.toEqual({ url: null, problem: "missing" });
    });

    it("never streams a catalog URL for a local row", async () => {
        const forged = local({ remoteUrl: "/catalog/releases/rel-1/tracks/trk-1/stream" });
        await expect(resolveTrackPlayback(forged)).resolves.toEqual({ url: null, problem: "other_device" });
    });

    it("streams catalog tracks from the platform", async () => {
        const remote = local({ id: "trk-1", source: "remote", remoteUrl: "/catalog/releases/rel-1/tracks/trk-1/stream" });
        await expect(resolveTrackPlayback(remote)).resolves.toMatchObject({ problem: null });
    });
});

describe("linking an existing row", () => {
    it("drops the legacy copy once the file on disk is linked", async () => {
        mocks.store("tracks").set("legacy-1", { id: "legacy-1", source: "local", blobKey: "blob_legacy-1" });
        mocks.store("audioBlobs").set("blob_legacy-1", new Blob(["x"]));
        const handle = fileHandle();

        await attachFileHandle({ id: "legacy-1", source: "local" } as LocalTrack, handle);

        expect(mocks.store("fileHandles").get("legacy-1")).toBe(handle);
        expect(mocks.store("audioBlobs").has("blob_legacy-1")).toBe(false);
        expect((mocks.store("tracks").get("legacy-1") as LocalTrack).blobKey).toBeUndefined();
    });

    it("never links a catalog row to a file", async () => {
        await attachFileHandle({ id: "trk-1", source: "remote" } as LocalTrack, fileHandle());
        expect(mocks.store("fileHandles").size).toBe(0);
    });
});

describe("online copies of the listener's own files (#3081)", () => {
    let copies = 0;
    /** Each test plays its own copy: addresses are cached per copy. */
    const online = (status: PersonalUploadStatus = "ready", artworkUrl: string | null = null) => ({
        id: `up-${++copies}`, trackId: "local-1", status, failureCode: null, durationSeconds: 60,
        partBytes: 8, partCount: 1, receivedParts: 1, artworkUrl,
    });
    const own = (overrides: Partial<LocalTrack> = {}) => ({
        id: "local-1", title: "Song", source: "local", createdAt: "2026-11-01T00:00:00.000Z", ...overrides,
    }) as LocalTrack;
    const linkFor = (hours: number) => async (_token: string, id: string) => ({
        url: `/library/uploads/${id}/audio?t=${mocks.link.mock.calls.length}`,
        expiresAt: new Date(Date.now() + hours * 3_600_000).toISOString(),
    });

    it("plays everywhere: a file that is online is available without being on this device", async () => {
        mocks.listRemote.mockResolvedValue([
            apiRow({ id: "ready", source: "local", onlineCopy: online() }),
            apiRow({ id: "soon", source: "local", onlineCopy: online("processing") }),
            apiRow({ id: "elsewhere", source: "local" }),
        ]);
        const byId = new Map((await listTracks()).map((track) => [track.id, track]));
        expect(byId.get("ready")).toMatchObject({ available: true, onThisDevice: false });
        expect(byId.get("soon")).toMatchObject({ available: false, onThisDevice: false });
        expect(isOnOtherDevice(byId.get("soon")!)).toBe(false);
        expect(isOnOtherDevice(byId.get("elsewhere")!)).toBe(true);
    });

    it("prefers the file on this device", async () => {
        mocks.store("fileHandles").set("local-1", fileHandle());
        await expect(resolveTrackPlayback(own({ onlineCopy: online() }))).resolves.toEqual({ url: "blob:local-1", problem: null });
        expect(mocks.link).not.toHaveBeenCalled();
    });

    it("streams the online copy, on the same address until it is about to end", async () => {
        mocks.link.mockImplementation(linkFor(6));
        const track = own({ onlineCopy: online() });
        const first = await resolveTrackPlayback(track);
        expect(first.url).toBe(`https://api.test/library/uploads/${track.onlineCopy!.id}/audio?t=1`);
        await expect(resolveTrackPlayback(track)).resolves.toEqual(first);

        const ending = own({ onlineCopy: online() });
        mocks.link.mockImplementation(linkFor(0.5));
        const before = await resolveTrackPlayback(ending);
        expect((await resolveTrackPlayback(ending)).url).not.toBe(before.url);
    });

    it("asks nothing when the browser may not read the file yet but a copy is online", async () => {
        const handle = fileHandle({ permission: "prompt" });
        mocks.store("fileHandles").set("local-1", handle);
        mocks.link.mockImplementation(linkFor(6));
        expect((await resolveTrackPlayback(own({ onlineCopy: online() }))).url).toContain("/library/uploads/");
        expect((handle as unknown as { requestPermission: unknown }).requestPermission).not.toHaveBeenCalled();
    });

    it("falls back to the online copy when the file was moved", async () => {
        mocks.store("fileHandles").set("local-1", fileHandle({ getFile: async () => { throw new Error("gone"); } }));
        mocks.link.mockImplementation(linkFor(6));
        expect((await resolveTrackPlayback(own({ onlineCopy: online() }))).url).toContain("/library/uploads/");
    });

    it("finds a copy made after the queue was saved, and says when it is not ready", async () => {
        mocks.link.mockImplementation(linkFor(6));
        mocks.getRemote.mockResolvedValue(apiRow({ id: "local-1", source: "local", onlineCopy: online() }));
        expect((await resolveTrackPlayback(own())).url).toContain("/library/uploads/");
        mocks.getRemote.mockResolvedValue(apiRow({ id: "local-1", source: "local", onlineCopy: online("processing") }));
        await expect(resolveTrackPlayback(own())).resolves.toEqual({ url: null, problem: "preparing" });
    });

    it("tells a removed copy from a lost connection", async () => {
        mocks.link.mockRejectedValue(new ApiRequestError("gone", 404, undefined));
        mocks.getRemote.mockResolvedValue(apiRow({ id: "local-1", source: "local" }));
        await expect(resolveTrackPlayback(own({ onlineCopy: online() }))).resolves.toEqual({ url: null, problem: "other_device" });
        mocks.link.mockRejectedValue(new TypeError("Failed to fetch"));
        await expect(resolveTrackPlayback(own({ onlineCopy: online() }))).resolves.toEqual({ url: null, problem: "unreachable" });
    });

    it("asks the account once about a playlist of songs whose files are not here", async () => {
        const ids = ["local-1", "local-2", "local-3"];
        for (const id of ids) mocks.store("tracks").set(id, own({ id }));
        mocks.copies.mockResolvedValue({ uploads: ids.slice(0, 2).map((trackId) => ({ ...online(), trackId })) });
        const tracks = await Promise.all(ids.map((id) => getTrack(id)));
        expect(tracks.map((track) => track?.available)).toEqual([true, true, false]);
        expect(mocks.copies).toHaveBeenCalledTimes(1);
        expect(mocks.getRemote).not.toHaveBeenCalled();
    });

    it("says whether a song is new to the account, and does not need room in the browser", async () => {
        const full = vi.spyOn(mocks.store("tracks"), "set").mockImplementation(() => { throw new Error("QuotaExceededError"); });
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        mocks.saveRemote.mockResolvedValueOnce(apiRow({ id: "local-1", source: "local" }));
        const tags = { title: "Song", artist: null, albumArtist: null, album: null, year: null, genre: null, duration: 60 };
        await expect(saveTrackForOnlineCopy("t", "local-1", tags)).resolves.toMatchObject({ created: true, track: { id: "local-1" } });
        full.mockRestore();
        warn.mockRestore();
        mocks.saveRemote.mockResolvedValueOnce(apiRow({ id: "local-old", source: "local" }));
        await expect(saveTrackForOnlineCopy("t", "local-2", tags)).resolves.toMatchObject({ created: false, track: { id: "local-old" } });
    });

    it("shows the cover kept with the copy when this device has none", async () => {
        const track = own({ onlineCopy: online("ready", "/library/uploads/up/artwork?t=x") });
        await expect(getArtworkUrl(track)).resolves.toBe("https://api.test/library/uploads/up/artwork?t=x");
    });

    it("sends a cover chosen here to the online copy, so every device shows it", async () => {
        const copy = online("ready", "/library/uploads/up/artwork?v=old&t=x");
        const fetched = vi.fn(async () => ({ ok: true, json: async () => ({ artworkUrl: "/library/uploads/up/artwork?v=new&t=y" }) }));
        vi.stubGlobal("fetch", fetched);
        const cover = new Blob(["cover"], { type: "image/png" });
        const [updated] = await updateLocalTracks([{ track: own({ onlineCopy: copy }), edit: {} }], cover);

        expect(fetched).toHaveBeenCalledWith(
            `https://api.test/library/uploads/${copy.id}/artwork`,
            expect.objectContaining({ method: "PUT", body: cover }),
        );
        expect(updated?.onlineCopy?.artworkUrl).toBe("/library/uploads/up/artwork?v=new&t=y");
        // This device keeps showing its own picture, which is the one online.
        await expect(getArtworkUrl(updated!)).resolves.toMatch(/^blob:/);
        vi.unstubAllGlobals();
    });

    it("keeps the cover chosen here in front when it could not be sent yet", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
        const copy = online("ready", "/library/uploads/up/artwork?v=old&t=x");
        const [updated] = await updateLocalTracks([{ track: own({ onlineCopy: copy }), edit: {} }], new Blob(["cover"]));
        await expect(getArtworkUrl(updated!)).resolves.toMatch(/^blob:/);
        vi.unstubAllGlobals();
    });

    it("shows a cover chosen on another device instead of the older one kept here", async () => {
        mocks.store("artwork").set("artwork_local-1", new Blob(["old"]));
        const track = own({
            artworkKey: "artwork_local-1",
            coverOnlineVersion: "old",
            onlineCopy: online("ready", "/library/uploads/up/artwork?v=new&t=x"),
        });
        await expect(getArtworkUrl(track)).resolves.toBe("https://api.test/library/uploads/up/artwork?v=new&t=x");
        // A device that never recorded a version treats the online cover as the chosen one.
        await expect(getArtworkUrl({ ...track, coverOnlineVersion: undefined })).resolves.toContain("v=new");
    });
});
