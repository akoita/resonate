import { Prisma, type AiDisclosureLevel } from "@prisma/client";

export const AI_DISCLOSURE_VERSION = "ddex-ern-4.3.2-resonate-v1";

/**
 * #2252: source recorded for a track whose human origin Resonate itself
 * attested from public knowledge (a platform/catalog attestation, never an
 * artist self-declaration). Kept as a constant so the one-off batch, the
 * inverse SQL in the docs and the tests share one spelling.
 */
export const CATALOG_ATTESTATION_SOURCE = "catalog_attestation" as const;

export const AI_CONTRIBUTION_FACETS = [
  "vocals",
  "instruments",
  "composition_lyrics",
  "production",
  "post_production",
] as const;

export type AiContributionFacet = (typeof AI_CONTRIBUTION_FACETS)[number];
export type AiDisclosureSource =
  | "artist"
  | "resonate_native"
  | "remix_derived"
  | "catalog_attestation"
  | "migration";
export type DdexContainsAi = "None" | "Partly" | "All";
export type PublicAiDisclosureLevel = "undeclared" | "none" | "partly" | "all";

export type AiDisclosureInput = {
  level: PublicAiDisclosureLevel | AiDisclosureLevel;
  facets?: string[];
};

export type AiDisclosureRecord = {
  level: PublicAiDisclosureLevel;
  containsAI: DdexContainsAi | null;
  facets: AiContributionFacet[];
  source?: AiDisclosureSource;
  schemaVersion?: string;
  declaredAt?: string;
  label: string;
};

export class AiDisclosureValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiDisclosureValidationError";
  }
}

const LEVELS = new Set<AiDisclosureLevel>([
  "UNDECLARED",
  "NONE",
  "PARTLY",
  "ALL",
]);
const FACETS = new Set<string>(AI_CONTRIBUTION_FACETS);
const SOURCES = new Set<AiDisclosureSource>([
  "artist",
  "resonate_native",
  "remix_derived",
  "catalog_attestation",
  "migration",
]);

export const AI_PROMOTIONAL_ELIGIBILITY_WHERE = {
  aiDisclosureLevel: { not: "ALL" },
} satisfies Prisma.TrackWhereInput;

/**
 * Releases to browse by default: everything except a release whose tracks are
 * all fully AI-generated. A release with at least one other track stays, and so
 * does one whose tracks are not listed yet. Releases that Resonate's own
 * generation tools made are left out by their recorded source too: a legacy
 * stem-separation copy can carry it while its tracks are still `UNDECLARED`.
 */
export const AI_BROWSE_DEFAULT_WHERE = {
  AND: [
    {
      OR: [
        { tracks: { some: AI_PROMOTIONAL_ELIGIBILITY_WHERE } },
        { tracks: { none: {} } },
      ],
    },
    { OR: [{ rightsSourceType: null }, { rightsSourceType: { notIn: ["ai_generated", "ai_generation"] } }] },
  ],
} satisfies Prisma.ReleaseWhereInput;

export function toDdexContainsAi(
  level: AiDisclosureLevel,
): DdexContainsAi | null {
  switch (level) {
    case "NONE":
      return "None";
    case "PARTLY":
      return "Partly";
    case "ALL":
      return "All";
    case "UNDECLARED":
      return null;
  }
}

export function aiDisclosureLabel(level: AiDisclosureLevel): string {
  switch (level) {
    case "NONE":
      return "No AI involvement declared";
    case "PARTLY":
      return "AI-assisted";
    case "ALL":
      return "Fully AI-generated";
    case "UNDECLARED":
      return "AI disclosure unavailable";
  }
}

export function normalizeAiDisclosureInput(
  value: unknown,
  options?: { allowUndeclared?: boolean },
): { level: AiDisclosureLevel; facets: AiContributionFacet[] } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AiDisclosureValidationError(
      "Each track must include an aiDisclosure declaration.",
    );
  }

  const input = value as { level?: unknown; facets?: unknown };
  const normalizedLevel =
    typeof input.level === "string" ? input.level.trim().toUpperCase() : "";
  if (!LEVELS.has(normalizedLevel as AiDisclosureLevel)) {
    throw new AiDisclosureValidationError(
      "aiDisclosure.level must be none, partly, or all.",
    );
  }
  const level = normalizedLevel as AiDisclosureLevel;
  if (level === "UNDECLARED" && !options?.allowUndeclared) {
    throw new AiDisclosureValidationError(
      "UNDECLARED is reserved for legacy records; new tracks must declare AI involvement.",
    );
  }

  if (input.facets !== undefined && !Array.isArray(input.facets)) {
    throw new AiDisclosureValidationError("aiDisclosure.facets must be an array.");
  }
  const rawFacets = (input.facets ?? []) as unknown[];
  if (rawFacets.some((facet) => typeof facet !== "string")) {
    throw new AiDisclosureValidationError("aiDisclosure.facets must contain only facet codes.");
  }
  const facets = Array.from(
    new Set(rawFacets.map((facet) => (facet as string).trim().toLowerCase()).filter(Boolean)),
  );
  const unsupported = facets.filter((facet) => !FACETS.has(facet));
  if (unsupported.length > 0) {
    throw new AiDisclosureValidationError(
      `Unsupported AI contribution facet: ${unsupported.join(", ")}.`,
    );
  }
  if (level === "NONE" && facets.length > 0) {
    throw new AiDisclosureValidationError(
      "NONE declarations cannot include AI contribution facets.",
    );
  }
  if (level === "PARTLY" && facets.length === 0) {
    throw new AiDisclosureValidationError(
      "PARTLY declarations must include at least one AI contribution facet.",
    );
  }

  return { level, facets: facets as AiContributionFacet[] };
}

export function normalizeAiDisclosureSource(value: unknown): AiDisclosureSource {
  return typeof value === "string" && SOURCES.has(value as AiDisclosureSource)
    ? (value as AiDisclosureSource)
    : "migration";
}

export function toAiDisclosureRecord(track: {
  aiDisclosureLevel: AiDisclosureLevel;
  aiContributionFacets?: string[] | null;
  aiDisclosureSource?: string | null;
  aiDisclosureVersion?: string | null;
  aiDeclaredAt?: Date | string | null;
}): AiDisclosureRecord {
  const contributionFacets = (track.aiContributionFacets ?? []).filter(
    (facet): facet is AiContributionFacet => FACETS.has(facet),
  );
  return {
    level: track.aiDisclosureLevel.toLowerCase() as PublicAiDisclosureLevel,
    containsAI: toDdexContainsAi(track.aiDisclosureLevel),
    facets: contributionFacets,
    source: normalizeAiDisclosureSource(track.aiDisclosureSource),
    ...(track.aiDisclosureVersion
      ? { schemaVersion: track.aiDisclosureVersion }
      : {}),
    ...(track.aiDeclaredAt
      ? { declaredAt: new Date(track.aiDeclaredAt).toISOString() }
      : {}),
    label: aiDisclosureLabel(track.aiDisclosureLevel),
  };
}

export function deriveReleaseAiDisclosureSummary(
  tracks: Array<{
    aiDisclosureLevel: AiDisclosureLevel;
    aiContributionFacets?: string[] | null;
    aiDisclosureSource?: string | null;
    aiDisclosureVersion?: string | null;
    aiDeclaredAt?: Date | string | null;
  }>,
): AiDisclosureRecord {
  const levels = Array.from(new Set(tracks.map((track) => track.aiDisclosureLevel)));
  const hasDeclaredAi = levels.includes("PARTLY") || levels.includes("ALL");
  const aggregateLevel: AiDisclosureLevel =
    levels.length === 0
      ? "UNDECLARED"
      : levels.length === 1
        ? levels[0]
        : hasDeclaredAi
          ? "PARTLY"
          : "UNDECLARED";
  const facets = Array.from(
    new Set(
      tracks.flatMap((track) =>
        (track.aiContributionFacets ?? []).filter((facet) => FACETS.has(facet)),
      ),
    ),
  ) as AiContributionFacet[];
  const sources = Array.from(
    new Set(tracks.map((track) => normalizeAiDisclosureSource(track.aiDisclosureSource))),
  );
  const versions = Array.from(
    new Set(tracks.map((track) => track.aiDisclosureVersion).filter(Boolean)),
  );
  const declaredAt = tracks
    .map((track) => track.aiDeclaredAt && new Date(track.aiDeclaredAt))
    .filter((value): value is Date => !!value && !Number.isNaN(value.getTime()))
    .sort((left, right) => right.getTime() - left.getTime())[0];

  return {
    level: aggregateLevel.toLowerCase() as PublicAiDisclosureLevel,
    containsAI: toDdexContainsAi(aggregateLevel),
    facets,
    ...(sources.length === 1 ? { source: sources[0] } : {}),
    ...(versions.length === 1 ? { schemaVersion: versions[0] as string } : {}),
    ...(declaredAt ? { declaredAt: declaredAt.toISOString() } : {}),
    label: aiDisclosureLabel(aggregateLevel),
  };
}

export function isPromotionEligible(level: unknown): boolean {
  return typeof level !== "string" || level.trim().toUpperCase() !== "ALL";
}

/**
 * ADR-BM-5 amendment (2026-12-05): fully AI-generated music (`ALL`) is a
 * hobby and personal creation tool, never a paid product. It cannot be
 * minted, listed, sold to an agent or licensed for a fee, and never receives
 * a payout. Human-made, legacy and AI-assisted (`PARTLY`) tracks earn as
 * usual. Resonate earns from the AI tools (generation credits), not from the
 * generated music.
 */
export function isEarningEligible(level: unknown): boolean {
  return typeof level !== "string" || level.trim().toUpperCase() !== "ALL";
}

/** Stable refusal for every sale or payout seam that meets an `ALL` track. */
export const FULLY_AI_NOT_PAID_REFUSAL = {
  code: "fully_ai_not_paid",
  message:
    "Fully AI-generated music is free to make, play and share on Resonate, but it is never sold or paid.",
} as const;

/**
 * AI disclosure of a published remix from its draft grounding. `aiParts`
 * (#1901): the render mixed at least one AI-generated instrument part, so
 * the remix declares AI at least PARTLY with the `instruments` facet, even
 * when its grounding alone would say NONE.
 */
export function deriveRemixAiDisclosure(
  grounding: string,
  options: { aiParts?: boolean } = {},
): {
  level: Exclude<AiDisclosureLevel, "UNDECLARED">;
  facets: AiContributionFacet[];
} {
  const base = remixGroundingDisclosure(grounding);
  if (!options.aiParts) return base;
  if (base.level === "NONE") return { level: "PARTLY", facets: ["instruments"] };
  return {
    level: base.level,
    facets: base.facets.includes("instruments")
      ? base.facets
      : [...base.facets, "instruments"],
  };
}

function remixGroundingDisclosure(grounding: string): {
  level: Exclude<AiDisclosureLevel, "UNDECLARED">;
  facets: AiContributionFacet[];
} {
  switch (grounding) {
    case "stem_audio":
      return { level: "NONE", facets: [] };
    case "prompt_only":
      return { level: "ALL", facets: [] };
    case "stem_plus_ai":
    case "audio_conditioned":
    case "feature_conditioned":
      return { level: "PARTLY", facets: ["production"] };
    default:
      throw new AiDisclosureValidationError(
        `Cannot derive AI disclosure from grounding mode: ${grounding}.`,
      );
  }
}

export type Lyria4PilotDisclosureScenario =
  | "reference_only"
  | "isolated_ai_part"
  | "retained_human_layers"
  | "muted_token_layer"
  | "disputed_origin";

export type Lyria4PilotDisclosureInput = {
  /** Whether human source audio was uploaded/referenced for generation. */
  uploadedReferenceAudio: boolean;
  /** Whether an isolated AI accompaniment layer is mixed into the output. */
  isolatedAiPartMixed: boolean;
  /** Whether independent verification confirms human performance stems survived. */
  retainedHumanLayersVerified: boolean;
  /** False when retained human stems are muted or below audible contribution. */
  retainedHumanLayerAudible: boolean;
  /** True when human samples outside edit fades remain bit-exact unchanged. */
  humanSamplesPreservedOutsideFades: boolean;
  /** True when provenance or human origin is disputed. */
  originDisputed?: boolean;
  /** True when human survival cannot be established cleanly. */
  uncertainHumanSurvival?: boolean;
  /** Defaults true for pilot outputs (always non-distributable). */
  privatePilot?: boolean;
};

export type Lyria4PilotDisclosureResult = {
  classifiedLevel: Exclude<AiDisclosureLevel, "UNDECLARED">;
  facets: AiContributionFacet[];
  holdForReview: boolean;
  reason: string;
  earningEligibleIfReleased: boolean;
  promotionEligibleIfReleased: boolean;
  privatePilotOnly: boolean;
  pilotEarningEligible: false;
  pilotPromotionEligible: false;
  pilotDistributionAllowed: false;
};

/**
 * #2981: Evaluates disclosure and earning/promotion rules for private Lyria 4
 * accompaniment compositions. A reference upload alone never grants `PARTLY`;
 * muted/token human layers, missing survival proof, unverified fades, and
 * disputed/uncertain origins fail closed to `ALL` and are held for review.
 */
export function evaluateLyria4PilotDisclosure(
  input: Lyria4PilotDisclosureInput,
): Lyria4PilotDisclosureResult {
  const privatePilotOnly = input.privatePilot !== false;
  let classifiedLevel: Exclude<AiDisclosureLevel, "UNDECLARED">;
  let facets: AiContributionFacet[];
  let holdForReview: boolean;
  let reason: string;

  if (
    input.originDisputed ||
    input.uncertainHumanSurvival ||
    !input.humanSamplesPreservedOutsideFades
  ) {
    classifiedLevel = "ALL";
    facets = ["instruments", "production"];
    holdForReview = true;
    reason = "disputed_or_uncertain_origin_held_for_review";
  } else if (!input.retainedHumanLayersVerified) {
    classifiedLevel = "ALL";
    facets = ["instruments", "production"];
    holdForReview = true;
    reason = input.uploadedReferenceAudio
      ? "reference_upload_alone_cannot_grant_partly"
      : "missing_verified_human_survival";
  } else if (!input.retainedHumanLayerAudible) {
    classifiedLevel = "ALL";
    facets = ["instruments", "production"];
    holdForReview = true;
    reason = "muted_or_token_human_layer_cannot_grant_partly";
  } else if (input.isolatedAiPartMixed) {
    classifiedLevel = "PARTLY";
    facets = ["instruments"];
    holdForReview = false;
    reason = "verified_human_layers_with_isolated_ai_part";
  } else {
    classifiedLevel = "NONE";
    facets = [];
    holdForReview = false;
    reason = "untouched_human_performance";
  }

  return {
    classifiedLevel,
    facets,
    holdForReview,
    reason,
    earningEligibleIfReleased:
      !holdForReview && isEarningEligible(classifiedLevel),
    promotionEligibleIfReleased:
      !holdForReview && isPromotionEligible(classifiedLevel),
    privatePilotOnly,
    pilotEarningEligible: false,
    pilotPromotionEligible: false,
    pilotDistributionAllowed: false,
  };
}
