import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { AgentEvent } from "../../hooks/useAgentEvents";
import { resolveDjQueue } from "../../lib/agentDjPlayback";
import { addDjSetTracks, getDjSet, type DjPickNote } from "../../lib/agentDjSet";
import { pickNotesFromLicenses } from "../../lib/agentUpNext";
import type { AgentSession } from "../../lib/api";
import { saveTracksMetadata } from "../../lib/localLibrary";
import type { usePlayer } from "../../lib/playerContext";
import { recordProductAnalytics } from "../../lib/productAnalytics";
import { useToast } from "../ui/Toast";
import {
    FIRST_PICKS_CATCH_UP_MS,
    REFINEMENT_CATCH_UP_MS,
    REFINEMENT_MAX_WAIT_MS,
    latestPickUpdate,
    unseenTrackIds,
    type startOutcome,
} from "./djFirstTrack";

/** Give up waiting for a started session's first picks after this long (LLM search can take ~30s). */
export const AUTOPLAY_MAX_WAIT_MS = 45000;

/**
 * Analytics surface for the DJ session panel. It moved from Home to the AI DJ page (#2746); the
 * value stays "home" so session analytics compare with earlier weeks.
 */
export const ANALYTICS_SURFACE = "home";

type Refinement = { sessionId: string; seen: Set<string>; until: number };

type Options = {
    token: string | null | undefined;
    sessions: AgentSession[];
    events: readonly AgentEvent[];
    refetchHistory: () => Promise<unknown> | void;
    /** Put the DJ's picks in the player; returns how many tracks were queued. */
    playDjTracks: (sessionId: string, trackIds: string[], notes?: Record<string, DjPickNote>) => Promise<number>;
    /** The player of the newest render, for work that finishes after later renders. */
    currentPlayer: () => ReturnType<typeof usePlayer> | null;
    /** Called when the wait for a session's first picks begins; the function it returns runs at each catch-up. */
    whileWaiting: (sessionId: string) => () => void;
};

/**
 * A just-started AI DJ session's first picks (#2749): they play once they arrive, from the start
 * reply or over live events, with a few backed-off history fetches in case an event was missed
 * (never polled). Picks that follow the first ones join the playing set once. A failed run is
 * kept for a calm notice with a retry. Time to first track is recorded when the first DJ track is
 * queued.
 */
export function useDjFirstPicks({
    token,
    sessions,
    events,
    refetchHistory,
    playDjTracks,
    currentPlayer,
    whileWaiting,
}: Options) {
    const { addToast } = useToast();
    const t = useTranslations("Dj");
    // The session whose first picks should autoplay once they appear. The ref is the synchronous
    // source of truth so the picks play only once; the state drives the catch-up effect.
    const [awaitingAutoplayId, setAwaitingAutoplayId] = useState<string | null>(null);
    const awaitingAutoplayRef = useRef<string | null>(null);
    // When the listener started the session, for time to first track, and whether the start reply
    // already carried the picks.
    const firstTrackClockRef = useRef<{ sessionId: string; startedAt: number; fromStartReply: boolean } | null>(null);
    // Picks that follow the first ones, delivered as live events: the session, the tracks the DJ
    // set already holds, and when to stop waiting.
    const refinementRef = useRef<Refinement | null>(null);
    // The same session, as state, so the catch-up fetches for the refinement can run.
    const [refiningSessionId, setRefiningSessionId] = useState<string | null>(null);
    const setRefinement = useCallback((next: Refinement | null) => {
        refinementRef.current = next;
        setRefiningSessionId(next?.sessionId ?? null);
    }, []);
    // A DJ run that failed for this session: a calm notice with a retry.
    const [runFailedSessionId, setRunFailedSessionId] = useState<string | null>(null);
    const whileWaitingRef = useRef(whileWaiting);
    whileWaitingRef.current = whileWaiting;

    const clearAwaitingAutoplay = useCallback(() => {
        awaitingAutoplayRef.current = null;
        setAwaitingAutoplayId(null);
    }, []);

    /** A session started: wait for its picks as the start reply says. */
    const begin = useCallback(
        (
            sessionId: string,
            result: { firstTrackIds?: string[]; refining?: boolean },
            outcome: ReturnType<typeof startOutcome>,
            startedAt: number,
        ) => {
            setRunFailedSessionId(outcome === "failed" ? sessionId : null);
            firstTrackClockRef.current = outcome === "failed" || outcome === "empty"
                ? null
                : { sessionId, startedAt, fromStartReply: outcome === "play" };
            setRefinement(result.refining
                ? { sessionId, seen: new Set(result.firstTrackIds ?? []), until: Date.now() + REFINEMENT_MAX_WAIT_MS }
                : null);
            if (outcome === "play" || outcome === "wait") {
                awaitingAutoplayRef.current = sessionId;
                setAwaitingAutoplayId(sessionId);
            }
        },
        [setRefinement],
    );

    /** The session stopped: nothing is awaited any more. */
    const reset = useCallback(() => {
        clearAwaitingAutoplay();
        setRefinement(null);
        firstTrackClockRef.current = null;
        setRunFailedSessionId(null);
    }, [clearAwaitingAutoplay, setRefinement]);

    const dismissRunFailed = useCallback(() => setRunFailedSessionId(null), []);

    // While a just-started session's picks are on their way, the live events bring them (below);
    // history is fetched a few times, backed off, in case an event was missed; never polled.
    useEffect(() => {
        if (!awaitingAutoplayId) return;
        const tick = whileWaitingRef.current(awaitingAutoplayId);
        tick();
        const catchUps = FIRST_PICKS_CATCH_UP_MS.map((delay) => setTimeout(() => {
            void refetchHistory();
            tick();
        }, delay));
        const giveUp = setTimeout(() => {
            if (awaitingAutoplayRef.current !== awaitingAutoplayId) return;
            clearAwaitingAutoplay();
            addToast({
                type: "info",
                title: t("toast.nothingTitle"),
                message: t("toast.nothingBody"),
            });
        }, AUTOPLAY_MAX_WAIT_MS);
        return () => {
            catchUps.forEach(clearTimeout);
            clearTimeout(giveUp);
        };
    }, [awaitingAutoplayId, refetchHistory, clearAwaitingAutoplay, addToast, t]);

    // Picks recorded, or a DJ decision, for a session the panel is waiting on: fetch the picks, or
    // show that the run failed.
    const newestPickUpdate = latestPickUpdate(events);
    const handledPickUpdateRef = useRef<string | null>(null);
    useEffect(() => {
        if (!newestPickUpdate || handledPickUpdateRef.current === newestPickUpdate.id) return;
        handledPickUpdateRef.current = newestPickUpdate.id;
        const sessionId = newestPickUpdate.sessionId;
        const refinement = refinementRef.current;
        const waiting = sessionId === awaitingAutoplayRef.current || sessionId === refinement?.sessionId;
        if (!waiting) return;
        if (newestPickUpdate.failed) {
            const firstPicksRecorded = refinement?.sessionId === sessionId && refinement.seen.size > 0;
            if (refinement?.sessionId === sessionId) setRefinement(null);
            // A failed refinement leaves the recorded first picks to play.
            if (awaitingAutoplayRef.current === sessionId && !firstPicksRecorded) clearAwaitingAutoplay();
            setRunFailedSessionId(sessionId);
            return;
        }
        void refetchHistory();
        // Runs once per event; the refs hold what it is waiting on.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [newestPickUpdate?.id]);

    // Picks that follow the first ones also arrive by a few backed-off fetches, in case their
    // live event was missed.
    useEffect(() => {
        if (!refiningSessionId) return;
        const timers = REFINEMENT_CATCH_UP_MS.map((delay) => setTimeout(() => void refetchHistory(), delay));
        return () => timers.forEach(clearTimeout);
    }, [refiningSessionId, refetchHistory]);

    // Picks that follow the first ones join the playing DJ set, once.
    useEffect(() => {
        const refinement = refinementRef.current;
        if (!refinement) return;
        if (Date.now() > refinement.until) {
            setRefinement(null);
            return;
        }
        const session = sessions.find((candidate) => candidate.id === refinement.sessionId);
        const set = getDjSet();
        // Not playing yet: the first play takes every recorded pick.
        if (!session || !set || set.sessionId !== refinement.sessionId) return;
        for (const id of set.trackIds) refinement.seen.add(id);
        const fresh = unseenTrackIds(session.licenses.map((license) => license.trackId), refinement.seen);
        if (fresh.length === 0) return;
        setRefinement(null);
        void (async () => {
            const resolved = await resolveDjQueue(fresh, token);
            const live = getDjSet();
            const current = currentPlayer();
            if (resolved.length === 0 || !live || live.sessionId !== refinement.sessionId || !current) return;
            await saveTracksMetadata(resolved, "remote");
            const batch = current.addTracksToQueue(resolved);
            const added = (batch?.added ?? resolved).map((track) => track.catalogTrackId || track.id);
            addDjSetTracks(added, pickNotesFromLicenses(session.licenses));
            current.continueAfterEnd();
        })().catch((error: unknown) => {
            console.warn("AI DJ could not add the refined picks", error);
        });
        // The player is read when the picks resolve, not when they arrive.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sessions, token, setRefinement]);

    // Play the started session's first picks, once.
    useEffect(() => {
        const sessionId = awaitingAutoplayRef.current;
        if (!sessionId) return;
        const session = sessions.find((candidate) => candidate.id === sessionId);
        if (!session || session.licenses.length === 0) return;
        clearAwaitingAutoplay();
        const firstIds = session.mixTrackIds ?? session.licenses.map((license) => license.trackId);
        // What plays first is never added again by the refinement, even once steering removes it.
        if (refinementRef.current?.sessionId === sessionId) {
            for (const id of firstIds) refinementRef.current.seen.add(id);
        }
        void playDjTracks(sessionId, firstIds, pickNotesFromLicenses(session.licenses)).then((queued) => {
            const clock = firstTrackClockRef.current;
            if (queued === 0 || clock?.sessionId !== sessionId) return;
            firstTrackClockRef.current = null;
            // Time to first track: from Start to the first DJ track queued for play.
            void recordProductAnalytics(token, "agent.first_track_played", {
                source: "agent_session_panel",
                subjectType: "agent_session",
                subjectId: sessionId,
                payload: {
                    surface: ANALYTICS_SURFACE,
                    msToFirstTrack: Math.max(0, Math.round(performance.now() - clock.startedAt)),
                    fromStartReply: clock.fromStartReply,
                },
            });
        });
    }, [sessions, playDjTracks, clearAwaitingAutoplay, token]);

    return { awaitingAutoplayId, runFailedSessionId, begin, reset, clearAwaitingAutoplay, dismissRunFailed };
}
