import type { AgentNextPreferences } from "./api";
import { chipsFromRequest } from "./agentSessionRequest";
import { presetNameLabel } from "./djPresetLabels";
import type { Translator } from "../i18n/translator";

/** Longest summary the player queue header shows (#2312). */
export const DJ_SET_SUMMARY_MAX_LENGTH = 60;

const MAX_TERMS = 3;

function titleCase(value: string): string {
    return value.length === 0 ? value : value[0].toUpperCase() + value.slice(1);
}

function clip(text: string): string {
    return text.length > DJ_SET_SUMMARY_MAX_LENGTH ? `${text.slice(0, DJ_SET_SUMMARY_MAX_LENGTH - 1).trimEnd()}…` : text;
}

function clean(value: unknown): string {
    return typeof value === "string" ? value.trim() : "";
}

/**
 * A short plain line saying what the live DJ set was asked for, for the player
 * queue header (#2312): the seed ("From <label>"), else the request's genres,
 * moods, energy and tempo, else the session's own genres, mood and energy, else
 * the session intent. It reads the set's stored preferences only, which never
 * hold the typed sentence (`requestText` is stripped before storage), and it
 * ignores that field even if it were present.
 */
export function describeDjSetRequest(preferences: AgentNextPreferences | null | undefined, t: Translator<"Dj">): string {
    if (!preferences) return t("filter.live");

    const seedLabel = clean(preferences.seed?.label);
    if (seedLabel) return clip(t("filter.fromShort", { label: seedLabel }));

    const fromRequest = chipsFromRequest(preferences.request, t)
        .map((chip) => chip.label)
        .slice(0, MAX_TERMS + 2);
    if (fromRequest.length > 0) return clip(fromRequest.join(" · "));

    const seen = new Set<string>();
    const genres = (preferences.genres ?? [])
        .map(clean)
        .filter((genre) => {
            const key = genre.toLowerCase();
            if (!genre || seen.has(key)) return false;
            seen.add(key);
            return true;
        })
        .slice(0, MAX_TERMS)
        .map(titleCase);
    const parts = [...genres];
    const mood = clean(preferences.mood);
    if (mood) parts.push(t("filter.mood", { mood: titleCase(mood) }));
    if (preferences.energy) parts.push(t("filter.energy", { energy: preferences.energy }));
    if (parts.length > 0) return clip(parts.join(" · "));

    const intent = clean(preferences.sessionIntentName);
    return intent ? clip(presetNameLabel(intent, t)) : t("filter.live");
}
