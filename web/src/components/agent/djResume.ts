import type { AgentSession } from "../../lib/api";
import type { AgentSessionRequest } from "../../lib/api";
import { describeSessionFilters } from "./AgentHistoryCard";
import { SESSION_PRESETS, plainPresetLabel, type SessionPreset } from "./sessionPresetData";

/** One tap to start again from the last session's filters (#2750). */
export type ResumePlan = {
    sessionId: string;
    /** The filters as Session History names them, e.g. "Late night · Energy low". */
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
 * The newest ended session that can be started again from its stored filters. A seeded session
 * (its seed id is never stored) and My Mix (its lanes are shaped first) are not offered, nor is a
 * session from before filters were stored.
 */
export function resumePlanFrom(sessions: readonly AgentSession[]): ResumePlan | null {
    const last = sessions.find((session) => Boolean(session.endedAt));
    const filters = last?.filters;
    if (!last || !filters || filters.seed || filters.myMix) return null;
    const summary = describeSessionFilters(filters);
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
    return { sessionId: last.id, label: summary.text, preset, request };
}
