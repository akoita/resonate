/**
 * Resonance, the year in review: pure rules shared by the listener recap
 * (`GET /listening/recap`) and the artist recap (`GET /listening/recap/artist`).
 * No database access here, so the rules are unit-tested directly;
 * `year_recap.service.ts` reads the rows and hands them in.
 *
 * Everything is computed on read from data Resonate already keeps; nothing new
 * is stored. Plays are the same counted plays as "Your listening"
 * (`complete`/`replay` AgentSignals, which exist only while the listener has
 * allowed Resonate to remember their listening).
 */
import {
  ACTIVITY_SLOT_MINUTES,
  type ListeningStatsArtist,
  type ListeningStatsTag,
  type ListeningStatsTrack,
  listenedMsOf,
  type Moment,
  MOMENTS,
  PLAY_ACTIONS,
  playedThrough,
  type ActivitySlot,
} from "./listening_stats.aggregate";

export const YEAR_RECAP_SCHEMA_VERSION = "year-recap/v1";
export const ARTIST_YEAR_RECAP_SCHEMA_VERSION = "artist-year-recap/v1";

/** The first year Resonate offers a recap for. */
export const FIRST_RECAP_YEAR = 2025;
/** A year's recap stays the default through January of the next year. */
const RECAP_GRACE_MONTHS = 1;

/** Artist names listed on a support or making card. */
export const RECAP_NAME_LIMIT = 3;
/** Early-ear releases shown with artwork. */
export const EARLY_EAR_PICKS = 3;
/** Top tracks on the artist recap. */
export const ARTIST_TOP_TRACKS_LIMIT = 5;
/** Stems layered on the stem card: one of each kind, in this order. */
export const SOUNDTRACK_STEM_ORDER = ["drums", "bass", "other", "piano", "guitar", "vocals"] as const;
export const SOUNDTRACK_STEM_LIMIT = 4;

/** The year a recap opens on by default: last year during January, else this year. */
export function defaultRecapYear(now: Date): number {
  const year = now.getUTCFullYear();
  return now.getUTCMonth() < RECAP_GRACE_MONTHS ? year - 1 : year;
}

/** Years a recap may be asked for, newest first. */
export function recapYears(now: Date): number[] {
  const years: number[] = [];
  for (let year = now.getUTCFullYear(); year >= FIRST_RECAP_YEAR; year -= 1) years.push(year);
  return years;
}

/** The UTC span of a recap year, ending now while the year is still running. */
export function recapYearBounds(year: number, now: Date): { from: Date; to: Date } {
  const from = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year + 1, 0, 1));
  return { from, to: now < end ? now : end };
}

export interface RecapArtwork {
  releaseId: string;
  artworkUrl: string | null;
  hasUploadedArtwork: boolean;
  artworkRevision: number;
}

export interface RecapArtistShare extends ListeningStatsArtist {
  /** Share of the year's listened minutes, 0..1. */
  share: number;
}

export interface RecapFirstPlay {
  trackId: string;
  title: string;
  artistName: string;
  releaseId: string;
  /** The release's cover, for the listener's own screen; never in a public copy. */
  artworkUrl: string | null;
  hasUploadedArtwork: boolean;
  artworkRevision: number;
  playedAt: string;
}

export interface RecapSoundtrackStem {
  id: string;
  type: string;
}

/** The listener's most played track that can still be streamed, with its stems. */
export interface RecapSoundtrack extends RecapArtwork {
  trackId: string;
  title: string;
  artistName: string;
  stems: RecapSoundtrackStem[];
}

export interface RecapEarlyEarPick extends RecapArtwork {
  releaseTitle: string;
  artistName: string;
}

export interface YearRecap {
  schemaVersion: typeof YEAR_RECAP_SCHEMA_VERSION;
  year: number;
  years: number[];
  from: string;
  to: string;
  /** Whether new plays are being remembered right now. */
  recording: boolean;
  /** True when the read hit its cap: the numbers cover the most recent plays only. */
  truncated: boolean;
  /** Whether this account runs an artist profile, so the page can link the artist recap. */
  hasArtistProfile: boolean;
  listening: {
    plays: number;
    minutes: number;
    tracks: number;
    artists: number;
    newArtists: number;
    playedThroughRate: number | null;
    saves: number;
    /** 15-minute UTC slots of the year: [slot, plays, seconds]; the browser builds local days. */
    activity: ActivitySlot[];
    topArtists: RecapArtistShare[];
    topTracks: ListeningStatsTrack[];
    genres: ListeningStatsTag[];
    moods: ListeningStatsTag[];
    moments: Record<Moment, number>;
  };
  firstPlay: RecapFirstPlay | null;
  soundtrack: RecapSoundtrack | null;
  support: {
    followed: number;
    followedArtists: string[];
    stemsBought: number;
    stemArtists: number;
    showsBacked: number;
  };
  making: {
    remixesStarted: number;
    remixesPublished: number;
    remixedArtists: string[];
  };
  earlyEar: {
    releases: number;
    picks: RecapEarlyEarPick[];
  };
  dj: {
    sessions: number;
    plays: number;
  };
}

/** Each top artist's share of the year's listened minutes. */
export function withShares(artists: ListeningStatsArtist[], totalMinutes: number): RecapArtistShare[] {
  return artists.map((artist) => ({
    ...artist,
    share: totalMinutes > 0 ? Math.round((artist.minutes / totalMinutes) * 1000) / 1000 : 0,
  }));
}

/** Distinct names in first-seen order, trimmed, capped. */
export function distinctNames(names: Array<string | null | undefined>, limit = RECAP_NAME_LIMIT): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const name = (raw ?? "").trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
    if (out.length >= limit) break;
  }
  return out;
}

/** Up to four stems, one per kind, in the order they are layered in. */
export function pickSoundtrackStems(stems: RecapSoundtrackStem[]): RecapSoundtrackStem[] {
  const byType = new Map<string, RecapSoundtrackStem>();
  for (const stem of stems) {
    const type = stem.type.trim().toLowerCase();
    if (!byType.has(type)) byType.set(type, { id: stem.id, type });
  }
  return SOUNDTRACK_STEM_ORDER.map((type) => byType.get(type))
    .filter((stem): stem is RecapSoundtrackStem => Boolean(stem))
    .slice(0, SOUNDTRACK_STEM_LIMIT);
}

export interface ArtistPlayRow {
  trackId: string;
  userId: string;
  action: string;
  metadata: unknown;
}

export interface ArtistRecapTrack extends RecapArtwork {
  trackId: string;
  title: string;
  releaseTitle: string;
}

export interface ArtistYearRecap {
  schemaVersion: typeof ARTIST_YEAR_RECAP_SCHEMA_VERSION;
  year: number;
  years: number[];
  from: string;
  to: string;
  truncated: boolean;
  artist: { id: string; name: string; imageUrl: string | null };
  /** Every artist profile this account runs, so the page can switch. */
  artists: Array<{ id: string; name: string }>;
  plays: number;
  minutes: number;
  /** Null below SMALL_COUNT_FLOOR, so a handful of listeners can't be singled out. */
  listeners: number | null;
  playedThroughRate: number | null;
  saves: number;
  topTracks: Array<ArtistRecapTrack & { plays: number; listeners: number | null }>;
  moments: Record<Moment, number>;
  releases: number;
  followers: { gained: number; total: number };
  stemsSold: number;
  remixes: { started: number; published: number };
  firstListeners: number | null;
}

/** Listener counts under this are hidden (null) on the artist recap. */
export const SMALL_COUNT_FLOOR = 5;

export function hideSmallCount(count: number): number | null {
  return count < SMALL_COUNT_FLOOR ? null : count;
}

/**
 * Plays of one artist's tracks across listeners. Counts only: no listener is
 * named, and the artist's own plays are left out by the caller.
 */
export function aggregateArtistPlays(rows: ArtistPlayRow[], tracks: Map<string, ArtistRecapTrack>) {
  let plays = 0;
  let ms = 0;
  let through = 0;
  const listeners = new Set<string>();
  const byTrack = new Map<string, { plays: number; listeners: Set<string> }>();
  const moments: Record<Moment, number> = { morning: 0, afternoon: 0, evening: 0, night: 0 };
  for (const row of rows) {
    if (!(PLAY_ACTIONS as readonly string[]).includes(row.action)) continue;
    plays += 1;
    ms += listenedMsOf(row.metadata);
    if (playedThrough(row.metadata)) through += 1;
    listeners.add(row.userId);
    const entry = byTrack.get(row.trackId) ?? { plays: 0, listeners: new Set<string>() };
    entry.plays += 1;
    entry.listeners.add(row.userId);
    byTrack.set(row.trackId, entry);
    const metadata = row.metadata && typeof row.metadata === "object" ? (row.metadata as Record<string, unknown>) : {};
    const bucket = metadata.localHourBucket;
    if (typeof bucket === "string" && (MOMENTS as readonly string[]).includes(bucket)) moments[bucket as Moment] += 1;
  }
  const topTracks = [...byTrack.entries()]
    .filter(([trackId]) => tracks.has(trackId))
    .sort(([aId, a], [bId, b]) => b.plays - a.plays || b.listeners.size - a.listeners.size || aId.localeCompare(bId))
    .slice(0, ARTIST_TOP_TRACKS_LIMIT)
    .map(([trackId, entry]) => ({
      ...tracks.get(trackId)!,
      plays: entry.plays,
      listeners: hideSmallCount(entry.listeners.size),
    }));
  // With only a few listeners, when they listen would point at who they are.
  const fewListeners = listeners.size < SMALL_COUNT_FLOOR;
  return {
    plays,
    minutes: Math.round(ms / 60_000),
    listeners: hideSmallCount(listeners.size),
    playedThroughRate: plays > 0 ? Math.round((through / plays) * 1000) / 1000 : null,
    topTracks,
    moments: fewListeners ? { morning: 0, afternoon: 0, evening: 0, night: 0 } : moments,
  };
}

/** Activity in a public recap: one slot per UTC month, placed mid-month. */
const SLOT_MS = ACTIVITY_SLOT_MINUTES * 60_000;
const MID_MONTH_DAY = 15;

/**
 * Folds the 15-minute activity slots into one slot per month, so a public
 * link shows the shape of the year without saying when, day by day, the
 * listener was listening.
 */
export function monthlyActivity(activity: ActivitySlot[]): ActivitySlot[] {
  const byMonth = new Map<number, ActivitySlot>();
  for (const [slot, plays, seconds] of activity) {
    const at = new Date(slot * SLOT_MS);
    const mid = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), MID_MONTH_DAY, 12);
    const key = Math.floor(mid / SLOT_MS);
    const current = byMonth.get(key);
    byMonth.set(key, current ? [key, current[1] + plays, current[2] + seconds] : [key, plays, seconds]);
  }
  return [...byMonth.values()].sort((a, b) => a[0] - b[0]);
}

/**
 * The version of a listener's year that a public link shows. It keeps what the
 * story cards say about the music (counts, top artists and songs, genres,
 * moods, moments) and drops what says more about the person than the music:
 * day-level activity, the exact moment of the first play, who they follow or
 * remixed, their early picks, the stems soundtrack and the artist-profile flag.
 * Release artwork is dropped too: catalog covers are not ours to republish.
 */
export function toPublicRecap(recap: YearRecap): YearRecap {
  const noArtwork = { artworkUrl: null, hasUploadedArtwork: false, artworkRevision: 0 };
  return {
    ...recap,
    years: [recap.year],
    recording: false,
    hasArtistProfile: false,
    listening: {
      ...recap.listening,
      activity: monthlyActivity(recap.listening.activity),
      topArtists: recap.listening.topArtists.map((artist) => ({ ...artist, ...noArtwork })),
      topTracks: recap.listening.topTracks.map((track) => ({ ...track, ...noArtwork })),
    },
    firstPlay: recap.firstPlay
      ? { ...recap.firstPlay, ...noArtwork, playedAt: `${recap.firstPlay.playedAt.slice(0, 10)}T12:00:00.000Z` }
      : null,
    soundtrack: null,
    support: { ...recap.support, followedArtists: [] },
    making: { ...recap.making, remixedArtists: [] },
    earlyEar: { releases: recap.earlyEar.releases, picks: [] },
  };
}

/** Share tokens: 16 random bytes, base64url, 22 characters. */
export const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;
