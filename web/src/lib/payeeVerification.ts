/**
 * #2895 Settings → Get paid: words and helpers for the payment provider's
 * identity check. Kept apart from the panel so every status is unit-tested.
 */
import { ApiRequestError, type PayeeVerificationStatus } from "./api";

/** Countries offered in the picker. The provider has the last word; an unsupported one gets a clear message. */
export const PAYEE_COUNTRIES = [
  "AT", "AU", "BE", "BG", "BR", "CA", "CH", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GB",
  "GR", "HK", "HR", "HU", "IE", "IT", "JP", "LI", "LT", "LU", "LV", "MT", "MX", "MY", "NL", "NO",
  "NZ", "PL", "PT", "RO", "SE", "SG", "SI", "SK", "TH", "US",
] as const;

export function countryName(code: string, locale?: string): string {
  try {
    return new Intl.DisplayNames(locale ? [locale] : undefined, { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Countries sorted by their name in the reader's language. */
export function payeeCountryOptions(locale?: string): Array<{ code: string; name: string }> {
  return PAYEE_COUNTRIES.map((code) => ({ code, name: countryName(code, locale) })).sort((a, b) =>
    a.name.localeCompare(b.name, locale),
  );
}

export const PAYEE_STATUS_CHIP: Record<PayeeVerificationStatus, { label: string; tone: string }> = {
  not_started: { label: "Not started", tone: "neutral" },
  pending: { label: "In progress", tone: "pending" },
  needs_more: { label: "Needs more", tone: "warning" },
  verified: { label: "Verified", tone: "good" },
  refused: { label: "Not verified", tone: "warning" },
};

const ERROR_TEXT: Record<string, string> = {
  payee_verification_unavailable: "Identity checks aren't open on this deployment yet.",
  country_not_supported: "Our payment provider can't verify accounts from this country yet.",
  invalid_country: "Choose the country you live in.",
  payee_verification_refused: "The payment provider could not verify this account. Contact support to review it.",
};

export function describePayeeError(error: unknown): string {
  if (error instanceof ApiRequestError) {
    const details = error.details;
    const code = details && typeof details === "object" ? (details as { code?: unknown }).code : null;
    if (typeof code === "string" && ERROR_TEXT[code]) return ERROR_TEXT[code];
  }
  return "Something went wrong. Please try again.";
}
