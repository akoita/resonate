"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useAuth } from "../auth/AuthProvider";
import { useAgentConfig } from "../../hooks/useAgentConfig";
import { useAgentEvents } from "../../hooks/useAgentEvents";
import { replayPlanFor, resumePlanFrom, type ResumePlan } from "./djResume";
import {
    FIRST_PICKS_CATCH_UP_MS,
    REFINEMENT_CATCH_UP_MS,
    REFINEMENT_MAX_WAIT_MS,
    latestPickUpdate,
    startOutcome,
    unseenTrackIds,
} from "./djFirstTrack";
import { useAgentHistory } from "../../hooks/useAgentHistory";
import { useDiscoveryJournal } from "../../hooks/useDiscoveryJournal";
import {
    applyTasteEdits,
    getAgentMixCoverage,
    getAgentMixVocabulary,
    getAgentNextPick,
    getAgentRightNow,
    getAgentSounds,
    getTasteMemory,
    parseAgentSessionRequest,
    type AgentDiscoveryLevel,
    type AgentMixCoverage,
    type AgentMixVocabulary,
    type AgentMyMixPreferences,
    type AgentNextPreferences,
    type AgentRequestCoverage,
    type AgentRightNow,
    type AgentSessionEnergy,
    type AgentSessionRequest,
    type AgentSessionRequestIgnoredKey,
    type AgentSounds,
    type ListeningLane,
} from "../../lib/api";
import {
    buildMyMixTasteEdits,
    createMyMixPreferences,
    getMyMixLocalContext,
    type MyMixLanesStatus,
} from "../../lib/agentMyMix";
import { withRightNowContext } from "../../lib/agentRightNow";
import { resolveDjQueue } from "../../lib/agentDjPlayback";
import { addDjSetTracks, getDjSet, setDjSet, useDjSet, type DjPickNote } from "../../lib/agentDjSet";
import {
    emptyRequest,
    hasFilters,
    removeArtistChip,
    removeChip,
    requestFilterKeys,
    NEW_ARTISTS_CHIP_KEY,
    SEED_CHIP_KEY,
    requestFromPreset,
    setBpm,
    setEnergy,
    trackIdsAt,
    upcomingDjIndices,
} from "../../lib/agentSessionRequest";
import {
    FIRST_SESSION_TIP_EXAMPLE,
    dismissFirstSessionTip,
    isFirstSessionTipDismissed,
} from "../../lib/agentFirstSessionTip";
import { DJ_SEED_EVENT, takeDjSeed, type DjSeed } from "../../lib/djSeed";
import { AI_DJ_STARTER_PARAM, starterIntentFrom } from "../../lib/aiDjRoute";
import { saveTracksMetadata } from "../../lib/localLibrary";
import { usePlayer } from "../../lib/playerContext";
import { recordProductAnalytics } from "../../lib/productAnalytics";
import { latestResonantItem, sonicRadarSessionLine } from "../../lib/sonicRadarSummary";
import { useToast } from "../ui/Toast";
import AgentHistoryCard from "./AgentHistoryCard";
import { humanPickReason } from "../../lib/agentPickReason";
import AgentUpNextCard from "./AgentUpNextCard";
import { useDjUpNext } from "./useDjUpNext";
import { pagePart, pageSoundsAllowExplicit } from "../../lib/agentPage";
import { pickNotesFromLicenses, pickNotesFromResponse } from "../../lib/agentUpNext";
import AgentSessionPrompt from "./AgentSessionPrompt";
import { SESSION_PRESETS, newArtistsPresetFor, soundPresetsForFamilies, type SessionPreset } from "./sessionPresetData";
import { buildPickPreferences, buildSessionPreferences, offersFillSimilarFor, toIntentPreferences } from "./sessionPreferences";
import AgentSetupWizard from "./AgentSetupWizard";
import AgentCommandBar from "./AgentCommandBar";
import AgentEventsDebug from "./AgentEventsDebug";

/**
 * Analytics surface for the DJ session panel. It moved from Home to the AI DJ page (#2746); the
 * value stays "home" so session analytics compare with earlier weeks.
 */
const ANALYTICS_SURFACE = "home";

/** Give up waiting for a started session's first picks after this long (LLM search can take ~30s). */
const AUTOPLAY_MAX_WAIT_MS = 45000;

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
    const { config, isLoading, createConfig, updateConfig, startSession, stopSession, refetch: refetchConfig } =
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
    // #2752: each data effect's first load joins the page's one request; later loads use their route.
    const pageLoadsRef = useRef(new Set<string>());
    const firstLoad = (key: string) => {
        if (pageLoadsRef.current.has(key)) return false;
        pageLoadsRef.current.add(key);
        return true;
    };
    const liveDjSet = useDjSet();
    const radarLine = sonicRadarSessionLine(journal, liveDjSet?.trackIds);
    const { addToast } = useToast();
    const player = usePlayer();
    const { playQueue } = player;
    const [wizardOpen, setWizardOpen] = useState(false);
    const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
    // What this session is for. The typed sentence lives in memory here only: it is parsed into
    // `request` and, while the chips stand, travels with the session so the DJ can search by its
    // meaning (#2241). It is never stored in the browser, and the server never stores or logs it.
    const [text, setText] = useState("");
    // The sentence the current chips were read from, and the catalog artists it named. Both are
    // dropped as soon as the listener edits the chips by hand or picks a starter.
    const [parsedSentence, setParsedSentence] = useState<string | null>(null);
    const [artists, setArtists] = useState<string[]>([]);
    // What the session starts from (#2244): a track, an artist or a playlist, queued by a
    // "Start a DJ session from this" button. It stays for the whole session until removed.
    const [seed, setSeed] = useState<DjSeed | null>(null);
    // The button that queued the seed says "Start a DJ session", so a seed that arrives while no
    // session is live starts one as soon as the DJ is loaded. A live session follows it instead.
    // State, not a ref, so it is read in the same render as the seed it belongs to.
    const [seedAutoStart, setSeedAutoStart] = useState(false);
    // A starter tapped while no session is live starts one (#2748): one tap from the starter to music.
    const [starterAutoStart, setStarterAutoStart] = useState(false);
    const [request, setRequest] = useState<AgentSessionRequest | null>(null);
    // "Fill with similar sounds" (#2316): off unless the listener turns it on. It travels with
    // every start and pick (the server keeps the last value for the live session), and a live
    // set's own value is picked up again after a reload.
    const [fillSimilar, setFillSimilar] = useState<boolean>(() => getDjSet()?.preferences?.fillSimilar === true);
    // Discovery (#2327): Familiar, Mixed or New. Mixed is the default and today's behaviour; a live
    // set's own value is picked up again after a reload, like Fill with similar sounds.
    const [discovery, setDiscovery] = useState<AgentDiscoveryLevel>(() =>
        discoveryLevelOf(getDjSet()?.preferences?.discovery),
    );
    // The first-session tip (#2327): hidden until the browser's storage has been read.
    const [tipDismissed, setTipDismissed] = useState(true);
    const [unparsed, setUnparsed] = useState<string[]>([]);
    const [ignored, setIgnored] = useState<AgentSessionRequestIgnoredKey[]>([]);
    const [activePreset, setActivePreset] = useState<SessionPreset | null>(null);
    const [myMixLanes, setMyMixLanes] = useState<ListeningLane[]>([]);
    // Why there are no lanes, or that the call failed: the two read differently (#2270).
    const [myMixLanesStatus, setMyMixLanesStatus] = useState<MyMixLanesStatus>({ state: "ready" });
    const [myMixVocabulary, setMyMixVocabulary] = useState<AgentMixVocabulary>({ genres: [], moods: [] });
    const [myMixPreferences, setMyMixPreferences] = useState<AgentMyMixPreferences | null>(null);
    const [myMixCoverage, setMyMixCoverage] = useState<AgentMixCoverage | null>(null);
    // "Right now" (#2245): what a session with no filters follows at this time of day, and
    // whether the listener picked that starter. Null until loaded, or when the request fails,
    // which hides the starter (a starter without data is not shown).
    const [rightNow, setRightNow] = useState<AgentRightNow | null>(null);
    const [rightNowSelected, setRightNowSelected] = useState(false);
    // "New artists only" (#2249): the session plays artists the listener has never played.
    const [newArtistsOnly, setNewArtistsOnly] = useState(false);
    const [isSavingMyMix, setIsSavingMyMix] = useState(false);
    const [myMixSaveMessage, setMyMixSaveMessage] = useState<string | null>(null);
    // Optimistic "include explicit tracks" value while the save is in flight (#2088).
    const [explicitPending, setExplicitPending] = useState<boolean | null>(null);
    // The catalog's Sounds for this listener (#2249); null until loaded or when the request fails,
    // which keeps the static Sounds starters.
    const [sounds, setSounds] = useState<AgentSounds | null>(null);
    const [explicitError, setExplicitError] = useState<string | null>(null);
    const [isParsing, setIsParsing] = useState(false);
    const [parseError, setParseError] = useState<string | null>(null);
    const [isStarting, setIsStarting] = useState(false);
    const [isReplanning, setIsReplanning] = useState(false);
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
    // Where this session's filters began (#2249), for analytics: a starter's row and id,
    // and whether the listener then edited its sentence or chips. Never the text itself.
    const starterRef = useRef<{ row: StarterRow; id: string; edited: boolean } | null>(null);
    // The Energy filter was set from the Adjust row (not read from a sentence or a starter).
    const energyAdjustedRef = useRef(false);
    // The Tempo filter was set from the Adjust row (#2327).
    const tempoAdjustedRef = useRef(false);
    // The newest render's values, for timers that fire after later renders.
    const latestRef = useRef<{ replan: () => Promise<void>; player: typeof player } | null>(null);
    // A session started from this panel whose first picks should autoplay once
    // they appear. The ref is the synchronous source of truth so the picks play
    // only once; the state drives the polling effect.
    const [awaitingAutoplayId, setAwaitingAutoplayId] = useState<string | null>(null);
    const awaitingAutoplayRef = useRef<string | null>(null);
    // A fast first track (#2749): when the listener started the session, for time to first track,
    // and whether the start reply already carried the picks.
    const firstTrackClockRef = useRef<{ sessionId: string; startedAt: number; fromStartReply: boolean } | null>(null);
    // Picks that follow the first ones, delivered as live events: the session, the tracks the DJ set
    // already holds, and when to stop waiting.
    const refinementRef = useRef<{ sessionId: string; seen: Set<string>; until: number } | null>(null);
    // The same session, as state, so the catch-up fetches for the refinement can run (#2749).
    const [refiningSessionId, setRefiningSessionId] = useState<string | null>(null);
    const setRefinement = useCallback((next: { sessionId: string; seen: Set<string>; until: number } | null) => {
        refinementRef.current = next;
        setRefiningSessionId(next?.sessionId ?? null);
    }, []);
    // A DJ run that failed for this session: a calm notice with a retry.
    const [runFailedSessionId, setRunFailedSessionId] = useState<string | null>(null);

    myMixPreferencesRef.current = myMixPreferences;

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
        setIsReplanning(false);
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

    // My Mix uses the listener's current visible lanes and backend catalog vocabulary.
    useEffect(() => {
        if (!token) {
            setMyMixLanes([]);
            setMyMixLanesStatus({ state: "ready" });
            setMyMixVocabulary({ genres: [], moods: [] });
            return;
        }
        let current = true;
        // Independent calls: a failed vocabulary must not read as "no lanes", nor a failed
        // taste memory as a listener who has none (#2270).
        const viaPage = firstLoad("tasteMemory");
        void (viaPage ? pagePart(token, "tasteMemory", () => getTasteMemory(token)) : getTasteMemory(token))
            .then((memory) => {
                if (!memory) throw new Error("taste memory unavailable");
                if (!current) return;
                const lanes = memory.summary.listeningLanes ?? [];
                setMyMixLanes(lanes);
                setMyMixLanesStatus(
                    lanes.length === 0
                        ? { state: "none", reason: memory.summary.listeningLanesEmptyReason ?? null }
                        : { state: "ready" },
                );
            })
            .catch(() => {
                if (!current) return;
                setMyMixLanes([]);
                setMyMixLanesStatus({ state: "unavailable" });
            });
        void (firstLoad("mixVocabulary")
            ? pagePart(token, "mixVocabulary", () => getAgentMixVocabulary(token))
            : getAgentMixVocabulary(token))
            .then((vocabulary) => {
                if (current) setMyMixVocabulary(vocabulary);
            })
            .catch(() => {
                if (current) setMyMixVocabulary({ genres: [], moods: [] });
            });
        return () => { current = false; };
    }, [token]);

    // "Right now" reads the listener's own habits for the current coarse bucket; only the bucket is sent.
    useEffect(() => {
        if (!token) {
            setRightNow(null);
            return;
        }
        let current = true;
        const context = getMyMixLocalContext();
        void (firstLoad("rightNow")
            ? pagePart(token, "rightNow", () => getAgentRightNow(token, context))
            : getAgentRightNow(token, context))
            .then((next) => {
                if (current) setRightNow(next);
            })
            .catch(() => {
                if (current) setRightNow(null);
            });
        return () => { current = false; };
    }, [token]);

    // The tip's dismissal is read from this browser after mount (server and client render the same first).
    useEffect(() => {
        setTipDismissed(isFirstSessionTipDismissed());
    }, []);

    // The Sounds row follows the catalog: one cached request per explicit choice, never per render.
    const soundsExplicit = explicitPending ?? config?.allowExplicit;
    // The explicit choice the shown counts were read with: the saved choice arriving with the
    // config does not ask again for the counts the page already read with it (#2752).
    const soundsReadForRef = useRef<boolean | undefined | null>(null);
    useEffect(() => {
        if (!token) {
            setSounds(null);
            soundsReadForRef.current = null;
            return;
        }
        if (soundsExplicit !== undefined && soundsReadForRef.current === soundsExplicit) return;
        let current = true;
        const viaPage = firstLoad("sounds");
        const load = viaPage
            ? pagePart(token, "sounds", () => getAgentSounds(token, soundsExplicit)).then((next) => ({
                  next,
                  // The page read the saved choice; a direct read used the one asked for.
                  readWith: pageSoundsAllowExplicit(token) ?? soundsExplicit,
              }))
            : getAgentSounds(token, soundsExplicit).then((next) => ({ next, readWith: soundsExplicit }));
        void load
            .then(({ next, readWith }) => {
                if (!current) return;
                setSounds(next);
                soundsReadForRef.current = readWith;
            })
            .catch(() => {
                if (current) setSounds(null);
            });
        return () => { current = false; };
    }, [token, soundsExplicit]);

    const { starterPresets, soundCounts } = useMemo(() => {
        if (!sounds) return { starterPresets: SESSION_PRESETS, soundCounts: undefined };
        const available = soundPresetsForFamilies(sounds.families, sounds.minTracks);
        return {
            starterPresets: [
                ...SESSION_PRESETS.filter((preset) => preset.group === "mood"),
                ...available.presets,
            ],
            soundCounts: available.counts,
        };
    }, [sounds]);

    const beginAwaitingAutoplay = useCallback((sessionId: string) => {
        awaitingAutoplayRef.current = sessionId;
        setAwaitingAutoplayId(sessionId);
    }, []);
    const clearAwaitingAutoplay = useCallback(() => {
        awaitingAutoplayRef.current = null;
        setAwaitingAutoplayId(null);
    }, []);

    /** The preferences a next-pick request carries; also what the continuation reuses to keep the set going. */
    const buildNextPickPreferences = useCallback((): AgentNextPreferences => {
        // Discovery applies to My Mix too; a pick states it either way (the server keeps the last value).
        if (myMixPreferences) return { myMix: myMixPreferences, discovery };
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
        return myMixWasSelectedRef.current
            ? { ...preferences, myMix: null }
            : preferences;
    }, [myMixPreferences, activePreset, request, config?.vibes, parsedSentence, artists, seed, fillSimilar, newArtistsOnly, discovery]);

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
                    title: "Couldn't play the DJ's picks",
                    message: error instanceof Error ? error.message : "Unable to start playback.",
                });
                return 0;
            }
        },
        [token, playQueue, addToast, buildNextPickPreferences],
    );

    const openSessionId = useMemo(() => {
        return activeSessionId ?? sessions.find((session) => !session.endedAt)?.id ?? null;
    }, [activeSessionId, sessions]);
    const openSessionIdRef = useRef(openSessionId);
    openSessionIdRef.current = openSessionId;

    // Now & Up next: the playing DJ track, the next picks, and the actions that steer them (#2243).
    const upNext = useDjUpNext({
        token,
        sessionId: config?.isActive ? openSessionId : null,
        buildPreferences: buildNextPickPreferences,
        surface: ANALYTICS_SURFACE,
        intent: activePreset?.intent,
        intentName: activePreset?.name,
        onPicks: (result) => {
            setPickCoverage({ coverage: result.requestCoverage ?? null, at: Date.now() });
            if (myMixPreferences) setMyMixCoverage(result.mixCoverage ?? null);
            void refetchHistory();
        },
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
        if (!token || !openSessionId || !config?.isActive) return;
        const set = getDjSet();
        const idle = !set || set.sessionId !== openSessionId;
        if (idle && !playIfIdle) return;
        const preferences = buildNextPickPreferences();
        const sequence = ++replanSeqRef.current;
        const isCurrent = () => sequence === replanSeqRef.current;
        setIsReplanning(true);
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
                    title: "No new picks for those filters",
                    message: idle
                        ? humanPickReason(result.status, result.reason, myMixPreferences ? result.mixCoverage ?? null : null)
                        : result.reason ?? "The DJ kept your upcoming tracks.",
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
                    title: "No new picks for those filters",
                    message: "The DJ kept your upcoming tracks.",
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
            // The server recorded the new picks on the session; show them in Session History.
            void refetchHistory();
            addToast({
                type: "success",
                title: "DJ updated",
                message: "Your upcoming picks now follow these filters.",
            });
        } catch (error) {
            if (!isCurrent()) return;
            addToast({
                type: "error",
                title: "Couldn't update the DJ",
                message: error instanceof Error ? error.message : "Unable to re-plan the upcoming picks.",
            });
        } finally {
            if (isCurrent()) setIsReplanning(false);
        }
    };

    // A "Start a DJ session from this" button queued a seed (#2244): take it on arrival and
    // whenever another one is queued while the AI DJ page is already open. A live set follows it too.
    useEffect(() => {
        const adopt = () => {
            const queued = takeDjSeed();
            if (!queued) return;
            setSeed(queued);
            setSeedAutoStart(true);
            setRightNowSelected(false);
            // A seeded session replaces My Mix, as typing a sentence does.
            if (myMixPreferencesRef.current) {
                setMyMixPreferences(null);
                myMixWasSelectedRef.current = true;
                invalidateMyMixCoverage();
                setMyMixSaveMessage(null);
            }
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
        if (starterLinkHandledRef.current || typeof window === "undefined" || !config) return;
        starterLinkHandledRef.current = true;
        const intent = starterIntentFrom(window.location.search);
        if (!intent) return;
        const url = new URL(window.location.href);
        url.searchParams.delete(AI_DJ_STARTER_PARAM);
        window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
        if (config.isActive) return;
        const preset = SESSION_PRESETS.find((candidate) => candidate.intent === intent);
        if (!preset) return;
        handleSelectPreset(preset);
        // Only a link followed inside the app starts the session (the listener tapped a starter on
        // Home). A fresh page load from an email, another site or a bookmark only chooses it.
        if (!starterLinkMayStart(typeof navigator === "undefined" ? undefined : navigator)) setStarterAutoStart(false);
        // Runs once, when the config first arrives; handleSelectPreset reads that render's state.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [config]);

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
                title: "Couldn't start the DJ",
                message: error instanceof Error ? error.message : "Press Start session to try again.",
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

    /** Stop reading the sentence: drop the pending timer and ignore any response still in flight. */
    const cancelParse = () => {
        if (parseTimerRef.current) clearTimeout(parseTimerRef.current);
        parseTimerRef.current = null;
        parseSeqRef.current += 1;
        setIsParsing(false);
    };

    const runParse = async (sentence: string, sequence: number) => {
        parseTimerRef.current = null;
        if (!token) {
            if (sequence === parseSeqRef.current) setIsParsing(false);
            return;
        }
        try {
            const parsed = await parseAgentSessionRequest(token, sentence);
            if (sequence !== parseSeqRef.current) return;
            setRequest(parsed.request);
            setParsedSentence(sentence);
            setArtists(parsed.artists ?? []);
            setUnparsed(parsed.unparsed ?? []);
            setIgnored(parsed.ignored ?? []);
            setParseError(null);
        } catch {
            if (sequence !== parseSeqRef.current) return;
            // Keep the previous chips; the sentence itself is never echoed into the message.
            setParseError("Couldn't read that just now. Your filters are unchanged.");
        } finally {
            if (sequence === parseSeqRef.current) setIsParsing(false);
        }
    };

    const handleTextChange = (value: string) => {
        setText(value);
        setActivePreset(null);
        setRightNowSelected(false);
        // A new sentence replaces the Adjust energy and tempo; a starter whose sentence is edited is marked so.
        energyAdjustedRef.current = false;
        tempoAdjustedRef.current = false;
        if (!value.trim()) starterRef.current = null;
        else if (starterRef.current) starterRef.current.edited = true;
        if (myMixPreferences) {
            setMyMixPreferences(null);
            myMixWasSelectedRef.current = true;
            invalidateMyMixCoverage();
            setMyMixSaveMessage(null);
        }
        if (parseTimerRef.current) clearTimeout(parseTimerRef.current);
        parseTimerRef.current = null;
        const sequence = ++parseSeqRef.current;
        if (!value.trim()) {
            // Empty, not null: a live session's next picks then drop the old filters.
            setRequest(emptyRequest());
            setParsedSentence(null);
            setArtists([]);
            setUnparsed([]);
            setIgnored([]);
            setParseError(null);
            setIsParsing(false);
            setPickCoverage(null);
            scheduleReplan();
            return;
        }
        setIsParsing(true);
        parseTimerRef.current = setTimeout(() => {
            void runParse(value, sequence);
        }, PARSE_DEBOUNCE_MS);
    };

    /** A chip edit makes the filters the listener's own: the preset no longer describes them. */
    const applyRequestEdit = (next: AgentSessionRequest, options: { keepSentence?: boolean } = {}) => {
        cancelParse();
        // Removing a chip is the listener's own reading of the session: stop using the sentence's wording.
        if (!options.keepSentence) {
            setParsedSentence(null);
            setArtists([]);
        }
        setRequest(next);
        setActivePreset(null);
        setRightNowSelected(false);
        if (starterRef.current) starterRef.current.edited = true;
        if (myMixPreferences) {
            setMyMixPreferences(null);
            myMixWasSelectedRef.current = true;
            invalidateMyMixCoverage();
            setMyMixSaveMessage(null);
        }
        setParseError(null);
        scheduleReplan();
    };

    const handleRemoveChip = (chipKey: string) => {
        if (chipKey === NEW_ARTISTS_CHIP_KEY) {
            // Only the "New artists only" limit goes; the genre and the rest of the filters stay.
            setNewArtistsOnly(false);
            scheduleReplan();
            return;
        }
        if (chipKey === SEED_CHIP_KEY) {
            // Removing the chip drops the seed; the filters and the sentence stay as they are.
            setSeed(null);
            scheduleReplan();
            return;
        }
        if (chipKey === "energy") energyAdjustedRef.current = false;
        if (chipKey === "bpm") tempoAdjustedRef.current = false;
        if (chipKey.startsWith("artist:")) {
            // Only this artist goes; the rest of the sentence still steers the session.
            setArtists(removeArtistChip(artists, chipKey));
            applyRequestEdit(request ?? emptyRequest(), { keepSentence: true });
            return;
        }
        if (request) applyRequestEdit(removeChip(request, chipKey));
    };

    /**
     * The Adjust row's Energy filter. It combines with whatever is already chosen:
     * a starter stays selected and a sentence keeps its other filters; only the
     * energy band changes. Null returns the choice to the DJ.
     */
    const handleEnergyChange = (band: AgentSessionEnergy | null) => {
        cancelParse();
        energyAdjustedRef.current = band !== null;
        if (band !== null) setRightNowSelected(false);
        setRequest(setEnergy(request ?? emptyRequest(), band));
        setParseError(null);
        scheduleReplan();
    };

    /**
     * The Adjust row's Tempo filter (#2327): a BPM range that edits the request's own tempo (the
     * one a sentence like "around 122 BPM" sets), so it combines with a starter or a sentence and
     * the BPM chip removes it. Null returns the choice to the DJ.
     */
    const handleTempoChange = (bpm: AgentSessionRequest["bpm"]) => {
        cancelParse();
        tempoAdjustedRef.current = bpm !== null;
        if (bpm !== null) setRightNowSelected(false);
        setRequest(setBpm(request ?? emptyRequest(), bpm));
        setParseError(null);
        scheduleReplan();
    };

    /** The Discovery control (#2327). It applies from the next pick; a live set is re-planned like any filter edit. */
    const handleDiscoveryChange = (next: AgentDiscoveryLevel) => {
        setDiscovery(next);
        scheduleReplan();
    };

    /** The first-session tip is gone for good in this browser, whether dismissed, tried or outgrown. */
    const handleDismissTip = () => {
        setTipDismissed(true);
        dismissFirstSessionTip();
    };

    const handleTryTip = () => {
        handleTextChange(FIRST_SESSION_TIP_EXAMPLE);
        handleDismissTip();
    };

    /**
     * The "Fill with similar sounds" switch (#2316). It applies from the next pick; a live
     * set is re-planned so the upcoming tracks follow it, like any other filter edit.
     */
    const handleFillSimilarChange = (next: boolean) => {
        setFillSimilar(next);
        scheduleReplan();
    };

    const handleSelectMyMix = () => {
        setRightNowSelected(false);
        setNewArtistsOnly(false);
        cancelParse();
        energyAdjustedRef.current = false;
        tempoAdjustedRef.current = false;
        starterRef.current = { row: "for_you", id: "my_mix", edited: false };
        setText("");
        setRequest(null);
        setParsedSentence(null);
        setArtists([]);
        setUnparsed([]);
        setIgnored([]);
        setParseError(null);
        setActivePreset(null);
        myMixWasSelectedRef.current = true;
        setMyMixPreferences(createMyMixPreferences());
        invalidateMyMixCoverage();
        setMyMixSaveMessage(null);
        scheduleReplan();
    };

    /**
     * "Right now" (#2245): a session with no filters, weighted by the habits of this time of
     * day. It clears every other choice, writes no sentence and creates no request: the server
     * treats the session as taste-driven and falls back to the saved vibes on a cold start.
     */
    /** Resume (#2750): start again from the last session's filters, in one tap. */
    const handleResume = (plan: ResumePlan) => {
        if (config?.isActive || isStarting) return;
        // Resume restarts what the session had, not what Fine-tune holds now.
        energyAdjustedRef.current = false;
        tempoAdjustedRef.current = false;
        if (plan.preset) {
            handleSelectPreset(plan.preset);
            // The starter as the session ran it: its stored energy and tempo win over the defaults.
            const starterRequest = requestFromPreset(plan.preset);
            setRequest({
                ...starterRequest,
                energy: plan.request.energy ?? starterRequest.energy,
                bpm: plan.request.bpm ?? starterRequest.bpm,
            });
            return;
        }
        setNewArtistsOnly(false);
        cancelParse();
        starterRef.current = null;
        setText("");
        setRequest(plan.request);
        setParsedSentence(null);
        setArtists([]);
        setSeed(null);
        setUnparsed([]);
        setIgnored([]);
        setParseError(null);
        setActivePreset(null);
        setRightNowSelected(false);
        if (myMixPreferencesRef.current) {
            setMyMixPreferences(null);
            myMixWasSelectedRef.current = true;
            invalidateMyMixCoverage();
            setMyMixSaveMessage(null);
        }
        setStarterAutoStart(true);
    };
    const resumePlan = config?.isActive ? null : resumePlanFrom(sessions);
    /** Play again (#2751): the same start as Resume, then back to the top where it plays. */
    const handlePlayAgain = (plan: ResumePlan) => {
        handleResume(plan);
        if (typeof window === "undefined" || typeof window.scrollTo !== "function") return;
        const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    };

    const handleSelectRightNow = () => {
        setNewArtistsOnly(false);
        cancelParse();
        energyAdjustedRef.current = false;
        tempoAdjustedRef.current = false;
        starterRef.current = { row: "for_you", id: "right_now", edited: false };
        setText("");
        setRequest(emptyRequest());
        setParsedSentence(null);
        setArtists([]);
        setSeed(null);
        setUnparsed([]);
        setIgnored([]);
        setParseError(null);
        setActivePreset(null);
        if (myMixPreferencesRef.current) {
            setMyMixPreferences(null);
            myMixWasSelectedRef.current = true;
            invalidateMyMixCoverage();
            setMyMixSaveMessage(null);
        }
        setRightNowSelected(true);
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
        cancelParse();
        energyAdjustedRef.current = false;
        tempoAdjustedRef.current = false;
        starterRef.current = { row: "for_you", id: "more_like", edited: false };
        setText("");
        setRequest(emptyRequest());
        setParsedSentence(null);
        setArtists([]);
        setUnparsed([]);
        setIgnored([]);
        setParseError(null);
        setActivePreset(null);
        setRightNowSelected(false);
        setNewArtistsOnly(false);
        setSeed({ kind: "track", id: latestResonant.trackId, label: latestResonant.title });
        if (!config?.isActive && !isStarting) setStarterAutoStart(true);
        if (myMixPreferencesRef.current) {
            setMyMixPreferences(null);
            myMixWasSelectedRef.current = true;
            invalidateMyMixCoverage();
            setMyMixSaveMessage(null);
        }
        scheduleReplan();
    };

    /**
     * "New artists in <your top family>" (#2249): that family's Sounds starter, limited to artists
     * the listener has never played. The limit is a removable "New artists only" chip.
     */
    const handleSelectNewArtists = () => {
        if (!newArtistsPreset) return;
        handleSelectPreset(newArtistsPreset);
        starterRef.current = { row: "for_you", id: "new_artists", edited: false };
        setNewArtistsOnly(true);
    };

    const handleMyMixChange = (next: AgentMyMixPreferences) => {
        setMyMixPreferences(next);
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
                ? `Saved ${appliedCount} preferences; ${ignoredCount} were not accepted.`
                : `Saved ${appliedCount} preferences for future recommendations.`;
            setMyMixSaveMessage(message);
            addToast({
                type: ignoredCount > 0 ? "info" : "success",
                title: ignoredCount > 0 ? "Some preferences were not saved" : "Taste Memory updated",
                message,
            });
        } catch (error) {
            const message = error instanceof Error ? error.message : "Unable to save these preferences.";
            setMyMixSaveMessage(`Couldn't save these preferences. ${message}`);
            addToast({ type: "error", title: "Couldn't save to Taste Memory", message });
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
            const message = error instanceof Error ? error.message : "Unable to save this setting.";
            setExplicitError(`Couldn't save this setting. ${message}`);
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

    // While a just-started session's picks are on their way (#2749), the live events bring them
    // (below); history is fetched a few times, backed off, in case an event was missed; never polled.
    useEffect(() => {
        if (!awaitingAutoplayId) return;
        const startVersion = initialMixCoverageVersionRef.current;
        const refreshInitialCoverage = () => {
            if (
                startVersion !== null &&
                startVersion === myMixEditVersionRef.current &&
                myMixPreferencesRef.current
            ) {
                void refreshMyMixCoverage(awaitingAutoplayId);
            }
        };
        refreshInitialCoverage();
        const catchUps = FIRST_PICKS_CATCH_UP_MS.map((delay) => setTimeout(() => {
            void refetchHistory();
            refreshInitialCoverage();
        }, delay));
        const giveUp = setTimeout(() => {
            if (awaitingAutoplayRef.current !== awaitingAutoplayId) return;
            clearAwaitingAutoplay();
            addToast({
                type: "info",
                title: "The DJ found nothing to play yet",
                message: "Try other filters, or start a session with another quick start.",
            });
        }, AUTOPLAY_MAX_WAIT_MS);
        return () => {
            catchUps.forEach(clearTimeout);
            clearTimeout(giveUp);
        };
    }, [awaitingAutoplayId, refetchHistory, clearAwaitingAutoplay, addToast, refreshMyMixCoverage]);

    // Picks recorded, or a DJ decision, for a session the panel is waiting on: fetch the picks, or
    // show that the run failed (#2749).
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
    // live event was missed (#2749).
    useEffect(() => {
        if (!refiningSessionId) return;
        const timers = REFINEMENT_CATCH_UP_MS.map((delay) => setTimeout(() => void refetchHistory(), delay));
        return () => timers.forEach(clearTimeout);
    }, [refiningSessionId, refetchHistory]);

    // Picks that follow the first ones join the playing DJ set, once (#2749).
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
            const current = latestRef.current?.player;
            if (resolved.length === 0 || !live || live.sessionId !== refinement.sessionId || !current) return;
            await saveTracksMetadata(resolved, "remote");
            const batch = current.addTracksToQueue(resolved);
            const added = (batch?.added ?? resolved).map((track) => track.catalogTrackId || track.id);
            addDjSetTracks(added, pickNotesFromLicenses(session.licenses));
        })().catch((error: unknown) => {
            console.warn("AI DJ could not add the refined picks", error);
        });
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
        void playDjTracks(
            sessionId,
            firstIds,
            pickNotesFromLicenses(session.licenses),
        ).then((queued) => {
            const clock = firstTrackClockRef.current;
            if (queued === 0 || clock?.sessionId !== sessionId) return;
            firstTrackClockRef.current = null;
            // Time to first track (#2749): from Start to the first DJ track queued for play.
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

    const handleWizardComplete = async (data: {
        name: string;
        vibes: string[];
        monthlyCapUsd: number;
    }) => {
        await createConfig(data);
        setWizardOpen(false);
        void recordProductAnalytics(token, "onboarding.completed", {
            source: "agent_setup",
            subjectType: "agent_config",
            payload: {
                flow: "agent",
                vibeCount: data.vibes.length,
                walletEnabled: false,
                monthlyCapUsd: data.monthlyCapUsd,
            },
        });
        addToast({
            type: "success",
            title: "DJ Activated",
            message: `${data.name} is ready to curate!`,
        });
    };

    const handleToggle = async () => {
        if (config?.isActive) {
            const stoppedSessionId = openSessionId;
            const stoppedSession = stoppedSessionId ? sessions.find((session) => session.id === stoppedSessionId) : null;
            await stopSession();
            // Stopping the session stops the DJ adding picks to the player.
            setDjSet(null);
            clearAwaitingAutoplay();
            setRefinement(null);
            firstTrackClockRef.current = null;
            setRunFailedSessionId(null);
            if (replanTimerRef.current) clearTimeout(replanTimerRef.current);
            replanTimerRef.current = null;
            replanSeqRef.current += 1;
            setIsReplanning(false);
            setPickCoverage(null);
            invalidateMyMixCoverage();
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
                title: "Session Stopped",
                message: "Your DJ has paused.",
            });
            // Refetch history to show the completed session
            setTimeout(() => refetchHistory(), 500);
        } else {
            // The sentence is still being read: starting now would ignore it.
            if (isParsing) return;
            const preset = activePreset;
            const starter = myMixPreferences
                ? { row: "for_you", id: "my_mix", edited: false }
                : rightNowActive
                    ? { row: "for_you", id: "right_now", edited: false }
                    : starterRef.current;
            // Optional filters in use: Energy set from the Adjust row, and the explicit choice.
            const optionalFilters = [
                ...(energyAdjustedRef.current && !myMixPreferences && request?.energy ? ["energy"] : []),
                ...((explicitPending ?? config?.allowExplicit ?? false) ? ["explicit"] : []),
                ...(fillSimilar && offersFillSimilar ? ["fill_similar"] : []),
                ...(newArtistsOnly && !myMixPreferences ? ["new_artists"] : []),
                ...(tempoAdjustedRef.current && !myMixPreferences && request?.bpm ? ["tempo"] : []),
                ...(discovery !== "mixed" ? ["discovery"] : []),
            ];
            const startedFrom: SessionStartedFrom = myMixPreferences
                ? "my_mix"
                : preset ? "preset" : hasFilters(request) ? "prompt" : rightNowActive ? "right_now" : "plain";
            // A preset or a typed request steers this session only: it travels as
            // session preferences and never overwrites the vibes saved in Settings.
            const preferences = myMixPreferences
                ? {
                    myMix: { ...myMixPreferences, context: getMyMixLocalContext() },
                    // Mixed is the server's default, so only a changed Discovery is sent with a start (#2327).
                    ...(discovery !== "mixed" ? { discovery } : {}),
                }
                // A session with no filters carries the coarse time-of-day bucket only (#2245).
                : withRightNowContext(buildSessionPreferences({
                    activePreset: preset,
                    request,
                    sentence: parsedSentence,
                    artists,
                    seed,
                    fillSimilar: fillSimilar && offersFillSimilar,
                    newArtists: newArtistsOnly,
                    discovery,
                }));
            try {
                setIsStarting(true);
                const startedAt = performance.now();
                const result = await startSession(preferences ? { preferences } : undefined);
                if (result?.sessionId) {
                    const outcome = startOutcome(result);
                    setRunFailedSessionId(outcome === "failed" ? result.sessionId : null);
                    firstTrackClockRef.current = outcome === "failed" || outcome === "empty"
                        ? null
                        : { sessionId: result.sessionId, startedAt, fromStartReply: outcome === "play" };
                    setRefinement(result.refining
                        ? { sessionId: result.sessionId, seen: new Set(result.firstTrackIds ?? []), until: Date.now() + REFINEMENT_MAX_WAIT_MS }
                        : null);
                    // The listener has moved on: the first-session tip does not come back (#2327).
                    handleDismissTip();
                    setActiveSessionId(result.sessionId);
                    initialMixCoverageVersionRef.current = myMixPreferences
                        ? myMixEditVersionRef.current
                        : null;
                    if (outcome === "play" || outcome === "wait") beginAwaitingAutoplay(result.sessionId);
                    if (outcome === "empty") {
                        // The run worked and nothing matched: the same guidance as before, at once.
                        addToast({
                            type: "info",
                            title: "The DJ found nothing to play yet",
                            message: "Try other filters, or start a session with another quick start.",
                        });
                    }
                    // The first picks are already recorded: fetch them now, no polling (#2749).
                    if (outcome === "play") void refetchHistory();
                    if (!myMixPreferences) myMixWasSelectedRef.current = false;
                }
                // Filter kinds and counts only: never the typed sentence or the filter values.
                void recordProductAnalytics(token, "agent.session_started", {
                    // Every start comes from the prompt's button (#2237), so the
                    // command-bar source no longer applies to starts; `startedFrom`
                    // still tells a plain start from a described one.
                    source:
                        startedFrom === "preset" ? "agent_session_intent_panel" : "agent_session_prompt",
                    subjectType: "agent_session",
                    subjectId: result?.sessionId,
                    payload: {
                        surface: ANALYTICS_SURFACE,
                        startedFrom,
                        // Seeded sessions (#2244): the kind only, never the id or the label.
                        seedKind: !myMixPreferences ? seed?.kind : undefined,
                        intent: preset?.intent,
                        intentName: preset?.name,
                        energy: preset?.preferences.energy,
                        mood: preset?.preferences.mood,
                        queueStyle: preset?.queueStyle,
                        requestFilterKeys: requestFilterKeys(request),
                        unparsedCount: unparsed.length,
                        ignoredKeys: ignored,
                        // Where the filters began (#2249); ids and flags only, never the sentence.
                        starterRow: starter?.row,
                        starterId: starter?.id,
                        starterEdited: starter?.edited,
                        optionalFilters,
                    },
                });
                addToast({
                    type: "info",
                    title: "Session Started",
                    message: preset
                        ? `${preset.name} is now guiding the queue.`
                        : startedFrom === "my_mix"
                          ? "My Mix is now guiding the queue."
                        : startedFrom === "right_now"
                          ? "Your DJ is following your habits for this time of day."
                        : startedFrom === "prompt"
                          ? "Your DJ is following your filters and will start playing shortly."
                          : "Your DJ is picking tracks and will start playing shortly.",
                });
                // The first picks came with the reply, or follow as live events (#2749).
            } finally {
                setIsStarting(false);
            }
        }
    };

    // Start the session a queued seed asked for, once the DJ is loaded and the seed is in the
    // prompt. A live session already re-planned around the seed, and a listener with no DJ yet
    // keeps the chip for after setup. The flag is cleared first, so it starts at most once.
    useEffect(() => {
        if (!seedAutoStart || isLoading) return;
        if (!config || config.isActive || !seed) {
            setSeedAutoStart(false);
            return;
        }
        if (isParsing || isStarting || isReplanning) return;
        setSeedAutoStart(false);
        // Nobody pressed a button here, so a failed start must say so rather than leave the page idle.
        handleToggle().catch((error: unknown) => {
            addToast({
                type: "error",
                title: "Couldn't start the DJ",
                message: error instanceof Error ? error.message : "Press Start session to try again.",
            });
        });
        // handleToggle is rebuilt every render and reads that render's state; these are what gate it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [seedAutoStart, isLoading, config, seed, isParsing, isStarting, isReplanning]);

    const handleSelectPreset = (preset: SessionPreset) => {
        // A starter writes its sentence into the prompt and shows the filters that sentence
        // reads as, without waiting for the parser. The listener can edit either.
        cancelParse();
        setRightNowSelected(false);
        setNewArtistsOnly(false);
        setText(preset.sentence);
        // An Energy chosen in the Adjust row combines with the starter instead of being lost.
        const adjustedEnergy = energyAdjustedRef.current ? (request?.energy ?? null) : null;
        // So does a Tempo range set there (#2327).
        const adjustedBpm = tempoAdjustedRef.current ? (request?.bpm ?? null) : null;
        const starterRequest = requestFromPreset(preset);
        setRequest({
            ...starterRequest,
            ...(adjustedEnergy ? { energy: adjustedEnergy } : {}),
            ...(adjustedBpm ? { bpm: adjustedBpm } : {}),
        });
        // A starter's canned sentence is not sent; its filters and intent are the session.
        setParsedSentence(null);
        setArtists([]);
        setUnparsed([]);
        setIgnored([]);
        setParseError(null);
        setActivePreset(preset);
        starterRef.current = { row: starterRowOf(preset), id: preset.intent, edited: false };
        if (!config?.isActive && !isStarting) setStarterAutoStart(true);
        if (myMixPreferences) {
            setMyMixPreferences(null);
            myMixWasSelectedRef.current = true;
            invalidateMyMixCoverage();
            setMyMixSaveMessage(null);
        }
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
                    <span>Loading your DJ…</span>
                </div>
            ) : !config ? (
                <div className="aid-empty">
                    <div className="aid-empty-icon">🤖</div>
                    <h2>Set up your DJ</h2>
                    <p>Name your DJ and it will build listening sessions around your mood, explaining why each pick fits.</p>
                    <button className="aid-primary-btn" onClick={() => setWizardOpen(true)}>
                        Set up your DJ
                    </button>
                </div>
            ) : (
                <>
                    {/* #2747: on a wide page the session setup is the left column and the DJ's status
                        with Now & Up next the right one, kept in view while the setup scrolls. On a
                        narrow page they stack: status, setup, then Now & Up next. */}
                    <div className="aid-layout" data-testid="agent-session-layout">
                        <div className="aid-layout-status">
                            <AgentCommandBar name={config.name} isLive={config.isActive} onStop={() => handleToggle()} />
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
                                        ? { example: FIRST_SESSION_TIP_EXAMPLE, onTry: handleTryTip, onDismiss: handleDismissTip }
                                        : undefined
                                }
                                unparsed={unparsed}
                                ignored={ignored}
                                coverage={config.isActive ? coverage : null}
                                isParsing={isParsing}
                                parseError={parseError}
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
                                            familyName: newArtistsPreset.name,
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
                            {runFailedSessionId && runFailedSessionId === openSessionId && config.isActive ? (
                                // A run that failed (#2749): calm, with a retry; what already plays keeps playing.
                                <p className="aid-run-notice" role="status" data-testid="agent-run-failed">
                                    <span>
                                        {liveDjSet?.sessionId === openSessionId
                                            ? "Your DJ couldn't choose more tracks just now. What's queued keeps playing."
                                            : "Your DJ couldn't choose tracks just now."}
                                    </span>
                                    <button
                                        type="button"
                                        className="aid-run-notice-retry"
                                        disabled={isReplanning}
                                        onClick={() => {
                                            setRunFailedSessionId(null);
                                            void replanUpcoming({ playIfIdle: true });
                                        }}
                                    >
                                        Try again
                                    </button>
                                </p>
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
                                starting={isStarting || awaitingAutoplayId !== null}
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
                            {!journalLoading && radarLine.kind !== "none" && (
                                <div className="aid-discovery-banner">
                                    {radarLine.kind === "session" ? (
                                        <>
                                            <span>
                                                From this session:{" "}
                                                {radarLine.saved > 0 && <><strong>{radarLine.saved}</strong> saved</>}
                                                {radarLine.saved > 0 && radarLine.replayed > 0 && ", "}
                                                {radarLine.replayed > 0 && <><strong>{radarLine.replayed}</strong> replayed</>}
                                            </span>
                                            <Link href="/sonic-radar" className="aid-ghost-btn">Sonic Radar →</Link>
                                        </>
                                    ) : (
                                        <>
                                            <span>
                                                <strong>{radarLine.count}</strong> {radarLine.count === 1 ? "track" : "tracks"} you played through this week {radarLine.count === 1 ? "is" : "are"} one save away from your Sonic Radar
                                            </span>
                                            <Link href="/sonic-radar" className="aid-ghost-btn">Review them →</Link>
                                        </>
                                    )}
                                </div>
                            )}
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
                            const plan = replayPlanFor(session);
                            return plan ? () => handlePlayAgain(plan) : null;
                        }}
                    />

                    <p className="aid-taste-hint">
                        Rename your DJ or change its vibes in{" "}
                        <Link href="/settings?section=dj">Settings → AI DJ</Link>.
                    </p>
                </>
            )}

            {wizardOpen && (
                <AgentSetupWizard
                    onComplete={handleWizardComplete}
                    onClose={() => setWizardOpen(false)}
                />
            )}
        </div>
    );
}

/** A Discovery level from a stored preference; anything else is the default, Mixed. */
function discoveryLevelOf(value: unknown): AgentDiscoveryLevel {
    return value === "familiar" || value === "new" ? value : "mixed";
}

export type StarterRow = "moments" | "sounds" | "for_you";

/** The analytics name of the row a starter sits in. */
function starterRowOf(preset: SessionPreset): StarterRow {
    return preset.group === "mood" ? "moments" : "sounds";
}

export type SessionStartedFrom = "preset" | "prompt" | "plain" | "my_mix" | "right_now";

export { buildPickPreferences, buildSessionPreferences, toIntentPreferences };
