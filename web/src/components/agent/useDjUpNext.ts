"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { resolveDjQueue } from "../../lib/agentDjPlayback";
import { getDjSet, replaceDjSetTracks, setDjSet, useDjSet } from "../../lib/agentDjSet";
import { setDjRefillNotice, useDjRefillNotice } from "../../lib/agentDjRefill";
import { humanPickReason, noMorePicksReason } from "../../lib/agentPickReason";
import { buildUpNext, pickNotesFromResponse, type UpNextItem } from "../../lib/agentUpNext";
import { trackIdsAt, upcomingDjIndices } from "../../lib/agentSessionRequest";
import {
    ApiRequestError,
    getAgentNextPick,
    recordAgentSignal,
    steerAgentSession,
    type AgentNextPickResponse,
    type AgentNextPreferences,
    type AgentRequestCoverage,
    type AgentSessionSteer,
} from "../../lib/api";
import type { LocalTrack } from "../../lib/localLibrary";
import { steerChipLabel } from "../../lib/agentSteer";
import { usePlayer } from "../../lib/playerContext";
import { recordProductAnalytics, type ProductAnalyticsPayload } from "../../lib/productAnalytics";
import type { Translator } from "../../i18n/translator";
import { pickNewIds } from "./AgentDjContinuation";

export type UpNextAction = "skip" | "not_this" | "more_like_this" | "steer";

/** #2772: the steer the session follows, as the card shows it. */
export type DjSteerView = {
    /** The chip's words; null when no steer is in force. */
    label: string | null;
    /** What the last steer did, in one calm line. */
    message: string | null;
    /** The last steer can be undone (its previous Up next is kept). */
    canUndo: boolean;
};

/** Which item an action is working on, so its buttons (and only the busy ones) are disabled. */
export type UpNextBusy = { action: UpNextAction; id: string } | null;

/** The preferences with `steer` replaced (null removes it). */
function withSteer(preferences: AgentNextPreferences, steer: AgentSessionSteer | null): AgentNextPreferences {
    const next = { ...preferences };
    delete next.steer;
    return steer ? { ...next, steer } : next;
}

/** Whether a queued track is by an artist the steer dropped ("no more Fabolous"). */
function isByDroppedArtist(track: LocalTrack | undefined, names: readonly string[] | undefined): boolean {
    if (!track || !names?.length) return false;
    const dropped = new Set(names.map((name) => name.trim().toLowerCase()));
    return [track.artist, track.creditedArtistName].some((name) => !!name && dropped.has(name.trim().toLowerCase()));
}

function failureNotice(error: unknown, t: Translator<"Dj">): string {
    return t(error instanceof ApiRequestError && error.status === 429 ? "upNext.rateLimited" : "upNext.failed");
}

type Options = {
    token: string | null | undefined;
    /** The open DJ session; actions do nothing without one. */
    sessionId: string | null;
    /** The freshest filters the DJ is following (same as a refill uses). */
    buildPreferences: () => AgentNextPreferences;
    /** Analytics surface and the intent label of the session. */
    surface: string;
    intent?: string;
    intentName?: string;
    /** The DJ asked for new picks: let the host refresh coverage and history. */
    onPicks?: (result: AgentNextPickResponse, info: { swap: boolean }) => void;
    /** #2772: the steer in force (held by the host so every pick carries it). */
    steer?: AgentSessionSteer | null;
    /** #2772: the host stores the new steer; null removes it. */
    onSteerChange?: (steer: AgentSessionSteer | null) => void;
    /** How well the latest picks matched the filters; keeps the opening sentence true. */
    coverage?: AgentRequestCoverage | null;
};

type SteerUndo = {
    steer: AgentSessionSteer | null;
    /** The upcoming DJ picks the steer replaced, in queue order. */
    removed: LocalTrack[];
    /** The picks the steer added. */
    added: string[];
};

/**
 * The Now & Up next card's data and actions (#2243). Reads the DJ set and the
 * player queue; every action goes through APIs the DJ already uses:
 * the player's skip, the agent "skip" signal, and the next-pick request.
 */
export function useDjUpNext({
    token,
    sessionId,
    buildPreferences,
    surface,
    intent,
    intentName,
    onPicks,
    steer = null,
    onSteerChange,
    coverage = null,
}: Options) {
    const t = useTranslations("Dj");
    const player = usePlayer();
    const set = useDjSet();
    const refillNotice = useDjRefillNotice(sessionId);
    const playerRef = useRef(player);
    playerRef.current = player;
    const [busy, setBusy] = useState<UpNextBusy>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const busyRef = useRef(false);
    // Tracks the listener rejected in this session; never queued again from a refill.
    const rejectedRef = useRef<Set<string>>(new Set());
    // #2772: the chip's words, the last steer's message, and how to undo it.
    const [steerMessage, setSteerMessage] = useState<string | null>(null);
    const undoRef = useRef<SteerUndo | null>(null);
    const [canUndo, setCanUndo] = useState(false);
    const steerRef = useRef(steer);
    steerRef.current = steer;

    // The opening sentence is about the first batch: keep that batch's coverage,
    // so a later steer or refill cannot change what the sentence claims.
    const [opening, setOpening] = useState<{ sessionId: string | null; coverage: AgentRequestCoverage | null }>({
        sessionId,
        coverage,
    });
    if (opening.sessionId !== sessionId) setOpening({ sessionId, coverage });
    else if (!opening.coverage && coverage) setOpening({ sessionId, coverage });
    const openingCoverage = opening.sessionId === sessionId ? (opening.coverage ?? coverage) : coverage;

    const view = useMemo(
        () => buildUpNext(player.queue, player.currentIndex, sessionId && set?.sessionId === sessionId ? set : null, t, undefined, openingCoverage),
        [player.queue, player.currentIndex, set, sessionId, t, openingCoverage],
    );

    const record = useCallback(
        (action: UpNextAction | "steer_undo" | "steer_clear", trackId: string, extra: ProductAnalyticsPayload = {}) => {
            void recordProductAnalytics(token, "agent.up_next_action", {
                source: "agent_up_next_card",
                subjectType: "agent_session",
                subjectId: sessionId ?? undefined,
                payload: { surface, action, trackId, ...(intent ? { intent } : {}), ...extra },
            });
        },
        [token, sessionId, surface, intent],
    );

    /** Ask the DJ for picks and resolve the ones that are new to the queue. */
    const requestPicks = useCallback(
        async (seedTrackId?: string, steerOverride?: AgentSessionSteer | null, count?: number) => {
            if (!token || !sessionId) return null;
            const base = buildPreferences();
            const preferences: AgentNextPreferences =
                steerOverride === undefined ? base : withSteer(base, steerOverride);
            const result = await getAgentNextPick(token, {
                sessionId,
                preferences: { ...preferences, ...(seedTrackId ? { seedTrackId } : {}) },
                ...(count ? { count } : {}),
            });
            // A swap brings one track, so it says nothing about how well the batch matched.
            onPicks?.(result, { swap: count !== undefined });
            if (result.status !== "ok") return { result, tracks: [] as Awaited<ReturnType<typeof resolveDjQueue>>, unloaded: false };
            const ids = pickNewIds(
                [result.track?.id, ...(result.tracks ?? []).map((pick) => pick.trackId)],
                playerRef.current.queue,
            ).filter((id) => !rejectedRef.current.has(id));
            const tracks = ids.length > 0 ? await resolveDjQueue(ids, token) : [];
            return { result, tracks, unloaded: ids.length > 0 && tracks.length === 0 };
        },
        [token, sessionId, buildPreferences, onPicks],
    );

    /**
     * The DJ added picks to the queue from a next-pick response. Same event, same
     * payload and same "accepted pick" meaning (status ok + trackId) as the retired
     * Next AI Pick button, so DJ impressions and ranker-variant metrics stay comparable.
     */
    const recordNextPick = useCallback(
        (result: AgentNextPickResponse) => {
            // New picks arrived, so an earlier refill problem is over.
            setDjRefillNotice(null);
            void recordProductAnalytics(token, "agent.next_pick_requested", {
                source: "agent_next_pick_card",
                subjectType: "agent_session",
                subjectId: sessionId ?? undefined,
                payload: {
                    surface,
                    intent,
                    intentName,
                    status: result.status,
                    trackId: result.track?.id,
                    runtimeStatus: result.runtimeStatus,
                    score: result.score,
                    // #2005: variant labels so DJ picks are counted per ranker variant.
                    ...(result.rankerVariant ? { rankerVariant: result.rankerVariant } : {}),
                    ...(result.experimentKey ? { experimentKey: result.experimentKey } : {}),
                },
            });
        },
        [token, sessionId, surface, intent, intentName],
    );

    const run = useCallback(
        async (action: UpNextAction, id: string, work: () => Promise<void>) => {
            if (busyRef.current) return;
            busyRef.current = true;
            setBusy({ action, id });
            setNotice(null);
            // What the last steer did is old news once the listener acts again.
            if (action !== "steer") setSteerMessage(null);
            try {
                await work();
            } catch (error) {
                setNotice(failureNotice(error, t));
            } finally {
                busyRef.current = false;
                setBusy(null);
            }
        },
        [t],
    );

    /** Skip the playing track (the player records its own skip). */
    const skip = useCallback(async () => {
        const now = view.now;
        if (!now) return;
        await run("skip", now.id, async () => {
            playerRef.current.nextTrack();
            record("skip", now.id);
        });
    }, [view.now, run, record]);

    /**
     * "Not this": write the DJ's existing skip signal, drop the track from the
     * queue (or move past it when it is playing) and ask the DJ for one track to
     * take its place, so the queue keeps its length.
     */
    const notThis = useCallback(
        async (item: UpNextItem) => {
            if (!token || !sessionId) return;
            await run("not_this", item.id, async () => {
                rejectedRef.current.add(item.id);
                let signalError: unknown = null;
                try {
                    await recordAgentSignal(token, {
                        trackId: item.id,
                        action: "skip",
                        sessionId,
                        metadata: { source: "ai_dj_up_next", agentSessionId: sessionId },
                    });
                } catch (error) {
                    signalError = error;
                }
                const current = playerRef.current;
                const isPlaying = view.now?.id === item.id;
                // The track after the rejected one marks its place in the queue.
                let followingId: string | null = null;
                if (isPlaying) {
                    current.nextTrack();
                } else {
                    const index = current.queue.findIndex(
                        (track, i) => i > current.currentIndex && (track.catalogTrackId || track.id) === item.id,
                    );
                    if (index >= 0) {
                        followingId = current.queue[index + 1]?.id ?? null;
                        current.removeFromQueue(index);
                    }
                    replaceDjSetTracks([item.id], []);
                }
                record("not_this", item.id);
                const picked = await requestPicks(undefined, undefined, 1);
                const live = getDjSet();
                if (picked && live?.sessionId === sessionId && picked.tracks.length > 0) {
                    const replacement = picked.tracks.slice(0, 1);
                    const latest = playerRef.current;
                    const gap = followingId ? latest.queue.findIndex((track) => track.id === followingId) : -1;
                    const batch =
                        gap > latest.currentIndex
                            ? latest.insertTracksAt(replacement, gap)
                            : latest.addTracksToQueue(replacement);
                    const added = (batch?.added ?? replacement).map((track) => track.catalogTrackId || track.id);
                    replaceDjSetTracks([], added, pickNotesFromResponse(picked.result));
                    latest.continueAfterEnd();
                    recordNextPick(picked.result);
                } else if (picked?.unloaded) {
                    // The DJ had a pick, but it could not be loaded.
                    setNotice(t("upNext.failed"));
                } else if (picked && picked.result.status !== "ok" && picked.result.status !== "session_inactive") {
                    setNotice(noMorePicksReason(picked.result.status, picked.result.reason, undefined, t));
                }
                if (signalError) setNotice(failureNotice(signalError, t));
            });
        },
        [token, sessionId, view.now, run, record, requestPicks, recordNextPick, t],
    );

    /** "More like this": seed the next picks with this track and swap them in for the upcoming ones. */
    const moreLikeThis = useCallback(
        async (item: UpNextItem) => {
            if (!token || !sessionId) return;
            await run("more_like_this", item.id, async () => {
                const picked = await requestPicks(item.id);
                const live = getDjSet();
                if (!picked || !live || live.sessionId !== sessionId) return;
                if (picked.result.status === "session_inactive") return;
                if (picked.tracks.length === 0) {
                    setNotice(
                        picked.result.status === "ok"
                            ? t("upNext.nothingCloser")
                            : humanPickReason(picked.result.status, picked.result.reason, undefined, t),
                    );
                    record("more_like_this", item.id, { added: 0 });
                    return;
                }
                const current = playerRef.current;
                // Keep the seed where it is; swap the other not-yet-played DJ picks for its neighbours.
                const indices = upcomingDjIndices(current.queue, current.currentIndex, live.trackIds).filter(
                    (index) => (current.queue[index].catalogTrackId || current.queue[index].id) !== item.id,
                );
                const removed = trackIdsAt(current.queue, indices);
                for (const index of indices) current.removeFromQueue(index);
                const batch = current.addTracksToQueue(picked.tracks);
                const added = (batch?.added ?? picked.tracks).map((track) => track.catalogTrackId || track.id);
                replaceDjSetTracks(Array.from(removed), added, pickNotesFromResponse(picked.result));
                current.continueAfterEnd();
                recordNextPick(picked.result);
                record("more_like_this", item.id, { added: added.length });
            });
        },
        [token, sessionId, run, requestPicks, record, recordNextPick, t],
    );

    /** Keep the live set's preferences in step with the steer, so refills follow it. */
    const storeSteer = useCallback(
        (next: AgentSessionSteer | null) => {
            const live = getDjSet();
            if (live && live.sessionId === sessionId) {
                setDjSet({ ...live, preferences: withSteer(live.preferences, next) });
            }
            onSteerChange?.(next);
        },
        [sessionId, onSteerChange],
    );

    /**
     * "Steer the DJ" (#2772): read the sentence relative to the track playing now,
     * ask for picks that follow the steer, and swap them in for the upcoming DJ
     * picks. When nothing fits, Up next and the steer in force stay as they were.
     * The sentence goes to the steer route only; it is never recorded.
     */
    const steerWith = useCallback(
        async (text: string) => {
            const sentence = text.trim();
            if (!token || !sessionId || !sentence) return;
            await run("steer", "steer", async () => {
                setSteerMessage(null);
                const response = await steerAgentSession(token, {
                    sessionId,
                    text: sentence,
                    currentTrackId: view.now?.id,
                    steer: steerRef.current,
                });
                if (response.status === "session_inactive") return;
                const notes = (response.notes ?? []).join(" ");
                if (response.status !== "ok" || !response.steer) {
                    setSteerMessage(notes || t("steer.notUnderstood"));
                    record("steer", view.now?.id ?? "", { added: 0, steerKinds: [], steerStatus: response.status });
                    return;
                }
                const picked = await requestPicks(undefined, response.steer);
                const live = getDjSet();
                if (!picked || !live || live.sessionId !== sessionId) return;
                if (picked.result.status === "session_inactive") return;
                const kinds = response.kinds ?? response.steer.kinds;
                if (picked.tracks.length === 0) {
                    // "No more Fabolous" with nothing new to add (a small catalog): the
                    // artist's upcoming picks still leave, and refills follow the steer.
                    const current = playerRef.current;
                    const dropped = upcomingDjIndices(current.queue, current.currentIndex, live.trackIds).filter((index) =>
                        isByDroppedArtist(current.queue[index], response.steer?.excludeArtistNames),
                    );
                    if (dropped.length > 0) {
                        const removedTracks = [...dropped].reverse().map((index) => current.queue[index]);
                        const removed = trackIdsAt(current.queue, dropped);
                        for (const index of dropped) current.removeFromQueue(index);
                        replaceDjSetTracks(Array.from(removed), []);
                        undoRef.current = { steer: steerRef.current, removed: removedTracks, added: [] };
                        setCanUndo(true);
                        storeSteer(response.steer);
                        setSteerMessage([t("steer.removedOnly", { count: dropped.length }), notes].filter(Boolean).join(" "));
                        record("steer", view.now?.id ?? "", { added: 0, removed: dropped.length, steerKinds: kinds, steerStatus: "removed_only" });
                        return;
                    }
                    setSteerMessage([t("steer.nothingFits"), notes].filter(Boolean).join(" "));
                    record("steer", view.now?.id ?? "", { added: 0, steerKinds: kinds, steerStatus: "nothing_fits" });
                    return;
                }
                const current = playerRef.current;
                const indices = upcomingDjIndices(current.queue, current.currentIndex, live.trackIds);
                const removedTracks = [...indices].reverse().map((index) => current.queue[index]);
                const removed = trackIdsAt(current.queue, indices);
                for (const index of indices) current.removeFromQueue(index);
                const batch = current.addTracksToQueue(picked.tracks);
                const added = (batch?.added ?? picked.tracks).map((track) => track.catalogTrackId || track.id);
                replaceDjSetTracks(Array.from(removed), added, pickNotesFromResponse(picked.result));
                current.continueAfterEnd();
                undoRef.current = { steer: steerRef.current, removed: removedTracks, added };
                setCanUndo(true);
                storeSteer(response.steer);
                const changed = added.filter((id) => !removed.has(id)).length;
                setSteerMessage(
                    [t("steer.newPicks", { count: changed }), notes].filter(Boolean).join(" "),
                );
                recordNextPick(picked.result);
                record("steer", view.now?.id ?? "", { added: added.length, changed, steerKinds: kinds, steerStatus: "ok" });
            });
        },
        [token, sessionId, run, view.now, requestPicks, record, recordNextPick, storeSteer, t],
    );

    /** Undo the last steer: its picks leave, the Up next it replaced comes back, and so does the earlier steer. */
    const undoSteer = useCallback(() => {
        const undo = undoRef.current;
        if (!undo || busyRef.current) return;
        const current = playerRef.current;
        const added = new Set(undo.added);
        // A pick that already started stays in the set, or the DJ would stop after it.
        const taken: string[] = [];
        for (let index = current.queue.length - 1; index > current.currentIndex; index -= 1) {
            const track = current.queue[index];
            const id = track.catalogTrackId || track.id;
            if (!added.has(id)) continue;
            current.removeFromQueue(index);
            taken.push(id);
        }
        const batch = undo.removed.length > 0 ? current.addTracksToQueue(undo.removed) : null;
        const restored = (batch?.added ?? undo.removed).map((track) => track.catalogTrackId || track.id);
        replaceDjSetTracks(taken, restored);
        storeSteer(undo.steer);
        undoRef.current = null;
        setCanUndo(false);
        setSteerMessage(t("steer.undone"));
        record("steer_undo", view.now?.id ?? "");
    }, [storeSteer, record, view.now, t]);

    /** Remove the steer chip: later picks follow the session's own filters again. */
    const clearSteer = useCallback(() => {
        storeSteer(null);
        undoRef.current = null;
        setCanUndo(false);
        setSteerMessage(t("steer.cleared"));
        record("steer_clear", view.now?.id ?? "");
    }, [storeSteer, record, view.now, t]);

    const steerView: DjSteerView = {
        label: steerChipLabel(steer, t),
        message: steerMessage,
        canUndo,
    };

    return {
        view,
        busy,
        notice: notice ?? refillNotice,
        dismissNotice: () => setNotice(null),
        skip,
        notThis,
        moreLikeThis,
        steer: steerView,
        steerWith,
        undoSteer,
        clearSteer,
    };
}
