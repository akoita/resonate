/**
 * Resonate Shows — fan-funded artist-booking campaigns.
 *
 * This module defines the UI campaign shape used by the home page and the
 * `/shows` routes. Async reads hit the backend Shows API first and fall back
 * to seeded campaign data for local demos and offline UI tests.
 */

import { DEFAULT_LOCALE } from "../i18n/config";
import { formatCurrency, formatNumber } from "../i18n/format";
import { ADMIN_STEP_UP_HEADER, API_BASE, ApiRequestError, viewerAuthHeaders, type Release } from "./api";
import { artistProfileHref, catalogArtistHref } from "./artistRoutes";
import { getChainExplorerContractUrl } from "./explorer";
import { campaignMode, type ShowCampaignMode } from "./showInterest";

export type CampaignStatus = "active" | "funded" | "refunded" | "booked";
export type CampaignListScope = "all";
export type CampaignListStatus =
  | "active"
  | "funded"
  | "booking_confirmed"
  | "deposit_released"
  | "fulfilled"
  | "released"
  | "cancelled"
  | "refund_available"
  | "refunded";

export type CampaignListOptions = {
  scope?: CampaignListScope;
  status?: CampaignListStatus;
};

export interface CampaignTier {
  id: string;
  title: string;
  description?: string;
  amountCents: number;
  currency: "EUR" | "USD";
  paymentAssetSymbol: string;
}

export interface CampaignVisual {
  id: string;
  role: string;
  url: string;
  artworkRevision?: number | null;
  sortOrder: number;
  caption?: string | null;
  credit?: string | null;
}

// #949/#950 operator-scoped managed read: a dispute as the operator sees it
// (reason / operator note / initiator — withheld from the public DTO).
export interface ShowCampaignDispute {
  id: string;
  status: string;
  outcome?: string | null;
  reason?: string | null;
  operatorNote?: string | null;
  initiatorRole?: string | null;
  createdAt?: string | null;
  resolvedAt?: string | null;
}

export interface CampaignFeeBreakdown {
  feeBps: number | null;
  totalFeePaidUnits: string;
  grossReleasedUnits: string;
  netReleasedToArtistUnits: string;
  estimatedFeeAtGoalUnits: string | null;
  estimatedNetToArtistAtGoalUnits: string | null;
  feeChargedOnlyOnSuccessfulRelease: boolean;
  refundFeeUnits: string;
}

export interface Campaign {
  id: string;
  backendId: string;
  rawStatus: string;
  campaignLevel: string;
  /** #2668: "interest" collects "I would come" declarations instead of pledges. */
  mode?: ShowCampaignMode;
  artistAuthorityStatus: string;
  authorityCredentialId?: string | null;
  authorityEvidenceBundleId?: string | null;
  beneficiaryAddress?: string | null;
  beneficiaryType?: string | null;
  artistName: string;
  artistId?: string | null;
  sourceReleaseId?: string | null;
  artistSlug: string;
  artistImage: string;
  artistSummary?: string | null;
  artistLinks: Record<string, string>;
  isSample: boolean;
  title: string;
  city: string;
  country: string;
  venue?: string;
  targetDate: string;     // ISO — when the show would happen
  deadline: string;       // ISO — funding deadline (drives countdown)
  bookingDeadline?: string | null;
  goalCents: number;
  raisedCents: number;
  currency: "EUR" | "USD";
  // #949 trust/terms fields from the public DTO.
  paymentAssetSymbol?: string | null;
  paymentAssetDecimals?: number | null;
  chainId?: number | null;
  releasePolicy?: string | null;
  depositReleaseBps?: number | null;
  disputeWindowSeconds?: number | null;
  onChainStatus?: string | null;
  totalRefundedUnits?: string | null;
  totalReleasedUnits?: string | null;
  feeBps?: number | null;
  totalFeePaidUnits?: string | null;
  campaignFeeBreakdown?: CampaignFeeBreakdown | null;
  // #950 fan-visible dispute state (no operator notes / reason / initiator).
  disputeStatus?: string | null;
  disputeWindowClosesAt?: string | null;
  // #949 operator-scoped managed read only (GET /shows/campaigns/:id/manage).
  // Absent on the public read; populated by getManagedShowCampaign.
  bookingEvidenceBundleId?: string | null;
  fulfillmentEvidenceBundleId?: string | null;
  disputes?: ShowCampaignDispute[];
  backerCount: number;
  thresholdBackers: number;
  heroImage: string;      // optional; empty string → gradient placeholder
  cardImage: string;
  visuals: CampaignVisual[];
  status: CampaignStatus;
  featured: boolean;
  // Campaign-specific escrow identity and chain-aware explorer link. Backend
  // campaigns without a deployed escrow intentionally leave these absent.
  contractAddress?: string | null;
  escrowContractAddress?: string | null;
  contractCampaignId?: string | null;
  paymentTokenAddress?: string | null;
  etherscanUrl?: string;
  // Short pitch shown on the hero + detail page.
  tagline: string;
  tiers: CampaignTier[];
}

export const NON_ACTIONABLE_CAMPAIGN_RAW_STATUSES = new Set([
  "refund_available",
  "cancelled",
  "failed",
  "refunded",
  "released",
]);

/**
 * An `active` campaign whose pledge deadline has passed missed its goal and
 * can no longer take pledges, even before its lifecycle moves it to refunds.
 * Funded/booked campaigns are unaffected: their deadline passing is success.
 */
export function isPledgeWindowClosed(
  campaign: Pick<Campaign, "rawStatus"> & Partial<Pick<Campaign, "deadline">>,
  nowMs: number = Date.now(),
): boolean {
  if (campaign.rawStatus !== "active" || !campaign.deadline) return false;
  const deadlineMs = new Date(campaign.deadline).getTime();
  return Number.isFinite(deadlineMs) && deadlineMs <= nowMs;
}

export function isActionableCampaign(
  campaign: Pick<Campaign, "rawStatus"> & Partial<Pick<Campaign, "deadline">>,
  nowMs: number = Date.now(),
): boolean {
  return !NON_ACTIONABLE_CAMPAIGN_RAW_STATUSES.has(campaign.rawStatus)
    && !isPledgeWindowClosed(campaign, nowMs);
}

export function filterActionableCampaigns<
  T extends Pick<Campaign, "rawStatus"> & Partial<Pick<Campaign, "deadline">>,
>(campaigns: T[], nowMs: number = Date.now()): T[] {
  return campaigns.filter((campaign) => isActionableCampaign(campaign, nowMs));
}

export type CampaignStatusBadge = {
  label: string;
  tone: "neutral" | "warning" | "danger";
};

export function campaignStatusBadge(campaign: Pick<Campaign, "rawStatus">): CampaignStatusBadge | null {
  switch (campaign.rawStatus) {
    case "cancelled":
      return { label: "Cancelled - refunds open", tone: "danger" };
    case "refund_available":
      return { label: "Refunds open", tone: "warning" };
    case "refunded":
      return { label: "Refunded", tone: "neutral" };
    case "released":
      return { label: "Released", tone: "neutral" };
    case "failed":
      return { label: "Failed - refunds open", tone: "warning" };
    default:
      return null;
  }
}

export function campaignDisplayTitle(campaign: Pick<Campaign, "title" | "artistName" | "city">): string {
  return campaign.title?.trim() || `${campaign.artistName} in ${campaign.city}`;
}

/**
 * Where a campaign's artist lives in the app: the artist's Resonate profile
 * when the campaign is linked to one, otherwise the catalog credit page for
 * the campaign's free-text artist name.
 */
export function campaignArtistHref(campaign: Pick<Campaign, "artistName"> & Partial<Pick<Campaign, "artistId">>): string {
  return campaign.artistId
    ? artistProfileHref(campaign.artistId)
    : catalogArtistHref(campaign.artistName.trim());
}

/** Canonical public campaign URL; the frontend `Campaign.id` is the slug. */
export function campaignHref(campaign: Pick<Campaign, "id">): string {
  return `/shows/${encodeURIComponent(campaign.id)}`;
}

export function campaignEditHref(campaign: Pick<Campaign, "id">): string {
  return `${campaignHref(campaign)}/edit`;
}

/**
 * #2130: the public read resolves a campaign by slug or internal id, so a
 * route reached by id (e.g. after a draft save) resolves too. Returns the
 * slug URL to redirect to when the decoded route param is not the slug, or
 * null when the request is already canonical.
 */
export function canonicalCampaignRedirect(
  requestedId: string,
  campaign: Pick<Campaign, "id">,
  suffix: "" | "/edit" = "",
): string | null {
  if (requestedId === campaign.id) return null;
  return `${campaignHref(campaign)}${suffix}`;
}

export type ArtistCampaignIdentity = {
  artistId?: string | null;
  artistName?: string | null;
};

const LIVE_CAMPAIGN_STATUS_RANK: Record<string, number> = {
  active: 0,
  funded: 1,
  booking_confirmed: 2,
  deposit_released: 2,
  fulfilled: 3,
};

/**
 * The still-actionable show campaigns for one artist, most relevant first.
 *
 * A campaign matches on artist profile id when both sides have one — two
 * different profiles never match, even with identical names. Name matching
 * (case/whitespace-insensitive, exact) is only the fallback for campaigns or
 * artists that carry no profile id. Order: id matches before name matches,
 * then campaigns still taking pledges before funded/booked ones, then the
 * nearest pledge deadline.
 */
export function findArtistCampaigns<
  T extends Pick<Campaign, "rawStatus" | "artistName"> & Partial<Pick<Campaign, "artistId" | "deadline">>,
>(campaigns: T[], artist: ArtistCampaignIdentity, nowMs: number = Date.now()): T[] {
  const artistId = artist.artistId?.trim() || null;
  const artistName = normalizedArtistCredit(artist.artistName);
  if (!artistId && !artistName) return [];

  const matches: Array<{ campaign: T; byId: boolean; index: number }> = [];
  filterActionableCampaigns(campaigns, nowMs).forEach((campaign, index) => {
    const campaignArtistId = campaign.artistId?.trim() || null;
    if (artistId && campaignArtistId) {
      if (campaignArtistId === artistId) matches.push({ campaign, byId: true, index });
      return;
    }
    if (artistName && normalizedArtistCredit(campaign.artistName) === artistName) {
      matches.push({ campaign, byId: false, index });
    }
  });

  const deadlineMs = (campaign: T) => {
    const value = campaign.deadline ? new Date(campaign.deadline).getTime() : Number.NaN;
    return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
  };
  return matches
    .sort((left, right) =>
      Number(right.byId) - Number(left.byId)
      || (LIVE_CAMPAIGN_STATUS_RANK[left.campaign.rawStatus] ?? 4)
        - (LIVE_CAMPAIGN_STATUS_RANK[right.campaign.rawStatus] ?? 4)
      || deadlineMs(left.campaign) - deadlineMs(right.campaign)
      || left.index - right.index)
    .map((match) => match.campaign);
}

/**
 * The artist identity a release's show campaigns are keyed on — the same
 * credited-profile resolution the campaign creator uses to link a campaign
 * to a catalog artist (never the uploader when the credit names someone else).
 */
export function releaseCampaignArtistIdentity(
  release: Pick<Release, "primaryArtist" | "artist" | "artistCredits">,
): { artistId: string | null; artistName: string } {
  const mainCredit = mainReleaseCredits(release)[0];
  return {
    artistId: releaseCreditProfileId(release),
    artistName: mainCredit?.displayName.trim()
      || release.primaryArtist?.trim()
      || release.artist?.displayName?.trim()
      || "",
  };
}

export function campaignDisplayInitial(campaign: Pick<Campaign, "title" | "artistName" | "city">): string {
  return (campaignDisplayTitle(campaign)[0] ?? "?").toUpperCase();
}

export function campaignRouteCode(campaign: Pick<Campaign, "title" | "city">): string {
  const titleCode = slugify(campaign.title || "")
    .replace(new RegExp(`-?in-${slugify(campaign.city)}$`), "")
    .slice(0, 3)
    .toUpperCase();
  const cityCode = campaign.city.slice(0, 3).toUpperCase();
  return `${titleCode || "SHW"}-${cityCode}`;
}

export function campaignVisualEndpoint(
  campaign: Pick<Campaign, "backendId">,
  slot: "card" | "hero",
): string {
  return campaign.backendId
    ? `${API_BASE}/shows/campaigns/${encodeURIComponent(campaign.backendId)}/visuals/${slot}`
    : "";
}

// ============ #949 trust / terms / pledge presentation helpers ============

export type CampaignTrustTone = "neutral" | "info" | "positive" | "warning" | "danger";

export type CampaignTrustState = {
  key:
    | "demand_signal"
    | "provisional"
    | "authorized_escrow"
    | "authority_revoked"
    | "refund_available"
    | "cancelled";
  label: string;
  tone: CampaignTrustTone;
  /** Short, honest description — never implies a guaranteed ticket. */
  description: string;
};

/**
 * Derive the fan-facing trust state from campaign level + backend status +
 * artist-authority status. Order matters: terminal/refund states win, then
 * authority problems, then the escrow ladder.
 */
export function campaignTrustState(
  campaign: Pick<
    Campaign,
    "campaignLevel" | "rawStatus" | "artistAuthorityStatus"
  >,
): CampaignTrustState {
  const level = campaign.campaignLevel;
  const status = campaign.rawStatus;
  const authority = campaign.artistAuthorityStatus;

  if (status === "cancelled") {
    return {
      key: "cancelled",
      label: "Cancelled",
      tone: "danger",
      description: "This campaign was cancelled. Pledged funds are refundable.",
    };
  }
  if (status === "refund_available" || status === "refunded") {
    return {
      key: "refund_available",
      label: "Refund available",
      tone: "warning",
      description:
        "Funding conditions were not met. Backers can claim a refund of their pledge.",
    };
  }
  if (authority === "revoked" || authority === "expired" || authority === "rejected") {
    return {
      key: "authority_revoked",
      label: "Artist approval withdrawn",
      tone: "danger",
      description:
        "The artist's approval is no longer valid, so this campaign can't take pledges.",
    };
  }
  if (level === "signal") {
    return {
      key: "demand_signal",
      label: "Fan request",
      tone: "neutral",
      description:
        "Fans are asking for this show. No money is collected and nothing is booked yet.",
    };
  }
  if (
    level === "active_escrow_campaign" &&
    (authority === "artist_authorized" || authority === "trusted_source_authorized")
  ) {
    return {
      key: "authorized_escrow",
      label: "Artist approved",
      tone: "positive",
      description:
        "The artist approved this campaign. Pledges are held safely and only paid out once the show is booked and played.",
    };
  }
  return {
    key: "provisional",
    label: "Awaiting artist approval",
    tone: "info",
    description:
      "Pledging opens once Resonate confirms that the artist or their team approves this campaign.",
  };
}

export type CampaignPledgeAvailability = {
  /** True only when the backend would accept a new pledge. */
  open: boolean;
  key:
    | "open"
    | "pending_authority"
    | "not_authorized"
    | "signal"
    | "escrow_unavailable"
    | "closed_refund"
    | "cancelled"
    | "closed"
    | "deadline_passed";
  /** Short heading for the empty state (unused when `open`). */
  title: string;
  /** Honest one-liner explaining why pledging is/ isn't open. */
  message: string;
};

/**
 * Mirror the backend's `ensurePledgeableCampaign` so the pledge panel shows an
 * honest empty state instead of a live form that would only error on submit.
 * Order matches the trust ladder: terminal/refund first, then authority
 * problems, then the escrow-readiness gate. Deliberately time-independent
 * unless the caller passes `nowMs` — callers pass it only after mount so
 * SSR/CSR stay deterministic. The server always rejects expired-deadline
 * pledges.
 */
export function campaignPledgeAvailability(
  campaign: Pick<
    Campaign,
    | "campaignLevel"
    | "rawStatus"
    | "artistAuthorityStatus"
    | "beneficiaryAddress"
    | "beneficiaryType"
    | "contractAddress"
    | "contractCampaignId"
  > & Partial<Pick<Campaign, "deadline">>,
  nowMs?: number,
): CampaignPledgeAvailability {
  const status = campaign.rawStatus;
  const level = campaign.campaignLevel;
  const authority = campaign.artistAuthorityStatus;
  const authorized =
    authority === "artist_authorized" || authority === "trusted_source_authorized";

  if (status === "cancelled") {
    return {
      open: false,
      key: "cancelled",
      title: "Pledging closed",
      message: "This campaign was cancelled. If you backed it, you can claim a refund below.",
    };
  }
  if (status === "refund_available" || status === "refunded") {
    return {
      open: false,
      key: "closed_refund",
      title: "Pledging closed",
      message:
        "Funding conditions weren't met. Backers can claim any refund still available below.",
    };
  }
  if (authority === "revoked" || authority === "expired" || authority === "rejected") {
    return {
      open: false,
      key: "not_authorized",
      title: "Not open for pledging",
      message:
        "The artist's approval isn't valid for this campaign, so it can't take pledges.",
    };
  }
  if (level === "signal") {
    return {
      open: false,
      key: "signal",
      title: "Fans are asking for this show",
      message:
        "No money is collected yet. Pledging opens only if the artist approves the campaign.",
    };
  }
  if (
    level !== "active_escrow_campaign" ||
    !authorized ||
    !campaign.beneficiaryAddress ||
    !campaign.beneficiaryType
  ) {
    return {
      open: false,
      key: "pending_authority",
      title: "Awaiting artist approval",
      message:
        "Pledging opens once Resonate confirms the artist approves this campaign and its terms are fixed.",
    };
  }
  if (!campaign.contractAddress || !campaign.contractCampaignId) {
    return {
      open: false,
      key: "escrow_unavailable",
      title: "Not taking pledges yet",
      message:
        "Pledging opens once the secure account that holds this campaign's pledges is set up and checked.",
    };
  }
  if (status !== "active") {
    return {
      open: false,
      key: "closed",
      title: "Pledging closed",
      message: "This campaign isn't accepting new pledges right now.",
    };
  }
  if (nowMs !== undefined && isPledgeWindowClosed(campaign, nowMs)) {
    return {
      open: false,
      key: "deadline_passed",
      title: "Pledging closed",
      message: "The pledge window for this campaign has ended, so it can't take new pledges.",
    };
  }
  return { open: true, key: "open", title: "", message: "" };
}

export function chainName(chainId?: number | null): string {
  switch (chainId) {
    case 1:
      return "Ethereum";
    case 11155111:
      return "Sepolia";
    case 84532:
      return "Base Sepolia";
    case 421614:
      return "Arbitrum Sepolia";
    case 31337:
    case 1337:
      return "Local";
    default:
      return chainId ? `Chain ${chainId}` : "—";
  }
}

// #1356: client-side mirror of the escrow's activation-time deadline rules
// (ShowCampaignEscrow.createCampaign reverts InvalidDeadline when
// `deadline <= now || bookingDeadline <= deadline`). The backend stays the
// source of truth; this is UX so the operator sees the problem before submit.
// Inputs are datetime-local strings (or ISO); returns a field-keyed error map.
export type CampaignDeadlineErrors = {
  deadline?: string;
  bookingDeadline?: string;
};

export function validateCampaignDeadlines(
  input: { deadline?: string | null; bookingDeadline?: string | null },
  now: number = Date.now(),
): CampaignDeadlineErrors {
  const errors: CampaignDeadlineErrors = {};
  const deadlineMs = input.deadline ? new Date(input.deadline).getTime() : NaN;
  const bookingMs = input.bookingDeadline ? new Date(input.bookingDeadline).getTime() : NaN;

  if (input.deadline) {
    if (Number.isNaN(deadlineMs)) {
      errors.deadline = "Enter a valid funding deadline.";
    } else if (deadlineMs <= now) {
      errors.deadline = "Funding deadline must be in the future.";
    }
  }

  if (input.bookingDeadline && !Number.isNaN(bookingMs)) {
    if (Number.isNaN(deadlineMs)) {
      // can't compare yet — the deadline error above already flags the problem
    } else if (bookingMs <= deadlineMs) {
      errors.bookingDeadline = "Booking deadline must be after the funding deadline.";
    }
  } else if (input.bookingDeadline && Number.isNaN(bookingMs)) {
    errors.bookingDeadline = "Enter a valid booking deadline.";
  }

  return errors;
}

export function releasePolicyLabel(policy?: string | null): string {
  switch (policy) {
    case "refund_only_until_booking":
      return "Refundable until the booking is confirmed";
    case "staged_release":
      return "Part paid at booking, the rest after the show";
    case "manual_ops_release":
      return "Paid out by Resonate after review";
    default:
      return "Refunded if the show isn't booked";
  }
}

export function formatCampaignFeePercent(feeBps?: number | null): string | null {
  if (feeBps == null || !Number.isSafeInteger(feeBps) || feeBps <= 0) return null;
  const percent = feeBps / 100;
  const display = Number.isInteger(percent)
    ? percent.toFixed(0)
    : percent.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
  return `${display}%`;
}

export function campaignFeeNotice(campaign: Pick<Campaign, "feeBps">): string | null {
  const percent = formatCampaignFeePercent(campaign.feeBps);
  if (!percent) return null;
  return `A ${percent} platform fee applies only if the campaign is funded — deducted from the artist payout at release. If the campaign fails, you are refunded 100%.`;
}

/**
 * #2150: plain-language warning that a refund after a deposit release is
 * smaller than the pledge. The escrow releases the deposit once (a fixed
 * `depositReleaseBps` share of everything pledged, only after booking is
 * confirmed) and a later refund pays each backer a pro-rata share of what is
 * left, so the remaining share is `100% - deposit%`. Pro-rata rounding can
 * shave a fraction of a cent, hence "about". Returns null when the campaign
 * has no deposit release (refunds are then always the full pledge) or the
 * share is unknown or invalid.
 */
export function refundDisclosure(campaign: Pick<Campaign, "depositReleaseBps">): string | null {
  const bps = campaign.depositReleaseBps;
  if (bps == null || !Number.isSafeInteger(bps) || bps <= 0 || bps >= 10_000) return null;
  const released = formatCampaignFeePercent(bps);
  const remaining = formatCampaignFeePercent(10_000 - bps);
  if (!released || !remaining) return null;
  return `Once the booking is confirmed, ${released} of the money pledged can be released to the artist as a deposit. If the show is cancelled after that, refunds share only what is left: you would get back about ${remaining} of your pledge.`;
}

export function maskAddress(address?: string | null): string {
  if (!address) return "—";
  const value = address.trim();
  if (value.length <= 12) return value;
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

function formatDisputeWindow(seconds: number | null | undefined, locale: string): string {
  if (!seconds || seconds <= 0) return "—";
  const days = Math.floor(seconds / 86_400);
  if (days >= 1) return formatNumber(days, locale, { style: "unit", unit: "day", unitDisplay: "long" });
  const hours = Math.max(1, Math.floor(seconds / 3_600));
  return formatNumber(hours, locale, { style: "unit", unit: "hour", unitDisplay: "long" });
}

export type CampaignTerm = { label: string; value: string };

/** How the terms are worded for the reader: their locale, and the known-sentence lookup of `useKnownText()`. */
export type CampaignWording = { locale?: string; say?: (text: string) => string };

/**
 * The immutable terms a fan must be able to read before signing a pledge.
 * Values are formatted for display; pure so it is unit-testable.
 */
export function campaignTerms(campaign: Campaign, { locale = "en", say = (text) => text }: CampaignWording = {}): CampaignTerm[] {
  // Guard against malformed dates: new Date("bad").toISOString() throws, which
  // would 500 the server-rendered detail page. Fall back to the raw value.
  const fmtDate = (iso?: string | null) => {
    if (!iso) return "—";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleDateString(locale === "en" ? "en-GB" : locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  };
  const depositPct =
    campaign.depositReleaseBps != null
      ? `${(campaign.depositReleaseBps / 100).toFixed(campaign.depositReleaseBps % 100 === 0 ? 0 : 2)}%`
      : "—";
  const terms: CampaignTerm[] = [
    { label: "Funding goal", value: formatMoney(campaign.goalCents, campaign.currency, locale) },
    { label: "Funding deadline", value: fmtDate(campaign.deadline) },
    {
      label: "Minimum backers",
      value: campaign.thresholdBackers > 0 ? String(campaign.thresholdBackers) : "—",
    },
    {
      label: "Payment",
      // The wallet first; the token and network are the detail (#2724).
      value: campaign.chainId
        ? `From your Resonate wallet (${campaign.paymentAssetSymbol ?? "USDC"} on ${chainName(campaign.chainId)})`
        : `From your Resonate wallet (${campaign.paymentAssetSymbol ?? "USDC"})`,
    },
    { label: "Booking deadline", value: fmtDate(campaign.bookingDeadline) },
    { label: "Deposit released on booking", value: depositPct },
    { label: "Dispute window", value: formatDisputeWindow(campaign.disputeWindowSeconds, locale) },
    { label: "Refund policy", value: releasePolicyLabel(campaign.releasePolicy) },
  ];
  const feePercent = formatCampaignFeePercent(campaign.feeBps);
  if (feePercent) {
    terms.push({
      label: "Platform fee",
      value: `${feePercent} success-only; refunds fee-free`,
    });
  }
  return terms.map((term) => ({ label: say(term.label), value: say(term.value) }));
}

/**
 * #1240: pre-sign confirmation summary shown before the wallet signature, so a
 * fan confirms the fan-risk terms at the moment of commitment (not just on the
 * page). Composed from {@link campaignTerms} + {@link formatMoney} so it can't
 * drift from the on-page terms panel. Returned as a `\n`-joined string for the
 * shared `ConfirmDialog` (which renders `message` with `white-space: pre-line`).
 */
export function pledgeConfirmSummary(
  campaign: Campaign,
  tier: Pick<CampaignTier, "title" | "amountCents" | "currency">,
  wording: CampaignWording = {},
): string {
  const { locale = "en", say = (text: string) => text } = wording;
  const terms = campaignTerms(campaign, wording);
  const pick = (label: string) => terms.find((term) => term.label === say(label))?.value;
  const lines = [say(`You're pledging ${formatMoney(tier.amountCents, tier.currency, locale)} — ${say(tier.title)}.`), ""];
  // "Payment: …": French puts a space before the colon.
  const line = (label: string, value: string) => lines.push(`${say(label)}${locale === "fr" ? "\u00a0" : ""}: ${value}`);
  for (const label of ["Payment", "Deposit released on booking", "Refund policy", "Dispute window"]) {
    const value = pick(label);
    if (value && value !== "—") {
      line(label, value);
    }
  }
  const feeNotice = campaignFeeNotice(campaign);
  if (feeNotice) {
    line("Platform fee", say(feeNotice));
  }
  const refundNotice = refundDisclosure(campaign);
  if (refundNotice) {
    line("Refund after a deposit", say(refundNotice));
  }
  lines.push("");
  lines.push(
    say(
      "Your money is held safely until the show is booked. Funding never guarantees a ticket: if the show isn't confirmed, refunds open automatically and you claim your pledge back.",
    ),
  );
  return lines.join("\n");
}

export type CampaignDisputeView = {
  /** "active" | "resolved" | "none" — fan-visible status from the public DTO. */
  status: string;
  label: string;
  tone: CampaignTrustTone;
  /** Dispute-window close time (post-fulfillment), formatted, or null. */
  windowClosesAt: string | null;
  windowOpen: boolean;
};

/**
 * #950: fan-visible dispute summary for the detail page. Derives only from the
 * public DTO fields (`disputeStatus`, `disputeWindowClosesAt`) — never operator
 * notes, reasons, or initiator identity (the backend withholds those).
 */
export function campaignDisputeView(
  campaign: Pick<Campaign, "disputeStatus" | "disputeWindowClosesAt">,
): CampaignDisputeView {
  const status = campaign.disputeStatus ?? "none";
  const closesAtIso = campaign.disputeWindowClosesAt ?? null;
  const windowOpen = closesAtIso ? new Date(closesAtIso).getTime() > Date.now() : false;
  const windowClosesAt = (() => {
    if (!closesAtIso) return null;
    const date = new Date(closesAtIso);
    return Number.isNaN(date.getTime()) ? closesAtIso : date.toISOString().slice(0, 10);
  })();
  const label =
    status === "active"
      ? "Dispute under review"
      : status === "resolved"
        ? "Dispute resolved"
        : windowOpen
          ? "Dispute window open"
          : "No active dispute";
  const tone: CampaignTrustTone =
    status === "active" ? "warning" : status === "resolved" ? "info" : windowOpen ? "info" : "neutral";
  return { status, label, tone, windowClosesAt, windowOpen };
}

/** Human-readable pledge state covering every backend status. */
export function pledgeStateLabel(
  status: string,
  confirmationStatus?: string | null,
): string {
  switch (status) {
    case "intent_created":
      return "Pledge started";
    case "submitted":
      return confirmationStatus === "pending"
        ? "Sent, waiting for confirmation"
        : "Submitted";
    case "confirmed":
      return "Confirmed";
    case "refund_available":
      return "Refund available";
    case "refunded":
      return "Refunded";
    case "deposit_released":
      return "Deposit released to artist";
    case "fulfilled":
      return "Show fulfilled";
    case "released":
      return "Funds released to artist";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    default:
      return status.replaceAll("_", " ");
  }
}

export type CatalogArtistCandidate = {
  optionId: string;
  artistId: string | null;
  name: string;
  releaseCount: number;
  latestReleaseTitle: string;
  artworkUrl?: string | null;
};

function normalizedArtistCredit(value?: string | null) {
  return (value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function mainReleaseCredits(release: Pick<Release, "artistCredits">) {
  return (release.artistCredits || [])
    .filter((credit) => ["main", "primary"].includes(credit.role.toLowerCase()))
    .sort((left, right) => left.sortOrder - right.sortOrder || left.displayName.localeCompare(right.displayName));
}

function releaseArtistCreditName(release: Pick<Release, "primaryArtist" | "artist" | "artistCredits">) {
  const mainCredits = mainReleaseCredits(release).map((credit) => credit.displayName.trim()).filter(Boolean);
  if (mainCredits.length > 0) return mainCredits.join(", ");
  return release.primaryArtist?.trim() || release.artist?.displayName?.trim() || "Unknown Artist";
}

function releaseCreditProfileId(release: Pick<Release, "primaryArtist" | "artist" | "artistCredits">) {
  const mainCredit = mainReleaseCredits(release)[0];
  if (mainCredit?.artistId) return mainCredit.artistId;

  const profileId = release.artist?.id || null;
  if (!profileId) return null;

  const primaryArtist = normalizedArtistCredit(release.primaryArtist);
  const profileName = normalizedArtistCredit(release.artist?.displayName);
  return !primaryArtist || primaryArtist === profileName ? profileId : null;
}

export function catalogArtistOptionId(candidate: Pick<CatalogArtistCandidate, "artistId" | "name">) {
  if (candidate.artistId) return `profile:${candidate.artistId}`;
  return `credit:${normalizedArtistCredit(candidate.name)}`;
}

export function buildCatalogArtistCandidates(releases: Release[]): CatalogArtistCandidate[] {
  const byArtist = new Map<string, CatalogArtistCandidate>();

  for (const release of releases) {
    const mainCredits = mainReleaseCredits(release);
    const credits = mainCredits.length > 0
      ? mainCredits.map((credit) => ({
          name: credit.displayName.trim(),
          artistId: credit.artistId || credit.artist?.id || null,
        }))
      : [{
          name: releaseArtistCreditName(release),
          artistId: releaseCreditProfileId(release),
        }];

    for (const credit of credits) {
      const name = credit.name || "Unknown Artist";
      const artistId = credit.artistId;
      const optionId = catalogArtistOptionId({ artistId, name });
      const existing = byArtist.get(optionId);

      if (existing) {
        existing.releaseCount += 1;
        if (!existing.artworkUrl && release.artworkUrl) existing.artworkUrl = release.artworkUrl;
        continue;
      }

      byArtist.set(optionId, {
        optionId,
        artistId,
        name,
        releaseCount: 1,
        latestReleaseTitle: release.title,
        artworkUrl: release.artworkUrl,
      });
    }
  }

  return Array.from(byArtist.values()).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Return the selectable canonical artist options credited to a release.
 * Ambiguous credits cannot ground a source release. The legacy release-owner
 * path remains valid when it matches the release's primary-artist metadata.
 */
export function sourceReleaseArtistOptionIds(
  release: Release | undefined,
  candidates: CatalogArtistCandidate[],
): string[] {
  if (!release || release.withdrawnAt || !["ready", "published"].includes(release.status)) return [];

  const mainCredits = mainReleaseCredits(release);
  const acceptedIds = new Set<string>();
  if (mainCredits.length === 0) {
    for (const candidate of buildCatalogArtistCandidates([release])) {
      acceptedIds.add(candidate.optionId);
    }
  } else {
    for (const credit of mainCredits) {
      if (credit.identityStatus === "ambiguous") continue;
      acceptedIds.add(catalogArtistOptionId({
        artistId: credit.artistId || credit.artist?.id || null,
        name: credit.displayName,
      }));
    }

    const primaryArtist = normalizedArtistCredit(release.primaryArtist);
    const releaseArtistName = normalizedArtistCredit(release.artist?.displayName);
    const releaseArtistId = release.artist?.id || release.artistId || null;
    if (releaseArtistId && (!primaryArtist || primaryArtist === releaseArtistName)) {
      acceptedIds.add(`profile:${releaseArtistId}`);
    }
  }

  return candidates.filter((candidate) => acceptedIds.has(candidate.optionId)).map((candidate) => candidate.optionId);
}

export function sourceReleaseIdForArtistChoice(
  sourceReleaseId: string | null | undefined,
  associatedArtistOptionIds: string[],
  selectedArtistOptionId: string,
): string | null {
  return sourceReleaseId && associatedArtistOptionIds.includes(selectedArtistOptionId)
    ? sourceReleaseId
    : null;
}

export type PledgeContractCall = {
  chainId: number;
  contractAddress: string;
  functionName: "pledge";
  args: [string, string];
  value: string;
  paymentTokenAddress: string | null;
};

export type ShowPledgeIntent = {
  pledge: {
    id: string;
    campaignId: string;
    tierId?: string | null;
    walletAddress: string;
    amountUnits: string;
    currency: string;
    paymentAssetSymbol?: string | null;
    paymentAssetDecimals: number;
    chainId: number;
    status: string;
    confirmationStatus: string;
    receiptId?: string | null;
    receipt?: Record<string, unknown> | null;
  };
  contractCall: PledgeContractCall | null;
};

export type ShowPledgeConfirmation = {
  pledge: ShowPledgeIntent["pledge"] & {
    transactionHash?: string | null;
    blockNumber?: string | null;
    campaign?: {
      id: string;
      slug?: string | null;
      title?: string | null;
      status?: string | null;
      contractAddress?: string | null;
      contractCampaignId?: string | null;
    };
    tier?: { id: string; title?: string | null } | null;
    createdAt?: string;
    confirmedAt?: string | null;
    failedAt?: string | null;
  };
};

export type ShowPledgeReceipt = ShowPledgeConfirmation["pledge"];

export type ShowCampaignCommunityRoom = {
  id: string;
  roomType: string;
  ownerType: string;
  ownerId: string;
  artistId?: string | null;
  title: string;
  description?: string | null;
  status: string;
  membership?: {
    role: string;
    status: string;
    joinedAt: string;
    endedAt?: string | null;
  } | null;
  access?: {
    joinable: boolean;
    reason: string;
    reasons?: string[];
  };
  createdAt: string;
  updatedAt: string;
};

export type ShowCampaignCommunity = {
  schemaVersion: "show-campaign-community/v1";
  campaign: {
    id: string;
    slug: string;
    title: string;
    artistId?: string | null;
    artistDisplayName: string;
    city: string;
    country: string;
    status: string;
    campaignLevel: string;
  };
  /** #2128: viewer may post campaign updates (campaign artist owner, or admin/operator). */
  canPostCampaignUpdates?: boolean;
  rooms: ShowCampaignCommunityRoom[];
};

export type ShowCampaignCommunityMessage = {
  id: string;
  roomId: string;
  authorId: string;
  body: string | null;
  messageType: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type ShowCampaignCommunityMessages = {
  schemaVersion: "community-messages/v1";
  room: ShowCampaignCommunityRoom;
  messages: ShowCampaignCommunityMessage[];
};

export type ShowCampaignDraftTierInput = {
  title: string;
  description?: string | null;
  amountUnits: string;
  currency?: "EUR" | "USD";
  paymentAssetSymbol?: string;
  paymentAssetDecimals?: number;
  sortOrder?: number;
};

export type ShowCampaignDraftInput = {
  artistId?: string | null;
  sourceReleaseId?: string | null;
  artistDisplayName: string;
  title?: string | null;
  description?: string | null;
  city: string;
  country: string;
  venueTarget?: string | null;
  targetDate?: string | null;
  deadline: string;
  bookingDeadline?: string | null;
  goalAmountUnits: string;
  minimumBackers?: number | null;
  currency: "EUR" | "USD";
  paymentAssetSymbol: string;
  paymentAssetDecimals: number;
  paymentTokenAddress?: string | null;
  beneficiaryAddress?: string | null;
  beneficiaryType?: "wallet" | "split_contract" | "multisig" | null;
  authorityEvidenceBundleId?: string | null;
  tiers: ShowCampaignDraftTierInput[];
};

type BackendShowCampaign = {
  id: string;
  slug: string;
  /** #2668: `interest` campaigns collect "I would come", never pledges. */
  mode?: string | null;
  artistId?: string | null;
  sourceReleaseId?: string | null;
  artistDisplayName: string;
  artist?: {
    imageUrl?: string | null;
    summary?: string | null;
    socialLinks?: unknown;
  } | null;
  heroImageUrl?: string | null;
  cardImageUrl?: string | null;
  visuals?: BackendShowCampaignVisual[];
  title: string;
  city: string;
  country: string;
  venueTarget?: string | null;
  targetDate?: string | null;
  deadline: string;
  goalAmountUnits: string;
  raisedAmountUnits: string;
  currency: string;
  paymentAssetSymbol?: string | null;
  paymentAssetDecimals?: number | null;
  paymentTokenAddress?: string | null;
  minimumBackers?: number | null;
  confirmedPledgeCount?: number | null;
  uniqueBackerCount?: number | null;
  status: string;
  campaignLevel?: string | null;
  artistAuthorityStatus?: string | null;
  authorityCredentialId?: string | null;
  authorityEvidenceBundleId?: string | null;
  beneficiaryAddress?: string | null;
  beneficiaryType?: string | null;
  bookingDeadline?: string | null;
  chainId?: number | null;
  releasePolicy?: string | null;
  depositReleaseBps?: number | null;
  disputeWindowSeconds?: number | null;
  onChainStatus?: string | null;
  totalRefundedUnits?: string | null;
  totalReleasedUnits?: string | null;
  feeBps?: number | null;
  totalFeePaid?: string | null;
  totalFeePaidUnits?: string | null;
  campaignFeeBreakdown?: CampaignFeeBreakdown | null;
  disputeStatus?: string | null;
  disputeWindowClosesAt?: string | null;
  // #949 managed-read-only fields (operator/owner scoped). The managed DTO's
  // dispute shape is intentionally structurally identical to the UI-facing
  // ShowCampaignDispute, so we reuse it directly here; if the backend dispute
  // payload ever diverges, give this its own raw type.
  bookingEvidenceBundleId?: string | null;
  fulfillmentEvidenceBundleId?: string | null;
  disputes?: ShowCampaignDispute[];
  contractAddress?: string | null;
  contractCampaignId?: string | null;
  description?: string | null;
  metadata?: unknown;
  tiers?: BackendShowCampaignTier[];
};

type BackendShowCampaignVisual = {
  id: string;
  role?: string | null;
  publicUrl?: string | null;
  artworkRevision?: number | null;
  sortOrder?: number | null;
  caption?: string | null;
  credit?: string | null;
};

type BackendShowCampaignTier = {
  id: string;
  title: string;
  description?: string | null;
  amountUnits: string;
  currency: string;
  paymentAssetSymbol?: string | null;
  paymentAssetDecimals?: number | null;
};

const addDays = (days: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
};

/* Historical placeholder campaigns retained in the diff for easy review.
const CAMPAIGNS: Campaign[] = [
  {
    id: "sennarin-paris",
    backendId: "sennarin-paris",
    rawStatus: "active",
    campaignLevel: "active_escrow_campaign",
    artistAuthorityStatus: "artist_authorized",
    authorityCredentialId: null,
    authorityEvidenceBundleId: null,
    beneficiaryAddress: null,
    beneficiaryType: null,
    artistName: "Sennarin",
    artistSlug: "sennarin",
    title: "Sennarin in Paris",
    city: "Paris",
    country: "FR",
    venue: "Le Trianon",
    targetDate: addDays(180),
    deadline: addDays(14),
    bookingDeadline: addDays(45),
    goalCents: 10_000_000,
    raisedCents: 6_720_000,
    currency: "EUR",
    backerCount: 127,
    thresholdBackers: 500,
    heroImage: "",
    cardImage: "",
    visuals: [],
    status: "active",
    featured: true,
    contractAddress: SEPOLIA_REVENUE_ESCROW,
    escrowContractAddress: null,
    contractCampaignId: null,
    paymentTokenAddress: null,
    etherscanUrl: SEPOLIA_ETHERSCAN,
    tagline: "Bring Sennarin to Paris for her first European headline show.",
    tiers: [
      {
        id: "sennarin-fan-signal",
        title: "Fan signal",
        amountCents: 2_500,
        currency: "EUR",
        paymentAssetSymbol: "USDC",
        description: "Refundable support signal and campaign receipt.",
      },
      {
        id: "sennarin-ticket-intent",
        title: "Ticket intent",
        amountCents: 7_500,
        currency: "EUR",
        paymentAssetSymbol: "USDC",
        description: "Priority allocation if the show is booked.",
      },
      {
        id: "sennarin-patron-circle",
        title: "Patron circle",
        amountCents: 25_000,
        currency: "EUR",
        paymentAssetSymbol: "USDC",
        description: "Premium campaign receipt and patron allocation.",
      },
    ],
  },
  {
    id: "luka-tokyo",
    backendId: "luka-tokyo",
    rawStatus: "active",
    campaignLevel: "active_escrow_campaign",
    artistAuthorityStatus: "artist_authorized",
    authorityCredentialId: null,
    authorityEvidenceBundleId: null,
    beneficiaryAddress: null,
    beneficiaryType: null,
    artistName: "LUKA",
    artistSlug: "luka",
    title: "LUKA in Tokyo",
    city: "Tokyo",
    country: "JP",
    targetDate: addDays(210),
    deadline: addDays(28),
    bookingDeadline: addDays(58),
    goalCents: 8_000_000,
    raisedCents: 2_480_000,
    currency: "EUR",
    backerCount: 89,
    thresholdBackers: 400,
    heroImage: "",
    cardImage: "",
    visuals: [],
    status: "active",
    featured: false,
    contractAddress: SEPOLIA_REVENUE_ESCROW,
    escrowContractAddress: null,
    contractCampaignId: null,
    paymentTokenAddress: null,
    etherscanUrl: SEPOLIA_ETHERSCAN,
    tagline: "The Tokyo fanbase has been asking for a hometown show since 2023.",
    tiers: [],
  },
  {
    id: "meridian-lagos",
    backendId: "meridian-lagos",
    rawStatus: "active",
    campaignLevel: "active_escrow_campaign",
    artistAuthorityStatus: "artist_authorized",
    authorityCredentialId: null,
    authorityEvidenceBundleId: null,
    beneficiaryAddress: null,
    beneficiaryType: null,
    artistName: "Meridian",
    artistSlug: "meridian",
    title: "Meridian in Lagos",
    city: "Lagos",
    country: "NG",
    targetDate: addDays(240),
    deadline: addDays(45),
    bookingDeadline: addDays(75),
    goalCents: 6_000_000,
    raisedCents: 480_000,
    currency: "EUR",
    backerCount: 42,
    thresholdBackers: 300,
    heroImage: "",
    cardImage: "",
    visuals: [],
    status: "active",
    featured: false,
    contractAddress: SEPOLIA_REVENUE_ESCROW,
    escrowContractAddress: null,
    contractCampaignId: null,
    paymentTokenAddress: null,
    etherscanUrl: SEPOLIA_ETHERSCAN,
    tagline: "Afrobeats in its capital — the campaign just opened.",
    tiers: [],
  },
];
*/

const PARIS_VENUE_IMAGE = "https://upload.wikimedia.org/wikipedia/commons/0/0e/Le_Trianon%2C_80_boulevard_de_Rochechouart%2C_Paris_18e.jpg";
const DUBLIN_VENUE_IMAGE = "https://upload.wikimedia.org/wikipedia/commons/a/a1/Dame_Street_-_The_Olympia_Theatre_%283433685951%29.jpg";
const LAGOS_CITY_IMAGE = "https://upload.wikimedia.org/wikipedia/commons/2/21/Eko_Atlantic_%28Lagos%29_Skyline.jpg";
const MONTREAL_CITY_IMAGE = "https://upload.wikimedia.org/wikipedia/commons/7/71/Montreal_Skyline_at_Night.jpg";
const BROOKLYN_VENUE_IMAGE = "https://upload.wikimedia.org/wikipedia/commons/1/1b/Kings_Theatre_%28Brooklyn%29.jpg";
// Real, recent artist photos — Getty editorial, all rights reserved, demo use only.
// Committed locally (mirrors the backend fixture assets) instead of hot-linking
// Getty comp URLs, whose signed tokens expire and 404 in the browser.
const AYA_PORTRAIT_IMAGE = "/shows/aya-nakamura-portrait.webp";
// Aya performing at Vogue World: Paris (June 2024) — editorial press photo via RTL.fr,
// all rights reserved, demo use only; locally committed.
const AYA_HERO_IMAGE = "/shows/aya-nakamura-montreal-hero.webp";
const AYA_LIVE_IMAGE = "/shows/aya-nakamura-live.webp";
const AYA_STAGE_IMAGE = "/shows/aya-nakamura-stage.webp";
const LEONA_LIVE_IMAGE = "/shows/leona-lewis-live.webp";
const LEONA_HERO_IMAGE = "/shows/leona-lewis-lagos-hero.webp";
const LEONA_VEGAS_IMAGE = "/shows/leona-lewis-vegas.webp";
const LEONA_WIMBLEDON_IMAGE = "/shows/leona-lewis-wimbledon.webp";
const SENNARIN_PORTRAIT_IMAGE = "/shows/sennarin-portrait.webp";
const SENNARIN_EDITORIAL_IMAGE = "/shows/sennarin-editorial.webp";
const SENNARIN_BAND_IMAGE = "/shows/sennarin-band.webp";
// Wide hero composed from her cinematic @senna_rin editorial portrait, locally committed.
const SENNARIN_HERO_IMAGE = "/shows/sennarin-paris-hero.webp";
// "After Rain" single cover art (locally committed, demo use only) — replaces the prior press photo.
const FELICIA_PORTRAIT_IMAGE = "/shows/felicia-farerre-portrait.webp";
// Wide hero composed from her "After Rain" cover (locally committed, demo use only).
const FELICIA_HERO_IMAGE = "/shows/felicia-farerre-dublin-hero.webp";
const FELICIA_STUDIO_IMAGE = "/shows/felicia-farerre-studio.webp";
const FELICIA_ANGELS_IMAGE = "/shows/felicia-angels-cover.webp";
// Tiken Jah Fakoly — openly licensed Wikimedia Commons photos (CC0 / CC BY-SA 2.0 FR),
// locally committed; the hero is cropped/composited from a CC0 live photo.
const TIKEN_PORTRAIT_IMAGE = "/shows/tiken-jah-fakoly-portrait.webp";
const TIKEN_HERO_IMAGE = "/shows/tiken-jah-fakoly-brooklyn-hero.webp";
const TIKEN_LIVE_IMAGE = "/shows/tiken-jah-fakoly-live.webp";
const TIKEN_STAGE_IMAGE = "/shows/tiken-jah-fakoly-stage.webp";

function sampleTiers(prefix: string, currency: "EUR" | "USD"): CampaignTier[] {
  return [
    { id: `${prefix}-fan-signal`, title: "Fan signal", amountCents: 2_500, currency, paymentAssetSymbol: "USDC", description: "Refundable support signal and campaign receipt." },
    { id: `${prefix}-ticket-intent`, title: "Ticket intent", amountCents: 7_500, currency, paymentAssetSymbol: "USDC", description: "Priority allocation if the concept advances to a confirmed show." },
    { id: `${prefix}-patron-circle`, title: "Patron circle", amountCents: 25_000, currency, paymentAssetSymbol: "USDC", description: "Premium campaign receipt and patron allocation." },
  ];
}

const sampleBase = {
  rawStatus: "active",
  campaignLevel: "active_escrow_campaign",
  artistAuthorityStatus: "none",
  authorityCredentialId: null,
  authorityEvidenceBundleId: null,
  beneficiaryAddress: null,
  beneficiaryType: null,
  status: "active" as const,
  featured: false,
  contractAddress: null,
  escrowContractAddress: null,
  contractCampaignId: null,
  paymentTokenAddress: null,
  etherscanUrl: undefined,
  chainId: null,
  isSample: true,
};

const CAMPAIGNS: Campaign[] = [
  {
    ...sampleBase,
    id: "sennarin-paris", backendId: "sennarin-paris",
    artistName: "SennaRin", artistSlug: "sennarin", artistImage: SENNARIN_PORTRAIT_IMAGE,
    artistSummary: "Japanese singer, lyricist and illustrator SennaRin emerged through J-pop and anime-song covers on YouTube before composer Hiroyuki Sawano produced her 2022 debut EP, Dignified. Her expressive low register quickly became a fixture of cinematic anime — 'dust' and 'melt' soundtracked Legend of the Galactic Heroes: Die Neue These, and her single 'Saihate' served as an ending theme for Bleach: Thousand-Year Blood War. Signed to Sony's Sacra Music, she pairs that voice with her own lyrics and artwork.",
    artistLinks: { official: "https://www.sennarin.com/" },
    title: "SennaRin in Paris", city: "Paris", country: "FR", venue: "Le Trianon",
    targetDate: addDays(180), deadline: addDays(21), bookingDeadline: addDays(52),
    goalCents: 10_000_000, raisedCents: 6_720_000, currency: "EUR", backerCount: 127, thresholdBackers: 500,
    heroImage: SENNARIN_HERO_IMAGE, cardImage: SENNARIN_PORTRAIT_IMAGE,
    visuals: [
      { id: "sample-sennarin-paris-portrait", role: "gallery", url: SENNARIN_PORTRAIT_IMAGE, sortOrder: 10, caption: "SennaRin.", credit: "© SennaRin / staff — official photo (@senna_rin on X), demo use only" },
      { id: "sample-sennarin-paris-editorial", role: "gallery", url: SENNARIN_EDITORIAL_IMAGE, sortOrder: 11, caption: "SennaRin.", credit: "© SennaRin / staff — official photo (@senna_rin on X), demo use only" },
      { id: "sample-sennarin-paris-band", role: "gallery", url: SENNARIN_BAND_IMAGE, sortOrder: 12, caption: "SennaRin (centre) with her band.", credit: "© SennaRin / staff — official photo, demo use only" },
      { id: "sample-sennarin-paris-venue", role: "gallery", url: PARIS_VENUE_IMAGE, sortOrder: 13, caption: "Le Trianon, the proposed venue target.", credit: "Celette, CC BY-SA 4.0" },
    ],
    featured: true,
    tagline: "A cinematic Paris night for a voice built to fill the room. This fan-created concept turns scattered European demand into one visible, refundable signal.",
    tiers: sampleTiers("sennarin-paris", "EUR"),
  },
  {
    ...sampleBase,
    id: "felicia-farerre-dublin", backendId: "felicia-farerre-dublin",
    artistName: "Felicia Farerre", artistSlug: "felicia-farerre", artistImage: FELICIA_PORTRAIT_IMAGE,
    artistSummary: "Felicia Farerre is an American vocalist, composer and producer whose four-decade career has made her voice a fixture of film, television and epic trailer music. She is the soaring lead voice on Two Steps from Hell's 'Star Sky' and crowned the Billboard charts as lead vocalist for the classical-crossover Taliesin Orchestra, and her vocals carry trailers for films from Maleficent and 300: Rise of an Empire to Ocean's Twelve. A lyricist, author and vocal coach, she also created the Epic Women project and the Real Singers Don't Sing training program.",
    artistLinks: { official: "https://www.feliciafarerre.com/" },
    title: "Felicia Farerre in Dublin", city: "Dublin", country: "IE", venue: "3Olympia Theatre",
    targetDate: addDays(205), deadline: addDays(28), bookingDeadline: addDays(60),
    goalCents: 7_000_000, raisedCents: 2_940_000, currency: "EUR", backerCount: 94, thresholdBackers: 350,
    heroImage: FELICIA_HERO_IMAGE, cardImage: FELICIA_PORTRAIT_IMAGE,
    visuals: [
      { id: "sample-felicia-farerre-dublin-portrait", role: "gallery", url: FELICIA_PORTRAIT_IMAGE, sortOrder: 10, caption: "Felicia Farerre.", credit: "© Felicia Farerre — \"After Rain\" cover art, demo use only" },
      { id: "sample-felicia-farerre-dublin-studio", role: "gallery", url: FELICIA_STUDIO_IMAGE, sortOrder: 11, caption: "Felicia Farerre at the microphone.", credit: "© Felicia Farerre — press photo, demo use only" },
      { id: "sample-felicia-farerre-dublin-angels", role: "gallery", url: FELICIA_ANGELS_IMAGE, sortOrder: 12, caption: "Felicia Farerre — “In the Company of Angels” cover.", credit: "© Felicia Farerre — album cover art, demo use only" },
      { id: "sample-felicia-farerre-dublin-venue", role: "gallery", url: DUBLIN_VENUE_IMAGE, sortOrder: 13, caption: "3Olympia Theatre, the proposed venue target.", credit: "William Murphy, CC BY-SA 2.0" },
    ],
    tagline: "From trailer-scale power to a pin-drop vocal, this fan-created Dublin concept imagines an intimate, story-led evening at 3Olympia Theatre.",
    tiers: sampleTiers("felicia-farerre-dublin", "EUR"),
  },
  {
    ...sampleBase,
    id: "leona-lewis-lagos", backendId: "leona-lewis-lagos",
    artistName: "Leona Lewis", artistSlug: "leona-lewis", artistImage: LEONA_LIVE_IMAGE,
    artistSummary: "London-born singer, songwriter and actress Leona Lewis trained at the BRIT School before winning The X Factor in 2006. Her debut album Spirit went 10× platinum in the UK and ranks among the best-selling albums in British chart history, while its single 'Bleeding Love' reached number one in more than thirty countries, including the UK and the US Billboard Hot 100. Three Grammy nominations, a Beijing Olympics closing-ceremony duet with Jimmy Page and over 30 million records sold cemented a pop-soul career defined by range and emotional scale.",
    artistLinks: { official: "https://www.leonalewismusic.com/" },
    title: "Leona Lewis in Lagos", city: "Lagos", country: "NG", venue: "Eko Convention Centre",
    targetDate: addDays(225), deadline: addDays(35), bookingDeadline: addDays(68),
    goalCents: 12_000_000, raisedCents: 4_560_000, currency: "USD", backerCount: 211, thresholdBackers: 650,
    heroImage: LEONA_HERO_IMAGE, cardImage: LEONA_WIMBLEDON_IMAGE,
    visuals: [
      { id: "sample-leona-lewis-lagos-live", role: "gallery", url: LEONA_LIVE_IMAGE, sortOrder: 10, caption: "Leona Lewis performing live (amfAR Venice, 2023).", credit: "© Getty Images — editorial, demo use only" },
      { id: "sample-leona-lewis-lagos-vegas", role: "gallery", url: LEONA_VEGAS_IMAGE, sortOrder: 11, caption: "Leona Lewis on her Las Vegas Christmas show.", credit: "© Getty Images — editorial, demo use only" },
      { id: "sample-leona-lewis-lagos-wimbledon", role: "gallery", url: LEONA_WIMBLEDON_IMAGE, sortOrder: 12, caption: "Leona Lewis at Wimbledon.", credit: "© Getty Images — editorial, demo use only" },
      { id: "sample-leona-lewis-lagos-city", role: "gallery", url: LAGOS_CITY_IMAGE, sortOrder: 13, caption: "Lagos skyline.", credit: "SmartAfricanBoy, CC BY-SA 4.0" },
    ],
    tagline: "Lagos deserves the full voice, full band and full-room chorus. This fan-created concept turns local demand into a signal strong enough to make the journey viable.",
    tiers: sampleTiers("leona-lewis-lagos", "USD"),
  },
  {
    ...sampleBase,
    id: "aya-nakamura-montreal", backendId: "aya-nakamura-montreal",
    artistName: "Aya Nakamura", artistSlug: "aya-nakamura", artistImage: AYA_PORTRAIT_IMAGE,
    artistSummary: "Bamako-born French-Malian singer-songwriter Aya Nakamura is the most-streamed French-language female artist in history. Her 2018 single 'Djadja' topped the French charts, was certified diamond, and became the first video by a female African artist to pass one billion YouTube views — also making her the first French woman to reach number one in the Netherlands since Édith Piaf. Across the diamond-certified Nakamura, the Victoires de la Musique-winning Aya and DNK she has fused R&B, Afrobeats, zouk and pop, and in 2024 she headlined the opening ceremony of the Paris Olympic Games.",
    artistLinks: { instagram: "https://www.instagram.com/ayanakamura_officiel/" },
    title: "Aya Nakamura in Montréal", city: "Montréal", country: "CA", venue: "MTELUS",
    targetDate: addDays(165), deadline: addDays(18), bookingDeadline: addDays(48),
    goalCents: 9_500_000, raisedCents: 7_410_000, currency: "USD", backerCount: 306, thresholdBackers: 550,
    heroImage: AYA_HERO_IMAGE, cardImage: AYA_PORTRAIT_IMAGE,
    visuals: [
      { id: "sample-aya-nakamura-montreal-portrait", role: "gallery", url: AYA_PORTRAIT_IMAGE, sortOrder: 10, caption: "Aya Nakamura (2024).", credit: "© Getty Images — editorial, demo use only" },
      { id: "sample-aya-nakamura-montreal-live", role: "gallery", url: AYA_LIVE_IMAGE, sortOrder: 11, caption: "Aya Nakamura performing (Wembley, 2023).", credit: "© Getty Images — editorial, demo use only" },
      { id: "sample-aya-nakamura-montreal-stage", role: "gallery", url: AYA_STAGE_IMAGE, sortOrder: 12, caption: "Aya Nakamura on stage (2023).", credit: "© Getty Images — editorial, demo use only" },
      { id: "sample-aya-nakamura-montreal-city", role: "gallery", url: MONTREAL_CITY_IMAGE, sortOrder: 13, caption: "Montréal at night.", credit: "Mathieu Landretti, CC BY-SA 4.0" },
    ],
    tagline: "Montréal already speaks the language of this show: francophone hooks, Afrobeats pulse and a crowd ready to answer every line.",
    tiers: sampleTiers("aya-nakamura-montreal", "USD"),
  },
  {
    ...sampleBase,
    id: "tiken-jah-fakoly-brooklyn", backendId: "tiken-jah-fakoly-brooklyn",
    artistName: "Tiken Jah Fakoly", artistSlug: "tiken-jah-fakoly", artistImage: TIKEN_PORTRAIT_IMAGE,
    artistSummary: "Born Doumbia Moussa Fakoly in Odienné, Côte d'Ivoire, in 1968, Tiken Jah Fakoly formed his first reggae group, Les Djelys, in 1987 and became one of Africa's most outspoken reggae voices, writing to \"wake up consciences\" with pan-African calls for political and economic renewal. Albums including Mangercratie, Cours d'histoire and Françafrique — winner of the 2003 Victoires de la Musique reggae/world album award — carried that message to Europe. After death threats over his lyrics he settled in Bamako, Mali, in 2003, and went on to release L'Africain, African Revolution, Dernier appel and Braquage de pouvoir, receive the inaugural Freemuse Award in 2008, and fund schools through his 'Un concert, une école' campaign.",
    artistLinks: { instagram: "https://www.instagram.com/tikenjahfakolyofficiel/" },
    title: "Tiken Jah Fakoly in Brooklyn", city: "New York", country: "US", venue: "Kings Theatre",
    targetDate: addDays(150), deadline: addDays(24), bookingDeadline: addDays(56),
    goalCents: 11_000_000, raisedCents: 5_830_000, currency: "USD", backerCount: 262, thresholdBackers: 600,
    heroImage: TIKEN_HERO_IMAGE, cardImage: TIKEN_PORTRAIT_IMAGE,
    visuals: [
      { id: "sample-tiken-jah-fakoly-brooklyn-portrait", role: "gallery", url: TIKEN_PORTRAIT_IMAGE, sortOrder: 10, caption: "Tiken Jah Fakoly at the Eurockéennes de Belfort (2011).", credit: "Photograph by Rama, CC BY-SA 2.0 FR" },
      { id: "sample-tiken-jah-fakoly-brooklyn-live", role: "gallery", url: TIKEN_LIVE_IMAGE, sortOrder: 11, caption: "Tiken Jah Fakoly performing live (Brussels, 2023).", credit: "Peter Verwimp, CC0" },
      { id: "sample-tiken-jah-fakoly-brooklyn-stage", role: "gallery", url: TIKEN_STAGE_IMAGE, sortOrder: 12, caption: "Tiken Jah Fakoly on stage (Eurockéennes de Belfort, 2011).", credit: "Photograph by Rama, CC BY-SA 2.0 FR" },
      { id: "sample-tiken-jah-fakoly-brooklyn-venue", role: "gallery", url: BROOKLYN_VENUE_IMAGE, sortOrder: 13, caption: "Kings Theatre, the proposed venue target.", credit: "Dewalt718, CC BY-SA 4.0" },
    ],
    tagline: "Brooklyn already answers this music: this fan-created concept imagines conscious, pan-African reggae filling the gilded Kings Theatre in Flatbush.",
    tiers: [
      { id: "tiken-jah-fakoly-brooklyn-fan-signal", title: "Fan signal", amountCents: 1_500, currency: "USD", paymentAssetSymbol: "USDC", description: "Refundable support signal and campaign receipt." },
      { id: "tiken-jah-fakoly-brooklyn-ticket-intent", title: "Ticket intent", amountCents: 4_500, currency: "USD", paymentAssetSymbol: "USDC", description: "Priority allocation if the concept advances to a confirmed show." },
      { id: "tiken-jah-fakoly-brooklyn-orchestra-intent", title: "Orchestra intent", amountCents: 9_500, currency: "USD", paymentAssetSymbol: "USDC", description: "Priority orchestra-level allocation if the concept advances to a confirmed show." },
      { id: "tiken-jah-fakoly-brooklyn-patron-circle", title: "Patron circle", amountCents: 25_000, currency: "USD", paymentAssetSymbol: "USDC", description: "Premium campaign receipt and patron allocation." },
    ],
  },
];

export function showsCampaignListPath(options: CampaignListOptions = {}): string {
  const params = new URLSearchParams();
  if (options.status) {
    params.set("status", options.status);
  } else if (options.scope === "all") {
    params.set("scope", "all");
  }
  const query = params.toString();
  return `/shows/campaigns${query ? `?${query}` : ""}`;
}

export async function listCampaigns(options: CampaignListOptions = {}): Promise<Campaign[]> {
  const campaigns = await fetchShowsApi<BackendShowCampaign[]>(showsCampaignListPath(options));
  // Sample campaigns are an offline/dev fallback only: they stand in when the
  // API is unreachable (`null`). A successful empty list is the truth — no
  // campaign is open — and must never be dressed up with sample data (#1869).
  if (campaigns === null) {
    const fallback = options.status
      ? CAMPAIGNS.filter((campaign) => campaign.rawStatus === options.status)
      : CAMPAIGNS;
    return options.scope === "all" ? fallback : filterActionableCampaigns(fallback);
  }
  return campaigns.map(mapBackendCampaign);
}

/**
 * The campaign list as the signed-in viewer may see it, read from the browser
 * with their session (#2836): a server render has no session, so it lists only
 * the open catalog. `null` when the API cannot be reached, so the caller keeps
 * what it already shows instead of falling back to samples.
 */
export async function listCampaignsForViewer(options: CampaignListOptions = {}): Promise<Campaign[] | null> {
  const campaigns = await fetchShowsApi<BackendShowCampaign[]>(showsCampaignListPath(options));
  return campaigns === null ? null : campaigns.map(mapBackendCampaign);
}

/** One campaign as the signed-in viewer may see it; `null` when not found or unreachable. */
export async function getCampaignForViewer(id: string): Promise<Campaign | null> {
  const campaign = await fetchShowsApi<BackendShowCampaign>(`/shows/campaigns/${encodeURIComponent(id)}`);
  return campaign ? mapBackendCampaign(campaign) : null;
}

export async function getCampaign(id: string): Promise<Campaign | null> {
  const campaign = await fetchShowsApi<BackendShowCampaign>(`/shows/campaigns/${encodeURIComponent(id)}`);
  if (campaign) {
    return mapBackendCampaign(campaign);
  }
  return CAMPAIGNS.find((c) => c.id === id) ?? null;
}

export type ShowPledgeDemandGeo = {
  countryCode: string;
  citySlug: string;
  source: "user_declared";
  precision: "city";
};

/**
 * #1968: shape a backer-declared city into the coarse geo envelope the pledge
 * intent accepts. Returns null unless both a two-letter country and a city are
 * present, so a blank or invalid declaration is simply left out of the request.
 * The slug rules mirror the backend normalizer; the backend stays the authority.
 */
export function pledgeDemandGeo(
  input: { countryCode?: string; city?: string } | null | undefined,
): ShowPledgeDemandGeo | null {
  if (!input) return null;
  const countryCode = (input.countryCode ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryCode)) return null;
  const citySlug = slugify((input.city ?? "").trim()).slice(0, 80).replace(/-+$/g, "");
  if (!citySlug) return null;
  return { countryCode, citySlug, source: "user_declared", precision: "city" };
}

export async function createPledgeIntent(input: {
  campaign: Campaign;
  tierId: string;
  walletAddress: string;
  token: string;
  /** Optional, consent-gated city the backer chose to share (never the campaign city). */
  declaredCity?: { countryCode: string; city: string } | null;
  /**
   * #2150: the deposit-release share whose refund disclosure was on screen when
   * the backer pledged. Recorded on the intent's audit event through the
   * existing free-form `metadata` field; omitted when no disclosure was shown.
   */
  refundDisclosureDepositReleaseBps?: number | null;
}): Promise<ShowPledgeIntent> {
  const geo = pledgeDemandGeo(input.declaredCity);
  const disclosedBps = input.refundDisclosureDepositReleaseBps;
  const response = await fetch(
    `${API_BASE}/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/pledges/intent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${input.token}`,
      },
      body: JSON.stringify({
        tierId: input.tierId,
        walletAddress: input.walletAddress,
        ...(geo ? { geo } : {}),
        ...(disclosedBps != null
          ? {
            metadata: {
              refundDisclosureShown: true,
              refundDisclosureDepositReleaseBps: disclosedBps,
            },
          }
          : {}),
      }),
    },
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || `Pledge intent failed with status ${response.status}`);
  }

  return await response.json() as ShowPledgeIntent;
}

export async function confirmPledge(input: {
  pledgeId: string;
  token: string;
  transactionHash: string;
  confirmationStatus: "pending" | "confirmed" | "failed";
  blockNumber?: string;
  failureReason?: string;
  receipt?: Record<string, unknown>;
}): Promise<ShowPledgeConfirmation> {
  const response = await fetch(
    `${API_BASE}/shows/pledges/${encodeURIComponent(input.pledgeId)}/confirm`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${input.token}`,
      },
      body: JSON.stringify({
        transactionHash: input.transactionHash,
        confirmationStatus: input.confirmationStatus,
        blockNumber: input.blockNumber,
        failureReason: input.failureReason,
        receipt: input.receipt,
      }),
    },
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || `Pledge confirmation failed with status ${response.status}`);
  }

  return await response.json() as ShowPledgeConfirmation;
}

export async function confirmPledgeRefund(input: {
  pledgeId: string;
  token: string;
  transactionHash: string;
  blockNumber?: string;
  receipt?: Record<string, unknown>;
}): Promise<ShowPledgeConfirmation> {
  const response = await fetch(
    `${API_BASE}/shows/pledges/${encodeURIComponent(input.pledgeId)}/refund/confirm`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${input.token}`,
      },
      body: JSON.stringify({
        transactionHash: input.transactionHash,
        blockNumber: input.blockNumber,
        receipt: input.receipt,
      }),
    },
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || `Pledge refund confirmation failed with status ${response.status}`);
  }

  return await response.json() as ShowPledgeConfirmation;
}

export async function listMyShowPledges(input: {
  token: string;
  walletAddress?: string | null;
  chainId?: number;
}): Promise<ShowPledgeReceipt[]> {
  const params = new URLSearchParams();
  if (input.walletAddress) params.set("walletAddress", input.walletAddress);
  if (input.chainId) params.set("chainId", String(input.chainId));
  const suffix = params.toString() ? `?${params.toString()}` : "";

  const response = await fetch(`${API_BASE}/shows/me/pledges${suffix}`, {
    headers: {
      Authorization: `Bearer ${input.token}`,
    },
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || `Pledge receipt lookup failed with status ${response.status}`);
  }

  return await response.json() as ShowPledgeReceipt[];
}

export async function getShowCampaignCommunity(input: {
  campaign: Campaign;
  token: string;
}): Promise<ShowCampaignCommunity> {
  const response = await fetch(
    `${API_BASE}/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/community`,
    {
      headers: { Authorization: `Bearer ${input.token}` },
    },
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || `Campaign community lookup failed with status ${response.status}`);
  }

  return await response.json() as ShowCampaignCommunity;
}

export async function joinShowCampaignCommunity(input: {
  campaign: Campaign;
  token: string;
}): Promise<{ schemaVersion: "community-membership/v1"; room: ShowCampaignCommunityRoom }> {
  const response = await fetch(
    `${API_BASE}/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/community/join`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${input.token}` },
    },
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || `Campaign community join failed with status ${response.status}`);
  }

  return await response.json();
}

export async function joinShowCampaignCityDemand(input: {
  campaign: Campaign;
  token: string;
}): Promise<{ schemaVersion: "community-membership/v1"; room: ShowCampaignCommunityRoom }> {
  const response = await fetch(
    `${API_BASE}/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/community/city-interest/join`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${input.token}` },
    },
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || `Campaign city demand join failed with status ${response.status}`);
  }

  return await response.json();
}

export async function createShowCampaignCommunityUpdate(input: {
  campaign: Campaign;
  token: string;
  body: string;
}): Promise<{ schemaVersion: "community-message/v1"; message: ShowCampaignCommunityMessage }> {
  const response = await fetch(
    `${API_BASE}/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/community/updates`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${input.token}`,
      },
      body: JSON.stringify({ body: input.body }),
    },
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || `Campaign update failed with status ${response.status}`);
  }

  return await response.json();
}

export async function createShowCampaignDraft(input: {
  token: string;
  draft: ShowCampaignDraftInput;
}): Promise<Campaign> {
  return await mutateShowCampaign("/shows/campaigns", {
    method: "POST",
    token: input.token,
    body: input.draft,
  });
}

export async function updateShowCampaignDraft(input: {
  campaign: Campaign;
  token: string;
  draft: ShowCampaignDraftInput;
}): Promise<Campaign> {
  return await mutateShowCampaign(`/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}`, {
    method: "PATCH",
    token: input.token,
    body: input.draft,
  });
}

export async function uploadShowCampaignVisuals(input: {
  campaign: Campaign;
  token: string;
  visuals: FormData;
}): Promise<Campaign> {
  return await mutateShowCampaign(`/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/visuals`, {
    method: "PATCH",
    token: input.token,
    body: input.visuals,
  });
}

export async function replaceShowCampaignVisual(input: {
  campaign: Campaign;
  token: string;
  visualId: string;
  visual: File;
}): Promise<Campaign> {
  const formData = new FormData();
  formData.append("visual", input.visual);
  return await mutateShowCampaign(`/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/visuals/${encodeURIComponent(input.visualId)}`, {
    method: "PATCH",
    token: input.token,
    body: formData,
  });
}

export async function reorderShowCampaignVisuals(input: {
  campaign: Campaign;
  token: string;
  visualIds: string[];
}): Promise<Campaign> {
  return await mutateShowCampaign(`/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/visuals/order`, {
    method: "PATCH",
    token: input.token,
    body: { visualIds: input.visualIds },
  });
}

export async function deleteShowCampaignVisual(input: {
  campaign: Campaign;
  token: string;
  visualId: string;
}): Promise<Campaign> {
  const response = await fetch(
    `${API_BASE}/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/visuals/${encodeURIComponent(input.visualId)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${input.token}` },
    },
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || `Campaign visual deletion failed with status ${response.status}`);
  }

  return mapBackendCampaign(await response.json() as BackendShowCampaign);
}

export async function approveShowCampaignAuthority(input: {
  campaign: Campaign;
  token: string;
  authorityStatus: "artist_authorized" | "trusted_source_authorized";
  beneficiaryAddress: string;
  beneficiaryType: "wallet" | "split_contract" | "multisig";
  authorityCredentialId?: string | null;
  authorityEvidenceBundleId?: string | null;
}): Promise<Campaign> {
  return await mutateShowCampaign(`/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/authority`, {
    method: "PATCH",
    token: input.token,
    body: {
      authorityStatus: input.authorityStatus,
      beneficiaryAddress: input.beneficiaryAddress,
      beneficiaryType: input.beneficiaryType,
      authorityCredentialId: input.authorityCredentialId,
      authorityEvidenceBundleId: input.authorityEvidenceBundleId,
    },
  });
}

export async function activateShowCampaign(input: {
  campaign: Campaign;
  token: string;
  contractAddress?: string | null;
  contractCampaignId?: string | null;
}): Promise<Campaign> {
  return await mutateShowCampaign(`/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/activate`, {
    method: "POST",
    token: input.token,
    body: {
      contractAddress: input.contractAddress,
      contractCampaignId: input.contractCampaignId,
    },
  });
}

export async function resyncShowCampaignFromChain(input: {
  campaign: Campaign;
  token: string;
}): Promise<Campaign> {
  return await mutateShowCampaign(`/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/resync-chain`, {
    method: "POST",
    token: input.token,
    body: {},
  });
}

// #1390 Tier 2: an on-chain campaign whose deterministic terms match the draft.
export type DiscoveredOnChainCampaign = {
  contractCampaignId: string;
  onChainStatus: string;
  beneficiary: string;
  paymentToken: string;
  goalAmount: string;
  minimumBackers: number;
  deadline: number;
  bookingDeadline: number;
};

export type DiscoverOnChainResult = {
  escrowAddress: string | null;
  matches: DiscoveredOnChainCampaign[];
};

/**
 * #1390 Tier 2: ask the backend to scan the configured escrow for a campaign
 * whose on-chain-deterministic terms (beneficiary, payment token, goal, minimum
 * backers, deadlines) match this draft, so the operator can fill the activation
 * ids without capturing the contract campaign id from an event log by hand.
 * Read-only on the backend (no signer). Zero matches is a 200 with an empty
 * `matches` array, not an error.
 */
export async function discoverShowCampaignOnChain(input: {
  campaign: Campaign;
  token: string;
}): Promise<DiscoverOnChainResult> {
  const response = await fetch(
    `${API_BASE}/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/discover-onchain`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${input.token}`,
      },
      body: JSON.stringify({}),
    },
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || `On-chain discovery failed with status ${response.status}`);
  }

  return await response.json() as DiscoverOnChainResult;
}

export async function cancelShowCampaign(input: {
  campaign: Campaign;
  token: string;
  reason?: string | null;
  evidenceBundleId?: string | null;
}): Promise<Campaign> {
  return await mutateShowCampaign(`/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/cancel`, {
    method: "POST",
    token: input.token,
    body: {
      reason: input.reason,
      evidenceBundleId: input.evidenceBundleId,
    },
  });
}

export async function confirmShowCampaignBooking(input: {
  campaign: Campaign;
  token: string;
  evidenceBundleId?: string | null;
  reason?: string | null;
  /** #2380: the fresh step-up proof this money-release action needs (see `withAdminStepUp`). */
  stepUpProof?: string;
}): Promise<Campaign> {
  return await mutateShowCampaign(`/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/confirm-booking`, {
    method: "POST",
    token: input.token,
    stepUpProof: input.stepUpProof,
    body: {
      evidenceBundleId: input.evidenceBundleId,
      reason: input.reason,
    },
  });
}

export async function confirmShowCampaignFulfillment(input: {
  campaign: Campaign;
  token: string;
  evidenceBundleId?: string | null;
  reason?: string | null;
  /** #2380: the fresh step-up proof this money-release action needs (see `withAdminStepUp`). */
  stepUpProof?: string;
}): Promise<Campaign> {
  return await mutateShowCampaign(`/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/confirm-fulfillment`, {
    method: "POST",
    token: input.token,
    stepUpProof: input.stepUpProof,
    body: {
      evidenceBundleId: input.evidenceBundleId,
      reason: input.reason,
    },
  });
}

/**
 * #949 operator-scoped managed read. Returns the campaign with the fields the
 * public DTO withholds (authority credential/evidence ids, the dispute list)
 * so the operator panel can prefill inputs and act on open disputes. Requires
 * an operator/admin or the owning artist's token (403 otherwise → null).
 */
export async function getManagedShowCampaign(input: {
  campaignId: string;
  token: string;
}): Promise<Campaign | null> {
  const response = await fetch(
    `${API_BASE}/shows/campaigns/${encodeURIComponent(input.campaignId)}/manage`,
    {
      cache: "no-store",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${input.token}`,
      },
    },
  );
  if (!response.ok) {
    return null;
  }
  return mapBackendCampaign(await response.json() as BackendShowCampaign);
}

/** #2149 operator view: refunds that are claimable but unclaimed, per campaign. */
export type UnclaimedRefundCampaign = {
  campaignId: string;
  slug: string;
  title: string;
  artistDisplayName: string;
  city: string;
  status: string;
  asset: { symbol: string; decimals: number };
  backerCount: number;
  /** Pledged units of the unclaimed backers; the claimable amount can be lower after an early deposit release. */
  totalUnclaimedUnits: string;
  refundsOpenedAt: string;
  oldestAgeDays: number;
  /** Highest reminder step sent (0 = on opening, 1 = day 7, 2 = day 30), or null. */
  lastReminderStep: number | null;
};

export async function getUnclaimedShowRefunds(input: {
  token: string;
  campaignId?: string;
}): Promise<UnclaimedRefundCampaign[]> {
  const query = input.campaignId ? `?campaignId=${encodeURIComponent(input.campaignId)}` : "";
  const response = await fetch(`${API_BASE}/shows/operator/unclaimed-refunds${query}`, {
    cache: "no-store",
    headers: { Accept: "application/json", Authorization: `Bearer ${input.token}` },
  });
  if (!response.ok) {
    throw new Error("Could not load unclaimed refunds");
  }
  const body = (await response.json()) as { campaigns?: UnclaimedRefundCampaign[] };
  return body.campaigns ?? [];
}

/**
 * #950 operator-only: raise a dispute against a campaign in the booking →
 * release window. Returns the created dispute; refetch the managed campaign to
 * refresh the panel's dispute list.
 */
export async function initiateShowCampaignDispute(input: {
  campaign: Campaign;
  token: string;
  reason?: string | null;
}): Promise<ShowCampaignDispute> {
  const response = await fetch(
    `${API_BASE}/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/dispute`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${input.token}`,
      },
      body: JSON.stringify({ reason: input.reason }),
    },
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || `Raising the dispute failed with status ${response.status}`);
  }
  return await response.json() as ShowCampaignDispute;
}

/**
 * #950 operator-only: resolve an open dispute. Resolution is audited and does
 * NOT itself release funds — release stays gated by the contract time-lock.
 */
export async function resolveShowCampaignDispute(input: {
  campaign: Campaign;
  token: string;
  disputeId: string;
  outcome: "upheld" | "rejected" | "inconclusive";
  operatorNote?: string | null;
  /** #2380: the fresh step-up proof this money-release action needs (see `withAdminStepUp`). */
  stepUpProof?: string;
}): Promise<ShowCampaignDispute> {
  const response = await fetch(
    `${API_BASE}/shows/campaigns/${encodeURIComponent(input.campaign.backendId)}/dispute/${encodeURIComponent(input.disputeId)}/resolve`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${input.token}`,
        ...(input.stepUpProof ? { [ADMIN_STEP_UP_HEADER]: input.stepUpProof } : {}),
      },
      body: JSON.stringify({ outcome: input.outcome, operatorNote: input.operatorNote }),
    },
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw failedRequest(detail, `Resolving the dispute failed with status ${response.status}`, response.status);
  }
  return await response.json() as ShowCampaignDispute;
}

// Re-exported as a sync getter for synchronous render paths (e.g. initial
// Sennarin hero render before client-side fetch resolves). Keep the async
// API above as the canonical one — delete this when a real API hooks in.
export function listCampaignsSync(): Campaign[] {
  return CAMPAIGNS;
}

export function getCampaignSync(id: string): Campaign | null {
  return CAMPAIGNS.find((c) => c.id === id) ?? null;
}

export function getFeaturedCampaignSync(): Campaign {
  const campaigns = filterActionableCampaigns(CAMPAIGNS);
  return campaigns.find((c) => c.featured) ?? campaigns[0] ?? CAMPAIGNS[0];
}

async function fetchShowsApi<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      cache: "no-store",
      // Shows of restricted artists (#2836) are listed for viewers allowed to see them.
      headers: { Accept: "application/json", ...viewerAuthHeaders() },
    });
    if (!response.ok) {
      return null;
    }
    return await response.json() as T;
  } catch {
    return null;
  }
}

/**
 * An `Error` carrying the server's text as its message (as before), as an
 * `ApiRequestError` so a `403 step_up_*` answer can be recognised by
 * `withAdminStepUp` (#2380).
 */
function failedRequest(detail: string, fallback: string, status: number): ApiRequestError {
  let details: unknown;
  try {
    details = JSON.parse(detail);
  } catch {
    details = undefined;
  }
  return new ApiRequestError(detail || fallback, status, details);
}

async function mutateShowCampaign(path: string, input: {
  method: "POST" | "PATCH";
  token: string;
  body: Record<string, unknown> | FormData;
  /** #2380: sent as `X-Admin-Step-Up` on the money-release actions. */
  stepUpProof?: string;
}): Promise<Campaign> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${input.token}`,
  };
  if (input.stepUpProof) headers[ADMIN_STEP_UP_HEADER] = input.stepUpProof;
  let requestBody: BodyInit;
  if (typeof FormData !== "undefined" && input.body instanceof FormData) {
    requestBody = input.body;
  } else {
    headers["Content-Type"] = "application/json";
    requestBody = JSON.stringify(input.body);
  }
  const response = await fetch(`${API_BASE}${path}`, {
    method: input.method,
    headers,
    body: requestBody,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw failedRequest(detail, `Campaign update failed with status ${response.status}`, response.status);
  }

  return mapBackendCampaign(await response.json() as BackendShowCampaign);
}

function mapBackendCampaign(campaign: BackendShowCampaign, index = 0): Campaign {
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

function slugify(value: string): string {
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
