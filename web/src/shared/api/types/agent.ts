import type { ListeningLaneContextKey } from "./discovery";

// ========== Agent Config API ==========

export type AgentIdentityStatus = "local" | "pending" | "minted" | "attested";

export type AgentConfig = {
  id: string;
  userId: string;
  name: string;
  vibes: string[];
  stemTypes: string[];
  /** Always runs as curate; a stored legacy "buy" is read as curate (ADR-TE-1.4). */
  sessionMode: "curate" | "buy";
  monthlyCapUsd: number;
  isActive: boolean;
  /** Include tracks flagged explicit in the DJ's picks. Off unless the listener turns it on (#2088). */
  allowExplicit?: boolean;
  identityStatus: AgentIdentityStatus;
  identityChainId: number | null;
  identityRegistry: string | null;
  identityTokenId: string | null;
  identityTxHash: string | null;
  identityCredential: Record<string, unknown> | null;
  learnedTasteProfile: {
    schemaVersion: "agent-taste-profile/v1" | "agent-taste-profile/v2";
    score: number;
    tier: "New" | "Emerging" | "Focused" | "Deep";
    signals: number;
    positiveSignals: number;
    negativeSignals: number;
    acceptanceRate: number;
    genresExplored: string[];
    favoredGenres: string[];
    genreWeights: Record<string, number>;
    moodWeights?: Record<string, number>;
    artistWeights?: Record<string, number>;
    energyBandWeights?: Record<string, number>;
    tempoBandWeights?: Record<string, number>;
    contextWeights?: Record<string, {
      genreWeights: Record<string, number>;
      moodWeights: Record<string, number>;
    }>;
    diversity: number;
    depth: number;
    consistency: number;
    updatedAt: string;
  } | null;
  tasteScore: number;
  tasteUpdatedAt: string | null;
  reputationScore: number;
  reputationSnapshot: {
    score: number;
    tier: "New" | "Emerging" | "Trusted" | "Proven";
    sessions: number;
    tracksCurated: number;
    totalSpendUsd: number;
    monthlyCapUsd: number;
    genresExplored: string[];
    acceptanceRate: number;
    budgetUtilization: number;
    tasteDepth: number;
    updatedAt: string;
  } | null;
  reputationAttestedAt: string | null;
  reputationTxHash: string | null;
  createdAt: string;
  updatedAt: string;
};

export interface AgentSessionLicense {
  id: string;
  trackId: string;
  type: string;
  priceUsd: number;
  recommendation?: AgentRecommendationSummary | null;
  track: {
    id: string;
    title: string;
    artist: string | null;
    releaseId: string;
    release: {
      id: string;
      artworkMimeType: string | null;
      artworkRevision?: number | null;
      artworkUrl?: string | null;
      title: string;
    };
  };
}

export type AgentRecommendationSignal = {
  label: string;
  weight: number;
  reason: string;
};

export type AgentAudioFeatureSummary = {
  source?: string;
  confidence?: number;
  tempoBpm?: number;
  energyBand?: "low" | "medium" | "high";
  /** Per-field provenance (#1960); only a measured tempo is a real BPM. */
  featureSources?: { tempo?: "measured" | "inferred" };
  camelot?: string | null;
  warnings?: string[];
};

export type AgentRecommendationSummary = {
  recommendation?: {
    score?: number;
    explanation?: string[];
    reasonCode?: string;
    signals?: AgentRecommendationSignal[];
    audioFeatures?: AgentAudioFeatureSummary;
  } | null;
  /** #2243: who chose the pick; "llm" only when the AI curator did and did not fall back. */
  curatedBy?: "llm" | "rules";
  /** #2312: whether the pick satisfied every filter of the session; absent without filters or on older rows. */
  requestMatch?: boolean;
  reason?: string;
  reasoning?: string;
  source?: string;
  runtime?: string;
};

/**
 * #2096: the session's OWN filters, summarised for Session History. Bounded and
 * structured; never the typed sentence, saved vibes, or My Mix lane details.
 */
export interface AgentSessionFilters {
  presetName?: string;
  genres: string[];
  moods: string[];
  energy?: "low" | "medium" | "high";
  tempoBpm?: { min: number | null; max: number | null };
  myMix?: true;
  /** #2244: what the session was seeded from; its kind and catalog label, never an id. */
  seed?: { kind: "track" | "artist" | "playlist"; label: string };
  explicit: boolean;
}

export interface AgentSession {
  id: string;
  budgetCapUsd: number;
  spentUsd: number;
  startedAt: string;
  endedAt: string | null;
  /** Absent or null for sessions started before filters were recorded. */
  filters?: AgentSessionFilters | null;
  licenses: AgentSessionLicense[];
  /** Latest owner-only ordered My Mix batch; absent after ephemeral cache loss. */
  mixTrackIds?: string[];
  agentTransactions: AgentTransaction[];
  /**
   * #2751: listening time, from the session's start to its last playback or feedback signal.
   * Null when no signal was recorded (no playback consent, or nothing played).
   */
  listenedMs?: number | null;
}

/** #2037: the listening filters parsed from a listener's own words. Free text never appears here. */
export type AgentSessionEnergy = "low" | "medium" | "high";

export type AgentSessionRequest = {
  genres: string[];
  moods: string[];
  energy: AgentSessionEnergy | null;
  bpm: { min: number | null; max: number | null } | null;
};

/** Filters the sentence set that a listening session cannot use. */
export type AgentSessionRequestIgnoredKey =
  | "keys"
  | "requiredStems"
  | "licenseType"
  | "maxTotalUsd"
  | "maxPerItemUsd"
  | "verifiedHumanOnly";

export type AgentRequestCoverageFilter = "genres" | "moods" | "energy" | "bpm";

/** How well the DJ's latest picks matched the request; only filters with matched < picks are listed. */
export type AgentRequestCoverage = {
  picks: number;
  gaps: Array<{ filter: AgentRequestCoverageFilter; matched: number }>;
  /** Strong matches left out of these picks: `variety` = the per-artist cap, `explicit` = the explicit preference. */
  heldBack?: { variety: number; explicit: number };
  /**
   * #2316: the catalog had no other matching tracks left, so the per-artist cap was
   * relaxed. `top` names the credited artist with the most tracks in these picks.
   */
  capRelaxed?: { artists: number; top?: { artist: string; tracks: number } };
  /**
   * #2316: these picks are fewer than the set needs because the catalog has no more
   * tracks that match the request (and similar sounds were not allowed).
   */
  shortfallReason?: "catalog_short";
};

export type AgentMixCoverageLane = {
  id: string;
  label: string;
  requested: number;
  matched: number;
};

export type AgentMixCoverage = {
  lanes: AgentMixCoverageLane[];
};

/** One genre family the catalog can fill for this listener (#2249). */
export type AgentSoundFamily = { id: string; label: string; count: number };

export type AgentSounds = {
  families: AgentSoundFamily[];
  /**
   * #2249: the offered family the listener's learned taste favours most. Absent
   * with no taste for any offered family (and on an older server), which hides
   * the "New artists in <family>" starter.
   */
  topFamilyId?: string;
  /** The fewest playable tracks a family needs to be offered. */
  minTracks: number;
};

export type AgentMixVocabulary = {
  genres: string[];
  moods: string[];
};

/**
 * "Right now" (#2245). `ready`: the genres the listener usually plays in this
 * bucket, strongest first. `cold_start`: too little history, so the session
 * starts from the saved vibes (`no_context_history`: there is history, but none
 * at this time of day).
 */
export type AgentRightNow =
  | { status: "ready"; context: ListeningLaneContextKey; highlights: string[] }
  | {
      status: "cold_start";
      context: ListeningLaneContextKey;
      reason: "no_history" | "no_context_history";
    };

export type AgentMyMixAddition = { genre?: string; mood?: string };

export type AgentMyMixPreferences = {
  /** One of the eight local coarse time/day buckets; never a timestamp or timezone. */
  context?: ListeningLaneContextKey;
  /** Omitted means all visible lanes; an explicit empty array removes them all. */
  lanes?: Array<{ id: string; boost?: boolean }>;
  additions?: AgentMyMixAddition[];
};

export type AgentSessionRequestParse = {
  request: AgentSessionRequest;
  /** #2241: catalog artists the sentence named, as the catalog spells them. */
  artists?: string[];
  unparsed: string[];
  ignored: AgentSessionRequestIgnoredKey[];
  strategy: "deterministic" | "model-assisted";
};

export type AgentNextPreferences = {
  /** #2037: the editable filters behind this session. */
  request?: AgentSessionRequest;
  /**
   * #2241: the typed sentence, only for a typed (not starter) session. It joins
   * the DJ's search for this session; the server never stores or logs it.
   */
  requestText?: string;
  /** #2241: catalog artists the sentence named; the "Like: <Artist>" chips still on. */
  artists?: string[];
  mood?: string;
  energy?: "low" | "medium" | "high";
  genres?: string[];
  allowExplicit?: boolean;
  licenseType?: "personal" | "remix" | "commercial";
  sessionIntent?: string;
  sessionIntentName?: string;
  queueStyle?: string;
  source?: string;
  /** #2065: session-only taste lanes and catalog additions. */
  /** `null` explicitly clears a previously selected session mix. */
  myMix?: AgentMyMixPreferences | null;
  /**
   * #2245 "Right now": the current coarse time/day bucket, sent only by a session
   * with no filters (the server weights the listener's habit lanes by it and
   * ignores it as soon as the session has any filter). Never a timezone, a
   * timestamp or a place; re-bucketed on every pick request.
   */
  listeningContext?: ListeningLaneContextKey;
  /**
   * #2249 "New artists": play only artists the listener has never played. The
   * server keeps the last value for the live session, so a pick states it
   * either way when the caller knows it; `false` turns it back off.
   */
  newArtists?: boolean;
  /**
   * #2243 "More like this": a track the DJ already picked in this session. The
   * server adds its stored-embedding neighbours to this one request only; it
   * is never part of the remembered set preferences.
   */
  seedTrackId?: string;
  /**
   * #2244: what the session started from (a track, an artist or one of the
   * listener's own or a public playlist). Unlike `seedTrackId` it stays in
   * force for the whole live session; `null` removes it. The server checks it
   * and uses the catalog's own label.
   */
  seed?: { kind: "track" | "artist" | "playlist"; id: string; label: string } | null;
  /**
   * #2316 "Fill with similar sounds": when the catalog has fewer tracks matching the
   * request than the set needs, the DJ may add similar tracks, each marked as outside
   * the request. Off (absent or false) by default: the DJ returns a shorter set and says so.
   */
  fillSimilar?: boolean;
  /**
   * #2327 Discovery: how much of the session is kept for verified artists the listener has not
   * played. "familiar" keeps none, "mixed" is the default share, "new" a larger one (always
   * within the request). The server keeps the last value for the live session, so a pick states
   * it either way when the caller knows it.
   */
  discovery?: AgentDiscoveryLevel;
  /**
   * #2772: the steer in force, as the steer route returned it. Sent with every
   * pick while its chip is shown; the server never remembers it, so a pick
   * without it is not steered.
   */
  steer?: AgentSessionSteer;
};

/** #2772: what one steer sentence can change. */
export type AgentSessionSteerKind =
  | "energy_up"
  | "energy_down"
  | "tempo_up"
  | "tempo_down"
  | "more_like_track"
  | "more_like_artist"
  | "drop_genre"
  | "drop_artist";

/** #2772: a live-session steer. Values only, never the listener's sentence. */
export type AgentSessionSteer = {
  kinds: AgentSessionSteerKind[];
  energy?: "low" | "medium" | "high";
  tempoBpm?: { min: number | null; max: number | null };
  seedTrackId?: string;
  likeArtists?: string[];
  excludeGenres?: string[];
  excludeArtistKeys?: string[];
  excludeArtistNames?: string[];
};

/** #2772: POST /sessions/agent/steer. */
export type AgentSteerResponse = {
  /** ok: a new steer; not_applied: nothing applied (see notes); not_understood: no rule read it. */
  status: "ok" | "not_applied" | "not_understood" | "session_inactive";
  steer?: AgentSessionSteer | null;
  /** The chip's words ("Slower, no drill"). */
  label?: string;
  kinds?: AgentSessionSteerKind[];
  /** Plain notes on what the DJ could not do ("I can't tell vocals ... yet"). */
  notes?: string[];
  unparsed?: string[];
};

/** #2327: the Discovery control's three steps. */
export type AgentDiscoveryLevel = "familiar" | "mixed" | "new";

/** #2075: why the AI curator could not pick; categorical, never an error message. */
export type AgentRuntimeFallback = {
  from: "adk" | "vertex" | "langgraph";
  reason: "not_configured" | "timeout" | "error";
};

export type AgentNextPickResponse = {
  status: "ok" | "session_inactive" | "no_tracks" | "all_rejected" | "rejected" | string;
  track?: {
    id: string;
    title: string;
    artistId: string;
  };
  licenseType?: "personal" | "remix" | "commercial";
  priceUsd?: number;
  score?: number;
  explanation?: string[];
  /** Primary reason from the shared discovery vocabulary (server-authored). */
  reasonCode?: string;
  signals?: AgentRecommendationSignal[];
  audioFeatures?: AgentAudioFeatureSummary;
  runtimeStatus?: string;
  /** #2075: who chose these picks — the LLM curator or the rule-based taste engine. */
  curatedBy?: "llm" | "rules";
  /** #2075: set when the configured AI curator failed and rule-based picks were served instead. */
  runtimeFallback?: AgentRuntimeFallback;
  reason?: string;
  /** #2005: the listener's ranker variant (label only); additive. */
  rankerVariant?: string;
  /** #2005: set only when a ranker experiment is configured. */
  experimentKey?: string;
  tracks?: Array<{
    trackId: string;
    licenseType: "personal" | "remix" | "commercial";
    priceUsd: number;
    reason?: string;
    score?: number;
    explanation?: string[];
    reasonCode?: string;
    signals?: AgentRecommendationSignal[];
    /**
     * #2312, #2316: true when the pick belongs to the request, false when the DJ
     * added it to fill the set because "Fill with similar sounds" is on. Absent
     * when the session has no request.
     */
    requestMatch?: boolean;
  }>;
  /** Tracks requested minus tracks returned; agents never generate fills (ADR-TE-4). */
  shortfall?: number;
  /** #2037: how well these picks matched the session request; present when the request had a filter. */
  requestCoverage?: AgentRequestCoverage;
  /** #2065: actual lane assignment counts, with catalog labels and opaque IDs. */
  mixCoverage?: AgentMixCoverage;
};

/** Lifetime AI DJ counts; `getAgentHistory` returns only the latest `historyLimit` sessions. */
export interface AgentHistorySummary {
  sessionCount: number;
  sessionsWithTracks: number;
  trackCount: number;
  historyLimit: number;
}

// ========== Agent Session History ==========

export type AgentTransaction = {
  id: string;
  sessionId: string;
  listingId: string;
  tokenId: string;
  amount: string;
  priceUsd: number;
  status: "pending" | "confirmed" | "failed" | "curated";
  txHash: string | null;
  userOpHash: string | null;
  errorMessage: string | null;
  createdAt: string;
  confirmedAt: string | null;
  stemName: string | null;
  trackId: string | null;
  trackTitle: string | null;
  trackArtist: string | null;
};
