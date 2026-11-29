"use client";

import { useEffect, useRef, type RefObject } from "react";
import { BRAND_APP_ICONS } from "./brand";
import type { LocalTrack } from "./localLibrary";

/**
 * Operating-system media controls for the web player: lock screen, notification
 * shade, headset and car buttons, keyboard media keys. Built on the Media
 * Session API, which is a progressive enhancement: where it is missing the
 * player works exactly as before.
 */

/** Seconds moved by the OS "skip back" and "skip forward" buttons when they give no offset. */
export const MEDIA_SESSION_SEEK_STEP_SECONDS = 10;

/** Used when a track has no cover, so the lock screen still shows the app's mark. */
export const MEDIA_SESSION_FALLBACK_ARTWORK = BRAND_APP_ICONS.icon512;

const ARTWORK_SIZES = ["96x96", "192x192", "256x256", "512x512"];

export interface MediaSessionHandlers {
    play: () => void;
    pause: () => void;
    next: () => void;
    previous: () => void;
    /** Absolute position in seconds. */
    seekTo: (seconds: number) => void;
    stop: () => void;
}

export function mediaSessionSupported(): boolean {
    return typeof navigator !== "undefined" && "mediaSession" in navigator;
}

/** Guess an image MIME type from a URL so the OS can pick a decoder; undefined when unknown. */
function artworkType(src: string): string | undefined {
    if (src.startsWith("blob:") || src.startsWith("data:")) return undefined;
    const path = src.split(/[?#]/)[0].toLowerCase();
    if (path.endsWith(".png")) return "image/png";
    if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
    if (path.endsWith(".webp")) return "image/webp";
    return undefined;
}

export function buildMediaMetadataInit(
    track: Pick<LocalTrack, "title" | "artist" | "albumArtist" | "album" | "creditedArtistName">,
    artworkUrl: string | null,
): MediaMetadataInit {
    const src = artworkUrl || MEDIA_SESSION_FALLBACK_ARTWORK;
    const type = artworkType(src);
    return {
        title: track.title || "Untitled",
        artist: track.creditedArtistName || track.artist || track.albumArtist || "",
        album: track.album || "",
        artwork: ARTWORK_SIZES.map((sizes) => (type ? { src, sizes, type } : { src, sizes })),
    };
}

/**
 * Clamp a position state so `setPositionState` never throws: it rejects a
 * position past the duration, a negative one, and a non-finite duration
 * (live or not-yet-loaded audio). Returns null when no position can be shown.
 */
export function buildPositionState(
    duration: number,
    position: number,
    playbackRate: number,
): MediaPositionState | null {
    if (!Number.isFinite(duration) || duration <= 0) return null;
    const safePosition = Number.isFinite(position) ? Math.min(Math.max(position, 0), duration) : 0;
    const safeRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
    return { duration, position: safePosition, playbackRate: safeRate };
}

/** Target position for an OS seek action, in seconds and within the track. */
export function resolveSeekTarget(
    details: Pick<MediaSessionActionDetails, "action" | "seekTime" | "seekOffset">,
    currentTime: number,
    duration: number,
): number | null {
    if (!Number.isFinite(duration) || duration <= 0) return null;
    let target: number;
    if (details.action === "seekto") {
        if (typeof details.seekTime !== "number" || !Number.isFinite(details.seekTime)) return null;
        target = details.seekTime;
    } else if (details.action === "seekbackward") {
        target = currentTime - (details.seekOffset || MEDIA_SESSION_SEEK_STEP_SECONDS);
    } else if (details.action === "seekforward") {
        target = currentTime + (details.seekOffset || MEDIA_SESSION_SEEK_STEP_SECONDS);
    } else {
        return null;
    }
    return Math.min(Math.max(target, 0), duration);
}

function setActionHandler(action: MediaSessionAction, handler: MediaSessionActionHandler | null) {
    try {
        navigator.mediaSession.setActionHandler(action, handler);
    } catch {
        // Browsers throw for actions they do not know; the rest still register.
    }
}

const ACTIONS: MediaSessionAction[] = [
    "play",
    "pause",
    "previoustrack",
    "nexttrack",
    "seekto",
    "seekbackward",
    "seekforward",
    "stop",
];

/**
 * Keep the OS media controls in step with the player. `audioRef` is the main
 * playback element; position state is pushed on its discrete events (load,
 * seek, play, pause, rate change), not every time update, because the OS
 * extrapolates the position itself while playing.
 */
export function useMediaSession(options: {
    track: LocalTrack | null;
    artworkUrl: string | null;
    isPlaying: boolean;
    audioRef: RefObject<HTMLAudioElement | null>;
    handlers: MediaSessionHandlers;
}) {
    const { track, artworkUrl, isPlaying, audioRef, handlers } = options;
    const handlersRef = useRef(handlers);
    useEffect(() => {
        handlersRef.current = handlers;
    }, [handlers]);

    // Register the action handlers once; they read the latest callbacks from the ref.
    useEffect(() => {
        if (!mediaSessionSupported()) return;
        const seekHandler: MediaSessionActionHandler = (details) => {
            const audio = audioRef.current;
            if (!audio) return;
            const target = resolveSeekTarget(details, audio.currentTime, audio.duration);
            if (target !== null) handlersRef.current.seekTo(target);
        };
        setActionHandler("play", () => handlersRef.current.play());
        setActionHandler("pause", () => handlersRef.current.pause());
        setActionHandler("previoustrack", () => handlersRef.current.previous());
        setActionHandler("nexttrack", () => handlersRef.current.next());
        setActionHandler("seekto", seekHandler);
        setActionHandler("seekbackward", seekHandler);
        setActionHandler("seekforward", seekHandler);
        setActionHandler("stop", () => handlersRef.current.stop());
        return () => {
            ACTIONS.forEach((action) => setActionHandler(action, null));
        };
    }, [audioRef]);

    // Track title, artist, album and cover.
    useEffect(() => {
        if (!mediaSessionSupported() || typeof MediaMetadata === "undefined") return;
        navigator.mediaSession.metadata = track
            ? new MediaMetadata(buildMediaMetadataInit(track, artworkUrl))
            : null;
    }, [track, artworkUrl]);

    useEffect(() => {
        if (!mediaSessionSupported()) return;
        navigator.mediaSession.playbackState = track ? (isPlaying ? "playing" : "paused") : "none";
    }, [track, isPlaying]);

    // Position and duration, for the lock-screen progress bar and scrubbing.
    useEffect(() => {
        if (!mediaSessionSupported()) return;
        const audio = audioRef.current;
        if (!audio || typeof navigator.mediaSession.setPositionState !== "function") return;
        const update = () => {
            const state = buildPositionState(audio.duration, audio.currentTime, audio.playbackRate);
            try {
                navigator.mediaSession.setPositionState(state ?? undefined);
            } catch {
                // An out-of-range state is dropped; the next event sends a valid one.
            }
        };
        const events = ["loadedmetadata", "durationchange", "seeked", "play", "pause", "ratechange", "emptied"];
        events.forEach((name) => audio.addEventListener(name, update));
        update();
        return () => events.forEach((name) => audio.removeEventListener(name, update));
    }, [audioRef]);
}
