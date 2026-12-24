import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** #3081: sending the listener's own files, one at a time, without losing any. */
const mocks = vi.hoisted(() => ({
    overview: vi.fn(),
    start: vi.fn(),
    complete: vi.fn(),
    remove: vi.fn(),
    put: vi.fn(),
    rows: [] as unknown[],
    save: vi.fn(),
    discard: vi.fn(),
    metadata: vi.fn(),
    readLocalFile: vi.fn(),
    changed: vi.fn(),
}));

vi.mock("./api", async () => ({
    ApiRequestError: (await import("../shared/api/request")).ApiRequestError,
    API_BASE: "https://api.test",
    getPersonalUploadsAPI: mocks.overview,
    startPersonalUploadAPI: mocks.start,
    completePersonalUploadAPI: mocks.complete,
    deletePersonalUploadAPI: mocks.remove,
}));
vi.mock("./localLibrary", () => ({
    isLocalFileTrack: (track: { source?: string }) => track.source === "local",
    listTracks: async () => mocks.rows,
    saveTrackForOnlineCopy: mocks.save,
    discardUnsentTrack: mocks.discard,
    getArtworkBlob: async () => null,
    makeArtworkThumbnail: async (blob: Blob) => blob,
    readLocalFile: mocks.readLocalFile,
}));
vi.mock("./metadataExtractor", () => ({ extractMetadata: mocks.metadata }));
vi.mock("./uploadWithProgress", () => ({ putBlobWithProgress: mocks.put }));
vi.mock("./libraryTracksEvents", () => ({ notifyLibraryTracksChanged: mocks.changed }));

import { ApiRequestError } from "../shared/api/request";
import type { LocalTrack } from "./localLibrary";
import {
    addFilesOnline,
    addTracksOnline,
    canPutOnline,
    getPersonalUploadsSnapshot,
    refreshPersonalUploads,
    retryFailedUploads,
    setPersonalUploadsAccount,
    stopSending,
    summarizeUploads,
} from "./personalUploads";

const PART = 4;
const refusal = (status: number, code: string, extra = {}) => new ApiRequestError(code, status, { code, ...extra });
const file = (name: string, content = "12345678") => new File([content], name, { type: "audio/mpeg" });
const upload = (over: Record<string, unknown> = {}) => ({
    id: "up-1", trackId: "row-1", status: "uploading", failureCode: null, durationSeconds: 60,
    partBytes: PART, partCount: 2, receivedParts: 0, artworkUrl: null, ...over,
});
const limits = (over: Record<string, unknown> = {}) => ({
    enabled: true, usedSeconds: 0, limitSeconds: 36_000, maxFileBytes: 1000, maxTrackSeconds: 10_800,
    extensions: [".mp3", ".flac"], uploads: [], ...over,
});
const states = () => getPersonalUploadsSnapshot().items.map(({ name, state, failure }) => [name, state, failure]);
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

const untilStopped = (_url: string, _part: Blob, { signal }: { signal: AbortSignal }) =>
    new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new TypeError("Failed to fetch"))));

let windowEvents: string[];

beforeEach(async () => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    windowEvents = [];
    vi.stubGlobal("window", {
        addEventListener: (type: string) => windowEvents.push(`+${type}`),
        removeEventListener: (type: string) => windowEvents.push(`-${type}`),
    });
    vi.stubGlobal("localStorage", { getItem: () => "token" });
    mocks.rows = [];
    mocks.overview.mockResolvedValue(limits());
    mocks.metadata.mockResolvedValue({ title: "Song", artist: "A", duration: 60, artworkBlob: null });
    mocks.save.mockImplementation(async (tags: object) => ({ id: "row-1", source: "local", ...tags }));
    mocks.discard.mockResolvedValue(undefined);
    mocks.start.mockResolvedValue(upload());
    mocks.put.mockImplementation(async (url: string) => ({ receivedParts: Number(url.split("/").pop()) + 1 }));
    mocks.complete.mockResolvedValue(upload({ status: "processing", receivedParts: 2 }));
    mocks.remove.mockResolvedValue(null);
    setPersonalUploadsAccount("user-1");
    await settle();
    mocks.overview.mockResolvedValue(limits({ uploads: [upload({ status: "processing" })] }));
});

afterEach(() => {
    setPersonalUploadsAccount(null);
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("sending files", () => {
    it("ignores an answer asked for before the file was sent", async () => {
        let answer: (value: unknown) => void = () => undefined;
        mocks.overview.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
        const early = refreshPersonalUploads();
        mocks.overview.mockResolvedValue(limits({ uploads: [upload({ status: "processing" })] }));
        addFilesOnline([file("song.mp3")]);
        await settle();
        answer(limits());
        await early;
        expect(states()).toEqual([["song.mp3", "preparing", undefined]]);
        expect(mocks.discard).not.toHaveBeenCalled();
    });

    it("saves the song, sends its parts in order, then follows it until it plays everywhere", async () => {
        addFilesOnline([file("01 - song.mp3")]);
        await settle();

        expect(mocks.save.mock.calls[0]![0]).toMatchObject({ title: "Song", sourcePath: "01 - song.mp3", fileSize: 8 });
        expect(mocks.start).toHaveBeenCalledWith("token", { trackId: "row-1", sizeBytes: 8, durationSeconds: 60, rightsConfirmed: true });
        expect(mocks.put.mock.calls.map(([url]) => url)).toEqual([
            "https://api.test/library/uploads/up-1/parts/0", "https://api.test/library/uploads/up-1/parts/1",
        ]);
        expect(await (mocks.put.mock.calls[1]![1] as Blob).text()).toBe("5678");
        expect(states()).toEqual([["01 - song.mp3", "preparing", undefined]]);

        mocks.overview.mockResolvedValue(limits({ uploads: [upload({ status: "ready" })] }));
        await settle(4_000);
        expect(states()).toEqual([["01 - song.mp3", "ready", undefined]]);
    });

    it("sends a part again after a lost connection, and never the parts that arrived", async () => {
        mocks.put.mockResolvedValueOnce({ receivedParts: 1 }).mockRejectedValueOnce(new TypeError("Failed to fetch"));
        addFilesOnline([file("song.mp3")]);
        await settle(1_000);
        expect(mocks.put.mock.calls.map(([url]) => (url as string).slice(-1))).toEqual(["0", "1", "1"]);
        expect(states()[0]![1]).toBe("preparing");
    });

    it("keeps what was sent when the connection stays down, and continues on Try again", async () => {
        mocks.put.mockResolvedValueOnce({ receivedParts: 1 }).mockRejectedValue(new TypeError("Failed to fetch"));
        addFilesOnline([file("song.mp3")]);
        await settle(130_000);
        expect(states()).toEqual([["song.mp3", "failed", "connection"]]);
        expect(mocks.discard).not.toHaveBeenCalled();

        mocks.start.mockResolvedValue(upload({ receivedParts: 1 }));
        mocks.put.mockReset().mockResolvedValue({ receivedParts: 2 });
        mocks.rows = [{ id: "row-1", source: "local", sourcePath: "song.mp3", fileSize: 8, duration: 60 }];
        retryFailedUploads();
        await settle();
        expect(mocks.save).toHaveBeenCalledTimes(1);
        expect(mocks.put.mock.calls.map(([url]) => (url as string).slice(-1))).toEqual(["1"]);
        expect(states()[0]![1]).toBe("preparing");
    });

    it("uses the row the library already has for the same file", async () => {
        mocks.rows = [{ id: "row-9", source: "local", sourcePath: "Album/song.mp3", fileSize: 8, duration: 61 }];
        addFilesOnline([file("song.mp3")]);
        await settle();
        expect(mocks.save).not.toHaveBeenCalled();
        expect(mocks.start.mock.calls[0]![1]).toMatchObject({ trackId: "row-9", durationSeconds: 61 });
    });

    it("waits for room while earlier files are being prepared", async () => {
        mocks.start.mockRejectedValueOnce(refusal(429, "busy"));
        addFilesOnline([file("song.mp3")]);
        await settle();
        expect(states()[0]![1]).toBe("sending");
        await settle(5_000);
        expect(states()[0]![1]).toBe("preparing");
    });

    it("refuses what cannot work before sending anything, and goes on with the rest", async () => {
        addFilesOnline([
            new File(["x"], "notes.txt", { type: "text/plain" }),
            new File([], "empty.mp3"),
            file("huge.mp3", "x".repeat(1001)),
            file("song.mp3"),
        ]);
        await settle();
        expect(states()).toEqual([
            ["notes.txt", "failed", "not_audio"],
            ["empty.mp3", "failed", "file_empty"],
            ["huge.mp3", "failed", "file_too_large"],
            ["song.mp3", "preparing", undefined],
        ]);
    });

    it("leaves no empty song behind when the server refuses the file", async () => {
        mocks.start.mockRejectedValue(refusal(409, "over_limit", { usedSeconds: 35_990, limitSeconds: 36_000 }));
        addFilesOnline([file("song.mp3")]);
        await settle();
        expect(states()).toEqual([["song.mp3", "failed", "over_limit"]]);
        expect(mocks.discard).toHaveBeenCalledWith("row-1");
    });

    it("does not create a song that would not fit", async () => {
        mocks.overview.mockResolvedValue(limits({ usedSeconds: 35_990 }));
        await refreshPersonalUploads();
        addFilesOnline([file("song.mp3")]);
        await settle();
        expect(states()).toEqual([["song.mp3", "failed", "over_limit"]]);
        expect(mocks.save).not.toHaveBeenCalled();
    });

    it("takes the song back when the file turns out not to be music", async () => {
        mocks.overview.mockResolvedValue(limits({ uploads: [upload({ status: "failed", failureCode: "not_audio" })] }));
        addFilesOnline([file("song.mp3")]);
        await settle();
        expect(states()).toEqual([["song.mp3", "failed", "not_audio"]]);
        expect(mocks.discard).toHaveBeenCalledWith("row-1");
    });

    it("stops: the file being sent is taken back, the others are not started", async () => {
        mocks.put.mockImplementation(untilStopped);
        addFilesOnline([file("one.mp3"), file("two.mp3")]);
        await settle();
        expect(windowEvents).toContain("+beforeunload");
        stopSending();
        await settle();
        expect(states()).toEqual([]);
        expect(mocks.start).toHaveBeenCalledTimes(1);
        expect(mocks.remove).toHaveBeenCalledWith("token", "up-1");
        expect(mocks.discard).toHaveBeenCalledWith("row-1");
        expect(windowEvents.at(-1)).toBe("-beforeunload");
    });

    it("never shows one account what another was sending", async () => {
        mocks.put.mockImplementation(untilStopped);
        addFilesOnline([file("private.mp3")]);
        await settle();
        setPersonalUploadsAccount("user-2");
        expect(getPersonalUploadsSnapshot()).toEqual({ overview: null, items: [] });
        await settle();
    });
});

describe("files already in the library", () => {
    const track = (over: Partial<LocalTrack> = {}) => ({
        id: "row-1", title: "Song", source: "local", onThisDevice: true, onlineCopy: null, sourcePath: "A/song.mp3", fileSize: 8, duration: 60, ...over,
    }) as LocalTrack;

    it("offers only files this device can read and that are not online yet", () => {
        expect(canPutOnline(track())).toBe(true);
        expect(canPutOnline(track({ onlineCopy: upload({ status: "failed" }) as never }))).toBe(true);
        expect(canPutOnline(track({ onlineCopy: upload({ status: "ready" }) as never }))).toBe(false);
        expect(canPutOnline(track({ onThisDevice: false }))).toBe(false);
        expect(canPutOnline(track({ source: "remote" }))).toBe(false);
    });

    it("keeps the song in the library when its file cannot be opened", async () => {
        mocks.readLocalFile.mockResolvedValue(null);
        addTracksOnline([track()]);
        await settle();
        expect(states()).toEqual([["song.mp3", "failed", "unreadable"]]);
        expect(mocks.discard).not.toHaveBeenCalled();
    });
});

describe("the summary", () => {
    it("counts bytes over the files not refused, and groups failures", () => {
        const item = (state: string, sentBytes: number, failure?: string) => ({ key: state + sentBytes, name: `${state}${sentBytes}`, sizeBytes: 100, state, sentBytes, failure }) as never;
        expect(summarizeUploads([
            item("ready", 100), item("sending", 50), item("waiting", 0), item("failed", 0, "over_limit"), item("failed", 1, "over_limit"),
        ])).toEqual({
            total: 5, ready: 1, preparing: 0, toSend: 2, failed: 2, sentShare: 0.5,
            failures: [{ failure: "over_limit", names: ["failed0", "failed1"] }],
        });
    });
});
