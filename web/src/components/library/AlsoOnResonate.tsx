"use client";

/**
 * "Also on Resonate" (#3081): some songs the listener brought themselves are
 * released here by their artist. One quiet line offers the version that counts
 * for the artist; the listener's own files are never touched or replaced.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import { listCatalogMatchesAPI, type CatalogMatch } from "../../lib/api";
import { publicReleaseHref } from "../../lib/artistRoutes";
import { subscribeLibraryTracksChanged } from "../../lib/libraryTracksEvents";
import { getTrack, saveTrackMetadataAuthenticated } from "../../lib/localLibrary";
import { DialogShell } from "./LocalFileDialogs";
import "../../styles/own-music.css";

const SETTLE_MS = 1_500;
const DISMISSED_KEY = "resonate.alsoOnResonate.dismissed";

/** Songs the listener said "Not now" to: only new ones bring the line back. */
function readDismissed(): Set<string> {
    try {
        const stored: unknown = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? "[]");
        return new Set(Array.isArray(stored) ? stored.filter((id) => typeof id === "string") : []);
    } catch {
        return new Set();
    }
}

function rememberDismissed(matches: readonly CatalogMatch[]): void {
    try {
        const ids = new Set([...readDismissed(), ...matches.map((match) => match.catalogTrackId)]);
        localStorage.setItem(DISMISSED_KEY, JSON.stringify([...ids]));
    } catch {
        // Without storage the line returns on the next visit.
    }
}

/** Each release track once, without those already declined. */
export function newMatches(matches: readonly CatalogMatch[], dismissed: ReadonlySet<string>): CatalogMatch[] {
    const byTrack = new Map<string, CatalogMatch>();
    for (const match of matches) {
        if (!dismissed.has(match.catalogTrackId) && !byTrack.has(match.catalogTrackId)) byTrack.set(match.catalogTrackId, match);
    }
    return [...byTrack.values()];
}

/** `ownSongs`: how many songs of their own the listener has; asks again when it changes. */
export function AlsoOnResonate({ ownSongs }: { ownSongs: number }) {
    const { token, userId } = useAuth();
    // One listener's songs never show to the next one on the same browser.
    return token ? <Matches key={userId ?? ""} token={token} ownSongs={ownSongs} /> : null;
}

function Matches({ token, ownSongs }: { token: string; ownSongs: number }) {
    const t = useTranslations("AlsoOnResonate");
    const [matches, setMatches] = useState<CatalogMatch[]>([]);
    /** The list being looked at: a newer answer never changes it under the listener. */
    const [shown, setShown] = useState<CatalogMatch[] | null>(null);

    useEffect(() => {
        if (ownSongs === 0) return;
        let current = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const ask = () => {
            listCatalogMatchesAPI(token).then(
                (answer) => {
                    if (current) setMatches(newMatches(answer.matches, readDismissed()));
                },
                // Only a suggestion: the library is complete without it.
                () => undefined,
            );
        };
        // Songs arrive one by one while they are being added: ask once at the end.
        const askSoon = () => {
            clearTimeout(timer);
            timer = setTimeout(ask, SETTLE_MS);
        };
        askSoon();
        const unsubscribe = subscribeLibraryTracksChanged(askSoon);
        return () => {
            current = false;
            clearTimeout(timer);
            unsubscribe();
        };
    }, [token, ownSongs]);

    const visible = ownSongs > 0 && matches.length > 0;
    if (!visible && !shown) return null;
    return (
        <>
            {visible ? <div className="other-device-files" role="note">
                <p className="other-device-files__text">
                    <strong>{t("found", { count: matches.length })}</strong> {t("why")}
                </p>
                <div className="other-device-files__actions">
                    <button type="button" className="other-device-files__add" onClick={() => setShown(matches)}>
                        {t("see", { count: matches.length })}
                    </button>
                    <button
                        type="button"
                        className="also-on-resonate__dismiss"
                        onClick={() => {
                            rememberDismissed(matches);
                            setMatches([]);
                        }}
                    >
                        {t("dismiss")}
                    </button>
                </div>
            </div> : null}
            {shown ? (
                <MatchesDialog
                    matches={shown}
                    token={token}
                    onClose={(saved) => {
                        setShown(null);
                        setMatches((previous) => previous.filter((match) => !saved.has(match.catalogTrackId)));
                    }}
                />
            ) : null}
        </>
    );
}

function MatchesDialog({ matches, token, onClose }: {
    matches: CatalogMatch[];
    token: string;
    onClose: (saved: ReadonlySet<string>) => void;
}) {
    const t = useTranslations("AlsoOnResonate");
    const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
    const [saving, setSaving] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);

    const save = async ({ catalogTrackId }: CatalogMatch) => {
        setSaving(catalogTrackId);
        setFailed(false);
        try {
            const track = await getTrack(catalogTrackId);
            if (!track) throw new Error("The track is gone");
            await saveTrackMetadataAuthenticated(track, token);
            setSaved((previous) => new Set([...previous, catalogTrackId]));
        } catch {
            setFailed(true);
        }
        setSaving(null);
    };

    return (
        <DialogShell
            title={t("title")}
            busy={saving !== null}
            onClose={() => onClose(saved)}
            footer={(
                <button type="button" className="local-file-dialog__btn" disabled={saving !== null} onClick={() => onClose(saved)}>{t("close")}</button>
            )}
        >
            <p className="own-music-form__lede">{t("intro")}</p>
            {failed ? <p className="local-file-dialog__note local-file-dialog__note--error" role="alert">{t("failed")}</p> : null}
            <ul className="also-on-resonate__list">
                {matches.map((match) => (
                    <li key={match.catalogTrackId}>
                        <div className="also-on-resonate__song">
                            <Link href={publicReleaseHref(match.releaseId)}>{match.title}</Link>
                            <span>{t("by", { artist: match.artist, release: match.releaseTitle })}</span>
                        </div>
                        {saved.has(match.catalogTrackId) ? (
                            <span className="also-on-resonate__saved" role="status">{t("saved")}</span>
                        ) : (
                            <button
                                type="button"
                                className="local-file-dialog__btn"
                                aria-label={t("saveNamed", { title: match.title })}
                                disabled={saving !== null}
                                onClick={() => void save(match)}
                            >
                                {t("save")}
                            </button>
                        )}
                    </li>
                ))}
            </ul>
        </DialogShell>
    );
}
