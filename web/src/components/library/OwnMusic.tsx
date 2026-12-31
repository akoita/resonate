"use client";

/**
 * The listener's own music on all their devices (#3081): adding files, what is
 * being sent, and how a song's online copy is shown.
 */
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import { isFileSystemAccessSupported } from "../../lib/librarySettings";
import { requestReadAccess, type LocalTrack } from "../../lib/localLibrary";
import {
    addFilesOnline,
    addTracksOnline,
    canRetry,
    dismissFinishedUploads,
    getPersonalUploadsSnapshot,
    getServerPersonalUploadsSnapshot,
    refreshPersonalUploads,
    retryFailedUploads,
    setPersonalUploadsAccount,
    stopSending,
    subscribePersonalUploads,
    summarizeUploads,
    type PersonalUploadsSnapshot,
} from "../../lib/personalUploads";
import type { PersonalUploadOverview } from "../../lib/api";
import { DialogShell } from "./LocalFileDialogs";
import "../../styles/own-music.css";

type Translate = ReturnType<typeof useTranslations<"OwnMusic">>;

/** Limits, use and the sending queue of the signed-in account. */
export function usePersonalUploads(): PersonalUploadsSnapshot & { enabled: boolean } {
    const { userId, token } = useAuth();
    const snapshot = useSyncExternalStore(
        subscribePersonalUploads, getPersonalUploadsSnapshot, getServerPersonalUploadsSnapshot,
    );
    const account = token ? userId : null;
    useEffect(() => {
        setPersonalUploadsAccount(account);
        if (account && !getPersonalUploadsSnapshot().overview) void refreshPersonalUploads();
    }, [account]);
    return { ...snapshot, enabled: snapshot.overview?.enabled === true };
}

/** "2 h 10 min", in the reader's language. */
export function formatHours(seconds: number, t: Translate): string {
    const total = Math.round(seconds / 60);
    const hours = Math.floor(total / 60);
    const minutes = total % 60;
    if (hours === 0) return t("minutes", { minutes });
    return minutes === 0 ? t("hours", { hours }) : t("hoursMinutes", { hours, minutes });
}

const megabytes = (bytes: number) => Math.max(1, Math.round(bytes / (1024 * 1024)));

/** One name per format: ".aif" and ".aiff" are the same thing to a listener. */
function formatNames(extensions: readonly string[]): string {
    return extensions
        .filter((extension) => extension !== ".aif" && extension !== ".oga")
        .map((extension) => extension.slice(1).toUpperCase())
        .join(", ");
}

function RoomMeter({ overview, t }: { overview: PersonalUploadOverview | null; t: Translate }) {
    const id = useId();
    if (!overview) return <p className="local-file-dialog__hint">{t("loading")}</p>;
    return (
        <div className="own-music-meter">
            <div className="own-music-meter__text">
                <span id={id}>{t("usedLabel")}</span>
                <span>{t("used", { used: formatHours(overview.usedSeconds, t), limit: formatHours(overview.limitSeconds, t) })}</span>
            </div>
            <progress
                className="own-music-progress"
                aria-labelledby={id}
                max={Math.max(1, overview.limitSeconds)}
                value={Math.min(overview.usedSeconds, overview.limitSeconds)}
            />
        </div>
    );
}

/**
 * Add songs to all the listener's devices: files they pick, or `tracks` this
 * device already has in the library.
 */
export function AddMusicDialog({ tracks, onClose }: { tracks?: LocalTrack[]; onClose: () => void }) {
    const t = useTranslations("OwnMusic");
    const tCommon = useTranslations("Common");
    const { overview } = usePersonalUploads();
    const [files, setFiles] = useState<File[]>([]);
    const [confirmed, setConfirmed] = useState(false);
    const [problem, setProblem] = useState<"files" | "rights" | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const rightsRef = useRef<HTMLInputElement>(null);
    const ids = useId();

    useEffect(() => void refreshPersonalUploads(), []);

    const count = tracks ? tracks.length : files.length;
    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (count === 0) {
            setProblem("files");
            inputRef.current?.focus();
            return;
        }
        if (!confirmed) {
            setProblem("rights");
            rightsRef.current?.focus();
            return;
        }
        if (tracks) void requestReadAccess(tracks).then(() => addTracksOnline(tracks));
        else addFilesOnline(files);
        onClose();
    };

    return (
        <DialogShell
            title={tracks ? t("dialogTracksTitle") : t("dialogTitle")}
            onClose={onClose}
            initialFocusRef={tracks ? rightsRef : inputRef}
            footer={(
                <>
                    <button type="button" className="local-file-dialog__btn" onClick={onClose}>{tCommon("cancel")}</button>
                    <button type="submit" form={`${ids}-form`} className="local-file-dialog__btn local-file-dialog__btn--primary" disabled={overview?.blocked === true}>
                        {t("submit", { count })}
                    </button>
                </>
            )}
        >
            <form id={`${ids}-form`} className="own-music-form" onSubmit={submit} noValidate>
                <p className="own-music-form__lede">{t("lede")}</p>
                {overview?.blocked ? (
                    <p className="local-file-dialog__note local-file-dialog__note--error" role="alert">{t("blocked")}</p>
                ) : null}
                {tracks ? (
                    <p className="local-file-dialog__label">{t("tracksChosen", { count })}</p>
                ) : (
                    <div className="own-music-form__files">
                        <input
                            ref={inputRef}
                            id={`${ids}-files`}
                            className="local-file-dialog__file"
                            type="file"
                            multiple
                            accept={["audio/*", ...(overview?.extensions ?? [])].join(",")}
                            aria-describedby={`${ids}-formats ${ids}-chosen`}
                            onChange={(event) => {
                                setFiles([...(event.target.files ?? [])]);
                                setProblem(null);
                            }}
                        />
                        <label className="local-file-dialog__btn" htmlFor={`${ids}-files`}>
                            {files.length > 0 ? t("chooseMore") : t("choose")}
                        </label>
                        <p id={`${ids}-chosen`} className="own-music-form__chosen" role="status">
                            {files.length > 0
                                ? t("chosen", { count, size: megabytes(files.reduce((sum, file) => sum + file.size, 0)) })
                                : null}
                        </p>
                        {overview ? (
                            <p id={`${ids}-formats`} className="local-file-dialog__hint">
                                {t("formats", { formats: formatNames(overview.extensions), max: megabytes(overview.maxFileBytes) })}
                            </p>
                        ) : null}
                        {problem === "files" ? (
                            <p className="local-file-dialog__note local-file-dialog__note--error" role="alert">{t("nothingChosen")}</p>
                        ) : null}
                    </div>
                )}
                <RoomMeter overview={overview} t={t} />
                <label className="own-music-form__rights">
                    <input
                        ref={rightsRef}
                        type="checkbox"
                        required
                        checked={confirmed}
                        aria-invalid={problem === "rights" || undefined}
                        aria-describedby={problem === "rights" ? `${ids}-rights` : undefined}
                        onChange={(event) => {
                            setConfirmed(event.target.checked);
                            setProblem(null);
                        }}
                    />
                    <span>{t("rights")}</span>
                </label>
                {problem === "rights" ? (
                    <p id={`${ids}-rights`} className="local-file-dialog__note local-file-dialog__note--error" role="alert">
                        {t("rightsMissing")}
                    </p>
                ) : null}
                <p className="local-file-dialog__hint">{t("privacy")}</p>
                {tracks || !isFileSystemAccessSupported() ? null : (
                    <p className="local-file-dialog__hint own-music-form__folder">
                        {t.rich("folderHint", { link: (chunks) => <Link href="/settings">{chunks}</Link> })}
                    </p>
                )}
            </form>
        </DialogShell>
    );
}

const NAMES_SHOWN = 3;

/** What is being sent and prepared, and what did not work, in plain words. */
export function PersonalUploadsPanel() {
    const t = useTranslations("OwnMusic");
    const { items, overview } = usePersonalUploads();
    const labelId = useId();
    const summary = useMemo(() => summarizeUploads(items), [items]);
    if (summary.total === 0) return null;

    const accepted = summary.total - summary.failed;
    const active = summary.toSend > 0 || summary.preparing > 0;
    const headline = summary.toSend > 0
        ? t("sending", { current: accepted - summary.toSend + 1, total: accepted })
        : summary.preparing > 0
            ? t("preparing", { count: summary.preparing })
            : t("done", { count: summary.ready });
    const values = {
        limit: overview ? formatHours(overview.limitSeconds, t) : "",
        max: overview ? megabytes(overview.maxFileBytes) : 0,
    };
    return (
        <section className="own-music-panel" aria-labelledby={labelId}>
            <div className="own-music-panel__head">
                <div className="own-music-panel__text">
                    <strong id={labelId} role="status">{headline}</strong>
                    {active ? <span>{summary.toSend > 0 ? t("sendingHint") : t("preparingHint")}</span> : null}
                </div>
                <div className="own-music-panel__actions">
                    {summary.failures.some(({ failure }) => canRetry(failure)) && summary.toSend === 0 ? (
                        <button type="button" onClick={retryFailedUploads}>{t("retry")}</button>
                    ) : null}
                    {summary.toSend > 0 ? (
                        <button type="button" onClick={stopSending}>{t("stop")}</button>
                    ) : !active ? (
                        <button type="button" onClick={dismissFinishedUploads}>{t("dismiss")}</button>
                    ) : null}
                </div>
            </div>
            {summary.toSend > 0 ? (
                <progress className="own-music-progress" aria-label={t("progressLabel")} max={1} value={summary.sentShare} />
            ) : null}
            {summary.failures.length > 0 ? (
                <ul className="own-music-panel__failures">
                    {summary.failures.map(({ failure, names }) => (
                        <li key={failure}>
                            {t(`failure.${failure}`, { count: names.length, ...values })}
                            <span className="own-music-panel__names">
                                {t("failureNames", {
                                    names: names.slice(0, NAMES_SHOWN).join(", "),
                                    more: Math.max(0, names.length - NAMES_SHOWN),
                                })}
                            </span>
                        </li>
                    ))}
                </ul>
            ) : null}
        </section>
    );
}

const BADGE_ICONS = {
    file: <span className="ms-icon" aria-hidden="true">folder</span>,
    ready: <span className="ms-icon" aria-hidden="true">cloud_done</span>,
    processing: <span className="ms-icon" aria-hidden="true">hourglass_top</span>,
    uploading: <span className="ms-icon" aria-hidden="true">upload_file</span>,
    failed: <span className="ms-icon" aria-hidden="true">error</span>,
};

/** "My file" beside a song's title, or where its online copy stands. */
export function OwnFileBadge({ track }: { track: Pick<LocalTrack, "onlineCopy"> }) {
    const t = useTranslations("OwnMusic.badge");
    const state = track.onlineCopy?.status ?? "file";
    return (
        <span className="library-origin-badge" title={t(`${state}Title`)}>
            {BADGE_ICONS[state]}
            <span className="library-origin-badge__text">{t(state)}</span>
        </span>
    );
}
