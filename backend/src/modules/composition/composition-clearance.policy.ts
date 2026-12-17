/**
 * Song (composition) clearance before reuse rights are sold (#3009).
 *
 * A recording and the song it performs are separate rights. Selling a stem, a
 * remix licence or another licence to reuse a recording also needs the
 * agreement of everyone who owns the song: every writer and publisher. The
 * uploader controls the recording; the composition details (#2669) record what
 * they declared about the song.
 *
 * A track is cleared only when its composition details exist, it is neither a
 * cover nor contains samples, and the artist declared that everyone who owns
 * the song agrees to reuse licences. Pure: no Nest, no Prisma.
 */

export type CompositionClearanceCode =
  | "composition_details_required"
  | "composition_cover_or_samples"
  | "composition_reuse_not_authorized";

export interface CompositionClearanceInput {
  /** Stored writers; a composition with none records no owner of the song. */
  writers: unknown;
  coverOrSamples: boolean;
  reuseAuthorized: boolean;
}

export type CompositionClearance =
  | { cleared: true }
  | { cleared: false; code: CompositionClearanceCode; message: string; resolution: string };

const REASONS: Record<CompositionClearanceCode, { message: string; resolution: string }> = {
  composition_details_required: {
    message: "Stems and licences can only be sold once the song's composition details are filled in.",
    resolution: "Open the release page, add the song's writers in Composition, and confirm who agrees to reuse.",
  },
  composition_cover_or_samples: {
    message: "Covers and recordings with samples use someone else's song, so their stems and licences are not sold.",
    resolution: "This track stays available for listening. Only your own songs, without samples, can be licensed.",
  },
  composition_reuse_not_authorized: {
    message: "Stems and licences can only be sold when everyone who owns the song agrees to reuse.",
    resolution:
      "In Composition, confirm that you own the whole song or have the written agreement of every co-writer and publisher.",
  },
};

export function evaluateCompositionClearance(
  composition: CompositionClearanceInput | null | undefined,
): CompositionClearance {
  if (!composition) return refusal("composition_details_required");
  if (!Array.isArray(composition.writers) || composition.writers.length === 0) {
    return refusal("composition_details_required");
  }
  if (composition.coverOrSamples) return refusal("composition_cover_or_samples");
  if (!composition.reuseAuthorized) return refusal("composition_reuse_not_authorized");
  return { cleared: true };
}

function refusal(code: CompositionClearanceCode): CompositionClearance {
  return { cleared: false, code, ...REASONS[code] };
}

/**
 * `COMPOSITION_CLEARANCE_MODE=required` checks every new sale of reuse
 * rights. Real money (`BILLING_LIVE_MODE=true`) always requires it, like
 * payee verification. Otherwise it is off, so local development and existing
 * demo catalogs keep working until a deployment turns it on.
 */
export function compositionClearanceRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  if ((env.BILLING_LIVE_MODE ?? "").trim().toLowerCase() === "true") return true;
  return (env.COMPOSITION_CLEARANCE_MODE ?? "").trim().toLowerCase() === "required";
}

/** Stable body for a refused sale: `{ code: "composition_not_cleared", reason, message, resolution }`. */
export function compositionRefusalBody(result: Extract<CompositionClearance, { cleared: false }>) {
  return {
    code: "composition_not_cleared" as const,
    reason: result.code,
    message: result.message,
    resolution: result.resolution,
  };
}
