import type { DeliveryState } from "./marketplace";

// ---------------------------------------------------------------------------
// Punchline Drops (#483) — vocal-stem clip eligibility + selection
// ---------------------------------------------------------------------------

/** One explainable eligibility failure reason (mirrors the backend gate). */
export type PunchlineEligibilityReason = {
  /**
   * Stable machine code, safe for UI/analytics branching. A missing source is
   * `no_source_stem` since #1476; older responses may still say
   * `no_vocals_stem`.
   */
  code: string;
  /** Human-readable, UI-renderable message. */
  message: string;
};

/** Server-resolved clip length bounds (ms). */
export type PunchlineClipBoundsMs = {
  minMs: number;
  maxMs: number;
};

/**
 * Result of `GET /punchline/eligibility?trackId=` — whether a track may become
 * a Punchline Drop, the rights posture, and the server's clip-length bounds so
 * the selection UI never hardcodes them.
 */
export type PunchlineEligibility = {
  eligible: boolean;
  reasons: PunchlineEligibilityReason[];
  rightsLabel: string;
  rightsSummary: string;
  clipBoundsMs: PunchlineClipBoundsMs;
  /** Bounds per allowed source layer (#1476); the full mix has a tighter max. */
  clipBoundsMsByLayer?: Record<string, PunchlineClipBoundsMs>;
  /** Source layers the server allowlist accepts (#1476). */
  allowedSourceLayers?: string[];
  /** Allowed layers this track has processed audio for (#1476). */
  availableSourceLayers?: string[];
  /** Kind a new moment defaults to, from the release genre (#1476). */
  defaultMomentKind?: string;
  track?: {
    id: string;
    releaseId: string;
    releaseStatus: string;
    contentStatus: string;
    rightsRoute: string | null;
    releaseRightsRoute: string | null;
    hasVocalsStem: boolean;
  };
};

// ---------------------------------------------------------------------------
// Punchline Drops (#484) — artist drop builder (draft + publish)
// ---------------------------------------------------------------------------

export type PunchlineDropStatus = "draft" | "published" | "archived";

/** A collectible moment on a drop (mirrors the backend `serializeMoment`). */
export type PunchlineMoment = {
  id: string;
  title: string;
  lyricText: string;
  artworkUrl: string | null;
  sourceStemType: string;
  /**
   * Presentation kind (#1476): punchline, crescendo, hook or solo. Absent on
   * payloads from an older server, which means punchline.
   */
  momentKind?: string;
  startMs: number;
  endMs: number;
  /** Populated once the drop is published (the extracted MP3 clip). */
  clipAssetUri: string | null;
  editionSize: number;
  priceCents: number;
  rightsLabel: string;
  /**
   * Who may claim a free moment (#3144): open, track_listeners,
   * release_listeners or show_supporters. Absent on older payloads = open.
   */
  claimRule?: string;
  collectedCount: number;
};

/** A drop with its moments (mirrors the backend `serializeDrop`). */
export type PunchlineDrop = {
  id: string;
  trackId: string;
  artistId: string;
  status: PunchlineDropStatus;
  title: string | null;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  rightsLabel: string;
  rightsSummary: string;
  moments: PunchlineMoment[];
  /**
   * Set-bonus summary (#488). Public payloads carry existence only; owner
   * surfaces also include the reward config.
   */
  unlock?: {
    unlockType: string;
    reward?: PunchlineUnlockReward | null;
  } | null;
};

/** A featured drop for the Home shelf (#1479): public drop + display context. */
export type FeaturedDrop = PunchlineDrop & {
  context: {
    trackTitle: string;
    releaseId: string;
    releaseTitle: string;
    releaseHasArtwork: boolean;
    artistName: string | null;
  };
};

export type DropsBrowseKind = "all" | "punchline";

export type DropsBrowsePrice = "all" | "free" | "paid";

export type DropsBrowseAvailability = "available" | "sold_out" | "all";

/** One momentum-ranked item in the public Drops collection gallery (#1510). */
export type BrowseDrop = PunchlineDrop & {
  kind: "punchline";
  availability: {
    soldOut: boolean;
    totalEditions: number;
    collectedCount: number;
    remainingEditions: number;
  };
  context: FeaturedDrop["context"] & {
    genre: string | null;
  };
};

export type DropsBrowseOptions = {
  page?: number;
  limit?: number;
  kind?: DropsBrowseKind;
  genre?: string;
  price?: DropsBrowsePrice;
  availability?: DropsBrowseAvailability;
};

export type DropsBrowseResponse = {
  items: BrowseDrop[];
  meta: {
    count: number;
    page: number;
    limit: number;
    totalCount: number;
    totalPages: number;
    hasNextPage: boolean;
  };
  facets: { genres: string[] };
};

/** The complete-set bonus reward (#488): a bonus vocal clip + optional note. */
export type PunchlineUnlockReward = {
  kind: "bonus_clip";
  startMs: number;
  endMs: number;
  message: string | null;
  clipAssetUri: string | null;
};

/** One granted set reward with drop/track context. */
export type PunchlineUnlockGrantItem = {
  id: string;
  grantedAt: string;
  unlockId: string;
  unlockType: string;
  reward: PunchlineUnlockReward | null;
  drop: {
    id: string;
    title: string | null;
    trackId: string;
    trackTitle: string | null;
    releaseId: string | null;
    artistId: string;
    artistName: string | null;
  };
};

/** Add/edit payload for a moment. On add all fields are required. */
export type PunchlineMomentInput = {
  title: string;
  lyricText: string;
  artworkUrl?: string | null;
  startMs: number;
  endMs: number;
  editionSize: number;
  priceCents: number;
  /** Source layer (#1476): `vocals` (default), another stem, or `full`. */
  sourceStemType?: string;
  /** Presentation kind (#1476): punchline, crescendo, hook or solo. */
  momentKind?: string;
  /** Who may claim a free moment (#3144). Omitted = open to everyone. */
  claimRule?: string;
};

/** Whether the signed-in fan has earned a reserved free moment (#3144). */
export type PunchlineClaimStatus = {
  momentId: string;
  claimRule: string;
  earned: boolean;
};

export type PunchlineDropListResult = {
  items: PunchlineDrop[];
  meta: { count: number; limit?: number };
};

/** Result of collecting one edition of a published moment (#485). */
export type PunchlineCollectResult = {
  collectible: {
    id: string;
    momentId: string;
    dropId: string;
    editionNumber: number;
    editionSize: number;
    status: string;
    paymentRail: string;
    pricePaidCents: number;
    acquiredAt: string | null;
  };
  /** Released, or held until the withdrawal period ends (#1776). Absent on older responses. */
  delivery?: DeliveryState;
  /** True when this collect completed the drop's full set (#488 hook). */
  setCompleted: boolean;
  /** The granted set reward when this collect completed the set (#488). */
  unlock: {
    unlockId: string;
    unlockType: string;
    newlyGranted: boolean;
    reward: PunchlineUnlockReward | null;
  } | null;
  rightsSummary: string;
};

/** One owned collectible with its moment/drop/track context (#485/#487). */
export type PunchlineCollectibleItem = {
  id: string;
  /** `pending` while the delivery is held (#1776). */
  status?: string;
  delivery?: DeliveryState;
  editionNumber: number;
  editionSize: number;
  acquiredAt: string | null;
  paymentRail: string;
  pricePaidCents: number;
  moment: {
    id: string;
    title: string;
    lyricText: string;
    artworkUrl: string | null;
    startMs: number;
    endMs: number;
    clipAssetUri: string | null;
    rightsLabel: string;
    /** Punchline, Crescendo, Hook or Solo (#2522); older servers omit it. */
    momentKind?: string;
    sourceStemType?: string;
  };
  drop: {
    id: string;
    title: string | null;
    trackId: string;
    trackTitle: string | null;
    releaseId: string | null;
    artistId: string;
    artistName: string | null;
    /** Total moments in the drop — drives "you own N of M" set progress. */
    momentCount: number;
  };
};

/** x402 quote for a priced moment (#1462): amount, take breakdown, USDC asset. */
export type PunchlineMomentQuote = {
  momentId: string;
  resourceKind: "punchline_moment";
  priceCents: number;
  amountUsd: number;
  currency: string;
  displayPrice: string;
  breakdown: {
    feeBps: number;
    platformFee: { currency: string; amount: string; usd: number };
    netToSeller: { currency: string; amount: string; usd: number };
  };
  network: string;
  chainId: number;
  payTo: string;
  asset: {
    assetId: string;
    address: string;
    symbol: string;
    name: string;
    version: string;
    decimals: number;
  };
  amountUnits: string;
  editionSize: number;
  collected: number;
  editionsRemaining: number;
  collectEndpoint: string;
};

/** A suggested moment range (#1476 slice 3): a loud stretch or a lift. */
export type SuggestedMomentRange = {
  startMs: number;
  endMs: number;
  loudnessDb: number;
  liftDb: number;
  reason: "peak" | "lift";
};

/** Per-moment funnel metrics for one drop (#489). */
export type PunchlineDropMetrics = {
  dropId: string;
  views: number;
  previews: number;
  collectStarts: number;
  collected: number;
  totalEditions: number;
  /** collected / views, 0..1; null when there are no views yet. */
  conversion: number | null;
  setCompletions: number;
  moments: Array<{
    momentId: string;
    title: string;
    previews: number;
    collectStarts: number;
    collected: number;
    editionSize: number;
    soldOut: boolean;
  }>;
};

/** Who holds a drop's moments, for its artist (#3146). */
export type PunchlineDropHolders = {
  dropId: string;
  collectors: number;
  completeSets: number;
  moments: Array<{
    momentId: string;
    title: string;
    editionSize: number;
    holders: number;
    pending: number;
    freeClaims: number;
    paidCollects: number;
    /** Only fans who already show their collection on a public profile. */
    publicHolders: Array<{
      userId: string;
      displayName: string;
      avatarUrl: string | null;
      editionNumber: number;
    }>;
    privateHolders: number;
  }>;
};
