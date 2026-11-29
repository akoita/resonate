import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Run effects immediately so the hook can be exercised without a DOM renderer.
const cleanups = vi.hoisted(() => [] as Array<void | (() => void)>);
vi.mock("react", () => ({
    useEffect: (effect: () => void | (() => void)) => {
        cleanups.push(effect());
    },
    useRef: <T,>(value: T) => ({ current: value }),
}));

import {
    MEDIA_SESSION_FALLBACK_ARTWORK,
    MEDIA_SESSION_SEEK_STEP_SECONDS,
    buildMediaMetadataInit,
    buildPositionState,
    resolveSeekTarget,
    useMediaSession,
    type MediaSessionHandlers,
} from "./mediaSession";
import type { LocalTrack } from "./localLibrary";

const track = {
    id: "t1",
    title: "Night Drive",
    artist: "Ada",
    albumArtist: null,
    album: "Roads",
    year: null,
    genre: null,
    duration: 200,
    createdAt: "2026-01-01T00:00:00.000Z",
} as LocalTrack;

describe("buildMediaMetadataInit", () => {
    it("uses the track title, artist, album and cover", () => {
        const init = buildMediaMetadataInit(track, "https://cdn.example/cover.jpg?x=1");
        expect(init.title).toBe("Night Drive");
        expect(init.artist).toBe("Ada");
        expect(init.album).toBe("Roads");
        expect(init.artwork?.[0]).toEqual({ src: "https://cdn.example/cover.jpg?x=1", sizes: "96x96", type: "image/jpeg" });
        expect(init.artwork).toHaveLength(4);
    });

    it("prefers the credited artist and falls back to the app mark without a cover", () => {
        const init = buildMediaMetadataInit({ ...track, creditedArtistName: "Ada & Co" }, null);
        expect(init.artist).toBe("Ada & Co");
        expect(init.artwork?.[0]).toEqual({ src: MEDIA_SESSION_FALLBACK_ARTWORK, sizes: "96x96", type: "image/png" });
    });

    it("omits the type for local blob covers", () => {
        const init = buildMediaMetadataInit(track, "blob:http://localhost/abc");
        expect(init.artwork?.[0]).toEqual({ src: "blob:http://localhost/abc", sizes: "96x96" });
    });
});

describe("buildPositionState", () => {
    it("returns null before the duration is known", () => {
        expect(buildPositionState(NaN, 0, 1)).toBeNull();
        expect(buildPositionState(Infinity, 0, 1)).toBeNull();
        expect(buildPositionState(0, 0, 1)).toBeNull();
    });

    it("clamps the position and rate into valid values", () => {
        expect(buildPositionState(100, 120, 1)).toEqual({ duration: 100, position: 100, playbackRate: 1 });
        expect(buildPositionState(100, -3, 0)).toEqual({ duration: 100, position: 0, playbackRate: 1 });
    });
});

describe("resolveSeekTarget", () => {
    it("handles absolute and relative seeks within the track", () => {
        expect(resolveSeekTarget({ action: "seekto", seekTime: 42 }, 10, 100)).toBe(42);
        expect(resolveSeekTarget({ action: "seekforward" }, 10, 100)).toBe(10 + MEDIA_SESSION_SEEK_STEP_SECONDS);
        expect(resolveSeekTarget({ action: "seekbackward", seekOffset: 30 }, 10, 100)).toBe(0);
        expect(resolveSeekTarget({ action: "seekforward", seekOffset: 30 }, 90, 100)).toBe(100);
    });

    it("ignores seeks it cannot place", () => {
        expect(resolveSeekTarget({ action: "seekto" }, 10, 100)).toBeNull();
        expect(resolveSeekTarget({ action: "seekto", seekTime: 5 }, 0, NaN)).toBeNull();
        expect(resolveSeekTarget({ action: "play" }, 0, 100)).toBeNull();
    });
});

describe("useMediaSession", () => {
    type Handler = (details: Partial<MediaSessionActionDetails>) => void;
    let actionHandlers: Map<string, Handler | null>;
    let mediaSession: {
        metadata: unknown;
        playbackState: string;
        setActionHandler: (action: string, handler: Handler | null) => void;
        setPositionState: ReturnType<typeof vi.fn>;
    };

    beforeEach(() => {
        actionHandlers = new Map();
        mediaSession = {
            metadata: null,
            playbackState: "none",
            setActionHandler: (action, handler) => {
                if (action === "stop") throw new Error("unsupported");
                actionHandlers.set(action, handler);
            },
            setPositionState: vi.fn(),
        };
        vi.stubGlobal("navigator", { mediaSession });
        vi.stubGlobal("MediaMetadata", class {
            constructor(public init: MediaMetadataInit) {}
        });
    });

    afterEach(() => {
        cleanups.splice(0).forEach((cleanup) => cleanup?.());
        vi.unstubAllGlobals();
    });

    function fakeAudio() {
        const listeners = new Map<string, () => void>();
        return {
            duration: 200,
            currentTime: 50,
            playbackRate: 1,
            addEventListener: (name: string, fn: () => void) => listeners.set(name, fn),
            removeEventListener: (name: string) => listeners.delete(name),
            fire: (name: string) => listeners.get(name)?.(),
            listeners,
        };
    }

    function handlers(): MediaSessionHandlers {
        return { play: vi.fn(), pause: vi.fn(), next: vi.fn(), previous: vi.fn(), seekTo: vi.fn(), stop: vi.fn() };
    }

    it("publishes metadata, playback state and position, and routes OS actions", () => {
        const audio = fakeAudio();
        const h = handlers();
        useMediaSession({
            track,
            artworkUrl: null,
            isPlaying: true,
            audioRef: { current: audio as unknown as HTMLAudioElement },
            handlers: h,
        });

        expect((mediaSession.metadata as { init: MediaMetadataInit }).init.title).toBe("Night Drive");
        expect(mediaSession.playbackState).toBe("playing");
        expect(mediaSession.setPositionState).toHaveBeenLastCalledWith({ duration: 200, position: 50, playbackRate: 1 });

        actionHandlers.get("nexttrack")?.({ action: "nexttrack" });
        actionHandlers.get("previoustrack")?.({ action: "previoustrack" });
        actionHandlers.get("pause")?.({ action: "pause" });
        actionHandlers.get("seekforward")?.({ action: "seekforward" });
        expect(h.next).toHaveBeenCalledOnce();
        expect(h.previous).toHaveBeenCalledOnce();
        expect(h.pause).toHaveBeenCalledOnce();
        expect(h.seekTo).toHaveBeenCalledWith(60);

        audio.currentTime = 80;
        audio.fire("seeked");
        expect(mediaSession.setPositionState).toHaveBeenLastCalledWith({ duration: 200, position: 80, playbackRate: 1 });
    });

    it("clears everything on cleanup and shows nothing without a track", () => {
        const audio = fakeAudio();
        useMediaSession({
            track: null,
            artworkUrl: null,
            isPlaying: false,
            audioRef: { current: audio as unknown as HTMLAudioElement },
            handlers: handlers(),
        });
        expect(mediaSession.metadata).toBeNull();
        expect(mediaSession.playbackState).toBe("none");

        cleanups.splice(0).forEach((cleanup) => cleanup?.());
        expect(actionHandlers.get("play")).toBeNull();
        expect(audio.listeners.size).toBe(0);
    });

    it("does nothing where the API is missing", () => {
        vi.stubGlobal("navigator", {});
        expect(() =>
            useMediaSession({
                track,
                artworkUrl: null,
                isPlaying: true,
                audioRef: { current: null },
                handlers: handlers(),
            }),
        ).not.toThrow();
    });
});
