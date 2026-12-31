import type { AgentSession } from "../../lib/api";
import type { AgentSessionRequest } from "../../lib/api";
import type { Translator } from "../../i18n/translator";
import { describeSessionFilters } from "./AgentHistoryCard";
import { SESSION_PRESETS, plainPresetLabel, type SessionPreset } from "./sessionPresetData";

/** One tap to start again from the last session's filters (#2750). */
export type ResumePlan = {
    sessionId: string;
    /** The filters as Session History names them, e.g. "Late night · Low energy". */
    label: string;
    /** The starter it used, when it was one of today's starters. */
    preset: SessionPreset | null;
    /**
     * The stored filters: with a starter, its energy and tempo as the session had them; otherwise
     * every filter (empty for a "Saved taste" session).
     */
    request: AgentSessionRequest;
};

/**
 * A plan to start a session again from its stored filters (#2751 Play again). A seeded session
 * (its seed id is never stored), My Mix (its lanes are shaped first), a session from before
 * filters were stored, and a starter that no longer exists are not offered.
 */
export function replayPlanFor(session: AgentSession, t: Translator<"Dj">): ResumePlan | null {
    const filters = session.filters;
    if (!filters || filters.seed || filters.myMix) return null;
    const summary = describeSessionFilters(filters, t);
    if (!summary) return null;
    const presetName = filters.presetName?.trim() ? plainPresetLabel(filters.presetName.trim()) : null;
    const preset = presetName ? SESSION_PRESETS.find((candidate) => candidate.name === presetName) ?? null : null;
    if (presetName && !preset) return null;
    const request: AgentSessionRequest = {
        genres: [...(filters.genres ?? [])],
        moods: [...(filters.moods ?? [])],
        energy: filters.energy ?? null,
        bpm: filters.tempoBpm ?? null,
    };
    return { sessionId: session.id, label: summary.text, preset, request };
}

/** The newest ended session, when it can be started again (#2750). */
export function resumePlanFrom(sessions: readonly AgentSession[], t: Translator<"Dj">): ResumePlan | null {
    const last = sessions.find((session) => Boolean(session.endedAt));
    return last ? replayPlanFor(last, t) : null;
}
