export const UPLOAD_RIGHTS_POLICY_VERSION = "2026-04-08.v1";

export const UPLOAD_RIGHTS_ROUTES = [
  "BLOCKED",
  "QUARANTINED_REVIEW",
  "LIMITED_MONITORING",
  "STANDARD_ESCROW",
  "TRUSTED_FAST_PATH",
] as const;

export type UploadRightsRoute = (typeof UPLOAD_RIGHTS_ROUTES)[number];

export const UPLOAD_RIGHTS_FLAGS = [
  "NEEDS_PROOF_OF_CONTROL",
  "NEEDS_HUMAN_REVIEW",
  "DISPUTE_ELIGIBLE",
  "MAJOR_CATALOG_RISK",
  "RESTRICT_MARKETPLACE",
  "RESTRICT_PAYOUTS",
  // #3011: held from public listening until every track's audio check passed.
  "AWAITING_AUDIO_CHECK",
] as const;

export type UploadRightsFlag = (typeof UPLOAD_RIGHTS_FLAGS)[number];

export type UploadRightsActionProfile = {
  publicVisible: boolean;
  streamingAllowed: boolean;
  stemGenerationAllowed: boolean;
  marketplaceAllowed: boolean;
  payoutRelease: "none" | "held" | "standard" | "trusted";
  escrowProfile: "max" | "strong" | "standard" | "trusted";
};

export const RIGHTS_UPLOADER_CLASSIFICATIONS = [
  "unverified_uploader",
  "verified_independent",
  "trusted_creator",
  "trusted_source_account",
] as const;

export type RightsUploaderClassification =
  (typeof RIGHTS_UPLOADER_CLASSIFICATIONS)[number];

export type UploadRightsDecision = {
  route: UploadRightsRoute;
  flags: UploadRightsFlag[];
  reason: string;
  policyVersion: string;
  sourceType: string;
  uploaderClassification: RightsUploaderClassification;
  actions: UploadRightsActionProfile;
};

export type UploadRightsEvaluationInput = {
  sourceType: string;
  trustedSourceTypes: string[];
  uploaderTier: string;
  hasMetadataConflict: boolean;
  hasQuarantinedContent: boolean;
  hasDmcaContent: boolean;
  /**
   * #3011: an uploader without platform trust whose audio has not passed the
   * check yet. Their release stays out of public listening until it has.
   */
  audioCheckPending?: boolean;
};

/** Reason recorded while a release waits for its audio check (#3011). */
export const AUDIO_CHECK_PENDING_REASON =
  "Waiting for the audio check: a release from an uploader who is not verified yet becomes public once its audio has been checked or a reviewer has approved it.";

/**
 * `PUBLIC_STREAMING_REQUIRES_CHECK` (default on): releases from uploaders
 * without platform trust stay out of public listening until their audio
 * check passed. `false` or `off` turns it off for local development.
 */
export function publicStreamingRequiresCheck(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = (env.PUBLIC_STREAMING_REQUIRES_CHECK ?? "").trim().toLowerCase();
  return value !== "false" && value !== "off";
}

export const UPLOAD_RIGHTS_ROUTE_ACTIONS: Record<
  UploadRightsRoute,
  UploadRightsActionProfile
> = {
  BLOCKED: {
    publicVisible: false,
    streamingAllowed: false,
    stemGenerationAllowed: false,
    marketplaceAllowed: false,
    payoutRelease: "none",
    escrowProfile: "max",
  },
  QUARANTINED_REVIEW: {
    publicVisible: false,
    streamingAllowed: false,
    stemGenerationAllowed: false,
    marketplaceAllowed: false,
    payoutRelease: "none",
    escrowProfile: "max",
  },
  LIMITED_MONITORING: {
    publicVisible: true,
    streamingAllowed: true,
    stemGenerationAllowed: true,
    marketplaceAllowed: false,
    payoutRelease: "held",
    escrowProfile: "strong",
  },
  STANDARD_ESCROW: {
    publicVisible: true,
    streamingAllowed: true,
    stemGenerationAllowed: true,
    marketplaceAllowed: true,
    payoutRelease: "standard",
    escrowProfile: "standard",
  },
  TRUSTED_FAST_PATH: {
    publicVisible: true,
    streamingAllowed: true,
    stemGenerationAllowed: true,
    marketplaceAllowed: true,
    payoutRelease: "trusted",
    escrowProfile: "trusted",
  },
};

const ROUTE_SEVERITY: Record<UploadRightsRoute, number> = {
  TRUSTED_FAST_PATH: 1,
  STANDARD_ESCROW: 2,
  LIMITED_MONITORING: 3,
  QUARANTINED_REVIEW: 4,
  BLOCKED: 5,
};

export function compareRouteSeverity(
  left: UploadRightsRoute,
  right: UploadRightsRoute,
): number {
  return ROUTE_SEVERITY[left] - ROUTE_SEVERITY[right];
}

export function getUploadRightsActions(
  route: UploadRightsRoute,
): UploadRightsActionProfile {
  return UPLOAD_RIGHTS_ROUTE_ACTIONS[route];
}

export function evaluateUploadRightsDecision(
  input: UploadRightsEvaluationInput,
): UploadRightsDecision {
  const normalizedSource = normalizeSourceType(input.sourceType);
  const tier = (input.uploaderTier || "new").toLowerCase();
  const trustedSourceType = input.trustedSourceTypes.includes(normalizedSource);
  const uploaderClassification = classifyUploader({
    trustedSourceType,
    uploaderTier: tier,
  });
  const flags = new Set<UploadRightsFlag>();
  let route: UploadRightsRoute;
  let reason: string;

  if (input.hasDmcaContent) {
    route = "BLOCKED";
    flags.add("NEEDS_HUMAN_REVIEW");
    flags.add("RESTRICT_MARKETPLACE");
    flags.add("RESTRICT_PAYOUTS");
    reason = "Content is blocked because a DMCA-removed track is attached to this release.";
  } else if (input.hasQuarantinedContent) {
    route = "QUARANTINED_REVIEW";
    flags.add("NEEDS_HUMAN_REVIEW");
    flags.add("DISPUTE_ELIGIBLE");
    flags.add("RESTRICT_MARKETPLACE");
    flags.add("RESTRICT_PAYOUTS");
    reason =
      "Content is quarantined because one or more tracks match suspicious or duplicate audio already in the catalog.";
  } else if (input.hasMetadataConflict) {
    route = "QUARANTINED_REVIEW";
    flags.add("NEEDS_HUMAN_REVIEW");
    flags.add("DISPUTE_ELIGIBLE");
    flags.add("MAJOR_CATALOG_RISK");
    flags.add("RESTRICT_MARKETPLACE");
    flags.add("RESTRICT_PAYOUTS");
    reason =
      "Upload metadata conflicts with an existing catalog release and requires manual rights review.";
  } else if (trustedSourceType) {
    route = "TRUSTED_FAST_PATH";
    reason =
      "Upload came from a trusted source and can follow the lowest-friction publication path.";
  } else if (tier === "verified" || tier === "trusted") {
    route = "STANDARD_ESCROW";
    reason =
      "Uploader has enough trust history to publish under the standard escrow path.";
  } else if (input.audioCheckPending) {
    route = "QUARANTINED_REVIEW";
    flags.add("AWAITING_AUDIO_CHECK");
    flags.add("NEEDS_PROOF_OF_CONTROL");
    flags.add("RESTRICT_MARKETPLACE");
    flags.add("RESTRICT_PAYOUTS");
    reason = AUDIO_CHECK_PENDING_REASON;
  } else {
    route = "LIMITED_MONITORING";
    flags.add("NEEDS_PROOF_OF_CONTROL");
    flags.add("RESTRICT_MARKETPLACE");
    flags.add("RESTRICT_PAYOUTS");
    reason =
      "Upload is allowed to proceed, but the uploader does not yet have enough trust for full publication rights.";
  }

  return {
    route,
    flags: Array.from(flags),
    reason,
    policyVersion: UPLOAD_RIGHTS_POLICY_VERSION,
    sourceType: normalizedSource,
    uploaderClassification,
    actions: getUploadRightsActions(route),
  };
}

export function classifyUploader(input: {
  trustedSourceType?: boolean;
  uploaderTier?: string | null;
}): RightsUploaderClassification {
  if (input.trustedSourceType) {
    return "trusted_source_account";
  }

  const tier = (input.uploaderTier || "new").toLowerCase();
  if (tier === "trusted") {
    return "trusted_creator";
  }
  if (tier === "verified") {
    return "verified_independent";
  }
  return "unverified_uploader";
}

export function normalizeSourceType(sourceType?: string | null): string {
  return (sourceType || "direct_upload").trim().toLowerCase() || "direct_upload";
}

export function parseTrustedSourceTypes(raw: string | undefined): string[] {
  return (raw || "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
    .map((value) => normalizeSourceType(value))
    .filter((value) => value !== "direct_upload");
}

export function dedupeFlags(
  ...flagSets: Array<ReadonlyArray<UploadRightsFlag | string> | null | undefined>
): UploadRightsFlag[] {
  const merged = new Set<UploadRightsFlag>();
  for (const entries of flagSets) {
    for (const entry of entries || []) {
      if (UPLOAD_RIGHTS_FLAGS.includes(entry as UploadRightsFlag)) {
        merged.add(entry as UploadRightsFlag);
      }
    }
  }
  return Array.from(merged);
}
