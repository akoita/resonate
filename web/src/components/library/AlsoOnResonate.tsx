"use client";

/**
 * "Also on Resonate" (#3081, #3180): some songs the listener brought
 * themselves are released here by their artist. One quiet line offers to play
 * the artists' versions in their place, so those plays count for the artists.
 *
 * Nothing changes before the listener says so, and nothing is deleted: their
 * files are kept and one click brings them back. The review is made to be
 * quick: songs grouped by release, the ones nobody would doubt already ticked,
 * one button for all of them, and the doubtful ones apart, never ticked for
 * the listener.
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import { API_BASE, declineCatalogMatchesAPI, listCatalogMatchesAPI, type CatalogMatch } from "../../lib/api";
import { publicReleaseHref } from "../../lib/artistRoutes";
import { restoreOwnFiles, swapForArtistVersions } from "../../lib/catalogSwaps";
import {
    initialSelection,
    matchKey,
    newMatches,
    pairsToSwap,
    proofOf,
    reviewOf,
    tickedOf,
    toggleAll,
    toggleOne,
    withoutFiles,
} from "../../lib/catalogSwapReview";
import { subscribeLibraryTracksChanged } from "../../lib/libraryTracksEvents";
import { formatDuration } from "../../lib/metadataExtractor";
import type { LocalTrack } from "../../shared/player/track";
import { DialogShell } from "./LocalFileDialogs";
import "../../styles/own-music.css";

const SETTLE_MS = 1_500;
const DISMISSED_KEY = "resonate.alsoOnResonate.notNow";

/** Files the listener said "Not now" to: only new ones bring the line back. */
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
        const ids = new Set([...readDismissed(), ...matches.map(matchKey)]);
        localStorage.setItem(DISMISSED_KEY, JSON.stringify([...ids]));
    } catch {
        // Without storage the line returns on the next visit.
    }
}

/**
 * `ownSongs`: how many songs of their own the listener has listed; asks again
 * when it changes. `replacedFiles`: their files an artist's release plays in
 * place of.
 */
export function AlsoOnResonate({ ownSongs, replacedFiles = [] }: { ownSongs: number; replacedFiles?: LocalTrack[] }) {
    const { token, userId } = useAuth();
    // One listener's songs never show to the next one on the same browser.
    return token ? <Matches key={userId ?? ""} token={token} ownSongs={ownSongs} replacedFiles={replacedFiles} /> : null;
}

function Matches({ token, ownSongs, replacedFiles }: { token: string; ownSongs: number; replacedFiles: LocalTrack[] }) {
    const t = useTranslations("AlsoOnResonate");
    const [matches, setMatches] = useState<CatalogMatch[]>([]);
    /** The list being looked at: a newer answer never changes it under the listener. */
    const [shown, setShown] = useState<CatalogMatch[] | null>(null);
    const [managing, setManaging] = useState(false);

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

    const offered = ownSongs > 0 && matches.length > 0;
    const replaced = replacedFiles.length;
    if (!offered && !shown && replaced === 0 && !managing) return null;
    return (
        <>
            {offered ? (
                <div className="other-device-files" role="note">
                    <p className="other-device-files__text">
                        <strong>{t("found", { count: matches.length })}</strong> {t("why")}
                    </p>
                    <div className="other-device-files__actions">
                        <button type="button" className="other-device-files__add" onClick={() => setShown(matches)}>
                            {t("review")}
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
                </div>
            ) : null}
            {replaced > 0 ? (
                <p className="also-on-resonate__switched">
                    {t("switchedCount", { count: replaced })}{" "}
                    <button type="button" className="also-on-resonate__link" onClick={() => setManaging(true)}>
                        {t("manage")}
                    </button>
                </p>
            ) : null}
            {shown ? (
                <ReviewDialog
                    matches={shown}
                    token={token}
                    onClose={(handled) => {
                        setShown(null);
                        setMatches((previous) => withoutFiles(previous, handled));
                    }}
                />
            ) : null}
            {managing ? <SwitchedDialog files={replacedFiles} token={token} onClose={() => setManaging(false)} /> : null}
        </>
    );
}

export function ReviewDialog({ matches, token, onClose }: {
    matches: CatalogMatch[];
    token: string;
    onClose: (handled: ReadonlySet<string>) => void;
}) {
    const t = useTranslations("AlsoOnResonate");
    /** Files swapped or declined here: they leave the list. */
    const [handled, setHandled] = useState<ReadonlySet<string>>(new Set());
    const review = useMemo(() => reviewOf(withoutFiles(matches, handled)), [matches, handled]);
    const [selected, setSelected] = useState<ReadonlySet<string>>(() => initialSelection(reviewOf(matches)));
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    /** The last switch, so it can be taken back at once. */
    const [lastSwitched, setLastSwitched] = useState<string[]>([]);

    const pairs = pairsToSwap(review, selected);
    const everything = [...review.groups.flatMap((group) => group.matches), ...review.doubts];
    const done = everything.length === 0;

    const run = async (work: () => Promise<void>) => {
        setBusy(true);
        setFailed(false);
        try {
            await work();
        } catch {
            setFailed(true);
        }
        setBusy(false);
    };
    const switchSelected = () => run(async () => {
        const swapped = await swapForArtistVersions(pairs, token);
        const ids = swapped.map((pair) => pair.trackId);
        setLastSwitched(ids);
        setHandled((previous) => new Set([...previous, ...ids]));
        if (ids.length < pairs.length) setFailed(true);
    });
    const undo = () => run(async () => {
        const restored = new Set(await restoreOwnFiles(lastSwitched, token));
        setLastSwitched([]);
        setHandled((previous) => new Set([...previous].filter((id) => !restored.has(id))));
        setSelected((previous) => new Set([...previous, ...restored]));
    });
    const decline = (match: CatalogMatch) => run(async () => {
        await declineCatalogMatchesAPI(token, [{ trackId: match.trackId, catalogTrackId: match.catalogTrackId }]);
        setHandled((previous) => new Set([...previous, match.trackId]));
    });

    const row = (match: CatalogMatch, doubtful: boolean) => {
        const proof = proofOf(match);
        const ownLength = match.own.duration ? formatDuration(match.own.duration) : null;
        const theirLength = match.duration ? formatDuration(match.duration) : null;
        return (
            <li key={matchKey(match)} className="swap-review__row">
                <label className="swap-review__pick">
                    <input
                        type="checkbox"
                        checked={selected.has(matchKey(match))}
                        disabled={busy}
                        onChange={() => setSelected(toggleOne(match, selected))}
                    />
                    <span className="swap-review__names">
                        <span className="swap-review__title">{match.title}</span>
                        {doubtful ? <span className="swap-review__meta">{t("by", { artist: match.artist, release: match.releaseTitle })}{theirLength ? ` · ${theirLength}` : ""}</span> : null}
                        {doubtful || proof ? (
                            <span className="swap-review__own">
                                {t("yourFile", { name: [match.own.artist, match.own.title].filter(Boolean).join(" · ") })}
                                {doubtful && ownLength ? ` · ${ownLength}` : ""}
                            </span>
                        ) : null}
                    </span>
                </label>
                {proof === "sound" || proof === "code" ? <span className="swap-review__proof">{t(`proof.${proof}`)}</span> : null}
                {doubtful ? (
                    <span className="swap-review__doubt-actions">
                        <Link className="also-on-resonate__link" href={publicReleaseHref(match.releaseId)} target="_blank" rel="noopener">
                            {t("listen")}
                        </Link>
                        <button
                            type="button"
                            className="also-on-resonate__link"
                            aria-label={t("notSameNamed", { title: match.title })}
                            disabled={busy}
                            onClick={() => void decline(match)}
                        >
                            {t("notSame")}
                        </button>
                    </span>
                ) : (theirLength ? <span className="swap-review__meta">{theirLength}</span> : null)}
            </li>
        );
    };

    const sure = review.groups.flatMap((group) => group.matches);
    return (
        <DialogShell
            title={t("title")}
            wide
            busy={busy}
            onClose={() => onClose(handled)}
            footer={(
                <>
                    <button type="button" className="local-file-dialog__btn" disabled={busy} onClick={() => onClose(handled)}>
                        {done ? t("done") : t("close")}
                    </button>
                    {done ? null : (
                        <button
                            type="button"
                            className="local-file-dialog__btn local-file-dialog__btn--primary"
                            disabled={busy || pairs.length === 0}
                            onClick={() => void switchSelected()}
                        >
                            {pairs.length === 0 ? t("switchNone") : t("switch", { count: pairs.length })}
                        </button>
                    )}
                </>
            )}
        >
            <p className="own-music-form__lede">{t("intro")}</p>
            {failed ? <p className="local-file-dialog__note local-file-dialog__note--error" role="alert">{t("failed")}</p> : null}
            {lastSwitched.length > 0 ? (
                <p className="swap-review__result" role="status">
                    {t("switched", { count: lastSwitched.length })}{" "}
                    <button type="button" className="also-on-resonate__link" disabled={busy} onClick={() => void undo()}>{t("undo")}</button>
                </p>
            ) : null}
            <div className="swap-review">
                {sure.length > 1 ? (
                    <label className="swap-review__all">
                        <TriCheckbox state={tickedOf(sure, selected)} disabled={busy} onChange={() => setSelected(toggleAll(sure, selected))} />
                        {t("selectAll", { count: sure.length })}
                    </label>
                ) : null}
                {review.groups.map((group) => (
                    <section key={group.releaseId} className="swap-review__group" aria-label={group.releaseTitle}>
                        <header className="swap-review__release">
                            {group.matches.length > 1 ? (
                                <TriCheckbox
                                    state={tickedOf(group.matches, selected)}
                                    disabled={busy}
                                    label={t("selectRelease", { release: group.releaseTitle })}
                                    onChange={() => setSelected(toggleAll(group.matches, selected))}
                                />
                            ) : null}
                            {group.artworkPath
                                ? <img className="swap-review__cover" src={`${API_BASE}${group.artworkPath}`} alt="" loading="lazy" />
                                : <span className="swap-review__cover" aria-hidden="true" />}
                            <span className="swap-review__names">
                                <Link className="swap-review__title" href={publicReleaseHref(group.releaseId)} target="_blank" rel="noopener">
                                    {group.releaseTitle}
                                </Link>
                                <span className="swap-review__meta">{t("releaseBy", { artist: group.artist, count: group.matches.length })}</span>
                            </span>
                        </header>
                        <ul className="swap-review__rows">{group.matches.map((match) => row(match, false))}</ul>
                    </section>
                ))}
                {review.doubts.length > 0 ? (
                    <section className="swap-review__group swap-review__group--doubts">
                        <h3 className="swap-review__heading">{t("doubtsTitle")}</h3>
                        <p className="swap-review__meta">{t("doubtsWhy")}</p>
                        <ul className="swap-review__rows">{review.doubts.map((match) => row(match, true))}</ul>
                    </section>
                ) : null}
                {done && lastSwitched.length === 0 ? <p className="swap-review__meta">{t("nothingLeft")}</p> : null}
            </div>
        </DialogShell>
    );
}

/** A checkbox that can also say "some of them". */
function TriCheckbox({ state, disabled, label, onChange }: {
    state: "all" | "some" | "none";
    disabled: boolean;
    label?: string;
    onChange: () => void;
}) {
    return (
        <input
            type="checkbox"
            aria-label={label}
            checked={state === "all"}
            disabled={disabled}
            ref={(input) => {
                if (input) input.indeterminate = state === "some";
            }}
            onChange={onChange}
        />
    );
}

/** The listener's files that an artist's release plays in place of, each with a way back. */
export function SwitchedDialog({ files, token, onClose }: { files: LocalTrack[]; token: string; onClose: () => void }) {
    const t = useTranslations("AlsoOnResonate");
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [restored, setRestored] = useState<ReadonlySet<string>>(new Set());
    const left = files.filter((file) => !restored.has(file.id));

    const restore = async (ids: string[]) => {
        setBusy(true);
        setFailed(false);
        try {
            const back = await restoreOwnFiles(ids, token);
            setRestored((previous) => new Set([...previous, ...back]));
            if (back.length < ids.length) setFailed(true);
        } catch {
            setFailed(true);
        }
        setBusy(false);
    };

    return (
        <DialogShell
            title={t("manageTitle")}
            busy={busy}
            onClose={onClose}
            footer={(
                <>
                    {left.length > 1 ? (
                        <button type="button" className="local-file-dialog__btn" disabled={busy} onClick={() => void restore(left.map((file) => file.id))}>
                            {t("useMineAll")}
                        </button>
                    ) : null}
                    <button type="button" className="local-file-dialog__btn" disabled={busy} onClick={onClose}>{t("close")}</button>
                </>
            )}
        >
            <p className="own-music-form__lede">{left.length > 0 ? t("manageIntro") : t("manageEmpty")}</p>
            {failed ? <p className="local-file-dialog__note local-file-dialog__note--error" role="alert">{t("restoreFailed")}</p> : null}
            <ul className="also-on-resonate__list">
                {left.map((file) => (
                    <li key={file.id}>
                        <div className="also-on-resonate__song">
                            <strong>{file.title}</strong>
                            {file.artist || file.album ? <span>{[file.artist, file.album].filter(Boolean).join(" · ")}</span> : null}
                        </div>
                        <button
                            type="button"
                            className="local-file-dialog__btn"
                            aria-label={t("useMineNamed", { title: file.title })}
                            disabled={busy}
                            onClick={() => void restore([file.id])}
                        >
                            {t("useMine")}
                        </button>
                    </li>
                ))}
            </ul>
        </DialogShell>
    );
}
