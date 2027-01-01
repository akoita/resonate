import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { RemixGenerationProviderError } from "./remix-generation.provider";
import { djExtendedPlan, parseDraftGrid, parseRemixCues } from "./remix-cues";
import {
  AI_GENERATED_AUDIO_TAGS,
  draftMarkState,
  type DraftMarkState,
  remixWatermarkConfigured,
  UNMARKED_DRAFT_REFUSAL,
} from "./remix-watermark";
import { renderedStemUris } from "./remix-stems";
import { readRenderedParts } from "./remix-parts";
import type {
  RemixDjExportReason,
  RemixGenerationLifecycleStatus,
  RemixProjectMode,
} from "./remix-project.types";

/**
 * Review fix (#1165): the D2 Lyria provider stores .wav files, so a
 * hardcoded audio/mpeg lied to players about the codec. Matches the
 * extension anywhere in the URI because the local provider's URIs end in
 * a /blob segment rather than the filename.
 */
export function draftMimeTypeFromUri(uri: string): string {
  const normalized = uri.toLowerCase();
  if (normalized.includes(".wav")) return "audio/wav";
  if (normalized.includes(".mp3") || normalized.includes(".mpeg")) {
    return "audio/mpeg";
  }
  if (normalized.includes(".ogg")) return "audio/ogg";
  return "application/octet-stream";
}

/** Stored mime recorded by the provider at write time (#1166 review port). */
export function draftMimeTypeFromMetadata(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== "object") return null;
  const output = (metadata as { output?: unknown }).output;
  if (!output || typeof output !== "object") return null;
  const mimeType = (output as { mimeType?: unknown }).mimeType;
  return typeof mimeType === "string" && mimeType.trim() ? mimeType : null;
}

export function draftOutputUriFromMetadata(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== "object") {
    return null;
  }
  const output = (metadata as { output?: unknown }).output;
  if (!output || typeof output !== "object") {
    return null;
  }
  const outputUri = (output as { outputUri?: unknown }).outputUri;
  return typeof outputUri === "string" && outputUri.trim()
    ? outputUri
    : null;
}

export type RemixDraftGrounding =
  | "stem_audio"
  | "stem_plus_ai"
  | "audio_conditioned"
  | "feature_conditioned"
  | "prompt_only";

/** Honest provenance recorded at generation time (#1181/#1192). */
export function draftGroundingFromMetadata(
  metadata: unknown,
): RemixDraftGrounding | null {
  if (!metadata || typeof metadata !== "object") return null;
  const grounding = (metadata as { grounding?: unknown }).grounding;
  return grounding === "stem_audio" ||
    grounding === "stem_plus_ai" ||
    grounding === "audio_conditioned" ||
    grounding === "feature_conditioned" ||
    grounding === "prompt_only"
    ? grounding
    : null;
}

export function groundingAiGenerated(grounding: RemixDraftGrounding): boolean {
  return grounding !== "stem_audio";
}

/**
 * #2602: the machine-readable AI disclosure written next to the audio in
 * every export manifest, so the disclosure does not rest on the watermark
 * alone. `marking` is how the audio itself is marked.
 */
export function exportAiDisclosure(generationMetadata: unknown): {
  aiGenerated: boolean;
  grounding: RemixDraftGrounding;
  marking: DraftMarkState;
  digitalSourceType?: string;
} {
  const metadata = normalizeMetadataObject(generationMetadata);
  const grounding = groundingWithAiParts(
    draftGroundingFromMetadata(generationMetadata) ?? "prompt_only",
    renderIncludesAiParts({
      renderMetadata: metadata.renderMetadata,
      conditioningParts: metadata.conditioningParts,
    }),
  );
  const aiGenerated = groundingAiGenerated(grounding);
  return {
    aiGenerated,
    grounding,
    marking: draftMarkState({
      aiGenerated,
      renderMetadata: metadata.renderMetadata,
      output: metadata.output,
    }),
    ...(aiGenerated
      ? { digitalSourceType: AI_GENERATED_AUDIO_TAGS.DIGITAL_SOURCE_TYPE }
      : {}),
  };
}

/**
 * #2602: refuses to let an unmarked AI draft leave the platform when a
 * watermark key is configured. Drafts with no generated audio, and every
 * draft where no key is configured, pass.
 */
export function assertDraftMarkedForRelease(
  generationMetadata: unknown,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (!remixWatermarkConfigured(env)) return;
  const metadata = normalizeMetadataObject(generationMetadata);
  const grounding = groundingWithAiParts(
    draftGroundingFromMetadata(generationMetadata) ?? "prompt_only",
    renderIncludesAiParts({
      renderMetadata: metadata.renderMetadata,
      conditioningParts: metadata.conditioningParts,
    }),
  );
  const state = draftMarkState({
    aiGenerated: groundingAiGenerated(grounding),
    renderMetadata: metadata.renderMetadata,
    output: metadata.output,
  });
  if (state === "unmarked") {
    throw new ConflictException({ ...UNMARKED_DRAFT_REFUSAL });
  }
}

/**
 * Whether a completed render mixed at least one AI part (#1901): in the
 * final render or in the audio a provider conditioned on.
 */
export function renderIncludesAiParts(input: {
  renderMetadata?: unknown;
  conditioningParts?: unknown;
}): boolean {
  const render = input.renderMetadata as { parts?: unknown } | null | undefined;
  const conditioning = input.conditioningParts as
    | { parts?: unknown }
    | null
    | undefined;
  return (
    readRenderedParts(render?.parts).length > 0 ||
    readRenderedParts(conditioning?.parts).length > 0
  );
}

/**
 * Grounding of a draft whose render includes AI parts (#1901): the stems
 * are preserved and generated instrument parts are layered on top, so a
 * stem_audio render becomes stem_plus_ai (AI-assisted) even in stem_mix
 * mode. Every other grounding is already AI and more specific: unchanged.
 */
export function groundingWithAiParts(
  grounding: RemixDraftGrounding,
  aiParts: boolean,
): RemixDraftGrounding {
  return aiParts && grounding === "stem_audio" ? "stem_plus_ai" : grounding;
}

/** Archived draft versions kept when a project regenerates (#1320). */
export const REMIX_PREVIOUS_DRAFTS_MAX = 3;

export type RemixPreviousDraft = {
  /** The archived generation's queue job id — the draft-audio version key. */
  jobId: string;
  provider: string | null;
  mode: string | null;
  grounding: string | null;
  stemTransform: unknown;
  estimatedCostUsd: number | null;
  completedAt: string | null;
  output: { outputUri: string; mimeType: string | null };
  /** Stored stem files of that version (#2550), deleted with it. */
  stemUris?: string[];
};

/** Read the archived versions list from generation metadata (#1320). */
export function previousDraftsFromMetadata(
  metadata: unknown,
): RemixPreviousDraft[] {
  if (!metadata || typeof metadata !== "object") return [];
  const list = (metadata as { previousDrafts?: unknown }).previousDrafts;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (entry): entry is RemixPreviousDraft =>
      !!entry &&
      typeof entry === "object" &&
      typeof (entry as RemixPreviousDraft).jobId === "string" &&
      typeof (entry as RemixPreviousDraft).output?.outputUri === "string",
  );
}

/**
 * Build the archive entry for the project's CURRENT completed draft before a
 * regeneration overwrites its metadata (#1320). Returns null when there is
 * nothing playable to archive (no completed output).
 */
export function archiveEntryFromProject(project: {
  generationJobId: string | null;
  generationProvider: string | null;
  generationMetadata: unknown;
}): RemixPreviousDraft | null {
  if (!project.generationJobId) return null;
  const metadata = normalizeMetadataObject(project.generationMetadata);
  if (metadata.status !== "completed") return null;
  const outputUri = draftOutputUriFromMetadata(metadata);
  if (!outputUri) return null;
  return {
    jobId: project.generationJobId,
    provider: project.generationProvider,
    mode: typeof metadata.mode === "string" ? metadata.mode : null,
    grounding: draftGroundingFromMetadata(metadata),
    stemTransform:
      metadata.stemTransform && typeof metadata.stemTransform === "object"
        ? metadata.stemTransform
        : null,
    estimatedCostUsd:
      typeof metadata.estimatedCostUsd === "number"
        ? metadata.estimatedCostUsd
        : null,
    completedAt:
      typeof metadata.completedAt === "string" ? metadata.completedAt : null,
    ...(renderedStemUris(metadata.stems).length > 0
      ? { stemUris: renderedStemUris(metadata.stems) }
      : {}),
    output: {
      outputUri,
      mimeType: draftMimeTypeFromMetadata(metadata),
    },
  };
}

export function selectRemixDraftGrounding(input: {
  mode: RemixProjectMode;
  sourceFeatureHints?: unknown;
  providerKind?: string | null;
}): RemixDraftGrounding {
  if (input.mode === "stem_mix") return "stem_audio";
  if (input.providerKind === "audio-conditioned") return "audio_conditioned";
  if (input.providerKind === "lyria") return "stem_plus_ai";
  return input.sourceFeatureHints ? "feature_conditioned" : "prompt_only";
}

/**
 * DJ extended export state (#2540): available when the current draft is
 * completed, recorded its bar grid, and the project's cues fit that grid.
 */
export function djExportState(project: {
  generationMetadata: unknown;
  cues: unknown;
}): { available: boolean; reason: RemixDjExportReason | null } {
  const metadata = project.generationMetadata as
    | { status?: unknown; draftGrid?: unknown }
    | null;
  if (remixGenerationStatusFromMetadata(metadata) !== "completed") {
    return { available: false, reason: "no_draft" };
  }
  const plan = djExtendedPlan(
    parseDraftGrid(metadata?.draftGrid),
    parseRemixCues(project.cues),
  );
  return "unavailable" in plan
    ? { available: false, reason: plan.unavailable }
    : { available: true, reason: null };
}

/**
 * The version key of a project's current draft (#2682): its generation job
 * id once that generation completed with an output, else null. An artist's
 * approval is recorded against this key.
 */
export function currentDraftVersionKey(project: {
  generationJobId?: string | null;
  generationMetadata?: unknown;
}): string | null {
  if (!project.generationJobId) return null;
  if (remixGenerationStatusFromMetadata(project.generationMetadata) !== "completed") {
    return null;
  }
  return draftOutputUriFromMetadata(project.generationMetadata)
    ? project.generationJobId
    : null;
}

export function remixGenerationStatusFromMetadata(
  metadata: unknown,
): RemixGenerationLifecycleStatus | null {
  if (!metadata || typeof metadata !== "object") return null;
  const status = (metadata as { status?: unknown }).status;
  return status === "pending" ||
    status === "processing" ||
    status === "completed" ||
    status === "failed"
    ? status
    : null;
}

/** Human label for prompt framing/metadata: stem title, else its type. */
export function stemTransformLabel(
  stem?: { stem: { type: string; title: string | null } },
): string {
  const label = stem?.stem.title?.trim() || stem?.stem.type?.trim();
  return label || "target stem";
}

export function audioExtensionForMimeType(mimeType: string): string {
  if (mimeType === "audio/wav") return ".wav";
  if (mimeType === "audio/mpeg") return ".mp3";
  if (mimeType === "audio/ogg") return ".ogg";
  return ".bin";
}

/**
 * Sanitizes a project title into a safe download filename base (#1323): keeps
 * word characters, spaces, and hyphens; collapses everything else to a single
 * hyphen; trims; falls back to "remix" when nothing usable remains. Keeps the
 * value free of path separators and quotes so the Content-Disposition header
 * cannot be broken.
 */
export function sanitizeDownloadFilename(title: string | null | undefined): string {
  const cleaned = (title ?? "")
    .replace(/[^\w\s-]+/g, " ")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
  return cleaned || "remix";
}

export function normalizeMetadataObject(metadata: unknown): Record<string, unknown> {
  return metadata && typeof metadata === "object" && !Array.isArray(metadata)
    ? { ...(metadata as Record<string, unknown>) }
    : {};
}

export function normalizeRemixGenerationError(
  error: unknown,
): RemixGenerationProviderError {
  if (error instanceof RemixGenerationProviderError) {
    return error;
  }
  // Worker-time eligibility re-check (#1214) can throw NotFound (source track
  // deleted) or BadRequest (a stem no longer belongs to the track). Those are
  // permanent, not transient: surface them as non-retryable invalid_input so a
  // retry does not keep re-hitting the same dead source.
  if (
    error instanceof NotFoundException ||
    error instanceof BadRequestException
  ) {
    return new RemixGenerationProviderError(
      "invalid_input",
      "This remix can no longer be generated for its source.",
      false,
    );
  }
  return new RemixGenerationProviderError(
    "provider_unavailable",
    "The remix generation provider failed unexpectedly. Please try again later.",
    true,
  );
}
