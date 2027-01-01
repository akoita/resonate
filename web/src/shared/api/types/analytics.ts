import type { AskDjIntent, AskDjRouteOutcome } from "./catalog";

export type ArtistAnalyticsPayout = {
  paymentToken: string;
  assetId: string | null;
  symbol: string;
  decimals: number;
  settlementAmount: string;
  settlementAmountUnits: string;
  canonicalAmountUsd: number;
  count: number;
};

export type ArtistAnalyticsTrack = {
  trackId: string;
  title: string;
  plays: number;
  payoutUsd: number;
  payoutsByAsset: ArtistAnalyticsPayout[];
};

export type ArtistAnalyticsTimePoint = {
  date: string;
  plays: number;
  payoutUsd: number;
};

export type ArtistAnalyticsProtectionRoute = {
  route: string;
  decisions: number;
  releases: number;
  latestDecisionAt: string | null;
};

export type ArtistAnalyticsProtection = {
  totalDecisions: number;
  releasesWithDecisions: number;
  marketplaceReadyReleases: number;
  restrictedReleases: number;
  blockedReleases: number;
  routes: ArtistAnalyticsProtectionRoute[];
};

export type ArtistActionCard = {
  id: string;
  type:
    | "promote_top_track"
    | "review_marketplace_readiness"
    | "start_listener_community"
    | "prepare_marketplace_catalog"
    | "review_show_city_demand"
    | "propose_show_city"
    | "review_unmet_demand"
    | "review_first_listener_reception"
    | "post_campaign_update"
    | "create_holder_benefit"
    | "invite_holder_collectors"
    | "reward_early_supporters"
    | "prepare_remix_challenge"
    | "review_remix_supply_pricing"
    | "triage_fan_questions"
    | "review_remix_approvals"
    | "relist_expired_inventory"
    | "improve_marketplace_conversion"
    | "review_marketplace_pricing";
  title: string;
  description: string;
  reason: string;
  priority: "high" | "medium" | "low";
  confidence: number;
  sourceSignal: {
    category: "playback" | "marketplace" | "community" | "catalog" | "shows" | "remix";
    summary: string;
    count?: number;
  };
  cta: {
    label: string;
    href?: string;
    disabled?: boolean;
    disabledReason?: string;
  };
  privacy: {
    aggregateOnly: true;
    thresholdApplied: boolean;
    minimumThreshold?: number;
  };
};

export type ArtistAnalyticsMeta = {
  source: "warehouse_export" | "bigquery";
  generatedAt: string;
  timeWindow: {
    from: string;
    to: string;
    days: number;
  };
  freshness: {
    asOf: string | null;
    lagSeconds: number | null;
  };
  isEmpty: boolean;
  cache: {
    hit: boolean;
    ttlSeconds: number;
  };
  query?: {
    projectId: string;
    datasetId: string;
    factsTable: string;
    viewsTable: string;
    maximumBytesBilled: string;
    totalBytesProcessed?: string;
    cacheHit?: boolean;
  };
};

/** What the analytics "payout" amounts measure: gross settled sales before the platform fee and splits. */
export type ArtistAnalyticsPayoutBasis = "gross_settled";

/**
 * #2172: one marketplace sale, gross beside what the artist received. A sale whose
 * split is not final yet is `pending` and carries no net: it is never zero or the gross.
 */
export type ArtistNetReceivedSale = {
  settlementKey: string;
  occurredAt: string;
  trackId: string | null;
  trackTitle: string | null;
  symbol: string;
  decimals: number;
  grossAmountUnits: string;
  grossAmount: string;
  grossUsd: number | null;
  status: "final" | "pending";
  platformFeeUnits?: string;
  otherPartiesUnits?: string;
  netAmountUnits?: string;
  netAmount?: string;
  netUsd?: number | null;
};

export type ArtistNetReceivedAsset = {
  paymentToken: string;
  assetId: string | null;
  symbol: string;
  decimals: number;
  sales: number;
  finalizedSales: number;
  pendingSales: number;
  grossFinalizedUnits: string;
  grossFinalizedAmount: string;
  platformFeeUnits: string;
  otherPartiesUnits: string;
  netAmountUnits: string;
  netAmount: string;
  grossFinalizedUsd: number | null;
  netUsd: number | null;
  pendingGrossUnits: string;
  pendingGrossAmount: string;
};

/**
 * #2344: one x402 sale (facilitator route, agent router, MCP, Punchline moment),
 * gross beside the ENTITLED net: the price minus the platform fee quoted at the
 * time of sale. It is what the artist is owed, not a payout fact. A sale with no
 * recorded quote is `unquoted` and carries no net.
 */
export type ArtistEntitledNetSale = {
  settlementKey: string;
  occurredAt: string;
  paymentRail: string;
  resourceKind: "stem" | "punchline_moment";
  trackId: string | null;
  trackTitle: string | null;
  symbol: string;
  decimals: number;
  grossAmountUnits: string;
  grossAmount: string;
  grossUsd: number | null;
  status: "quoted" | "unquoted";
  feeBps?: number;
  platformFeeUnits?: string;
  entitledNetUnits?: string;
  entitledNetAmount?: string;
  entitledNetUsd?: number | null;
};

export type ArtistEntitledNetAsset = {
  paymentToken: string;
  assetId: string | null;
  symbol: string;
  decimals: number;
  sales: number;
  quotedSales: number;
  unquotedSales: number;
  grossQuotedUnits: string;
  grossQuotedAmount: string;
  platformFeeUnits: string;
  entitledNetUnits: string;
  entitledNetAmount: string;
  grossQuotedUsd: number | null;
  entitledNetUsd: number | null;
  unquotedGrossUnits: string;
  unquotedGrossAmount: string;
};

export type ArtistEntitledNet = {
  basis: "quoted_net_to_seller";
  note: string;
  saleCount: number;
  quotedSales: number;
  unquotedSales: number;
  totals: { grossQuotedUsd: number; entitledNetUsd: number };
  byAsset: ArtistEntitledNetAsset[];
  recentSales: ArtistEntitledNetSale[];
  truncated: boolean;
};

export type ArtistNetReceivedReport =
  | {
      status: "ready";
      basis: "net_after_fee_and_split";
      coverage: { marketplace: true; x402: "entitled_only"; x402Note: string };
      saleCount: number;
      finalizedSales: number;
      pendingSales: number;
      totals: { grossFinalizedUsd: number; netUsd: number; pendingGrossUsd: number };
      byAsset: ArtistNetReceivedAsset[];
      recentSales: ArtistNetReceivedSale[];
      truncated: boolean;
      /** x402 sales: the entitled net, kept apart from the on-chain figures above (#2344). */
      entitled?: ArtistEntitledNet;
    }
  | { status: "unavailable"; reason: string };

/** #2686: one interest-mode campaign's counts, under the minimum-group rule. */
export type ArtistShowInterestCampaign = {
  campaignId: string;
  slug: string;
  title: string;
  city: string;
  status: string;
  deadline: string;
  interest: {
    mode: "pledge" | "interest";
    total: number;
    cities: Array<{ city: string; count: number }>;
    otherCount: number;
    notifyCount: number;
    minimumGroup: number;
  };
};

export type ArtistShowInterest = {
  status: "ready" | "none" | "unavailable";
  reason?: string;
  minimumGroup: number;
  campaigns: ArtistShowInterestCampaign[];
};

/** #2797: one combination listeners asked the AI DJ for. Counts only; nothing identifies a listener. */
export interface ArtistDjRequestRow {
  genreFamily: string | null;
  genreFamilyLabel: string | null;
  mood: string | null;
  energy: "low" | "medium" | "high" | null;
  tempoBand: "slow" | "mid" | "fast" | null;
  vocals: boolean;
  listeners: number;
  requests: number;
  nothingFits: number;
}

export interface ArtistDjRequests {
  status: "ready" | "thin_data" | "unavailable";
  minimumListeners: number;
  windowDays: number;
  rows: ArtistDjRequestRow[];
}

export type ArtistAnalyticsDashboard = {
  summary: {
    artistId: string;
    days: number;
    totalPlays: number;
    totalPayoutUsd: number;
    /** `totalPayoutUsd` and every `payoutUsd` are gross settled sales, not the artist's net share (#2144). */
    payoutBasis?: ArtistAnalyticsPayoutBasis;
    payoutsByAsset: ArtistAnalyticsPayout[];
  };
  /** Net received beside the gross figure (#2172); absent on a backend that does not report it. */
  netReceived?: ArtistNetReceivedReport;
  tracks: ArtistAnalyticsTrack[];
  topTracks: ArtistAnalyticsTrack[];
  sessions: Array<{
    sessionId: string;
    plays: number;
    payoutUsd: number;
    payoutsByAsset: ArtistAnalyticsPayout[];
  }>;
  sources: Array<{
    source: string;
    plays: number;
  }>;
  protection: ArtistAnalyticsProtection;
  actions?: ArtistActionCard[];
  sceneScout?: {
    status: "ready" | "thin_data" | "unavailable";
    reason?: string;
  };
  unmetDemand?: {
    status: "ready" | "thin_data" | "unavailable";
    reason?: string;
  };
  firstListenerReception?: {
    status: "ready" | "thin_data" | "unavailable";
    reason?: string;
  };
  /** #2686: Shows "I would come" counts per interest-mode campaign. */
  showInterest?: ArtistShowInterest;
  /** #2797: what listeners asked the AI DJ for, across the catalog, behind a minimum-listeners floor. */
  djRequests?: ArtistDjRequests;
  playsOverTime: ArtistAnalyticsTimePoint[];
  trackPerformance: ArtistAnalyticsTrack[];
  listenerGrowth?: {
    status: "unavailable";
    reason: string;
  };
  export: {
    artistId: string;
    days: number;
    totalPlays: number;
    totalPayoutUsd: number;
    payoutBasis?: ArtistAnalyticsPayoutBasis;
    payoutsByAsset: ArtistAnalyticsPayout[];
    generatedAt: string;
    source: "warehouse_export" | "bigquery";
    freshness: ArtistAnalyticsMeta["freshness"];
  };
  meta: ArtistAnalyticsMeta;
};

export type AgentQualityBreakdown = {
  key: string;
  label: string;
  sessionsStarted: number;
  nextPickRequests: number;
  acceptedPicks: number;
  acceptanceRate: number;
  completionRate: number;
  saveRate: number;
  purchaseRate: number;
  averageSessionDurationMs: number | null;
};

export type AgentQualityTimePoint = {
  date: string;
  sessionsStarted: number;
  nextPickRequests: number;
  acceptedPicks: number;
  completions: number;
  saves: number;
  purchases: number;
};

/** #1455 / #2005: discovery quality sections. Aggregate, pseudonymous, labels only. */
export type DiscoveryRates = {
  clickThroughRate: number;
  skipRate: number;
  completionRate: number;
  saveRate: number;
};

export type DiscoveryCounts = {
  impressions: number;
  clicks: number;
  plays: number;
  completions: number;
  skips: number;
  saves: number;
};

/** `home:<railId>` for Home rails, `dj` for AI DJ sessions. */
export type DiscoverySurfaceRow = { surface: string } & DiscoveryCounts & DiscoveryRates;

export type DiscoveryVariantRow = {
  experimentKey: string | null;
  surface: string;
  variant: string;
} & DiscoveryCounts &
  DiscoveryRates;

export type DiscoveryVariantExposure = {
  experimentKey: string | null;
  surface: string;
  variant: string;
  generations: number;
};

export type DiscoveryVariantComparison = {
  experimentKey: string | null;
  surface: string;
  variant: string;
  baselineVariant: string;
  sampleSize: {
    baselineImpressions: number;
    variantImpressions: number;
    baselinePlays: number;
    variantPlays: number;
  };
  /** variant minus baseline, in rate points (0.01 = one percentage point). */
  deltas: DiscoveryRates;
};

export type ResonantDiscoveriesSummary = {
  total: number;
  distinctNewArtists: number;
  perActiveListener: number;
  activeListeners: number;
  status: "ok" | "no_data" | "truncated" | "unavailable";
};

export type AgentQualityDashboard = {
  summary: {
    days: number;
    sessionsStarted: number;
    sessionsStopped: number;
    intentSelections: number;
    nextPickRequests: number;
    acceptedPicks: number;
    playbackCompletions: number;
    firstPickSkips: number;
    firstPickOutcomes: number;
    saves: number;
    playlistAdds: number;
    purchases: number;
    purchaseUsd: number;
    averageSessionDurationMs: number | null;
    acceptanceRate: number;
    firstPickSkipRate: number;
    completionRate: number;
    saveRate: number;
    playlistAddRate: number;
    purchaseRate: number;
  };
  intentBreakdown: AgentQualityBreakdown[];
  strategyBreakdown: AgentQualityBreakdown[];
  tasteSourceBreakdown: AgentQualityBreakdown[];
  versionBreakdown: AgentQualityBreakdown[];
  qualityOverTime: AgentQualityTimePoint[];
  /** Optional: absent when the backend predates #1455. */
  surfaceBreakdown?: DiscoverySurfaceRow[];
  variantBreakdown?: DiscoveryVariantRow[];
  variantExposure?: DiscoveryVariantExposure[];
  comparison?: {
    baselineVariant: string;
    note: string;
    rows: DiscoveryVariantComparison[];
  };
  resonantDiscoveries?: ResonantDiscoveriesSummary;
  /** #2753: optional, absent when the backend predates it. */
  sessionQuality?: AgentSessionQuality;
  djConversation?: AgentDjConversationQuality;
  /** #2799: artist notes and intros; optional, absent when the backend predates it. */
  artistVoice?: AgentArtistVoiceQuality;
  /** #2812: outside assistants using Resonate; optional, null or absent when unavailable. */
  assistants?: AgentAssistantQuality | null;
  privacy: {
    aggregation: string;
    excludes: string[];
  };
  meta: ArtistAnalyticsMeta;
};

/** #2753: AI DJ session quality, counts and durations only. */
export type AgentSessionQualityWeek = {
  /** Monday of the week, YYYY-MM-DD (UTC). */
  weekStart: string;
  sessionsStarted: number;
  firstTrackSamples: number;
  medianMsToFirstTrack: number | null;
  djTracksStarted: number;
  earlySkips: number;
  earlySkipRate: number | null;
  notThisTaps: number;
  notThisPerSession: number | null;
};

export type AgentSessionQuality = {
  summary: Omit<AgentSessionQualityWeek, "weekStart">;
  weekly: AgentSessionQualityWeek[];
};

/** #2776: steering and "Ask the DJ", counts and shares only (never listener text). */
/** Counts of playable tracks by what their stored descriptor says (#2777). */
export type DescriptorCoverageCounts = {
  tracks: number;
  untagged: number;
  noFamily: number;
  genericOnly: number;
  knownFamily: number;
  noFamilyShare: number | null;
  noOrGenericShare: number | null;
};

/** `GET /admin/descriptors/coverage` (#2777): catalog genre coverage, admin only. */
export type DescriptorCoverageReport = {
  schemaVersion: "descriptor-coverage/v1";
  generatedAt: string;
  total: DescriptorCoverageCounts;
  bySource: Array<{ source: string } & DescriptorCoverageCounts>;
  trigger: { threshold: number; noFamilyAboveThreshold: boolean; noOrGenericAboveThreshold: boolean };
};

/** #2799: artists inside the DJ. Counts and shares only; no titles, note text or listeners. */
/** #2812: how outside assistants use Resonate. Counts only. */
export type AgentAssistantQuality = {
  status: "ok" | "no_data" | "unavailable";
  connectedAssistants: number;
  listenersWithAssistant: number;
  /** `refused`: stopped before running (no sign-in, or a permission the listener did not allow). */
  toolCalls: Array<{ tool: string; calls: number; errors: number; refused?: number }>;
  plays: { requested: number; passed: number; pending: number; failed: number };
  saves: number;
  follows: number;
  playlistsCreated: number;
  /** Completed plays that may count toward payouts; assistant plays only once checked. */
  payout: { countable: number; heldAssistantPlays: number; checkedAssistantPlays: number };
};

export type AgentArtistVoiceQuality = {
  /** "unavailable" when the catalog counts could not be read. */
  status: "ok" | "no_data" | "unavailable";
  catalog: {
    playableTracks: number;
    withNote: number;
    withIntro: number;
    notesAssisted: number;
    notesByHand: number;
    noteShare: number | null;
    introShare: number | null;
  };
  intros: {
    finished: number;
    skipped: number;
    failed: number;
    skipRate: number | null;
    sessionsWithIntro: number;
    turnedOff: number;
    turnedOn: number;
    turnedOffShare: number | null;
  };
};

export type AgentDjConversationQuality = {
  steer: {
    applied: number;
    notUnderstood: number;
    nothingFits: number;
    undone: number;
    withPlays: number;
    succeeded: number;
    successRate: number | null;
  };
  askDj: {
    sentences: number;
    byIntent: Record<AskDjIntent, number>;
    byRouteOutcome: Record<AskDjRouteOutcome, number>;
    modelAttempts: number;
    fallbackShare: number | null;
    limitHits: number;
    answers: number;
    groundedAnswers: number;
    groundedRate: number | null;
  };
};
