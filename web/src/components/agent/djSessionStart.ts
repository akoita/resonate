import { getMyMixLocalContext } from "../../lib/agentMyMix";
import { withRightNowContext } from "../../lib/agentRightNow";
import { hasFilters, requestFilterKeys } from "../../lib/agentSessionRequest";
import type {
    AgentDiscoveryLevel,
    AgentMyMixPreferences,
    AgentNextPreferences,
    AgentSessionRequest,
    AgentSessionRequestIgnoredKey,
} from "../../lib/api";
import type { Translator } from "../../i18n/translator";
import { presetNameLabel } from "../../lib/djPresetLabels";
import type { DjSeed } from "../../lib/djSeed";
import type { SessionPreset } from "./sessionPresetData";
import { buildSessionPreferences } from "./sessionPreferences";

export type StarterRow = "moments" | "sounds" | "for_you";

export type SessionStartedFrom = "preset" | "prompt" | "plain" | "my_mix" | "right_now";

export type StarterOrigin = { row: StarterRow; id: string; edited: boolean };

/** The analytics name of the row a starter sits in. */
export function starterRowOf(preset: SessionPreset): StarterRow {
    return preset.group === "mood" ? "moments" : "sounds";
}

/** What the AI DJ setup holds when the listener presses Start (#2752). */
export type SessionSetup = {
    preset: SessionPreset | null;
    request: AgentSessionRequest | null;
    /** The typed sentence the chips were read from, still in force (#2241). */
    sentence: string | null;
    artists: readonly string[];
    seed: DjSeed | null;
    myMix: AgentMyMixPreferences | null;
    rightNowActive: boolean;
    /** Where the filters began (#2249), unless My Mix or Right now stands for the session. */
    starter: StarterOrigin | null;
    energyAdjusted: boolean;
    tempoAdjusted: boolean;
    explicit: boolean;
    /** "Fill with similar sounds" is on and offered for this request (#2316). */
    fillSimilar: boolean;
    newArtists: boolean;
    discovery: AgentDiscoveryLevel;
    unparsedCount: number;
    ignored: AgentSessionRequestIgnoredKey[];
};

export type SessionStartPlan = {
    startedFrom: SessionStartedFrom;
    /** The session's own preferences; never the vibes saved in Settings. */
    preferences: AgentNextPreferences | undefined;
    /** The `agent.session_started` analytics: filter kinds and counts only, never the sentence or values. */
    analytics: { source: string; payload: Record<string, unknown> };
    toast: { title: string; message: string };
};

/** How a session starts from the setup: what it sends, what it records and what it says (#2752). */
export function planSessionStart(setup: SessionSetup, t: Translator<"Dj">): SessionStartPlan {
    const { preset, request, myMix } = setup;
    const starter: StarterOrigin | null = myMix
        ? { row: "for_you", id: "my_mix", edited: false }
        : setup.rightNowActive
            ? { row: "for_you", id: "right_now", edited: false }
            : setup.starter;
    // Optional filters in use: Energy and Tempo set from the Adjust row, the explicit choice, and so on.
    const optionalFilters = [
        ...(setup.energyAdjusted && !myMix && request?.energy ? ["energy"] : []),
        ...(setup.explicit ? ["explicit"] : []),
        ...(setup.fillSimilar ? ["fill_similar"] : []),
        ...(setup.newArtists && !myMix ? ["new_artists"] : []),
        ...(setup.tempoAdjusted && !myMix && request?.bpm ? ["tempo"] : []),
        ...(setup.discovery !== "mixed" ? ["discovery"] : []),
    ];
    const startedFrom: SessionStartedFrom = myMix
        ? "my_mix"
        : preset ? "preset" : hasFilters(request) ? "prompt" : setup.rightNowActive ? "right_now" : "plain";
    // A preset or a typed request steers this session only: it travels as session preferences
    // and never overwrites the vibes saved in Settings.
    const preferences: AgentNextPreferences | undefined = myMix
        ? {
            myMix: { ...myMix, context: getMyMixLocalContext() },
            // Mixed is the server's default, so only a changed Discovery is sent with a start (#2327).
            ...(setup.discovery !== "mixed" ? { discovery: setup.discovery } : {}),
        }
        // A session with no filters carries the coarse time-of-day bucket only (#2245).
        : withRightNowContext(buildSessionPreferences({
            activePreset: preset,
            request,
            sentence: setup.sentence,
            artists: setup.artists,
            seed: setup.seed,
            fillSimilar: setup.fillSimilar,
            newArtists: setup.newArtists,
            discovery: setup.discovery,
        }));
    return {
        startedFrom,
        preferences,
        analytics: {
            // Every start comes from the prompt's button (#2237); `startedFrom` tells a plain start
            // from a described one.
            source: startedFrom === "preset" ? "agent_session_intent_panel" : "agent_session_prompt",
            payload: {
                startedFrom,
                // Seeded sessions (#2244): the kind only, never the id or the label.
                seedKind: !myMix ? setup.seed?.kind : undefined,
                intent: preset?.intent,
                intentName: preset?.name,
                energy: preset?.preferences.energy,
                mood: preset?.preferences.mood,
                queueStyle: preset?.queueStyle,
                requestFilterKeys: requestFilterKeys(request),
                unparsedCount: setup.unparsedCount,
                ignoredKeys: setup.ignored,
                // Where the filters began (#2249); ids and flags only, never the sentence.
                starterRow: starter?.row,
                starterId: starter?.id,
                starterEdited: starter?.edited,
                optionalFilters,
            },
        },
        toast: {
            title: t("toast.startedTitle"),
            message: preset
                ? t("toast.startedPreset", { name: presetNameLabel(preset.name, t) })
                : startedFrom === "my_mix"
                  ? t("toast.startedMix")
                  : startedFrom === "right_now"
                    ? t("toast.startedRightNow")
                    : startedFrom === "prompt"
                      ? t("toast.startedPrompt")
                      : t("toast.startedPlain"),
        },
    };
}
