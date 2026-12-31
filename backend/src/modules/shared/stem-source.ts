/**
 * Where a stem's audio comes from (#1976, ADR-TE-7, docs/features/official_stems.md).
 *
 * - `separated`: the ingestion worker split the uploaded mix (Demucs
 *   `htdemucs_6s`) and stored the result as MP3 320 kbps, or as FLAC when the
 *   worker keeps lossless files.
 * - `official`: the artist uploaded their own lossless (WAV or FLAC) part,
 *   aligned with the published mix.
 *
 * The full-mix rows (`original`, remix `master`) are not stems a buyer
 * licenses: they have no source. Pure; no I/O.
 */

import { isLosslessStemMime, stemFileExtension } from "./stem-media";

export const STEM_SOURCES = ["separated", "official"] as const;
export type StemSourceValue = (typeof STEM_SOURCES)[number];

/** Separation model recorded for stems the ingestion worker produced. */
export const DEFAULT_SEPARATION_MODEL = "demucs-htdemucs-6s";

/** Labels shown wherever a stem is sold. */
export const STEM_SOURCE_LABELS: Readonly<Record<StemSourceValue, string>> = {
  official: "Official",
  separated: "Separated (AI)",
};

/** One plain sentence per source, for listings, quotes and receipts. */
export const STEM_SOURCE_DESCRIPTIONS: Readonly<Record<StemSourceValue, string>> = {
  official: "Lossless audio uploaded by the artist, aligned with the published mix.",
  separated: "Separated from the published mix by an AI model.",
};

/** The model a worker says it used, or the default for a worker that does not say. */
export function separationModelFrom(reported: unknown): string {
  return typeof reported === "string" && /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(reported)
    ? reported
    : DEFAULT_SEPARATION_MODEL;
}

/** Stem types that are the full mix, not a stem a buyer licenses. */
export const MIX_STEM_TYPES: ReadonlySet<string> = new Set(["original", "master"]);

export function isMixStemType(type: string | null | undefined): boolean {
  return MIX_STEM_TYPES.has(String(type ?? "").trim().toLowerCase());
}

export function isStemSource(value: unknown): value is StemSourceValue {
  return typeof value === "string" && (STEM_SOURCES as readonly string[]).includes(value);
}

/**
 * The source of a stem row. A stored source wins; a legacy row that was never
 * backfilled counts as separated (every stem was, before #1976); a full-mix row
 * has none.
 */
export function resolveStemSource(row: {
  type?: string | null;
  source?: string | null;
}): StemSourceValue | null {
  if (isMixStemType(row.type)) return null;
  return isStemSource(row.source) ? row.source : "separated";
}

/** The label of a stem row's source, or null for a full-mix row. */
export function stemSourceLabel(row: { type?: string | null; source?: string | null }): string | null {
  const source = resolveStemSource(row);
  return source ? STEM_SOURCE_LABELS[source] : null;
}

/**
 * The source facts a quote, receipt or listing shows next to the license:
 * the machine value, the label, the plain description and, for a separated
 * stem, the model that separated it.
 */
export type StemSourceFacts = {
  source: StemSourceValue;
  label: string;
  description: string;
  separationModel: string | null;
  /** The artist's own lossless audio. A separated stem is never this, even stored as FLAC. */
  lossless: boolean;
};

export function stemSourceFacts(row: {
  type?: string | null;
  source?: string | null;
  separationModel?: string | null;
  mimeType?: string | null;
}): StemSourceFacts | null {
  const source = resolveStemSource(row);
  if (!source) return null;
  return {
    source,
    label: STEM_SOURCE_LABELS[source],
    description:
      source === "separated"
        ? `${STEM_SOURCE_DESCRIPTIONS.separated} ${separatedStemFormat(row.mimeType)}`
        : STEM_SOURCE_DESCRIPTIONS.official,
    separationModel:
      source === "separated" ? row.separationModel?.trim() || DEFAULT_SEPARATION_MODEL : null,
    lossless: source === "official",
  };
}

/** A part the ingestion worker separated from the mix (legacy rows included). */
export function isSeparatedStem(row: { type?: string | null; source?: string | null }): boolean {
  return resolveStemSource(row) === "separated";
}

/**
 * ADR-LD-11 §2 (#3134): a part separated from the mix by a model is not sold
 * as a file. It serves the mixer preview and Remix Studio; the artist's own
 * official stems are the product. Every rail that takes a payment and hands
 * over the audio (x402, the producer MCP tools, the agent purchase path)
 * answers with this refusal for a separated stem. Purchases made before the
 * rule stay honoured.
 */
export const SEPARATED_STEM_NOT_SOLD_CODE = "separated_stem_not_sold";
export const SEPARATED_STEM_NOT_SOLD_REFUSAL = {
  code: SEPARATED_STEM_NOT_SOLD_CODE,
  message:
    "This part was separated from the mix by a model, so it is not sold as a file. "
    + "Official stems uploaded by the artist can be bought. Separated parts are used in the mixer and in Remix Studio.",
} as const;

/**
 * Prisma filter for the stems a file-selling surface offers: official stems
 * and full-mix rows, never a separated part. A legacy row with no stored
 * source counts as separated, as in `resolveStemSource`.
 */
export const SOLD_AS_FILE_STEM_WHERE = {
  OR: [
    { source: "official" as const },
    { source: null, type: { in: [...MIX_STEM_TYPES] } },
  ],
};

/**
 * Whether a listing of this stem may carry this licence tier (#3134). The
 * Personal tier of a separated stem is the paid download, so it is not
 * listed. Its Remix tier stays: until the per-song remix licence exists
 * (#3136), that listing is how a person licenses the part for Remix Studio.
 * An official stem, a full-mix row and a stem not linked yet are unchanged.
 */
export function isTierListableForStem(
  stem: { type?: string | null; source?: string | null } | null | undefined,
  licenseType: unknown,
): boolean {
  if (!stem || !isSeparatedStem(stem)) return true;
  return String(licenseType ?? "").trim().toLowerCase() !== "personal";
}

/**
 * Answer of a download route to a holder whose licence of a separated stem
 * carries no file (`StemPurchase.deliversFile = false`, #3134).
 */
export const LICENSE_WITHOUT_FILE_REFUSAL = {
  code: "license_without_file",
  message:
    "This licence covers using the part in Remix Studio. It does not include the file: "
    + "separated parts are not delivered as downloads.",
} as const;

/** Refusal for a listing of a separated stem under the Personal tier. */
export const SEPARATED_STEM_PERSONAL_LISTING_MESSAGE =
  "A separated part is not sold for personal use, which would be a paid download. "
  + "List its Remix licence, or upload the official stem.";

/**
 * A lossless file buyers pay for: an official stem, or a separated stem stored
 * as FLAC. Public routes send a lossy copy of it, never the file itself. A
 * full-mix row is not a stem a buyer licenses and follows its own rules.
 */
export function isPaidLosslessStem(row: { source?: string | null; mimeType?: string | null }): boolean {
  return row.source === "official" || (row.source === "separated" && isLosslessStemMime(row.mimeType));
}

/** Separated stems are MP3 320 kbps unless the stored file says otherwise. */
function separatedStemFormat(mimeType: string | null | undefined): string {
  return isLosslessStemMime(mimeType)
    ? `Delivered as ${stemFileExtension(mimeType).toUpperCase()}.`
    : "Delivered as MP3 320 kbps.";
}

/**
 * The flat source fields a listing, receipt row or stem page shows (#1976):
 * `source` and `sourceLabel` for the badge, `separationModel` for the tooltip,
 * `mimeType` for the delivered format. Null source fields on a full-mix row.
 */
export function stemSourceFields(row: {
  type?: string | null;
  source?: string | null;
  separationModel?: string | null;
  mimeType?: string | null;
}) {
  const facts = stemSourceFacts(row);
  return {
    source: facts?.source ?? null,
    sourceLabel: facts?.label ?? null,
    separationModel: facts?.separationModel ?? null,
    lossless: facts?.lossless ?? false,
    mimeType: row.mimeType ?? null,
  };
}
