import type { LISTENING_STATS_WINDOWS } from "../constants";
import type { AiDisclosure } from "./catalog";

export type ListeningMoment = "morning" | "afternoon" | "evening" | "night";

export interface ListeningStatsTag {
  name: string;
  plays: number;
  share: number;
}

// ========== Jump back in (Home: recently played) ==========

export type RecentArtwork = {
  releaseId: string;
  artworkUrl: string | null;
  hasUploadedArtwork: boolean;
  artworkRevision: number;
};

export type RecentPlayItem =
  | (RecentArtwork & {
      kind: "release";
      title: string;
      releaseType: string;
      isRemix: boolean;
      artistId: string | null;
      artistName: string;
      aiDisclosure: AiDisclosure | null;
      lastTrackId: string;
      lastTrackTitle: string;
      lastPlayedAt: string;
    })
  | {
      kind: "playlist";
      playlistId: string;
      name: string;
      isOwner: boolean;
      visibility: string;
      trackCount: number;
      covers: RecentArtwork[];
      lastTrackId: string;
      lastTrackTitle: string;
      lastPlayedAt: string;
    };

export type ListeningRecent = {
  schemaVersion: string;
  recording: boolean;
  items: RecentPlayItem[];
  /** Pages opened on any device (`RecentView` entries). Absent from an older backend. */
  pages?: unknown[];
  /** Last Clear or taste reset; hides everything up to it, plays included. */
  clearedAt?: string | null;
  serverTime?: string;
};

export type ListeningStatsWindow = (typeof LISTENING_STATS_WINDOWS)[number];

export interface ListeningStatsArtwork {
  releaseId: string;
  artworkUrl: string | null;
  hasUploadedArtwork: boolean;
  artworkRevision: number;
}

export interface ListeningStatsArtist extends ListeningStatsArtwork {
  artistId: string | null;
  name: string;
  plays: number;
  minutes: number;
  tracks: number;
}

export interface ListeningStatsTrack extends ListeningStatsArtwork {
  trackId: string;
  title: string;
  artistId: string | null;
  artistName: string;
  releaseTitle: string;
  plays: number;
  minutes: number;
  available: boolean;
}

export interface ListeningStats {
  schemaVersion: "listening-stats/v1";
  windowDays: ListeningStatsWindow;
  from: string;
  to: string;
  recording: boolean;
  truncated: boolean;
  summary: {
    plays: number;
    minutes: number;
    tracks: number;
    artists: number;
    newArtists: number;
    playedThroughRate: number | null;
    saves: number;
    previous: { plays: number; minutes: number };
  };
  /**
   * Plays in 15-minute UTC slots, oldest first: [slot since the epoch, plays,
   * listened seconds]. The browser groups them into local days, so the server
   * never needs the listener's time zone.
   */
  activity: Array<[slot: number, plays: number, seconds: number]>;
  topArtists: ListeningStatsArtist[];
  topTracks: ListeningStatsTrack[];
  genres: ListeningStatsTag[];
  moods: ListeningStatsTag[];
  moments: Record<ListeningMoment, number>;
  weekdayPlays: number;
  weekendPlays: number;
}

/** Resonance, the year in review (#year-recap/v1). */
export interface YearRecapArtist extends ListeningStatsArtist {
  /** Share of the year's listened minutes, 0..1. */
  share: number;
}

export interface YearRecapSoundtrack extends ListeningStatsArtwork {
  trackId: string;
  title: string;
  artistName: string;
  stems: Array<{ id: string; type: string }>;
}

export interface YearRecapEarlyEarPick extends ListeningStatsArtwork {
  releaseTitle: string;
  artistName: string;
}

export interface YearRecap {
  schemaVersion: "year-recap/v1";
  year: number;
  years: number[];
  from: string;
  to: string;
  recording: boolean;
  truncated: boolean;
  listening: {
    plays: number;
    minutes: number;
    tracks: number;
    artists: number;
    newArtists: number;
    playedThroughRate: number | null;
    saves: number;
    activity: Array<[slot: number, plays: number, seconds: number]>;
    topArtists: YearRecapArtist[];
    topTracks: ListeningStatsTrack[];
    genres: ListeningStatsTag[];
    moods: ListeningStatsTag[];
    moments: Record<ListeningMoment, number>;
  };
  firstPlay: { trackId: string; title: string; artistName: string; releaseId: string; artworkUrl?: string | null; hasUploadedArtwork?: boolean; artworkRevision?: number; playedAt: string } | null;
  soundtrack: YearRecapSoundtrack | null;
  support: {
    followed: number;
    followedArtists: string[];
    stemsBought: number;
    stemArtists: number;
    showsBacked: number;
  };
  making: { remixesStarted: number; remixesPublished: number; remixedArtists: string[] };
  earlyEar: { releases: number; picks: YearRecapEarlyEarPick[] };
  dj: { sessions: number; plays: number };
  /** Whether this account runs an artist profile (it has an artist recap too). */
  hasArtistProfile: boolean;
}

export interface ArtistYearRecapTrack extends ListeningStatsArtwork {
  trackId: string;
  title: string;
  releaseTitle: string;
  plays: number;
  /** Null when fewer than 5 listeners: small counts are not shown. */
  listeners: number | null;
}

export interface ArtistYearRecap {
  schemaVersion: "artist-year-recap/v1";
  year: number;
  years: number[];
  from: string;
  to: string;
  truncated: boolean;
  artist: { id: string; name: string; imageUrl: string | null };
  artists: Array<{ id: string; name: string }>;
  plays: number;
  minutes: number;
  /** Null when fewer than 5 listeners: small counts are not shown. */
  listeners: number | null;
  playedThroughRate: number | null;
  saves: number;
  topTracks: ArtistYearRecapTrack[];
  moments: Record<ListeningMoment, number>;
  releases: number;
  followers: { gained: number; total: number };
  stemsSold: number;
  remixes: { started: number; published: number };
  /** Null when fewer than 5. */
  firstListeners: number | null;
}
