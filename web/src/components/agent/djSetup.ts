import {
    NEW_ARTISTS_CHIP_KEY,
    SEED_CHIP_KEY,
    emptyRequest,
    removeArtistChip,
    removeChip,
    requestFromPreset,
    setBpm,
    setEnergy,
} from "../../lib/agentSessionRequest";
import type {
    AgentDiscoveryLevel,
    AgentMyMixPreferences,
    AgentSessionEnergy,
    AgentSessionRequest,
    AgentSessionRequestIgnoredKey,
} from "../../lib/api";
import type { MessageKey } from "../../i18n/translator";
import type { DjSeed } from "../../lib/djSeed";
import type { ResumePlan } from "./djResume";
import { starterRowOf, type StarterOrigin } from "./djSessionStart";
import type { SessionPreset } from "./sessionPresetData";

/**
 * What the AI DJ setup holds before and during a session (#2752): the sentence and the chips read
 * from it, a starter, a seed, My Mix, Right now and the Fine-tune choices. Every change goes
 * through `reduceSetup`, so each listener action is one tested step. Timers, re-plans, analytics
 * and saving stay in the panel.
 */
export type SetupState = {
    /**
     * The typed sentence. It lives in memory only, never in the browser's storage, and the server
     * never stores or logs it: it is parsed into `request` and, while the chips stand, travels with
     * the session so the DJ can search by its meaning (#2241).
     */
    text: string;
    /** The sentence the current chips were read from; dropped once the chips are edited by hand. */
    parsedSentence: string | null;
    /** Catalog artists the sentence named (#2241). */
    artists: string[];
    /** What the session starts from (#2244); it stays for the whole session until removed. */
    seed: DjSeed | null;
    request: AgentSessionRequest | null;
    unparsed: string[];
    ignored: AgentSessionRequestIgnoredKey[];
    isParsing: boolean;
    /** What went wrong with the sentence, as a message the panel words. */
    parseError: MessageKey<"Dj"> | null;
    activePreset: SessionPreset | null;
    myMix: AgentMyMixPreferences | null;
    /** The listener picked the "Right now" starter (#2245). */
    rightNowSelected: boolean;
    /** "New artists only" (#2249). */
    newArtistsOnly: boolean;
    /** "Fill with similar sounds" (#2316). */
    fillSimilar: boolean;
    /** Familiar, Mixed or New (#2327). */
    discovery: AgentDiscoveryLevel;
    /** Energy was set from Fine-tune, not read from a sentence or a starter. */
    energyAdjusted: boolean;
    /** Tempo was set from Fine-tune (#2327). */
    tempoAdjusted: boolean;
    /** Where the filters began (#2249), for analytics; never the text itself. */
    starter: StarterOrigin | null;
};

export type SetupAction =
    | { type: "text_changed"; value: string }
    | {
          type: "parsed";
          sentence: string;
          request: AgentSessionRequest;
          artists: string[];
          unparsed: string[];
          ignored: AgentSessionRequestIgnoredKey[];
      }
    | { type: "parse_failed" }
    | { type: "parse_stopped" }
    | { type: "chip_removed"; chipKey: string }
    | { type: "energy_changed"; band: AgentSessionEnergy | null }
    | { type: "tempo_changed"; bpm: AgentSessionRequest["bpm"] }
    | { type: "discovery_changed"; discovery: AgentDiscoveryLevel }
    | { type: "fill_similar_changed"; enabled: boolean }
    | { type: "preset_selected"; preset: SessionPreset }
    | { type: "new_artists_selected"; preset: SessionPreset }
    | { type: "my_mix_selected"; preferences: AgentMyMixPreferences }
    | { type: "my_mix_changed"; preferences: AgentMyMixPreferences }
    | { type: "right_now_selected" }
    | { type: "more_like_selected"; seed: DjSeed }
    | { type: "resumed"; plan: ResumePlan }
    | { type: "seed_arrived"; seed: DjSeed };

export function initialSetup(
    stored: { fillSimilar?: boolean; discovery?: AgentDiscoveryLevel } = {},
): SetupState {
    return {
        text: "",
        parsedSentence: null,
        artists: [],
        seed: null,
        request: null,
        unparsed: [],
        ignored: [],
        isParsing: false,
        parseError: null,
        activePreset: null,
        myMix: null,
        rightNowSelected: false,
        newArtistsOnly: false,
        fillSimilar: stored.fillSimilar === true,
        discovery: stored.discovery ?? "mixed",
        energyAdjusted: false,
        tempoAdjusted: false,
        starter: null,
    };
}

function edited(starter: StarterOrigin | null): StarterOrigin | null {
    return starter ? { ...starter, edited: true } : null;
}

/**
 * Start the setup over for a For you choice or a Resume: the sentence, chips, starter and
 * Fine-tune edits go. The seed goes too unless `seed` is "keep". My Mix is the caller's choice.
 */
function startOver(
    state: SetupState,
    starter: StarterOrigin | null,
    request: AgentSessionRequest | null,
    seed: DjSeed | null | "keep",
): SetupState {
    return {
        ...state,
        text: "",
        request,
        parsedSentence: null,
        artists: [],
        seed: seed === "keep" ? state.seed : seed,
        unparsed: [],
        ignored: [],
        isParsing: false,
        parseError: null,
        activePreset: null,
        rightNowSelected: false,
        newArtistsOnly: false,
        energyAdjusted: false,
        tempoAdjusted: false,
        starter,
    };
}

/** A chip edit makes the filters the listener's own: the starter no longer describes them. */
function editRequest(state: SetupState, request: AgentSessionRequest, keepSentence: boolean): SetupState {
    return {
        ...state,
        // Removing a chip is the listener's own reading of the session: stop using the sentence's wording.
        parsedSentence: keepSentence ? state.parsedSentence : null,
        artists: keepSentence ? state.artists : [],
        request,
        activePreset: null,
        rightNowSelected: false,
        starter: edited(state.starter),
        myMix: null,
        isParsing: false,
        parseError: null,
    };
}

/**
 * A starter writes its sentence into the prompt and shows the filters it reads as, without
 * waiting for the parser. An Energy or Tempo chosen in Fine-tune combines with it.
 */
function selectPreset(state: SetupState, preset: SessionPreset): SetupState {
    const adjustedEnergy = state.energyAdjusted ? (state.request?.energy ?? null) : null;
    const adjustedBpm = state.tempoAdjusted ? (state.request?.bpm ?? null) : null;
    return {
        ...state,
        text: preset.sentence,
        request: {
            ...requestFromPreset(preset),
            ...(adjustedEnergy ? { energy: adjustedEnergy } : {}),
            ...(adjustedBpm ? { bpm: adjustedBpm } : {}),
        },
        // A starter's canned sentence is not sent; its filters and intent are the session.
        parsedSentence: null,
        artists: [],
        unparsed: [],
        ignored: [],
        isParsing: false,
        parseError: null,
        activePreset: preset,
        rightNowSelected: false,
        newArtistsOnly: false,
        myMix: null,
        starter: { row: starterRowOf(preset), id: preset.intent, edited: false },
    };
}

export function reduceSetup(state: SetupState, action: SetupAction): SetupState {
    switch (action.type) {
        case "text_changed": {
            const blank = !action.value.trim();
            const next: SetupState = {
                ...state,
                text: action.value,
                activePreset: null,
                rightNowSelected: false,
                // A new sentence replaces the Fine-tune energy and tempo.
                energyAdjusted: false,
                tempoAdjusted: false,
                starter: blank ? null : edited(state.starter),
                myMix: null,
            };
            if (!blank) return { ...next, isParsing: true };
            // Empty, not null: a live session's next picks then drop the old filters.
            return {
                ...next,
                request: emptyRequest(),
                parsedSentence: null,
                artists: [],
                unparsed: [],
                ignored: [],
                parseError: null,
                isParsing: false,
            };
        }
        case "parsed":
            return {
                ...state,
                request: action.request,
                parsedSentence: action.sentence,
                artists: action.artists,
                unparsed: action.unparsed,
                ignored: action.ignored,
                parseError: null,
            };
        case "parse_failed":
            // Keep the previous chips; the sentence itself is never echoed into the message.
            return { ...state, parseError: "prompt.parseFailed" };
        case "parse_stopped":
            return state.isParsing ? { ...state, isParsing: false } : state;
        case "chip_removed": {
            const { chipKey } = action;
            // Only the "New artists only" limit goes; the genre and the rest of the filters stay.
            if (chipKey === NEW_ARTISTS_CHIP_KEY) return { ...state, newArtistsOnly: false };
            // Removing the seed chip drops the seed; the filters and the sentence stay as they are.
            if (chipKey === SEED_CHIP_KEY) return { ...state, seed: null };
            const flags = {
                ...state,
                energyAdjusted: chipKey === "energy" ? false : state.energyAdjusted,
                tempoAdjusted: chipKey === "bpm" ? false : state.tempoAdjusted,
            };
            if (chipKey.startsWith("artist:")) {
                // Only this artist goes; the rest of the sentence still steers the session.
                return editRequest(
                    { ...flags, artists: removeArtistChip(state.artists, chipKey) },
                    state.request ?? emptyRequest(),
                    true,
                );
            }
            return state.request ? editRequest(flags, removeChip(state.request, chipKey), false) : flags;
        }
        case "energy_changed":
            // Energy combines with whatever is chosen: a starter stays selected, a sentence keeps its other filters.
            return {
                ...state,
                isParsing: false,
                energyAdjusted: action.band !== null,
                rightNowSelected: action.band !== null ? false : state.rightNowSelected,
                request: setEnergy(state.request ?? emptyRequest(), action.band),
                parseError: null,
            };
        case "tempo_changed":
            // Tempo edits the request's own BPM range, so it combines like Energy (#2327).
            return {
                ...state,
                isParsing: false,
                tempoAdjusted: action.bpm !== null,
                rightNowSelected: action.bpm !== null ? false : state.rightNowSelected,
                request: setBpm(state.request ?? emptyRequest(), action.bpm),
                parseError: null,
            };
        case "discovery_changed":
            return { ...state, discovery: action.discovery };
        case "fill_similar_changed":
            return { ...state, fillSimilar: action.enabled };
        case "preset_selected":
            return selectPreset(state, action.preset);
        case "new_artists_selected":
            // That family's Sounds starter, limited to artists the listener has never played (#2249).
            return {
                ...selectPreset(state, action.preset),
                starter: { row: "for_you", id: "new_artists", edited: false },
                newArtistsOnly: true,
            };
        case "my_mix_selected":
            // My Mix keeps a seed: it rides along with the mix.
            return {
                ...startOver(state, { row: "for_you", id: "my_mix", edited: false }, null, "keep"),
                myMix: action.preferences,
            };
        case "my_mix_changed":
            return { ...state, myMix: action.preferences };
        case "right_now_selected":
            // A session with no filters, weighted by this time of day's habits (#2245).
            return {
                ...startOver(state, { row: "for_you", id: "right_now", edited: false }, emptyRequest(), null),
                myMix: null,
                rightNowSelected: true,
            };
        case "more_like_selected":
            // A clean session seeded from the track that last resonated (#2249, #2244).
            return {
                ...startOver(state, { row: "for_you", id: "more_like", edited: false }, emptyRequest(), action.seed),
                myMix: null,
            };
        case "resumed": {
            // Resume restarts what the session had, not what Fine-tune holds now (#2750).
            const { plan } = action;
            const fresh = { ...state, energyAdjusted: false, tempoAdjusted: false };
            if (plan.preset) {
                const selected = selectPreset(fresh, plan.preset);
                const starterRequest = requestFromPreset(plan.preset);
                // The starter as the session ran it: its stored energy and tempo win over the defaults.
                return {
                    ...selected,
                    request: {
                        ...starterRequest,
                        energy: plan.request.energy ?? starterRequest.energy,
                        bpm: plan.request.bpm ?? starterRequest.bpm,
                    },
                };
            }
            return { ...startOver(fresh, null, plan.request, null), myMix: null };
        }
        case "seed_arrived":
            // A seeded session replaces My Mix and Right now, as typing a sentence does.
            return { ...state, seed: action.seed, rightNowSelected: false, myMix: null };
    }
}
