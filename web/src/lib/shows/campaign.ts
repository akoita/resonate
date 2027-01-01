import { formatNumber } from "../../i18n/format";
import { API_BASE, type Release } from "../api";
import { artistProfileHref, catalogArtistHref } from "../artistRoutes";
import type { ShowCampaignMode } from "../showInterest";
import { formatMoney, slugify } from "./mapCampaign";
import { mainReleaseCredits, normalizedArtistCredit, releaseCreditProfileId } from "./artistCandidates";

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

export const addDays = (days: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
};
