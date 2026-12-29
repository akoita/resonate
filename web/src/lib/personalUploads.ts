/**
 * Putting the listener's own music online, so it plays on all their devices
 * (#3081).
 *
 * One queue for the whole tab: it keeps going while the listener moves around
 * the app. Files are sent one at a time, in parts, and a part is sent again
 * after a lost connection, so a dropped network never restarts a file. Picking
 * the same file again later resumes where it stopped, because the library row
 * is found by its file name and size.
 *
 * The server decides everything that matters (limits, what is really audio);
 * the checks here only save the listener a pointless wait.
 */
import {
    API_BASE,
    ApiRequestError,
    completePersonalUploadAPI,
    deletePersonalUploadAPI,
    getPersonalUploadsAPI,
    startPersonalUploadAPI,
    type PersonalUpload,
    type PersonalUploadOverview,
} from "./api";
import { notifyLibraryTracksChanged } from "./libraryTracksEvents";
import { fileNameOf, titleFromFileName } from "./localFileNaming";
import {
    discardUnsentTrack,
    getArtworkBlob,
    isLocalFileTrack,
    listAccountFiles,
    makeArtworkThumbnail,
    newLocalTrackId,
    readLocalFile,
    saveTrackForOnlineCopy,
    type LocalTrack,
} from "./localLibrary";
import { extractMetadata } from "./metadataExtractor";
import { putBlobWithProgress } from "./uploadWithProgress";
import { registerVisibleInterval } from "./visibleInterval";

export type UploadFailure =
    // Refused by the server, before or after listening to the file.
    | "over_limit"
    | "service_full"
    | "blocked"
    | "file_too_large"
    | "file_empty"
    | "too_long"
    | "not_audio"
    | "unsupported"
    | "processing_failed"
    // Stopped on this side.
    | "unreadable"
    | "connection"
    | "signed_out"
    | "unknown";

/** Failures that trying the same file again can fix. */
const RETRYABLE: ReadonlySet<UploadFailure> = new Set([
    "over_limit", "service_full", "processing_failed", "unreadable", "connection", "signed_out", "unknown",
]);
const SERVER_FAILURES: ReadonlySet<string> = new Set([
    "blocked", "over_limit", "service_full", "file_too_large", "file_empty", "too_long", "not_audio", "unsupported", "processing_failed",
]);

export type UploadItem = {
    key: string;
    name: string;
    sizeBytes: number;
    state: "waiting" | "sending" | "preparing" | "ready" | "failed";
    /** Bytes the server has, or is receiving. */
    sentBytes: number;
    failure?: UploadFailure;
};

export type PersonalUploadsSnapshot = {
    /** Limits and use, once loaded for this account. */
    overview: PersonalUploadOverview | null;
    items: readonly UploadItem[];
};

type Source = { kind: "file"; file: File } | { kind: "track"; track: LocalTrack };
type Job = UploadItem & {
    source: Source;
    stop: AbortController;
    uploadId?: string;
    /** The id a new library row gets, the same on every try. */
    newTrackId?: string;
    /** The library row this job created, taken back if the file never makes it. */
    createdTrackId?: string;
};

const EMPTY: PersonalUploadsSnapshot = { overview: null, items: [] };
const ARTWORK_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_ARTWORK_BYTES = 512 * 1024;
const POLL_MS = 4_000;
/** After this many polls with no change, ask five times less often. */
const EAGER_POLLS = 30;
/** Waits between tries after a lost connection: about two minutes in all. */
const RETRY_WAITS_MS = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000, 60_000];
const BUSY_WAIT_MS = 5_000;
/** How long to wait for room behind other files being prepared. */
const MAX_BUSY_WAITS = 360;
const STALL_MS = 60_000;

/** Why a job was aborted, when it was not the listener who stopped it. */
const SESSION_ENDED = "session-ended";

class UploadStopped extends Error {}
class UploadFailed extends Error {
    constructor(readonly failure: UploadFailure) {
        super(failure);
    }
}

let jobs: Job[] = [];
let overview: PersonalUploadOverview | null = null;
let account: string | null = null;
/** Whose files are in the queue: kept while signed out, in case the same listener returns. */
let owner: string | null = null;
/** Room may have been made since the limits were read. */
let overviewStale = false;
let snapshot: PersonalUploadsSnapshot = EMPTY;
let running = false;
let stopPolling: (() => void) | null = null;
let quietPolls = 0;
/** The library's own files by name and size, read once for a run of files. */
let rowsByFile: Map<string, LocalTrack> | null = null;
const listeners = new Set<() => void>();

function publish(): void {
    snapshot = {
        overview,
        items: (account ? jobs : []).map(({ key, name, sizeBytes, state, sentBytes, failure }) => ({ key, name, sizeBytes, state, sentBytes, failure })),
    };
    guardLeaving();
    for (const listener of listeners) listener();
}

export function subscribePersonalUploads(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getPersonalUploadsSnapshot(): PersonalUploadsSnapshot {
    return snapshot;
}

export function getServerPersonalUploadsSnapshot(): PersonalUploadsSnapshot {
    return EMPTY;
}

/** The session's token, only while it belongs to the account being followed. */
function getToken(): string | null {
    const token = typeof window === "undefined" ? null : localStorage.getItem("resonate.token");
    return token && account && subjectOf(token) === account ? token : null;
}

function subjectOf(token: string): unknown {
    try {
        const payload = token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/");
        return (JSON.parse(atob(payload)) as { sub?: unknown }).sub;
    } catch {
        return null;
    }
}

/** Leaving the page stops the files not sent yet: the browser asks first. */
let guarding = false;
function warnBeforeLeaving(event: BeforeUnloadEvent): void {
    event.preventDefault();
}
function guardLeaving(): void {
    const needed = jobs.some((job) => job.state === "waiting" || job.state === "sending");
    if (needed === guarding || typeof window === "undefined") return;
    guarding = needed;
    if (needed) window.addEventListener("beforeunload", warnBeforeLeaving);
    else window.removeEventListener("beforeunload", warnBeforeLeaving);
}

/**
 * Follow the signed-in account. Another account never sees or continues what
 * the previous one was sending. When a session ends, sending stops, and the
 * same listener finds the rest waiting for Try again after signing in.
 */
export function setPersonalUploadsAccount(userId: string | null): void {
    if (userId === account) return;
    account = userId;
    overview = null;
    rowsByFile = null;
    for (const job of jobs) {
        if (job.state !== "waiting" && job.state !== "sending") continue;
        job.stop.abort(SESSION_ENDED);
        job.state = "failed";
        job.failure = "signed_out";
    }
    if (userId && userId !== owner) {
        jobs = [];
        owner = userId;
    }
    watchPreparing();
    publish();
    if (jobs.length > 0) void refreshPersonalUploads();
}

/** Reload limits, use, and where each online copy stands. */
export async function refreshPersonalUploads(): Promise<void> {
    const token = getToken();
    const forAccount = account;
    if (!token || !forAccount) return;
    // An answer asked for before a file was sent says nothing about that file.
    const awaited = new Set(jobs.filter((job) => job.state === "preparing"));
    let next: PersonalUploadOverview;
    try {
        next = await getPersonalUploadsAPI(token);
    } catch {
        return;
    }
    if (account !== forAccount) return;
    const before = new Map((overview?.uploads ?? []).map((upload) => [upload.id, upload.status]));
    overview = next;
    overviewStale = false;
    let settled = next.uploads.some((upload) =>
        before.get(upload.id) === "processing" && upload.status !== "processing");
    const byId = new Map(next.uploads.map((upload) => [upload.id, upload]));
    const refused: Job[] = [];
    for (const job of jobs) {
        if (job.state !== "preparing" || !job.uploadId) continue;
        const upload = byId.get(job.uploadId);
        if (upload ? upload.status === "processing" || upload.status === "uploading" : !awaited.has(job)) continue;
        settled = true;
        if (!upload) {
            // Removed meanwhile, on another device or from the library.
            jobs = jobs.filter((other) => other !== job);
        } else if (upload.status === "ready") {
            job.state = "ready";
        } else {
            job.state = "failed";
            job.failure = failureFrom(upload.failureCode);
            // Trying again starts over, with a new upload.
            job.uploadId = undefined;
            refused.push(job);
        }
    }
    quietPolls = settled ? 0 : quietPolls + 1;
    watchPreparing();
    publish();
    // A file that turned out unusable leaves no empty row behind.
    await Promise.all(refused.map(takeBackRow));
    if (settled) notifyLibraryTracksChanged();
}

function watchPreparing(): void {
    const needed = account !== null && jobs.some((job) => job.state === "preparing")
        || Boolean(overview?.uploads.some((upload) => upload.status === "processing"));
    if (needed && !stopPolling) {
        quietPolls = 0;
        let ticks = 0;
        stopPolling = registerVisibleInterval(() => {
            ticks++;
            if (quietPolls > EAGER_POLLS && ticks % 5 !== 0) return;
            void refreshPersonalUploads();
        }, POLL_MS);
    } else if (!needed && stopPolling) {
        stopPolling();
        stopPolling = null;
    }
}

function failureFrom(code: string | null | undefined): UploadFailure {
    return code && SERVER_FAILURES.has(code) ? (code as UploadFailure) : "unknown";
}

function fileKey(name: string, size: number): string {
    return `${fileNameOf(name)}:${size}`;
}

function looksLikeAudio(file: File, extensions: readonly string[]): boolean {
    const name = file.name.toLowerCase();
    return extensions.some((extension) => name.endsWith(extension)) || file.type.startsWith("audio/");
}

function enqueue(entries: Array<{ name: string; sizeBytes: number; source: Source; failure?: UploadFailure }>): void {
    // A new batch starts a new count; what already ended is no longer news.
    if (!jobs.some((job) => job.state === "waiting" || job.state === "sending" || job.state === "preparing")) jobs = [];
    const byKey = new Map(jobs.map((job) => [job.key, job]));
    for (const { name, sizeBytes, source, failure } of entries) {
        const key = fileKey(name, sizeBytes);
        const known = byKey.get(key);
        if (known && known.state !== "failed") continue;
        const job: Job = {
            key, name, sizeBytes, source, failure,
            state: failure ? "failed" : "waiting",
            sentBytes: 0,
            stop: new AbortController(),
            uploadId: known?.uploadId,
            newTrackId: known?.newTrackId,
            createdTrackId: known?.createdTrackId,
        };
        jobs = known ? jobs.map((other) => (other === known ? job : other)) : [...jobs, job];
        byKey.set(key, job);
    }
    overviewStale = true;
    publish();
    void run();
}

/**
 * Add files the listener picked. Call only after they confirmed that they may
 * keep a copy of this music for themselves.
 */
export function addFilesOnline(files: readonly File[]): void {
    const limits = overview;
    enqueue(files.map((file) => {
        let failure: UploadFailure | undefined;
        if (limits && !looksLikeAudio(file, limits.extensions)) failure = "not_audio";
        else if (file.size === 0) failure = "file_empty";
        else if (limits && file.size > limits.maxFileBytes) failure = "file_too_large";
        return { name: file.name, sizeBytes: file.size, source: { kind: "file", file }, failure };
    }));
}

/** Whether a library track can be put online from this device. */
export function canPutOnline(track: LocalTrack): boolean {
    return isLocalFileTrack(track) && track.onThisDevice === true
        && (!track.onlineCopy || track.onlineCopy.status === "failed" || track.onlineCopy.status === "uploading");
}

/**
 * Whether "Keep on this device only" may be offered: the online copy goes, so
 * the file must be on this device, or the song would be left with no sound.
 */
export function canKeepOnThisDeviceOnly(track: LocalTrack): boolean {
    return isLocalFileTrack(track) && track.onThisDevice === true && track.onlineCopy?.status === "ready";
}

/** Whether this device has a file to show the place of; a song that only plays from its online copy has none. */
export function hasFileToLocate(track: LocalTrack): boolean {
    return isLocalFileTrack(track) && (track.onThisDevice === true || !track.onlineCopy);
}

/** Put files this device already has in the library online, under the same confirmation. */
export function addTracksOnline(tracks: readonly LocalTrack[]): void {
    enqueue(tracks.filter(canPutOnline).map((track) => ({
        name: track.sourcePath ? fileNameOf(track.sourcePath) : track.title,
        sizeBytes: track.fileSize ?? 0,
        source: { kind: "track", track },
    })));
}

export function retryFailedUploads(): void {
    for (const job of jobs) {
        if (job.state !== "failed" || !job.failure || !RETRYABLE.has(job.failure)) continue;
        job.state = "waiting";
        job.failure = undefined;
        job.sentBytes = 0;
        job.stop = new AbortController();
    }
    overviewStale = true;
    publish();
    void run();
}

export function canRetry(failure: UploadFailure | undefined): boolean {
    return failure !== undefined && RETRYABLE.has(failure);
}

/** Forget what ended. Nothing online changes. */
export function dismissFinishedUploads(): void {
    jobs = jobs.filter((job) => job.state !== "ready" && job.state !== "failed");
    publish();
}

/** Stop sending. Files already sent stay online; the one being sent is taken back. */
export function stopSending(): void {
    for (const job of jobs) if (job.state === "sending") job.stop.abort();
    jobs = jobs.filter((job) => job.state !== "waiting" && job.state !== "sending");
    publish();
}

/** Delete online copies; the library rows and the files on this device stay. */
export async function removeOnlineCopies(tracks: readonly LocalTrack[]): Promise<void> {
    const token = getToken();
    if (!token) throw new Error("Sign in first");
    try {
        for (const track of tracks) {
            if (!track.onlineCopy) continue;
            try {
                await deletePersonalUploadAPI(token, track.onlineCopy.id);
            } catch (error) {
                if (!(error instanceof ApiRequestError && error.status === 404)) throw error;
            }
        }
    } finally {
        notifyLibraryTracksChanged();
        void refreshPersonalUploads();
    }
}

async function run(): Promise<void> {
    if (running) return;
    running = true;
    try {
        for (let job = nextWaiting(); job; job = nextWaiting()) await send(job);
    } finally {
        running = false;
        rowsByFile = null;
    }
}

async function findRow(key: string): Promise<LocalTrack | undefined> {
    if (!rowsByFile) {
        const rows = await listAccountFiles(requireToken());
        rowsByFile = new Map(rows
            .filter((track) => track.sourcePath && track.fileSize)
            .map((track) => [fileKey(track.sourcePath!, track.fileSize!), track]));
    }
    return rowsByFile.get(key);
}

function nextWaiting(): Job | undefined {
    return jobs.find((job) => job.state === "waiting");
}

async function send(job: Job): Promise<void> {
    const { stop } = job;
    job.state = "sending";
    publish();
    try {
        const upload = await sendFile(job);
        job.sentBytes = job.sizeBytes;
        job.state = upload.status === "ready" ? "ready" : "preparing";
        notifyLibraryTracksChanged();
        await refreshPersonalUploads();
    } catch (error) {
        if (stop.signal.reason === SESSION_ENDED) {
            // Already marked, and perhaps waiting again by now.
            return;
        }
        if (stop.signal.aborted) {
            await takeBack(job);
        } else {
            job.state = "failed";
            job.failure = error instanceof UploadFailed ? error.failure : "unknown";
            if (!(error instanceof UploadFailed)) console.error("[Own music] Could not send a file:", error);
            // Nothing was sent: do not leave a row that cannot play. An upload
            // that did start stays, so trying again continues it.
            if (!job.uploadId) await takeBackRow(job);
        }
    }
    watchPreparing();
    publish();
}

/** The listener stopped it: leave nothing of a half-sent file. */
async function takeBack(job: Job): Promise<void> {
    const token = getToken();
    if (job.uploadId && token) await deletePersonalUploadAPI(token, job.uploadId).catch(() => undefined);
    await takeBackRow(job);
    notifyLibraryTracksChanged();
}

async function takeBackRow(job: Job): Promise<void> {
    const token = getToken();
    if (!job.createdTrackId || !token) return;
    const trackId = job.createdTrackId;
    job.createdTrackId = undefined;
    job.newTrackId = undefined;
    rowsByFile?.delete(job.key);
    await discardUnsentTrack(token, trackId).catch(() => undefined);
}

async function sendFile(job: Job): Promise<PersonalUpload> {
    const { signal } = job.stop;
    const { blob, track, cover } = await prepare(job);
    const durationSeconds = track.duration && track.duration > 0 ? track.duration : undefined;
    let upload = await openUpload(job, {
        trackId: track.id,
        sizeBytes: blob.size,
        ...(durationSeconds ? { durationSeconds } : {}),
        rightsConfirmed: true,
        ...(job.createdTrackId ? { newTrack: true } : {}),
    });
    job.uploadId = upload.id;
    if (upload.status !== "uploading") return upload;

    if (cover && !upload.artworkUrl) {
        // A missing cover never costs the listener their song.
        await putBlobWithProgress(`${API_BASE}/library/uploads/${upload.id}/artwork`, cover, {
            token: requireToken(), signal, stallMs: STALL_MS,
        }).catch(() => undefined);
    }
    let index = upload.receivedParts;
    while (index < upload.partCount) {
        const from = index * upload.partBytes;
        const part = blob.slice(from, from + upload.partBytes, "application/octet-stream");
        const { id } = upload;
        const partIndex = index;
        try {
            ({ receivedParts: index } = await persist(signal, () =>
                putBlobWithProgress<{ receivedParts: number }>(`${API_BASE}/library/uploads/${id}/parts/${partIndex}`, part, {
                    token: requireToken(),
                    signal,
                    stallMs: STALL_MS,
                    onProgress: (share) => {
                        job.sentBytes = from + part.size * share;
                        publish();
                    },
                })));
        } catch (error) {
            // Another tab got further with the same file: carry on from there.
            const received = codeOf(error) === "out_of_order" ? detailOf(error, "receivedParts") : undefined;
            if (typeof received !== "number") throw translated(error);
            index = received;
        }
    }
    try {
        upload = await persist(signal, () => completePersonalUploadAPI(requireToken(), upload.id));
    } catch (error) {
        throw translated(error);
    }
    return upload;
}

/** The bytes to send, and the library row they belong to. */
async function prepare(job: Job): Promise<{ blob: Blob; track: LocalTrack; cover: Blob | null }> {
    if (job.source.kind === "track") {
        const { track } = job.source;
        const blob = await readLocalFile(track);
        if (!blob || !(await isReadable(blob))) throw new UploadFailed("unreadable");
        job.sizeBytes = blob.size;
        return { blob, track, cover: usableCover(await getArtworkBlob(track)) };
    }

    const { file } = job.source;
    if (!(await isReadable(file))) throw new UploadFailed("unreadable");
    const { signal } = job.stop;
    let existing: LocalTrack | undefined;
    try {
        existing = await persist(signal, () => findRow(job.key));
    } catch (error) {
        throw translated(error);
    }
    if (existing) return { blob: file, track: existing, cover: usableCover(await getArtworkBlob(existing)) };

    const { artworkBlob, ...tags } = await extractMetadata(file);
    const seconds = tags.duration ?? 0;
    if (overview && seconds > overview.maxTrackSeconds) throw new UploadFailed("too_long");
    if (!fits(seconds) && overviewStale) await refreshPersonalUploads();
    if (!fits(seconds)) throw new UploadFailed("over_limit");
    const rawName = file.name.replace(/\.[^/.]+$/, "");
    const cover = artworkBlob ? await makeArtworkThumbnail(artworkBlob) : null;
    const newTrackId = (job.newTrackId ??= newLocalTrackId());
    let saved: Awaited<ReturnType<typeof saveTrackForOnlineCopy>>;
    try {
        saved = await persist(signal, () => saveTrackForOnlineCopy(requireToken(), newTrackId, {
            ...tags,
            title: tags.title && tags.title !== rawName ? tags.title : titleFromFileName(file.name),
            sourcePath: file.name,
            fileSize: file.size,
        }, cover));
    } catch (error) {
        throw translated(error);
    }
    const { track, created } = saved;
    if (created) job.createdTrackId = track.id;
    rowsByFile?.set(job.key, track);
    return { blob: file, track, cover: usableCover(cover) };
}

/** Whether this much music fits, as far as this side knows. */
function fits(seconds: number): boolean {
    return !overview || overview.usedSeconds + seconds <= overview.limitSeconds;
}

function usableCover(cover: Blob | null): Blob | null {
    if (!cover || cover.size === 0 || cover.size > MAX_ARTWORK_BYTES) return null;
    const type = cover.type === "image/jpg" ? "image/jpeg" : cover.type;
    return ARTWORK_TYPES.has(type) ? cover.slice(0, cover.size, type) : null;
}

/** A picked file can be gone, or still in a cloud folder the browser cannot open. */
async function isReadable(blob: Blob): Promise<boolean> {
    try {
        await blob.slice(0, 1).arrayBuffer();
        return true;
    } catch {
        return false;
    }
}

/** Open the upload, waiting for room while earlier files are being prepared. */
async function openUpload(job: Job, input: Parameters<typeof startPersonalUploadAPI>[1]): Promise<PersonalUpload> {
    for (let waits = 0; ; waits++) {
        try {
            return await persist(job.stop.signal, () => startPersonalUploadAPI(requireToken(), input));
        } catch (error) {
            if (codeOf(error) !== "busy" || waits >= MAX_BUSY_WAITS) throw translated(error);
            await pause(BUSY_WAIT_MS, job.stop.signal);
        }
    }
}

function requireToken(): string {
    const token = getToken();
    if (!token) throw new UploadFailed("signed_out");
    return token;
}

/** Try again after a lost connection or a passing server problem, not after a refusal. */
async function persist<T>(signal: AbortSignal, attempt: () => Promise<T>): Promise<T> {
    for (let tries = 0; ; tries++) {
        await online(signal);
        try {
            return await attempt();
        } catch (error) {
            if (signal.aborted) throw new UploadStopped();
            if (!isPassing(error)) throw error;
            if (tries >= RETRY_WAITS_MS.length) throw new UploadFailed("connection");
            await pause(RETRY_WAITS_MS[tries]!, signal);
        }
    }
}

function isPassing(error: unknown): boolean {
    if (!(error instanceof ApiRequestError)) return error instanceof TypeError;
    if (codeOf(error)) return false;
    return error.status === 408 || error.status === 429 || error.status >= 500;
}

function detailOf(error: unknown, field: string): unknown {
    if (!(error instanceof ApiRequestError) || !error.details || typeof error.details !== "object") return undefined;
    return (error.details as Record<string, unknown>)[field];
}

function codeOf(error: unknown): string | undefined {
    const code = detailOf(error, "code");
    return typeof code === "string" ? code : undefined;
}

function translated(error: unknown): Error {
    if (error instanceof UploadFailed || error instanceof UploadStopped) return error;
    if (error instanceof ApiRequestError && error.status === 401) return new UploadFailed("signed_out");
    const code = codeOf(error);
    if (code === "busy") return new UploadFailed("processing_failed");
    if (code) return new UploadFailed(failureFrom(code));
    return error instanceof Error ? error : new UploadFailed("unknown");
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        const stop = () => {
            clearTimeout(timer);
            reject(new UploadStopped());
        };
        const timer = setTimeout(() => {
            signal.removeEventListener("abort", stop);
            resolve();
        }, ms);
        if (signal.aborted) stop();
        else signal.addEventListener("abort", stop, { once: true });
    });
}

/** Wait for the network to come back, so an outage does not use up the tries. */
function online(signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.reject(new UploadStopped());
    if (typeof navigator === "undefined" || navigator.onLine !== false) return Promise.resolve();
    return new Promise((resolve, reject) => {
        const done = () => {
            window.removeEventListener("online", back);
            signal.removeEventListener("abort", stop);
        };
        const back = () => { done(); resolve(); };
        const stop = () => { done(); reject(new UploadStopped()); };
        window.addEventListener("online", back);
        signal.addEventListener("abort", stop);
    });
}

export type UploadSummary = {
    total: number;
    ready: number;
    preparing: number;
    /** Files still to send, the one being sent included. */
    toSend: number;
    failed: number;
    /** From 0 to 1, over the bytes of every file not refused. */
    sentShare: number;
    failures: Array<{ failure: UploadFailure; names: string[] }>;
};

export function summarizeUploads(items: readonly UploadItem[]): UploadSummary {
    const failures = new Map<UploadFailure, string[]>();
    const summary = { total: items.length, ready: 0, preparing: 0, toSend: 0, failed: 0 };
    let sent = 0;
    let bytes = 0;
    for (const item of items) {
        if (item.state === "failed") {
            const failure = item.failure ?? "unknown";
            failures.set(failure, [...(failures.get(failure) ?? []), item.name]);
            summary.failed++;
            continue;
        }
        bytes += item.sizeBytes;
        sent += item.sentBytes;
        if (item.state === "ready") summary.ready++;
        else if (item.state === "preparing") summary.preparing++;
        else summary.toSend++;
    }
    return {
        ...summary,
        sentShare: bytes > 0 ? Math.min(1, sent / bytes) : 0,
        failures: [...failures].map(([failure, names]) => ({ failure, names })),
    };
}
