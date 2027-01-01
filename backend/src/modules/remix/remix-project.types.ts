import { buildRemixGenerationInput, RemixGenerationProviderError } from "./remix-generation.provider";
import type { DjExportUnavailableReason } from "./remix-cues";
import type { PartTakeErrorCode } from "./remix-parts";
import { PartConformError } from "./remix-part-conform";
import { loadProject } from "./remix-project-access";

export const REMIX_PROJECT_MODES = ["stem_mix", "variation", "extension"] as const;
export type RemixProjectMode = (typeof REMIX_PROJECT_MODES)[number];

/** Statuses a PATCH may set. "published" is reachable only through publish. */
export const REMIX_PROJECT_STATUSES = ["draft", "archived"] as const;
export type RemixProjectStatus = (typeof REMIX_PROJECT_STATUSES)[number];

// Published remix releases carry catalog rights provenance like AI-generated
// releases do: the route is platform policy, not creator proof-of-control
// evidence. The reason copy is honest about where the audio came from.
export const REMIX_PUBLISH_RIGHTS_SOURCE = "remix_publish";
export const REMIX_PUBLISH_RIGHTS_REASON =
  "This release was published from a Resonate Remix Studio draft of licensed source material. Rights routing uses the platform remix-publication policy; source lineage is recorded on the track.";
export const REMIX_GENERATION_QUEUE = "remix-generation";

export type RemixGenerationLifecycleStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed";

export type RemixProjectStemUpdate = {
  stemId: string;
  role?: string | null;
  gainDb?: number | null;
  muted?: boolean;
  arrangement?: unknown;
};

export type RemixProjectWithStems = NonNullable<
  Awaited<ReturnType<typeof loadProject>>
>;

export type RemixDraftAudio = {
  data: Buffer;
  mimeType: string;
};

/**
 * Export variants: the draft as rendered, the DJ extended zip (#2540), or
 * the draft's pre-master stems as a zip (#2550).
 */
export const REMIX_EXPORT_VARIANTS = ["draft", "dj_extended", "stems"] as const;
export type RemixExportVariant = (typeof REMIX_EXPORT_VARIANTS)[number];

export const DJ_EXPORT_UNAVAILABLE_MESSAGES: Record<DjExportUnavailableReason, string> = {
  no_cues: "Set an intro or outro loop first.",
  no_draft_grid:
    "This draft has no recorded beat grid. Render the mix again, then export the DJ version.",
  cues_outside_draft:
    "The loops don't fit this draft's bars (the arrangement changed). Set the loops again or render the mix again.",
};

export type RemixDraftExport = RemixDraftAudio & {
  /** Sanitized, extension-suffixed download filename (#1323). */
  filename: string;
};

/**
 * A streamed export (#2550): the stems zip is written file by file, never
 * buffered whole (Cloud Run caps buffered responses at 32 MiB).
 */
export type RemixStreamedExport = {
  streamed: true;
  mimeType: string;
  filename: string;
  /** Writes the archive through `write`; resolves when the last byte is out. */
  writeTo(write: (chunk: Buffer) => Promise<void>): Promise<void>;
};

export const STEMS_EXPORT_UNAVAILABLE_MESSAGES: Record<"no_stems", string> = {
  no_stems:
    "This draft was rendered without stems. Turn on Also render stems and render the mix again.",
};

/**
 * Sell-eligibility for the remix master stem (#1413) — surfaced on
 * `GET /remix/projects/:id` under `commerce` so the studio can show/hide a
 * "List this remix for sale" CTA without duplicating the eligibility rule.
 * Mirrors the mint-authorization sell-rights gate exactly: `sellable` is true
 * only when the project is published AND every source stem is
 * commercially-licensed (or the caller owns the source artist).
 */
export type RemixSellEligibility = {
  sellable: boolean;
  reasonCode: string | null;
  reason: string | null;
  publishedReleaseId: string | null;
  masterStemId: string | null;
};

export type RemixGenerationJobData = {
  jobId: string;
  userId: string;
  projectId: string;
  generationInput: ReturnType<typeof buildRemixGenerationInput>;
  /** #2550: also render pre-master stems (stem_mix, Pro). */
  renderStems?: boolean;
};

/** One AI part take job (#1901), job name {@link REMIX_PART_TAKE_JOB}. */
export type RemixPartTakeJobData = {
  kind: "part_take";
  takeId: string;
  userId: string;
  projectId: string;
};

/** Read shape of a part take audio stream (#1901). */
export type RemixPartTakeAudio = RemixDraftAudio;

/**
 * A take failure with a safe, stored code (#1901). The message is internal
 * (logged server-side only); the take records the code alone.
 */
export class PartTakeFailure extends Error {
  constructor(
    readonly code: PartTakeErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PartTakeFailure";
  }
}

export function partTakeErrorCode(error: unknown): PartTakeErrorCode {
  if (error instanceof PartTakeFailure) return error.code;
  if (error instanceof RemixGenerationProviderError) return error.code;
  if (error instanceof PartConformError) return "conform_failed";
  return "internal_error";
}

/** Why the current draft can't be exported as a DJ extended version (#2540). */
export type RemixDjExportReason = "no_draft" | DjExportUnavailableReason;

/** A track the owner can pair with a draft as the second source (#2560). */
export type RemixMashupCandidate = {
  trackId: string;
  trackTitle: string;
  artistName: string | null;
  releaseId: string;
  releaseTitle: string;
  /** Measured full-mix tempo, else the most confident stem tempo. */
  tempoBpm: number | null;
  key: { tonic: string; mode: "major" | "minor" } | null;
  /** What this user may do with the track alone (export needs a commercial license). */
  allowedActions: string[];
  /** Already this project's second source. */
  current: boolean;
};
