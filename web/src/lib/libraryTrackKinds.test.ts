import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Every situation a library track can be in, and every decision the app takes
 * from it, in one table.
 *
 * A listener's library holds three kinds of music:
 *
 *   1. Resonate's catalog: an artist's release (and the parts of one a listener
 *      bought). It streams everywhere and its plays count for the artist.
 *   2. Their own file, read from a folder on one device. It plays only where
 *      that folder is. Private, never counted.
 *   3. Their own file with a private online copy. It plays on all their
 *      devices. Private, never counted.
 *
 * Each rule had its own test already. What was missing is the cross-check: the
 * same track put through every rule, so that no two of them can disagree about
 * what it is. The tracks here are not written by hand. They are what the real
 * `listTracks()` returns for the rows the server sends, on a device that links
 * some of the files and not others.
 *
 * To add a situation, add a row to SITUATIONS: TypeScript then asks for every
 * answer. To add a decision, add a field to `Expected` and a line to `decide`.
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
        getRemote: vi.fn(),
        saveMany: vi.fn(),
        link: vi.fn(),
        copies: vi.fn(),
        removeCopy: vi.fn(),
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

vi.mock("./api", async () => ({
    API_BASE: "https://api.test",
    ApiRequestError: (await import("../shared/api/request")).ApiRequestError,
    getPersonalUploadLinkAPI: mocks.link,
    getPersonalUploadsAPI: mocks.copies,
    deletePersonalUploadAPI: mocks.removeCopy,
    startPersonalUploadAPI: vi.fn(),
    completePersonalUploadAPI: vi.fn(),
    listLibraryTracksAPI: mocks.listRemote,
    saveLibraryTrackAPI: vi.fn(),
    saveLibraryTracksAPI: mocks.saveMany,
    getLibraryTrackAPI: mocks.getRemote,
    getTrack: vi.fn(),
    getReleaseTrackStreamUrl: (releaseId: string, trackId: string) => `/stream/${releaseId}/${trackId}`,
    getReleaseArtworkUrl: (releaseId: string) => `/artwork/${releaseId}`,
    getStemPreviewUrl: (stemId: string) => `/preview/${stemId}`,
}));
vi.mock("./libraryTracksEvents", () => ({ notifyLibraryTracksChanged: vi.fn() }));

import type { APILibraryTrack, PersonalUpload, PersonalUploadStatus } from "./api";
import { isPlayableEntry, OTHER_DEVICE_LABEL, resolveAvailability } from "../components/library/trackAvailability";
import { CountedPlayTracker } from "./countedPlay";
import { queueSnapshot } from "./listeningSession";
import {
    isOnOtherDevice,
    listTracks,
    resolveTrackPlayback,
    saveTracksMetadata,
    type LocalTrack,
} from "./localLibrary";
import { isOnlineCopyUrl } from "./onlineCopyLinks";
import { summarizeOtherDeviceFolders } from "./otherDeviceFolders";
import {
    canKeepOnThisDeviceOnly,
    canPutOnline,
    hasFileToLocate,
    removeOnlineCopies,
    setPersonalUploadsAccount,
} from "./personalUploads";
import {
    buildPlaybackCompletedPayload,
    buildPlaybackLifecyclePayload,
    getPlayerControlSubject,
    playbackSourceOf,
} from "./playbackAnalytics";
import {
    catalogTrackIdOf,
    isCatalogTrack,
    isLocalFileTrack,
    isLocalFileTrackId,
    isOwnFileTrack,
    libraryTrackKind,
    matchesLibraryOriginFilter,
    OWN_FILE_KINDS,
    type LibraryTrackKind,
} from "./trackIdentity";

// ---------------------------------------------------------------------------
// The rows the server sends.
// ---------------------------------------------------------------------------

const row = (fields: Partial<APILibraryTrack> & Pick<APILibraryTrack, "id" | "source">): APILibraryTrack => ({
    userId: "user-1",
    title: `Song ${fields.id}`,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...fields,
});

const copyOf = (trackId: string, status: PersonalUploadStatus): PersonalUpload => ({
    id: `up_${trackId}`, trackId, status, failureCode: status === "failed" ? "processing_failed" : null,
    durationSeconds: 180, partBytes: 8, partCount: 1, receivedParts: status === "uploading" ? 0 : 1, artworkUrl: null,
});

const catalogRow = () => row({
    id: "row-catalog", source: "remote", catalogTrackId: "trk_1", releaseId: "rel_1",
    remoteUrl: "https://api.test/catalog/releases/rel_1/tracks/trk_1/stream",
    remoteArtworkUrl: "https://api.test/catalog/releases/rel_1/artwork",
});

const stemRow = () => row({
    id: "stm_1", source: "remote", stemType: "vocals", isOwned: true, tokenId: "7",
    previewUrl: "https://api.test/catalog/stems/stm_1/preview",
});

/** One of the listener's own files. `here` says whether this device links it. */
const ownRow = (id: string, copy?: PersonalUploadStatus) => row({
    id, source: "local", sourcePath: `Album/${id}.flac`, fileSize: 1234, sourceFolder: "Caravelle",
    ...(copy ? { onlineCopy: copyOf(id, copy) } : {}),
});

// ---------------------------------------------------------------------------
// The situations, and the answer to every decision in each.
// ---------------------------------------------------------------------------

type Sound =
    /** Streams from Resonate's catalog. */
    | "catalog_stream"
    /** Read from the file on this device. */
    | "this_device"
    /** Streams the listener's private online copy. */
    | "online_copy"
    /** Nothing plays, and this is why. */
    | "other_device" | "preparing";

type Expected = {
    kind: LibraryTrackKind;
    /** The catalog track its plays, queues and analytics are about. Null: none, ever. */
    catalogId: string | null;
    /** It can be played on this device. */
    playsHere: boolean;
    sound: Sound;
    /** Short words beside the title when it cannot play; null when it can. */
    unplayableLabel: string | null;
    /** Hidden with "files on other devices", and counted in the notice about them. */
    onOtherDevice: boolean;
    /** "Play on all my devices" is offered. */
    canPutOnline: boolean;
    /** "Keep on this device only" is offered. */
    canKeepOnDeviceOnly: boolean;
    /** "File location" is offered. */
    canLocateFile: boolean;
};

type Situation = {
    name: string;
    row: () => APILibraryTrack;
    /** This device links the file (own files only). */
    here?: boolean;
    expect: Expected;
};

const OWN_NEVER = { catalogId: null } as const;

const SITUATIONS: Situation[] = [
    {
        name: "1. Resonate catalog: a saved release track",
        row: catalogRow,
        expect: {
            kind: "catalog", catalogId: "trk_1", playsHere: true, sound: "catalog_stream", unplayableLabel: null,
            onOtherDevice: false, canPutOnline: false, canKeepOnDeviceOnly: false, canLocateFile: false,
        },
    },
    {
        name: "1b. Resonate catalog: a part of a release the listener bought",
        row: stemRow,
        expect: {
            kind: "stem", catalogId: "stm_1", playsHere: true, sound: "catalog_stream", unplayableLabel: null,
            onOtherDevice: false, canPutOnline: false, canKeepOnDeviceOnly: false, canLocateFile: false,
        },
    },
    {
        name: "2. My file, this device only: on the device that has it",
        row: () => ownRow("local_here"), here: true,
        expect: {
            ...OWN_NEVER, kind: "device_file", playsHere: true, sound: "this_device", unplayableLabel: null,
            onOtherDevice: false, canPutOnline: true, canKeepOnDeviceOnly: false, canLocateFile: true,
        },
    },
    {
        name: "2. My file, this device only: seen from another device",
        row: () => ownRow("local_away"), here: false,
        expect: {
            ...OWN_NEVER, kind: "device_file", playsHere: false, sound: "other_device", unplayableLabel: OTHER_DEVICE_LABEL,
            onOtherDevice: true, canPutOnline: false, canKeepOnDeviceOnly: false, canLocateFile: true,
        },
    },
    {
        name: "3. My file, all my devices: on the device that has the file",
        row: () => ownRow("local_here_ready", "ready"), here: true,
        expect: {
            ...OWN_NEVER, kind: "everywhere_file", playsHere: true, sound: "this_device", unplayableLabel: null,
            onOtherDevice: false, canPutOnline: false, canKeepOnDeviceOnly: true, canLocateFile: true,
        },
    },
    {
        name: "3. My file, all my devices: on a device without the file",
        row: () => ownRow("local_away_ready", "ready"), here: false,
        expect: {
            ...OWN_NEVER, kind: "everywhere_file", playsHere: true, sound: "online_copy", unplayableLabel: null,
            onOtherDevice: false, canPutOnline: false, canKeepOnDeviceOnly: false, canLocateFile: false,
        },
    },
    {
        name: "2 → 3 under way: being sent, on the device that sends it",
        row: () => ownRow("local_here_uploading", "uploading"), here: true,
        expect: {
            ...OWN_NEVER, kind: "device_file", playsHere: true, sound: "this_device", unplayableLabel: null,
            onOtherDevice: false, canPutOnline: true, canKeepOnDeviceOnly: false, canLocateFile: true,
        },
    },
    {
        name: "2 → 3 under way: being prepared, on the device that sent it",
        row: () => ownRow("local_here_processing", "processing"), here: true,
        expect: {
            ...OWN_NEVER, kind: "device_file", playsHere: true, sound: "this_device", unplayableLabel: null,
            onOtherDevice: false, canPutOnline: false, canKeepOnDeviceOnly: false, canLocateFile: true,
        },
    },
    {
        name: "2 → 3 failed: on the device that has the file",
        row: () => ownRow("local_here_failed", "failed"), here: true,
        expect: {
            ...OWN_NEVER, kind: "device_file", playsHere: true, sound: "this_device", unplayableLabel: null,
            onOtherDevice: false, canPutOnline: true, canKeepOnDeviceOnly: false, canLocateFile: true,
        },
    },
    {
        name: "2 → 3 under way: being sent, seen from another device",
        row: () => ownRow("local_away_uploading", "uploading"), here: false,
        expect: {
            ...OWN_NEVER, kind: "device_file", playsHere: false, sound: "preparing", unplayableLabel: "Not finished",
            onOtherDevice: false, canPutOnline: false, canKeepOnDeviceOnly: false, canLocateFile: false,
        },
    },
    {
        name: "2 → 3 under way: being prepared, seen from another device",
        row: () => ownRow("local_away_processing", "processing"), here: false,
        expect: {
            ...OWN_NEVER, kind: "device_file", playsHere: false, sound: "preparing", unplayableLabel: "Getting ready",
            onOtherDevice: false, canPutOnline: false, canKeepOnDeviceOnly: false, canLocateFile: false,
        },
    },
    {
        name: "2 → 3 failed: seen from another device",
        row: () => ownRow("local_away_failed", "failed"), here: false,
        expect: {
            ...OWN_NEVER, kind: "device_file", playsHere: false, sound: "other_device", unplayableLabel: OTHER_DEVICE_LABEL,
            onOtherDevice: true, canPutOnline: false, canKeepOnDeviceOnly: false, canLocateFile: false,
        },
    },
];

// ---------------------------------------------------------------------------
// The device.
// ---------------------------------------------------------------------------

function fileHandle() {
    return {
        kind: "file",
        name: "song.flac",
        queryPermission: vi.fn(async () => "granted"),
        requestPermission: vi.fn(async () => "granted"),
        getFile: async () => ({ size: 1234, lastModified: 1 }) as unknown as File,
    } as unknown as FileSystemFileHandle;
}

/** The library as this device shows it, for rows the server sends. */
async function onThisDevice(rows: APILibraryTrack[], linked: string[]): Promise<Map<string, LocalTrack>> {
    for (const id of linked) mocks.store("fileHandles").set(id, fileHandle());
    mocks.listRemote.mockResolvedValue(rows);
    // A row asked for again (a queue saved earlier) answers as the server has it now.
    mocks.getRemote.mockImplementation(async (id: string) => {
        const found = rows.find((candidate) => candidate.id === id);
        if (!found) throw new Error("not found");
        return found;
    });
    return new Map((await listTracks()).map((track) => [track.id, track]));
}

async function trackFor(situation: Situation): Promise<LocalTrack> {
    const apiRow = situation.row();
    const tracks = await onThisDevice([apiRow], situation.here ? [apiRow.id] : []);
    return tracks.get(apiRow.id)!;
}

async function soundOf(track: LocalTrack): Promise<Sound> {
    const playback = await resolveTrackPlayback(track);
    if (playback.url === null) return playback.problem as Sound;
    if (playback.url.startsWith("blob:")) return "this_device";
    if (isOnlineCopyUrl(playback.url)) return "online_copy";
    if (playback.url.includes("/catalog/")) return "catalog_stream";
    throw new Error(`unexpected address: ${playback.url}`);
}

/** Every decision the app takes from what a track is, read from the real code. */
async function decide(track: LocalTrack): Promise<Expected> {
    const availability = resolveAvailability({
        ...track,
        // The server cannot see devices: it reports every own file the same way.
        availability: isOwnFileTrack(track)
            ? { state: "unavailable", reason: "local_file" }
            : { state: "available" },
    });
    return {
        kind: libraryTrackKind(track),
        catalogId: catalogTrackIdOf(track),
        playsHere: availability.playable,
        sound: await soundOf(track),
        unplayableLabel: availability.label,
        onOtherDevice: isOnOtherDevice(track),
        canPutOnline: canPutOnline(track),
        canKeepOnDeviceOnly: canKeepOnThisDeviceOnly(track),
        canLocateFile: hasFileToLocate(track),
    };
}

const countedPlayApi = () => ({
    start: vi.fn(async () => ({ playToken: "tok", requiredSeconds: 30 })),
    finish: vi.fn(async () => ({})),
});

const playback = (track: LocalTrack) => ({
    track, sessionId: "s1", playbackInstanceId: "i1", currentTimeSeconds: 120, durationSeconds: 180,
});

/** A session of the listener the rows belong to. */
const TOKEN = `h.${btoa(JSON.stringify({ sub: "user-1" }))}.s`;

let objectUrls = 0;

beforeEach(() => {
    mocks.stores.clear();
    for (const mock of [mocks.listRemote, mocks.getRemote, mocks.saveMany, mocks.link, mocks.copies, mocks.removeCopy]) {
        mock.mockReset();
    }
    mocks.link.mockImplementation(async (_token: string, id: string) => ({
        url: `/library/uploads/${id}/audio?t=1`,
        expiresAt: new Date(Date.now() + 6 * 3_600_000).toISOString(),
    }));
    mocks.copies.mockResolvedValue({ uploads: [] });
    objectUrls = 0;
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", { getItem: () => TOKEN });
    setPersonalUploadsAccount("user-1");
    vi.stubGlobal("URL", Object.assign(URL, {
        createObjectURL: vi.fn(() => `blob:file-${++objectUrls}`),
        revokeObjectURL: vi.fn(),
    }));
});

// ---------------------------------------------------------------------------

describe("every situation of a library track", () => {
    it.each(SITUATIONS)("$name", async (situation) => {
        expect(await decide(await trackFor(situation))).toEqual(situation.expect);
    });

    it("covers every kind, on a device with the file and on one without", () => {
        const kinds = new Set(SITUATIONS.map((situation) => situation.expect.kind));
        expect([...kinds].sort()).toEqual(["catalog", "device_file", "everywhere_file", "stem"]);
        for (const kind of OWN_FILE_KINDS) {
            const places = SITUATIONS.filter((situation) => situation.expect.kind === kind).map((situation) => situation.here);
            expect(places).toContain(true);
            expect(places).toContain(false);
        }
        const statuses = SITUATIONS.map((situation) => situation.row().onlineCopy?.status);
        for (const status of ["uploading", "processing", "ready", "failed"]) expect(statuses).toContain(status);
    });
});

describe("the line between the listener's own files and Resonate's catalog", () => {
    it.each(SITUATIONS)("holds every way it is asked: $name", async (situation) => {
        const track = await trackFor(situation);
        const own = OWN_FILE_KINDS.has(situation.expect.kind);

        // One answer, whichever helper is asked.
        expect(isOwnFileTrack(track)).toBe(own);
        expect(isLocalFileTrack(track)).toBe(own);
        expect(isCatalogTrack(track)).toBe(!own);
        expect(isLocalFileTrackId(track.id)).toBe(own);
        expect(matchesLibraryOriginFilter(track, "local")).toBe(own);
        expect(matchesLibraryOriginFilter(track, "catalog")).toBe(!own);

        // Counted plays: only Resonate's music asks the server for one.
        const api = countedPlayApi();
        new CountedPlayTracker(api).begin("jwt", track, "instance-1");
        expect(api.start).toHaveBeenCalledTimes(own ? 0 : 1);

        // Listening events: an own file sends none, and would be dropped if it did.
        expect(playbackSourceOf(track)).toBe(own ? "web_player_local" : "web_player");
        const completed = buildPlaybackCompletedPayload(playback(track));
        const lifecycle = buildPlaybackLifecyclePayload({ ...playback(track), action: "started" });
        const control = getPlayerControlSubject(track);
        if (own) {
            expect(completed).toBeNull();
            expect(lifecycle).toBeNull();
            expect(control).toEqual({ payload: {} });
        } else {
            expect(completed).toMatchObject({ trackId: situation.expect.catalogId, source: "web_player" });
            expect(lifecycle).toMatchObject({ trackId: situation.expect.catalogId, source: "web_player" });
            expect(control.subjectId).toBe(situation.expect.catalogId);
        }

        // A queue shared with the account or an assistant never names an own file.
        expect(queueSnapshot([track])).toEqual(own
            ? { trackIds: [], invalid: [track] }
            : { trackIds: [situation.expect.catalogId], invalid: [] });

        // Only an own file carries an online copy, a place on a disk or a folder.
        if (!own) {
            expect(track.onlineCopy).toBeUndefined();
            expect(track.onThisDevice).toBeUndefined();
        } else {
            expect(track.remoteUrl ?? track.previewUrl ?? track.catalogTrackId ?? track.stemType ?? null).toBeNull();
            expect(track.isOwned).toBe(false);
        }
    });

    it("saves a mixed queue to the library without turning an own file into a catalog row", async () => {
        const rows = SITUATIONS.map((situation) => situation.row());
        const tracks = [...(await onThisDevice(rows, [])).values()];
        mocks.saveMany.mockImplementation(async (_token: string, sent: APILibraryTrack[]) => sent.map((sentRow) => row(sentRow)));

        await saveTracksMetadata(tracks, "remote");

        const sent = mocks.saveMany.mock.calls[0][1] as APILibraryTrack[];
        expect(sent.map((sentRow) => sentRow.id).sort()).toEqual(["row-catalog", "stm_1"]);
        expect(sent.every((sentRow) => sentRow.source === "remote")).toBe(true);
    });

    it("counts in the notice about other devices only the files that cannot be heard here", async () => {
        const rows = SITUATIONS.map((situation) => situation.row());
        const here = SITUATIONS.filter((situation) => situation.here).map((situation) => situation.row().id);
        const tracks = [...(await onThisDevice(rows, here)).values()];
        const expected = SITUATIONS.filter((situation) => situation.expect.onOtherDevice).length;

        expect(summarizeOtherDeviceFolders(tracks)).toEqual([{ name: "Caravelle", count: expected }]);
        // And the ones that go into a queue are exactly the ones that play here.
        expect(tracks.filter((track) => isPlayableEntry(track)).map((track) => track.id).sort())
            .toEqual(SITUATIONS.filter((situation) => situation.expect.playsHere).map((situation) => situation.row().id).sort());
    });
});

describe("a row that mixes the kinds is still exactly one of them", () => {
    it("keeps an own file an own file, whatever catalog fields its row carries", async () => {
        // The server refuses such a row today; one stored before it did must not act like a release.
        const forged = row({
            ...ownRow("local_forged"),
            catalogTrackId: "trk_1", releaseId: "rel_1", stemType: "vocals", tokenId: "7",
            remoteUrl: "https://api.test/catalog/releases/rel_1/tracks/trk_1/stream",
            previewUrl: "https://api.test/catalog/stems/stm_1/preview",
        });
        const track = (await onThisDevice([forged], [])).get("local_forged")!;

        expect(libraryTrackKind(track)).toBe("device_file");
        expect(catalogTrackIdOf(track)).toBeNull();
        expect(await soundOf(track)).toBe("other_device");
        expect(playbackSourceOf(track)).toBe("web_player_local");
        expect(buildPlaybackCompletedPayload(playback(track))).toBeNull();
        expect(queueSnapshot([track]).trackIds).toEqual([]);
        const api = countedPlayApi();
        new CountedPlayTracker(api).begin("jwt", track, "instance-1");
        expect(api.start).not.toHaveBeenCalled();
    });

    it("keeps a catalog track a catalog track, whatever own-file fields its row carries", async () => {
        const forged = row({
            ...catalogRow(),
            sourcePath: "Album/song.flac", fileSize: 1234, sourceFolder: "Caravelle", isrc: "FRZ039800212",
            onlineCopy: copyOf("row-catalog", "ready"),
        });
        const track = (await onThisDevice([forged], ["row-catalog"])).get("row-catalog")!;

        expect(libraryTrackKind(track)).toBe("catalog");
        expect(catalogTrackIdOf(track)).toBe("trk_1");
        // Neither the file a device links under its id nor an online copy is ever played for it.
        expect(await soundOf(track)).toBe("catalog_stream");
        expect(mocks.link).not.toHaveBeenCalled();
        expect(track.onlineCopy).toBeUndefined();
        expect(track.isrc).toBeUndefined();
        expect(canPutOnline(track)).toBe(false);
        expect(canKeepOnThisDeviceOnly(track)).toBe(false);
        expect(hasFileToLocate(track)).toBe(false);
        expect(isOnOtherDevice({ ...track, available: false })).toBe(false);
        expect(playbackSourceOf(track)).toBe("web_player");
    });

    it("treats a row cached before kinds were recorded, holding a copy in the browser, as an own file everywhere", async () => {
        const legacy = { id: "local_old", title: "Old", blobKey: "blob_local_old", remoteUrl: "https://api.test/catalog/x" } as LocalTrack;
        mocks.store("audioBlobs").set("blob_local_old", new Blob(["x"]));

        expect(libraryTrackKind(legacy)).toBe("device_file");
        expect(catalogTrackIdOf(legacy)).toBeNull();
        expect(await soundOf(legacy)).toBe("this_device");
        expect(playbackSourceOf(legacy)).toBe("web_player_local");
    });

    it("never lets an online copy make a catalog track of an own file, at any stage", () => {
        for (const status of ["uploading", "processing", "ready", "failed"] as const) {
            const track = { id: "local_1", source: "local" as const, onlineCopy: { status } };
            expect(OWN_FILE_KINDS.has(libraryTrackKind(track))).toBe(true);
            expect(libraryTrackKind(track)).toBe(status === "ready" ? "everywhere_file" : "device_file");
        }
    });
});

describe("moving a file between “this device only” and “all my devices”", () => {
    /** What must not change while a file moves, on either device. */
    const identity = (track: LocalTrack) => ({
        id: track.id, source: track.source, catalogId: catalogTrackIdOf(track), own: isOwnFileTrack(track),
        counted: playbackSourceOf(track), title: track.title, sourcePath: track.sourcePath,
    });

    it.each([
        { device: "the device that has the file", here: true },
        { device: "another device", here: false },
    ])("changes where it plays on $device, and nothing about what it is", async ({ here }) => {
        const steps: Array<{ copy?: PersonalUploadStatus; kind: LibraryTrackKind; sound: Sound }> = [
            { kind: "device_file", sound: here ? "this_device" : "other_device" },
            { copy: "uploading", kind: "device_file", sound: here ? "this_device" : "preparing" },
            { copy: "processing", kind: "device_file", sound: here ? "this_device" : "preparing" },
            { copy: "ready", kind: "everywhere_file", sound: here ? "this_device" : "online_copy" },
            // "Keep on this device only": the copy is gone, the row and the file stay.
            { kind: "device_file", sound: here ? "this_device" : "other_device" },
        ];
        let before: ReturnType<typeof identity> | null = null;
        for (const step of steps) {
            const track = (await onThisDevice([ownRow("local_move", step.copy)], here ? ["local_move"] : [])).get("local_move")!;
            expect(libraryTrackKind(track)).toBe(step.kind);
            expect(await soundOf(track)).toBe(step.sound);
            if (before) expect(identity(track)).toEqual(before);
            before = identity(track);
        }
        expect(before).toMatchObject({ source: "local", catalogId: null, own: true, counted: "web_player_local" });
    });

    it("“Keep on this device only” deletes the online copy and never the song", async () => {
        const track = await trackFor(SITUATIONS.find((situation) => situation.expect.canKeepOnDeviceOnly)!);
        mocks.removeCopy.mockResolvedValue(undefined);

        await removeOnlineCopies([track]);

        expect(mocks.removeCopy).toHaveBeenCalledTimes(1);
        expect(mocks.removeCopy).toHaveBeenCalledWith(TOKEN, track.onlineCopy!.id);
    });

    it("offers “Keep on this device only” only where the file is, so a song is never left without sound", async () => {
        for (const situation of SITUATIONS) {
            const track = await trackFor(situation);
            if (!canKeepOnThisDeviceOnly(track)) continue;
            expect(track.onThisDevice).toBe(true);
            expect(libraryTrackKind(track)).toBe("everywhere_file");
        }
    });

    it("offers “Play on all my devices” only for an own file this device can read and that is not online yet", async () => {
        for (const situation of SITUATIONS) {
            const track = await trackFor(situation);
            if (!canPutOnline(track)) continue;
            expect(libraryTrackKind(track)).toBe("device_file");
            expect(track.onThisDevice).toBe(true);
        }
    });

    it("has no move for Resonate's catalog: it is already everywhere, and is never a file", async () => {
        for (const situation of SITUATIONS.filter((candidate) => !OWN_FILE_KINDS.has(candidate.expect.kind))) {
            const track = await trackFor(situation);
            mocks.removeCopy.mockReset();
            await removeOnlineCopies([track]);
            expect(mocks.removeCopy).not.toHaveBeenCalled();
        }
    });
});
