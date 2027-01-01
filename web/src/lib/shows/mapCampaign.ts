import { DEFAULT_LOCALE } from "../../i18n/config";
import { formatCurrency } from "../../i18n/format";
import { API_BASE } from "../api";
import { getChainExplorerContractUrl } from "../explorer";
import { campaignMode } from "../showInterest";
import type { BackendShowCampaign } from "./api";
import type { Campaign, CampaignStatus } from "./campaign";

export function mapBackendCampaign(campaign: BackendShowCampaign, index = 0): Campaign {
  const decimals = campaign.paymentAssetDecimals ?? 2;
  const contractAddress = campaign.contractAddress ?? null;
  const visuals = (campaign.visuals ?? [])
    .map((visual) => ({
      id: visual.id,
      role: visual.role ?? "gallery",
      url: mediaUrl(visual.publicUrl, visual.artworkRevision),
      artworkRevision: visual.artworkRevision ?? null,
      sortOrder: visual.sortOrder ?? 0,
      caption: visual.caption ?? null,
      credit: visual.credit ?? null,
    }))
    .filter((visual) => visual.url);
  const heroVisual = visuals.find((visual) => visual.role === "hero");
  const cardVisual = visuals.find((visual) => visual.role === "card");
  return {
    id: campaign.slug,
    backendId: campaign.id,
    rawStatus: campaign.status,
    campaignLevel: campaign.campaignLevel ?? "signal",
    mode: campaignMode(campaign.mode),
    artistAuthorityStatus: campaign.artistAuthorityStatus ?? "none",
    authorityCredentialId: campaign.authorityCredentialId ?? null,
    authorityEvidenceBundleId: campaign.authorityEvidenceBundleId ?? null,
    beneficiaryAddress: campaign.beneficiaryAddress ?? null,
    beneficiaryType: campaign.beneficiaryType ?? null,
    artistName: campaign.artistDisplayName,
    artistId: campaign.artistId ?? null,
    sourceReleaseId: campaign.sourceReleaseId ?? null,
    artistSlug: slugify(campaign.artistDisplayName),
    artistImage: mediaUrl(campaign.artist?.imageUrl),
    artistSummary: campaign.artist?.summary ?? null,
    artistLinks: stringRecord(campaign.artist?.socialLinks),
    isSample: booleanField(campaign.metadata, "fixture"),
    title: campaign.title,
    city: campaign.city,
    country: campaign.country,
    venue: campaign.venueTarget ?? undefined,
    targetDate: campaign.targetDate ?? addDaysFrom(campaign.deadline, 120),
    deadline: campaign.deadline,
    bookingDeadline: campaign.bookingDeadline ?? null,
    goalCents: unitsToCents(campaign.goalAmountUnits, decimals),
    raisedCents: unitsToCents(campaign.raisedAmountUnits, decimals),
    currency: campaign.currency === "EUR" ? "EUR" : "USD",
    paymentAssetSymbol: campaign.paymentAssetSymbol ?? "USDC",
    paymentAssetDecimals: decimals,
    chainId: campaign.chainId ?? null,
    releasePolicy: campaign.releasePolicy ?? null,
    depositReleaseBps: campaign.depositReleaseBps ?? null,
    disputeWindowSeconds: campaign.disputeWindowSeconds ?? null,
    onChainStatus: campaign.onChainStatus ?? null,
    totalRefundedUnits: campaign.totalRefundedUnits ?? null,
    totalReleasedUnits: campaign.totalReleasedUnits ?? null,
    feeBps: Number.isSafeInteger(campaign.feeBps) ? campaign.feeBps : null,
    totalFeePaidUnits: campaign.totalFeePaidUnits ?? campaign.totalFeePaid ?? null,
    campaignFeeBreakdown: campaign.campaignFeeBreakdown ?? null,
    disputeStatus: campaign.disputeStatus ?? null,
    disputeWindowClosesAt: campaign.disputeWindowClosesAt ?? null,
    // Managed-read-only; undefined on the public read. The mapper passes them
    // through so getManagedShowCampaign surfaces them in the operator panel.
    bookingEvidenceBundleId: campaign.bookingEvidenceBundleId ?? null,
    fulfillmentEvidenceBundleId: campaign.fulfillmentEvidenceBundleId ?? null,
    disputes: Array.isArray(campaign.disputes) ? campaign.disputes : [],
    backerCount: campaign.uniqueBackerCount ?? campaign.confirmedPledgeCount ?? 0,
    thresholdBackers: campaign.minimumBackers ?? 0,
    heroImage: heroVisual?.url || mediaUrl(campaign.heroImageUrl),
    cardImage: cardVisual?.url || mediaUrl(campaign.cardImageUrl) || mediaUrl(campaign.heroImageUrl),
    visuals,
    status: mapBackendStatus(campaign.status),
    featured: index === 0,
    contractAddress,
    escrowContractAddress: campaign.contractAddress ?? null,
    contractCampaignId: campaign.contractCampaignId ?? null,
    paymentTokenAddress: campaign.paymentTokenAddress ?? null,
    etherscanUrl: getChainExplorerContractUrl(
      campaign.chainId,
      contractAddress,
      process.env.NEXT_PUBLIC_SHOWS_EXPLORER_BASE_URL,
    ),
    tagline: campaign.description || campaign.title,
    tiers: (campaign.tiers ?? []).map((tier) => ({
      id: tier.id,
      title: tier.title,
      description: tier.description ?? undefined,
      amountCents: unitsToCents(tier.amountUnits, tier.paymentAssetDecimals ?? decimals),
      currency: tier.currency === "EUR" ? "EUR" : "USD",
      paymentAssetSymbol: tier.paymentAssetSymbol ?? campaign.paymentAssetSymbol ?? "USDC",
    })),
  };
}

function mediaUrl(value?: string | null, artworkRevision?: number | null): string {
  if (!value) return "";
  let resolved = value;
  if (!/^https?:\/\//i.test(value) && !value.startsWith("data:") && !value.startsWith("blob:")) {
    resolved = `${API_BASE}${value.startsWith("/") ? value : `/${value}`}`;
  }

  if (!Number.isInteger(artworkRevision) || (artworkRevision ?? 0) <= 0) {
    return resolved;
  }

  try {
    const url = new URL(resolved);
    const apiUrl = new URL(API_BASE);
    // Only version the canonical Shows visual family. Other media fields use
    // this mapper too, but their URLs are outside the mutable visual contract.
    if (
      url.origin === apiUrl.origin
      && /\/shows\/campaigns\/[^/]+\/visuals\/[^/]+$/.test(url.pathname)
      && !/\/v[1-9]\d*$/.test(url.pathname)
    ) {
      url.pathname = `${url.pathname}/v${artworkRevision}`;
      return url.toString();
    }
  } catch {
    // Preserve the original resolved URL when a legacy media value is malformed.
  }
  return resolved;
}

function stringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

function booleanField(value: unknown, field: string): boolean {
  return Boolean(value && typeof value === "object" && !Array.isArray(value) && (value as Record<string, unknown>)[field] === true);
}

function unitsToCents(amountUnits: string, decimals: number): number {
  try {
    const units = BigInt(amountUnits);
    if (decimals >= 2) {
      const divisor = 10n ** BigInt(decimals - 2);
      return Number(units / divisor);
    }
    return Number(units * (10n ** BigInt(2 - decimals)));
  } catch {
    return 0;
  }
}

function addDaysFrom(iso: string, days: number): string {
  const date = new Date(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString();
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function mapBackendStatus(status: string): CampaignStatus {
  if (status === "funded") return "funded";
  if (["cancelled", "refund_available", "refunded"].includes(status)) return "refunded";
  if (["booking_confirmed", "deposit_released", "fulfilled", "released"].includes(status)) {
    return "booked";
  }
  return "active";
}

/**
 * Format a cents amount like 6_720_000 → "€67,200" (no fractional part
 * for the progress readout; the pledge flow will render cents later).
 */
export function formatMoney(cents: number, currency: Campaign["currency"], locale: string = DEFAULT_LOCALE): string {
  return formatCurrency(Math.floor(cents / 100), currency, locale, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

/**
 * Format a cents amount compact: 6_720_000 → "€67.2k" in English. Other
 * locales use Intl's compact notation ("67,2 k €" in French).
 */
export function formatMoneyCompact(cents: number, currency: Campaign["currency"], locale: string = DEFAULT_LOCALE): string {
  const amount = cents / 100;
  const symbol = currency === "EUR" ? "€" : "$";
  if (amount >= 1000 && !locale.startsWith("en")) {
    return formatCurrency(amount, currency, locale, {
      notation: "compact",
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
    });
  }
  if (amount >= 1000) {
    const k = amount / 1000;
    // 67.2 → "67.2", 80 → "80"
    const display = k >= 100 || k % 1 === 0 ? k.toFixed(0) : k.toFixed(1);
    return `${symbol}${display}k`;
  }
  return formatCurrency(amount, currency, locale, { maximumFractionDigits: 2, minimumFractionDigits: 0 });
}

/**
 * Clamp a 0-1 progress ratio from raised/goal.
 */
export function progressRatio(c: Campaign): number {
  if (c.goalCents <= 0) return 0;
  return Math.max(0, Math.min(1, c.raisedCents / c.goalCents));
}

/**
 * Integer days between now and the deadline, clamped to 0.
 */
export function daysUntil(deadlineIso: string, now: number = Date.now()): number {
  const diff = new Date(deadlineIso).getTime() - now;
  return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
}
