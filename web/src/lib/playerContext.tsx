"use client";
import { getDjSet } from "./agentDjSet";
import { loadWalletTools } from "./walletOnDemand";
import { sanitizeStemUrl } from "./urlUtils";

// AuthSig type definition
interface AuthSig {
    sig: string;
    derivedVia: string;
    signedMessage: string;
    address: string;
}

// Global Shared AuthSig Cache
let cachedAuthSig: AuthSig | null = null;
let lastAuthSigAddress: string | null = null;
let authSigPromise: Promise<AuthSig> | null = null;

const devLog = (...args: unknown[]) => {
    if (process.env.NODE_ENV !== "production") {
        console.log(...args);
    }
};

/**
 * Shared function to get or generate AuthSig.
 * Prevents multiple signatures from being requested simultaneously.
 */
const getAuthSig = async (signMessage: (msg: string) => Promise<string>, address: string) => {
    const checksumAddress = (await loadWalletTools()).getAddress(address);
    if (cachedAuthSig && lastAuthSigAddress === checksumAddress) {
        return cachedAuthSig;
    }

    if (authSigPromise) {
        devLog("[AuthSig] Waiting for existing signature process...");
        return authSigPromise;
    }

    authSigPromise = (async () => {
        try {
            devLog("[AuthSig] Requesting new signature via ZeroDev...");
            const now = new Date().toISOString();
            const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)))
                .map(b => b.toString(16).padStart(2, '0'))
                .join('');
            const expiration = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
            const siweMessage = `${window.location.host} wants you to sign in with your Ethereum account:\n${checksumAddress}\n\nLogin to Resonate\n\nURI: ${window.location.origin}\nVersion: 1\nChain ID: 11155111\nNonce: ${nonce}\nIssued At: ${now}\nExpiration Time: ${expiration}`;

            const signature = await signMessage(siweMessage);
            const isSmartContractSig = signature.length > 132;

            const authSig = {
                sig: signature,
                derivedVia: isSmartContractSig ? "EIP1271" : "web3.eth.personal.sign",
                signedMessage: siweMessage,
                address: checksumAddress,
            };

            cachedAuthSig = authSig;
            lastAuthSigAddress = checksumAddress;
            devLog("[AuthSig] Signature generated and cached.");
            return authSig;
        } finally {
            authSigPromise = null;
        }
    })();

    return authSigPromise;
};

// Global cache for decrypted blob URLs to handle React strict mode
const decryptedBlobCache = new Map<string, string>();
// Promises for in-flight decryption to allow waiting
const decryptionPromises = new Map<string, Promise<string>>();

/** Plain words for why a track did not load (#2503). */
function playbackProblemMessage(title: string, problem: TrackPlayback["problem"]): string {
    switch (problem) {
        case "other_device":
            return `"${title}" is a file on another device. To hear it here, open Resonate on that device and choose "Play on all my devices" in the track's menu.`;
        case "needs_permission":
            return `Resonate needs your permission to read "${title}" from your music folder. Press play again and allow access.`;
        case "missing":
            return `"${title}" was moved, renamed or deleted on this device. Rescan your library folders in Settings.`;
        case "preparing":
            return `"${title}" is still being prepared for all your devices. Try again in a few minutes.`;
        case "unreachable":
            return `Resonate could not be reached to play "${title}". Check your connection and try again.`;
        default:
            return `"${title}" has no playable audio on this device or on Resonate.`;
    }
}

import { useAuth } from "../components/auth/AuthProvider";
import { useToast } from "../components/ui/Toast";

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { useWorkingImage } from "../hooks/useWorkingImage";
import { finishCountedPlay, isClientTelemetryRefused, recordPlaybackCompleted, recordPlaybackEvent, startCountedPlay } from "./api";
import { isProductAnalyticsAllowed, noteServerRefusal } from "./analyticsConsent";
import { useMediaSession, type MediaSessionHandlers } from "./mediaSession";
import { forgetOnlineCopyUrl, isOnlineCopyUrl } from "./onlineCopyLinks";
import { LocalTrack, resolveTrackPlayback, getArtworkUrl, getTrack, isLocalFileTrack, savePlayerState, loadPlayerState, type TrackPlayback } from "./localLibrary";
import { subscribeAccountChangedElsewhere } from "./accountChanges";
import { listCatalogSwaps, subscribeCatalogSwapsChanged } from "./catalogSwaps";
import { replaceQueueTracks } from "./queueSwaps";
import {
    buildPlaybackCompletedPayload,
    buildPlaybackLifecyclePayload,
    getPlayerControlSubject,
    createPlaybackAnalyticsInstanceId,
    getPlaybackAnalyticsSessionId,
    getPlaybackDjSessionId,
    getPlaybackPlaylistId,
    PLAYBACK_HEARTBEAT_SECONDS,
    type PlaybackLifecycleAction,
    shouldReportPlaybackCompleted,
    shouldReportPlayedThrough,
} from "./playbackAnalytics";
import {
    appendQueueTracks,
    createShuffleCycleState,
    insertQueueTracksAtGap,
    insertQueueTracksNext,
    moveQueueTrack,
    removeQueueIndices,
    reconcileShuffleCycle,
    shuffleNext,
    previousPressAction,
    shufflePrevious,
    type QueueBatchResult,
    type ShuffleCycleState,
} from "./playerQueue";
import { MIXER_MASTER_SILENT_VOLUME, setPlayerVolume, togglePlayerMute } from "./playerVolume";
import { decideDjIntro, djIntroLabel, DJ_INTRO_TIMEOUT_MS, loadDjIntroPlan, readDjIntrosEnabled, recordDjIntroOutcome, saveDjIntroPlan, type DjIntroOutcome, type DjIntroPlan } from "./djIntros";

import { queueSourceKind, validateSegment, createFiniteRepeat, consumeRepeat, scheduleTrackRepeat, scheduledRepeatFor, takeScheduledRepeat, type SegmentLoop, type FiniteRepeat, type QueueSource, type QueuePlayOptions, type ScheduledRepeats } from "./listeningSession";

import { recordProductAnalyticsFromBrowser, type ProductAnalyticsEventName, type ProductAnalyticsPayload } from "./productAnalytics";
import { CountedPlayTracker } from "./countedPlay";
import { usePlayerFlow, type FlowSeam } from "./flow/usePlayerFlow";
import type { FlowMode } from "./flow/flowMode";
import { createPlayerPositionStore, PlayerPositionContext } from "./playerPosition";

interface PlayerContextType {
    segmentLoop: SegmentLoop | null;
    setSegmentLoop: (start: number, end: number) => boolean;
    clearSegmentLoop: () => void;
    finiteRepeat: FiniteRepeat | null;
    setFiniteRepeat: (target: "track" | "queue", count: number) => boolean;
    clearFiniteRepeat: () => void;
    /** Additional repeats for any track: applies now if it is playing, otherwise when it next starts. 0 cancels. */
    setTrackRepeats: (track: LocalTrack, count: number) => boolean;
    /** Additional repeats set for a track: the live remaining count if it is playing, else its scheduled count. */
    trackRepeatsFor: (track: LocalTrack) => number;
    scheduledRepeats: ScheduledRepeats;
    queueSource: QueueSource;
    queueSourceKind: ReturnType<typeof queueSourceKind>;
    currentTrack: LocalTrack | null;
    queue: LocalTrack[];
    currentIndex: number;
    isPlaying: boolean;
    duration: number;
    artworkUrl: string | null;
    volume: number;
    muted: boolean;
    shuffle: boolean;
    repeatMode: "none" | "one" | "all";
    playQueue: (list: LocalTrack[], startIndex: number, options?: QueuePlayOptions) => Promise<void>;
    nextTrack: () => void;
    prevTrack: () => void;
    togglePlay: () => void;
    toggleShuffle: () => void;
    toggleRepeatMode: () => void;
    seek: (percent: number) => void;
    setVolume: (value: number) => void;
    toggleMute: () => void;
    stop: () => void;
    addToQueue: (track: LocalTrack) => QueueBatchResult;
    playNext: (track: LocalTrack) => QueueBatchResult;
    addTracksToQueue: (tracks: LocalTrack[]) => QueueBatchResult;
    playTracksNext: (tracks: LocalTrack[]) => QueueBatchResult;
    removeFromQueue: (index: number) => void;
    /** Move a queue row to a gap (0 = before the first row, length = after the last). */
    moveInQueue: (from: number, gap: number) => void;
    /** Put tracks at a gap in the queue; already queued tracks move there. */
    insertTracksAt: (tracks: LocalTrack[], gap: number) => QueueBatchResult;
    /**
     * Play on after tracks were added to a queue that had already run out. Null
     * when there is nothing to do: something plays, the listener paused, sought
     * or stopped, or nothing follows. "too_late" when the queue ran out more than
     * `withinMs` ago, so nothing was started.
     */
    continueAfterEnd: (withinMs?: number) => "playing" | "too_late" | null;
    /** Remove several queue positions in one step. */
    removeQueueTracks: (indices: number[]) => void;
    /**
     * Put back a queue taken earlier (Undo for Clear queue). The current track
     * keeps playing; only the list, its position and its source come back.
     */
    restoreQueue: (tracks: LocalTrack[], currentIndex: number, source: QueueSource) => void;
    setRepeatMode: (mode: "none" | "one" | "all") => void;
    // Mixer support
    mixerMode: boolean;
    toggleMixerMode: () => void;
    setMixerVolumes: (volumes: Record<string, number>) => void;
    mixerVolumes: Record<string, number>;
    /** Hear only these stems, in sync with the song (#3035). Null brings back what played before. */
    soloStems: (types: string[] | null) => void;
    /** True while `soloStems` is holding the song back. */
    soloing: boolean;
    /**
     * Have these stems loaded and waiting, silent, so hearing one alone starts at
     * once (#3035). Null lets them go. Without it a stem starts loading only when
     * asked for, and a short hold ends before any sound.
     */
    warmStems: (types: string[] | null) => void;
    /** Whether the asked part is heard yet: on its way, playing, or not playable right now. */
    soloState: SoloState;
    /** Where the song is right now, in seconds: finer than `usePlayerPosition`, for drawing. */
    getPlaybackTime: () => number;
    /** The artist intro playing before the current track in an AI DJ session (#2796), or null. */
    djIntro: { trackId: string; label: string } | null;
    /** End the intro now and start the track. */
    skipDjIntro: () => void;
    /** How tracks hand over to each other: off, a gentle blend, or a long one. Kept on this device. */
    flowMode: FlowMode;
    setFlowMode: (mode: FlowMode) => void;
    /** What happens between the current track and the next, with the facts behind it. */
    flowSeam: FlowSeam;
}

export type SoloState = "idle" | "loading" | "playing" | "failed";

/** A part that fails to load is asked for again after these waits, then given up on. */
const STEM_RETRY_DELAYS_MS = [1500, 3000];

const PlayerContext = createContext<PlayerContextType | undefined>(undefined);

interface StemAudioProps {
    stem: {
        uri: string;
        type: string;
        isEncrypted?: boolean;
        encryptionMetadata?: string | null;
    };
    masterAudio: HTMLAudioElement | null;
    isPlaying: boolean;
    volume: number;
    mixerVolume: number;
    enabled: boolean;
    /** Load the audio and keep it paused, ready to play the moment it is enabled. */
    warm: boolean;
    onMount: (type: string, el: HTMLAudioElement) => void;
    onUnmount: (type: string) => void;
    onPlaybackStarted: (type: string) => void;
    /** The audio could not be loaded, even asked for again. */
    onLoadFailed: (type: string) => void;
}

const StemAudio = React.memo(({ stem, masterAudio, isPlaying, volume, mixerVolume, enabled, warm, onMount, onUnmount, onPlaybackStarted, onLoadFailed }: StemAudioProps) => {
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const retryRef = useRef<{ count: number; timer: ReturnType<typeof setTimeout> | null; gaveUp: boolean }>({ count: 0, timer: null, gaveUp: false });
    const [streamUrl, setStreamUrl] = useState<string | null>(null);
    const [, setIsDecrypting] = useState(false);
    const { signMessage, address, token } = useAuth();
    const type = stem.type.toLowerCase();
    const shouldLoad = warm || (enabled && mixerVolume > 0 && volume > 0);
    // Read when the audio becomes playable, without loading it again when they change.
    const levelRef = useRef({ enabled, level: mixerVolume * volume });
    useEffect(() => {
        levelRef.current = { enabled, level: mixerVolume * volume };
    }, [enabled, mixerVolume, volume]);

    // 1. Handle Decryption and Object URLs
    useEffect(() => {
        let active = true;
        const currentUri = sanitizeStemUrl(stem.uri) || stem.uri;

        const loadAudio = async () => {
            if (!shouldLoad) {
                setStreamUrl(null);
                setIsDecrypting(false);
                return;
            }

            // Check if we already have a cached blob URL
            const cachedUrl = decryptedBlobCache.get(currentUri);
            if (cachedUrl) {
                devLog(`[StemAudio:${type}] Using cached blob URL`);
                setStreamUrl(cachedUrl);
                setIsDecrypting(false);
                return;
            }

            devLog(`[StemAudio:${type}] Loading... Encrypted: ${stem.isEncrypted}, URI: ${currentUri}`);

            if (!stem.isEncrypted) {
                devLog(`[StemAudio:${type}] Not encrypted, using raw URI.`);
                setStreamUrl(currentUri);
                return;
            }

            // Check if decryption is already in progress - wait for it
            const existingPromise = decryptionPromises.get(currentUri);
            if (existingPromise) {
                devLog(`[StemAudio:${type}] Waiting for existing decryption...`);
                setIsDecrypting(true);
                try {
                    const url = await existingPromise;
                    if (active) {
                        devLog(`[StemAudio:${type}] Got URL from existing decryption`);
                        setStreamUrl(url);
                    }
                } catch (err) {
                    console.error(`[StemAudio:${type}] Existing decryption failed:`, err);
                } finally {
                    if (active) setIsDecrypting(false);
                }
                return;
            }

            // Start new decryption
            const decryptionPromise = (async () => {
                // Calculate AuthSig using ZeroDev/Kernel signer
                if (!address || !token) throw new Error("Authentication required for decryption");

                const authSig = await getAuthSig(signMessage, address);

                devLog(`[StemAudio:${type}] Requesting proxy decryption from backend...`);

                // Send the raw metadata - backend handles both AES and legacy Lit formats
                const rawMetadata = stem.encryptionMetadata || "";

                const proxyResponse = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000"}/encryption/decrypt`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "Authorization": `Bearer ${token}`,
                    },
                    body: JSON.stringify({
                        uri: currentUri,
                        metadata: rawMetadata,
                        authSig
                    })
                });

                if (!proxyResponse.ok) {
                    const errorText = await proxyResponse.text();
                    throw new Error(`Proxy decryption failed: ${errorText}`);
                }

                const decryptedData = await proxyResponse.arrayBuffer();
                devLog(`[StemAudio:${type}] Proxy decryption successful. Size: ${decryptedData.byteLength}`);

                const blob = new Blob([decryptedData], { type: "audio/mpeg" });
                const url = URL.createObjectURL(blob);
                devLog(`[StemAudio:${type}] Created Blob URL: ${url}`);

                // Cache the blob URL
                decryptedBlobCache.set(currentUri, url);

                return url;
            })();

            // Store the promise so other mounts can wait for it
            decryptionPromises.set(currentUri, decryptionPromise);
            setIsDecrypting(true);

            try {
                const url = await decryptionPromise;
                if (active) {
                    setStreamUrl(url);
                }
            } catch (err) {
                console.error(`[StemAudio:${type}] Failed to decrypt stem:`, err);
                if (active) setStreamUrl(currentUri); // Fallback to raw (likely fails but safe)
            } finally {
                if (active) setIsDecrypting(false);
                // Clean up the promise after a delay (keep cache)
                setTimeout(() => decryptionPromises.delete(currentUri), 5000);
            }
        };

        loadAudio();

        return () => {
            active = false;
            // Don't revoke blob URLs - they're cached and shared
        };
    }, [stem.uri, stem.isEncrypted, stem.encryptionMetadata, address, token, signMessage, type, shouldLoad]);

    useEffect(() => {
        const el = audioRef.current;
        if (el) {
            onMount(type, el);
            devLog(`[StemAudio:${type}] Mounted`);
        }
        return () => onUnmount(type);
    }, [type, onMount, onUnmount]);

    // Track isPlaying in a ref so we can access current value without adding as dependency
    const isPlayingRef = useRef(isPlaying);
    useEffect(() => {
        isPlayingRef.current = isPlaying;
    }, [isPlaying]);

    // When streamUrl changes (after decryption), explicitly load and play the audio
    useEffect(() => {
        if (!audioRef.current || !streamUrl) {
            if (audioRef.current) {
                audioRef.current.pause();
                audioRef.current.removeAttribute("src");
                audioRef.current.load();
            }
            return;
        }

        const audio = audioRef.current;
        devLog(`[StemAudio:${type}] streamUrl available, loading audio...`);

        // Set src and load explicitly - React's attribute update doesn't trigger load
        audio.src = streamUrl;
        audio.load();
        const retry = retryRef.current;
        retry.count = 0;
        retry.gaveUp = false;

        audio.volume = levelRef.current.enabled ? levelRef.current.level : 0;

        // Start playback when ready
        const playWhenReady = () => {
            // Check current playing state via ref
            if (levelRef.current.enabled && isPlayingRef.current) {
                devLog(`[StemAudio:${type}] canplay event - starting playback`);
                // CRITICAL: Sync time with master audio BEFORE playing
                if (masterAudio) {
                    const targetTime = masterAudio.currentTime;
                    if (Math.abs(audio.currentTime - targetTime) > 0.1) {
                        devLog(`[StemAudio:${type}] Syncing to master time in canplay:`, targetTime);
                        audio.currentTime = targetTime;
                    }
                }
                audio.play()
                    .then(() => onPlaybackStarted(type))
                    .catch((err) => {
                        devLog(`[StemAudio:${type}] Play after load failed:`, err.name);
                    });
            } else {
                devLog(`[StemAudio:${type}] canplay event - not playing (isPlaying=false)`);
            }
        };

        // Listen for canplay event
        audio.addEventListener('canplay', playWhenReady, { once: true });

        return () => {
            audio.removeEventListener('canplay', playWhenReady);
            if (retry.timer) clearTimeout(retry.timer);
            retry.timer = null;
        };
        // Only a new address loads: a change of level or of mixer mode must not
        // fetch the audio again, or a warmed stem would start over when asked for.
    }, [streamUrl, type, masterAudio, onPlaybackStarted]);

    // A stem that failed while it was only being warmed gets a fresh try when it is asked for.
    const wanted = enabled && mixerVolume > 0;
    useEffect(() => {
        const retry = retryRef.current;
        const audio = audioRef.current;
        if (!wanted || !retry.gaveUp || !audio?.getAttribute("src")) return;
        retry.gaveUp = false;
        retry.count = 0;
        audio.load();
    }, [wanted]);

    // Update volume whenever mixerVolume or master volume changes
    useEffect(() => {
        if (audioRef.current && streamUrl) {
            const effectiveVolume = enabled ? mixerVolume * volume : 0;
            devLog(`[StemAudio:${type}] Setting volume: ${effectiveVolume} (mixer: ${mixerVolume}, master: ${volume})`);
            audioRef.current.volume = effectiveVolume;
        }
    }, [mixerVolume, volume, type, streamUrl, enabled]);

    // Play/pause stems based on isPlaying state - only when streamUrl is available
    useEffect(() => {
        if (!audioRef.current || !streamUrl) {
            return;
        }

        if (enabled && isPlaying) {
            devLog(`[StemAudio:${type}] isPlaying changed to true, attempting play`);
            // CRITICAL: Sync time with master audio BEFORE playing
            if (masterAudio && audioRef.current.readyState >= 1) {
                const targetTime = masterAudio.currentTime;
                if (Math.abs(audioRef.current.currentTime - targetTime) > 0.1) {
                    devLog(`[StemAudio:${type}] Syncing to master time before play:`, targetTime);
                    audioRef.current.currentTime = targetTime;
                }
            }
            audioRef.current.play()
                .then(() => onPlaybackStarted(type))
                .catch((err) => {
                    devLog(`[StemAudio:${type}] Play failed:`, err.name);
                });
        } else {
            devLog(`[StemAudio:${type}] isPlaying changed to false, pausing`);
            audioRef.current.pause();
        }
    }, [enabled, isPlaying, type, streamUrl, masterAudio, onPlaybackStarted]);

    // Keep audio element mounted even during decryption to maintain ref stability
    // Note: src is set programmatically in useEffect to ensure load() is called
    return (
        <audio
            ref={audioRef}
            preload={shouldLoad ? "auto" : "none"}
            onLoadStart={() => {
                devLog(`[StemAudio:${type}] onLoadStart - loading audio from blob`);
            }}
            onLoadedMetadata={(e) => {
                devLog(`[StemAudio:${type}] onLoadedMetadata - duration:`, e.currentTarget.duration);
                // Set volume immediately when metadata loads
                e.currentTarget.volume = enabled ? mixerVolume * volume : 0;
                // Sync with master audio if available
                if (masterAudio) {
                    const targetTime = masterAudio.currentTime;
                    if (Math.abs(e.currentTarget.currentTime - targetTime) > 0.5) {
                        devLog(`[StemAudio:${type}] Syncing to master time:`, targetTime);
                        e.currentTarget.currentTime = targetTime;
                    }
                }
            }}
            onCanPlay={(e) => {
                // Set volume (don't log - this event fires frequently)
                e.currentTarget.volume = enabled ? mixerVolume * volume : 0;
            }}
            // `playing`, not `play`: `play` fires as soon as playback is asked for,
            // before any sound, and the full mix must stay until the part is heard.
            onPlaying={() => {
                devLog(`[StemAudio:${type}] onPlaying - stem is now playing`);
                if (enabled) {
                    onPlaybackStarted(type);
                }
            }}
            onPause={() => {
                devLog(`[StemAudio:${type}] onPause - stem paused`);
            }}
            onError={(e) => {
                console.error(`[StemAudio:${type}] Audio error:`, e.currentTarget.error);
                // A part still being prepared, or a network blip: ask again, then say so.
                const audio = e.currentTarget;
                const retry = retryRef.current;
                if (!audio.getAttribute("src") || retry.timer) return;
                const wait = STEM_RETRY_DELAYS_MS[retry.count];
                if (wait === undefined) {
                    retry.gaveUp = true;
                    onLoadFailed(type);
                    return;
                }
                retry.count += 1;
                retry.timer = setTimeout(() => {
                    retry.timer = null;
                    if (audio.getAttribute("src")) audio.load();
                }, wait);
            }}
        />
    );
});
StemAudio.displayName = "StemAudio";

export function PlayerProvider({ children }: { children: React.ReactNode }) {
    const { token } = useAuth();
    const { addToast } = useToast();
    const [segmentLoop, setSegmentLoopState] = useState<SegmentLoop | null>(null);
    const segmentLoopRef = useRef<SegmentLoop | null>(null);
    const [finiteRepeat, setFiniteRepeatState] = useState<FiniteRepeat | null>(null);
    const finiteRepeatRef = useRef<FiniteRepeat | null>(null);
    const [scheduledRepeats, setScheduledRepeatsState] = useState<ScheduledRepeats>({});
    const scheduledRepeatsRef = useRef<ScheduledRepeats>({});
    const [queueSource, setQueueSource] = useState<QueueSource>(null);
    const queueSourceRef = useRef<QueueSource>(null);
    const [queue, setQueue] = useState<LocalTrack[]>([]);
    const [currentIndex, setCurrentIndex] = useState(-1);
    const [isPlaying, setIsPlaying] = useState(false);
    // Moves about four times a second, so it is not state: see playerPosition.ts.
    const [positionStore] = useState(createPlayerPositionStore);
    const [duration, setDuration] = useState(0);
    const [loadedArtworkUrl, setArtworkUrl] = useState<string | null>(null);
    const artworkUrl = useWorkingImage(loadedArtworkUrl);
    const [volume, setVolumeState] = useState(0.8);
    const [muted, setMuted] = useState(false);
    const [shuffle, setShuffle] = useState(false);
    const [repeatMode, setRepeatMode] = useState<"none" | "one" | "all">("none");
    const [isHydrated, setIsHydrated] = useState(false);
    const [mixerMode, setMixerMode] = useState(false);
    const beforeSoloRef = useRef<{ mode: boolean; volumes: Record<string, number> } | null>(null);
    const [soloProgress, setSoloProgress] = useState<"loading" | "playing">("loading");
    /** The song whose part could not be played alone, until another part is asked for. */
    const [soloFailedFor, setSoloFailedFor] = useState<string | null>(null);
    const [warmTypes, setWarmTypes] = useState<string[] | null>(null);
    const warmStems = useCallback((types: string[] | null) => setWarmTypes(types?.length ? types : null), []);
    const [mixerAudioActive, setMixerAudioActive] = useState(false);
    const [mixerVolumes, setMixerVolumesState] = useState<Record<string, number>>({
        vocals: 1,
        drums: 1,
        bass: 1,
        other: 1,
        piano: 1,
        guitar: 1
    });

    // Additional audio elements for stems (mixer)
    const stemAudiosRef = useRef<Record<string, HTMLAudioElement>>({});

    const audioRef = useRef<HTMLAudioElement | null>(null);
    const playPromiseRef = useRef<Promise<void> | null>(null);
    const isSeekingRef = useRef(false);
    const currentTrackIdRef = useRef<string | null>(null);
    const currentTrackUrlRef = useRef<string | null>(null);
    /** Where a track whose address stopped working goes on from, once it plays again. */
    const resumeAtRef = useRef<{ trackId: string; position: number } | null>(null);
    const pendingSeekTimeRef = useRef<number | null>(null);
    const authTokenRef = useRef<string | null>(token);
    const playbackCompletedTrackRef = useRef<string | null>(null);
    const playbackInstanceIdRef = useRef<string | null>(null);
    // #2097: instance id already reported as played through; a replay gets a new instance id.
    const playedThroughInstanceRef = useRef<string | null>(null);
    const playbackHeartbeatBucketsRef = useRef<Set<number>>(new Set());
    const previousNonZeroVolumeRef = useRef(0.8);
    const playbackRequestRef = useRef(0);
    // Artist intros in AI DJ sessions (#2796). They play on their own element,
    // so nothing about them reaches play events, stats or payouts.
    const introAudioRef = useRef<HTMLAudioElement | null>(null);
    const introFinishRef = useRef<((outcome?: DjIntroOutcome) => void) | null>(null);
    const introPlanRef = useRef<DjIntroPlan | null>(null);
    const [djIntro, setDjIntro] = useState<{ trackId: string; label: string } | null>(null);
    const pendingShuffleNextRef = useRef<string[]>([]);

    // Stable function refs for event listeners
    /** When the last track to finish did, for `continueAfterEnd`. */
    const endedAtRef = useRef(0);
    const nextTrackRef = useRef<(autoAdvance?: boolean, flowBlend?: boolean) => void>(() => { });
    const seekRef = useRef<(percent: number) => void>(() => { });
    const queueRef = useRef<LocalTrack[]>([]);
    const currentIndexRef = useRef(-1);
    const shuffleRef = useRef(false);
    const shuffleCycleRef = useRef<ShuffleCycleState>(createShuffleCycleState());
    const repeatModeRef = useRef<"none" | "one" | "all">("none");
    const mixerModeRef = useRef(false); // Synchronous tracker for mixer mode
    const mixerAudioActiveRef = useRef(false);
    const mixerVolumesRef = useRef(mixerVolumes);

    const currentTrack = currentIndex >= 0 ? queue[currentIndex] : null;

    const reportControl = useCallback((eventName: ProductAnalyticsEventName, payload: ProductAnalyticsPayload) => {
        const track = queueRef.current[currentIndexRef.current];
        const subject = getPlayerControlSubject(track);
        recordProductAnalyticsFromBrowser(eventName, {
            source: "player", sessionId: getPlaybackAnalyticsSessionId(),
            subjectType: subject.subjectType, subjectId: subject.subjectId,
            payload: { ...subject.payload, playbackInstanceId: playbackInstanceIdRef.current,
                queueLength: queueRef.current.length, shuffle: shuffleRef.current, ...payload },
        });
    }, []);
    const updateFiniteRepeat = useCallback((plan: FiniteRepeat | null) => {
        finiteRepeatRef.current = plan;
        setFiniteRepeatState(plan);
    }, []);
    const clearFiniteRepeat = useCallback(() => {
        if (finiteRepeatRef.current) reportControl("player.repeat_count_cleared", { ...finiteRepeatRef.current });
        updateFiniteRepeat(null);
    }, [reportControl, updateFiniteRepeat]);
    const setFiniteRepeat = useCallback((target: "track" | "queue", count: number) => {
        const plan = createFiniteRepeat(target, count);
        if (!plan || !queueRef.current.length) return false;
        reportControl(finiteRepeatRef.current ? "player.repeat_count_updated" : "player.repeat_count_set", { ...plan });
        repeatModeRef.current = "none";
        setRepeatMode("none");
        updateFiniteRepeat(plan);
        return true;
    }, [reportControl, updateFiniteRepeat]);
    const updateScheduledRepeats = useCallback((schedule: ScheduledRepeats) => {
        scheduledRepeatsRef.current = schedule;
        setScheduledRepeatsState(schedule);
    }, []);
    const isCurrentTrack = useCallback((track: LocalTrack) => {
        const active = queueRef.current[currentIndexRef.current];
        return !!active && (active.id === track.id || (!!track.catalogTrackId && active.catalogTrackId === track.catalogTrackId));
    }, []);
    const setTrackRepeats = useCallback((track: LocalTrack, count: number) => {
        if (!Number.isSafeInteger(count) || count < 0) return false;
        if (isCurrentTrack(track)) {
            if (count > 0) return setFiniteRepeat("track", count);
            if (finiteRepeatRef.current?.target === "track") clearFiniteRepeat();
            return true;
        }
        const next = scheduleTrackRepeat(scheduledRepeatsRef.current, track.id, count);
        if (!next) return false;
        updateScheduledRepeats(next);
        return true;
    }, [isCurrentTrack, setFiniteRepeat, clearFiniteRepeat, updateScheduledRepeats]);
    const trackRepeatsFor = useCallback((track: LocalTrack) => {
        if (isCurrentTrack(track)) return finiteRepeat?.target === "track" ? finiteRepeat.remaining : 0;
        return scheduledRepeatFor(scheduledRepeats, track);
    }, [isCurrentTrack, finiteRepeat, scheduledRepeats]);
    const clearSegmentLoop = useCallback(() => {
        const loop = segmentLoopRef.current;
        if (loop) reportControl("player.segment_loop_disabled", { startMs: loop.start * 1000, endMs: loop.end * 1000, segmentDurationMs: (loop.end - loop.start) * 1000 });
        segmentLoopRef.current = null;
        setSegmentLoopState(null);
    }, [reportControl]);
    const setSegmentLoop = useCallback((start: number, end: number) => {
        const loop = validateSegment(start, end, audioRef.current?.duration ?? 0);
        if (!loop) return false;
        reportControl(segmentLoopRef.current ? "player.segment_loop_updated" : "player.segment_loop_enabled",
            { startMs: Math.round(loop.start * 1000), endMs: Math.round(loop.end * 1000), segmentDurationMs: Math.round((loop.end - loop.start) * 1000) });
        segmentLoopRef.current = loop;
        setSegmentLoopState(loop);
        const audio = audioRef.current;
        if (audio && (audio.currentTime < loop.start || audio.currentTime >= loop.end)) audio.currentTime = loop.start;
        return true;
    }, [reportControl]);

    useEffect(() => {
        authTokenRef.current = token;
    }, [token]);

    // #3012: counted plays for artist reporting, independent of analytics consent.
    const countedPlayTrackerRef = useRef<CountedPlayTracker | null>(null);
    if (!countedPlayTrackerRef.current) {
        countedPlayTrackerRef.current = new CountedPlayTracker({ start: startCountedPlay, finish: finishCountedPlay });
    }

    const recordPlaybackLifecycleEvent = useCallback((
        action: PlaybackLifecycleAction,
        trackOverride?: LocalTrack | null,
        currentTimeOverride?: number,
        reason?: string,
    ) => {
        const token = authTokenRef.current;
        const playbackInstanceId = playbackInstanceIdRef.current;
        const activeTrack = trackOverride ?? queueRef.current[currentIndexRef.current] ?? null;
        if (!token || !playbackInstanceId || !activeTrack) {
            return;
        }
        // #3012: the counted play starts with the playback instance. It is not
        // product analytics, so it comes before the consent check below.
        if (action === "started") {
            countedPlayTrackerRef.current?.begin(token, activeTrack, playbackInstanceId);
        }
        // #1772: playback telemetry is product analytics too, and is refused at
        // ingest without consent. Unknown consent means do not send.
        if (!isProductAnalyticsAllowed()) {
            return;
        }

        const audio = audioRef.current;
        const payload = buildPlaybackLifecyclePayload({
            action,
            track: activeTrack,
            sessionId: getPlaybackAnalyticsSessionId(),
            agentSessionId: getPlaybackDjSessionId(activeTrack.catalogTrackId || activeTrack.id, getDjSet()),
            playbackInstanceId,
            currentTimeSeconds: currentTimeOverride ?? audio?.currentTime ?? 0,
            durationSeconds: audio?.duration,
            heartbeatIntervalSeconds: action === "heartbeat" ? PLAYBACK_HEARTBEAT_SECONDS : undefined,
            reason,
            queueIndex: currentIndexRef.current >= 0 ? currentIndexRef.current : undefined,
            queueLength: queueRef.current.length || undefined,
            repeatMode: repeatModeRef.current,
            shuffle: shuffleRef.current,
            playlistId: getPlaybackPlaylistId(activeTrack, queueSourceRef.current),
        });
        if (!payload) {
            return;
        }

        recordPlaybackEvent(token, payload)
            .then((response) => {
                if (isClientTelemetryRefused(response)) {
                    noteServerRefusal();
                }
            })
            .catch((error) => {
                console.warn("Failed to record playback lifecycle analytics:", error);
            });
    }, []);

    const isMixSilenced = useCallback(() => mixerModeRef.current && mixerAudioActiveRef.current, []);
    const { flowMode, setFlowMode, flowSeam, flowGain, flowStep, cancelFlow, flowOnPause } = usePlayerFlow({
        audioRef, currentTrackIdRef, playbackInstanceIdRef, playbackRequestRef, isSeekingRef, introFinishRef,
        nextTrackRef, isMixSilenced, queue, currentIndex, shuffle, repeatMode,
        repeatingTrack: finiteRepeat?.target === "track",
        repeatingQueue: finiteRepeat?.target === "queue",
        looping: segmentLoop !== null,
        mixerMode, volume, duration,
    });
    const flowStepRef = useRef(flowStep);
    const cancelFlowRef = useRef(cancelFlow);
    useEffect(() => {
        flowStepRef.current = flowStep;
        cancelFlowRef.current = cancelFlow;
    }, [flowStep, cancelFlow]);

    // Mute main track when mixer mode is active and we have stems to play
    useEffect(() => {
        if (audioRef.current) {
            const hasStems = currentTrack?.stems?.some(s => s.type.toUpperCase() !== 'ORIGINAL');
            const shouldMute = mixerMode && hasStems && mixerAudioActive;
            devLog('[Volume Effect] mixerMode:', mixerMode, 'hasStems:', hasStems, 'shouldMute:', shouldMute);
            audioRef.current.volume = shouldMute ? MIXER_MASTER_SILENT_VOLUME : volume * flowGain();
        }
    }, [volume, mixerMode, mixerAudioActive, currentTrack?.id, currentTrack?.stems, flowGain]);

    // Note: isPlaying state sync is handled by play/pause event listeners on main audio element

    // Hydration Effect
    useEffect(() => {
        const hydrate = async () => {
            try {
                const saved = await loadPlayerState();
                if (saved) {
                    const savedActiveId = saved.queue[saved.currentIndex]?.id ?? null;
                    const hydratedQueue = appendQueueTracks([], saved.queue).queue;
                    const hydratedIndex = savedActiveId
                        ? hydratedQueue.findIndex((track) => track.id === savedActiveId)
                        : hydratedQueue.length > 0 ? 0 : -1;
                    queueSourceRef.current = saved.queueSource ?? null;
                    setQueueSource(queueSourceRef.current);
                    setQueue(hydratedQueue);
                    setCurrentIndex(hydratedIndex);
                    queueRef.current = hydratedQueue;
                    currentIndexRef.current = hydratedIndex;
                    setVolumeState(saved.volume);
                    setMuted(saved.muted ?? saved.volume === 0);
                    previousNonZeroVolumeRef.current =
                        saved.previousNonZeroVolume ?? (saved.volume > 0 ? saved.volume : 0.8);
                    setShuffle(saved.shuffle);
                    shuffleCycleRef.current = saved.shuffleCycle
                        ? reconcileShuffleCycle(
                            saved.shuffleCycle,
                            hydratedQueue.map((track) => track.id),
                            hydratedQueue[hydratedIndex]?.id ?? null,
                        )
                        : createShuffleCycleState(hydratedQueue[hydratedIndex]?.id ?? null);
                    setRepeatMode(saved.repeatMode);

                    // Pre-load artwork if track exists
                    if (hydratedIndex >= 0 && hydratedQueue[hydratedIndex]) {
                        const art = await getArtworkUrl(hydratedQueue[hydratedIndex]);
                        setArtworkUrl(art);
                    }
                }
            } catch (err) {
                console.error("Failed to hydrate player state:", err);
            } finally {
                setIsHydrated(true);
            }
        };
        hydrate();
    }, []);

    // Persistence Effect
    useEffect(() => {
        if (isHydrated) {
            savePlayerState({
                queue,
                currentIndex,
                volume,
                muted,
                previousNonZeroVolume: previousNonZeroVolumeRef.current,
                shuffle,
                shuffleCycle: shuffleCycleRef.current,
                repeatMode,
                queueSource
            }).catch(err => console.error("Failed to save player state:", err));
        }
    }, [queue, currentIndex, volume, muted, shuffle, repeatMode, queueSource, isHydrated]);

    // Optimized Safe Play/Pause (Synchronous Pause for Gesture Stability)
    const safePlay = useCallback(async () => {
        devLog('[safePlay] called, audioRef:', !!audioRef.current, 'src:', audioRef.current?.src?.substring(0, 60), 'readyState:', audioRef.current?.readyState);
        if (!audioRef.current || !audioRef.current.src) {
            console.warn('[safePlay] EARLY RETURN - no audio element or no src');
            return;
        }
        let promise: Promise<void> | undefined;
        try {
            devLog('[safePlay] calling audio.play()...');
            promise = audioRef.current.play();
            playPromiseRef.current = promise;
            await promise;
            devLog('[safePlay] play() succeeded, setting isPlaying=true');
            setIsPlaying(true);
        } catch (error: unknown) {
            if (error instanceof Error) {
                console.error('[safePlay] play() threw:', error.name, error.message);
                if (error.name === 'AbortError') return;
                if (error.name === 'NotAllowedError') {
                    console.warn("Autoplay blocked. Waiting for user interaction.");
                    return;
                }
                console.error("Playback error:", error);
            }
            setIsPlaying(false);
        } finally {
            if (promise && playPromiseRef.current === promise) {
                playPromiseRef.current = null;
            }
        }
    }, []);

    const safePause = useCallback(() => {
        if (!audioRef.current) return;
        audioRef.current.pause();
        setIsPlaying(false);
    }, []);

    const playTrack = useCallback(async (track: LocalTrack, requestId: number) => {
        if (!audioRef.current) return;

        // Don't reset if we're currently seeking - check FIRST before any async operations
        if (isSeekingRef.current) {
            console.warn("playTrack: seek in progress, aborting track load");
            return;
        }

        // Synchronous pause to preserve user gesture
        // But only if we are actually changing something
        const playback = await resolveTrackPlayback(track);
        const url = playback.url;
        if (requestId !== playbackRequestRef.current) return;

        if (currentTrackIdRef.current === track.id && currentTrackUrlRef.current === url) {
            devLog("playTrack: same track and resolved URL, resuming playback", track.id);
            if (audioRef.current) {
                const hasStems = track.stems?.some(s => s.type.toUpperCase() !== 'ORIGINAL');
                audioRef.current.volume = (mixerModeRef.current && hasStems && mixerAudioActiveRef.current) ? MIXER_MASTER_SILENT_VOLUME : volume * flowGain();
            }
            if (audioRef.current && audioRef.current.currentTime >= audioRef.current.duration) {
                audioRef.current.currentTime = 0;
                playbackCompletedTrackRef.current = null;
                playbackInstanceIdRef.current = createPlaybackAnalyticsInstanceId();
                playbackHeartbeatBucketsRef.current = new Set();
                recordPlaybackLifecycleEvent("started", track, 0);
            }
            void safePlay();
            return;
        }

        devLog("playTrack: loading new track/stem", track.id, "URL changed:", currentTrackUrlRef.current !== url);
        mixerAudioActiveRef.current = false;
        setMixerAudioActive(false);
        safePause();

        const art = await getArtworkUrl(track);
        if (requestId !== playbackRequestRef.current) return;

        // CRITICAL: Check AGAIN after async operations - seek might have started
        if (isSeekingRef.current) {
            console.warn("playTrack: seek started during async operation, aborting src change");
            return;
        }

        if (!audioRef.current) return; // Check again in case audio was cleared
        if (requestId !== playbackRequestRef.current) return;

        if (!url) {
            console.warn("playTrack: No valid URL for track", track.id, "- cannot play");
            // Never fail silently: stop the previous audio so the UI does not
            // claim the new track is playing, and tell the listener why.
            safePause();
            addToast({
                type: "error",
                title: "This track can't be played",
                message: playbackProblemMessage(track.title, playback.problem),
            });
            return;
        }

        // Only set src if it's actually different to avoid resetting playback
        // Check both the audio element's src and our cached ref
        const currentSrc = audioRef.current.src;

        // Normalize URLs for comparison (remove trailing slashes, etc.)
        const normalizeUrl = (u: string) => u.replace(/\/$/, '');
        const currentSrcNormalized = currentSrc ? normalizeUrl(currentSrc) : '';
        const urlNormalized = normalizeUrl(url);

        // If src is already set to this URL, don't change it (this prevents reset)
        if (currentSrcNormalized === urlNormalized || currentTrackUrlRef.current === url) {
            devLog("playTrack: src already set, skipping", url.substring(0, 50));
            const hasStems = track.stems?.some(s => s.type.toUpperCase() !== 'ORIGINAL');
            audioRef.current.volume = (mixerModeRef.current && hasStems && mixerAudioActiveRef.current) ? MIXER_MASTER_SILENT_VOLUME : volume * flowGain();
            setArtworkUrl(art || null);
            if (currentTrackIdRef.current !== track.id) {
                playbackCompletedTrackRef.current = null;
                playbackInstanceIdRef.current = createPlaybackAnalyticsInstanceId();
                playbackHeartbeatBucketsRef.current = new Set();
                recordPlaybackLifecycleEvent("started", track);
            }
            currentTrackIdRef.current = track.id;
            void safePlay();
            return;
        }

        // CRITICAL: Final check right before setting src
        if (isSeekingRef.current) {
            console.error("playTrack: seek in progress, BLOCKING src change to prevent reset!");
            return;
        }

        // The same online copy on a new address goes on from where it was.
        const renewed = currentTrackIdRef.current === track.id && !audioRef.current.ended
            && isOnlineCopyUrl(url) && isOnlineCopyUrl(currentTrackUrlRef.current);
        const resumeAt = renewed
            ? audioRef.current.currentTime
            : resumeAtRef.current?.trackId === track.id ? resumeAtRef.current.position : 0;
        resumeAtRef.current = null;

        // Save current time before changing src
        const savedTime = audioRef.current.currentTime;
        const wasPlaying = !audioRef.current.paused;

        devLog("playTrack: setting new src", url.substring(0, 80), "saving time:", savedTime);
        playbackCompletedTrackRef.current = null;
        playbackInstanceIdRef.current = createPlaybackAnalyticsInstanceId();
        playbackHeartbeatBucketsRef.current = new Set();
        audioRef.current.src = url;
        audioRef.current.load();
        currentTrackUrlRef.current = url;

        if (resumeAt > 1) {
            const audio = audioRef.current;
            audio.addEventListener("loadedmetadata", () => {
                if (currentTrackUrlRef.current === url) audio.currentTime = resumeAt;
            }, { once: true });
            void safePlay();
        // If we had a valid position and it wasn't near the start, try to restore it
        } else if (savedTime > 1 && audioRef.current.duration && savedTime < audioRef.current.duration) {
            // Wait for metadata to load, then restore position
            const restorePosition = () => {
                if (audioRef.current && audioRef.current.readyState >= 1) {
                    devLog("playTrack: restoring position to", savedTime);
                    audioRef.current.currentTime = savedTime;
                    if (wasPlaying) {
                        void safePlay();
                    }
                } else if (audioRef.current) {
                    audioRef.current.addEventListener('loadedmetadata', restorePosition, { once: true });
                }
            };
            restorePosition();
        } else {
            devLog("playTrack: calling safePlay() for new track");
            void safePlay();
        }
        // Mute main audio if mixer mode is active and track has stems
        const hasStems = track.stems?.some(s => s.type.toUpperCase() !== 'ORIGINAL');
        audioRef.current.volume = (mixerModeRef.current && hasStems && mixerAudioActiveRef.current) ? MIXER_MASTER_SILENT_VOLUME : volume * flowGain();
        devLog('[playTrack] Setting volume:', audioRef.current.volume, 'mixerModeRef:', mixerModeRef.current, 'hasStems:', hasStems);
        setArtworkUrl(art || null);
        currentTrackIdRef.current = track.id;
        recordPlaybackLifecycleEvent("started", track);
    // NOTE: mixerMode intentionally excluded - we use mixerModeRef.current to avoid
    // cascading recreation of playQueue → nextTrack → togglePlay on mixer toggle
    }, [recordPlaybackLifecycleEvent, volume, safePause, safePlay, addToast, flowGain]);

    /**
     * Play a track's artist intro, resolving when it ends, is skipped, fails,
     * or another track is asked for. The track itself has not started yet.
     */
    const playDjIntro = useCallback((track: LocalTrack): Promise<void> => {
        const url = track.djIntro?.url;
        if (!url || typeof Audio === "undefined") return Promise.resolve();
        audioRef.current?.pause();
        const intro = introAudioRef.current ?? new Audio();
        introAudioRef.current = intro;
        intro.preload = "auto";
        intro.volume = introLevelRef.current.volume;
        intro.muted = introLevelRef.current.muted;
        return new Promise<void>((resolve) => {
            let timer: ReturnType<typeof setTimeout> | null = null;
            let done = false;
            const onEnded = () => finish("finished");
            const onError = () => finish("failed");
            const finish = (outcome?: DjIntroOutcome) => {
                if (done) return;
                done = true;
                if (timer) clearTimeout(timer);
                intro.removeEventListener("ended", onEnded);
                intro.removeEventListener("error", onError);
                // Counts only, for the quality dashboard (#2799); never a play.
                if (outcome) recordDjIntroOutcome(track, outcome);
                intro.pause();
                intro.removeAttribute("src");
                if (introFinishRef.current === finish) introFinishRef.current = null;
                setDjIntro(null);
                resolve();
            };
            introFinishRef.current = finish;
            intro.addEventListener("ended", onEnded);
            intro.addEventListener("error", onError);
            timer = setTimeout(() => finish("failed"), DJ_INTRO_TIMEOUT_MS);
            intro.src = url;
            setDjIntro({ trackId: track.id, label: djIntroLabel(track) });
            // Blocked autoplay or a missing file: go straight to the track.
            intro.play().then(() => { if (!done) setIsPlaying(true); }).catch(() => finish("failed"));
        });
    }, []);

    const skipDjIntro = useCallback(() => {
        introFinishRef.current?.("skipped");
    }, []);

    // Read through a ref so a volume change does not rebuild playQueue and everything after it.
    const introLevelRef = useRef({ volume, muted });
    useEffect(() => {
        introLevelRef.current = { volume, muted };
        const intro = introAudioRef.current;
        if (!intro) return;
        intro.volume = volume;
        intro.muted = muted;
    }, [volume, muted]);

    useEffect(() => () => introFinishRef.current?.(), []);

    const playQueue = useCallback(async (list: LocalTrack[], startIndex: number, options?: QueuePlayOptions) => {
        const requestedTrack = list[startIndex];
        if (!requestedTrack) return;
        const requestId = playbackRequestRef.current + 1;
        playbackRequestRef.current = requestId;
        // Another track asked for: the listener moved on from the intro.
        introFinishRef.current?.("skipped");
        // Anything but the blend's own handover ends a blend in progress.
        if (!options?.flowBlend) cancelFlow();

        const normalizedList = appendQueueTracks([], list).queue;
        const normalizedIndex = normalizedList.findIndex((track) => track.id === requestedTrack.id);
        const trackToPlay = normalizedList[normalizedIndex];
        if (!trackToPlay) return;

        // Don't reset if we're currently seeking - this is critical!
        if (isSeekingRef.current) {
            console.warn("playQueue: seek in progress, aborting queue update");
            return;
        }

        // Update queue state
        const queueWasReplaced = normalizedList.length !== queueRef.current.length
            || normalizedList.some((track, index) => track.id !== queueRef.current[index]?.id);
        const trackChanged = currentTrackIdRef.current !== trackToPlay.id;
        if (trackChanged) {
            segmentLoopRef.current = null;
            setSegmentLoopState(null);
            if (finiteRepeatRef.current?.target === "track") clearFiniteRepeat();
        }
        if (!options?.navigation) {
            if (finiteRepeatRef.current) clearFiniteRepeat();
            queueSourceRef.current = options?.playlistId ? {
                playlistId: options.playlistId,
                publicPlaylist: options.publicPlaylist,
                trackIds: (options.sourceTrackIds ?? normalizedList.map(track => track.id)).map(id =>
                    normalizedList.find(track => track.id === id || track.catalogTrackId === id)?.id ?? id),
            } : null;
            setQueueSource(queueSourceRef.current);
        }
        setQueue(normalizedList);
        setCurrentIndex(normalizedIndex);
        queueRef.current = normalizedList;
        currentIndexRef.current = normalizedIndex;
        // Repeats set from a track's menu before it played start counting now.
        // A queue repeat in progress keeps the single repeat slot; the
        // scheduled count then waits for a later play of this track.
        if (trackChanged && finiteRepeatRef.current?.target !== "queue") {
            const taken = takeScheduledRepeat(scheduledRepeatsRef.current, trackToPlay);
            if (taken.plan) {
                updateScheduledRepeats(taken.schedule);
                reportControl("player.repeat_count_set", { ...taken.plan });
                updateFiniteRepeat(taken.plan);
            }
        }
        if (shuffleRef.current) {
            shuffleCycleRef.current = queueWasReplaced
                ? createShuffleCycleState(trackToPlay.id)
                : reconcileShuffleCycle(
                    shuffleCycleRef.current,
                    normalizedList.map((track) => track.id),
                    trackToPlay.id,
                );
        }

        if (trackChanged && trackToPlay.djIntro) {
            const decision = decideDjIntro(introPlanRef.current ?? loadDjIntroPlan(), trackToPlay, readDjIntrosEnabled());
            introPlanRef.current = decision.plan;
            saveDjIntroPlan(decision.plan);
            if (decision.play) {
                await playDjIntro(trackToPlay);
                if (requestId !== playbackRequestRef.current) return;
            }
        } else if (trackChanged && introPlanRef.current) {
            introPlanRef.current = decideDjIntro(introPlanRef.current, trackToPlay, false).plan;
            saveDjIntroPlan(introPlanRef.current);
        }

        devLog("playQueue: playing track", trackToPlay.id, "at index", normalizedIndex);
        await playTrack(trackToPlay, requestId);
    }, [playTrack, playDjIntro, clearFiniteRepeat, updateScheduledRepeats, updateFiniteRepeat, reportControl, cancelFlow]);

    const nextTrack = useCallback((autoAdvance = false, flowBlend = false) => {
        // A blend hands over a few seconds before the end: the outgoing track
        // is still heard to its last second, so it is not a skip.
        const navigation = { navigation: true, flowBlend };
        // Next during an artist intro skips the intro, not the track it introduces.
        if (!autoAdvance && introFinishRef.current) {
            introFinishRef.current("skipped");
            return;
        }
        const q = queueRef.current;
        const idx = currentIndexRef.current;
        const isShuffle = shuffleRef.current;
        const rMode = repeatModeRef.current;
        if (!autoAdvance && finiteRepeatRef.current?.target === "track") clearFiniteRepeat();

        if (q.length === 0) return;
        const allowQueueWrap = () => {
            if (finiteRepeatRef.current?.target !== "queue") return rMode === "all";
            if (!autoAdvance) return false;
            const result = consumeRepeat(finiteRepeatRef.current);
            // A blend asks early: when nothing follows, the count is left for
            // the track's real end.
            if (flowBlend && !result.replay) return false;
            updateFiniteRepeat(result.plan);
            return result.replay;
        };

        // #1449 WS-2: a user-invoked "next" before the track is (nearly) done
        // is a DELIBERATE skip — a distinct negative signal, not a short
        // listen. The natural-end auto-advance path never hits this branch
        // because there currentTime ≈ duration.
        const audio = audioRef.current;
        const activeTrack = q[idx] ?? null;
        if (
            !flowBlend &&
            activeTrack &&
            audio &&
            Number.isFinite(audio.duration) &&
            audio.duration > 0 &&
            audio.currentTime / audio.duration < 0.97
        ) {
            recordPlaybackLifecycleEvent("skipped", activeTrack, audio.currentTime, "next_clicked");
        }

        if (isShuffle) {
            const pendingTrackId = pendingShuffleNextRef.current.find((trackId) =>
                q.some((track) => track.id === trackId) && trackId !== q[idx]?.id,
            );
            if (pendingTrackId) {
                pendingShuffleNextRef.current = pendingShuffleNextRef.current.filter(
                    (trackId) => trackId !== pendingTrackId,
                );
                const reconciled = reconcileShuffleCycle(
                    shuffleCycleRef.current,
                    q.map((track) => track.id),
                    q[idx]?.id ?? null,
                );
                const history = reconciled.history.slice(0, reconciled.position + 1);
                history.push(pendingTrackId);
                shuffleCycleRef.current = {
                    history,
                    position: history.length - 1,
                    played: [...new Set([...reconciled.played, pendingTrackId])],
                };
                const pendingIndex = q.findIndex((track) => track.id === pendingTrackId);
                if (pendingIndex >= 0) void playQueue(q, pendingIndex, navigation);
                return;
            }
            let result = shuffleNext(
                shuffleCycleRef.current,
                q.map((track) => track.id),
                q[idx]?.id ?? null,
                { repeatAll: false },
            );
            if (!result.trackId && allowQueueWrap()) {
                result = shuffleNext(result.state, q.map(track => track.id), q[idx]?.id ?? null, { repeatAll: true });
            }
            shuffleCycleRef.current = result.state;
            if (!result.trackId) {
                if (autoAdvance && !flowBlend) setIsPlaying(false);
                return;
            }
            const nextIdx = q.findIndex((track) => track.id === result.trackId);
            if (nextIdx >= 0) void playQueue(q, nextIdx, navigation);
            return;
        }

        if (idx < q.length - 1) {
            void playQueue(q, idx + 1, navigation);
        } else if (allowQueueWrap()) {
            void playQueue(q, 0, navigation); // Loop back to start
        } else {
            if (autoAdvance && !flowBlend) setIsPlaying(false);
            return;
        }
    }, [playQueue, recordPlaybackLifecycleEvent, clearFiniteRepeat, updateFiniteRepeat]);

    const prevTrack = useCallback(() => {
        const q = queueRef.current;
        const idx = currentIndexRef.current;
        // Previous first takes the playing song back to its start. A press in
        // the song's first seconds goes to the song before it, and when there
        // is none, the song simply starts again.
        const restart = () => seekRef.current(0);
        if (previousPressAction(audioRef.current?.currentTime) === "restart") {
            restart();
            return;
        }
        if (shuffleRef.current) {
            const result = shufflePrevious(
                shuffleCycleRef.current,
                q.map((track) => track.id),
                q[idx]?.id ?? null,
            );
            shuffleCycleRef.current = result.state;
            const previousIndex = result.trackId
                ? q.findIndex((track) => track.id === result.trackId)
                : -1;
            if (previousIndex >= 0) void playQueue(q, previousIndex, { navigation: true });
            else restart();
            return;
        }
        if (idx > 0) {
            void playQueue(q, idx - 1, { navigation: true });
        } else if (repeatModeRef.current === "all" && q.length > 1) {
            void playQueue(q, q.length - 1, { navigation: true }); // Loop to end
        } else {
            restart();
        }
    }, [playQueue]);

    const toggleShuffle = useCallback(() => {
        setShuffle((previous) => {
            const next = !previous;
            shuffleRef.current = next;
            if (next) {
                shuffleCycleRef.current = createShuffleCycleState(
                    queueRef.current[currentIndexRef.current]?.id ?? null,
                );
            }
            return next;
        });
    }, []);
    const toggleRepeatMode = useCallback(() => {
        clearFiniteRepeat();
        setRepeatMode(prev => {
            const next = prev === "none" ? "all" : prev === "all" ? "one" : "none";
            repeatModeRef.current = next;
            return next;
        });
    }, [clearFiniteRepeat]);

    // Sync refs for event listeners
    useEffect(() => {
        queueRef.current = queue;
        currentIndexRef.current = currentIndex;
        nextTrackRef.current = nextTrack;
        shuffleRef.current = shuffle;
        repeatModeRef.current = repeatMode;
        mixerVolumesRef.current = mixerVolumes;
    }, [queue, currentIndex, nextTrack, shuffle, repeatMode, mixerVolumes]);

    // Persistent Audio initialiser with stable listener bridge
    useEffect(() => {
        const audio = new Audio();
        audioRef.current = audio;

        const handleTimeUpdate = () => {
            flowStepRef.current();
            // Don't update progress if we're currently seeking
            if (isSeekingRef.current) return;
            const loop = segmentLoopRef.current;
            if (loop && !audio.paused && (audio.currentTime >= loop.end || audio.currentTime < loop.start)) {
                audio.currentTime = loop.start;
                Object.values(stemAudiosRef.current).forEach(stem => { stem.currentTime = loop.start; });
                positionStore.set({ currentTime: loop.start, progress: loop.start / audio.duration * 100 });
                return;
            }

            setDuration(audio.duration || 0);
            positionStore.set({
                currentTime: audio.currentTime,
                progress: (audio.currentTime / (audio.duration || 1)) * 100,
            });

            const activeTrack = queueRef.current[currentIndexRef.current] ?? null;
            const heartbeatBucket = Math.floor(audio.currentTime / PLAYBACK_HEARTBEAT_SECONDS);
            if (
                activeTrack &&
                heartbeatBucket > 0 &&
                !playbackHeartbeatBucketsRef.current.has(heartbeatBucket)
            ) {
                playbackHeartbeatBucketsRef.current.add(heartbeatBucket);
                recordPlaybackLifecycleEvent("heartbeat", activeTrack);
            }

            // #3012: report progress of the counted play (no consent needed).
            countedPlayTrackerRef.current?.progress(authTokenRef.current, playbackInstanceIdRef.current, audio.currentTime);

            const alreadyReported =
                !!activeTrack &&
                playbackCompletedTrackRef.current === (activeTrack.catalogTrackId || activeTrack.id);
            if (
                shouldReportPlaybackCompleted({
                    track: activeTrack,
                    currentTimeSeconds: audio.currentTime,
                    durationSeconds: audio.duration,
                    alreadyReported,
                })
            ) {
                const token = authTokenRef.current;
                if (!token || !activeTrack) {
                    return;
                }
                // #1772: see the lifecycle emitter — no consent, no completion event.
                if (!isProductAnalyticsAllowed()) {
                    return;
                }
                const payload = buildPlaybackCompletedPayload({
                    track: activeTrack,
                    currentTimeSeconds: audio.currentTime,
                    durationSeconds: audio.duration,
                    sessionId: getPlaybackAnalyticsSessionId(),
                    agentSessionId: getPlaybackDjSessionId(activeTrack.catalogTrackId || activeTrack.id, getDjSet()),
                    playbackInstanceId: playbackInstanceIdRef.current ?? undefined,
                    repeatMode: repeatModeRef.current,
                    playlistId: getPlaybackPlaylistId(activeTrack, queueSourceRef.current),
                });
                if (!payload) {
                    return;
                }

                playbackCompletedTrackRef.current = payload.trackId;
                recordPlaybackCompleted(token, payload)
                    .then((response) => {
                        if (isClientTelemetryRefused(response)) {
                            noteServerRefusal();
                        }
                    })
                    .catch((error) => {
                        console.warn("Failed to record playback analytics:", error);
                    });
            }

            // #2097: played-through is its own milestone, independent of the 30 s play above.
            const playbackInstanceId = playbackInstanceIdRef.current;
            if (
                playbackInstanceId &&
                shouldReportPlayedThrough({
                    track: activeTrack,
                    currentTimeSeconds: audio.currentTime,
                    durationSeconds: audio.duration,
                    alreadyReported: playedThroughInstanceRef.current === playbackInstanceId,
                })
            ) {
                playedThroughInstanceRef.current = playbackInstanceId;
                recordPlaybackLifecycleEvent("played_through", activeTrack);
            }
        };

        const handleLoadedMetadata = () => {
            setDuration(audio.duration);
            // If we were seeking when metadata loaded, restore the seek position
            if (isSeekingRef.current && pendingSeekTimeRef.current !== null && audioRef.current) {
                const targetTime = pendingSeekTimeRef.current;
            devLog("handleLoadedMetadata: restoring seek position to", targetTime);
                audioRef.current.currentTime = targetTime;
                positionStore.set({ currentTime: targetTime });
                if (audio.duration) {
                    positionStore.set({ progress: (targetTime / audio.duration) * 100 });
                }
            }
        };

        const handleSeeked = () => {
            // Seek operation completed, allow timeupdate to resume
            const seekedTime = audioRef.current?.currentTime || 0;
            devLog("Seeked event fired, currentTime:", seekedTime, "isSeeking:", isSeekingRef.current, "pendingSeek:", pendingSeekTimeRef.current);

            // If currentTime is near 0 but we were seeking, something reset the audio
            if (isSeekingRef.current && seekedTime < 1 && pendingSeekTimeRef.current !== null && pendingSeekTimeRef.current > 1 && audioRef.current) {
                console.error("Seeked event fired but currentTime is near 0 - audio was reset! Restoring to", pendingSeekTimeRef.current);
                // Restore the seek position immediately
                audioRef.current.currentTime = pendingSeekTimeRef.current;
                positionStore.set({ currentTime: pendingSeekTimeRef.current });
                if (audioRef.current.duration) {
                    positionStore.set({ progress: (pendingSeekTimeRef.current / audioRef.current.duration) * 100 });
                }
                // Set a flag to prevent clearing on the next seeked event if it fires too quickly
                setTimeout(() => {
                    if (isSeekingRef.current && Math.abs((audioRef.current?.currentTime || 0) - pendingSeekTimeRef.current!) < 0.5) {
                        isSeekingRef.current = false;
                        pendingSeekTimeRef.current = null;
                    }
                }, 100);
                return;
            }

            // Clear the seeking flag and pending seek time
            isSeekingRef.current = false;
            pendingSeekTimeRef.current = null;
            if (audioRef.current) {
                positionStore.set({ currentTime: audioRef.current.currentTime });
                if (audioRef.current.duration) {
                    positionStore.set({ progress: (audioRef.current.currentTime / audioRef.current.duration) * 100 });
                }
            }
        };

        const handleEnded = () => {
            // A tail that was lining up for a blend is no longer needed.
            cancelFlowRef.current();
            endedAtRef.current = Date.now();
            const q = queueRef.current;
            const idx = currentIndexRef.current;
            const rMode = repeatModeRef.current;

            const loop = segmentLoopRef.current;
            if (loop) {
                audio.currentTime = loop.start;
                void safePlay();
                return;
            }
            let finiteTrackReplay = false;
            if (finiteRepeatRef.current?.target === "track") {
                const result = consumeRepeat(finiteRepeatRef.current);
                finiteTrackReplay = result.replay;
                updateFiniteRepeat(result.plan);
            }
            if (rMode === "one" || finiteTrackReplay) {
                const activeTrack = q[idx] ?? null;
                playbackCompletedTrackRef.current = null;
                playbackInstanceIdRef.current = createPlaybackAnalyticsInstanceId();
                playbackHeartbeatBucketsRef.current = new Set();
                if (audioRef.current) {
                    audioRef.current.currentTime = 0;
                    recordPlaybackLifecycleEvent("started", activeTrack, 0);
                    void safePlay();
                }
                return;
            }

            if (shuffleRef.current || idx < q.length - 1 || rMode === "all" || finiteRepeatRef.current?.target === "queue") {
                nextTrackRef.current(true);
            } else {
                setIsPlaying(false);
            }
        };

        const handleError = () => {
            const e = audio.error;
            console.error("[Audio] Media error:", e?.code, e?.message, "src:", audio.src?.substring(0, 80));
            cancelFlowRef.current();
            void recoverOnlineCopy();
        };

        // An online copy of the listener's own file plays from an address that
        // ends after a few hours. A track left paused overnight picks up where
        // it was, on a new address. A second error soon after means the copy
        // itself cannot play, so it is not tried in a loop.
        let recovered = { trackId: "", at: 0 };
        const recoverOnlineCopy = async () => {
            const track = queueRef.current[currentIndexRef.current];
            const failedUrl = currentTrackUrlRef.current;
            if (!track || currentTrackIdRef.current !== track.id || !failedUrl || !isOnlineCopyUrl(failedUrl)) return;
            const requestId = playbackRequestRef.current;
            const position = audio.currentTime;
            const resume = !audio.paused;
            const repeated = recovered.trackId === track.id && Date.now() - recovered.at < 60_000;
            recovered = { trackId: track.id, at: Date.now() };
            forgetOnlineCopyUrl(failedUrl);
            const playback = repeated ? null : await resolveTrackPlayback(track);
            if (requestId !== playbackRequestRef.current || currentTrackUrlRef.current !== failedUrl) return;
            if (!playback?.url) {
                // Pressing play again starts afresh, from the same second.
                resumeAtRef.current = { trackId: track.id, position };
                currentTrackIdRef.current = null;
                currentTrackUrlRef.current = null;
                setIsPlaying(false);
                addToast({
                    type: "error",
                    title: "This track can't be played",
                    message: playbackProblemMessage(track.title, playback?.problem ?? "unreachable"),
                });
                return;
            }
            currentTrackUrlRef.current = playback.url;
            audio.src = playback.url;
            audio.addEventListener("loadedmetadata", () => {
                if (currentTrackUrlRef.current !== playback.url) return;
                audio.currentTime = position;
                if (resume) void safePlay();
            }, { once: true });
            audio.load();
        };

        audio.addEventListener("timeupdate", handleTimeUpdate);
        audio.addEventListener("loadedmetadata", handleLoadedMetadata);
        audio.addEventListener("seeked", handleSeeked);
        audio.addEventListener("ended", handleEnded);
        audio.addEventListener("error", handleError);

        // One-time audio context unlock via Web Audio API
        // Uses AudioContext.resume() which doesn't touch the HTMLAudioElement,
        // avoiding race conditions with playTrack setting src.
        let unlockInProgress = false;
        const unlockAudio = () => {
            if (unlockInProgress) return;
            unlockInProgress = true;
            const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
            ctx.resume().then(() => {
                devLog("[PlayerProvider] Audio context unlocked via user gesture");
                void ctx.close();
                document.removeEventListener("click", unlockAudio, true);
                document.removeEventListener("keydown", unlockAudio, true);
            }).catch(() => {
                // Will retry on next interaction
                unlockInProgress = false;
            });
        };
        document.addEventListener("click", unlockAudio, true);
        document.addEventListener("keydown", unlockAudio, true);

        return () => {
            document.removeEventListener("click", unlockAudio, true);
            document.removeEventListener("keydown", unlockAudio, true);
            audio.removeEventListener("timeupdate", handleTimeUpdate);
            audio.removeEventListener("loadedmetadata", handleLoadedMetadata);
            audio.removeEventListener("seeked", handleSeeked);
            audio.removeEventListener("ended", handleEnded);
            audio.removeEventListener("error", handleError);
            audio.pause();
            audio.src = "";
            currentTrackIdRef.current = null;
            currentTrackUrlRef.current = null;
            playbackInstanceIdRef.current = null;
            playbackHeartbeatBucketsRef.current = new Set();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const togglePlay = useCallback(() => {
        const intro = introAudioRef.current;
        if (introFinishRef.current && intro) {
            if (intro.paused) {
                intro.play().then(() => setIsPlaying(true)).catch(() => introFinishRef.current?.("failed"));
            } else {
                intro.pause();
                setIsPlaying(false);
            }
            return;
        }
        if (isPlaying) {
            safePause();
        } else {
            // If we have a current track but audio isn't loaded (e.g. after hydration or track selection), load and play it
            const track = currentIndex >= 0 ? queue[currentIndex] : null;
            const audioHasTrack = audioRef.current?.src && currentTrackIdRef.current === track?.id;
            if (track && !audioHasTrack) {
                void playQueue(queue, currentIndex, { navigation: true });
            } else {
                void safePlay();
            }
        }
    }, [isPlaying, currentIndex, queue, safePause, safePlay, playQueue]);

    const stop = useCallback(() => {
        safePause();
        if (audioRef.current) {
            audioRef.current.currentTime = 0;
        }
    }, [safePause]);

    const handleStemPlaybackStarted = useCallback((type: string) => {
        const stemVolume = mixerVolumesRef.current[type.toLowerCase()] ?? 1;
        if (stemVolume <= 0 || volume <= 0) {
            devLog(`[Mixer] Stem ${type} started muted; keeping master audible until an audible stem plays`);
            return;
        }

        mixerAudioActiveRef.current = true;
        setMixerAudioActive(true);
        if (mixerModeRef.current && audioRef.current) {
            audioRef.current.volume = MIXER_MASTER_SILENT_VOLUME;
        }
        if (beforeSoloRef.current) setSoloProgress("playing");
    }, [volume]);

    // Sync stems with main audio
    useEffect(() => {
        if (!mixerMode || !audioRef.current) return;

        const mainAudio = audioRef.current;

        const syncStems = () => {
            const masterTime = mainAudio.currentTime;
            const stems = Object.entries(stemAudiosRef.current);

            stems.forEach(([type, stem]) => {
                // If it's more than 100ms off, snap it.
                // Frequent snapping causes audio badness, so we only do it for large drifts.
                if (Math.abs(stem.currentTime - masterTime) > 0.2) {
                    stem.currentTime = masterTime;
                }

                // Keep play states in sync
                if (mainAudio.paused && !stem.paused) stem.pause();
                else if (!mainAudio.paused && stem.paused) {
                    stem.play()
                        .then(() => handleStemPlaybackStarted(type))
                        .catch(() => { });
                }
            });
        };

        const interval = setInterval(syncStems, 500); // Less frequent sync to reduce CPU
        return () => clearInterval(interval);
    }, [handleStemPlaybackStarted, mixerMode, isPlaying, currentTrack?.id]);

    const handleStemMount = useCallback((type: string, el: HTMLAudioElement) => {
        stemAudiosRef.current[type] = el;
    }, []);

    const handleStemUnmount = useCallback((type: string) => {
        delete stemAudiosRef.current[type];
    }, []);

    useEffect(() => {
        if (!audioRef.current) return;
        const onPlay = () => {
            devLog('[main audio] play event fired, mixerMode:', mixerMode);
            // CRITICAL: Sync React state with actual audio state
            setIsPlaying(true);
            if (mixerMode) {
                const masterTime = main.currentTime;
                Object.entries(stemAudiosRef.current).forEach(([type, s]) => {
                    // Sync time BEFORE playing to prevent 1-second loop
                    if (Math.abs(s.currentTime - masterTime) > 0.1) {
                        s.currentTime = masterTime;
                    }
                    s.play()
                        .then(() => handleStemPlaybackStarted(type))
                        .catch(() => { });
                });
            }
        };
        const onPause = () => {
            devLog('[main audio] pause event fired, mixerMode:', mixerMode);
            // CRITICAL: Sync React state with actual audio state
            setIsPlaying(false);
            flowOnPause();
            if (mixerMode) Object.values(stemAudiosRef.current).forEach(s => s.pause());
        };
        const main = audioRef.current;
        main.addEventListener('play', onPlay);
        main.addEventListener('pause', onPause);
        return () => {
            main.removeEventListener('play', onPlay);
            main.removeEventListener('pause', onPause);
        };
    }, [handleStemPlaybackStarted, mixerMode, currentTrack?.id, flowOnPause]);

    const seek = useCallback((percent: number) => {
        if (!audioRef.current) return;
        cancelFlow();
        const requestedTime = (percent / 100) * (audioRef.current.duration || 0);
        const loop = segmentLoopRef.current;
        const targetTime = loop ? Math.max(loop.start, Math.min(requestedTime, loop.end - 0.001)) : requestedTime;

        isSeekingRef.current = true;
        audioRef.current.currentTime = targetTime;
        positionStore.set({ progress: percent, currentTime: targetTime });

        if (mixerMode) {
            Object.values(stemAudiosRef.current).forEach(s => {
                s.currentTime = targetTime;
            });
        }
    }, [mixerMode, cancelFlow, positionStore]);
    useEffect(() => {
        seekRef.current = seek;
    }, [seek]);

    useEffect(() => {
        if (!mixerMode) {
            mixerAudioActiveRef.current = false;
            setMixerAudioActive(false);
        }
    }, [mixerMode]);

    const setVolume = useCallback((value: number) => {
        const next = setPlayerVolume({
            volume,
            muted,
            previousNonZeroVolume: previousNonZeroVolumeRef.current,
        }, value);
        const nextVolume = next.volume;
        previousNonZeroVolumeRef.current = next.previousNonZeroVolume;
        setMuted(next.muted);
        setVolumeState(next.volume);
        if (audioRef.current) {
            audioRef.current.volume = mixerMode && mixerAudioActiveRef.current ? MIXER_MASTER_SILENT_VOLUME : nextVolume;
        }
        if (mixerMode) {
            Object.entries(mixerVolumes).forEach(([type, vol]) => {
                const audio = stemAudiosRef.current[type];
                if (audio) {
                    audio.volume = vol * nextVolume; // Scale stem by master volume
                }
            });
        }
    }, [mixerMode, mixerVolumes, muted, volume]);

    const toggleMute = useCallback(() => {
        const next = togglePlayerMute({
            volume,
            muted,
            previousNonZeroVolume: previousNonZeroVolumeRef.current,
        });
        setVolume(next.volume);
    }, [muted, setVolume, volume]);

    const addTracksToQueue = useCallback((tracks: LocalTrack[]) => {
        const result = appendQueueTracks(queueRef.current, tracks);
        queueRef.current = result.queue;
        setQueue(result.queue);
        if (shuffleRef.current) {
            shuffleCycleRef.current = reconcileShuffleCycle(
                shuffleCycleRef.current,
                result.queue.map((track) => track.id),
                result.queue[currentIndexRef.current]?.id ?? null,
            );
        }
        return result;
    }, []);

    const playTracksNext = useCallback((tracks: LocalTrack[]) => {
        const wasEmpty = queueRef.current.length === 0;
        const activeTrackId = queueRef.current[currentIndexRef.current]?.id ?? null;
        const result = insertQueueTracksNext(queueRef.current, currentIndexRef.current, tracks);
        queueRef.current = result.queue;
        setQueue(result.queue);
        const activeIndex = activeTrackId
            ? result.queue.findIndex((track) => track.id === activeTrackId)
            : -1;
        if (activeIndex !== currentIndexRef.current) {
            currentIndexRef.current = activeIndex;
            setCurrentIndex(activeIndex);
        }
        if (shuffleRef.current) {
            pendingShuffleNextRef.current = tracks
                .map((track) => track.id)
                .filter((trackId) => trackId !== activeTrackId && result.queue.some((track) => track.id === trackId));
            shuffleCycleRef.current = reconcileShuffleCycle(
                shuffleCycleRef.current,
                result.queue.map((track) => track.id),
                activeTrackId,
            );
        }
        if (wasEmpty && result.added.length > 0) void playQueue(result.queue, 0);
        return result;
    }, [playQueue]);

    const addToQueue = useCallback((track: LocalTrack) => {
        return addTracksToQueue([track]);
    }, [addTracksToQueue]);

    const playNextInQueue = useCallback((track: LocalTrack) => {
        return playTracksNext([track]);
    }, [playTracksNext]);

    const removeQueueTracks = useCallback((indices: number[]) => {
        const currentQueue = queueRef.current;
        const activeIndex = currentIndexRef.current;
        const result = removeQueueIndices(currentQueue, activeIndex, indices);
        if (result.queue.length === currentQueue.length) return;
        if (result.currentRemoved && isSeekingRef.current) return;
        const nextQueue = result.queue;
        queueRef.current = nextQueue;

        if (nextQueue.length === 0) {
            clearFiniteRepeat();
            segmentLoopRef.current = null;
            setSegmentLoopState(null);
            queueSourceRef.current = null;
            setQueueSource(null);
            setQueue([]);
            setCurrentIndex(-1);
            currentIndexRef.current = -1;
            shuffleCycleRef.current = createShuffleCycleState();
            safePause();
            return;
        }

        const nextIndex = result.currentIndex;
        setQueue(nextQueue);
        setCurrentIndex(nextIndex);
        currentIndexRef.current = nextIndex;
        shuffleCycleRef.current = reconcileShuffleCycle(
            shuffleCycleRef.current,
            nextQueue.map((track) => track.id),
            nextQueue[nextIndex]?.id ?? null,
        );
        if (result.currentRemoved) void playQueue(nextQueue, nextIndex, { navigation: true });
    }, [playQueue, safePause, clearFiniteRepeat]);

    const removeFromQueue = useCallback((index: number) => {
        removeQueueTracks([index]);
    }, [removeQueueTracks]);

    const applyQueueOrder = useCallback((nextQueue: LocalTrack[], nextIndex: number) => {
        queueRef.current = nextQueue;
        setQueue(nextQueue);
        if (nextIndex !== currentIndexRef.current) {
            currentIndexRef.current = nextIndex;
            setCurrentIndex(nextIndex);
        }
        if (shuffleRef.current) {
            shuffleCycleRef.current = reconcileShuffleCycle(
                shuffleCycleRef.current,
                nextQueue.map((track) => track.id),
                nextQueue[nextIndex]?.id ?? null,
            );
        }
    }, []);

    // A file swapped for the artist's release gives it its place in the queue (#3180),
    // now and when a queue saved before the swap comes back.
    useEffect(() => {
        if (!isHydrated) return;
        let current = true;
        const follow = async (swaps: ReadonlyMap<string, string>) => {
            const wanted = queueRef.current.filter((track) => swaps.has(track.id));
            if (wanted.length === 0) return;
            const versions = new Map<string, LocalTrack>();
            await Promise.all(wanted.map(async (track) => {
                const version = await getTrack(swaps.get(track.id)!, { ownFile: true }).catch(() => null);
                // Not reachable: the file keeps its place.
                if (version && !isLocalFileTrack(version)) versions.set(track.id, version);
            }));
            if (!current) return;
            const result = replaceQueueTracks(queueRef.current, currentIndexRef.current, versions);
            if (result.changed) applyQueueOrder(result.queue, result.currentIndex);
        };
        void listCatalogSwaps().then(follow).catch(() => undefined);
        const unsubscribe = subscribeCatalogSwapsChanged((change) => {
            void follow(new Map(change.swapped.map((swap) => [swap.trackId, swap.catalogTrackId]))).catch(() => undefined);
        });
        // The same swap made on another of the listener's devices.
        const unsubscribeElsewhere = subscribeAccountChangedElsewhere("library", () => {
            void listCatalogSwaps().then(follow).catch(() => undefined);
        });
        return () => {
            current = false;
            unsubscribe();
            unsubscribeElsewhere();
        };
    }, [isHydrated, applyQueueOrder]);

    const moveInQueue = useCallback((from: number, gap: number) => {
        const result = moveQueueTrack(queueRef.current, currentIndexRef.current, from, gap);
        applyQueueOrder(result.queue, result.currentIndex);
    }, [applyQueueOrder]);

    const insertTracksAt = useCallback((tracks: LocalTrack[], gap: number) => {
        const wasEmpty = queueRef.current.length === 0;
        const result = insertQueueTracksAtGap(queueRef.current, currentIndexRef.current, tracks, gap);
        applyQueueOrder(result.queue, result.currentIndex);
        if (wasEmpty && result.added.length > 0) void playQueue(result.queue, 0);
        return { queue: result.queue, added: result.added, skipped: result.skipped };
    }, [applyQueueOrder, playQueue]);

    const continueAfterEnd = useCallback((withinMs = Number.POSITIVE_INFINITY) => {
        // `ended` stays true only until the listener plays, seeks or stops.
        if (!audioRef.current?.ended || introFinishRef.current) return null;
        if (currentTrackIdRef.current !== queueRef.current[currentIndexRef.current]?.id) return null;
        const hasNext = shuffleRef.current
            ? queueRef.current.length > 1
            : currentIndexRef.current < queueRef.current.length - 1;
        if (!hasNext) return null;
        if (Date.now() - endedAtRef.current > withinMs) return "too_late";
        nextTrackRef.current(true);
        return "playing";
    }, []);

    const restoreQueue = useCallback((tracks: LocalTrack[], index: number, source: QueueSource) => {
        const nextQueue = [...tracks];
        const nextIndex = index >= 0 && index < nextQueue.length ? index : -1;
        queueRef.current = nextQueue;
        setQueue(nextQueue);
        currentIndexRef.current = nextIndex;
        setCurrentIndex(nextIndex);
        queueSourceRef.current = source;
        setQueueSource(source);
        shuffleCycleRef.current = reconcileShuffleCycle(
            shuffleCycleRef.current,
            nextQueue.map((track) => track.id),
            nextQueue[nextIndex]?.id ?? null,
        );
    }, []);

    /** Set the repeat mode directly (the toggle cycles none → all → one). */
    const setRepeatModeTo = useCallback((mode: "none" | "one" | "all") => {
        clearFiniteRepeat();
        repeatModeRef.current = mode;
        setRepeatMode(mode);
    }, [clearFiniteRepeat]);

    const toggleMixerMode = useCallback(() => {
        mixerAudioActiveRef.current = false;
        setMixerAudioActive(false);
        setMixerMode(prev => {
            const nextMode = !prev;
            devLog('[toggleMixerMode] Switching from', prev, 'to', nextMode);
            mixerModeRef.current = nextMode;
            // Synchronously update master volume to prevent leakage/phase issues
            if (audioRef.current) {
                const hasStems = currentTrack?.stems?.some(s => s.type.toUpperCase() !== 'ORIGINAL');
                const newVolume = (nextMode && hasStems && mixerAudioActiveRef.current) ? MIXER_MASTER_SILENT_VOLUME : volume;
                const isActuallyPlaying = !audioRef.current.paused;
                devLog('[toggleMixerMode] Setting main audio volume to', newVolume, 'hasStems:', hasStems, 'mixerAudioActive:', mixerAudioActiveRef.current, 'isActuallyPlaying:', isActuallyPlaying);
                audioRef.current.volume = newVolume;
            } else {
                devLog('[toggleMixerMode] No audioRef.current!');
            }
            return nextMode;
        });
    }, [currentTrack?.stems, volume]);

    const setMixerVolumes = useCallback((v: Record<string, number>) => {
        devLog('[setMixerVolumes] Updating volumes:', v, 'registered stems:', Object.keys(stemAudiosRef.current));
        mixerVolumesRef.current = v;
        setMixerVolumesState(v);
        Object.entries(v).forEach(([type, vol]) => {
            const audio = stemAudiosRef.current[type];
            if (audio) {
                const effectiveVol = vol * volume;
                devLog(`[setMixerVolumes] Setting ${type} volume to ${effectiveVol} (mixer: ${vol}, master: ${volume})`);
                audio.volume = effectiveVol;
            } else {
                devLog(`[setMixerVolumes] No audio element found for ${type}`);
            }
        });

        if (mixerModeRef.current && audioRef.current) {
            const hasAudiblePlayingStem = Object.entries(v).some(([type, vol]) => {
                const audio = stemAudiosRef.current[type];
                return vol > 0 && !!audio && !audio.paused;
            });
            mixerAudioActiveRef.current = hasAudiblePlayingStem;
            setMixerAudioActive(hasAudiblePlayingStem);
            audioRef.current.volume = hasAudiblePlayingStem ? MIXER_MASTER_SILENT_VOLUME : volume;
        }
    }, [volume]);

    const [soloing, setSoloing] = useState(false);
    const switchMixer = useCallback((on: boolean) => {
        mixerModeRef.current = on;
        // The full mix stays audible until a stem really plays, so there is no gap.
        mixerAudioActiveRef.current = false;
        setMixerAudioActive(false);
        setMixerMode(on);
        if (audioRef.current) audioRef.current.volume = volume;
    }, [volume]);
    const soloStems = useCallback((types: string[] | null) => {
        if (types) {
            beforeSoloRef.current ??= { mode: mixerModeRef.current, volumes: mixerVolumesRef.current };
            const stems = currentTrack?.stems?.map(stem => stem.type.toLowerCase()) ?? [];
            // Stems at 0 are not downloaded, so a solo costs one part, not all of them.
            setMixerVolumes(Object.fromEntries(stems.map(type => [type, types.includes(type) ? 1 : 0])));
            if (!mixerModeRef.current) switchMixer(true);
            setSoloProgress("loading");
            setSoloFailedFor(null);
            setSoloing(true);
            return;
        }
        const before = beforeSoloRef.current;
        if (!before) return;
        beforeSoloRef.current = null;
        if (!before.mode) switchMixer(false);
        setMixerVolumes(before.volumes);
        setSoloing(false);
    }, [currentTrack?.stems, setMixerVolumes, switchMixer]);
    // A part that can't be loaded gives the whole song back and says so.
    const handleStemLoadFailed = useCallback((type: string) => {
        if (!beforeSoloRef.current || (mixerVolumesRef.current[type] ?? 1) <= 0) return;
        soloStems(null);
        setSoloFailedFor(currentTrackIdRef.current);
    }, [soloStems]);
    const soloState: SoloState = soloing
        ? soloProgress
        : soloFailedFor !== null && soloFailedFor === currentTrack?.id ? "failed" : "idle";
    const getPlaybackTime = useCallback(() => audioRef.current?.currentTime ?? 0, []);

    // iPhones ignore a page's volume, so the silenced full mix would still be heard: mute it there.
    useEffect(() => {
        const audio = audioRef.current;
        if (!audio) return;
        const silenced = mixerMode && mixerAudioActive;
        audio.muted = silenced && audio.volume > MIXER_MASTER_SILENT_VOLUME * 2;
    }, [mixerMode, mixerAudioActive]);

    // Lock screen, notification, headset and media-key controls.
    const mediaSessionHandlers = React.useMemo<MediaSessionHandlers>(() => ({
        play: () => { if (!isPlaying) togglePlay(); },
        pause: () => { if (isPlaying) safePause(); },
        next: () => nextTrack(),
        previous: () => prevTrack(),
        seekTo: (seconds: number) => {
            const total = audioRef.current?.duration;
            if (total && Number.isFinite(total)) seek((seconds / total) * 100);
        },
        stop,
    }), [isPlaying, togglePlay, safePause, nextTrack, prevTrack, seek, stop]);
    useMediaSession({
        track: currentTrack,
        artworkUrl,
        isPlaying,
        audioRef,
        handlers: mediaSessionHandlers,
    });

    const stemsToRender = (mixerMode || warmTypes) && currentTrack?.id
        ? (currentTrack.stems?.filter(s => {
            const type = s.type.toUpperCase();
            return type !== 'ORIGINAL' && type !== 'MASTER';
        }) || [])
        : [];

    const contextValue = React.useMemo<PlayerContextType>(() => ({
        segmentLoop, setSegmentLoop, clearSegmentLoop, finiteRepeat, setFiniteRepeat, clearFiniteRepeat,
        setTrackRepeats, trackRepeatsFor, scheduledRepeats,
        queueSource,
        queueSourceKind: queueSourceKind(queue, queueSource),
        currentTrack,
        queue,
        currentIndex,
        isPlaying,
        duration,
        artworkUrl,
        volume,
        muted,
        shuffle,
        repeatMode,
        playQueue,
        nextTrack,
        prevTrack,
        togglePlay,
        toggleShuffle,
        toggleRepeatMode,
        seek,
        setVolume,
        toggleMute,
        stop,
        addToQueue,
        playNext: playNextInQueue,
        addTracksToQueue,
        playTracksNext,
        removeFromQueue,
        moveInQueue,
        insertTracksAt,
        continueAfterEnd,
        removeQueueTracks,
        restoreQueue,
        setRepeatMode: setRepeatModeTo,
        mixerMode,
        toggleMixerMode,
        soloStems,
        soloing,
        soloState,
        warmStems,
        getPlaybackTime,
        mixerVolumes,
        setMixerVolumes,
        djIntro,
        skipDjIntro,
        flowMode,
        setFlowMode,
        flowSeam,
    }), [
        segmentLoop, setSegmentLoop, clearSegmentLoop, finiteRepeat, setFiniteRepeat, clearFiniteRepeat,
        setTrackRepeats, trackRepeatsFor, scheduledRepeats,
        queueSource, currentTrack, queue, currentIndex, isPlaying,
        duration, artworkUrl, volume, muted, shuffle, repeatMode, playQueue, nextTrack,
        prevTrack, togglePlay, toggleShuffle, toggleRepeatMode, seek, setVolume, toggleMute,
        stop, addToQueue, playNextInQueue, addTracksToQueue, playTracksNext, removeFromQueue,
        moveInQueue, insertTracksAt, continueAfterEnd, removeQueueTracks, restoreQueue, setRepeatModeTo, mixerMode, toggleMixerMode, mixerVolumes,
        setMixerVolumes, soloStems, soloing, soloState, warmStems, getPlaybackTime, djIntro, skipDjIntro, flowMode, setFlowMode, flowSeam,
    ]);

    return (
        <PlayerContext.Provider value={contextValue}>
            <PlayerPositionContext.Provider value={positionStore}>{children}</PlayerPositionContext.Provider>
            {stemsToRender.length > 0 && (
                <div style={{ display: 'none' }}>
                    {stemsToRender.map(stem => (
                        <StemAudio
                            key={stem.type.toLowerCase()}
                            stem={stem}
                            masterAudio={audioRef.current}
                            isPlaying={isPlaying}
                            volume={volume}
                            mixerVolume={mixerVolumes[stem.type.toLowerCase()] ?? 1}
                            enabled={mixerMode}
                            warm={warmTypes?.includes(stem.type.toLowerCase()) ?? false}
                            onMount={handleStemMount}
                            onUnmount={handleStemUnmount}
                            onPlaybackStarted={handleStemPlaybackStarted}
                            onLoadFailed={handleStemLoadFailed}
                        />
                    ))}
                </div>
            )}
        </PlayerContext.Provider>
    );
}

export function usePlayer() {
    const context = useContext(PlayerContext);
    if (!context) {
        throw new Error("usePlayer must be used within a PlayerProvider");
    }
    return context;
}

// For surfaces that may render outside the provider (e.g. tests): null instead of throwing.
export function useOptionalPlayer(): PlayerContextType | null {
    return useContext(PlayerContext) ?? null;
}
