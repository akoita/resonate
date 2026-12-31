"use client";

import Link from "next/link";
import type { AgentMixCoverage } from "../../lib/api";
import { artistProfileHref } from "../../lib/artistRoutes";
import { FollowArtistButton } from "../artist/FollowArtistButton";
import { TrackAboutPanel } from "../track/TrackAboutPanel";
import { AskDjBox } from "./AskDjBox";
import { myMixCoverageNotes } from "../../lib/agentMyMix";
import type { UpNextItem } from "../../lib/agentUpNext";
import { useId, useState, type ComponentProps, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { DjSteerView, UpNextBusy } from "./useDjUpNext";

type Props = {
    /** A DJ session is open. */
    sessionLive: boolean;
    /** The DJ track playing now; null when the player is elsewhere. */
    now: UpNextItem | null;
    /** The next DJ picks in the player queue. */
    upNext: UpNextItem[];
    busy: UpNextBusy;
    /** A calm one-line message (rate limit, nothing closer, ...). */
    notice?: string | null;
    /** Explicit null hides lane labels outside My Mix. */
    mixCoverage?: AgentMixCoverage | null;
    onSkip: () => void;
    onNotThis: (item: UpNextItem) => void;
    onMoreLikeThis: (item: UpNextItem) => void;
    /** The session is starting and its first track has not arrived yet (#2750). */
    starting?: boolean;
    /** With no live session: start again from the last session's filters (#2750). */
    resume?: { label: string; onResume: () => void; disabled?: boolean } | null;
    /** #2772: steer the live session in a sentence; absent hides the steer box. */
    steer?: SteerProps | null;
    /** #2771: "About this track" for the track playing now; absent hides it. */
    about?: { sessionId: string | null; token: string | null } | null;
    /**
     * #2773: "Ask the DJ" replaces the steer box's input while a session is
     * live; a steer it routes goes through `steer.onSteer`, and the chip and
     * Undo stay where they were.
     */
    ask?: Omit<ComponentProps<typeof AskDjBox>, "onSteer" | "surface"> | null;
};

type SteerProps = DjSteerView & {
    onSteer: (text: string) => void;
    onUndo: () => void;
    onClear: () => void;
};

/** Longest steer sentence the server reads. */
const STEER_MAX_LENGTH = 200;

/**
 * "Steer the DJ" (#2772): one sentence adjusts Up next relative to what is
 * playing. The steer in force shows as a removable chip, and the last steer
 * can be undone. The sentence is cleared once sent and never kept.
 */
function SteerBox({ steer, busy, showForm = true }: { steer: SteerProps; busy: UpNextBusy; showForm?: boolean }) {
    const t = useTranslations("Dj");
    const [text, setText] = useState("");
    const inputId = useId();
    const hintId = useId();
    const steering = busy?.action === "steer";
    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const sentence = text.trim();
        if (!sentence || busy) return;
        setText("");
        steer.onSteer(sentence);
    };
    return (
        <div className="aid-un-steer" data-testid="agent-up-next-steer">
            {showForm ? (
            <form className="aid-un-steer-form" onSubmit={submit}>
                <label className="aid-un-steer-label" htmlFor={inputId}>
                    {t("steer.label")}
                </label>
                <div className="aid-un-steer-row">
                    <input
                        id={inputId}
                        className="aid-un-steer-input"
                        type="text"
                        value={text}
                        onChange={(event) => setText(event.target.value)}
                        maxLength={STEER_MAX_LENGTH}
                        placeholder={t("steer.placeholder")}
                        autoComplete="off"
                        enterKeyHint="send"
                        aria-describedby={hintId}
                        disabled={steering}
                    />
                    <button
                        type="submit"
                        className="aid-un-btn aid-un-btn--more"
                        disabled={busy !== null || text.trim().length === 0}
                        aria-busy={steering}
                    >
                        {t(steering ? "steer.sending" : "steer.send")}
                    </button>
                </div>
                <p id={hintId} className="aid-un-steer-hint">
                    {t("steer.hint")}
                </p>
            </form>
            ) : null}
            {steer.label || steer.canUndo ? (
                <div className="aid-un-steer-state">
                    {steer.label ? (
                        <span className="aid-un-pill aid-un-steer-chip">
                            {steer.label}
                            <button
                                type="button"
                                className="aid-un-steer-remove"
                                onClick={steer.onClear}
                                disabled={busy !== null}
                                aria-label={t("steer.remove", { label: steer.label })}
                            >
                                <span aria-hidden="true">×</span>
                            </button>
                        </span>
                    ) : null}
                    {steer.canUndo ? (
                        <button
                            type="button"
                            className="aid-un-btn"
                            onClick={steer.onUndo}
                            disabled={busy !== null}
                        >
                            {t("steer.undo")}
                        </button>
                    ) : null}
                </div>
            ) : null}
            <p className="aid-un-steer-message" role="status" aria-live="polite">
                {steer.message ?? ""}
            </p>
        </div>
    );
}

function Artwork({ item }: { item: UpNextItem }) {
    if (item.artworkUrl) {
        return (
            // eslint-disable-next-line @next/next/no-img-element -- catalog release artwork served by the API
            <img className="aid-un-art" src={item.artworkUrl} alt="" loading="lazy" />
        );
    }
    return (
        <div className="aid-un-art aid-un-art--placeholder" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
            </svg>
        </div>
    );
}

type RowProps = {
    item: UpNextItem;
    kicker: string;
    isNow?: boolean;
    busy: UpNextBusy;
    onSkip?: () => void;
    onNotThis: (item: UpNextItem) => void;
    onMoreLikeThis: (item: UpNextItem) => void;
};

function Row({ item, kicker, isNow, busy, onSkip, onNotThis, onMoreLikeThis }: RowProps) {
    const t = useTranslations("Dj");
    const name = t("upNext.trackBy", { title: item.title, artist: item.artist });
    const disabled = busy !== null;
    const isBusy = (action: string) => busy?.id === item.id && busy.action === action;
    return (
        <li className={`aid-un-row ${isNow ? "aid-un-row--now" : ""}`}>
            <Artwork item={item} />
            <div className="aid-un-info">
                <p className="aid-un-kicker">{kicker}</p>
                {/* The artist leads (#2750): the DJ credits who made the track, with a way to follow them. */}
                <div className="aid-un-artist-row">
                    {item.artistId ? (
                        <Link className="aid-un-artist" href={artistProfileHref(item.artistId)}>
                            {item.artist}
                        </Link>
                    ) : (
                        <span className="aid-un-artist">{item.artist}</span>
                    )}
                    {item.artistId ? (
                        <span className="aid-un-follow">
                            <FollowArtistButton artistId={item.artistId} trackId={item.id} source="ai_dj_up_next" />
                        </span>
                    ) : null}
                </div>
                <p className="aid-un-title">{item.title}</p>
                {item.reason ? <p className="aid-un-reason">{item.reason}</p> : null}
            </div>
            <div className="aid-un-actions" role="group" aria-label={t("upNext.actionsFor", { name })}>
                {onSkip ? (
                    <button
                        type="button"
                        className="aid-un-btn"
                        onClick={onSkip}
                        disabled={disabled}
                        aria-busy={isBusy("skip")}
                        aria-label={t("upNext.skipNamed", { name })}
                    >
                        {t("upNext.skip")}
                    </button>
                ) : null}
                <button
                    type="button"
                    className="aid-un-btn"
                    onClick={() => onNotThis(item)}
                    disabled={disabled}
                    aria-busy={isBusy("not_this")}
                    aria-label={t("upNext.notThisNamed", { name })}
                >
                    {t("upNext.notThis")}
                </button>
                <button
                    type="button"
                    className="aid-un-btn aid-un-btn--more"
                    onClick={() => onMoreLikeThis(item)}
                    disabled={disabled}
                    aria-busy={isBusy("more_like_this")}
                    aria-label={t("upNext.moreLikeNamed", { name })}
                >
                    {t("upNext.moreLike")}
                </button>
            </div>
        </li>
    );
}

/**
 * "Now & Up next" (#2243): what the DJ is playing and what it queued after it,
 * with one plain reason per pick and the three ways to steer it. Replaces the
 * Next AI Pick card. No scores or runtime strings; a rule-based pick is never
 * called an AI pick.
 */
export default function AgentUpNextCard({
    sessionLive,
    now,
    upNext,
    busy,
    notice,
    mixCoverage,
    onSkip,
    onNotThis,
    onMoreLikeThis,
    starting = false,
    resume = null,
    steer = null,
    about = null,
    ask = null,
}: Props) {
    const t = useTranslations("Dj");
    const mixNotes = myMixCoverageNotes(mixCoverage, t);
    const hasItems = Boolean(now) || upNext.length > 0;
    // Who chose the picks, said once for the card.
    const sourceLabel = (now ?? upNext[0])?.sourceLabel ?? null;

    return (
        <section className="aid-card aid-card--up-next" aria-labelledby="aid-up-next-title">
            <div className="aid-card-header">
                <div className="aid-card-title-row">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
                    </svg>
                    <h3 id="aid-up-next-title" className="aid-card-title">{t("upNext.title")}</h3>
                </div>
                {sessionLive ? <span className="aid-session-pill active">{t("upNext.live")}</span> : null}
            </div>

            {hasItems ? (
                <>
                    {sourceLabel ? <p className="aid-un-source">{sourceLabel}</p> : null}
                    <ul className="aid-un-list">
                        {now ? (
                            <Row
                                item={now}
                                kicker={t("upNext.now")}
                                isNow
                                busy={busy}
                                onSkip={upNext.length > 0 ? onSkip : undefined}
                                onNotThis={onNotThis}
                                onMoreLikeThis={onMoreLikeThis}
                            />
                        ) : null}
                        {upNext.map((item, index) => (
                            <Row
                                key={item.id}
                                item={item}
                                kicker={t(index === 0 ? "upNext.next" : "upNext.then")}
                                busy={busy}
                                onNotThis={onNotThis}
                                onMoreLikeThis={onMoreLikeThis}
                            />
                        ))}
                    </ul>
                    {now && about ? (
                        <TrackAboutPanel
                            trackId={now.id}
                            sessionId={about.sessionId}
                            token={about.token}
                            source="ai_dj_about"
                            className="aid-un-about"
                            nowPlayingLink
                        />
                    ) : null}
                </>
            ) : starting ? (
                // Starting (#2750): visible until the first track arrives.
                <p className="aid-un-starting" role="status" data-testid="agent-up-next-starting">
                    <span className="aid-un-starting-dot" aria-hidden="true" />
                    {t("upNext.starting")}
                </p>
            ) : sessionLive ? (
                <p className="aid-un-empty">
                    {t("upNext.choosing")}
                </p>
            ) : resume ? (
                <div className="aid-un-resume" data-testid="agent-up-next-resume">
                    <p className="aid-un-empty">
                        {t.rich("upNext.resumeLine", {
                            label: resume.label,
                            strong: (chunks) => <strong>{chunks}</strong>,
                        })}
                    </p>
                    <button
                        type="button"
                        className="aid-un-btn aid-un-btn--more aid-un-resume-btn"
                        onClick={resume.onResume}
                        disabled={resume.disabled}
                        aria-label={t("upNext.resumeLabel", { label: resume.label })}
                    >
                        {t("upNext.resume")}
                    </button>
                </div>
            ) : (
                <p className="aid-un-empty">
                    {t("upNext.idle")}
                </p>
            )}

            {sessionLive && steer && hasItems && ask ? (
                <AskDjBox {...ask} surface="ai_dj" onSteer={steer.onSteer} className="aid-un-ask" />
            ) : null}
            {sessionLive && steer && hasItems ? <SteerBox steer={steer} busy={busy} showForm={!ask} /> : null}
            {notice ? <p className="aid-un-notice" role="status">{notice}</p> : null}
            {mixNotes.length > 0 ? (
                <div className="aid-un-mix" role="status" aria-label={t("upNext.mixAvailability")}>
                    {mixNotes.map((note) => <span key={note} className="aid-un-pill">{note}</span>)}
                </div>
            ) : null}
        </section>
    );
}
