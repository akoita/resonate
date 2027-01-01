import type { RemixBeatRecipe } from "../../remix/remixBeat";
import type { RemixFxRecipe } from "../../remix/remixFx";
import type { RemixMashup } from "../../remix/remixMashup";
import type { RemixPartRole, RemixParts } from "../../remix/remixParts";
import type { RemixStructure, RemixStructureSegment } from "../../remix/remixStructure";

// ---------------------------------------------------------------------------
// Stem-Aware Generation — #336 subset
// ---------------------------------------------------------------------------

export type StemAnalysisResult = {
  trackId: string;
  trackTitle: string;
  releaseGenre?: string;
  presentTypes: string[];
  missingTypes: string[];
  suggestedPrompt: string;
  negativePrompt: string;
};

// ---------------------------------------------------------------------------
// Remix Studio (#891): eligibility + remix projects
// ---------------------------------------------------------------------------

export type RemixDenialReason = {
  code: string;
  message: string;
  /** Mashups (#2558): the source whose rights block, on a two-source project. */
  sourceTrackId?: string;
  sourceRole?: "lead" | "secondary";
};

/**
 * Attribution the studio must display for the active generation provider
 * (#1342). Non-null only while the self-hosted Stable Audio 3 (audio-conditioned)
 * provider is active — the Stability AI Community License §IV(a) "Powered by
 * Stability AI" obligation. The server is the single source of truth, so the
 * client shows the badge iff this field is present.
 */
export type RemixGenerationAttribution = {
  poweredBy: string;
  model: string;
  licenseName: string;
  licenseUrl: string;
};

export type RemixEligibilityResponse = {
  allowed: boolean;
  requiredLicense: "remix" | null;
  allowedActions: Array<"private_draft" | "publish_resonate" | "export">;
  reasons: RemixDenialReason[];
  /** Caller owns the source artist profile — license satisfied by ownership (#1174). */
  creatorOwner?: boolean;
  policyVersion: string;
  source: {
    trackId: string;
    rightsRoute: string | null;
    contentStatus: string;
  };
  stems: Array<{
    stemId: string;
    remixable: boolean | null;
    licensed: boolean;
  }>;
  /** Provider attribution to display in the studio, or null/absent when none. */
  generationAttribution?: RemixGenerationAttribution | null;
  /** Mashups (#2558): each source's own decision, the leading track first. */
  sources?: Array<{
    trackId: string;
    role: "lead" | "secondary";
    allowed: boolean;
    allowedActions: Array<"private_draft" | "publish_resonate" | "export">;
  }>;
  /**
   * #2666/#2682: narrowing of an allowed remix. `artist_approval_required`
   * means the source artist approves each version before it is shared.
   */
  limits?: Array<{ code: "artist_approval_required"; message: string }>;
};

export type RemixApprovalStatus = "pending" | "approved" | "declined";

/** One source artist's answer on one remix version (#2682). */
export type RemixApproval = {
  id: string;
  remixProjectId: string;
  versionKey: string;
  status: RemixApprovalStatus;
  message: string | null;
  reason: string | null;
  createdAt: string;
  decidedAt: string | null;
  sourceArtist: { id: string; displayName: string };
};

/** The creator's view of a remix's approval (#2682). */
export type RemixProjectApprovalState = {
  requiredArtists: Array<{ id: string; displayName: string }>;
  currentVersionKey: string | null;
  current: RemixApproval[];
  approved: boolean;
};

/** A request on the artist's approvals page (#2682). */
export type IncomingRemixApproval = RemixApproval & {
  remixTitle: string;
  sourceTrack: { id: string; title: string };
  creatorName: string;
  versionAvailable: boolean;
};

export type RemixProjectStem = {
  stemId: string;
  type: string;
  title: string | null;
  /** Worker-measured musical features (#1184): tempo, key, beats, energy. */
  audioFeatures?: {
    schemaVersion?: string;
    tempoBpm?: number | null;
    tempoConfidence?: number | null;
    beatCount?: number | null;
    firstBeatSec?: number | null;
    key?: { tonic: string; mode: "major" | "minor"; confidence: number | null } | null;
    energyRms?: number | null;
    onsetDensity?: number | null;
    durationSeconds?: number | null;
    sampleRate?: number | null;
  } | null;
  role: string | null;
  gainDb: number | null;
  muted: boolean;
  arrangement: unknown;
  /** Mashups (#2558): the track this stem comes from (A or B). */
  sourceTrackId?: string;
};

export type RemixProjectSource = {
  trackId: string;
  trackTitle: string;
  releaseId: string;
  releaseTitle: string;
  artistName: string | null;
  rightsRoute: string | null;
  contentStatus: string;
};

export type RemixSectionInterval = { startSec: number; endSec: number };

/**
 * The project's section grid (#1314), derived server-side from measured stem
 * features so the studio, PATCH validation, and the render worker share one
 * derivation. Null when nothing is measured or the track is too short.
 */
export type RemixSectionGrid = {
  kind: "bars" | "time";
  sections: RemixSectionInterval[];
  sectionSeconds: number;
  durationSeconds: number;
  /** The artist's corrected tempo when set (#2539), else the measured one. */
  bpm: number | null;
  /** First downbeat the bars anchor to (corrected or measured). */
  firstBeatSec?: number | null;
  /** True when the artist's grid correction drives this grid (#2539). */
  overridden?: boolean;
  /** What analysis measured, for display and reset. */
  measured?: { bpm: number | null; firstBeatSec: number | null };
};

/** Grid correction (#2539): the artist's tempo and first downbeat. */
export type RemixGridOverride = {
  schemaVersion: "remix-grid-override/v1";
  tempoBpm: number;
  firstBeatSec: number;
};

export type RemixProjectMode = "stem_mix" | "variation" | "extension";

export type RemixGenerationStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed";

export type RemixGenerationGrounding =
  | "stem_audio"
  | "stem_plus_ai"
  | "audio_conditioned"
  | "feature_conditioned"
  | "prompt_only";

export type RemixGeneratedLayerMetadata = {
  kind?: "generated_layer" | string;
  provider?: string;
  jobId?: string;
  prompt?: string | null;
  constraints?: Record<string, unknown>;
  output?: {
    outputUri?: string | null;
    mimeType?: string | null;
    synthIdPresent?: boolean | null;
    seed?: number | null;
    sampleRate?: number | null;
  } | null;
};

export type RemixRenderMetadata = {
  schemaVersion: string;
  targetLufs: number;
  loudnessRangeLufs: number;
  truePeakDbtp: number;
  outputCodec: "mp3" | string;
  outputMimeType: "audio/mpeg" | string;
  outputBitrateKbps: number;
  outputSampleRateHz: number;
  outputChannels: number;
  inputCount: number;
  activeStemCount: number;
  /**
   * Parts the studio added on top of the stems: "beat" (#1902, synthesized,
   * neither AI nor source audio) and "ai_part" (#1901, generated audio).
   */
  addedParts?: string[];
  /** AI parts mixed into the render (#1901): the take lineage. */
  parts?: RemixRenderedPart[];
  /** Saved parts left out of the render, with a reason (#1901). */
  partsSkipped?: Array<{
    partId: string;
    takeId: string;
    reason: "take_missing" | "take_not_ready" | string;
  }>;
  partsDspVersion?: string;
  /**
   * Whether the render carries the inaudible Resonate mark (#2573). The
   * token itself is never sent to the browser.
   */
  watermark?:
    | { status: "embedded"; stemsEmbedded?: number; stemsFailed?: number }
    | { status: "none"; reason?: string };
};

/** One AI part mixed into a render (#1901). */
export type RemixRenderedPart = {
  partId: string;
  role: string;
  takeId: string;
  provider: string | null;
  model: string | null;
  promptVersion: string;
  conformVersion: string | null;
  bars: number;
  gainDb: number;
};

export type RemixPartTakeStatus = "pending" | "processing" | "completed" | "failed";

/** Targeted per-stem AI operation (#1316); variation mode only. */
export type RemixStemTransform = {
  kind: "replace_stem" | "add_layer";
  /** Required for replace_stem: the project stem being replaced. */
  stemId?: string;
  /** Catalog label ("drums") recorded by the backend for honest display. */
  stemLabel?: string;
};

/** An archived draft version kept when a project regenerates (#1320). */
export type RemixPreviousDraft = {
  /** The archived generation's job id — the draft-audio version key. */
  jobId: string;
  provider: string | null;
  mode: string | null;
  grounding: string | null;
  stemTransform: RemixStemTransform | null;
  estimatedCostUsd: number | null;
  completedAt: string | null;
  output: { outputUri: string; mimeType: string | null };
};

/** Why a draft has no stems to export (#2550). */
export type RemixStemsExportReason = "no_draft" | "no_stems";

export type RemixGenerationMetadata = {
  status?: RemixGenerationStatus;
  mode?: RemixProjectMode | string;
  /** Honest provenance (#1181): what of the source audio shaped this draft. */
  grounding?: RemixGenerationGrounding | string;
  /** #1209: generated additive layers mixed over the source stem backbone. */
  generatedLayers?: RemixGeneratedLayerMetadata[];
  /** #1209: saved stem arrangement used as the final source-audio backbone. */
  sourceArrangement?: Array<{ stemId: string; gainDb?: number | null; muted?: boolean }>;
  /** #1210: versioned final-render settings for reproducibility/audit. */
  renderMetadata?: RemixRenderMetadata;
  /** Measured tempo/key hints applied to the prompt (#1182 slice 3). */
  sourceFeatureHints?: { bpm?: number; key?: string };
  /** Targeted per-stem operation this draft was generated with (#1316). */
  stemTransform?: RemixStemTransform;
  /** #2550: this render was asked to also render stems. */
  renderStems?: boolean;
  /** #2550: the stems stored with the draft (`resonate-stems/v1`). */
  stems?: {
    schemaVersion: string;
    files: Array<{ name: string; kind: string; label: string; bytes: number }>;
  };
  /** #2550: why the stems asked for were not rendered. */
  stemsSkipped?: "pro_required" | "export_not_allowed";
  /** Archived versions from earlier generations, newest first (#1320). */
  previousDrafts?: RemixPreviousDraft[];
  stemIds?: string[];
  constraints?: Record<string, unknown>;
  estimatedCostUsd?: number | null;
  policyVersion?: string;
  voiceLikenessAllowed?: false;
  output?: {
    outputUri: string | null;
    mimeType?: string | null;
    synthIdPresent?: boolean | null;
    seed?: number | null;
    sampleRate?: number | null;
    /** The mark on a draft a model returned whole (#2602). Never the token. */
    watermark?: RemixRenderMetadata["watermark"];
  } | null;
  requestedAt?: string;
  processingStartedAt?: string;
  completedAt?: string | null;
  failedAt?: string | null;
  retryOfJobId?: string | null;
  providerJobId?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  retryable?: boolean | null;
};

/**
 * A source-track stem NOT yet in the remix session (#1312), with the state the
 * studio needs to render the "Also on this track" panel: addable, license
 * required (routes to /stem/[tokenId]), or honestly blocked.
 */
export type RemixProjectAvailableStem = {
  stemId: string;
  type: string;
  title: string | null;
  /** Minted token id (stringified BigInt) for the /stem/[tokenId] license page; null when unminted. */
  tokenId: string | null;
  remixable: boolean | null;
  licensed: boolean;
  addable: boolean;
  /** Mashups (#2558): the track this stem comes from (A or B). */
  sourceTrackId?: string;
};

/** One entitlement decision (#1903), e.g. Remix Studio Pro mode. */
export type RemixEntitlementDecision = {
  allowed: boolean;
  reason: string;
  policyVersion: string;
};

export type RemixProjectEntitlements = {
  pro?: RemixEntitlementDecision;
};

/** Studio AI target (#1882): whole track, a new layer, or a stem replacement. */
export type RemixAiTargetKind = "whole" | "add_layer" | "replace_stem";

export type RemixAiTarget = {
  kind: RemixAiTargetKind;
  stemId: string | null;
};

/**
 * Sell-eligibility for the remix master stem (#1413). Server-computed: mirrors
 * the `export` action gate (all source stems commercial-licensed, or
 * creator-owner). `reason`/`reasonCode` are only meaningful when !sellable.
 * Absent/null for unpublished projects.
 */
export type RemixCommerce = {
  sellable: boolean;
  reasonCode: string | null;
  reason: string | null;
  publishedReleaseId: string | null;
  masterStemId: string | null;
};

/** One automation point (#2541): a whole bar of the timeline and its value (dB, or the filter knob −1..1). */
export type RemixAutomationPoint = { bar: number; value: number };

/** One stem's lanes (#2541); an absent lane leaves the stem as it is. */
export type RemixStemAutomation = {
  level?: RemixAutomationPoint[];
  filter?: RemixAutomationPoint[];
};

/** Automation lanes `remix-automation/v1` (#2541), by source stem id. */
export type RemixAutomation = {
  schemaVersion: "remix-automation/v1";
  stems: Record<string, RemixStemAutomation>;
};

/** One cue loop (#2540): whole bars of the timeline, played `repeats` more times in the DJ version. */
export type RemixCueLoop = { startBar: number; bars: number; repeats: number };

/** Cue and loop points `remix-cues/v1` (#2540). */
export type RemixCues = {
  schemaVersion: "remix-cues/v1";
  intro: RemixCueLoop | null;
  outro: RemixCueLoop | null;
};

export type RemixDjExportReason =
  | "no_draft"
  | "no_cues"
  | "no_draft_grid"
  | "cues_outside_draft";

/** A track the owner can pair with a draft as the second source (#2560). */
export type RemixMashupCandidate = {
  trackId: string;
  trackTitle: string;
  artistName: string | null;
  releaseId: string;
  releaseTitle: string;
  tempoBpm: number | null;
  key: { tonic: string; mode: "major" | "minor" } | null;
  allowedActions: Array<"private_draft" | "publish_resonate" | "export">;
  current: boolean;
};

export type RemixGenerationError = {
  code:
    | "provider_disabled"
    | "invalid_input"
    | "provider_rejected"
    | "provider_unavailable";
  message: string;
  retryable: boolean;
};

// ============ Remix mark check (#2575) ============

export type RemixWatermarkDetectionStatus = "pending" | "processing" | "matched" | "no_match" | "failed";

export type RemixWatermarkStemLicense = {
  stemId: string;
  basis: "owner" | "commercial" | "remix" | "none";
  stemPurchaseIds: string[];
  x402SettlementIds: string[];
};

export type RemixWatermarkDetection = {
  id: string;
  status: RemixWatermarkDetectionStatus;
  clipSha256: string;
  clipBytes: number;
  candidatesDecoded: number;
  failureCode: "decode_failed" | "detector_failed" | "search_timeout" | "interrupted" | null;
  createdAt: string;
  completedAt: string | null;
  evidenceId: string | null;
  caveat: string;
  match: {
    keyId: string | null;
    keySlot: "active" | "retired" | null;
    stage: "plain" | "speed" | "inverse" | null;
    /** #2614: the change undone before the decode that matched (inverse stage). Semitones or percent. */
    shift?: { kind: "pitch" | "tempo"; amount: number } | null;
    decodeError: number | null;
    syncQuality: number | null;
    occurrences: number | null;
    render: {
      id: string;
      remixProjectId: string;
      generationJobId: string;
      renderJobId: string;
      ownerUserId: string;
      sourceTrackId: string;
      secondarySourceTrackId: string | null;
      stemIds: string[];
      stemLicenses: RemixWatermarkStemLicense[];
      renderedStemIndexes: number[];
      policyVersion: string;
      scheme: string;
      schemeVersion: string;
      renderedAt: string;
    };
  } | null;
};

export type RemixWatermarkDetectionList = {
  configured: boolean;
  keyIds: string[];
  maxClipBytes: number;
  detections: RemixWatermarkDetection[];
};

export type RemixWatermarkEvidenceSubjectType = "dispute" | "release" | "track";

/**
 * One generated AI part take (#1901): a conformed FLAC of exactly `bars`
 * bars at the song's tempo. Audio streams through the owner-only
 * `fetchRemixPartTakeAudio`; every take is AI-generated.
 */
export type RemixPartTake = {
  id: string;
  batchId: string;
  role: RemixPartRole | string;
  bars: number;
  style: string | null;
  seed: number;
  status: RemixPartTakeStatus | string;
  promptVersion: string;
  provider: string | null;
  model: string | null;
  grounding: string;
  aiGenerated: true;
  costCents: number;
  mimeType: string | null;
  durationSec: number | null;
  conform: Record<string, unknown> | null;
  errorCode: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
};

export type RemixProject = {
  id: string;
  creatorUserId: string;
  sourceTrackId: string;
  title: string;
  status: string;
  mode: string;
  licenseType: string;
  licenseId: string | null;
  prompt: string | null;
  generationProvider: string | null;
  generationJobId: string | null;
  generationMetadata: RemixGenerationMetadata | null;
  attribution: string | null;
  exportPolicy: unknown;
  policyVersion: string;
  /** Set once the draft is published as a catalog remix release (#1196). */
  publishedReleaseId: string | null;
  /** Sell-eligibility for the remix master stem (#1413); null/absent when unpublished. */
  commerce?: RemixCommerce | null;
  createdAt: string;
  updatedAt: string;
  source: RemixProjectSource;
  /** Mashups (#2558, Pro): the second source track B; null = one source. */
  secondarySource?: RemixProjectSource | null;
  /** Mashup recipe `remix-mashup/v1` (#2558): how B is conformed to A. */
  mashup?: RemixMashup | null;
  stems: RemixProjectStem[];
  /** Present on draft-project reads only (#1312). */
  availableStems?: RemixProjectAvailableStem[];
  /** Derived section grid (#1314); null when the source has no measured duration. */
  sectionGrid?: RemixSectionGrid | null;
  eligibility?: RemixEligibilityResponse;
  /** Saved Studio AI intent (#1882); null/absent = whole track. */
  aiTarget?: RemixAiTarget | null;
  /**
   * Effects recipe `remix-fx/v4` (#1897, #1898, #1903; stored v1–v3 read as
   * v4); null/absent = untouched.
   */
  effects?: RemixFxRecipe | null;
  /**
   * Server-decided entitlements (#1903): `pro` offers the studio's Pro mode
   * (free for everyone for now). Absent = not offered.
   */
  entitlements?: RemixProjectEntitlements;
  /** Structure recipe `remix-structure/v1`, or v2 with build-ups (#1899, #1908); null/absent = original order. */
  structure?: RemixStructure | null;
  /**
   * Server-derived output timeline segments (#1899): the grid's sections in
   * order without a structure; null/absent without a section grid. See
   * `timelineFromSegments` for duration and master fades.
   */
  timeline?: RemixStructureSegment[] | null;
  /** Beat recipe `remix-beat/v1` (#1902); null/absent = no beat. */
  beat?: RemixBeatRecipe | null;
  /**
   * AI part lanes `remix-parts/v1` (#1901), read tolerantly by the server
   * (a part whose take is not a completed take of this project is dropped);
   * null/absent = no parts.
   */
  parts?: RemixParts | null;
  /** Generated AI part takes (#1901), newest first (at most 24). */
  partTakes?: RemixPartTake[];
  /** Cue and loop points `remix-cues/v1` (#2540, Pro); null = none. */
  cues?: RemixCues | null;
  /**
   * Whether the current draft can be exported as a DJ extended version
   * (#2540); `reason` says why not.
   */
  djExport?: { available: boolean; reason: RemixDjExportReason | null };
  /** Whether the current draft has stems to export (#2550). */
  stemsExport?: { available: boolean; reason: RemixStemsExportReason | null };
  /** Per-stem automation lanes `remix-automation/v1` (#2541, Pro); null = none. */
  automation?: RemixAutomation | null;
};

/** Shape returned by POST /remix/projects/:id/publish (#1196). */
export type RemixPublishResult = RemixProject & {
  publishedRelease: { releaseId: string; trackId: string };
};

export type RemixProjectPatch = {
  title?: string;
  prompt?: string | null;
  status?: string;
  mode?: string;
  stems?: Array<{
    stemId: string;
    role?: string | null;
    gainDb?: number | null;
    muted?: boolean;
    arrangement?: unknown;
  }>;
  /** Eligibility-checked stem additions to the session (#1312). */
  addStemIds?: string[];
  /** Saved Studio AI intent (#1882); null (or kind "whole") clears it. */
  aiTarget?: { kind: RemixAiTargetKind; stemId?: string | null } | null;
  /**
   * Effects recipe `remix-fx/v4` (#1897, #1898, #1903; v1–v3 accepted); null
   * clears it. Setting a Pro field (EQ, pan, punch) needs the `pro` entitlement.
   */
  effects?: RemixFxRecipe | null;
  /**
   * Structure recipe `remix-structure/v1`, or v2 with build-ups (#1899, #1908); null = original order.
   * Send the remapped per-block stem masks in the same PATCH.
   */
  structure?: RemixStructure | null;
  /**
   * Beat recipe `remix-beat/v1` (#1902), always the whole normalized
   * recipe; null removes the beat.
   */
  beat?: RemixBeatRecipe | null;
  /**
   * AI part lanes `remix-parts/v1` (#1901), the whole normalized recipe;
   * every takeId must be a completed take of this project with the part's
   * role. null (or no parts) removes every part.
   */
  parts?: RemixParts | null;
  /**
   * Grid correction `remix-grid-override/v1` (#2539, Pro): the artist's
   * tempo and first downbeat; null returns to the measured grid.
   */
  gridOverride?: RemixGridOverride | null;
  /** Cue and loop points `remix-cues/v1` (#2540, Pro); null clears them. */
  cues?: RemixCues | null;
  /** Automation lanes `remix-automation/v1` (#2541, Pro), the whole recipe; null clears them. */
  automation?: RemixAutomation | null;
  /**
   * Mashups (#2558, Pro): the second source track; null removes it, with
   * its stems and recipe. Must differ from the first track.
   */
  secondarySourceTrackId?: string | null;
  /** Mashup recipe `remix-mashup/v1` (#2558, Pro); null clears it. */
  mashup?: RemixMashup | null;
};

/** Shape returned by POST /remix/projects/:id/parts/generate (#1901). */
export type RemixPartsGenerateResult = {
  batchId: string;
  /** takes × the canonical per-30 s generation price, in cents. */
  quoteCents: number;
  perTakeCents: number;
  takes: RemixPartTake[];
};
