"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { offerFeedbackMoment } from "../../lib/feedback";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import { useAgentConfig } from "../../hooks/useAgentConfig";
import { useAgentEvents } from "../../hooks/useAgentEvents";
import { replayPlanFor, resumePlanFrom, type ResumePlan } from "./djResume";
import { startOutcome } from "./djFirstTrack";
import { planSessionStart, starterRowOf } from "./djSessionStart";
import { initialSetup, reduceSetup, type SetupAction, type SetupState } from "./djSetup";
import { useAgentHistory } from "../../hooks/useAgentHistory";
import { useDiscoveryJournal } from "../../hooks/useDiscoveryJournal";
import {
    applyTasteEdits,
    getAgentMixCoverage,
    getAgentNextPick,
    parseAgentSessionRequest,
    type AgentDiscoveryLevel,
    type AgentMixCoverage,
    type AgentMyMixPreferences,
    type AgentNextPreferences,
    type AgentRequestCoverage,
    type AgentSessionEnergy,
    type AgentSessionRequest,
    type AgentSessionSteer,
} from "../../lib/api";
import {
    buildMyMixTasteEdits,
    createMyMixPreferences,
} from "../../lib/agentMyMix";
import { withRightNowContext } from "../../lib/agentRightNow";
import { resolveDjQueue } from "../../lib/agentDjPlayback";
import { getDjSet, setDjSet, useDjSet, type DjPickNote } from "../../lib/agentDjSet";
import {
    hasFilters,
    NEW_ARTISTS_CHIP_KEY,
    SEED_CHIP_KEY,
    trackIdsAt,
    upcomingDjIndices,
} from "../../lib/agentSessionRequest";
import { dismissFirstSessionTip, isFirstSessionTipDismissed } from "../../lib/agentFirstSessionTip";
import { DJ_SEED_EVENT, takeDjSeed } from "../../lib/djSeed";
import { AI_DJ_STARTER_PARAM, starterIntentFrom } from "../../lib/aiDjRoute";
import { saveTracksMetadata } from "../../lib/localLibrary";
import { usePlayer } from "../../lib/playerContext";
import { recordProductAnalytics } from "../../lib/productAnalytics";
import { latestResonantItem, sonicRadarSessionLine } from "../../lib/sonicRadarSummary";
import { useToast } from "../ui/Toast";
import AgentHistoryCard from "./AgentHistoryCard";
import { presetText } from "../../lib/djPresetLabels";
import { humanPickReason } from "../../lib/agentPickReason";
import AgentUpNextCard from "./AgentUpNextCard";
import { useDjUpNext } from "./useDjUpNext";
import { takeDjHandoff } from "../../lib/askDjHandoff";
import { useDjPanelData } from "./useDjPanelData";
import { reduceSessionFlow, sessionPhase, type SessionFlowEvent, type SessionOperation } from "./djSessionFlow";
import { pickNotesFromResponse } from "../../lib/agentUpNext";
import AgentSessionPrompt from "./AgentSessionPrompt";
import { SESSION_PRESETS, newArtistsPresetFor, type SessionPreset } from "./sessionPresetData";
import { buildPickPreferences, buildSessionPreferences, offersFillSimilarFor, toIntentPreferences } from "./sessionPreferences";
import DjFirstVisit from "./DjFirstVisit";
import DjNameOffer from "./DjNameOffer";
import { DEFAULT_DJ, isUnnamedDj } from "./djDefaults";
import AgentCommandBar from "./AgentCommandBar";
import AgentEventsDebug from "./AgentEventsDebug";
import { ANALYTICS_SURFACE, useDjFirstPicks } from "./useDjFirstPicks";
import { AgentRunFailedNotice, AgentSessionRadarLine } from "./AgentSessionAside";


/** Wait this long after the last keystroke before reading the sentence. */
const PARSE_DEBOUNCE_MS = 600;
/** Wait this long after the last chip edit before re-planning, so rapid removals re-plan once. */
const REPLAN_DEBOUNCE_MS = 800;

/** `.aid-page` was a full-page canvas; inside the AI DJ page it must not claim a viewport. */
const EMBEDDED_STYLE: CSSProperties = { minHeight: 0, padding: 0, background: "transparent" };

type Props = {
    /**
     * Bumped by the host whenever a session is started outside this panel
     * (e.g. from the Home tuner) so the panel refetches config and history
     * without a page reload. 0/undefined means "no external change yet".
     */
    refreshKey?: number;
};

/**
 * Start/stop and follow an AI DJ session: command bar, intent presets, live
 * status/activity/next pick, and session history. DJ preferences (name,
 * vibes) live in Settings → AI DJ; ERC-8004 identity is frozen (ADR-TE-6)
 * and intentionally not surfaced here.
 */
/** What the starter auto-start effect does this render (#2748). */
export function starterAutoStartStep(input: {
    requested: boolean;
    isLoading: boolean;
    hasConfig: boolean;
    isActive: boolean;
    isBusy: boolean;
}): "idle" | "wait" | "drop" | "start" {
    if (!input.requested || input.isLoading) return "idle";
    if (!input.hasConfig || input.isActive) return "drop";
    if (input.isBusy) return "wait";
    return "start";
}

/**
 * A `/dj?starter=` link starts the session only when the listener already interacted with this
 * document, that is they followed it inside the app. Browsers without the API only choose it.
 */
export function starterLinkMayStart(nav: { userActivation?: { hasBeenActive?: boolean } } | undefined): boolean {
    return nav?.userActivation?.hasBeenActive === true;
}

export default function AgentSessionPanel({ refreshKey }: Props) {
    const { token } = useAuth();
    const t = useTranslations("Dj");
    const tFirst = useTranslations("DjFirstVisit");
    const { config, isLoading, loadFailed, createConfig, updateConfig, startSession, stopSession, refetch: refetchConfig } =
        useAgentConfig({ fromPage: true });
    const events = useAgentEvents();
    const { sessions, summary: historySummary, isLoading: historyLoading, refetch: refetchHistory } = useAgentHistory({
        fromPage: true,
    });
    // Lifetime counts come from the summary; `sessions` is only the most recent window.
    const lifetime = historySummary ?? {
        sessionCount: sessions.length,
        sessionsWithTracks: sessions.filter((s) => s.licenses.length > 0).length,
        trackCount: sessions.reduce((sum, s) => sum + s.licenses.length, 0),
    };
    const { journal, isLoading: journalLoading } = useDiscoveryJournal({ fromPage: true });
    const liveDjSet = useDjSet();
    const radarLine = sonicRadarSessionLine(journal, liveDjSet?.trackIds);
    const { addToast } = useToast();
    const player = usePlayer();
    const { playQueue } = player;
    // The first session (#3028): what was tapped while its default DJ is being created.
    const [firstStart, setFirstStart] = useState<string | null>(null);
    // No DJ yet, known for sure: a failed read must never create one over an existing DJ.
    const isFirstVisit = !isLoading && !config && !loadFailed;
    const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
    // What this session is for: the sentence, chips, starter, seed, My Mix and Fine-tune, changed
    // only through `reduceSetup` (#2752). A live set's own Fill and Discovery are picked up again
    // after a reload.
    const [setup, setSetup] = useState<SetupState>(() => {
        const stored = getDjSet()?.preferences;
        return initialSetup({ fillSimilar: stored?.fillSimilar === true, discovery: discoveryLevelOf(stored?.discovery) });
    });
    const {
        text,
        parsedSentence,
        artists,
        seed,
        request,
        unparsed,
        ignored,
        isParsing,
        parseError,
        activePreset,
        myMix: myMixPreferences,
        rightNowSelected,
        newArtistsOnly,
        fillSimilar,
        discovery,
    } = setup;
    // The button that queued the seed says "Start a DJ session", so a seed that arrives while no
    // session is live starts one as soon as the DJ is loaded. A live session follows it instead.
    // State, not a ref, so it is read in the same render as the seed it belongs to.
    const [seedAutoStart, setSeedAutoStart] = useState(false);
    // A starter tapped while no session is live starts one (#2748): one tap from the starter to music.
    const [starterAutoStart, setStarterAutoStart] = useState(false);
    // The first-session tip (#2327): hidden until the browser's storage has been read.
    const [tipDismissed, setTipDismissed] = useState(true);
    const [myMixCoverage, setMyMixCoverage] = useState<AgentMixCoverage | null>(null);
    const [isSavingMyMix, setIsSavingMyMix] = useState(false);
    const [myMixSaveMessage, setMyMixSaveMessage] = useState<string | null>(null);
    // Optimistic "include explicit tracks" value while the save is in flight (#2088).
    const [explicitPending, setExplicitPending] = useState<boolean | null>(null);
    const [explicitError, setExplicitError] = useState<string | null>(null);
    // One state flow for the panel (#2752): what it is doing to the session right now.
    const [flowOperation, setFlowOperation] = useState<SessionOperation>("none");
    const dispatchFlow = (event: SessionFlowEvent) =>
        setFlowOperation((operation) => reduceSessionFlow(operation, event));
    const phase = sessionPhase(flowOperation, config?.isActive);
    const isStarting = phase === "starting";
    const isReplanning = phase === "replanning";
    const isStopping = phase === "stopping";
    // Coverage from the latest pick this panel requested (the live event stream may carry a newer one).
    const [pickCoverage, setPickCoverage] = useState<{ coverage: AgentRequestCoverage | null; at: number } | null>(null);
    const parseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const parseSeqRef = useRef(0);
    const replanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const replanSeqRef = useRef(0);
    const myMixPreferencesRef = useRef<AgentMyMixPreferences | null>(null);
    const myMixEditVersionRef = useRef(0);
    const myMixWasSelectedRef = useRef(false);
    const initialMixCoverageVersionRef = useRef<number | null>(null);
    // The newest render's values, for timers that fire after later renders.
    const latestRef = useRef<{ replan: () => Promise<void>; player: typeof player } | null>(null);

    // The catalog data the setup reads: My Mix lanes and vocabulary, Right now, and Sounds (#2752).
    const { myMixLanes, myMixLanesStatus, myMixVocabulary, rightNow, sounds, starterPresets, soundCounts } =
        useDjPanelData(token, explicitPending ?? config?.allowExplicit);

    myMixPreferencesRef.current = myMixPreferences;
    const setupRef = useRef(setup);
    setupRef.current = setup;

    // "Fill with similar sounds" only does something when the request constrains the
    // catalog (#2316), so the switch is offered only then: no dead control.
    const offersFillSimilar = offersFillSimilarFor({ myMix: Boolean(myMixPreferences), request, artists, seed });

    // The "Right now" starter stands for the session only while nothing else steers it:
    // any starter, sentence, chip, seed or My Mix replaces it.
    const rightNowActive =
        rightNowSelected &&
        rightNow !== null &&
        !myMixPreferences &&
        !activePreset &&
        !hasFilters(request) &&
        artists.length === 0 &&
        seed === null &&
        parsedSentence === null &&
        text.trim().length === 0;

    // For you (#2249): "More like <the track that last resonated>" and "New artists in <your top
    // family>". Each is offered only while its data exists, so no starter is a dead end.
    const latestResonant = useMemo(() => latestResonantItem(journal), [journal]);
    const newArtistsPreset = useMemo(
        () => (sounds ? newArtistsPresetFor(sounds.topFamilyId, sounds.families, sounds.minTracks) : null),
        [sounds],
    );

    const invalidateMyMixCoverage = () => {
        myMixEditVersionRef.current += 1;
        replanSeqRef.current += 1;
        dispatchFlow({ type: "replan_settled" });
        setMyMixCoverage(null);
    };

    const refreshMyMixCoverage = useCallback(async (sessionId: string) => {
        if (!token || !myMixPreferencesRef.current) return;
        const version = myMixEditVersionRef.current;
        try {
            const result = await getAgentMixCoverage(token, sessionId);
            if (version === myMixEditVersionRef.current && myMixPreferencesRef.current) {
                setMyMixCoverage(result.mixCoverage ?? null);
            }
        } catch {
            // Coverage is an optional explanation; playback remains available if it cannot load.
        }
    }, [token]);



    // The tip's dismissal is read from this browser after mount (server and client render the same first).
    useEffect(() => {
        setTipDismissed(isFirstSessionTipDismissed());
    }, []);




    // #2772: the steer in force for one live session ("Slower, no drill"). It rides on every pick
    // while its chip is shown; the server never remembers it. Restored from the DJ set after a reload.
    const [steerState, setSteerState] = useState<{ sessionId: string; steer: AgentSessionSteer } | null>(null);
    useEffect(() => {
        const set = getDjSet();
        if (set?.preferences.steer) setSteerState({ sessionId: set.sessionId, steer: set.preferences.steer });
    }, []);

    /** The preferences a next-pick request carries; also what the continuation reuses to keep the set going. */
    const buildNextPickPreferences = useCallback((): AgentNextPreferences => {
        // Read at call time: the ref is set below, before any pick is requested.
        const steer = steerState && steerState.sessionId === openSessionIdRef.current ? steerState.steer : undefined;
        const withSteer = (preferences: AgentNextPreferences): AgentNextPreferences =>
            steer ? { ...preferences, steer } : preferences;
        // Discovery applies to My Mix too; a pick states it either way (the server keeps the last value).
        if (myMixPreferences) return withSteer({ myMix: myMixPreferences, discovery });
        const regularPreferences = buildPickPreferences({
            activePreset,
            request,
            savedVibes: config?.vibes,
            sentence: parsedSentence,
            artists,
            seed,
            fillSimilar,
            newArtists: newArtistsOnly,
            discovery,
        });
        // A pick with no filters of its own carries the coarse time-of-day bucket (#2245).
        const preferences = withRightNowContext(regularPreferences) ?? regularPreferences;
        return withSteer(myMixWasSelectedRef.current
            ? { ...preferences, myMix: null }
            : preferences);
    }, [steerState, myMixPreferences, activePreset, request, config?.vibes, parsedSentence, artists, seed, fillSimilar, newArtistsOnly, discovery]);

    /** Put the DJ's picks in the player. Returns how many tracks were queued. */
    const playDjTracks = useCallback(
        async (sessionId: string, trackIds: string[], notes?: Record<string, DjPickNote>): Promise<number> => {
            try {
                const queue = await resolveDjQueue(trackIds, token);
                if (queue.length === 0) return 0;
                await saveTracksMetadata(queue, "remote");
                const previousSet = getDjSet();
                // Let the DJ keep adding picks as this queue runs out (AgentDjContinuation).
                setDjSet({
                    sessionId,
                    preferences: buildNextPickPreferences(),
                    trackIds: queue.map((track) => track.catalogTrackId || track.id),
                    ...(notes && Object.keys(notes).length > 0 ? { picks: notes } : {}),
                });
                const installedSet = getDjSet();
                try {
                    // Starts must already carry the DJ session's provenance.
                    await playQueue(queue, 0);
                } catch (error) {
                    // Preserve a newer set if another action replaced this one.
                    if (getDjSet() === installedSet) setDjSet(previousSet);
                    throw error;
                }
                return queue.length;
            } catch (error) {
                addToast({
                    type: "error",
                    title: t("toast.playFailedTitle"),
                    message: error instanceof Error ? error.message : t("toast.playFailedBody"),
                });
                return 0;
            }
        },
        [token, playQueue, addToast, buildNextPickPreferences, t],
    );

    // A just-started session's first picks, the picks that follow them, and a failed run (#2749).
    const firstPicks = useDjFirstPicks({
        token,
        sessions,
        events,
        refetchHistory,
        playDjTracks,
        currentPlayer: () => latestRef.current?.player ?? null,
        whileWaiting: (sessionId) => {
            // My Mix coverage for the first picks, unless the mix was edited since the start.
            const startVersion = initialMixCoverageVersionRef.current;
            return () => {
                if (startVersion !== null && startVersion === myMixEditVersionRef.current && myMixPreferencesRef.current) {
                    void refreshMyMixCoverage(sessionId);
                }
            };
        },
    });
    const { clearAwaitingAutoplay } = firstPicks;

    const openSessionId = useMemo(() => {
        return activeSessionId ?? sessions.find((session) => !session.endedAt)?.id ?? null;
    }, [activeSessionId, sessions]);
    const openSessionIdRef = useRef(openSessionId);
    openSessionIdRef.current = openSessionId;
    // A steer belongs to one live session (#2772): another session starts unsteered.
    useEffect(() => {
        if (openSessionId && steerState && steerState.sessionId !== openSessionId) setSteerState(null);
    }, [openSessionId, steerState]);

    // Now & Up next: the playing DJ track, the next picks, and the actions that steer them (#2243).
    const upNext = useDjUpNext({
        token,
        sessionId: config?.isActive ? openSessionId : null,
        buildPreferences: buildNextPickPreferences,
        surface: ANALYTICS_SURFACE,
        intent: activePreset?.intent,
        intentName: activePreset?.name,
        onPicks: (result, { swap }) => {
            if (!swap) {
                setPickCoverage({ coverage: result.requestCoverage ?? null, at: Date.now() });
                if (myMixPreferences) setMyMixCoverage(result.mixCoverage ?? null);
            }
            void refetchHistory();
        },
        steer: steerState && steerState.sessionId === openSessionId ? steerState.steer : null,
        onSteerChange: (next) =>
            setSteerState(next && openSessionId ? { sessionId: openSessionId, steer: next } : null),
    });

    // How well the latest picks matched the filters: the newest of this panel's own
    // pick response and the event stream's newest decision for the open session.
    const coverage = useMemo((): AgentRequestCoverage | null => {
        const event = openSessionId
            ? events.find(
                  (candidate) =>
                      candidate.type === "agent.decision_made" &&
                      candidate.sessionId === openSessionId &&
                      candidate.coverage,
              )
            : undefined;
        const eventAt = event ? Date.parse(event.timestamp) : Number.NaN;
        if (event?.coverage && (!pickCoverage || (!Number.isNaN(eventAt) && eventAt > pickCoverage.at))) {
            return event.coverage;
        }
        return pickCoverage?.coverage ?? null;
    }, [events, openSessionId, pickCoverage]);

    /**
     * Re-plan the DJ's upcoming picks after the filters changed: ask for picks that
     * follow them, then swap them in for the not-yet-played DJ picks in the player.
     * Tracks already played, the one playing, and tracks the listener queued stay.
     *
     * With no DJ set in the player (nothing from this session is playing), an edit
     * does nothing by itself; the explicit "Update session" (`playIfIdle`) asks the
     * DJ for picks that follow the filters and starts playing them, which is also
     * the way back when the first picks could not play.
     */
    const replanUpcoming = async ({ playIfIdle = false }: { playIfIdle?: boolean } = {}) => {
        if (!token || !openSessionId || !config?.isActive || isStopping) return;
        const set = getDjSet();
        const idle = !set || set.sessionId !== openSessionId;
        if (idle && !playIfIdle) return;
        const preferences = buildNextPickPreferences();
        const sequence = ++replanSeqRef.current;
        const isCurrent = () => sequence === replanSeqRef.current;
        dispatchFlow({ type: "replan" });
        try {
            const result = await getAgentNextPick(token, { sessionId: openSessionId, preferences });
            if (!isCurrent()) return;
            setPickCoverage({ coverage: result.requestCoverage ?? null, at: Date.now() });
            if (myMixPreferences) setMyMixCoverage(result.mixCoverage ?? null);
            if (result.status !== "ok" || !result.track) {
                const live = getDjSet();
                if (live?.sessionId === openSessionId) {
                    setDjSet({ ...live, preferences });
                }
                addToast({
                    type: "info",
                    title: t("toast.noNewTitle"),
                    message: idle
                        ? humanPickReason(result.status, result.reason, myMixPreferences ? result.mixCoverage ?? null : null, t)
                        : t("toast.noNewBody"),
                });
                return;
            }
            const ids = Array.from(
                new Set([result.track.id, ...(result.tracks ?? []).map((pick) => pick.trackId)]),
            );
            if (idle) {
                // Nothing of this session is playing: these picks start the set.
                clearAwaitingAutoplay();
                await playDjTracks(openSessionId, ids, pickNotesFromResponse(result));
                void refetchHistory();
                return;
            }
            const resolved = await resolveDjQueue(ids, token);
            if (!isCurrent()) return;
            if (resolved.length === 0) {
                addToast({
                    type: "info",
                    title: t("toast.noNewTitle"),
                    message: t("toast.noNewBody"),
                });
                return;
            }
            await saveTracksMetadata(resolved, "remote");
            const live = getDjSet();
            const current = latestRef.current?.player;
            if (!isCurrent() || !live || live.sessionId !== openSessionId || !current) return;
            // Swap synchronously so the continuation never sees a half-emptied queue.
            const indices = upcomingDjIndices(current.queue, current.currentIndex, live.trackIds);
            const removedIds = trackIdsAt(current.queue, indices);
            for (const index of indices) current.removeFromQueue(index);
            const batch = current.addTracksToQueue(resolved);
            const addedIds = (batch?.added ?? resolved).map((track) => track.catalogTrackId || track.id);
            setDjSet({
                sessionId: openSessionId,
                preferences,
                trackIds: [...live.trackIds.filter((id) => !removedIds.has(id)), ...addedIds],
                picks: { ...(live.picks ?? {}), ...pickNotesFromResponse(result) },
            });
            current.continueAfterEnd();
            // The server recorded the new picks on the session; show them in Session History.
            void refetchHistory();
            addToast({
                type: "success",
                title: t("toast.updatedTitle"),
                message: t("toast.updatedBody"),
            });
        } catch (error) {
            if (!isCurrent()) return;
            addToast({
                type: "error",
                title: t("toast.updateFailedTitle"),
                message: error instanceof Error ? error.message : t("toast.updateFailedBody"),
            });
        } finally {
            if (isCurrent()) dispatchFlow({ type: "replan_settled" });
        }
    };

    // A "Start a DJ session from this" button queued a seed (#2244): take it on arrival and
    // whenever another one is queued while the AI DJ page is already open. A live set follows it too.
    useEffect(() => {
        const adopt = () => {
            const queued = takeDjSeed();
            if (!queued) return;
            changeSetup({ type: "seed_arrived", seed: queued });
            setSeedAutoStart(true);
            scheduleReplan();
        };
        adopt();
        if (typeof window === "undefined") return;
        window.addEventListener(DJ_SEED_EVENT, adopt);
        return () => window.removeEventListener(DJ_SEED_EVENT, adopt);
    }, [config?.id]);

    // A link asked for one starter (`/dj?starter=<intent>`, from the Home card, #2746): choose it
    // once the DJ has loaded and no session is live, then drop the parameter so a reload does not
    // choose it again. Followed from inside the app, it starts the session like a tapped starter (#2748).
    const starterLinkHandledRef = useRef(false);
    useEffect(() => {
        if (starterLinkHandledRef.current || typeof window === "undefined") return;
        if (!config && !isFirstVisit) return;
        starterLinkHandledRef.current = true;
        const intent = starterIntentFrom(window.location.search);
        if (!intent) return;
        const url = new URL(window.location.href);
        url.searchParams.delete(AI_DJ_STARTER_PARAM);
        window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
        if (config?.isActive) return;
        const preset = SESSION_PRESETS.find((candidate) => candidate.intent === intent);
        if (!preset) return;
        if (!config) {
            // First visit: the same rule. A link from outside leaves the moments open to choose.
            if (starterLinkMayStart(typeof navigator === "undefined" ? undefined : navigator)) handleFirstPreset(preset);
            return;
        }
        handleSelectPreset(preset);
        // Only a link followed inside the app starts the session (the listener tapped a starter on
        // Home). A fresh page load from an email, another site or a bookmark only chooses it.
        if (!starterLinkMayStart(typeof navigator === "undefined" ? undefined : navigator)) setStarterAutoStart(false);
        // Runs once, when the config (or its absence) is first known; it reads that render's state.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [config, isFirstVisit]);

    // Start the session a tapped starter asked for (#2748), once its filters are in the prompt. A
    // debounced re-plan from the tap is dropped: the start itself carries the starter. The flag is
    // cleared first, so it starts at most once.
    useEffect(() => {
        const step = starterAutoStartStep({
            requested: starterAutoStart,
            isLoading,
            hasConfig: Boolean(config),
            isActive: Boolean(config?.isActive),
            isBusy: isParsing || isStarting || isReplanning,
        });
        if (step === "idle" || step === "wait") return;
        setStarterAutoStart(false);
        if (step === "drop") return;
        if (replanTimerRef.current) clearTimeout(replanTimerRef.current);
        replanTimerRef.current = null;
        handleToggle().catch((error: unknown) => {
            addToast({
                type: "error",
                title: t("toast.startFailedTitle"),
                message: error instanceof Error ? error.message : t("toast.startFailedBody"),
            });
        });
        // handleToggle is rebuilt every render and reads that render's state; these are what gate it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [starterAutoStart, isLoading, config, isParsing, isStarting, isReplanning]);

    // Timers fire after later renders: keep the newest closure and player reachable.
    useEffect(() => {
        latestRef.current = { replan: replanUpcoming, player };
    });

    // Drop pending timers on unmount.
    useEffect(() => {
        return () => {
            if (parseTimerRef.current) clearTimeout(parseTimerRef.current);
            if (replanTimerRef.current) clearTimeout(replanTimerRef.current);
            parseSeqRef.current += 1;
            replanSeqRef.current += 1;
        };
    }, []);

    /** Re-plan once the listener stops editing; a no-op unless a DJ set is live. */
    const scheduleReplan = () => {
        if (replanTimerRef.current) clearTimeout(replanTimerRef.current);
        replanTimerRef.current = setTimeout(() => {
            replanTimerRef.current = null;
            void latestRef.current?.replan();
        }, REPLAN_DEBOUNCE_MS);
    };

    /**
     * Change the setup. An action that drops My Mix also drops the coverage it explained, and the
     * next picks no longer use the mix.
     */
    const changeSetup = (action: SetupAction) => {
        const droppedMyMix = myMixPreferencesRef.current !== null && reduceSetup(setupRef.current, action).myMix === null;
        setSetup((current) => reduceSetup(current, action));
        if (!droppedMyMix) return;
        myMixWasSelectedRef.current = true;
        invalidateMyMixCoverage();
        setMyMixSaveMessage(null);
    };

    /** Stop reading the sentence: drop the pending timer and ignore any response still in flight. */
    const cancelParseTimer = () => {
        if (parseTimerRef.current) clearTimeout(parseTimerRef.current);
        parseTimerRef.current = null;
        parseSeqRef.current += 1;
    };

    const runParse = async (sentence: string, sequence: number) => {
        parseTimerRef.current = null;
        if (!token) {
            if (sequence === parseSeqRef.current) changeSetup({ type: "parse_stopped" });
            return;
        }
        try {
            const parsed = await parseAgentSessionRequest(token, sentence);
            if (sequence !== parseSeqRef.current) return;
            changeSetup({
                type: "parsed",
                sentence,
                request: parsed.request,
                artists: parsed.artists ?? [],
                unparsed: parsed.unparsed ?? [],
                ignored: parsed.ignored ?? [],
            });
        } catch {
            if (sequence !== parseSeqRef.current) return;
            changeSetup({ type: "parse_failed" });
        } finally {
            if (sequence === parseSeqRef.current) changeSetup({ type: "parse_stopped" });
        }
    };

    const handleTextChange = (value: string) => {
        cancelParseTimer();
        const sequence = parseSeqRef.current;
        changeSetup({ type: "text_changed", value });
        if (!value.trim()) {
            setPickCoverage(null);
            scheduleReplan();
            return;
        }
        parseTimerRef.current = setTimeout(() => {
            void runParse(value, sequence);
        }, PARSE_DEBOUNCE_MS);
    };

    const handleRemoveChip = (chipKey: string) => {
        // A chip that edits the request stops the sentence being read: the chips are the listener's own now.
        const editsRequest =
            chipKey !== NEW_ARTISTS_CHIP_KEY &&
            chipKey !== SEED_CHIP_KEY &&
            (chipKey.startsWith("artist:") || request !== null);
        if (editsRequest) cancelParseTimer();
        changeSetup({ type: "chip_removed", chipKey });
        if (editsRequest || chipKey === NEW_ARTISTS_CHIP_KEY || chipKey === SEED_CHIP_KEY) scheduleReplan();
    };

    /**
     * Fine-tune's Energy filter. It combines with whatever is already chosen: a starter stays
     * selected and a sentence keeps its other filters. Null returns the choice to the DJ.
     */
    const handleEnergyChange = (band: AgentSessionEnergy | null) => {
        cancelParseTimer();
        changeSetup({ type: "energy_changed", band });
        scheduleReplan();
    };

    /** Fine-tune's Tempo filter (#2327): a BPM range that edits the request's own tempo. */
    const handleTempoChange = (bpm: AgentSessionRequest["bpm"]) => {
        cancelParseTimer();
        changeSetup({ type: "tempo_changed", bpm });
        scheduleReplan();
    };

    /** The Discovery control (#2327). It applies from the next pick; a live set is re-planned like any filter edit. */
    const handleDiscoveryChange = (next: AgentDiscoveryLevel) => {
        changeSetup({ type: "discovery_changed", discovery: next });
        scheduleReplan();
    };

    /** The first-session tip is gone for good in this browser, whether dismissed, tried or outgrown. */
    const handleDismissTip = () => {
        setTipDismissed(true);
        dismissFirstSessionTip();
    };

    const handleTryTip = () => {
        handleTextChange(t("example.tip"));
        handleDismissTip();
    };

    /** "Fill with similar sounds" (#2316): from the next pick; a live set is re-planned. */
    const handleFillSimilarChange = (next: boolean) => {
        changeSetup({ type: "fill_similar_changed", enabled: next });
        scheduleReplan();
    };

    const handleSelectMyMix = () => {
        cancelParseTimer();
        changeSetup({ type: "my_mix_selected", preferences: createMyMixPreferences() });
        myMixWasSelectedRef.current = true;
        invalidateMyMixCoverage();
        setMyMixSaveMessage(null);
        scheduleReplan();
    };

    /** Resume (#2750): start again from the last session's filters, in one tap. */
    const handleResume = (plan: ResumePlan) => {
        if (config?.isActive || isStarting) return;
        if (plan.preset) {
            handleSelectPreset(plan.preset, { type: "resumed", plan: { ...plan, preset: withSentence(plan.preset) } });
            return;
        }
        cancelParseTimer();
        changeSetup({ type: "resumed", plan });
        setStarterAutoStart(true);
    };
    const resumePlan = config?.isActive ? null : resumePlanFrom(sessions, t);
    /** Play again (#2751): the same start as Resume, then back to the top where it plays. */
    const handlePlayAgain = (plan: ResumePlan) => {
        handleResume(plan);
        if (typeof window === "undefined" || typeof window.scrollTo !== "function") return;
        const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    };

    /** The starter with its sentence in the listener's language; its name and filters stay as recorded. */
    const withSentence = (preset: SessionPreset): SessionPreset => ({
        ...preset,
        sentence: presetText(preset.intent, "sentence", t) ?? preset.sentence,
    });

    /**
     * "Right now" (#2245): a session with no filters, weighted by the habits of this time of
     * day. It clears every other choice, writes no sentence and creates no request: the server
     * treats the session as taste-driven and falls back to the saved vibes on a cold start.
     */
    const handleSelectRightNow = () => {
        cancelParseTimer();
        changeSetup({ type: "right_now_selected" });
        if (!config?.isActive && !isStarting) setStarterAutoStart(true);
        scheduleReplan();
    };

    /**
     * "More like <the track that last resonated>" (#2249): a clean session seeded from that
     * track (#2244), shown as the removable "From: <title>" chip. The server checks the seed
     * again on start.
     */
    const handleSelectMoreLike = () => {
        if (!latestResonant) return;
        cancelParseTimer();
        changeSetup({
            type: "more_like_selected",
            seed: { kind: "track", id: latestResonant.trackId, label: latestResonant.title },
        });
        if (!config?.isActive && !isStarting) setStarterAutoStart(true);
        scheduleReplan();
    };

    /**
     * "New artists in <your top family>" (#2249): that family's Sounds starter, limited to artists
     * the listener has never played. The limit is a removable "New artists only" chip.
     */
    const handleSelectNewArtists = () => {
        if (!newArtistsPreset) return;
        handleSelectPreset(newArtistsPreset, { type: "new_artists_selected", preset: newArtistsPreset });
    };

    const handleMyMixChange = (next: AgentMyMixPreferences) => {
        changeSetup({ type: "my_mix_changed", preferences: next });
        invalidateMyMixCoverage();
        setMyMixSaveMessage(null);
        scheduleReplan();
    };

    const visibleMyMixLanes = useMemo(
        () => myMixLanes.filter((lane) => !lane.hidden),
        [myMixLanes],
    );
    const myMixTasteEdits = useMemo(
        () => myMixPreferences ? buildMyMixTasteEdits(myMixPreferences, visibleMyMixLanes) : [],
        [myMixPreferences, visibleMyMixLanes],
    );

    const handleSaveMyMix = async () => {
        if (!token || isSavingMyMix || myMixTasteEdits.length === 0) return;
        setIsSavingMyMix(true);
        setMyMixSaveMessage(null);
        try {
            const result = await applyTasteEdits(token, myMixTasteEdits);
            const { appliedCount, ignoredCount } = result.edits;
            const message = ignoredCount > 0
                ? t("mix.savedPartly", { count: appliedCount, ignored: ignoredCount })
                : t("mix.saved", { count: appliedCount });
            setMyMixSaveMessage(message);
            addToast({
                type: ignoredCount > 0 ? "info" : "success",
                title: t(ignoredCount > 0 ? "mix.savedPartlyTitle" : "mix.savedTitle"),
                message,
            });
        } catch (error) {
            const message = error instanceof Error ? error.message : t("mix.saveFailedBody");
            setMyMixSaveMessage(error instanceof Error ? `${t("mix.saveFailed")} ${message}` : message);
            addToast({ type: "error", title: t("mix.saveFailedTitle"), message });
        } finally {
            setIsSavingMyMix(false);
        }
    };

    const handleExplicitChange = async (next: boolean) => {
        if (explicitPending !== null) return;
        setExplicitError(null);
        setExplicitPending(next);
        try {
            // The server resolves this setting on every pick, so it applies from the next one.
            await updateConfig({ allowExplicit: next });
        } catch (error) {
            const failed = t("toast.settingFailed");
            setExplicitError(error instanceof Error ? `${failed} ${error.message}` : failed);
        } finally {
            setExplicitPending(null);
        }
    };

    // A session was started elsewhere on the page: pick it up without a reload.
    useEffect(() => {
        if (!refreshKey) return;
        void refetchConfig();
        void refetchHistory();
    }, [refreshKey, refetchConfig, refetchHistory]);


    useEffect(() => {
        void recordProductAnalytics(token, "agent.intent_viewed", {
            source: "agent_session_intent_panel",
            subjectType: "agent_config",
            subjectId: config?.id,
            payload: {
                surface: ANALYTICS_SURFACE,
                presetCount: SESSION_PRESETS.length,
                intents: SESSION_PRESETS.map((preset) => preset.intent),
            },
        });
    }, [config?.id, token]);

    /**
     * A first session in one tap (#3028): a default DJ is created behind the choice, then the
     * session starts from it like a tapped starter. Naming the DJ is offered after a session.
     */
    const startFirstSession = async (choice: string, choose?: () => void) => {
        if (firstStart !== null) return;
        setFirstStart(choice);
        choose?.();
        try {
            await createConfig({ ...DEFAULT_DJ, vibes: [...DEFAULT_DJ.vibes] });
            setStarterAutoStart(true);
            void recordProductAnalytics(token, "onboarding.completed", {
                source: "agent_setup",
                subjectType: "agent_config",
                payload: {
                    flow: "agent",
                    surface: "first_session",
                    vibeCount: DEFAULT_DJ.vibes.length,
                    walletEnabled: false,
                    monthlyCapUsd: DEFAULT_DJ.monthlyCapUsd,
                },
            });
        } catch (error) {
            addToast({
                type: "error",
                title: t("toast.startFailedTitle"),
                message: error instanceof Error ? error.message : t("toast.tryAgain"),
            });
        } finally {
            setFirstStart(null);
        }
    };
    const handleFirstPreset = (preset: SessionPreset) =>
        void startFirstSession(preset.intent, () => handleSelectPreset(preset));
    /** "Discover something new": no filters, and more artists the listener hasn't played. */
    const handleFirstDiscover = () =>
        void startFirstSession("discover", () => {
            if (text) handleTextChange("");
            changeSetup({ type: "discovery_changed", discovery: "new" });
        });

    const handleToggle = async () => {
        if (config?.isActive) {
            // A second Stop while the first is on its way does nothing.
            if (isStopping) return;
            const stoppedSessionId = openSessionId;
            const stoppedSession = stoppedSessionId ? sessions.find((session) => session.id === stoppedSessionId) : null;
            dispatchFlow({ type: "stop" });
            try {
                await stopSession();
            } finally {
                dispatchFlow({ type: "stop_settled" });
            }
            // Stopping the session stops the DJ adding picks to the player.
            setDjSet(null);
            firstPicks.reset();
            if (replanTimerRef.current) clearTimeout(replanTimerRef.current);
            replanTimerRef.current = null;
            replanSeqRef.current += 1;
            setPickCoverage(null);
            invalidateMyMixCoverage();
            setSteerState(null);
            setActiveSessionId(null);
            void recordProductAnalytics(token, "agent.session_stopped", {
                source: "agent_command_bar",
                subjectType: "agent_session",
                subjectId: stoppedSessionId ?? undefined,
                payload: {
                    surface: ANALYTICS_SURFACE,
                    intent: activePreset?.intent,
                    intentName: activePreset?.name,
                    sessionDurationMs: stoppedSession
                        ? Math.max(0, Date.now() - new Date(stoppedSession.startedAt).getTime())
                        : undefined,
                },
            });
            addToast({
                type: "info",
                title: t("toast.stoppedTitle"),
                message: t("toast.stoppedBody"),
            });
            offerFeedbackMoment("dj_session");
            // Refetch history to show the completed session
            setTimeout(() => refetchHistory(), 500);
        } else {
            // The sentence is still being read: starting now would ignore it. One start at a time.
            if (isParsing || isStarting) return;
            const plan = planSessionStart({
                preset: activePreset,
                request,
                sentence: parsedSentence,
                artists,
                seed,
                myMix: myMixPreferences,
                rightNowActive,
                starter: setup.starter,
                energyAdjusted: setup.energyAdjusted,
                tempoAdjusted: setup.tempoAdjusted,
                explicit: explicitPending ?? config?.allowExplicit ?? false,
                fillSimilar: fillSimilar && offersFillSimilar,
                newArtists: newArtistsOnly,
                discovery,
                unparsedCount: unparsed.length,
                ignored,
            }, t);
            const { preferences } = plan;
            try {
                dispatchFlow({ type: "start" });
                const startedAt = performance.now();
                const result = await startSession(preferences ? { preferences } : undefined);
                if (result?.sessionId) {
                    const outcome = startOutcome(result);
                    // The listener has moved on: the first-session tip does not come back (#2327).
                    handleDismissTip();
                    setActiveSessionId(result.sessionId);
                    initialMixCoverageVersionRef.current = myMixPreferences
                        ? myMixEditVersionRef.current
                        : null;
                    firstPicks.begin(result.sessionId, result, outcome, startedAt);
                    if (outcome === "empty") {
                        // The run worked and nothing matched: the same guidance as before, at once.
                        addToast({
                            type: "info",
                            title: t("toast.nothingTitle"),
                            message: t("toast.nothingBody"),
                        });
                    }
                    // The first picks are already recorded: fetch them now, no polling (#2749).
                    if (outcome === "play") void refetchHistory();
                    if (!myMixPreferences) myMixWasSelectedRef.current = false;
                }
                // Filter kinds and counts only: never the typed sentence or the filter values.
                void recordProductAnalytics(token, "agent.session_started", {
                    source: plan.analytics.source,
                    subjectType: "agent_session",
                    subjectId: result?.sessionId,
                    payload: { surface: ANALYTICS_SURFACE, ...plan.analytics.payload },
                });
                addToast({ type: "info", ...plan.toast });
                // The first picks came with the reply, or follow as live events (#2749).
            } finally {
                dispatchFlow({ type: "start_settled" });
            }
        }
    };

    // Start the session a queued seed asked for, once the DJ is loaded and the seed is in the
    // prompt. A live session already re-planned around the seed; a listener with no DJ yet gets the
    // default one (#3028). The flag is cleared first, so it starts at most once.
    useEffect(() => {
        if (!seedAutoStart || isLoading) return;
        if (!config || config.isActive || !seed) {
            setSeedAutoStart(false);
            if (isFirstVisit && seed) void startFirstSession("seed");
            return;
        }
        if (isParsing || isStarting || isReplanning) return;
        setSeedAutoStart(false);
        // Nobody pressed a button here, so a failed start must say so rather than leave the page idle.
        handleToggle().catch((error: unknown) => {
            addToast({
                type: "error",
                title: t("toast.startFailedTitle"),
                message: error instanceof Error ? error.message : t("toast.startFailedBody"),
            });
        });
        // handleToggle is rebuilt every render and reads that render's state; these are what gate it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [seedAutoStart, isLoading, config, seed, isParsing, isStarting, isReplanning]);

    const handleSelectPreset = (preset: SessionPreset, action: SetupAction = { type: "preset_selected", preset }) => {
        // A starter writes its sentence into the prompt and shows the filters that sentence
        // reads as, without waiting for the parser. The listener can edit either.
        cancelParseTimer();
        changeSetup("preset" in action ? { ...action, preset: withSentence(preset) } : action);
        // With no DJ yet, the first session starts once its default DJ exists (#3028).
        if (config && !config.isActive && !isStarting) setStarterAutoStart(true);
        scheduleReplan();
        void recordProductAnalytics(token, "agent.intent_selected", {
            source: "agent_session_intent_panel",
            subjectType: "agent_config",
            subjectId: config?.id,
            payload: {
                surface: ANALYTICS_SURFACE,
                intent: preset.intent,
                intentName: preset.name,
                starterRow: starterRowOf(preset),
                starterId: preset.intent,
                energy: preset.preferences.energy,
                mood: preset.preferences.mood,
                queueStyle: preset.queueStyle,
            },
        });
    };

    /** #2773: a sentence Ask the DJ routed as "start" goes into the session box for the listener to confirm. */
    const handleAskStart = (sentence: string) => {
        handleTextChange(sentence);
        document.querySelector<HTMLTextAreaElement>('[data-testid="agent-session-prompt"] textarea')?.focus();
    };

    // #2773: a start or steer sentence typed in Now Playing arrives here, once, in memory.
    const handoffTakenRef = useRef(false);
    useEffect(() => {
        if (handoffTakenRef.current || (!config && !isFirstVisit)) return;
        // A steer needs the live session's id; wait for history before deciding there is none.
        if (config?.isActive && !openSessionId && historyLoading) return;
        const handoff = takeDjHandoff();
        handoffTakenRef.current = true;
        if (!handoff) return;
        if (handoff.intent === "steer" && config?.isActive && openSessionId) {
            void upNext.steerWith(handoff.text);
        } else {
            handleAskStart(handoff.text);
        }
        // Runs once the DJ config (and, for a live session, its id) has loaded.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [config, isFirstVisit, openSessionId, historyLoading]);

    /** The prompt's main action: start a session, or update the live one right now. */
    const handleSubmit = async () => {
        if (!config?.isActive) {
            await handleToggle();
            return;
        }
        if (isParsing) return;
        if (replanTimerRef.current) clearTimeout(replanTimerRef.current);
        replanTimerRef.current = null;
        await replanUpcoming({ playIfIdle: true });
    };


    // A refetch must not blank the panel: only show the loaders on first load.
    const showConfigLoader = isLoading && !config;
    const showHistoryLoader = historyLoading && sessions.length === 0;

    return (
        <div className="aid-page" data-testid="agent-session-panel" style={EMBEDDED_STYLE}>
            {showConfigLoader ? (
                <div className="aid-loader-wrap">
                    <span className="aid-spinner" />
                    <span>{t("page.loading")}</span>
                </div>
            ) : !config && loadFailed ? (
                <div className="aid-empty">
                    <p role="alert">{tFirst("loadFailed")}</p>
                    <button type="button" className="aid-primary-btn" onClick={() => void refetchConfig()}>
                        {tFirst("retry")}
                    </button>
                </div>
            ) : !config ? (
                <DjFirstVisit
                    starting={firstStart}
                    text={text}
                    onTextChange={handleTextChange}
                    onDiscover={handleFirstDiscover}
                    onSelectPreset={handleFirstPreset}
                    onSubmit={() => void startFirstSession("prompt")}
                />
            ) : (
                <>
                    {/* #2747: on a wide page the session setup is the left column and the DJ's status
                        with Now & Up next the right one, kept in view while the setup scrolls. On a
                        narrow page they stack: status, setup, then Now & Up next. */}
                    <div className="aid-layout" data-testid="agent-session-layout">
                        <div className="aid-layout-status">
                            <AgentCommandBar
                                name={config.name}
                                isLive={config.isActive}
                                stopping={isStopping}
                                onStop={() => handleToggle()}
                            />
                            {/* Why it opened with this track (#3028), beside the DJ's name while that track plays. */}
                            {config.isActive && upNext.view.opening ? (
                                <p className="dj-opening" role="status" data-testid="agent-opening-line">
                                    {upNext.view.opening}
                                </p>
                            ) : null}
                            {isUnnamedDj(config) && !config.isActive && sessions.some((session) => session.endedAt) ? (
                                <DjNameOffer />
                            ) : null}
                        </div>

                        {/* What's this session for? */}
                        <div className="aid-layout-main">
                            <AgentSessionPrompt
                                text={text}
                                onTextChange={handleTextChange}
                                presets={starterPresets}
                                soundCounts={soundCounts}
                                activePresetIntent={activePreset?.intent ?? null}
                                onSelectPreset={handleSelectPreset}
                                request={request}
                                artists={artists}
                                seed={seed}
                                onRemoveChip={handleRemoveChip}
                                onEnergyChange={handleEnergyChange}
                                onTempoChange={handleTempoChange}
                                discovery={{ value: discovery, onChange: handleDiscoveryChange }}
                                tip={
                                    !tipDismissed && !config.isActive && sessions.some((session) => session.endedAt)
                                        ? { example: t("example.tip"), onTry: handleTryTip, onDismiss: handleDismissTip }
                                        : undefined
                                }
                                unparsed={unparsed}
                                ignored={ignored}
                                coverage={config.isActive ? coverage : null}
                                isParsing={isParsing}
                                parseError={parseError ? t(parseError) : null}
                                savedVibes={config.vibes}
                                isLive={config.isActive}
                                isBusy={isStarting || isReplanning}
                                fillSimilar={
                                    offersFillSimilar ? { enabled: fillSimilar, onChange: handleFillSimilarChange } : undefined
                                }
                                explicit={{
                                    enabled: explicitPending ?? config.allowExplicit ?? false,
                                    isSaving: explicitPending !== null,
                                    error: explicitError,
                                    onChange: handleExplicitChange,
                                }}
                                moreLike={
                                    latestResonant
                                        ? {
                                            title: latestResonant.title,
                                            selected: seed?.kind === "track" && seed.id === latestResonant.trackId,
                                            onSelect: handleSelectMoreLike,
                                        }
                                        : undefined
                                }
                                newArtists={
                                    newArtistsPreset
                                        ? {
                                            familyName: presetText(newArtistsPreset.intent, "name", t) ?? newArtistsPreset.name,
                                            selected: newArtistsOnly && activePreset?.intent === newArtistsPreset.intent,
                                            onSelect: handleSelectNewArtists,
                                        }
                                        : undefined
                                }
                                newArtistsOnly={newArtistsOnly}
                                rightNow={rightNow ? { summary: rightNow, selected: rightNowActive, onSelect: handleSelectRightNow } : undefined}
                                myMix={{
                                    lanes: myMixLanes,
                                    lanesStatus: myMixLanesStatus,
                                    vocabulary: myMixVocabulary,
                                    preferences: myMixPreferences,
                                    coverage: myMixCoverage,
                                    isSaving: isSavingMyMix,
                                    saveMessage: myMixSaveMessage,
                                    canSave: myMixTasteEdits.length > 0,
                                    onSelect: handleSelectMyMix,
                                    onChange: handleMyMixChange,
                                    onSave: handleSaveMyMix,
                                }}
                                onSubmit={handleSubmit}
                            />
                        </div>

                        <div className="aid-layout-side">
                            {firstPicks.runFailedSessionId && firstPicks.runFailedSessionId === openSessionId && config.isActive ? (
                                <AgentRunFailedNotice
                                    stillPlaying={liveDjSet?.sessionId === openSessionId}
                                    retrying={isReplanning}
                                    onRetry={() => {
                                        firstPicks.dismissRunFailed();
                                        void replanUpcoming({ playIfIdle: true });
                                    }}
                                />
                            ) : null}
                            {/* Now & Up next: what plays, what is queued, and how to steer it (#2243) */}
                            <AgentUpNextCard
                                sessionLive={Boolean(config.isActive && openSessionId)}
                                now={upNext.view.now}
                                upNext={upNext.view.upNext}
                                busy={upNext.busy}
                                notice={upNext.notice}
                                mixCoverage={myMixPreferences ? myMixCoverage : null}
                                onSkip={() => void upNext.skip()}
                                onNotThis={(item) => void upNext.notThis(item)}
                                onMoreLikeThis={(item) => void upNext.moreLikeThis(item)}
                                steer={{
                                    ...upNext.steer,
                                    onSteer: (text) => void upNext.steerWith(text),
                                    onUndo: upNext.undoSteer,
                                    onClear: upNext.clearSteer,
                                }}
                                about={{ sessionId: openSessionId, token }}
                                ask={{
                                    token,
                                    sessionId: openSessionId,
                                    currentTrackId: upNext.view.now?.id ?? null,
                                    onStart: handleAskStart,
                                    sessionTrackIds: liveDjSet && liveDjSet.sessionId === openSessionId ? liveDjSet.trackIds : [],
                                }}
                                starting={isStarting || firstPicks.awaitingAutoplayId !== null}
                                resume={resumePlan
                                    ? {
                                          label: resumePlan.label,
                                          onResume: () => handleResume(resumePlan),
                                          disabled: isStarting || isParsing,
                                      }
                                    : null}
                            />

                            <AgentEventsDebug events={events} />

                            {/* Session Sonic Radar line (#2313): only this session's tracks; nothing when empty. */}
                            {!journalLoading && <AgentSessionRadarLine line={radarLine} />}
                        </div>
                    </div>

                    {/* History */}
                    <AgentHistoryCard
                        sessions={sessions}
                        totalCount={lifetime.sessionCount}
                        totalTracks={lifetime.trackCount}
                        isLoading={showHistoryLoader}
                        playAgainFor={(session) => {
                            if (config?.isActive || isStarting) return null;
                            const plan = replayPlanFor(session, t);
                            return plan ? () => handlePlayAgain(plan) : null;
                        }}
                    />

                    <p className="aid-taste-hint">
                        {t.rich("page.settingsHint", {
                            link: (chunks) => <Link href="/settings?section=dj">{chunks}</Link>,
                        })}
                    </p>
                </>
            )}
        </div>
    );
}

/** A Discovery level from a stored preference; anything else is the default, Mixed. */
function discoveryLevelOf(value: unknown): AgentDiscoveryLevel {
    return value === "familiar" || value === "new" ? value : "mixed";
}

export type { SessionStartedFrom, StarterRow } from "./djSessionStart";

export { buildPickPreferences, buildSessionPreferences, toIntentPreferences };
