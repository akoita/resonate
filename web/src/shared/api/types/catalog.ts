import type { OFFICIAL_STEM_TYPES } from "../constants";

export type ReleaseArtworkUrlOptions = {
  ownerScoped?: boolean;
  artworkRevision?: number | null;
};

// ========== Catalog API ==========

export type AiDisclosureLevel = "undeclared" | "none" | "partly" | "all";

export type AiDisclosureFacet =
  | "vocals"
  | "instruments"
  | "composition_lyrics"
  | "production"
  | "post_production";

export type AiDisclosureSource =
  | "artist"
  | "resonate_native"
  | "remix_derived"
  | "catalog_attestation"
  | "migration";

/**
 * Listener-safe, DDEX-aligned description of AI involvement in a track.
 * `undeclared` represents missing legacy provenance and must not be interpreted
 * as a verified human-made declaration.
 */
export type AiDisclosure = {
  level: AiDisclosureLevel;
  containsAI?: "None" | "Partly" | "All" | null;
  facets: AiDisclosureFacet[];
  source?: AiDisclosureSource | null;
  schemaVersion?: string | null;
  declaredAt?: string | null;
  label?: string;
};

export type AiDisclosureValidationIssue =
  | "declaration_required"
  | "facets_required"
  | "facets_not_allowed";

/**
 * Why a track entry can or cannot be streamed right now (#1793).
 *
 * `withdrawn` is the artist's own decision to stop new streams; it never
 * reaches something a listener already bought. `unavailable` covers everything
 * else (a device-only file, a track that left the catalog).
 */
export type TrackUnavailableReason =
  /** The catalog track (or its release) no longer exists. */
  | "removed"
  /** Taken down after a rights complaint. */
  | "rights_removed"
  /** Held pending review. */
  | "under_review"
  /** The release's rights route does not permit public streaming. */
  | "restricted"
  /** Not in a publishable state (still processing, failed…). */
  | "not_published"
  /** A device-local entry: nothing in the catalog backs it. */
  | "local_file";

export type TrackAvailability =
  | { state: "available" }
  | { state: "withdrawn"; reason: string | null; withdrawnAt: string | null }
  /** `reason` is a machine code — never show it to a person unmapped. */
  | { state: "unavailable"; reason: TrackUnavailableReason | (string & {}) };

export type Release = {
  id: string;
  artistId: string;
  title: string;
  /** Processing/publication state. `withdrawn` is the artist's own pause (#1793). */
  status: string;
  /** When the artist withdrew the release from streaming (#1793). */
  withdrawnAt?: string | null;
  /** Optional note the artist gave when withdrawing (#1793). */
  withdrawalReason?: string | null;
  /**
   * Set when the platform holds a published remix because its original stopped
   * being remixable (#2601): source_consent_revoked, source_withdrawn,
   * source_under_review or source_removed. The owner can't restore it.
   */
  sourceHoldReason?: string | null;
  processingError?: string | null;
  type: string; // SINGLE, EP, ALBUM
  primaryArtist?: string | null;
  featuredArtists?: string | null;
  genre?: string | null;
  moods?: string[];
  label?: string | null;
  releaseDate?: string | null;
  explicit: boolean;
  createdAt: string;
  artworkUrl?: string | null;
  artworkMimeType?: string | null;
  artworkRevision?: number | null;
  rightsRoute?: string | null;
  rightsFlags?: string[] | null;
  rightsReason?: string | null;
  rightsPolicyVersion?: string | null;
  rightsSourceType?: string | null;
  rightsEvaluatedAt?: string | null;
  /** Derived summary across the release's tracks. */
  aiDisclosure?: AiDisclosure | null;
  tracks?: Track[];
  artist?: {
    id: string;
    displayName: string;
    userId?: string | null;
    payoutAddress?: string | null;
    /** #2666: "disabled" when the artist chose not to offer stems as collectibles. */
    stemListing?: "allowed" | "disabled";
    /** #3163: "restricted" when only approved accounts see this artist's music. */
    catalogVisibility?: "public" | "restricted";
  };
  /** #3163: an operator opened this release to everyone, whatever the artist's visibility. */
  openToEveryone?: boolean;
  artistCredits?: ReleaseArtistCredit[];
  /** Present for `type === "remix"` releases published from the studio (#1196). */
  remix?: RemixReleaseProvenance | null;
};

export type AudioReplacementStatus =
  | "processing"
  | "separating"
  | "encrypting"
  | "storing"
  | "complete"
  | "failed";

/** Source attribution + AI provenance for a published remix release (#1196). */
export type RemixReleaseProvenance = {
  attribution: string;
  sourceTrackId: string | null;
  sourceReleaseId: string | null;
  sourceTrackTitle: string | null;
  sourceArtistName: string | null;
  grounding:
    | "stem_audio"
    | "stem_plus_ai"
    | "audio_conditioned"
    | "feature_conditioned"
    | "prompt_only"
    | string
    | null;
  aiGenerated: boolean;
  remixProjectId: string | null;
  /**
   * Mashups (#2560): both sources, the leading track first, so the release
   * page credits and links both artists. Absent for a single-source remix.
   */
  sources?: RemixReleaseSource[];
};

/** One source of a published mashup (#2560). */
export type RemixReleaseSource = {
  role: "lead" | "secondary";
  trackId: string;
  releaseId: string | null;
  trackTitle: string | null;
  artistName: string | null;
};

export type ReleaseArtistCredit = {
  id: string;
  releaseId: string;
  artistId: string;
  role: string;
  displayName: string;
  identityStatus?: "selected" | "created" | "inferred" | "ambiguous" | "reviewed";
  sortOrder: number;
  artist?: {
    id: string;
    displayName: string;
    profileType?: string | null;
    claimStatus?: string | null;
    imageUrl?: string | null;
    summary?: string | null;
  };
};

/**
 * Tags Resonate generated for a track (#2240), from its details and its measured
 * sound. Only the owner-scoped release route returns them. `source: "artist"`
 * marks tags the release team corrected (#2292); the bands stay measured.
 */
export type TrackDescriptor = {
  families: string[];
  familyLabels: string[];
  subGenres: string[];
  tempoBand: "slow" | "mid" | "fast" | null;
  energyBand: "low" | "medium" | "high" | null;
  vocal: "vocal" | "instrumental" | null;
  source: "deterministic" | "model" | "artist";
};

export type Track = {
  id: string;
  releaseId: string;
  title: string;
  position: number;
  explicit: boolean;
  artist?: string | null;
  createdAt: string;
  artworkMimeType?: string | null;
  processingStatus?: "pending" | "separating" | "encrypting" | "storing" | "complete" | "failed";
  processingError?: string | null;
  activeAudioRevision?: string | null;
  pendingAudioRevision?: string | null;
  audioReplacementStatus?: AudioReplacementStatus | null;
  audioReplacementError?: string | null;
  contentStatus?: string | null;
  rightsRoute?: string | null;
  rightsFlags?: string[] | null;
  rightsReason?: string | null;
  rightsPolicyVersion?: string | null;
  rightsEvaluatedAt?: string | null;
  aiDisclosure?: AiDisclosure | null;
  /** Owner-scoped release route only (#2240). */
  descriptor?: TrackDescriptor | null;
  /** Owner-scoped release route only (#2794): the artist's note and its status. */
  artistNote?: TrackArtistNote | null;
  /** Owner-scoped release route only (#2795): the artist's recorded intro and its status. */
  artistIntro?: TrackArtistIntro | null;
  /** Public track route (#2796): the length of the artist's active intro, or null when there is none. */
  introDurationMs?: number | null;
  stems?: Array<{
    id: string;
    trackId: string;
    type: string;
    uri: string;
    ipnftId?: string | null;
    title?: string | null;
    artist?: string | null;
    artworkUrl?: string | null;
    durationSeconds?: number | null;
    isEncrypted?: boolean;
    encryptionMetadata?: string | null;
    /** `official` (lossless, from the artist) or `separated` (AI); null on full-mix rows (#1976). */
    source?: "official" | "separated" | null;
    separationModel?: string | null;
    mimeType?: string | null;
  }>;
  release?: Release;
};

export type UploadLimitKey = "releasesPerDay" | "tracksPerDay" | "releasesTotal" | "tracksTotal";

/** Upload limits for accounts that are not yet verified (#2659). */
export type UploadAllowance = {
  artistId: string | null;
  /** False for verified artists and accounts whose limits were lifted. */
  limited: boolean;
  liftedAt?: string | null;
  /** Null where a limit is turned off. */
  limits: Record<UploadLimitKey, number | null>;
  used?: Record<UploadLimitKey, number>;
  remaining?: Record<UploadLimitKey, number | null>;
};

export type PlayerTrackActionKey =
  | "save"
  | "add_to_playlist"
  | "inspect_stems"
  | "buy_license"
  | "remix"
  | "artist_room"
  | "shows_campaign"
  | "collect_drop";

export type PlayerTrackActionStatus = "available" | "disabled" | "planned";

export type PlayerTrackAction = {
  key: PlayerTrackActionKey;
  label: string;
  status: PlayerTrackActionStatus;
  href?: string;
  reason?: string;
  metadata?: Record<string, string | number | boolean | string[] | null>;
};

/** Where a fact about a track comes from (#2771). Every fact names one. */
export type TrackAboutSource =
  | "credits"
  | "release"
  | "measurement"
  | "artist_profile"
  | "artist_note"
  | "artist_intro"
  | "artist_declaration"
  | "pick_note"
  | "shows";

/** An artist's note on one track (#2794), as the people who manage it see it. */
export interface TrackArtistNote {
  text: string;
  /** "removed" after an operator took it down from a report. */
  status: "active" | "removed";
  updatedAt: string;
}

/** An artist's recorded intro on one track (#2795), as the people who manage it see it. */
export interface TrackArtistIntro {
  status: "active" | "removed";
  durationMs: number;
  updatedAt: string;
}

/** One grounded fact; `value` is null when it is not known yet, never a guess. */
export type TrackAboutFact<T> = { value: T | null; source: TrackAboutSource };

export type TrackAboutArtist = { name: string; artistId: string | null; role: "primary" | "featured" };

/** "About this track" (#2771): only Resonate's own data, each fact with its source. */
export type TrackAbout = {
  trackId: string;
  title: TrackAboutFact<string>;
  artists: TrackAboutFact<TrackAboutArtist[]>;
  release: TrackAboutFact<{ id: string; title: string }>;
  year: TrackAboutFact<number>;
  label: TrackAboutFact<string>;
  genre: TrackAboutFact<string>;
  tempoBpm: TrackAboutFact<number>;
  key: TrackAboutFact<string>;
  energy: TrackAboutFact<"low" | "medium" | "high">;
  aiDisclosure: TrackAboutFact<"NONE" | "PARTLY" | "ALL" | "UNDECLARED">;
  artistNote: TrackAboutFact<{ artistId: string; name: string; text: string }>;
  /** The artist's own note about this track (#2794). Older responses may lack it. */
  trackNote?: TrackAboutFact<{ name: string; text: string }>;
  /** An intro the artist recorded in their own voice (#2795). Older responses may lack it. */
  intro?: TrackAboutFact<{ name: string; durationMs: number }>;
  pick: TrackAboutFact<{ reasons: string[]; curatedBy: "llm" | "rules" }>;
  show: TrackAboutFact<{ id: string; slug: string; title: string; city: string; country: string }>;
};

/** "Ask the DJ" (#2773): what the DJ took a sentence to mean. */
export type AskDjIntent = "start" | "steer" | "ask" | "playlist" | "remember" | "unclear";
export type AskDjTopic =
  | "about" | "who" | "release" | "year" | "genre" | "label" | "tempo" | "key" | "energy" | "ai" | "why" | "show";

/** One sentence of an answer, with the source of its fact (null: a plain DJ note). */
export type AskDjAnswerLine = { text: string; source: TrackAboutSource | null };

export type AskDjRouteOutcome = "rules" | "off" | "model" | "cache" | "limit" | "fallback";

export type AskDjResponse = {
  intent: AskDjIntent;
  topics: AskDjTopic[];
  routedBy: "rules" | "model";
  /** #2776: how the route was reached (model off, budget spent, fallback…), for the quality dashboard. */
  routeOutcome?: AskDjRouteOutcome;
  /** #2776, only for `ask`: every line cites its source or states no fact. */
  grounded?: boolean;
  /** Only for `ask`: written from the track's grounded facts, never by a model. */
  answer?: AskDjAnswerLine[];
  trackId?: string | null;
};

export type PlayerTrackActionsResponse = {
  track: {
    id: string;
    title: string;
    releaseId: string;
    releaseTitle: string;
    artistId: string;
    artistName: string | null;
    genre: string | null;
    moods: string[];
  };
  recommendation?: {
    summary: string;
    reasons: string[];
  };
  library: {
    saved: boolean;
    libraryTrackId: string | null;
  } | null;
  actions: PlayerTrackAction[];
};

export type OfficialStemUploadResponse = {
  releaseId: string;
  trackId: string;
  stems: Array<{ id: string; type: string; source: "official"; mimeType: string; durationSeconds: number }>;
  /** Earlier official stems of the supplied types that this package replaced. */
  replaced: number;
  /** True when the package supplies every part the track is sold with (#2379); then its sum was checked too. */
  complete?: boolean;
  /** Stem types of the earlier official package that this one left on sale. */
  kept?: string[];
  /**
   * True when the release still waits for its audio check: the parts are kept
   * and go on the release by themselves once the check has passed.
   */
  held?: boolean;
};

export type OfficialStemWithdrawResponse = {
  releaseId: string;
  trackId: string;
  stemType: string;
  /** The stem rows taken off sale; they stay as history. */
  withdrawnStemIds: string[];
  /** Official stem types of the track still on sale. */
  remaining: string[];
};

/** The tags an artist can correct a track's genre tags from (#2292). */
export type TrackDescriptorVocabulary = {
  families: Array<{ id: string; label: string }>;
  subGenres: string[];
};

/** What the withdraw/restore routes answer with (#1793). */
export type ReleaseWithdrawalState = {
  releaseId: string;
  title: string;
  status: string;
  /** Where restore will put it back; null once restored. */
  statusBeforeWithdrawal: string | null;
  withdrawnAt: string | null;
  withdrawalReason: string | null;
  /** Set while the platform holds a published remix because of its original (#2601). */
  sourceHoldReason?: string | null;
  /** True when the release was already in the requested state (no-op call). */
  alreadyInState: boolean;
};

export type OfficialStemType = (typeof OFFICIAL_STEM_TYPES)[number];
