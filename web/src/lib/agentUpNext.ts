import { creditedProfileId } from "./artistRoutes";
import { chipsFromRequest } from "./agentSessionRequest";
import type { AgentNextPickResponse, AgentNextPreferences, AgentRequestCoverage, AgentSessionLicense } from "./api";
import type { DjPickNote, DjSet } from "./agentDjSet";
import type { LocalTrack } from "./localLibrary";
import { presetNameLabel } from "./djPresetLabels";
import { pickReasonText } from "./djPickReasonText";
import type { Translator } from "../i18n/translator";

/** How many upcoming DJ picks the Now & Up next card lists (#2243). */
export const UP_NEXT_COUNT = 3;

/** Sentences of the shared vocabulary that say nothing a listener can use. */
const UNHELPFUL_REASONS = new Set(["Catalog candidate"]);

/** Whether a sentence of the vocabulary tells the listener anything. */
export function isUsefulReason(line: string): boolean {
    return line.trim() !== "" && !UNHELPFUL_REASONS.has(line.trim());
}

/**
 * One plain reason from the server's explanation vocabulary. The pick's free
 * `reason` string can carry model text, so it is never read here.
 */
export function reasonSentence(explanation?: readonly string[]): string | undefined {
    return explanation
        ?.map((line) => (typeof line === "string" ? line.trim() : ""))
        .find(isUsefulReason);
}

/** What to remember about each pick of a next-pick response, keyed by track id. */
export function pickNotesFromResponse(result: AgentNextPickResponse): Record<string, DjPickNote> {
    const source: DjPickNote["source"] =
        result.curatedBy === "llm" && !result.runtimeFallback ? "ai" : "rules";
    const notes: Record<string, DjPickNote> = {};
    const add = (id: string | undefined, explanation?: readonly string[], requestMatch?: boolean) => {
        if (!id) return;
        const reason = reasonSentence(explanation);
        notes[id] = {
            ...(reason ? { reason } : {}),
            source,
            ...(typeof requestMatch === "boolean" ? { matched: requestMatch } : {}),
        };
    };
    add(result.track?.id, result.explanation);
    for (const pick of result.tracks ?? []) add(pick.trackId, pick.explanation, pick.requestMatch);
    return notes;
}

/**
 * What Session History says about a session's first picks (#2243): the
 * server-kept explanation and who curated them. Picks without either are left out.
 */
export function pickNotesFromLicenses(
    licenses: ReadonlyArray<Pick<AgentSessionLicense, "trackId" | "recommendation">>,
): Record<string, DjPickNote> {
    const notes: Record<string, DjPickNote> = {};
    for (const license of licenses) {
        const summary = license.recommendation;
        const reason = reasonSentence(summary?.recommendation?.explanation);
        const source: DjPickNote["source"] =
            summary?.curatedBy === "llm" ? "ai" : summary?.curatedBy === "rules" ? "rules" : undefined;
        const matched = typeof summary?.requestMatch === "boolean" ? summary.requestMatch : undefined;
        if (!reason && !source && matched === undefined) continue;
        notes[license.trackId] = {
            ...(reason ? { reason } : {}),
            ...(source ? { source } : {}),
            ...(matched !== undefined ? { matched } : {}),
        };
    }
    return notes;
}

/**
 * The kicker for a pick: who chose it, in words that never overclaim. A
 * rule-based pick or a fallback never claims an AI pick (#2075), and a pick the
 * client has no note on says only that it is part of the session.
 */
export function pickSourceLabel(note: DjPickNote | undefined, t: Translator<"Dj">): string {
    if (!note?.source) return t("upNext.sourceUnknown");
    return t(note.source === "ai" ? "upNext.sourceAi" : "upNext.sourceRules");
}

export type UpNextItem = {
    /** The catalog id the DJ set and the server know the track by. */
    id: string;
    title: string;
    artist: string;
    /** The credited artist's profile, for the artist link and Follow (#2750); null when unknown. Never the uploader's. */
    artistId: string | null;
    artworkUrl: string | null;
    reason: string | null;
    sourceLabel: string;
    /** Where the track sits in the player queue now. */
    queueIndex: number;
};

export type UpNextView = {
    now: UpNextItem | null;
    upNext: UpNextItem[];
    /** Why the DJ opened with this track (#3028); only while the set's first track plays. */
    opening?: string;
};

const setId = (track: LocalTrack) => track.catalogTrackId || track.id;

function toItem(track: LocalTrack, queueIndex: number, set: DjSet, t: Translator<"Dj">): UpNextItem {
    const id = setId(track);
    const note = set.picks?.[id] ?? set.picks?.[track.id];
    return {
        id,
        title: track.title,
        artist: track.artist?.trim() || track.creditedArtistName?.trim() || track.albumArtist?.trim() || t("upNext.unknownArtist"),
        // `track.artistId` is the release's uploading account, not the artist.
        artistId: creditedProfileId({
            artist: track.artist?.trim() || track.creditedArtistName,
            creditedArtistId: track.creditedArtistId,
            creditedArtistName: track.creditedArtistName,
        }),
        artworkUrl: track.remoteArtworkUrl || null,
        reason: note?.reason ? pickReasonText(note.reason, t) : null,
        sourceLabel: pickSourceLabel(note, t),
        queueIndex,
    };
}

function inSet(track: LocalTrack, set: DjSet): boolean {
    return set.trackIds.includes(track.id) || (!!track.catalogTrackId && set.trackIds.includes(track.catalogTrackId));
}

const GAP_CHIP_KIND: Record<AgentRequestCoverage["gaps"][number]["filter"], string> = {
    genres: "genre",
    moods: "mood",
    energy: "energy",
    bpm: "bpm",
};

/**
 * One sentence on why the session opened with this track (#3028). It names only
 * what the client knows: the moment or filters the pick matched, else the
 * server's own reason, else that nothing guided the choice yet.
 */
export function openingLine(
    title: string,
    note: DjPickNote | undefined,
    preferences: AgentNextPreferences,
    t: Translator<"Dj">,
    coverage?: AgentRequestCoverage | null,
): string {
    if (note?.matched) {
        if (preferences.sessionIntentName) {
            return t("opening.fits", { title, name: presetNameLabel(preferences.sessionIntentName, t) });
        }
        // A pick can belong to the request without meeting every filter (the genre
        // fits, the energy does not). Name only the filters every pick met.
        const missed = new Set((coverage?.gaps ?? []).map((gap) => GAP_CHIP_KIND[gap.filter]));
        const asked = chipsFromRequest(preferences.request, t)
            .filter((chip) => !missed.has(chip.kind))
            .map((chip) => chip.label);
        if (asked.length > 0) return t("opening.matches", { title, asked: asked.join(", ") });
    }
    if (note?.reason) {
        const reason = pickReasonText(note.reason, t);
        return t("opening.reason", { title, reason: `${reason.charAt(0).toLowerCase()}${reason.slice(1)}` });
    }
    return t("opening.guess", { title });
}

/**
 * The DJ track playing now and the next DJ picks queued after it. Tracks the
 * listener queued themselves are not the DJ's and are left out.
 */
export function buildUpNext(
    queue: readonly LocalTrack[],
    currentIndex: number,
    set: DjSet | null,
    t: Translator<"Dj">,
    count: number = UP_NEXT_COUNT,
    coverage?: AgentRequestCoverage | null,
): UpNextView {
    if (!set) return { now: null, upNext: [] };
    const current = currentIndex >= 0 ? queue[currentIndex] : undefined;
    const now = current && inSet(current, set) ? toItem(current, currentIndex, set, t) : null;
    const upNext: UpNextItem[] = [];
    for (let index = Math.max(currentIndex + 1, 0); index < queue.length && upNext.length < count; index += 1) {
        const track = queue[index];
        if (inSet(track, set)) upNext.push(toItem(track, index, set, t));
    }
    const opens = current !== undefined && now !== null && now.id === set.trackIds[0];
    return {
        now,
        upNext,
        ...(opens
            ? { opening: openingLine(now.title, set.picks?.[now.id] ?? set.picks?.[current.id], set.preferences, t, coverage) }
            : {}),
    };
}
