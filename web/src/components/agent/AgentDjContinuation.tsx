"use client";

import { useEffect, useReducer, useRef } from "react";
import { useAuth } from "../auth/AuthProvider";
import { resolveDjQueue } from "../../lib/agentDjPlayback";
import { addDjSetTracks, getDjSet, setDjSet, useDjSet, type DjSet } from "../../lib/agentDjSet";
import { noMorePicksReason } from "../../lib/agentPickReason";
import { setDjRefillNotice } from "../../lib/agentDjRefill";
import { getAgentNextPick, type AgentNextPickResponse } from "../../lib/api";
import { saveTracksMetadata, type LocalTrack } from "../../lib/localLibrary";
import { usePlayer } from "../../lib/playerContext";
import { pickNotesFromResponse } from "../../lib/agentUpNext";
import { useToast } from "../ui/Toast";

/** Refill when the player is on the last or second-to-last track of the queue. */
const REFILL_WITHIN_LAST = 2;

type RefillInput = {
    set: DjSet | null;
    hasToken: boolean;
    currentTrackId: string | null | undefined;
    currentIndex: number;
    queueLength: number;
};

/** Whether the player has reached the end of the DJ's picks while the DJ set is live. */
export function shouldRefill({ set, hasToken, currentTrackId, currentIndex, queueLength }: RefillInput): boolean {
    if (!set || !hasToken || !currentTrackId) return false;
    if (currentIndex < 0 || queueLength === 0) return false;
    if (!set.trackIds.includes(currentTrackId)) return false;
    return currentIndex >= queueLength - REFILL_WITHIN_LAST;
}

/** The picked ids that are not already in the queue, de-duplicated, order preserved. */
export function pickNewIds(ids: Array<string | null | undefined>, queue: readonly LocalTrack[]): string[] {
    const queued = new Set<string>();
    for (const track of queue) {
        queued.add(track.id);
        if (track.catalogTrackId) queued.add(track.catalogTrackId);
    }
    const fresh: string[] = [];
    for (const id of ids) {
        if (!id || queued.has(id) || fresh.includes(id)) continue;
        fresh.push(id);
    }
    return fresh;
}

/** Wait before each retry of a refill that failed; the last wait repeats. */
export const REFILL_RETRY_DELAYS_MS = [5_000, 15_000, 45_000, 120_000] as const;
/** About an hour of retries. After that, the next track or a restored connection tries again. */
export const REFILL_MAX_RETRIES = 32;

/**
 * How long after the music ran out new picks still start by themselves. Later
 * than this the listener has probably moved on, so the DJ says so instead.
 */
export const RESUME_WITHIN_MS = 5 * 60_000;

const RETRYING_NOTICE = "Couldn't reach the DJ just now. Trying again, and your queue keeps playing.";
const READY_NOTICE = "New picks are queued. Press Next to carry on.";
const UNREACHABLE_NOTICE = "Couldn't reach the DJ, so nothing new is queued. Check your connection.";

/**
 * What a refill asks for. Appended picks keep it; a newly played set, new filters
 * or a steer change it, so a DJ that had run out is asked again.
 */
function requestKey(set: DjSet): string {
    return `${set.sessionId}:${set.trackIds[0] ?? ""}:${JSON.stringify(set.preferences)}`;
}

/**
 * Keeps the AI DJ's set going from anywhere in the app. When the player reaches
 * the end of the DJ's queue while the DJ session is live, ask for the next
 * picks and append them. A failed request is tried again; a DJ that has run out
 * says so, here as a toast and on the AI DJ card. Renders nothing.
 */
export default function AgentDjContinuation() {
    const { token } = useAuth();
    const { addToast } = useToast();
    const set = useDjSet();
    const { queue, currentIndex, currentTrack, addTracksToQueue, continueAfterEnd } = usePlayer();
    const inFlightRef = useRef(false);
    // The last request, so one render burst cannot double-fetch but a queue that
    // has grown (or a new set, or the next track) can refill again.
    const requestedRef = useRef<string | null>(null);
    // The request the DJ has nothing left for: not asked again until it changes.
    const exhaustedKeyRef = useRef<string | null>(null);
    const failuresRef = useRef(0);
    const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [retryTick, retry] = useReducer((count: number) => count + 1, 0);

    const currentTrackId = currentTrack?.catalogTrackId || currentTrack?.id;

    useEffect(() => {
        // Back online: do not wait for the timer.
        const retryNow = () => {
            if (failuresRef.current === 0) return;
            requestedRef.current = null;
            retry();
        };
        window.addEventListener("online", retryNow);
        return () => {
            window.removeEventListener("online", retryNow);
            if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
        };
    }, []);

    useEffect(() => {
        if (!set) {
            exhaustedKeyRef.current = null;
            requestedRef.current = null;
            failuresRef.current = 0;
            setDjRefillNotice(null);
            return;
        }
        if (!token) return;
        const asked = requestKey(set);
        if (exhaustedKeyRef.current === asked) return;
        const requestId = `${asked}:${queue.length}:${currentTrackId ?? ""}`;
        if (inFlightRef.current || requestedRef.current === requestId) return;
        if (!shouldRefill({ set, hasToken: true, currentTrackId, currentIndex, queueLength: queue.length })) {
            // Something else filled the queue (More like this, the listener): the trouble is over.
            if (failuresRef.current > 0) {
                failuresRef.current = 0;
                setDjRefillNotice(null);
            }
            return;
        }

        if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
        inFlightRef.current = true;
        requestedRef.current = requestId;
        const queueAtRequest = queue;

        const say = (message: string, title?: string) => {
            setDjRefillNotice({ sessionId: set.sessionId, message });
            if (title) addToast({ type: "info", title, message });
        };
        const ranOut = (status: string, result?: AgentNextPickResponse) => {
            exhaustedKeyRef.current = asked;
            failuresRef.current = 0;
            say(noMorePicksReason(status, result?.reason, result?.mixCoverage), "Your AI DJ has nothing new to add");
        };
        const failed = (error: unknown) => {
            console.warn("AI DJ could not fetch more picks", error);
            const steps = REFILL_RETRY_DELAYS_MS.length;
            const delay = REFILL_RETRY_DELAYS_MS[Math.min(failuresRef.current, steps - 1)];
            failuresRef.current += 1;
            if (failuresRef.current <= steps) {
                say(RETRYING_NOTICE);
            } else {
                // One toast, once it has been unreachable for a few minutes; later tries stay quiet.
                say(UNREACHABLE_NOTICE, failuresRef.current === steps + 1 ? "Your AI DJ can't be reached" : undefined);
            }
            if (failuresRef.current > REFILL_MAX_RETRIES) return;
            retryTimerRef.current = setTimeout(() => {
                retryTimerRef.current = null;
                requestedRef.current = null;
                retry();
            }, delay);
        };
        /** The set was stopped or replaced, or its filters changed, while the request ran. */
        const isStale = () => {
            const live = getDjSet();
            return !live || requestKey(live) !== asked;
        };

        const refill = async () => {
            try {
                const result = await getAgentNextPick(token, {
                    sessionId: set.sessionId,
                    preferences: set.preferences,
                });
                if (isStale()) return;

                if (result.status === "session_inactive") {
                    setDjSet(null);
                    return;
                }
                if (result.status !== "ok") {
                    ranOut(result.status, result);
                    return;
                }
                const ids = pickNewIds(
                    [result.track?.id, ...(result.tracks ?? []).map((pick) => pick.trackId)],
                    queueAtRequest,
                );
                if (ids.length === 0) {
                    ranOut("no_tracks");
                    return;
                }
                const resolved = await resolveDjQueue(ids, token);
                if (isStale()) return;
                // The DJ had picks, but none could be loaded.
                if (resolved.length === 0) throw new Error("none of the picks could be loaded");
                await saveTracksMetadata(resolved, "remote");
                const added = addTracksToQueue(resolved);
                if (added && added.added.length === 0) {
                    ranOut("no_tracks");
                    return;
                }
                failuresRef.current = 0;
                setDjRefillNotice(null);
                addDjSetTracks(resolved.map((track) => track.catalogTrackId || track.id), pickNotesFromResponse(result));
                // The music ran out while the DJ was still asking: play on without a tap.
                if (continueAfterEnd(RESUME_WITHIN_MS) === "too_late") {
                    addToast({ type: "info", title: "Your AI DJ is back", message: READY_NOTICE });
                }
            } catch (error) {
                if (!isStale()) failed(error);
            } finally {
                inFlightRef.current = false;
                // The set or its filters changed mid-request, when the effect could not ask: ask now.
                if (getDjSet() && isStale()) retry();
            }
        };
        void refill();
    }, [set, token, queue, currentIndex, currentTrackId, addTracksToQueue, continueAfterEnd, addToast, retryTick]);

    // New filters, a steer or a new set make the last notice out of date.
    const asking = set ? requestKey(set) : null;
    useEffect(() => {
        failuresRef.current = 0;
        setDjRefillNotice(null);
    }, [asking]);

    return null;
}
