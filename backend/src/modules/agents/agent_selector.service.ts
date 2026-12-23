import { steerCandidateFilter, type SessionSteerExclusions } from "./agent_session_steer";
import { Injectable, Logger, Optional } from "@nestjs/common";
import { ToolRegistry } from "./tools/tool_registry";
import { expandAgentTasteQueries } from "./agent_taste_expansion";
import { AgentAudioFeatureService, type AgentAudioFeatures } from "./agent_audio_feature.service";
import { AgentBigQueryTasteSignalService, type AgentTasteScore } from "./agent_bigquery_taste_signal.service";
import { CommunityCohortService } from "../community/community_cohort.service";
import {
  applyFirstListenerReservationOutcome,
  applyDiscoveryPolicy,
  DISCOVERY_POLICY_DEFAULTS,
  discoveryArtistKey,
  explorationShareFor,
  type DiscoveryLevel,
} from "../recommendations/discovery-policy";
import { DiscoveryPolicyContextService } from "../recommendations/discovery-policy-context.service";
import { DiscoveryRankingService } from "../recommendations/discovery-ranking.service";
import { relatedGenreLabels } from "../recommendations/genre_families";
import { RecommendationsService } from "../recommendations/recommendations.service";
import { FirstListenerDiscoveryService } from "../recommendations/first_listener_discovery.service";
import { FIRST_LISTENER_CANDIDATE_LIMIT } from "../recommendations/first_listener.contracts";
import {
  hasSignal,
  type TasteMemoryPolicy,
  TasteMemoryService,
} from "../recommendations/taste_memory.service";
import { tieBreakRank } from "./agent_set_order";
import { DISCOVERY_EXPLANATION_VARIANTS, type DiscoveryReasonCode } from "../recommendations/discovery-explanations";
import { logDegradedFallback } from "../shared/degraded_fallback";
import { resolveCreditedArtistName, resolveCreditedArtistNames } from "../shared/artist_attribution";
import { isPromotionEligible } from "../catalog/ai-disclosure.policy";
import { AgentLearningService } from "./agent_learning.service";
import { discoveryVariantForUser } from "../recommendations/discovery_experiment";
import { writeStructuredLog } from "../shared/structured_logging";
import {
  capSourceShare,
  HYBRID_RETRIEVAL_VARIANT,
  hasAudioRangeRequest,
  hybridRetrievalConfig,
  HybridRetrievalUnavailableError,
  type RankedList,
  reciprocalRankFusion,
  type RetrievalReport,
  type RetrievalSource,
  runSource,
} from "./agent_hybrid_retrieval";
import {
  requestTierOf,
  constrainsCatalog,
  effectiveEnergyBand,
  allowsNearestEnergy,
  nearestEnergyDistance,
  neighbouringEnergies,
  REQUEST_TIER_ORDER,
  type AgentRequestCapRelaxed,
  type AgentRequestCoveragePick,
  type AgentRequestScope,
  type AgentRequestShortfallReason,
  type RequestTier,
} from "./agent_session_request";
import { admitTrendingTrack, trendingFamiliesFor } from "./agent_trending_source";
import { DISCOVERY_EXPLANATIONS, trendingExplanation } from "../recommendations/discovery-explanations";
import {
  buildMixCoverage,
  matchingMyMixLaneIds,
  type MixCoverage,
  type ResolvedMyMixPlan,
} from "./agent_my_mix";

// Expanded catalog queries can return many candidates; keep the freshness
// check bounded and suppress discovery if the full candidate pool will not fit.
const FIRST_LISTENER_VALIDATION_LIMIT = 200;

export interface AgentSelectorInput {
  userId?: string;
  /**
   * The AI DJ session being picked for (#2247). With a `userId`, the session's
   * own skips ("Not this" included), saves and finishes steer this pick: a bounded
   * (+-15), decaying ranking term read from the session's AgentSignal rows. It
   * works inside a request tier and never moves a track across tiers. Absent
   * (Home, offline evaluation, the plain DJ), ranking is unchanged.
   */
  sessionId?: string;
  queries?: string[];
  recentTrackIds: string[];
  allowExplicit?: boolean;
  useEmbeddings?: boolean;
  limit?: number;
  /** Let a caller reserve only the fresh placement it actually returns. */
  reserveFirstListenerPlacements?: boolean;
  /** Leave out tracks that need a reserved placement. */
  skipFirstListener?: boolean;
  energy?: "low" | "medium" | "high";
  /**
   * Learned genre weights from the caller. The selector prefers the shared
   * resolver's weights for `userId` (one taste profile for Home and the DJ,
   * #1456) and uses these only when no stored profile resolves.
   */
  learnedGenreWeights?: Record<string, number>;
  /** Session intent (preset) as ranking context; never stored as taste. */
  sessionIntent?: string;
  /** Requested mood; matched like the intent when it is not already a query. */
  mood?: string;
  queueStyle?: string;
  /**
   * Requested tempo range in BPM (#2037). A ranking boost on tracks whose tempo
   * was measured; never a filter, and an inferred tempo never counts.
   */
  tempoBpm?: { min: number | null; max: number | null };
  /**
   * Listening sessions only (#2056): when the strict pass finds nothing, drop
   * the per-session artist window (keeping two per artist per pick), then, mid
   * session and only once the matching tracks are used up, widen to the whole
   * catalog. A session track is never repeated, and hidden taste, AI content
   * and exploration rules are never relaxed.
   */
  fallback?: boolean;
  /**
   * Genres and moods the session itself asked for (#2059), before learned
   * favourites and saved vibes are merged into `queries`. Matches rank above
   * learned taste; the merged queries still fill the remaining slots.
   */
  requestedTerms?: string[];
  /** Server-resolved session-only My Mix plan. */
  myMixPlan?: ResolvedMyMixPlan;
  /**
   * The session described in words (#2088). Adds catalog-wide semantic
   * neighbours as candidates, so a track whose free-text genre never contains
   * the requested label can still be found, and ranks by it instead of the
   * joined keyword queries.
   */
  semanticQuery?: string;
  /**
   * "More like this" (#2243): a track the listener liked. Its stored embedding
   * is one more semantic query source (nearest neighbours, no model call), so a
   * pick can be steered by a track instead of words. One request only; the
   * caller checks that the track belongs to the listener's session.
   */
  seedTrackId?: string;
  /**
   * Catalog artists the listener's sentence named (#2241), as the catalog spells
   * them. Their own tracks and the neighbours of the centroid of their stored
   * vectors join the candidates as one more bounded source (at most
   * SEED_ARTIST_CANDIDATES), ranked above unrelated newest tracks.
   */
  seedArtists?: string[];
  /**
   * Seeds for the seed retrieval source, by kind. `artists` is what
   * `seedArtists` carries (either may be set; they merge). A new kind
   * (`trackIds`: a current track, a playlist; #2243) is one more field here
   * and one more runner in the hybrid seed source.
   */
  seeds?: AgentSeeds;
  /**
   * The genres the session itself asked for (not learned taste, not moods).
   * Hybrid retrieval does not retrieve by audio features when a genre was
   * requested, so a genre request is never answered with unrelated tracks.
   */
  requestedGenres?: string[];
  /**
   * Request-first selection (#2316). Present when the session carries a request
   * of its own (see `requestScopeFor`): the request decides which tracks are
   * eligible, taste only orders them. Absent (My Mix, a plain session), the
   * taste-driven path below is exactly what it was.
   *
   * With a scope:
   *  - `queries` are the request's own terms; learned favourites, saved vibes
   *    (`tasteQueries`) and cohort hints are not retrieval queries (unless the
   *    listener allowed similar sounds to fill the batch);
   *  - candidates are tiered A, B or C against the request and chosen tier
   *    first, score second (see `requestTierOf`);
   *  - this session's own tracks are left out of keyword search, Home
   *    impressions no longer demote anything, and a recently PLAYED track only
   *    steps down inside its tier.
   */
  requestScope?: AgentRequestScope;
  /**
   * Learned favourites and saved vibes the caller kept out of `queries` because
   * the session has a request (#2316). They search only as padding, when the
   * listener allowed similar sounds to fill a short batch.
   */
  tasteQueries?: string[];
  /**
   * "New artists" (#2249): only tracks by artists the listener has never
   * interacted with. Applied inside the policy stage with the same played-artist
   * lookup exploration uses. If that lookup is unavailable the session still plays
   * (the failure is logged as a degraded fallback) rather than going silent.
   */
  newArtistsOnly?: boolean;
  /**
   * The Discovery control (#2327): Familiar reserves no exploration slot, Mixed
   * (the default when absent) the usual share, New a larger one. Exploration
   * slots still draw only from tracks that match the request (tiers A and B).
   */
  discovery?: DiscoveryLevel;
  /** A live-session steer's exclusions (#2772): left out in the policy stage. */
  steerExclusions?: SessionSteerExclusions;
  /**
   * Overrides the retrieval variant that otherwise comes from the listener's
   * ranker-variant assignment (#2005). Used by offline evaluation; production
   * callers leave it unset so the assignment decides.
   */
  retrievalVariant?: string;
}

/** Matches held back from a batch, by reason; surfaced in the request coverage. */
export interface HeldBack {
  variety: number;
  explicit: number;
}

/** Seeds by kind (#2242): artist names (#2241), seed tracks (#2243) and a playlist (#2244). */
export interface AgentSeeds {
  artists?: string[];
  /** Seed tracks, e.g. "More like this" (#2243); neighbours of their stored vectors. */
  trackIds?: string[];
  /**
   * A playlist the caller (`userId`) owns or that is public (#2244): the
   * neighbours of the centroid of its tracks' stored vectors plus its
   * genre-family mix. The playlist source checks access on every retrieval, so
   * a playlist that went private mid-session seeds nothing.
   */
  playlistId?: string;
}

function resolveSeeds(input: AgentSelectorInput): { artists: string[]; trackIds: string[]; playlistId?: string } {
  const artists = [...(input.seeds?.artists ?? []), ...(input.seedArtists ?? [])].filter(Boolean);
  const playlistId = input.seeds?.playlistId?.trim();
  return {
    artists: [...new Set(artists)],
    trackIds: [...new Set([...(input.seeds?.trackIds ?? []), input.seedTrackId?.trim() ?? ""].filter(Boolean))],
    ...(playlistId ? { playlistId } : {}),
  };
}

/** Candidate budget of the legacy path's audio-range source (the hybrid source has its own). */
const LEGACY_AUDIO_RANGE_CANDIDATES = 30;

/**
 * The energy and tempo the audio-range source retrieves by. A soft-gated
 * request reads them from the request scope (the one definition tiering uses);
 * every other session reads the selector input as before.
 */
function audioRangeRequestFor(input: AgentSelectorInput): {
  energy: AgentSelectorInput["energy"];
  tempoBpm: AgentSelectorInput["tempoBpm"];
} {
  const scope = input.requestScope;
  if (!scope?.softGated) return { energy: input.energy, tempoBpm: input.tempoBpm };
  return {
    energy: scope.request.energy ?? input.energy,
    tempoBpm: scope.request.bpm ?? input.tempoBpm,
  };
}

/**
 * How retrieval treats the session's own tracks and the newest-tracks query for
 * a request-first session (#2316). Without a scope both are exactly as before.
 */
function requestRetrieval(input: AgentSelectorInput, pass: SelectionPass) {
  const scope = input.requestScope;
  return {
    /** Passed to keyword search, so the per-query budget is spent after exclusion. */
    excludeTrackIds: scope ? input.recentTrackIds : [],
    /**
     * A request that gates the catalog does not search "the newest tracks" for
     * lack of queries: they would all be off-request. Padding and the widened
     * pass keep it.
     */
    newestWhenNoQueries: !(constrainsCatalog(scope) && !scope?.fillSimilar),
    widened: pass === "widened",
  };
}

/**
 * Keeps a playlist-seeded session from replaying the playlist (#2244): the
 * playlist's tracks, except the few the playlist source chose to offer
 * (`PLAYLIST_SEED_OWN_TRACKS`), are dropped from the candidate pool, whichever
 * source found them.
 */
interface PlaylistGuard {
  memberIds: ReadonlySet<string>;
  keepIds: ReadonlySet<string>;
}

function playlistGuardFrom(result: { items?: unknown; playlistTrackIds?: unknown }): PlaylistGuard | undefined {
  if (!Array.isArray(result.playlistTrackIds)) return undefined;
  const items = Array.isArray(result.items) ? (result.items as Array<{ id?: unknown; playlistSeed?: unknown }>) : [];
  return {
    memberIds: new Set(result.playlistTrackIds.filter((id): id is string => typeof id === "string")),
    keepIds: new Set(
      items.flatMap((item) => (item.playlistSeed === "own" && typeof item.id === "string" ? [item.id] : [])),
    ),
  };
}

/** Extra lane terms (beyond the plan's search terms) the lane source searches per lane. */
const LANE_EXTRA_TERMS = 4;

/** Related styles per requested genre that pad a short batch when similar sounds are allowed (#2316). */
const PAD_RELATED_STYLES_PER_GENRE = 4;

/** Candidates the artist-seed source may add per pass. */
const SEED_ARTIST_CANDIDATES = 20;

/**
 * One selection pass. `strict` is the normal pass; `relaxed` drops the "two
 * per artist per 10 session tracks" window but keeps the per-pick cap;
 * `widened` is `relaxed` plus the newest catalog-wide tracks; `nearest_energy`
 * is `relaxed` over the energy bands next to the requested one.
 */
type SelectionPass = "strict" | "relaxed" | "nearest_energy" | "widened";

const NEAREST_ENERGY_SENTENCE: Record<"low" | "medium" | "high", string> = {
  low: DISCOVERY_EXPLANATION_VARIANTS.nearest_low_energy,
  medium: DISCOVERY_EXPLANATION_VARIANTS.nearest_medium_energy,
  high: DISCOVERY_EXPLANATION_VARIANTS.nearest_high_energy,
};

/** The energy value only when it was measured; an inferred one is a guess from the genre. */
function measuredEnergyOf(features: AgentAudioFeatures | undefined): number | undefined {
  return features?.featureSources?.energy === "measured" ? features.energy : undefined;
}

/** How many newest catalog-wide tracks a widened pass adds. */
const CATALOG_WIDE_CANDIDATES = 50;

export interface AgentSelectionSignal {
  label: string;
  weight: number;
  reason: string;
}

export interface AgentCandidateTrack {
  id: string;
  title?: string | null;
  hasListing?: boolean;
  release?: {
    genre?: string | null;
    title?: string | null;
    moods?: string[] | null;
    artistId?: string | null;
  };
  releaseId?: string;
  /** Private internal assignment used only for response coverage. */
  mixLaneId?: string;
  /** Internal marker used by runtime injection before returning a fresh pick. */
  firstListenerEligible?: boolean;
  /** Request-first selection (#2316): how the track stands against the session's request. */
  requestTier?: RequestTier;
  /** Request-first selection (#2316): the per-artist cap was relaxed to include this track. */
  capRelaxed?: true;
  agentRecommendation?: {
    score: number;
    matchedQueries: string[];
    signals: AgentSelectionSignal[];
    explanation: string[];
    /** Primary categorical reason from the shared discovery vocabulary. */
    reasonCode?: DiscoveryReasonCode;
    audioFeatures?: AgentAudioFeatures;
    trace?: Record<string, unknown>;
    /** Hybrid retrieval only: the sources that returned this track. */
    retrievedBy?: RetrievalSource[];
  };
}

export interface AgentSelectionResult {
  candidates: string[];
  selected: AgentCandidateTrack[];
  rejected: Array<{ trackId: string; reason: string }>;
  reason: string;
  fallback?: "relaxed_artist_window" | "nearest_energy" | "widened";
  mixCoverage?: MixCoverage;
  /** Hybrid retrieval only (`hybrid_rrf_v1`): what each source did, and what each added alone. */
  retrieval?: RetrievalReport;
  /**
   * Strong matches for what the session asked for that this batch left out, by
   * reason: `variety` (the per-artist cap, ADR-TE-2) and `explicit` (the
   * listener's explicit preference). Absent when nothing was held back.
   */
  heldBack?: HeldBack;
  /**
   * Request-first selection (#2316): the per-artist cap was relaxed because the
   * catalog had no other matching track left for the batch.
   */
  capRelaxed?: AgentRequestCapRelaxed;
  /**
   * Request-first selection (#2316): the batch is shorter than the limit
   * because the catalog has no more tracks that match the request, and the
   * listener did not allow similar sounds to fill it. Never silent padding.
   */
  shortfallReason?: AgentRequestShortfallReason;
  /**
   * Request-first selection (#2316): the session's own tracks that match the
   * request were left out of the search, so an empty answer means "everything
   * matching was played", not "nothing matches" (internal; drives fallback).
   */
  sessionMatchesUsed?: boolean;
  policy?: {
    dropped: { hidden: number; aiGenerated: number; diversity: number };
    exploration: { reserved: number; served: number };
  };
}

@Injectable()
export class AgentSelectorService {
  private readonly logger = new Logger(AgentSelectorService.name);

  constructor(
    private readonly tools: ToolRegistry,
    // The unified scoring core (#1448 WS-1) shared with the Home feed.
    private readonly rankingService: DiscoveryRankingService,
    @Optional()
    private readonly audioFeatures?: AgentAudioFeatureService,
    @Optional()
    private readonly bigQueryTasteSignals?: AgentBigQueryTasteSignalService,
    @Optional()
    private readonly tasteMemoryService?: TasteMemoryService,
    @Optional()
    private readonly communityCohortService?: CommunityCohortService,
    // Policy-stage lookups (verified humans, played artists, session artists).
    // Absent in lightweight unit wiring: the policy then runs with empty sets.
    @Optional()
    private readonly policyContext?: DiscoveryPolicyContextService,
    // Shared taste profile resolver (same one Home uses).
    @Optional()
    private readonly learning?: AgentLearningService,
    // Shared served-history source (same one Home reads and writes).
    @Optional()
    private readonly recommendations?: RecommendationsService,
    // Bounded fresh-release source and transactional placement reservation.
    @Optional()
    private readonly firstListenerDiscovery?: FirstListenerDiscoveryService,
  ) { }

  /**
   * The ranked, policy-checked shortlist for one request. With `fallback`
   * (listening sessions, #2056) an empty strict pass is retried, so a small
   * catalog does not dead-end after one pick; `fallback` on the result says
   * which pass served:
   *  1. `relaxed_artist_window`: same matching tracks, without the per-session
   *     artist window (two per artist per pick still holds);
   *  2. `nearest_energy`: a request for an energy or moment (no genre, seed or tempo)
   *     that nothing fits gets the tracks closest in energy, never the opposite
   *     band. They stay tier C: marked, and counted as unmet demand;
   *  3. `widened`: mid session only, once the strict pass found matching
   *     tracks and every one is used up, the newest catalog-wide tracks too.
   * Any other request nothing in the catalog matches is never widened: the session
   * says so and the gap stays recorded as unmet demand (ADR-TE-4).
   */
  async select(input: AgentSelectorInput): Promise<AgentSelectionResult> {
    const strict = await this.selectPass(input, "strict");
    const nearest = async (): Promise<AgentSelectionResult | undefined> => {
      if (!input.fallback || !allowsNearestEnergy(input.requestScope)) return undefined;
      const result = await this.selectPass(input, "nearest_energy");
      return result.selected.length > 0 ? { ...result, fallback: "nearest_energy" as const } : undefined;
    };
    // Nothing matched at all: no relaxation can help, and widening would hide the gap.
    // (Request-first sessions leave their own tracks out of the search, so
    // "matching tracks were all played" is told apart by `sessionMatchesUsed`.)
    if (
      !input.fallback ||
      strict.selected.length > 0 ||
      (strict.candidates.length === 0 && !strict.sessionMatchesUsed)
    ) {
      return strict.selected.length > 0 ? strict : (await nearest()) ?? strict;
    }
    const relaxed = await this.selectPass(input, "relaxed");
    if (relaxed.selected.length > 0) return { ...relaxed, fallback: "relaxed_artist_window" as const };
    const near = await nearest();
    if (near) return near;
    // A request that gates the catalog never widens to off-request tracks unless
    // the listener allowed similar sounds (#2316): the widened tracks would all be tier C.
    if (constrainsCatalog(input.requestScope) && !input.requestScope?.fillSimilar) return strict;
    if (input.recentTrackIds.length === 0) return strict;
    const widened = await this.selectPass(input, "widened");
    if (widened.selected.length > 0) return { ...widened, fallback: "widened" as const };
    return strict;
  }

  private async selectPass(input: AgentSelectorInput, pass: SelectionPass): Promise<AgentSelectionResult> {
    const policy = input.userId ? await this.tasteMemoryService?.getPolicy(input.userId) : undefined;
    const scope = input.requestScope;
    const originalQueries = (input.queries ?? [])
      .filter(Boolean)
      .filter((query) => !isHiddenTasteQuery(policy, query));
    const cohortContext = input.userId
      ? await this.communityCohortService?.getDiscoveryContextForUser(input.userId) ?? []
      : [];
    // A session that names a catalog constraint (#2316) is answered from the
    // request: cohort hints and the learned or saved taste stay ranking signals
    // and are not searched, except as marked padding when the listener allows it.
    const cohortQueries = constrainsCatalog(scope) ? [] : cohortContext.flatMap((cohort) => cohort.queryHints);
    const padQueries =
      scope?.gated && scope.fillSimilar
        ? [
            ...scope.request.genres.flatMap((genre) => relatedGenreLabels(genre, PAD_RELATED_STYLES_PER_GENRE)),
            ...(input.tasteQueries ?? []),
          ]
            .filter(Boolean)
            .filter((query) => !isHiddenTasteQuery(policy, query))
        : [];
    const queries = expandAgentTasteQueries(
      uniqueCaseInsensitive([...originalQueries, ...cohortQueries, ...padQueries]),
    );
    const limit = input.limit ?? 5;

    // Candidate retrieval. The default path is the established union of keyword,
    // semantic and artist-seed candidates; the `hybrid_rrf_v1` ranker variant
    // (#2242) fuses budgeted sources with reciprocal-rank fusion instead. Both
    // end in the same shared ranking core and policy stage.
    const semanticQuery = input.semanticQuery?.trim();
    const retrievalVariant = input.retrievalVariant ?? discoveryVariantForUser(input.userId).rankerVariant;
    // The nearest-energy pass needs only the audio-range source, which the default path has.
    const gathered = retrievalVariant === HYBRID_RETRIEVAL_VARIANT && pass !== "nearest_energy"
      ? await this.gatherHybridOrDefault(input, pass, queries, semanticQuery, policy)
      : await this.gatherLegacy(input, pass, queries, semanticQuery);
    const { byId, semanticScores } = gathered;
    const retrievedBy = gathered.retrievedBy;
    const retrieval = gathered.retrieval;
    const seedHitIds = gathered.seedHitIds;
    const trendingFamilyById = gathered.trendingFamilyById;
    const sessionMatchesUsed = (gathered.excludedMatches ?? 0) > 0;

    const firstListenerCandidates = input.userId && this.firstListenerDiscovery && !input.skipFirstListener
      ? await this.firstListenerDiscovery
          .getFreshCandidates({
            userId: input.userId,
            allowExplicit: input.allowExplicit ?? false,
          })
          .catch(() => [])
      : [];
    const firstListenerTrackIds = new Set(firstListenerCandidates.map((track) => track.id));
    for (const track of firstListenerCandidates) {
      const existing = byId.get(track.id);
      if (!existing) {
        byId.set(track.id, { ...track, matchedQueries: [] });
      } else {
        byId.set(track.id, {
          ...existing,
          releaseId: track.releaseId,
          release: { ...existing.release, ...track.release },
        });
      }
    }

    let firstListenerVerificationComplete = true;
    if (input.userId && this.firstListenerDiscovery) {
      const ordinaryTrackIds = [...byId.keys()].filter((trackId) => !firstListenerTrackIds.has(trackId));
      if (ordinaryTrackIds.length > FIRST_LISTENER_VALIDATION_LIMIT) {
        firstListenerVerificationComplete = false;
      } else {
        for (let offset = 0; offset < ordinaryTrackIds.length; offset += FIRST_LISTENER_CANDIDATE_LIMIT) {
          const trackIds = ordinaryTrackIds.slice(
            offset,
            offset + FIRST_LISTENER_CANDIDATE_LIMIT,
          );
          try {
            const validated = await this.firstListenerDiscovery.getFreshCandidates({
              userId: input.userId,
              allowExplicit: input.allowExplicit ?? false,
              trackIds,
            });
            for (const track of validated) firstListenerTrackIds.add(track.id);
          } catch {
            firstListenerVerificationComplete = false;
            break;
          }
        }
      }
    }

    // A playlist-seeded session is not a replay of the playlist (#2244).
    if (gathered.playlistGuard) {
      for (const id of [...byId.keys()]) {
        if (gathered.playlistGuard.memberIds.has(id) && !gathered.playlistGuard.keepIds.has(id)) byId.delete(id);
      }
    }

    let allCandidates = Array.from(byId.values());
    const laneMatchesByCandidateId = new Map<string, string[]>();
    if (input.myMixPlan) {
      for (const track of allCandidates) {
        laneMatchesByCandidateId.set(
          track.id,
          matchingMyMixLaneIds(input.myMixPlan.lanes, track.release),
        );
      }
      // Sources such as cohort expansion and first-listener discovery may add
      // unrelated tracks. They cannot satisfy a lane or trigger fallback.
      // The established widened pass remains available after matching catalog
      // candidates have all been consumed during a session.
      if (pass !== "widened") {
        allCandidates = allCandidates.filter(
          (track) => (laneMatchesByCandidateId.get(track.id)?.length ?? 0) > 0,
        );
      }
    }

    if (allCandidates.length === 0) {
      return {
        candidates: [],
        selected: [],
        rejected: [],
        // Everything that matched is this session's own tracks: used up, not unmet.
        reason: sessionMatchesUsed
          ? "all_candidates_recently_played"
          : queries.length ? "no_matching_taste_candidates" : "empty_catalog",
        ...(sessionMatchesUsed ? { sessionMatchesUsed } : {}),
        ...(constrainsCatalog(scope) && !scope?.fillSimilar ? { shortfallReason: "catalog_short" as const } : {}),
        ...(retrieval ? { retrieval } : {}),
        ...(input.myMixPlan ? { mixCoverage: buildMixCoverage(input.myMixPlan, new Map()) } : {}),
      };
    }

    const similarityScores = new Map<string, number>();
    /** Tracks whose score is only a place in the ranking; it says nothing about how close they are. */
    const rankOnlySimilarity = new Set<string>();
    // Optionally rank by embedding similarity to the combined query (or, when
    // the session is described in words, to that description).
    if (
      input.useEmbeddings &&
      allCandidates.length > 1 &&
      (queries.length > 0 || semanticQuery)
    ) {
      const combinedQuery = semanticQuery || queries.join(" ");
      const ranked = await this.tools.get("embeddings.similarity").run({
        query: combinedQuery,
        candidates: allCandidates.map((track) => track.id),
      });
      const rankedIds = (ranked.ranked as { trackId: string }[]) ?? [];
      rankedIds.forEach((entry, index) => {
        rankOnlySimilarity.add(entry.trackId);
        similarityScores.set(entry.trackId, Math.max(0, 1 - index / Math.max(1, rankedIds.length)));
      });

      const ordered = rankedIds
        .map((entry) => allCandidates.find((track) => track.id === entry.trackId))
        .filter(Boolean) as any[];
      if (ordered.length) {
        // Embedding coverage can be partial (a candidate may have no current
        // vector yet); keep those after the ranked ones in their original
        // order instead of dropping them (#1452).
        const rankedSet = new Set(ordered.map((track) => track.id));
        allCandidates = [
          ...ordered,
          ...allCandidates.filter((track) => !rankedSet.has(track.id)),
        ];
      }
    }

    // The semantic tool's cosine scores are real similarities, so they win
    // over the rank-derived position score for the tracks it returned.
    for (const [trackId, score] of semanticScores) {
      similarityScores.set(trackId, Math.max(0, Math.min(1, score)));
      rankOnlySimilarity.delete(trackId);
    }

    const canUseWarehouseTaste = input.userId
      ? await this.tasteMemoryService?.canUseTasteForSocialMatching(input.userId) ?? true
      : false;
    const bigQueryTasteScores = input.userId && canUseWarehouseTaste
      ? await this.bigQueryTasteSignals?.scoreTracks({
        userId: input.userId,
        trackIds: allCandidates.map((track) => track.id),
      }) ?? new Map<string, AgentTasteScore>()
      : new Map<string, AgentTasteScore>();

    // #1448 WS-1: scoring is delegated to the shared DiscoveryRankingService
    // (one core for the DJ and the Home feed). The DJ pre-fetches per-track
    // audio features and passes every signal as data — the core is pure.
    const audioFeaturesByTrack = new Map<string, AgentAudioFeatures>();
    if (this.audioFeatures) {
      await Promise.all(
        allCandidates.map(async (track) => {
          const featureResult = await this.audioFeatures?.getOrCreate(track.id);
          if (featureResult?.status === "ok") {
            audioFeaturesByTrack.set(track.id, featureResult.features);
          }
        }),
      );
    }

    // One taste profile and one served-history source for the DJ and Home
    // (#1456 WS-9). Both fail open: a read error contributes nothing.
    const learnedGenreWeights = await this.resolveLearnedGenreWeights(
      input,
      policy,
    );
    // A request-first session (#2316) does not read Home impressions: being shown
    // a track on Home is not hearing it, so it is no reason to bury a track the
    // request asks for. What the listener PLAYED recently steps down gently inside
    // its tier instead.
    const servedHistory = scope ? [] : await this.resolveServedHistory(input.userId);
    const playedTrackIds = scope ? await this.resolvePlayedHistory(input.userId) : [];
    const sessionSteering = await this.resolveSessionSteering(input, Boolean(scope));
    const sessionIntent = buildSessionIntent(input);

    const rankingCandidates = allCandidates.map((track: any) => ({
        id: track.id,
        title: track.title,
        artist: track.artist ?? null,
        hasListing: track.hasListing,
        // Artist identity + AI disclosure feed the policy stage: without an
        // artistId no DJ candidate can be an exploration pick.
        artistId: track.release?.artistId ?? null,
        releaseId: track.releaseId ?? null,
        firstListenerEligible:
          firstListenerVerificationComplete &&
          firstListenerTrackIds.has(track.id) &&
          aiDisclosureLevelOf(track) !== "ALL",
        aiDisclosureLevel: aiDisclosureLevelOf(track),
        // Stored descriptor families (#2240): a second source for genre requests.
        descriptorFamilies: track.descriptor?.families ?? [],
        // The descriptor's own energy band: the fallback when the audio features
        // only inferred energy (see `effectiveEnergyBand`).
        descriptorEnergyBand: track.descriptor?.energyBand ?? null,
        release: {
          genre: track.release?.genre ?? null,
          title: track.release?.title ?? null,
          moods: track.release?.moods ?? null,
          // Credited artist (#1492), not the uploader/manager account label.
          // The diversity cap keys on this name, so catalog.search includes
          // release.primaryArtist and the uploader label (last resort only):
          // the helper applies the canonical Track.artist-first order.
          artistDisplayName: resolveCreditedArtistName({
            trackArtist: track.artist ?? null,
            primaryArtist: track.release?.primaryArtist ?? null,
            accountDisplayName: track.release?.artist?.displayName ?? null,
          }),
          // The cap keys on the performer only (#2316); no credit means the
          // track stands alone, never the uploader account.
          ...(scope
            ? {
                creditedArtistName:
                  resolveCreditedArtistNames({
                    trackArtist: track.artist ?? null,
                    primaryArtist: track.release?.primaryArtist ?? null,
                  })[0] ?? null,
              }
            : {}),
        },
        matchedQueries: track.matchedQueries ?? [],
      }));
    const rankingContext = {
        originalQueries,
        expandedQueries: queries,
        learnedGenreWeights,
        similarityScores,
        rankOnlySimilarity,
        similarityBasis: scope || semanticQuery ? ("request" as const) : ("taste" as const),
        bigQueryTasteScores,
        cohortContext,
        // Tracks the listener was already served (Home impressions) are
        // demoted like recent plays, but only this session's own tracks are
        // hard-excluded below.
        recentTrackIds: [...new Set([...input.recentTrackIds, ...servedHistory])],
        ...(scope ? { playedTrackIds } : {}),
        ...(sessionSteering ? { sessionSteering } : {}),
        energy: input.energy,
        tempoBpm: input.tempoBpm,
        sessionIntent,
        requestedTerms: input.requestedTerms,
        tastePolicy: policy,
        audioFeaturesByTrack,
      };
    let ranked = await this.rankingService.rank(rankingCandidates, rankingContext);
    // Many tracks can tie, and ties used to play in upload order in every session.
    // Break exact ties by the session, but only when nothing ranked them: an
    // embedding or fused order is a relevance order and stands.
    const unrankedTies =
      Boolean(input.sessionId) &&
      !input.myMixPlan &&
      similarityScores.size === 0 &&
      (!retrieval || (queries.length === 0 && !semanticQuery));
    const breakTies = <T extends (typeof ranked)[number]>(list: readonly T[]): T[] => {
      if (!unrankedTies) return [...list];
      const seed = input.sessionId as string;
      const weightOf = (entry: T) => learnedGenreWeights?.[entry.release?.genre ?? ""] ?? 0;
      return [...list].sort(
        (a, b) =>
          b.score - a.score ||
          weightOf(b) - weightOf(a) ||
          (b.matchedQueries?.length ?? 0) - (a.matchedQueries?.length ?? 0) ||
          tieBreakRank(seed, a.id) - tieBreakRank(seed, b.id),
      );
    };
    ranked = breakTies(ranked);

    // Request-first selection (#2316): one shared predicate tiers every
    // candidate, and selection order is tier first, then score. A tier never
    // moves with taste; taste only orders tracks inside it.
    const tierById = new Map<string, RequestTier>();
    /** Nearest-energy pass only: the tier C tracks that may stand in, and how close each is. */
    const standInDistance = new Map<string, number>();
    const tierOrdered = <T extends { id: string }>(list: readonly T[]): T[] =>
      list
        .map((entry, index) => ({ entry, index }))
        .sort(
          (a, b) =>
            REQUEST_TIER_ORDER[tierById.get(a.entry.id) ?? "A"] - REQUEST_TIER_ORDER[tierById.get(b.entry.id) ?? "A"] ||
            a.index - b.index,
        )
        .map(({ entry }) => entry);
    /** Nearest-energy pass: matches, then the stand-ins from the closest energy on; nothing else. */
    const nearestFirst = <T extends { id: string }>(list: readonly T[]): T[] =>
      pass !== "nearest_energy"
        ? [...list]
        : [
            ...list.filter((entry) => tierById.get(entry.id) !== "C"),
            ...list
              .filter((entry) => standInDistance.has(entry.id))
              .sort((a, b) => (standInDistance.get(a.id) ?? 0) - (standInDistance.get(b.id) ?? 0)),
          ];
    if (scope) {
      const factsById = new Map(
        rankingCandidates.map((candidate) => {
          const features = audioFeaturesByTrack.get(candidate.id);
          const facts: AgentRequestCoveragePick = {
            genre: candidate.release.genre,
            descriptorFamilies: candidate.descriptorFamilies,
            moods: candidate.release.moods ?? [],
            energyBand: effectiveEnergyBand(features, candidate.descriptorEnergyBand),
            tempoBpm: features?.tempoBpm,
            tempoMeasured: features?.featureSources?.tempo === "measured",
            seedMatched: seedHitIds?.has(candidate.id) ?? false,
          };
          return [candidate.id, facts] as const;
        }),
      );
      for (const entry of ranked) {
        tierById.set(entry.id, requestTierOf(scope, factsById.get(entry.id) as AgentRequestCoveragePick));
      }
      ranked = tierOrdered(ranked);
      if (pass === "nearest_energy") {
        for (const entry of ranked) {
          if (tierById.get(entry.id) !== "C") continue;
          const distance = nearestEnergyDistance(
            scope,
            factsById.get(entry.id) as AgentRequestCoveragePick,
            measuredEnergyOf(audioFeaturesByTrack.get(entry.id)),
          );
          if (distance !== undefined) standInDistance.set(entry.id, distance);
        }
        ranked = nearestFirst(ranked);
      }
    }
    const laneCandidateOrderByLaneId = new Map<string, string[]>();
    if (input.myMixPlan) {
      for (const lane of input.myMixPlan.lanes) {
        const laneGenres = Object.keys(lane.genreWeights);
        const laneMoods = Object.keys(lane.moodWeights);
        const laneQueries = [...laneGenres, ...laneMoods];
        const expandedLaneQueries = expandAgentTasteQueries(laneQueries);
        const laneQueryKeys = new Set(expandedLaneQueries.map(normalizeQuery));
        const ordinaryRequestQueryKeys = new Set(
          expandAgentTasteQueries(input.requestedTerms ?? [])
            .map(normalizeQuery)
            .filter((query) => !laneQueryKeys.has(query)),
        );
        // Request terms are also catalog retrieval queries. Remove request-only
        // matches here so their generic expanded-taste signal cannot influence
        // lane allocation; lane terms that overlap are retained.
        const laneCandidates = rankingCandidates
          .filter((candidate) =>
            (laneMatchesByCandidateId.get(candidate.id) ?? []).includes(lane.id),
          )
          .map((candidate) => ({
            ...candidate,
            matchedQueries: (candidate.matchedQueries ?? []).filter(
              (query: string) => !ordinaryRequestQueryKeys.has(normalizeQuery(query)),
            ),
          }));
        if (laneCandidates.length === 0) {
          laneCandidateOrderByLaneId.set(lane.id, []);
          continue;
        }
        const laneRanked = await this.rankingService.rank(laneCandidates, {
          ...rankingContext,
          originalQueries: laneQueries,
          expandedQueries: expandedLaneQueries,
          sessionRequest: { genres: laneGenres, moods: laneMoods },
          sessionIntent: buildSessionIntent(input, laneMoods[0]),
          energy: lane.energyBand ?? input.energy,
        });
        laneCandidateOrderByLaneId.set(lane.id, laneRanked.map((candidate) => candidate.id));
      }
    }

    const byId2 = new Map(allCandidates.map((track) => [track.id, track]));
    const sessionTrackIds = new Set(input.recentTrackIds);
    // In-session steering (#2247): the sentence of each pick the signal changed.
    const steeringSentenceById = new Map<string, string>();
    const toAgentTrack = (entry: (typeof ranked)[number]) => {
      const track = byId2.get(entry.id)!;
      const sources = retrievedBy?.get(track.id);
      const mixLaneId = policyResult.laneAssignments?.get(track.id);
      const lane = mixLaneId
        ? input.myMixPlan?.lanes.find((candidate) => candidate.id === mixLaneId)
        : undefined;
      const requestTier = tierById.get(entry.id);
      const trendingFamily = sources?.includes("trending") ? trendingFamilyById?.get(track.id) : undefined;
      return {
        ...track,
        ...(requestTier ? { requestTier } : {}),
        ...(policyResult.capRelaxedIds?.has(entry.id) ? { capRelaxed: true as const } : {}),
        ...(mixLaneId ? { mixLaneId } : {}),
        ...(input.reserveFirstListenerPlacements === false
          ? { firstListenerEligible: Boolean(entry.firstListenerEligible) }
          : {}),
        agentRecommendation: {
          score: entry.score,
          matchedQueries: track.matchedQueries,
          signals: entry.signals,
          explanation: [
            ...(scope?.request.energy && standInDistance.has(entry.id)
              ? [NEAREST_ENERGY_SENTENCE[scope.request.energy]]
              : []),
            ...(lane ? [`Selected for your ${lane.label} mix.`] : []),
            ...(steeringSentenceById.has(entry.id) ? [steeringSentenceById.get(entry.id) as string] : []),
            // "Catalog candidate" explains nothing once the trending sentence does.
            ...(trendingFamily ? entry.explanation.filter((line) => line !== DISCOVERY_EXPLANATIONS.catalog) : entry.explanation),
            // A track only the audio-range source found is named as such, so
            // retrieval by measured sound is never silent.
            ...(sources?.length === 1 && sources[0] === "audio_range"
              ? ["Found by its measured energy or tempo, not by a tag."]
              : []),
            // A track the trending source found says so, in the shared vocabulary (#2246).
            ...(trendingFamily ? [trendingExplanation(trendingFamily)] : []),
          ],
          reasonCode: entry.reasonCode,
          ...(entry.audioFeatures ? { audioFeatures: entry.audioFeatures } : {}),
          ...(entry.trace ? { trace: entry.trace } : {}),
          ...(sources ? { retrievedBy: sources } : {}),
        },
      };
    };

    const rejected = ranked
      .filter((entry) => sessionTrackIds.has(entry.id))
      .map((entry) => ({
        trackId: entry.id,
        reason: "recently_played",
      }));

    // The policy stage (ADR-TE-2, docs/rfc/taste-engine.md §3.4) runs after
    // scoring on every surface: hidden taste, AI, exploration share, diversity
    // cap (per 10 session tracks), categorical reason.
    const fresh = ranked.filter((entry) => !sessionTrackIds.has(entry.id));
    const policyContext = await this.loadPolicyContext(input, fresh);
    const policyOptions = {
      limit,
      tastePolicy: policy,
      verifiedHumanArtistIds: firstListenerVerificationComplete
        ? policyContext.verifiedHumanArtistIds
        : new Set<string>(),
      playedArtistIds: policyContext.playedArtistIds,
      ...(input.discovery ? { explorationShare: explorationShareFor(input.discovery) } : {}),
      ...(input.newArtistsOnly && policyContext.playedArtistsKnown ? { excludePlayedArtists: true } : {}),
      ...(input.steerExclusions
        ? {
            excludeCandidate: steerCandidateFilter(
              input.steerExclusions,
              new Map(rankingCandidates.map((candidate) => [candidate.id, candidate.descriptorFamilies])),
            ),
          }
        : {}),
      // Relaxed and widened passes keep two per artist per pick but drop the session window.
      priorSessionArtistKeys: pass === "strict" ? policyContext.priorSessionArtistKeys : undefined,
      priorExplorationCount: policyContext.priorExplorationCount,
      ...(scope
        ? { requestFirst: { tierById, allowOffRequest: pass === "nearest_energy" || (constrainsCatalog(scope) && scope.fillSimilar) } }
        : {}),
      ...(input.myMixPlan
        ? {
            laneQuotas: input.myMixPlan.lanes.map((lane) => ({
              id: lane.id,
              requested: lane.requested,
              strength: lane.allocationWeight,
            })),
            laneMatchesByCandidateId,
            laneCandidateOrderByLaneId,
          }
        : {}),
    };
    let policyInput = fresh;
    let policyResult = applyDiscoveryPolicy(policyInput, policyOptions);
    const firstListenerPicks = policyResult.items.filter(
      (entry) => entry.firstListenerEligible && entry.reasonCode === "discovery_pick",
    );
    if (
      input.reserveFirstListenerPlacements !== false &&
      firstListenerPicks.length > 0 &&
      this.firstListenerDiscovery &&
      input.userId
    ) {
      try {
        const reserved = await this.firstListenerDiscovery.reservePlacements(
          input.userId,
          firstListenerPicks.flatMap((entry) =>
            entry.releaseId
              ? [{ trackId: entry.id, releaseId: entry.releaseId }]
              : [],
          ),
          { allowExplicit: input.allowExplicit ?? false },
        );
        policyResult = applyFirstListenerReservationOutcome(
          policyInput,
          policyResult,
          reserved,
          policyOptions,
        );
      } catch {
        policyInput = fresh.filter((entry) => !entry.firstListenerEligible);
        policyResult = applyDiscoveryPolicy(policyInput, policyOptions);
      }
    }
    if (sessionSteering && ranked.some((entry) => entry.steeringPoints)) {
      const sentences = await this.steeringSentences({
        candidates: rankingCandidates,
        context: rankingContext,
        arrange: (list) => nearestFirst(tierOrdered(breakTies(list))),
        sessionTrackIds,
        policyInput,
        policyOptions,
        steered: policyResult.items,
      });
      for (const [id, sentence] of sentences) steeringSentenceById.set(id, sentence);
    }
    const selected = policyResult.items.map(toAgentTrack);
    const scored = ranked.map(toAgentTrack);
    const heldBack = await this.heldBackFor(input, fresh, policyResult.heldBackForVariety);
    const capRelaxed = this.describeCapRelaxed(policyResult.capRelaxed, rankingCandidates);
    // The batch is shorter than the limit and the listener did not allow similar
    // sounds: say why, never pad silently.
    const shortfallReason: AgentRequestShortfallReason | undefined =
      constrainsCatalog(scope) && !scope?.fillSimilar &&
      selected.filter((track) => track.requestTier !== "C").length < limit ? "catalog_short" : undefined;
    // Why nothing came back, told apart for a request that gates the catalog:
    // no track matches it at all (unmet demand), or every match is already this
    // session's or held back.
    const onRequestRanked = ranked.filter((entry) => tierById.get(entry.id) !== "C").length;
    const onRequestFresh = fresh.filter((entry) => tierById.get(entry.id) !== "C").length;
    const gatedReason =
      constrainsCatalog(scope) && !scope?.fillSimilar && selected.length === 0
        ? onRequestFresh > 0
          ? "no_policy_eligible_candidates"
          : onRequestRanked > 0 || sessionMatchesUsed
            ? "all_candidates_recently_played"
            : "no_matching_taste_candidates"
        : undefined;
    const mixCoverage = input.myMixPlan
      ? buildMixCoverage(
          input.myMixPlan,
          new Map(
            selected.flatMap((track) =>
              track.mixLaneId ? [[track.id, track.mixLaneId] as const] : [],
            ),
          ),
        )
      : undefined;

    return {
      candidates: scored.map((track) => track.id),
      selected,
      rejected,
      reason:
        selected.length > 0
          ? "ranked_shortlist"
          : gatedReason ??
            (fresh.length > 0 ? "no_policy_eligible_candidates" : "all_candidates_recently_played"),
      ...(mixCoverage ? { mixCoverage } : {}),
      ...(retrieval ? { retrieval } : {}),
      ...(heldBack ? { heldBack } : {}),
      ...(capRelaxed ? { capRelaxed } : {}),
      ...(shortfallReason ? { shortfallReason } : {}),
      ...(sessionMatchesUsed ? { sessionMatchesUsed } : {}),
      policy: {
        dropped: policyResult.dropped,
        exploration: policyResult.exploration,
      },
    };
  }

  /** The established retrieval: keyword per query, then semantic neighbours, then artist seeds, unioned in that order. */
  private async gatherLegacy(
    input: AgentSelectorInput,
    pass: SelectionPass,
    queries: string[],
    semanticQuery: string | undefined,
  ): Promise<{
    byId: Map<string, AgentCandidateTrack & { matchedQueries: string[] }>;
    semanticScores: Map<string, number>;
    retrievedBy?: undefined;
    retrieval?: undefined;
    trendingFamilyById?: undefined;
    playlistGuard?: PlaylistGuard;
    seedHitIds: Set<string>;
    excludedMatches: number;
  }> {
    // Gather candidates from all vibes/queries
    const byId = new Map<string, AgentCandidateTrack & { matchedQueries: string[] }>();
    const retrievalRules = requestRetrieval(input, pass);
    // Tracks a seed source (artist, track, playlist) found; the request tiers read them (#2316).
    const seedHitIds = new Set<string>();
    let excludedMatches = 0;

    // A widened pass also searches the whole catalog ("" = newest tracks).
    const searchQueries =
      (queries.length === 0 && retrievalRules.newestWhenNoQueries) || pass === "widened"
        ? [...queries, ""]
        : queries;
    for (const query of searchQueries) {
      const tool = this.tools.get("catalog.search");
      const result = await tool.run({
        query,
        limit: query === "" ? CATALOG_WIDE_CANDIDATES : 20,
        allowExplicit: input.allowExplicit ?? false,
        ...(retrievalRules.excludeTrackIds.length > 0 ? { excludeTrackIds: retrievalRules.excludeTrackIds } : {}),
      });
      if (typeof result.excludedMatches === "number") excludedMatches += result.excludedMatches;
      const items = (result.items as any[]) ?? [];
      for (const item of items) {
        // Defense in depth for alternate/mock catalog tools: ADR-BM-5 keeps
        // fully generated music out of AI DJ promotion even when a candidate
        // source forgets to apply the database filter.
        if (!isPromotionEligible(item.aiDisclosureLevel ?? item.aiDisclosure?.level)) {
          continue;
        }
        const existing = byId.get(item.id);
        if (existing) {
          if (query && !existing.matchedQueries.includes(query)) {
            existing.matchedQueries.push(query);
          }
        } else {
          byId.set(item.id, {
            ...item,
            matchedQueries: query ? [query] : [],
          });
        }
      }
    }

    // Catalog-wide semantic retrieval (#2088). The tool applies the explicit
    // and AI-promotion filters and a similarity floor (AGENT_SEMANTIC_MIN_SIMILARITY).
    // Because of that floor, a request nothing in the catalog resembles still
    // yields no candidates, so the "nothing matched => never widen" rule in
    // `select()` (ADR-TE-4: unmet demand stays visible) keeps holding even
    // though semantic candidates count toward `candidates.length`.
    const semanticScores = new Map<string, number>();
    // The words and each seed track are separate query sources (#2243).
    const semanticSources: Array<Record<string, unknown>> = [
      ...(semanticQuery ? [{ query: semanticQuery }] : []),
      ...resolveSeeds(input).trackIds.map((seedTrackId) => ({ seedTrackId })),
    ];
    for (const source of semanticSources) {
      const isSeed = typeof source.seedTrackId === "string";
      // Fails open: semantic retrieval only adds candidates, so a tool error
      // leaves the keyword candidates as they were.
      const result = await this.tools
        .get("catalog.semantic_search")
        .run({
          ...source,
          limit: 20,
          allowExplicit: input.allowExplicit ?? false,
          excludeTrackIds: input.recentTrackIds,
        })
        .catch((error: unknown) => {
          this.logger.warn(
            `Semantic retrieval failed: ${error instanceof Error ? error.message : String(error)}`,
          );
          return { items: [] as unknown[] };
        });
      for (const item of (result.items as any[]) ?? []) {
        if (!isPromotionEligible(item.aiDisclosureLevel ?? item.aiDisclosure?.level)) {
          continue;
        }
        if (isSeed) seedHitIds.add(item.id);
        if (typeof item.semanticScore === "number") {
          semanticScores.set(item.id, Math.max(semanticScores.get(item.id) ?? 0, item.semanticScore));
        }
        if (!byId.has(item.id)) {
          // No matchedQueries: no keyword query found this track.
          byId.set(item.id, { ...item, matchedQueries: [] });
        }
      }
    }

    // A request with no genre but an energy or a tempo (soft-gated) retrieves by
    // MEASURED sound too, so "calm" or "122 BPM" can reach a track no tag
    // mentions. Fails open like the other additive sources.
    const audioRequest = audioRangeRequestFor(input);
    const audioRequests =
      pass === "nearest_energy" && audioRequest.energy
        ? neighbouringEnergies(audioRequest.energy).map((energy) => ({ energy, nearestTo: audioRequest.energy }))
        : input.requestScope?.softGated && hasAudioRangeRequest(audioRequest)
          ? [audioRequest]
          : [];
    for (const request of audioRequests) {
      const ranged = await this.tools
        .get("catalog.audio_range")
        .run({
          ...request,
          limit: pass === "nearest_energy" ? CATALOG_WIDE_CANDIDATES : LEGACY_AUDIO_RANGE_CANDIDATES,
          allowExplicit: input.allowExplicit ?? false,
          excludeTrackIds: retrievalRules.excludeTrackIds,
        })
        .catch((error: unknown) => {
          this.logger.warn(
            `Audio-range retrieval failed: ${error instanceof Error ? error.message : String(error)}`,
          );
          return { items: [] as unknown[] };
        });
      for (const item of (ranged.items as any[]) ?? []) {
        if (!isPromotionEligible(item.aiDisclosureLevel ?? item.aiDisclosure?.level)) {
          continue;
        }
        if (!byId.has(item.id)) byId.set(item.id, { ...item, matchedQueries: [] });
      }
    }

    // Named artists as seed neighbours (#2241). Fails open like the semantic source.
    const seedArtists = resolveSeeds(input).artists;
    if (seedArtists.length > 0) {
      const seeded = await this.tools
        .get("catalog.artist_seed")
        .run({
          artists: seedArtists,
          limit: SEED_ARTIST_CANDIDATES,
          allowExplicit: input.allowExplicit ?? false,
          excludeTrackIds: input.recentTrackIds,
        })
        .catch((error: unknown) => {
          this.logger.warn(
            `Artist seeding failed: ${error instanceof Error ? error.message : String(error)}`,
          );
          return { items: [] as unknown[] };
        });
      for (const item of (seeded.items as any[]) ?? []) {
        if (!isPromotionEligible(item.aiDisclosureLevel ?? item.aiDisclosure?.level)) {
          continue;
        }
        seedHitIds.add(item.id);
        // An artist's own track scores as a perfect semantic match; a neighbour
        // keeps its centroid cosine. Either never lowers a score already set.
        const score = item.artistSeed === "own" ? 1 : item.semanticScore;
        if (typeof score === "number") {
          semanticScores.set(item.id, Math.max(score, semanticScores.get(item.id) ?? 0));
        }
        const matched = item.artistSeed === "own" && typeof item.seedArtist === "string" ? [item.seedArtist] : [];
        const existing = byId.get(item.id);
        if (existing) {
          for (const query of matched) {
            if (!existing.matchedQueries.includes(query)) existing.matchedQueries.push(query);
          }
        } else {
          byId.set(item.id, { ...item, matchedQueries: matched });
        }
      }
    }

    // A playlist as a seed (#2244): centroid neighbours, genre-family mix and a
    // few of its own tracks. Fails open like the other seeds.
    let playlistGuard: PlaylistGuard | undefined;
    const seedPlaylistId = resolveSeeds(input).playlistId;
    if (seedPlaylistId) {
      const seeded = await this.tools
        .get("catalog.playlist_seed")
        .run({
          playlistId: seedPlaylistId,
          userId: input.userId,
          limit: SEED_ARTIST_CANDIDATES,
          allowExplicit: input.allowExplicit ?? false,
          excludeTrackIds: input.recentTrackIds,
        })
        .catch((error: unknown) => {
          this.logger.warn(
            `Playlist seeding failed: ${error instanceof Error ? error.message : String(error)}`,
          );
          return { items: [] as unknown[], status: "error" };
        });
      if (seeded.status === "forbidden") this.logger.warn("Playlist seed skipped: playlist_not_accessible");
      playlistGuard = playlistGuardFrom(seeded);
      for (const item of (seeded.items as any[]) ?? []) {
        if (!isPromotionEligible(item.aiDisclosureLevel ?? item.aiDisclosure?.level)) {
          continue;
        }
        seedHitIds.add(item.id);
        if (typeof item.semanticScore === "number") {
          semanticScores.set(item.id, Math.max(item.semanticScore, semanticScores.get(item.id) ?? 0));
        }
        if (!byId.has(item.id)) byId.set(item.id, { ...item, matchedQueries: [] });
      }
    }

    return { byId, semanticScores, seedHitIds, excludedMatches, ...(playlistGuard ? { playlistGuard } : {}) };
  }

  /**
   * Hybrid retrieval with the default retrieval as its safety net (#2242). When
   * every hybrid source fails (each overran the deadline on a slow database, or
   * errored), this pick uses the established path instead of returning nothing,
   * and the fallback is logged with what each source did. A hybrid pass that ran
   * but found nothing is an honest empty result and is not retried.
   */
  private async gatherHybridOrDefault(
    input: AgentSelectorInput,
    pass: SelectionPass,
    queries: string[],
    semanticQuery: string | undefined,
    policy?: TasteMemoryPolicy,
  ) {
    try {
      return await this.gatherHybrid(input, pass, queries, semanticQuery, policy);
    } catch (error) {
      writeStructuredLog({
        level: "warn",
        event: "agent.retrieval.hybrid_fallback",
        message: "Hybrid retrieval failed; this pick uses the default retrieval",
        pass,
        // A reason code, never the error text (it can carry query or connection details).
        ...(error instanceof HybridRetrievalUnavailableError
          ? { reason: "every_source_failed", sources: error.sources }
          : { reason: "error" }),
      });
      return this.gatherLegacy(input, pass, queries, semanticQuery);
    }
  }

  /**
   * Hybrid retrieval (`hybrid_rrf_v1`, #2242). Every source runs in parallel
   * with its own candidate budget, under one latency budget for the step:
   *  - keyword: `catalog.search` per query (also matches descriptor families);
   *  - semantic: the session sentence's query vector, top-k plus a calibrated
   *    similarity floor;
   *  - audio_range: tracks whose MEASURED energy band / tempo fit the request,
   *    only when the request names energy or tempo and no genre (a genre
   *    request is never widened to unrelated tracks of that energy);
   *  - lane: My Mix lane terms beyond the ones keyword already searched;
   *  - seed: the listener's seeds (artist names, seed tracks and a playlist;
   *    see `AgentSeeds`).
   * A source that errors or is cut off at the deadline removes only its own
   * candidates (logged as a reason code). The per-source rankings are fused with
   * reciprocal-rank fusion and handed to the ranking core in fused order; the
   * six rules, taste policy, explicit preference and AI-promotion filter run
   * after, unchanged. Retrieval never widens a request: a source with nothing
   * to add contributes nothing, and `retrieval.onlyFrom` shows what a source
   * added on its own.
   */
  private async gatherHybrid(
    input: AgentSelectorInput,
    pass: SelectionPass,
    queries: string[],
    semanticQuery: string | undefined,
    policy?: TasteMemoryPolicy,
  ): Promise<{
    byId: Map<string, AgentCandidateTrack & { matchedQueries: string[] }>;
    semanticScores: Map<string, number>;
    retrievedBy: Map<string, RetrievalSource[]>;
    retrieval: RetrievalReport;
    /** Track id -> the genre family label the trending source found it under (#2246). */
    trendingFamilyById: Map<string, string>;
    playlistGuard?: PlaylistGuard;
    seedHitIds: Set<string>;
    excludedMatches: number;
  }> {
    const config = hybridRetrievalConfig();
    const retrievalRules = requestRetrieval(input, pass);
    let excludedMatches = 0;
    const allowExplicit = input.allowExplicit ?? false;
    const deadlineAt = Date.now() + config.timeoutMs;

    type Hit = { item: any; matched: string[]; semanticScore?: number };
    type SourceYield = { lists: string[][]; hits: Hit[] } | "skipped";

    const toYield = (groups: Array<{ items: any[]; matched?: (item: any) => string[]; score?: (item: any) => number | undefined }>, budget: number): SourceYield => {
      const lists: string[][] = [];
      const hits: Hit[] = [];
      for (const group of groups) {
        const ids: string[] = [];
        for (const item of group.items.slice(0, budget)) {
          // ADR-BM-5 defense in depth, as on the default path.
          if (!isPromotionEligible(item.aiDisclosureLevel ?? item.aiDisclosure?.level)) continue;
          ids.push(item.id);
          hits.push({ item, matched: group.matched?.(item) ?? [], semanticScore: group.score?.(item) });
        }
        lists.push(ids);
      }
      return { lists, hits };
    };
    const search = async (query: string, limit: number) => {
      const result = await this.tools.get("catalog.search").run({
        query,
        limit,
        allowExplicit,
        ...(retrievalRules.excludeTrackIds.length > 0 ? { excludeTrackIds: retrievalRules.excludeTrackIds } : {}),
      });
      if (typeof result.excludedMatches === "number") excludedMatches += result.excludedMatches;
      return result;
    };

    const keyword = async (): Promise<SourceYield> => {
      const searchQueries =
        (queries.length === 0 && retrievalRules.newestWhenNoQueries) || pass === "widened"
          ? [...queries, ""]
          : queries;
      const groups = await Promise.all(
        searchQueries.map(async (query) => {
          // The widened pass's catalog-wide newest tracks keep their own, larger bound.
          const budget = query === "" && pass === "widened" ? CATALOG_WIDE_CANDIDATES : config.budgets.keyword;
          const result = await search(query, budget);
          return { items: ((result.items as any[]) ?? []).slice(0, budget), matched: () => (query ? [query] : []) };
        }),
      );
      return toYield(groups, CATALOG_WIDE_CANDIDATES);
    };

    const semantic = async (): Promise<SourceYield> => {
      if (!semanticQuery) return "skipped";
      const result = await this.tools.get("catalog.semantic_search").run({
        query: semanticQuery,
        limit: config.budgets.semantic,
        allowExplicit,
        excludeTrackIds: input.recentTrackIds,
        calibratedFloor: true,
      });
      if (result.status === "unavailable") return "skipped";
      return toYield(
        [{
          items: (result.items as any[]) ?? [],
          score: (item) => (typeof item.semanticScore === "number" ? item.semanticScore : undefined),
        }],
        config.budgets.semantic,
      );
    };

    const audioRange = async (): Promise<SourceYield> => {
      // Only a request with no genre of its own is retrieved by audio: a genre
      // request must not be answered with unrelated tracks of that energy.
      const genreRequested = (input.requestedGenres ?? []).length > 0;
      const audioRequest = audioRangeRequestFor(input);
      if (genreRequested || !hasAudioRangeRequest(audioRequest)) return "skipped";
      const result = await this.tools.get("catalog.audio_range").run({
        ...audioRequest,
        limit: config.budgets.audio_range,
        allowExplicit,
        excludeTrackIds: input.recentTrackIds,
      });
      return toYield([{ items: (result.items as any[]) ?? [] }], config.budgets.audio_range);
    };

    const lane = async (): Promise<SourceYield> => {
      if (!input.myMixPlan) return "skipped";
      // Lane terms keyword did not already search: the plan's search terms only
      // carry each lane's top two genres and top mood.
      const searched = new Set(queries.map(normalizeQuery));
      const groups: Array<{ items: any[]; matched: () => string[] }> = [];
      for (const planLane of input.myMixPlan.lanes) {
        const terms = [
          ...Object.entries(planLane.genreWeights),
          ...Object.entries(planLane.moodWeights),
        ]
          .sort((a, b) => b[1] - a[1])
          .map(([term]) => term)
          .filter((term) => !searched.has(normalizeQuery(term)))
          .slice(0, LANE_EXTRA_TERMS);
        for (const term of terms) {
          searched.add(normalizeQuery(term));
          const result = await search(term, config.budgets.lane);
          groups.push({ items: (result.items as any[]) ?? [], matched: () => [term] });
        }
      }
      return toYield(groups, config.budgets.lane);
    };

    let playlistGuard: PlaylistGuard | undefined;
    const seed = async (): Promise<SourceYield> => {
      const seeds = resolveSeeds(input);
      const groups: Array<{
        items: any[];
        matched: (item: any) => string[];
        score: (item: any) => number | undefined;
      }> = [];
      // One runner per seed kind (artists, seed tracks, a playlist); a new kind adds a
      // runner here and a field on `AgentSeeds`; fusion and budgets need no change.
      if (seeds.artists.length > 0) {
        const seeded = await this.tools.get("catalog.artist_seed").run({
          artists: seeds.artists,
          limit: config.budgets.seed,
          allowExplicit,
          excludeTrackIds: input.recentTrackIds,
          calibratedFloor: true,
        });
        groups.push({
          items: (seeded.items as any[]) ?? [],
          matched: (item) => (item.artistSeed === "own" && typeof item.seedArtist === "string" ? [item.seedArtist] : []),
          // An artist's own track scores as a perfect semantic match; a neighbour keeps its centroid cosine.
          score: (item) => (item.artistSeed === "own" ? 1 : item.semanticScore),
        });
      }
      for (const seedTrackId of seeds.trackIds) {
        const neighbours = await this.tools.get("catalog.semantic_search").run({
          seedTrackId,
          limit: config.budgets.seed,
          allowExplicit,
          excludeTrackIds: input.recentTrackIds,
          calibratedFloor: true,
        });
        groups.push({
          items: (neighbours.items as any[]) ?? [],
          matched: () => [],
          score: (item) => item.semanticScore,
        });
      }
      if (seeds.playlistId) {
        const seeded = await this.tools.get("catalog.playlist_seed").run({
          playlistId: seeds.playlistId,
          userId: input.userId,
          limit: config.budgets.seed,
          allowExplicit,
          excludeTrackIds: input.recentTrackIds,
          calibratedFloor: true,
        });
        if (seeded.status === "forbidden") this.logger.warn("Playlist seed skipped: playlist_not_accessible");
        playlistGuard = playlistGuardFrom(seeded);
        groups.push({
          items: (seeded.items as any[]) ?? [],
          matched: () => [],
          score: (item) => (typeof item.semanticScore === "number" ? item.semanticScore : undefined),
        });
      }
      return groups.length === 0 ? "skipped" : toYield(groups, config.budgets.seed);
    };

    // Trending (#2246): popular tracks in the genre families the request names
    // (or, with no request, the listener's top families), read from the popularity
    // serving tables. Capped to a share of the fused list below; a session that
    // asked for something only gets tracks that already match it.
    const trendingFamilyById = new Map<string, string>();
    const trending = async (): Promise<SourceYield> => {
      if (config.trendingMaxSharePercent <= 0) return "skipped";
      const scope = input.requestScope;
      const needsTaste = !scope || scope.request.genres.length === 0;
      const families = trendingFamiliesFor({
        scope,
        genreWeights: needsTaste && !scope?.gated ? await this.resolveLearnedGenreWeights(input, policy) : undefined,
        isHidden: (label) => isHiddenTasteQuery(policy, label),
      });
      if (families.length === 0) return "skipped";
      const result = await this.tools.get("catalog.trending").run({
        families: families.map((family) => family.label),
        limit: config.budgets.trending,
        allowExplicit,
        excludeTrackIds: input.recentTrackIds,
      });
      if (result.status === "unavailable") return "skipped";
      const items = ((result.items as any[]) ?? []).filter((item) => admitTrendingTrack(scope, item));
      for (const item of items) {
        if (typeof item.trendingFamily === "string") trendingFamilyById.set(item.id, item.trendingFamily);
      }
      return toYield([{ items }], config.budgets.trending);
    };

    const outcomes = await Promise.all([
      runSource("keyword", keyword, deadlineAt),
      runSource("semantic", semantic, deadlineAt),
      runSource("audio_range", audioRange, deadlineAt),
      runSource("lane", lane, deadlineAt),
      runSource("seed", seed, deadlineAt),
      runSource("trending", trending, deadlineAt),
    ]);

    const lists: RankedList[] = [];
    const hitsById = new Map<string, Hit[]>();
    const report: RetrievalReport["sources"] = [];
    for (const outcome of outcomes) {
      const skipped = outcome.status === "ok" && outcome.value === "skipped";
      const yielded = outcome.status === "ok" && !skipped ? (outcome.value as Exclude<SourceYield, "skipped">) : undefined;
      if (outcome.status !== "ok") {
        this.logger.warn(`Retrieval source ${outcome.source} ${outcome.status}: ${outcome.reason}`);
      }
      for (const ids of yielded?.lists ?? []) lists.push({ source: outcome.source, ids });
      for (const hit of yielded?.hits ?? []) {
        const group = hitsById.get(hit.item.id) ?? [];
        group.push(hit);
        hitsById.set(hit.item.id, group);
      }
      report.push({
        source: outcome.source,
        status: skipped ? "skipped" : outcome.status,
        ...(skipped ? { reason: "not_requested" as const } : outcome.reason ? { reason: outcome.reason } : {}),
        candidates: new Set((yielded?.lists ?? []).flat()).size,
        durationMs: outcome.durationMs,
      });
    }
    // Every source that ran failed: hand it to the fallback (the default
    // retrieval), instead of reporting the failure as an unmet request.
    const ran = report.filter((entry) => entry.status !== "skipped");
    if (ran.length > 0 && ran.every((entry) => entry.status === "error" || entry.status === "timeout")) {
      throw new HybridRetrievalUnavailableError(report);
    }
    writeStructuredLog({
      level: "info",
      event: "agent.retrieval.sources",
      message: "Hybrid retrieval sources",
      pass,
      sources: report,
    });

    const fused = reciprocalRankFusion(lists);
    // Trending-only finds fill at most a capped share of the list (#2246).
    const { kept, capped } = capSourceShare(fused, "trending", config.trendingMaxSharePercent, config.maxCandidates);
    const byId = new Map<string, AgentCandidateTrack & { matchedQueries: string[] }>();
    const semanticScores = new Map<string, number>();
    const retrievedBy = new Map<string, RetrievalSource[]>();
    const onlyFrom: Partial<Record<RetrievalSource, number>> = {};
    for (const entry of kept) {
      const hits = hitsById.get(entry.id) ?? [];
      const matchedQueries: string[] = [];
      for (const hit of hits) {
        for (const query of hit.matched) if (!matchedQueries.includes(query)) matchedQueries.push(query);
        if (typeof hit.semanticScore === "number") {
          semanticScores.set(entry.id, Math.max(hit.semanticScore, semanticScores.get(entry.id) ?? 0));
        }
      }
      byId.set(entry.id, { ...hits[0].item, matchedQueries });
      retrievedBy.set(entry.id, entry.sources);
      if (entry.sources.length === 1) onlyFrom[entry.sources[0]] = (onlyFrom[entry.sources[0]] ?? 0) + 1;
    }
    const seedHitIds = new Set(
      [...retrievedBy].flatMap(([id, sources]) => (sources.includes("seed") ? [id] : [])),
    );
    return {
      byId,
      semanticScores,
      retrievedBy,
      seedHitIds,
      excludedMatches,
      trendingFamilyById,
      ...(playlistGuard ? { playlistGuard } : {}),
      retrieval: {
        variant: HYBRID_RETRIEVAL_VARIANT,
        sources: report,
        onlyFrom,
        fused: kept.length,
        truncated: fused.length - kept.length - capped,
        ...(capped > 0 ? { capped: { trending: capped } } : {}),
      },
    };
  }

  /**
   * What the batch left out of the session's own request, and why (never a
   * widening: the cap and the explicit preference are unchanged):
   *  - variety: matches of the request left out only by the per-artist cap;
   *  - explicit: explicit matches the listener's preference excluded (a count
   *    only, taken with one cheap query; fails open to 0).
   * Only a session that asked for something has a request to hold back from.
   */
  private async heldBackFor(
    input: AgentSelectorInput,
    fresh: Array<{ id: string; signals?: Array<{ label: string }> }>,
    capped: readonly string[] | undefined,
  ): Promise<HeldBack | undefined> {
    const terms = (input.requestedTerms ?? []).filter(Boolean);
    if (terms.length === 0 && !input.requestScope) return undefined;
    const cappedIds = new Set(capped ?? []);
    // A request-first policy reports only matches of the request as capped.
    const variety = input.requestScope
      ? fresh.filter((entry) => cappedIds.has(entry.id)).length
      : fresh.filter(
          (entry) => cappedIds.has(entry.id) && (entry.signals ?? []).some((signal) => signal.label === "session_request"),
        ).length;
    let explicit = 0;
    if (!input.allowExplicit && terms.length > 0) {
      try {
        const result = await this.tools.get("catalog.explicit_matches").run({
          terms,
          excludeTrackIds: input.recentTrackIds,
        });
        explicit = typeof result.count === "number" && result.count > 0 ? Math.floor(result.count) : 0;
      } catch (error) {
        this.logger.warn(`Explicit match count unavailable: ${error instanceof Error ? error.name : "error"}`);
      }
    }
    return variety > 0 || explicit > 0 ? { variety, explicit } : undefined;
  }

  /**
   * The shared learned genre weights for this listener: the same persisted
   * `AgentConfig.learnedTasteProfile` Home ranks with. The caller-provided
   * weights are the fallback when no stored profile resolves (or no resolver
   * is wired), so the deterministic path never depends on this read.
   */
  private async resolveLearnedGenreWeights(
    input: AgentSelectorInput,
    policy: TasteMemoryPolicy | undefined,
  ): Promise<Record<string, number>> {
    if (input.userId && this.learning) {
      try {
        const profile = await this.learning.resolveTasteProfile(
          input.userId,
          [],
          policy,
        );
        if (Object.keys(profile.genreWeights).length > 0) {
          return profile.genreWeights;
        }
      } catch (error) {
        logDegradedFallback({ component: "taste_profile", reason: "unavailable", error });
        this.logger.warn(`Shared taste profile unavailable: ${String(error)}`);
      }
    }
    return input.learnedGenreWeights ?? {};
  }

  /** The relaxed-cap report with the largest holder named by its credited performer (#2316). */
  private describeCapRelaxed(
    relaxed: { artists: number; top?: { tracks: number; candidateId: string } } | undefined,
    candidates: ReadonlyArray<{ id: string; artist?: string | null; release: { artistDisplayName?: string | null; creditedArtistName?: string | null } }>,
  ): AgentRequestCapRelaxed | undefined {
    if (!relaxed || relaxed.artists <= 0) return undefined;
    const holder = relaxed.top ? candidates.find((candidate) => candidate.id === relaxed.top?.candidateId) : undefined;
    const name = (holder?.release.creditedArtistName ?? holder?.artist ?? "").trim();
    return {
      artists: relaxed.artists,
      ...(relaxed.top && name ? { top: { artist: name, tracks: relaxed.top.tracks } } : {}),
    };
  }

  /**
   * The session's steering events (#2247). Undefined without a session and
   * listener, and when the session has no skip, save or finish yet. Fails open:
   * a read error means the pick is ranked exactly as it was.
   */
  private async resolveSessionSteering(input: AgentSelectorInput, performerCap: boolean) {
    const steeringReader = this.policyContext?.sessionSteering;
    if (!input.userId || !input.sessionId || !this.policyContext || typeof steeringReader !== "function") {
      return undefined;
    }
    try {
      const steering = await steeringReader.call(this.policyContext, input.userId, input.sessionId, { performerCap });
      return steering.events.length > 0 ? steering : undefined;
    } catch (error) {
      logDegradedFallback({ component: "session_steering", reason: "unavailable", error });
      this.logger.warn(`Session steering unavailable: ${String(error)}`);
      return undefined;
    }
  }

  /**
   * The sentence for each pick the steering changed (#2247), by comparing the
   * batch with the batch the same pipeline picks without the steering term:
   *  - a pick that is in the batch only because of it ("Less like the tracks you
   *    skipped" when it took the place of a demoted one, "More like what you
   *    saved" when it was lifted by a positive term), or
   *  - a pick the term itself lifted (positive points) to an earlier place.
   * A demoted pick, or one that merely shifted a place, gets no sentence.
   */
  private async steeringSentences(args: {
    candidates: Parameters<DiscoveryRankingService["rank"]>[0];
    context: Parameters<DiscoveryRankingService["rank"]>[1];
    /** The ordering the served batch went through after ranking, so only steering can differ. */
    arrange: (list: Awaited<ReturnType<DiscoveryRankingService["rank"]>>) => Awaited<ReturnType<DiscoveryRankingService["rank"]>>;
    sessionTrackIds: ReadonlySet<string>;
    policyInput: ReadonlyArray<{ id: string }>;
    policyOptions: Parameters<typeof applyDiscoveryPolicy>[1];
    steered: ReadonlyArray<{ id: string; steeringPoints?: number }>;
  }): Promise<Map<string, string>> {
    const sentences = new Map<string, string>();
    try {
      const unsteered = await this.rankingService.rank(args.candidates, { ...args.context, sessionSteering: undefined });
      const inPolicyInput = new Set(args.policyInput.map((entry) => entry.id));
      const baseline = applyDiscoveryPolicy(
        args.arrange(unsteered).filter(
          (entry) => !args.sessionTrackIds.has(entry.id) && inPolicyInput.has(entry.id),
        ),
        args.policyOptions,
      );
      const baselineIndex = new Map(baseline.items.map((entry, index) => [entry.id, index] as const));
      args.steered.forEach((entry, index) => {
        const points = entry.steeringPoints ?? 0;
        const before = baselineIndex.get(entry.id);
        const entered = before === undefined;
        const lifted = points > 0 && before !== undefined && index < before;
        if (!entered && !lifted) return;
        sentences.set(
          entry.id,
          points > 0 ? DISCOVERY_EXPLANATION_VARIANTS.steered_toward : DISCOVERY_EXPLANATION_VARIANTS.steered_away,
        );
      });
    } catch (error) {
      // The sentence is a courtesy; the pick stands without it.
      this.logger.warn(`Steering explanation unavailable: ${String(error)}`);
    }
    return sentences;
  }

  /** The tracks the listener recently played, for the gentle within-tier step (#2316). Fails open. */
  private async resolvePlayedHistory(userId?: string): Promise<string[]> {
    if (!userId || !this.policyContext) return [];
    try {
      return await this.policyContext.recentPlayedTrackIds(userId);
    } catch (error) {
      logDegradedFallback({ component: "played_history", reason: "unavailable", error });
      this.logger.warn(`Played history unavailable: ${String(error)}`);
      return [];
    }
  }

  /** Home's served-history (`RecommendationProfile.servedTrackIds`). */
  private async resolveServedHistory(userId?: string): Promise<string[]> {
    if (!userId || !this.recommendations) return [];
    try {
      return await this.recommendations.getServedHistory(userId);
    } catch (error) {
      logDegradedFallback({ component: "served_history", reason: "unavailable", error });
      this.logger.warn(`Served history unavailable: ${String(error)}`);
      return [];
    }
  }

  /**
   * Policy lookups for the fresh candidates plus the artist keys of the
   * session so far (oldest first, as `applyDiscoveryPolicy` expects). Fails
   * open: a lookup error leaves the sets empty, which only disables
   * exploration; AI, hidden and diversity rules do not depend on it.
   */
  private async loadPolicyContext(
    input: AgentSelectorInput,
    fresh: Array<Parameters<typeof discoveryArtistKey>[0]>,
  ) {
    let verifiedHumanArtistIds: ReadonlySet<string> = new Set<string>();
    let playedArtistIds: ReadonlySet<string> = new Set<string>();
    let playedArtistsKnown = false;
    let sessionArtistKeys = new Map<string, string>();
    // Unknown until counted: the policy then takes the share over the page
    // alone instead of inflating the reserve late in a session.
    let priorExplorationCount: number | undefined;
    if (this.policyContext) {
      try {
        const artistIds = fresh
          .map((entry) => entry.artistId)
          .filter((id): id is string => !!id);
        const [context, keysByTrack] = await Promise.all([
          this.policyContext.loadContext(input.userId, artistIds),
          input.requestScope
            ? this.policyContext.artistKeysForTracks(input.recentTrackIds, true)
            : this.policyContext.artistKeysForTracks(input.recentTrackIds),
        ]);
        verifiedHumanArtistIds = context.verifiedHumanArtistIds;
        playedArtistIds = context.playedArtistIds;
        playedArtistsKnown = Boolean(input.userId);
        sessionArtistKeys = keysByTrack;
      } catch (error) {
        logDegradedFallback({
          component: "discovery_policy_context",
          reason: "context_unavailable",
          error,
        });
        this.logger.warn(`Discovery policy context unavailable: ${String(error)}`);
      }
      // Same prior window the policy uses for the diversity cap (last 9).
      // Counted separately so a failure here leaves the count unknown
      // (undefined) without discarding the rest of the context.
      // An anonymous caller has no signal history to count, so it stays
      // unknown rather than a misleading 0.
      try {
        if (input.userId) {
          priorExplorationCount = await this.policyContext.countDiscoveryPicks(
            input.userId,
            input.recentTrackIds.slice(
              0,
              DISCOVERY_POLICY_DEFAULTS.sessionWindow - 1,
            ),
          );
        }
      } catch (error) {
        logDegradedFallback({
          component: "discovery_policy_context",
          reason: "prior_picks_unavailable",
          error,
        });
        this.logger.warn(`Prior discovery picks unavailable: ${String(error)}`);
      }
    }
    // recentTrackIds is newest-first; the policy wants chronological order.
    const priorSessionArtistKeys = [...input.recentTrackIds]
      .reverse()
      .map(
        (id) =>
          sessionArtistKeys.get(id) ?? discoveryArtistKey({ id, artistId: null }),
      );
    return {
      verifiedHumanArtistIds,
      playedArtistIds,
      playedArtistsKnown,
      priorSessionArtistKeys,
      priorExplorationCount,
    };
  }

}

function buildSessionIntent(input: AgentSelectorInput, moodOverride?: string) {
  const { sessionIntent: intent, mood, queueStyle } = input;
  const selectedMood = moodOverride ?? mood;
  if (!intent?.trim() && !selectedMood?.trim() && !queueStyle?.trim()) return undefined;
  return { intent, mood: selectedMood, queueStyle };
}

/** Upper-case disclosure level from either catalog.search shape. */
function aiDisclosureLevelOf(item: {
  aiDisclosureLevel?: unknown;
  aiDisclosure?: { level?: unknown };
}): string | null {
  const level = item.aiDisclosureLevel ?? item.aiDisclosure?.level;
  return typeof level === "string" ? level.toUpperCase() : null;
}

/**
 * Only `hidden` filters the DJ's own taste queries. Declared boosts (#1961)
 * reach the DJ through the shared ranking core (`scoreMultiplierForSignal` and
 * the declared-preference signal), not by rewriting the listener's queries, and
 * the session's energy stays the session's own request context.
 */
export function isHiddenTasteQuery(policy: TasteMemoryPolicy | undefined, query: string) {
  return hasSignal(policy?.hidden ?? new Map(), "genre", query)
    || hasSignal(policy?.hidden ?? new Map(), "mood", query)
    || hasSignal(policy?.hidden ?? new Map(), "intent", query)
    || hasSignal(policy?.hidden ?? new Map(), "scene", query);
}

function uniqueCaseInsensitive(values: string[]) {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    unique.push(trimmed);
  }
  return unique;
}

function normalizeQuery(query: string) {
  return query.trim().toLowerCase().replace(/\s+/g, " ");
}
