import { isEarningEligible } from "../catalog/ai-disclosure.policy";
import { STANDARD_LICENSE_TIERS, isSelfServeLicenseTier } from "./stem_license_tier";

export const LISTING_EXPIRING_SOON_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Stored status of an on-chain listing that Resonate indexes but refuses to
 * offer: the stem belongs to a fully AI-generated track (ADR-BM-5 amendment,
 * 2026-12-05). The row keeps the on-chain facts for audit; it is never
 * publicly purchasable.
 */
export const REFUSED_LISTING_STATUS = "refused";

/**
 * Status for a newly indexed listing, from the AI disclosure of the stem's
 * track. Fully AI-generated music is never sold, so its listings are stored
 * as refused instead of active. Unknown stems (not yet linked) stay active,
 * as before: mint authorization already refuses fully AI-generated stems.
 */
export function indexedListingStatus(trackAiDisclosureLevel: unknown): "active" | typeof REFUSED_LISTING_STATUS {
  return isEarningEligible(trackAiDisclosureLevel) ? "active" : REFUSED_LISTING_STATUS;
}

/**
 * Whether a listing's license tier is one Resonate still offers at a fixed
 * price (ADR-LD-12 §5, #3133). A standard tier that is by request only
 * (`commercial`) is indexed as refused, like a fully AI-generated stem: the
 * row keeps the on-chain facts, and it is never shown or quoted.
 */
export function isListableLicenseTier(licenseType: unknown): boolean {
  const key = String(licenseType ?? "").trim().toLowerCase();
  if (!(STANDARD_LICENSE_TIERS as readonly string[]).includes(key)) return true;
  return isSelfServeLicenseTier(key);
}

export type ListingLifecycleStatus =
  | "active"
  | "expiring_soon"
  | "expired"
  | "sold"
  | "cancelled"
  | "stale";

export type ListingLifecycleInput = {
  status: string;
  amount: bigint;
  expiresAt: Date;
  soldAt?: Date | null;
  cancelledAt?: Date | null;
};

export function deriveListingLifecycleStatus(
  listing: ListingLifecycleInput,
  now = new Date(),
): ListingLifecycleStatus {
  const status = listing.status.toLowerCase();
  if (status === "sold" || listing.soldAt || listing.amount <= 0n) return "sold";
  // A refused listing (fully AI-generated stem) was never live in Resonate,
  // so it reads as cancelled to the seller.
  if (status === "cancelled" || status === REFUSED_LISTING_STATUS || listing.cancelledAt) return "cancelled";
  if (status === "stale") return "stale";
  if (status === "expired" || listing.expiresAt <= now) return "expired";

  const expiringSoonAt = new Date(now.getTime() + LISTING_EXPIRING_SOON_WINDOW_MS);
  if (listing.expiresAt <= expiringSoonAt) return "expiring_soon";

  return "active";
}

export function isPubliclyPurchasableListing(
  listing: ListingLifecycleInput,
  now = new Date(),
) {
  return (
    listing.status.toLowerCase() === "active" &&
    listing.amount > 0n &&
    listing.expiresAt > now
  );
}

/**
 * Whether a listing's seller is the creator of the stem it sells. A license is
 * a receipt tied to its buyer, so only the creator lists a stem again: a buyer's
 * older resale listing can be cancelled, not relisted or edited. With no
 * recorded mint the seller is taken for the creator, so an artist is never
 * held back by a missing index row.
 */
export function isSellerStemCreator(
  sellerAddress: string,
  creatorAddress?: string | null,
): boolean {
  if (!creatorAddress) return true;
  return creatorAddress.toLowerCase() === sellerAddress.toLowerCase();
}
