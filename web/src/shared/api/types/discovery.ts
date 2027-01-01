import type { AiDisclosure } from "./catalog";

export type PopularityWindow = "24h" | "7d" | "30d";

export interface TrendingTrackItem {
  rank: number;
  trackId: string;
  title: string;
  artist: string | null;
  artistId: string;
  releaseId: string;
  releaseTitle: string;
  genre: string | null;
  artworkUrl: string | null;
  artworkMimeType: string | null;
  artworkRevision?: number | null;
  aiDisclosure?: AiDisclosure | null;
  score: number;
  plays: number;
  uniqueListeners: number;
  saves: number;
}

export interface TopArtistItem {
  rank: number;
  /**
   * Stable credited profile ID from the artist-engagement serving row.
   * Null remains accepted for older cached responses.
   */
  artistId: string | null;
  name: string;
  imageUrl: string | null;
  score: number;
  plays: number;
  uniqueListeners: number;
  saves: number;
}

export interface PopularityResponse<T> {
  window: PopularityWindow;
  genre: string | null;
  minimumAudience: number;
  /** When the served snapshot was computed (ISO); null when there are no rows. */
  computedAt?: string | null;
  items: T[];
}

export type SongRecommendationItem = {
  id: string;
  title: string;
  artistId: string;
  artist?: string | null;
  releaseId?: string;
  releaseTitle?: string;
  genre?: string | null;
  moods?: string[];
  artworkMimeType?: string | null;
  artworkRevision?: number | null;
  aiDisclosure?: AiDisclosure | null;
  score?: number;
  reasons?: string[];
};

export type SongRecommendationsResponse = {
  userId: string;
  /** #1449: correlates recommendation.served / .clicked impressions. */
  requestId?: string;
  preferences: {
    mood?: string;
    energy?: "low" | "medium" | "high";
    genres?: string[];
    allowExplicit?: boolean;
  };
  cohortContext?: {
    applied: boolean;
    count: number;
    cohorts: Array<{
      cohortId: string;
      cohortType: string;
      reasonCode: string;
      title: string;
    }>;
  };
  items: SongRecommendationItem[];
};

export type HomeFeedRailKind =
  | "because_genre"
  | "listening_genre"
  | "new_from_artists"
  | "trending_genre"
  | "exploration"
  | "catalog_signal";

export interface HomeFeedItem {
  id: string;
  title: string;
  artist: string | null;
  artistId: string;
  releaseId: string;
  releaseTitle: string;
  genre: string | null;
  moods: string[];
  artworkMimeType: string | null;
  artworkRevision?: number | null;
  aiDisclosure?: AiDisclosure | null;
  reasons: string[];
}

export interface HomeFeedRail {
  id: string;
  kind: HomeFeedRailKind;
  title: string;
  /** Categorical, human-readable — never itemized listener history. */
  explanation: string;
  items: HomeFeedItem[];
}

export interface HomeFeedResponse {
  userId: string;
  requestId: string;
  /** #1455: ranker variant label, forwarded on served/clicked events. */
  rankerVariant?: string;
  /** #1455: experiment key; null when no experiment is configured. */
  experimentKey?: string | null;
  cold: boolean;
  rails: HomeFeedRail[];
}

export type TasteMemorySettings = {
  socialMatchingEnabled: boolean;
  citySceneDiscoveryEnabled: boolean;
  agentPlaybackTrainingEnabled: boolean;
  /** Home and the catalog list fully AI-generated releases. Older servers omit it. */
  showAiGeneratedMusic?: boolean;
  recommendationExplanationPreference: "compact" | "balanced" | "detailed";
  resetAt: string | null;
};

export type TasteSignalControl = {
  id: string;
  signalType:
    | "genre"
    | "mood"
    | "artist"
    | "scene"
    | "intent"
    | "novelty"
    | "replay"
    | "commerce"
    | "energy"
    | "note"
    | "lane";
  value: string;
  /** `boosted` and `declared` only come from confirmed taste edits (#1961). */
  action: "hidden" | "downranked" | "boosted" | "declared";
  source: string | null;
  createdAt: string;
};

/** What the manual "add a signal" form may write; the rest come from taste edits. */
export type ManualTasteSignalAction = "hidden" | "downranked";

export type ProposedTasteEditKind =
  | "downrank_genre"
  | "boost_genre"
  | "hide_artist"
  | "downrank_mood"
  | "boost_mood"
  | "energy_preference"
  | "written_preference"
  | "unmapped";

/** One proposed change from a preview. Nothing is stored until it is applied. */
export type ProposedTasteEdit = {
  id: string;
  kind: ProposedTasteEditKind;
  /** `null` for `unmapped` rows, which can never be applied. */
  signalType: TasteSignalControl["signalType"] | null;
  value: string;
  action: TasteSignalControl["action"] | null;
  phrase: string;
  statement: string;
};

export type TasteEditPreviewResponse = { items: ProposedTasteEdit[] };

/** The part of a proposed edit the apply call needs. */
export type ConfirmedTasteEdit = {
  signalType: TasteSignalControl["signalType"];
  value: string;
  action: TasteSignalControl["action"];
};

export type TasteMemoryContextSummary = {
  localHourBucket: "night" | "morning" | "afternoon" | "evening";
  weekdayKind: "weekday" | "weekend";
  favoredGenres: string[];
  favoredMoods: string[];
};

export type ListeningLaneContextKey =
  | "night:weekday"
  | "night:weekend"
  | "morning:weekday"
  | "morning:weekend"
  | "afternoon:weekday"
  | "afternoon:weekend"
  | "evening:weekday"
  | "evening:weekend";

export type ListeningLane = {
  id: string;
  label: string;
  genreWeights: Record<string, number>;
  moodWeights: Record<string, number>;
  strength: number;
  contexts: Partial<Record<ListeningLaneContextKey, number>>;
  energyBand: "low" | "medium" | "high" | null;
  hidden: boolean;
};

/**
 * Why a listener has no listening lanes (#2270). Absent on older servers and
 * whenever there is at least one lane.
 */
export type ListeningLanesEmptyReason =
  | "no_signals"
  | "unknown_genres"
  | "too_few_sessions"
  | "evidence_decayed";

/**
 * Declared boosts that no longer match what the listener plays (#2101). Absent
 * on older servers; treat `undefined` as `null`.
 */
export type TasteDrift = {
  staleBoosts: Array<{
    controlId: string;
    signalType: "genre" | "mood";
    value: string;
    boostedAt: string;
  }>;
  listeningGenres: string[];
  listeningMoods: string[];
};

export type TasteMemoryResponse = {
  schemaVersion: "listener-taste-memory/v1";
  settings: TasteMemorySettings;
  summary: {
    favoredGenres: string[];
    favoredMoods: string[];
    favoredArtists: string[];
    favoredEnergyBands?: string[];
    favoredTempoBands?: string[];
    contexts?: TasteMemoryContextSummary[];
    listeningLanes?: ListeningLane[];
    /** Why `listeningLanes` is empty; null when it is not (#2270). */
    listeningLanesEmptyReason?: ListeningLanesEmptyReason | null;
    tasteDrift?: TasteDrift | null;
    recentIntents: string[];
    noveltyPattern: string;
    commercePreference: string;
    explanationPreference: string;
  };
  controls: TasteSignalControl[];
  privacy: {
    socialMatching: "enabled" | "disabled";
    citySceneDiscovery: "enabled" | "disabled";
    agentPlaybackTraining: "enabled" | "disabled";
    notes: string[];
  };
};

// ========== Discovery Journal (Sonic Radar, ADR-TE-5) ==========

export type DiscoveryJournalNextAction = {
  kind: "show_campaign" | "artist_page";
  label: string;
  href: string;
};

export type DiscoveryJournalItem = {
  trackId: string;
  title: string;
  artistId: string;
  artistName: string;
  releaseId: string;
  releaseTitle: string;
  artworkUrl: string | null;
  hasUploadedArtwork: boolean;
  artworkRevision: number;
  resonatedAt: string;
  followUp: "replayed" | "saved";
  discovery: boolean;
  reason: { code: string; text: string };
  /** One per artist: set on the artist's first item, null on the rest. */
  nextAction: DiscoveryJournalNextAction | null;
};

export type DiscoveryJournalGroup = {
  key: string;
  sessionId: string | null;
  /** UTC calendar day (YYYY-MM-DD). */
  date: string;
  items: DiscoveryJournalItem[];
};

/** Played through (90%+) but not yet replayed or saved: one save from resonating. */
export type DiscoveryJournalPendingItem = {
  trackId: string;
  title: string;
  artistId: string;
  artistName: string;
  releaseId: string;
  releaseTitle: string;
  artworkUrl: string | null;
  hasUploadedArtwork: boolean;
  artworkRevision: number;
  /** ISO time of the 90%+ completion. */
  completedAt: string;
  /** ISO time (completedAt + 7 days): the last moment a save or replay still counts. */
  followUpBy: string;
  discovery: boolean;
};

/** A recent track by an artist whose music already resonated with the listener. */
export type DiscoveryJournalNewReleaseItem = {
  trackId: string;
  title: string;
  artistId: string;
  artistName: string;
  releaseId: string;
  releaseTitle: string;
  artworkUrl: string | null;
  hasUploadedArtwork: boolean;
  artworkRevision: number;
  /** ISO time the release arrived on Resonate. */
  addedAt: string;
  reason: { code: string; text: string };
};

export type DiscoveryJournal = {
  schemaVersion: "discovery-journal/v1";
  window: { days: number; from: string; to: string };
  headline: { resonantDiscoveriesThisWeek: number; newArtistsThisWeek: number };
  groups: DiscoveryJournalGroup[];
  /** Newest first, at most 12. Optional so an older backend still parses. */
  pending?: DiscoveryJournalPendingItem[];
  /**
   * Newest release first, at most 12 and two per artist; excludes tracks already
   * played or saved. Optional so an older backend still parses.
   */
  newFromDiscovered?: DiscoveryJournalNewReleaseItem[];
};
