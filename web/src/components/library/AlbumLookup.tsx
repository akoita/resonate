"use client";

/**
 * "Look up details" in Edit album (#2538). Asks MusicBrainz, through the
 * backend, for releases matching the album, lets the listener pick one, and
 * hands its year, genre and label to the editor, which fills only empty
 * fields. Nothing is sent until the button is pressed, and only the album
 * artist, album title and track count are sent.
 */
import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import {
    lookupAlbumReleaseDetailsAPI,
    lookupAlbumReleasesAPI,
    type AlbumLookupDetails,
    type AlbumLookupMatch,
} from "../../lib/api";
import { TOKEN_KEY } from "../../lib/authSession";
import type { Translator } from "../../i18n/translator";

type Phase = "idle" | "searching" | "results" | "applying";

function storedToken(): string | null {
    try {
        return typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY);
    } catch {
        return null;
    }
}

function matchLine(match: AlbumLookupMatch, tLabels: Translator<"Labels">): string {
    return [
        match.artist,
        match.year ? String(match.year) : null,
        match.country,
        match.label,
        match.trackCount ? tLabels("count.tracks", { count: match.trackCount }) : null,
    ].filter(Boolean).join(" · ");
}

export function AlbumLookup({
    artist,
    album,
    trackCount,
    disabled,
    onPick,
}: {
    artist: string;
    album: string;
    trackCount: number;
    disabled?: boolean;
    /** Applies the picked release; returns what it filled, for the status line. */
    onPick: (details: AlbumLookupDetails) => string;
}) {
    const t = useTranslations("AlbumLookup");
    const tLabels = useTranslations("Labels");
    const [phase, setPhase] = useState<Phase>("idle");
    const [matches, setMatches] = useState<AlbumLookupMatch[]>([]);
    const [status, setStatus] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const albumTitle = album.trim();
    const hintId = `${useId().replace(/:/g, "")}-lookup-hint`;

    const search = async () => {
        setError(null);
        setStatus(null);
        const token = storedToken();
        if (!token) {
            setError(t("signIn"));
            return;
        }
        setPhase("searching");
        try {
            const result = await lookupAlbumReleasesAPI(token, { artist: artist.trim(), album: albumTitle, trackCount });
            const found = result?.matches ?? [];
            setMatches(found);
            if (found.length === 0) {
                setStatus(t("noMatch"));
                setPhase("idle");
            } else {
                setPhase("results");
            }
        } catch {
            setError(t("unreachable"));
            setPhase("idle");
        }
    };

    const pick = async (match: AlbumLookupMatch) => {
        const token = storedToken();
        if (!token) return;
        setPhase("applying");
        setError(null);
        try {
            const details = await lookupAlbumReleaseDetailsAPI(token, match.id);
            setStatus(onPick(details));
            setMatches([]);
            setPhase("idle");
        } catch {
            setError(t("loadFailed"));
            setPhase("results");
        }
    };

    const busy = phase === "searching" || phase === "applying";

    return (
        <div className="local-file-dialog__lookup">
            <div className="local-file-dialog__lookup-bar">
                <button
                    type="button"
                    className="local-file-dialog__btn local-file-dialog__btn--small"
                    onClick={search}
                    disabled={disabled || busy || !albumTitle}
                    aria-describedby={hintId}
                >
                    {phase === "searching" ? t("looking") : t("lookUp")}
                </button>
                <span id={hintId} className="local-file-dialog__hint">
                    {albumTitle
                        ? t("hint")
                        : t("needAlbum")}
                </span>
            </div>
            {phase !== "idle" && phase !== "searching" && matches.length > 0 && (
                <div className="local-file-dialog__matches" role="group" aria-label={t("matches")}>
                    <p className="local-file-dialog__matches-title">{t("pick")}</p>
                    <ul>
                        {matches.map((match) => (
                            <li key={match.id}>
                                <button
                                    type="button"
                                    className="local-file-dialog__match"
                                    onClick={() => pick(match)}
                                    disabled={busy}
                                >
                                    <span className="local-file-dialog__match-title">{match.title || t("untitled")}</span>
                                    <span className="local-file-dialog__match-meta">{matchLine(match, tLabels)}</span>
                                    {match.trackCountMatches && (
                                        <span className="local-file-dialog__match-badge">{t("sameCount")}</span>
                                    )}
                                </button>
                            </li>
                        ))}
                    </ul>
                    <div className="local-file-dialog__matches-footer">
                        <a href="https://musicbrainz.org" target="_blank" rel="noopener noreferrer">{t("source")}</a>
                        <button
                            type="button"
                            className="local-file-dialog__btn local-file-dialog__btn--small"
                            onClick={() => { setMatches([]); setPhase("idle"); }}
                            disabled={busy}
                        >
                            {t("none")}
                        </button>
                    </div>
                </div>
            )}
            {status && <p className="local-file-dialog__note" role="status">{status}</p>}
            {error && <p className="local-file-dialog__note local-file-dialog__note--error" role="alert">{error}</p>}
        </div>
    );
}
