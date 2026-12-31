"use client";
import { useLocale, useTranslations } from "next-intl";
import { formatDate } from "../../i18n/format";
import type { Translator } from "../../i18n/translator";

import Link from "next/link";
import { useState } from "react";
import type { AgentSession, AgentSessionFilters } from "../../lib/api";
import { isUsefulReason } from "../../lib/agentUpNext";
import { createSessionPlaylist } from "../../lib/playlistStore";
import { presetNameLabel } from "../../lib/djPresetLabels";
import { pickReasonCodeText, pickReasonText } from "../../lib/djPickReasonText";
import { plainPresetLabel } from "./sessionPresetData";

type Props = {
    /** Most recent sessions, capped by the backend history limit. */
    sessions: AgentSession[];
    /** Lifetime session count; may exceed `sessions.length`. */
    totalCount: number;
    /** Lifetime count of tracks the DJ has picked across all sessions. */
    totalTracks?: number;
    isLoading: boolean;
    /**
     * #2751: how to start a session again with the same filters, or null when that session
     * cannot be replayed (seeded, My Mix, or while another session is live).
     */
    playAgainFor?: (session: AgentSession) => (() => void) | null;
};

/** Sessions shown before "See all" (#2751). */
export const HISTORY_PREVIEW_COUNT = 3;

function formatStartedAt(iso: string, locale: string) {
    return formatDate(iso, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }, locale);
}

/**
 * #2751: listening time, not the gap to the next session's start. Null when it is unknown, so the
 * row leaves it out instead of guessing.
 */
export function formatListened(ms: number | null | undefined, t: Translator<"Dj">): string | null {
    if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return null;
    const mins = Math.floor(ms / 60000);
    if (mins < 1) return t("history.underMinute");
    if (mins < 60) return t("history.minutes", { count: mins });
    return t("history.hours", { hours: Math.floor(mins / 60), minutes: mins % 60 });
}

/** The row title: the starter's name, else the first filter, else "Saved taste". */
export function sessionTitle(filters: AgentSession["filters"], t: Translator<"Dj">): string {
    if (filters?.myMix) return t("history.myMix");
    const summary = describeSessionFilters(filters, t);
    if (!summary) return t("history.sessionFallback");
    return summary.preset ?? summary.rest[0] ?? t("history.savedTaste");
}

/** The session's picks in the order they played (My Mix keeps its ordered batch). */
export function sessionTrackIds(session: AgentSession): string[] {
    const ids = session.mixTrackIds?.length
        ? session.mixTrackIds
        : session.licenses.map((license) => license.track?.id ?? license.trackId);
    return [...new Set(ids.filter(Boolean))];
}

/** The name a saved session playlist gets, e.g. "AI DJ: Late night (Nov 30)". */
export function sessionPlaylistName(session: AgentSession, locale: string, t: Translator<"Dj">): string {
    const day = formatDate(session.startedAt, { month: "short", day: "numeric" }, locale);
    return t("history.playlistName", { title: sessionTitle(session.filters, t), day });
}

function describeTempo(tempo: NonNullable<AgentSessionFilters["tempoBpm"]>, t: Translator<"Dj">) {
    const { min, max } = tempo;
    if (min !== null && max !== null) return min === max ? `${min} BPM` : t("filter.bpmRange", { min, max });
    if (min !== null) return t("history.bpmFrom", { min });
    if (max !== null) return t("history.bpmTo", { max });
    return null;
}

/** The one-line summary of a session's own filters; null for sessions that predate them. */
export function describeSessionFilters(
    filters: AgentSessionFilters | null | undefined,
    t: Translator<"Dj">,
): { preset: string | null; rest: string[]; text: string } | null {
    if (!filters) return null;
    // Sessions recorded under an earlier brand name show today's plain label (#2249).
    const storedPreset = filters.presetName?.trim() || null;
    const preset = storedPreset ? presetNameLabel(plainPresetLabel(storedPreset), t) : null;
    const rest: string[] = [];
    if (filters.genres?.length) rest.push(filters.genres.join(" \u00B7 "));
    if (filters.moods?.length) rest.push(filters.moods.join(" \u00B7 "));
    if (filters.energy) rest.push(t("filter.energy", { energy: filters.energy }));
    const tempo = filters.tempoBpm ? describeTempo(filters.tempoBpm, t) : null;
    if (tempo) rest.push(tempo);
    if (filters.myMix) rest.push(t("history.myMix"));
    // What the session was seeded from (#2244): kind and label as stored.
    if (filters.seed?.label) rest.unshift(t("history.seededFrom", { kind: filters.seed.kind, label: filters.seed.label }));
    if (!preset && rest.length === 0) rest.push(t("history.savedTaste"));
    if (filters.explicit) rest.push(t("history.explicit"));
    const text = [...(preset ? [preset] : []), ...rest].join(" \u00B7 ");
    return { preset, rest, text };
}

/** Why a track was picked, in plain words; who chose it when no reason was kept. */
export function recommendationText(
    recommendation: AgentSession["licenses"][number]["recommendation"],
    t: Translator<"Dj">,
): string {
    const reasons = (recommendation?.recommendation?.explanation ?? [])
        .filter(isUsefulReason)
        .slice(0, 2)
        .map((line) => pickReasonText(line, t));
    if (reasons.length > 0) return reasons.join(" \u00B7 ");
    return (
        pickReasonCodeText(recommendation?.reason, t) ??
        t(recommendation?.runtime === "llm" ? "upNext.sourceAi" : "upNext.sourceUnknown")
    );
}

function SessionFiltersLine({ filters }: { filters: AgentSession["filters"] }) {
    const t = useTranslations("Dj");
    const summary = describeSessionFilters(filters, t);
    if (!summary) return null;
    return (
        <span className="aid-history-filters" title={summary.text}>
            {summary.preset && <strong className="aid-history-filters-preset">{summary.preset}</strong>}
            {summary.preset && summary.rest.length > 0 ? " \u00B7 " : ""}
            {summary.rest.join(" \u00B7 ")}
        </span>
    );
}

function CoverMosaic({ session }: { session: AgentSession }) {
    const covers = session.licenses
        .map((license) => license.track.release?.artworkUrl)
        .filter((url): url is string => Boolean(url));
    const unique = [...new Set(covers)].slice(0, 4);
    if (unique.length === 0) {
        return <div className="aid-history-cover aid-history-cover--empty" aria-hidden="true">{"\u266B"}</div>;
    }
    return (
        <div className={`aid-history-cover aid-history-cover--${unique.length >= 4 ? 4 : 1}`} aria-hidden="true">
            {(unique.length >= 4 ? unique : unique.slice(0, 1)).map((url) => (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img key={url} src={url} alt="" width={48} height={48} loading="lazy" />
            ))}
        </div>
    );
}

type SaveState = { status: "saving" } | { status: "saved"; playlistId: string } | { status: "error"; message: string };

function HistoryHeader({ totalCount }: { totalCount: number }) {
    const t = useTranslations("Dj");
    return (
        <div className="aid-card-header">
            <div className="aid-card-title-row">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                </svg>
                <span className="aid-card-title">{t("history.title")}</span>
            </div>
            {totalCount > 0 && <span className="aid-count-badge">{totalCount}</span>}
        </div>
    );
}

export default function AgentHistoryCard({ sessions, totalCount, totalTracks, isLoading, playAgainFor }: Props) {
    const locale = useLocale();
    const t = useTranslations("Dj");
    const tHistory = useTranslations("AgentHistory");
    const [showAll, setShowAll] = useState(false);
    const [saves, setSaves] = useState<Record<string, SaveState>>({});

    if (isLoading) {
        return (
            <div className="aid-card aid-card--history">
                <HistoryHeader totalCount={0} />
                <div className="aid-history-loading" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <div className="aid-skeleton" style={{ height: 56 }} />
                    <div className="aid-skeleton" style={{ height: 56 }} />
                </div>
            </div>
        );
    }

    const saveAsPlaylist = async (session: AgentSession) => {
        if (saves[session.id]?.status === "saving") return;
        setSaves((current) => ({ ...current, [session.id]: { status: "saving" } }));
        try {
            const playlist = await createSessionPlaylist(sessionPlaylistName(session, locale, t), sessionTrackIds(session));
            setSaves((current) => ({ ...current, [session.id]: { status: "saved", playlistId: playlist.id } }));
        } catch (error) {
            const message = error instanceof Error && error.message ? error.message : t("history.saveFailed");
            setSaves((current) => ({ ...current, [session.id]: { status: "error", message } }));
        }
    };

    const visible = showAll ? sessions : sessions.slice(0, HISTORY_PREVIEW_COUNT);

    return (
        <div className="aid-card aid-card--history">
            <HistoryHeader totalCount={totalCount} />

            {totalCount > 0 && totalTracks !== undefined && (
                <p className="aid-history-window-note" data-testid="agent-history-lifetime">
                    {t("history.lifetime", { sessions: totalCount, tracks: totalTracks })}
                </p>
            )}

            {sessions.length === 0 ? (
                <div className="aid-history-empty">
                    <div className="aid-history-empty-icon">{"\u{1F3B5}"}</div>
                    <p>{t("history.empty")}</p>
                </div>
            ) : (
                <>
                    <ul className="aid-history-list" data-testid="agent-history-list">
                        {visible.map((session) => {
                            const title = sessionTitle(session.filters, t);
                            const trackCount = session.licenses.length;
                            const listened = formatListened(session.listenedMs, t);
                            const live = !session.endedAt;
                            const playAgain = live ? null : playAgainFor?.(session) ?? null;
                            const save = saves[session.id];
                            const canSave = trackCount > 0 && save?.status !== "saved";
                            return (
                                <li key={session.id} className="aid-history-item" data-testid="agent-history-item">
                                    <div className="aid-history-row">
                                        <CoverMosaic session={session} />
                                        <div className="aid-history-info">
                                            <span className="aid-history-title">
                                                {title}
                                                {live && <span className="aid-live-badge">{t("history.live")}</span>}
                                            </span>
                                            <span className="aid-history-meta">
                                                {[
                                                    formatStartedAt(session.startedAt, locale),
                                                    tHistory("trackCount", { count: trackCount }),
                                                    ...(listened ? [listened] : []),
                                                ].join(" \u00B7 ")}
                                            </span>
                                        </div>
                                        {(playAgain || canSave) && (
                                            <div className="aid-history-actions">
                                                {playAgain && (
                                                    <button
                                                        type="button"
                                                        className="aid-history-action aid-history-action--primary"
                                                        onClick={playAgain}
                                                        aria-label={t("history.playAgainNamed", { title })}
                                                    >
                                                        {t("history.playAgain")}
                                                    </button>
                                                )}
                                                {canSave && (
                                                    <button
                                                        type="button"
                                                        className="aid-history-action"
                                                        onClick={() => void saveAsPlaylist(session)}
                                                        disabled={save?.status === "saving"}
                                                        aria-label={t("history.saveNamed", { title })}
                                                    >
                                                        {t(save?.status === "saving" ? "history.saving" : "history.save")}
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    {save?.status === "saved" && (
                                        <p className="aid-history-status" role="status">
                                            {t("history.saved")}{" "}
                                            <Link href={`/library?tab=playlists&playlist=${encodeURIComponent(save.playlistId)}`}>
                                                {t("history.openPlaylist")}
                                            </Link>
                                        </p>
                                    )}
                                    {save?.status === "error" && (
                                        <p className="aid-history-status aid-history-status--error" role="alert">
                                            {save.message}
                                        </p>
                                    )}
                                    {(trackCount > 0 || session.filters) && (
                                        <details className="aid-history-more">
                                            <summary>{t("history.details")}</summary>
                                            <SessionFiltersLine filters={session.filters} />
                                            {trackCount > 0 && (
                                                <div className="aid-history-details">
                                                    {session.licenses.map((lic) => (
                                                        <Link
                                                            key={lic.id}
                                                            href={`/release/${lic.track.releaseId}`}
                                                            className="aid-history-license"
                                                        >
                                                            <div className="aid-history-lic-art">
                                                                {lic.track.release?.artworkUrl ? (
                                                                    /* eslint-disable-next-line @next/next/no-img-element */
                                                                    <img src={lic.track.release.artworkUrl} alt="" width={40} height={40} loading="lazy" />
                                                                ) : (
                                                                    <div className="aid-history-lic-art-ph">{"\u266B"}</div>
                                                                )}
                                                            </div>
                                                            <div className="aid-history-lic-info">
                                                                <span className="aid-history-lic-track">{lic.track.title}</span>
                                                                <span className="aid-history-lic-artist">
                                                                    {lic.track.artist || lic.track.release?.title || t("history.unknownArtist")}
                                                                </span>
                                                                <span className="aid-taste-hint">{recommendationText(lic.recommendation, t)}</span>
                                                            </div>
                                                        </Link>
                                                    ))}
                                                </div>
                                            )}
                                        </details>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                    {sessions.length > HISTORY_PREVIEW_COUNT && (
                        <button
                            type="button"
                            className="aid-history-see-all"
                            aria-expanded={showAll}
                            onClick={() => setShowAll((value) => !value)}
                        >
                            {showAll ? t("history.showFewer") : t("history.seeAll", { count: sessions.length })}
                        </button>
                    )}
                    {totalCount > sessions.length && (
                        <p className="aid-history-window-note">
                            {t("history.window", { shown: sessions.length, total: totalCount })}
                        </p>
                    )}
                </>
            )}
        </div>
    );
}
