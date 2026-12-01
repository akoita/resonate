/**
 * Artist intros in AI DJ sessions (#2796): when the DJ plays a track whose
 * artist recorded a short intro in their own voice (#2795), the intro plays
 * just before the track. These rules keep that rare and easy to turn off.
 *
 * - The listener setting "Play artist intros" is on unless they switch it off
 *   (stored on this device).
 * - At most one intro every few tracks, so the music stays the point.
 * - The same intro never plays twice in a listening session (this tab).
 * - An intro is not a play: it is played on its own audio element and never
 *   reaches play counts, listening stats or payouts.
 */
import type { LocalTrack } from "./localLibrary";
import { recordProductAnalyticsFromBrowser } from "./productAnalytics";

/** Tracks that must start without an intro after one has played. Two means at most one intro every three tracks. */
export const DJ_INTRO_MIN_TRACKS_BETWEEN = 2;
/** An intro that has not ended by then is cut, so a stalled file never holds the music back. */
export const DJ_INTRO_TIMEOUT_MS = 25_000;

const SETTING_KEY = "resonate.dj.playArtistIntros";
const SESSION_KEY = "resonate.dj.introsPlayed";
const SESSION_MAX_IDS = 200;

export type DjIntroPlan = {
    /** Tracks whose intro already played in this session. */
    played: string[];
    /** Tracks started since the last intro; Infinity before the first. */
    tracksSinceIntro: number;
};

export const EMPTY_DJ_INTRO_PLAN: DjIntroPlan = { played: [], tracksSinceIntro: Number.POSITIVE_INFINITY };

const trackKey = (track: Pick<LocalTrack, "id" | "catalogTrackId">) => track.catalogTrackId || track.id;

/**
 * Decide, as a track starts, whether its intro plays first. Call it once per
 * track start, intro or not, so the gap between intros counts every track.
 */
export function decideDjIntro(
    plan: DjIntroPlan,
    track: Pick<LocalTrack, "id" | "catalogTrackId" | "djIntro">,
    enabled: boolean,
): { play: boolean; plan: DjIntroPlan } {
    const key = trackKey(track);
    const play =
        enabled &&
        !!track.djIntro?.url &&
        plan.tracksSinceIntro >= DJ_INTRO_MIN_TRACKS_BETWEEN &&
        !plan.played.includes(key);
    if (play) {
        return { play, plan: { played: [...plan.played, key].slice(-SESSION_MAX_IDS), tracksSinceIntro: 0 } };
    }
    return { play, plan: { played: plan.played, tracksSinceIntro: plan.tracksSinceIntro + 1 } };
}

/** "Intro by Ama", or a plain "Artist intro" when the track has no artist name. */
export function djIntroLabel(track: Pick<LocalTrack, "artist" | "albumArtist">): string {
    const name = track.artist?.trim() || track.albumArtist?.trim();
    return name ? `Intro by ${name}` : "Artist intro";
}

/** The listener setting; on unless they turned it off on this device. */
export function readDjIntrosEnabled(): boolean {
    try {
        return window.localStorage.getItem(SETTING_KEY) !== "off";
    } catch {
        return true;
    }
}

export function writeDjIntrosEnabled(enabled: boolean): void {
    try {
        window.localStorage.setItem(SETTING_KEY, enabled ? "on" : "off");
    } catch {
        // Storage refused (private window): the setting lasts for this page only.
    }
}

/** The intros already heard in this tab, so a reload does not replay them. */
export function loadDjIntroPlan(): DjIntroPlan {
    try {
        const raw = window.sessionStorage.getItem(SESSION_KEY);
        const parsed: unknown = raw ? JSON.parse(raw) : null;
        if (!parsed || typeof parsed !== "object") return EMPTY_DJ_INTRO_PLAN;
        const { played, tracksSinceIntro } = parsed as Record<string, unknown>;
        return {
            played: Array.isArray(played) ? played.filter((id): id is string => typeof id === "string").slice(-SESSION_MAX_IDS) : [],
            tracksSinceIntro: typeof tracksSinceIntro === "number" && tracksSinceIntro >= 0 ? tracksSinceIntro : Number.POSITIVE_INFINITY,
        };
    } catch {
        return EMPTY_DJ_INTRO_PLAN;
    }
}

export function saveDjIntroPlan(plan: DjIntroPlan): void {
    try {
        // JSON has no Infinity; a large number reads back the same way.
        const tracksSinceIntro = Number.isFinite(plan.tracksSinceIntro) ? plan.tracksSinceIntro : 1_000_000;
        window.sessionStorage.setItem(SESSION_KEY, JSON.stringify({ played: plan.played, tracksSinceIntro }));
    } catch {
        // Not stored: the plan still holds for this page.
    }
}

/** How an intro ended, or the listener's setting change (#2799). */
export type DjIntroOutcome = "finished" | "skipped" | "failed";
export type DjIntroAnalyticsAction = DjIntroOutcome | "turned_off" | "turned_on";

/**
 * Counts for the AI DJ quality dashboard (#2799): the action and the track id,
 * nothing else. Sent only under the listener's analytics consent, like every
 * product event; an intro never becomes a playback event.
 */
export function recordDjIntroAnalytics(action: DjIntroAnalyticsAction, trackId?: string): void {
    recordProductAnalyticsFromBrowser("agent.artist_intro", {
        ...(trackId ? { subjectType: "track", subjectId: trackId } : {}),
        payload: { action, ...(trackId ? { trackId } : {}) },
    });
}

export function recordDjIntroOutcome(track: Pick<LocalTrack, "id" | "catalogTrackId">, outcome: DjIntroOutcome): void {
    recordDjIntroAnalytics(outcome, track.catalogTrackId || track.id);
}
