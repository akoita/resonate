import { ADMIN_STEP_UP_HEADER, API_BASE, ApiRequestError, viewerAuthHeaders } from "../api";
import { CAMPAIGNS } from "./sampleCampaigns";
import {
  type Campaign,
  type CampaignFeeBreakdown,
  type CampaignListOptions,
  type ShowCampaignDispute,
  filterActionableCampaigns,
} from "./campaign";
import { mapBackendCampaign, slugify } from "./mapCampaign";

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

export type BackendShowCampaign = {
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
