/**
 * Standard stem license tiers and their order (docs/rfc/business-model.md).
 *
 * `personal` < `remix` < `commercial`: each tier includes the rights of the one
 * below it. `sync`, `sample` and `broadcast` have no standard terms, so they
 * never count as a standard tier.
 *
 * Shared by the collection endpoint (Library › Stems shows the best tier a
 * holder owns, #2042) and crate export (#1965), so both rank tiers the same way.
 */
export const STANDARD_LICENSE_TIERS = ["personal", "remix", "commercial"] as const;
export type StandardLicenseTier = (typeof STANDARD_LICENSE_TIERS)[number];

/**
 * Tiers a person or an agent can buy at checkout (ADR-LD-12 §5, #3133).
 *
 * `commercial` is not among them: use in adverts, films or branded content is
 * priced by who uses it, so it is a request to the artist and never a fixed
 * price. A Commercial licence bought before this rule stays valid under its
 * terms, which is why `STANDARD_LICENSE_TIERS` still ranks it.
 */
export const SELF_SERVE_LICENSE_TIERS = ["personal", "remix"] as const;
export type SelfServeLicenseTier = (typeof SELF_SERVE_LICENSE_TIERS)[number];

export function isSelfServeLicenseTier(
  licenseType: string | null | undefined,
): licenseType is SelfServeLicenseTier {
  return (SELF_SERVE_LICENSE_TIERS as readonly string[]).includes(
    String(licenseType ?? "").trim().toLowerCase(),
  );
}

/** Stable refusal code for a tier that is by request only. */
export const LICENSE_BY_REQUEST_CODE = "license_by_request";
export const LICENSE_BY_REQUEST_MESSAGE =
  "Business use is by request. Ask the artist: say who you are, what the project is and where it will be shown. Nothing is sold for business use at a fixed price.";

/** Thrown by a selling path asked for a tier that is by request only. */
export class LicenseByRequestError extends Error {
  readonly code = LICENSE_BY_REQUEST_CODE;
  constructor(readonly licenseType: string) {
    super(LICENSE_BY_REQUEST_MESSAGE);
    this.name = "LicenseByRequestError";
  }
}

/** Refuse to quote or sell a tier that is by request only. */
export function assertSelfServeLicenseTier(licenseType: string | null | undefined): void {
  if (!isSelfServeLicenseTier(licenseType)) {
    throw new LicenseByRequestError(String(licenseType ?? ""));
  }
}

/** The highest standard tier among `licenseTypes`, or null when none is standard. */
export function bestStandardLicenseTier(
  licenseTypes: Iterable<string>,
): StandardLicenseTier | null {
  const owned = new Set<string>(licenseTypes);
  for (const tier of [...STANDARD_LICENSE_TIERS].reverse()) {
    if (owned.has(tier)) return tier;
  }
  return null;
}

/**
 * What each standard tier lets the buyer do, in plain words (#1976, ADR-TE-7:
 * a stem purchase sells a license; the audio file is how it is delivered). Shown
 * on the listing, the quote and the receipt next to the license name. These are
 * summaries of the licence terms in the buy window; they add no right.
 */
export const STEM_LICENSE_PLAIN_TERMS: Readonly<Record<StandardLicenseTier, string>> = {
  personal:
    "For your own listening and private use. You may not publish, share or monetize anything made with the stem.",
  remix:
    "Use the stem in a remix, mashup or new composition and publish it on Resonate, with credit to the original artist. Releasing it elsewhere, selling it and publishing the stem on its own are not included.",
  // Shown to people who hold a Commercial licence bought before 2026-12
  // (#3133). It is no longer sold: business use is a request to the artist.
  commercial:
    "Use the stem in monetized content such as ads, films, podcasts, live shows and branded content, with credit as agreed.",
};

/** The plain-words terms of a license key, or null for a tier with no standard terms. */
export function plainLicenseTerms(licenseType: string | null | undefined): string | null {
  const key = String(licenseType ?? "").trim().toLowerCase();
  return (STANDARD_LICENSE_TIERS as readonly string[]).includes(key)
    ? STEM_LICENSE_PLAIN_TERMS[key as StandardLicenseTier]
    : null;
}
