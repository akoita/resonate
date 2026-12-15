import type { UploadRightsRoute } from "../rights/upload-rights-policy";
import { REMIX_ELIGIBLE_ROUTES } from "./remix-eligibility.policy";

export const LYRIA4_PILOT_POLICY_VERSION = "2026-12-15.v1";

export const LYRIA4_PILOT_PROVIDER = "lyria-4" as const;
export const LYRIA4_PILOT_OPERATION = "accompaniment_edit" as const;

export const LYRIA4_PILOT_STAGES = [
  "enqueue",
  "dispatch",
  "completion",
  "audition",
  "subsequent_edit",
] as const;

export type Lyria4PilotStage = (typeof LYRIA4_PILOT_STAGES)[number];

export type Lyria4TransportMode = "simulated" | "external";

export const LYRIA4_PROVIDER_REQUIREMENTS = [
  "provider_terms_cleared",
  "audience_approved",
  "region_approved",
  "processing_scope_approved",
  "retention_policy_confirmed",
  "deletion_flow_verified",
] as const;

export type Lyria4ProviderRequirement =
  (typeof LYRIA4_PROVIDER_REQUIREMENTS)[number];

/**
 * Conservative input ceiling for one short instrumental reference clip
 * (8 bars / <= 30s) aligned with Gemini audio-reference input bounds.
 */
export const LYRIA4_AUDIO_REFERENCE_MAX_SECONDS = 30;
export const LYRIA4_AUDIO_REFERENCE_MAX_BYTES = 10 * 1024 * 1024;

export const LYRIA4_DENIAL_CODES = [
  "pilot_disabled",
  "external_transfer_blocked",
  "provider_requirement_unresolved",
  "provider_not_allowed",
  "operation_not_allowed",
  "grant_missing",
  "consent_revoked",
  "caller_not_authorized",
  "not_internal_fixture",
  "third_party_material_denied",
  "vocals_denied",
  "speech_denied",
  "instrumental_not_verified",
  "source_not_human_instrumental",
  "source_version_unapproved",
  "source_not_cleared",
  "artist_ai_declined",
  "audio_reference_limit_exceeded",
] as const;

export type Lyria4DenialCode = (typeof LYRIA4_DENIAL_CODES)[number];

export type Lyria4DenialReason = {
  code: Lyria4DenialCode;
  message: string;
};

export type Lyria4PilotRuntimeConfig = {
  pilotEnabled: boolean;
  externalRequestsEnabled: boolean;
  resolvedRequirements: readonly Lyria4ProviderRequirement[];
};

export type Lyria4PilotGrantRecord = {
  id: string;
  trackId: string;
  sourceVersion: string;
  provider: string;
  operation: string;
  internalFixture: boolean;
  containsThirdParty: boolean;
  containsVocals: boolean;
  containsSpeech: boolean;
  grantedByUserId: string;
  authorizedUserIds: readonly string[];
  policyVersion: string;
  grantedAt: Date;
  revokedAt: Date | null;
};

export type Lyria4PilotEligibilityPolicyInput = {
  config: Lyria4PilotRuntimeConfig;
  stage: Lyria4PilotStage;
  transportMode: Lyria4TransportMode;
  callerUserId: string;
  provider: string;
  operation: string;
  requestedSourceVersion: string | null;
  activeAudioRevision: string | null;
  contentStatus: string;
  rightsRoute: string | null;
  aiDisclosureLevel: string | null;
  artistRemixConsent?: "allowed" | "disabled";
  artistAiSourceUse?: "allowed" | "disabled";
  /** Ordinary remix license flag — intentionally cannot satisfy this pilot gate. */
  remixLicenseHeld?: boolean;
  compositionCoverOrSamples?: boolean;
  descriptorVocal: string | null;
  containsSpeech?: boolean;
  selectedStemTypes?: readonly string[];
  hasHistoricalOrMismatchedStem?: boolean;
  selectionDurationSeconds?: number;
  inputBytes?: number;
  grant: Lyria4PilotGrantRecord | null;
};

export type Lyria4PilotGrantSnapshot = {
  grantId: string;
  trackId: string;
  sourceVersion: string;
  provider: string;
  operation: string;
  grantPolicyVersion: string;
  grantedAt: string;
};

export type Lyria4PilotEligibilityDecision = {
  allowed: boolean;
  stage: Lyria4PilotStage;
  transportMode: Lyria4TransportMode;
  externalTransferAllowed: boolean;
  provider: string;
  operation: string;
  policyVersion: string;
  unresolvedRequirements: Lyria4ProviderRequirement[];
  reasons: Lyria4DenialReason[];
  grantSnapshot: Lyria4PilotGrantSnapshot | null;
};

const REQUIREMENT_SET = new Set<string>(LYRIA4_PROVIDER_REQUIREMENTS);

export function resolveLyria4PilotConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): Lyria4PilotRuntimeConfig {
  const raw = env.LYRIA_4_RESOLVED_REQUIREMENTS ?? "";
  const seen = new Set<Lyria4ProviderRequirement>();
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (trimmed && REQUIREMENT_SET.has(trimmed)) {
      seen.add(trimmed as Lyria4ProviderRequirement);
    }
  }
  return {
    pilotEnabled: env.LYRIA_4_PILOT_ENABLED === "true",
    externalRequestsEnabled: env.LYRIA_4_EXTERNAL_REQUESTS_ENABLED === "true",
    resolvedRequirements: Array.from(seen),
  };
}

export function getUnresolvedLyria4Requirements(
  resolved: readonly Lyria4ProviderRequirement[],
): Lyria4ProviderRequirement[] {
  const resolvedSet = new Set<Lyria4ProviderRequirement>(resolved);
  return LYRIA4_PROVIDER_REQUIREMENTS.filter((req) => !resolvedSet.has(req));
}

export function evaluateLyria4PilotEligibility(
  input: Lyria4PilotEligibilityPolicyInput,
): Lyria4PilotEligibilityDecision {
  const reasons: Lyria4DenialReason[] = [];
  const pushReason = (code: Lyria4DenialCode, message: string) => {
    if (!reasons.some((existing) => existing.code === code)) {
      reasons.push({ code, message });
    }
  };

  // Ordinary remix licenses and artist-wide defaults never authorize sending audio
  // to Google; keep the field explicit in the policy input contract.
  void input.remixLicenseHeld;

  const unresolvedRequirements = getUnresolvedLyria4Requirements(
    input.config.resolvedRequirements,
  );
  const externalTransferAllowed =
    input.config.pilotEnabled &&
    input.config.externalRequestsEnabled &&
    unresolvedRequirements.length === 0;

  if (!input.config.pilotEnabled) {
    pushReason(
      "pilot_disabled",
      "The private Lyria 4 trial is disabled by default.",
    );
  }

  if (input.transportMode === "external") {
    if (!input.config.externalRequestsEnabled) {
      pushReason(
        "external_transfer_blocked",
        "External Lyria 4 audio requests are off until provider clearance and spend authorization are enabled.",
      );
    }
    if (unresolvedRequirements.length > 0) {
      pushReason(
        "provider_requirement_unresolved",
        `External Lyria 4 transfers remain blocked while provider requirements are unresolved: ${unresolvedRequirements.join(", ")}.`,
      );
    }
  }

  if (input.provider !== LYRIA4_PILOT_PROVIDER) {
    pushReason(
      "provider_not_allowed",
      `Lyria 4 pilot grants cover provider "${LYRIA4_PILOT_PROVIDER}" only.`,
    );
  }

  if (input.operation !== LYRIA4_PILOT_OPERATION) {
    pushReason(
      "operation_not_allowed",
      `Lyria 4 pilot grants cover operation "${LYRIA4_PILOT_OPERATION}" only.`,
    );
  }

  if (
    input.contentStatus !== "clean" ||
    !input.rightsRoute ||
    !REMIX_ELIGIBLE_ROUTES.includes(input.rightsRoute as UploadRightsRoute)
  ) {
    pushReason(
      "source_not_cleared",
      "This recording is not rights-cleared and clean for private pilot use.",
    );
  }

  if (
    input.artistRemixConsent === "disabled" ||
    input.artistAiSourceUse === "disabled"
  ) {
    pushReason(
      "artist_ai_declined",
      "The source artist has declined AI use of their work. Manual mixing and creation remain available.",
    );
  }

  if (input.aiDisclosureLevel === "ALL") {
    pushReason(
      "source_not_human_instrumental",
      "Fully AI-generated tracks cannot be used as Lyria 4 pilot source recordings.",
    );
  }

  if (input.compositionCoverOrSamples === true) {
    pushReason(
      "third_party_material_denied",
      "Recordings containing covers or third-party samples are excluded from the Lyria 4 trial.",
    );
  }

  const normalizedStemTypes = (input.selectedStemTypes ?? []).map((stemType) =>
    stemType.trim().toLowerCase(),
  );
  if (
    normalizedStemTypes.includes("vocals") ||
    input.descriptorVocal === "vocals" ||
    input.descriptorVocal === "mixed"
  ) {
    pushReason(
      "vocals_denied",
      "Recordings or stems containing vocals are denied for the Lyria 4 instrumental trial.",
    );
  }

  if (input.descriptorVocal === "speech" || input.containsSpeech === true) {
    pushReason(
      "speech_denied",
      "Recordings containing speech are denied for the Lyria 4 instrumental trial.",
    );
  }

  if (input.descriptorVocal !== "instrumental") {
    pushReason(
      "instrumental_not_verified",
      "Only verified instrumental recordings may enter the Lyria 4 trial.",
    );
  }

  if (
    input.selectionDurationSeconds !== undefined &&
    (!Number.isFinite(input.selectionDurationSeconds) ||
      input.selectionDurationSeconds <= 0 ||
      input.selectionDurationSeconds > LYRIA4_AUDIO_REFERENCE_MAX_SECONDS)
  ) {
    pushReason(
      "audio_reference_limit_exceeded",
      `Lyria 4 audio reference selection must be between 0 and ${LYRIA4_AUDIO_REFERENCE_MAX_SECONDS} seconds.`,
    );
  }

  if (
    input.inputBytes !== undefined &&
    (!Number.isFinite(input.inputBytes) ||
      input.inputBytes <= 0 ||
      input.inputBytes > LYRIA4_AUDIO_REFERENCE_MAX_BYTES)
  ) {
    pushReason(
      "audio_reference_limit_exceeded",
      `Lyria 4 audio reference payload must not exceed ${LYRIA4_AUDIO_REFERENCE_MAX_BYTES} bytes.`,
    );
  }

  if (
    !input.activeAudioRevision ||
    !input.requestedSourceVersion ||
    input.requestedSourceVersion !== input.activeAudioRevision ||
    input.hasHistoricalOrMismatchedStem === true
  ) {
    pushReason(
      "source_version_unapproved",
      "The requested audio revision or stem version does not match the approved current source version.",
    );
  }

  if (!input.grant) {
    pushReason(
      "grant_missing",
      "A version-specific Lyria 4 pilot grant is required; ordinary remix licenses and artist-wide defaults do not authorize sending audio to Google.",
    );
  } else {
    if (input.grant.revokedAt !== null) {
      pushReason(
        "consent_revoked",
        "Consent for this Lyria 4 pilot source grant has been revoked.",
      );
    }
    if (!input.grant.internalFixture) {
      pushReason(
        "not_internal_fixture",
        "Only approved internal instrumental fixtures are permitted in the Lyria 4 trial.",
      );
    }
    if (input.grant.containsThirdParty) {
      pushReason(
        "third_party_material_denied",
        "Sources flagged with third-party material are denied for the Lyria 4 trial.",
      );
    }
    if (input.grant.containsVocals) {
      pushReason(
        "vocals_denied",
        "Sources flagged with vocals are denied for the Lyria 4 trial.",
      );
    }
    if (input.grant.containsSpeech) {
      pushReason(
        "speech_denied",
        "Sources flagged with speech are denied for the Lyria 4 trial.",
      );
    }
    if (input.grant.sourceVersion !== input.activeAudioRevision) {
      pushReason(
        "source_version_unapproved",
        "The requested audio revision or stem version does not match the approved current source version.",
      );
    }
    if (!input.grant.authorizedUserIds.includes(input.callerUserId)) {
      pushReason(
        "caller_not_authorized",
        "This account is not authorized for the approved internal fixture grant.",
      );
    }
  }

  const allowed = reasons.length === 0;
  const grantSnapshot: Lyria4PilotGrantSnapshot | null =
    allowed && input.grant
      ? {
          grantId: input.grant.id,
          trackId: input.grant.trackId,
          sourceVersion: input.grant.sourceVersion,
          provider: input.grant.provider,
          operation: input.grant.operation,
          grantPolicyVersion: input.grant.policyVersion,
          grantedAt: input.grant.grantedAt.toISOString(),
        }
      : null;

  return {
    allowed,
    stage: input.stage,
    transportMode: input.transportMode,
    externalTransferAllowed,
    provider: input.provider,
    operation: input.operation,
    policyVersion: LYRIA4_PILOT_POLICY_VERSION,
    unresolvedRequirements,
    reasons,
    grantSnapshot,
  };
}
