import { ARTIST_ACCOUNT_WHERE } from "../artist/creator-profile";
import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from "@nestjs/common";
import { createHash, randomUUID } from "crypto";
import { createPublicClient, http, parseAbi, type Address } from "viem";
import { baseSepolia, foundry, sepolia } from "viem/chains";
import type {
  Artist,
  ShowArtistAuthorityStatus,
  ShowCampaignBeneficiaryType,
  ShowCampaignLevel,
  ShowCampaignReleasePolicy,
  ShowCampaignStatus,
  ShowPledgeConfirmationStatus,
} from "@prisma/client";
import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { auditAdminBranch } from "../admin_audit/admin_branch_audit";
import { auditRef } from "../admin_audit/admin_audit.interceptor";
import { type AnalyticsGeoDimension } from "../analytics/analytics_event";
import { pseudonymousAnalyticsActorId } from "../analytics/analytics_identity";
import { AnalyticsInstrumentationService } from "../analytics/analytics_instrumentation.service";
import { ANALYTICS_CONSENT_POLICY_VERSION } from "../analytics/analytics_consent.service";
import {
  deleteExpiredShowPledgeDemandContexts,
  normalizeShowPledgeDemandGeo,
  showPledgeDemandContextFields,
} from "../scene_scout/show_pledge_demand";
import { StorageProvider } from "../storage/storage_provider";
import {
  getShowsVisualMaxBytes,
  getShowsVisualMaxTotalBytes,
  validateArtworkUpload,
} from "../shared/artwork-validation";
import { PayoutEligibilityService } from "../trust/payout-eligibility.service";
import {
  assertShowArtistAuthorityStatus,
  assertShowCampaignBeneficiaryType,
  assertShowCampaignLevel,
  assertShowCampaignReleasePolicy,
  assertShowCampaignStatus,
  assertShowPledgeConfirmationStatus,
} from "./show-status";

type Actor = {
  userId: string;
  role?: string;
};

type ReconciliationMismatchQuery = {
  contractCampaignId?: string | number | null;
  sinceMinutes?: number | null;
  limit?: number | null;
};

type ReconciliationMismatchRecord = {
  occurredAt: string;
  chainId: number | null;
  contractAddress: string | null;
  contractCampaignId: string | null;
  escrowEventName: string | null;
  transactionHash: string | null;
  blockNumber: string | null;
  reason: string | null;
  acknowledged: boolean;
  acknowledgedAt: string | null;
  acknowledgedByUserId: string | null;
  acknowledgementNote: string | null;
  revokedAt: string | null;
  revokedByUserId: string | null;
};

type ReconciliationAcknowledgementInput = {
  chainId?: unknown;
  contractAddress?: unknown;
  note?: unknown;
};

type ReconciliationIdentity = {
  chainId: number;
  contractAddress: string;
  contractCampaignId: string;
};

type CampaignBaseInput = {
  artistId?: string | null;
  artistDisplayName: string;
  artistImageUrl?: string | null;
  title?: string | null;
  description?: string | null;
  city: string;
  country: string;
  venueTarget?: string | null;
  targetDate?: string | null;
  deadline: string;
  goalAmountUnits?: string | null;
  minimumBackers?: number | null;
  currency?: string | null;
  paymentAssetId?: string | null;
  paymentAssetSymbol?: string | null;
  paymentAssetDecimals?: number | null;
  paymentTokenAddress?: string | null;
  chainId?: number | null;
  bookingTerms?: unknown;
  fulfillmentNotes?: string | null;
  metadata?: Record<string, unknown> | null;
};

type CreateSignalInput = CampaignBaseInput & {
  campaignLevel?: ShowCampaignLevel;
};

type CreateCampaignInput = CampaignBaseInput & {
  campaignLevel?: ShowCampaignLevel;
  sourceReleaseId?: unknown;
  artistAuthorityStatus?: ShowArtistAuthorityStatus;
  authorityCredentialId?: string | null;
  authorityEvidenceBundleId?: string | null;
  beneficiaryAddress?: string | null;
  beneficiaryType?: ShowCampaignBeneficiaryType | null;
  bookingDeadline?: string | null;
  releasePolicy?: ShowCampaignReleasePolicy | null;
  depositReleaseBps?: number | null;
  disputeWindowSeconds?: number | null;
  tiers?: CampaignTierInput[] | null;
};

type CampaignTierInput = {
  title: string;
  description?: string | null;
  amountUnits: string;
  currency?: string | null;
  paymentAssetId?: string | null;
  paymentAssetSymbol?: string | null;
  paymentAssetDecimals?: number | null;
  maxBackers?: number | null;
  sortOrder?: number | null;
  benefits?: Record<string, unknown> | null;
};

type AuthorityRequestInput = {
  beneficiaryAddress?: string | null;
  beneficiaryType?: ShowCampaignBeneficiaryType | null;
  authorityEvidenceBundleId?: string | null;
  evidence?: Record<string, unknown> | null;
  requestedAuthorityStatus?: ShowArtistAuthorityStatus | null;
};

type AuthorityApprovalInput = {
  authorityStatus: ShowArtistAuthorityStatus;
  authorityCredentialId?: string | null;
  authorityEvidenceBundleId?: string | null;
  beneficiaryAddress?: string | null;
  beneficiaryType?: ShowCampaignBeneficiaryType | null;
};

type AuthorityRejectionInput = {
  reason?: string | null;
  authorityEvidenceBundleId?: string | null;
  evidence?: Record<string, unknown> | null;
};

type AuthorityRevocationInput = {
  reason?: string | null;
  authorityEvidenceBundleId?: string | null;
  evidence?: Record<string, unknown> | null;
};

type ActivateCampaignInput = {
  contractAddress?: string | null;
  contractCampaignId?: string | null;
};

type CampaignVisualUploadInput = {
  hero?: Express.Multer.File | null;
  card?: Express.Multer.File | null;
  gallery?: Express.Multer.File[] | null;
};

type CampaignVisualOrderInput = {
  visualIds: string[];
};

type PledgeIntentInput = {
  tierId?: string | null;
  walletAddress: string;
  amountUnits?: string | null;
  paymentAssetId?: string | null;
  paymentAssetSymbol?: string | null;
  paymentAssetDecimals?: number | null;
  paymentTokenAddress?: string | null;
  chainId?: number | null;
  geo?: AnalyticsGeoDimension | null;
  metadata?: Record<string, unknown> | null;
};

type PledgeConfirmationInput = {
  transactionHash: string;
  blockNumber?: number | string | bigint | null;
  confirmationStatus?: ShowPledgeConfirmationStatus | null;
  failureReason?: string | null;
  receipt?: Record<string, unknown> | null;
};

type PledgeRefundConfirmationInput = {
  transactionHash: string;
  blockNumber?: number | string | bigint | null;
  receipt?: Record<string, unknown> | null;
};

type CampaignLifecycleInput = {
  evidenceBundleId?: string | null;
  reason?: string | null;
  evidence?: Record<string, unknown> | null;
};

type MyPledgesQuery = {
  walletAddress?: string | null;
  chainId?: number | string | null;
};

const DEFAULT_CURRENCY = "USD";
const DEFAULT_PAYMENT_ASSET_DECIMALS = 6;
const DEFAULT_DISPUTE_WINDOW_SECONDS = 604800;
// Mirror the escrow contract's createCampaign bounds so drafts can never carry
// terms the chain would reject at activation (ShowCampaignEscrow.sol:
// MIN_DISPUTE_WINDOW = 1 hours, MAX_DISPUTE_WINDOW = 90 days, and
// InvalidDeadline reverts when `deadline <= now || bookingDeadline <= deadline`).
const MIN_DISPUTE_WINDOW_SECONDS = 3600;
const MAX_DISPUTE_WINDOW_SECONDS = 7776000;
const MAX_RECONCILIATION_ACKNOWLEDGEMENT_NOTE_LENGTH = 1000;
const MAX_UINT256 = (1n << 256n) - 1n;
const AUTHORIZED_STATUSES: ShowArtistAuthorityStatus[] = [
  "artist_authorized",
  "trusted_source_authorized",
];
const TERMINAL_AUTHORITY_STATUSES: ShowArtistAuthorityStatus[] = [
  "rejected",
  "revoked",
  "expired",
];
const SHOW_ESCROW_READ_ABI = parseAbi([
  "function campaigns(uint256) view returns (bytes32 artistIdHash, bytes32 authorityHash, address beneficiary, address paymentToken, uint256 goalAmount, uint256 minimumBackers, uint256 deadline, uint256 bookingDeadline, uint256 depositReleaseBps, uint256 disputeWindowSeconds, uint256 totalPledged, uint256 totalRefunded, uint256 totalReleased, uint256 uniqueBackers, uint256 fulfilledAt, uint8 status, uint256 feeBps, uint256 totalFeePaid)",
  "function campaignFees(uint256 campaignId) view returns (uint256 feeBps, uint256 totalFeePaid)",
  "function campaignStatus(uint256 campaignId) view returns (uint8)",
  "function nextCampaignId() view returns (uint256)",
]);
// #1390: cap the newest-first discovery scan so a large escrow can't turn one
// operator click into hundreds of RPC reads.
const SHOW_DISCOVERY_SCAN_CAP = 200n;
const SHOW_ESCROW_STATUS_NAMES = [
  "Draft",
  "Active",
  "Funded",
  "BookingConfirmed",
  "DepositReleased",
  "Fulfilled",
  "Released",
  "Cancelled",
  "RefundAvailable",
  "Refunded",
] as const;

const SHOW_ESCROW_CHAIN_CONFIGS: Record<number, { chain: any; rpcEnvKeys: string[]; localFallback?: string }> = {
  31337: {
    chain: foundry,
    rpcEnvKeys: ["RPC_URL", "ANVIL_RPC_URL", "LOCAL_RPC_URL"],
    localFallback: "http://localhost:8545",
  },
  11155111: {
    chain: sepolia,
    rpcEnvKeys: ["RPC_URL", "SEPOLIA_RPC_URL"],
  },
  84532: {
    chain: baseSepolia,
    rpcEnvKeys: ["RPC_URL", "BASE_SEPOLIA_RPC_URL"],
  },
};

// #946: the fan-risk terms that the artist signs and an operator approves.
// Once authority is approved these become immutable (see approvedTermsHash):
// changing any of them requires revoking authority and re-approving, so a
// campaign can never silently swap the beneficiary wallet, goal, deadline, or
// refund/release terms out from under fans who already read them.
type CriticalTermsSource = {
  goalAmountUnits: string;
  deadline: Date | string;
  bookingDeadline?: Date | string | null;
  minimumBackers?: number | null;
  currency: string;
  paymentAssetSymbol: string;
  paymentAssetDecimals: number;
  paymentTokenAddress?: string | null;
  chainId: number;
  beneficiaryAddress?: string | null;
  beneficiaryType?: ShowCampaignBeneficiaryType | null;
  depositReleaseBps: number;
  releasePolicy: ShowCampaignReleasePolicy;
  disputeWindowSeconds: number;
  tiers: Array<{
    title: string;
    amountUnits: string;
    currency: string;
    paymentAssetSymbol: string;
    paymentAssetDecimals: number;
    maxBackers?: number | null;
    benefits?: unknown;
  }>;
};

function isoOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function subtractUnits(left: string | null | undefined, right: string | null | undefined): string {
  try {
    const value = BigInt(left ?? "0") - BigInt(right ?? "0");
    return value > 0n ? value.toString() : "0";
  } catch {
    return "0";
  }
}

function feeForAmount(amountUnits: string | null | undefined, feeBps: number | null | undefined): string | null {
  if (feeBps === null || feeBps === undefined) return null;
  if (!Number.isSafeInteger(feeBps) || feeBps < 0) return null;
  try {
    return (BigInt(amountUnits ?? "0") * BigInt(feeBps) / 10000n).toString();
  } catch {
    return null;
  }
}

function campaignFeeBreakdown(campaign: any) {
  const feeBps = Number.isSafeInteger(campaign.feeBps) ? campaign.feeBps : null;
  const estimatedFeeAtGoalUnits = feeForAmount(campaign.goalAmountUnits, feeBps);
  const estimatedNetToArtistAtGoalUnits =
    estimatedFeeAtGoalUnits === null
      ? null
      : subtractUnits(campaign.goalAmountUnits, estimatedFeeAtGoalUnits);
  const totalFeePaidUnits = campaign.totalFeePaidUnits ?? "0";
  return {
    feeBps,
    totalFeePaidUnits,
    grossReleasedUnits: campaign.totalReleasedUnits ?? "0",
    netReleasedToArtistUnits: subtractUnits(campaign.totalReleasedUnits, totalFeePaidUnits),
    estimatedFeeAtGoalUnits,
    estimatedNetToArtistAtGoalUnits,
    feeChargedOnlyOnSuccessfulRelease: true,
    refundFeeUnits: "0",
  };
}

// Canonical, presentation-independent view of the fan-risk terms. Tier order
// and sortOrder are deliberately excluded — reordering tiers is not a change to
// what a backer receives, so it must not break the lock.
function buildCriticalTermsSnapshot(source: CriticalTermsSource) {
  const tiers = (source.tiers ?? [])
    .map((tier) => ({
      title: tier.title,
      amountUnits: tier.amountUnits,
      currency: tier.currency,
      paymentAssetSymbol: tier.paymentAssetSymbol,
      paymentAssetDecimals: tier.paymentAssetDecimals,
      maxBackers: tier.maxBackers ?? null,
      benefits: tier.benefits ?? null,
    }))
    .sort((a, b) => a.amountUnits.localeCompare(b.amountUnits) || a.title.localeCompare(b.title));

  return {
    goalAmountUnits: source.goalAmountUnits,
    deadline: isoOrNull(source.deadline),
    bookingDeadline: isoOrNull(source.bookingDeadline),
    minimumBackers: source.minimumBackers ?? null,
    currency: source.currency,
    paymentAssetSymbol: source.paymentAssetSymbol,
    paymentAssetDecimals: source.paymentAssetDecimals,
    paymentTokenAddress: source.paymentTokenAddress ?? null,
    chainId: source.chainId,
    beneficiaryAddress: source.beneficiaryAddress ?? null,
    beneficiaryType: source.beneficiaryType ?? null,
    depositReleaseBps: source.depositReleaseBps,
    releasePolicy: source.releasePolicy,
    disputeWindowSeconds: source.disputeWindowSeconds,
    tiers,
  };
}

// Deterministic JSON: object keys sorted recursively so the hash is stable
// regardless of property insertion order.
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const entries = Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`);
  return `{${entries.join(",")}}`;
}

function hashCriticalTerms(source: CriticalTermsSource): string {
  return createHash("sha256").update(stableStringify(buildCriticalTermsSnapshot(source))).digest("hex");
}

// Build the critical-terms source from a persisted campaign row plus its tiers.
// `overrides` lets the approval path fold in a freshly-bound beneficiary before
// snapshotting.
function campaignCriticalTerms(
  campaign: {
    goalAmountUnits: string;
    deadline: Date;
    bookingDeadline: Date | null;
    minimumBackers: number | null;
    currency: string;
    paymentAssetSymbol: string;
    paymentAssetDecimals: number;
    paymentTokenAddress: string | null;
    chainId: number;
    beneficiaryAddress: string | null;
    beneficiaryType: ShowCampaignBeneficiaryType | null;
    depositReleaseBps: number;
    releasePolicy: ShowCampaignReleasePolicy;
    disputeWindowSeconds: number;
  },
  tiers: Array<{
    title: string;
    amountUnits: string;
    currency: string;
    paymentAssetSymbol: string;
    paymentAssetDecimals: number;
    maxBackers: number | null;
    benefits: unknown;
  }>,
  overrides: { beneficiaryAddress?: string | null; beneficiaryType?: ShowCampaignBeneficiaryType | null } = {},
): CriticalTermsSource {
  return {
    goalAmountUnits: campaign.goalAmountUnits,
    deadline: campaign.deadline,
    bookingDeadline: campaign.bookingDeadline,
    minimumBackers: campaign.minimumBackers,
    currency: campaign.currency,
    paymentAssetSymbol: campaign.paymentAssetSymbol,
    paymentAssetDecimals: campaign.paymentAssetDecimals,
    paymentTokenAddress: campaign.paymentTokenAddress,
    chainId: campaign.chainId,
    beneficiaryAddress: overrides.beneficiaryAddress ?? campaign.beneficiaryAddress,
    beneficiaryType: overrides.beneficiaryType ?? campaign.beneficiaryType,
    depositReleaseBps: campaign.depositReleaseBps,
    releasePolicy: campaign.releasePolicy,
    disputeWindowSeconds: campaign.disputeWindowSeconds,
    tiers,
  };
}

const SHOWS_CATALOG_CONTENT_STATUSES = ["ready", "published"];
const MAX_SHOWS_GALLERY_VISUALS = 8;
export const PUBLIC_DISCOVERY_EXCLUDED_CAMPAIGN_STATUSES = [
  "refund_available",
  "cancelled",
  "refunded",
  "released",
] as const satisfies readonly ShowCampaignStatus[];
const SHOW_CAMPAIGN_LIST_SCOPES = ["all"] as const;
type ShowCampaignListScope = typeof SHOW_CAMPAIGN_LIST_SCOPES[number];

function requireText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new BadRequestException(`${field} is required`);
  }
  return value.trim();
}

function optionalText(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function assertShowCampaignListScope(value: string): ShowCampaignListScope {
  if ((SHOW_CAMPAIGN_LIST_SCOPES as readonly string[]).includes(value)) {
    return value as ShowCampaignListScope;
  }
  throw new BadRequestException("Invalid campaign list scope");
}

function parseDate(value: unknown, field: string): Date {
  const text = requireText(value, field);
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException(`${field} must be a valid ISO date`);
  }
  return date;
}

function parseOptionalDate(value: unknown, field: string): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  return parseDate(value, field);
}

// #1356: single source of truth for the escrow's activation-time deadline and
// dispute-window rules. Create, update, and authority-approval all run this so
// a draft can never carry terms the contract's createCampaign would revert on
// (InvalidDeadline / InvalidDisputeWindow). `now` is injectable for tests.
function assertContractValidTerms(
  terms: { deadline: Date; bookingDeadline?: Date | null; disputeWindowSeconds?: number | null },
  now: number = Date.now(),
): void {
  if (terms.deadline.getTime() <= now) {
    throw new BadRequestException("deadline must be in the future");
  }
  if (terms.bookingDeadline && terms.bookingDeadline.getTime() <= terms.deadline.getTime()) {
    throw new BadRequestException("bookingDeadline must be after the funding deadline");
  }
  if (terms.disputeWindowSeconds !== undefined && terms.disputeWindowSeconds !== null) {
    if (
      terms.disputeWindowSeconds < MIN_DISPUTE_WINDOW_SECONDS ||
      terms.disputeWindowSeconds > MAX_DISPUTE_WINDOW_SECONDS
    ) {
      throw new BadRequestException(
        `disputeWindowSeconds must be between ${MIN_DISPUTE_WINDOW_SECONDS} and ${MAX_DISPUTE_WINDOW_SECONDS} seconds`,
      );
    }
  }
}

function optionalPositiveInteger(value: unknown, field: string): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new BadRequestException(`${field} must be a non-negative integer`);
  }
  return value;
}

function optionalPositiveSafeInteger(value: unknown, field: string): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const parsed = typeof value === "string" ? Number(value) : value;
  if (typeof parsed !== "number" || !Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new BadRequestException(`${field} must be a positive integer`);
  }
  return parsed;
}

function requireAmountUnits(value: unknown, field: string): string {
  const text = requireText(value, field);
  if (!/^[0-9]+$/.test(text) || BigInt(text) <= 0n) {
    throw new BadRequestException(`${field} must be a positive integer amount in base units`);
  }
  return text;
}

function parseOptionalBlockNumber(value: unknown): bigint | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value === "bigint") {
    if (value < 0n) throw new BadRequestException("blockNumber must be a non-negative integer");
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new BadRequestException("blockNumber must be a non-negative integer");
    }
    return BigInt(value);
  }
  if (typeof value === "string" && /^[0-9]+$/.test(value)) {
    return BigInt(value);
  }
  throw new BadRequestException("blockNumber must be a non-negative integer");
}

function validateTransactionHash(value: unknown) {
  const text = requireText(value, "transactionHash").toLowerCase();
  if (!/^0x[a-f0-9]{64}$/.test(text)) {
    throw new BadRequestException("transactionHash must be a valid EVM transaction hash");
  }
  return text;
}

function optionalJsonObject(value: unknown, field: string): Prisma.InputJsonObject | undefined {
  if (value === undefined) return undefined;
  if (value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new BadRequestException(`${field} must be an object`);
  }
  return value as Prisma.InputJsonObject;
}

function mergeMetadata(existing: Prisma.JsonValue | null | undefined, patch: Record<string, unknown>): Prisma.InputJsonObject {
  return {
    ...(typeof existing === "object" && existing && !Array.isArray(existing)
      ? existing as Record<string, unknown>
      : {}),
    ...patch,
  } as Prisma.InputJsonObject;
}

function validateOptionalAddress(address: string | null | undefined, field: string) {
  if (address === undefined) return undefined;
  if (address === null) return null;
  const normalized = address.trim().toLowerCase();
  if (!/^0x[a-f0-9]{40}$/.test(normalized)) {
    throw new BadRequestException(`${field} must be a valid EVM address`);
  }
  return normalized;
}

function slugifyParts(parts: string[]) {
  const slug = parts
    .join(" ")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    // The line above leaves single dashes only, so no "+" is needed here. A
    // "-+$" would backtrack polynomially on hostile input.
    .replace(/^-|-$/g, "")
    .slice(0, 72);
  return slug || `campaign-${Date.now()}`;
}

function campaignTitle(input: Pick<CampaignBaseInput, "title">, artistDisplayName: string, city: string) {
  return optionalText(input.title) ?? `${artistDisplayName} in ${city}`;
}

/** Which route an operator reached a campaign through (#2380). A closed set: the audit detail never takes free text. */
type OperatorCampaignAccess =
  | "update_draft"
  | "upload_visuals"
  | "replace_visual"
  | "delete_visual"
  | "reorder_visuals"
  | "request_authority"
  | "activate"
  | "cancel";

function isPrivilegedActor(actor: Actor) {
  return ["admin", "operator"].includes(actor.role ?? "");
}

/** Clamp an optional numeric query param to [min, max], falling back on invalid input. */
function clampInteger(
  value: number | null | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  const rounded = Math.trunc(parsed);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

/** Normalize a contractCampaignId filter to the canonical string the bridge stores. */
function normalizeContractCampaignId(
  value: string | number | null | undefined,
): string | undefined {
  if (value === null || value === undefined) return undefined;
  const text = String(value).trim();
  return text.length > 0 ? text : undefined;
}

function normalizeReconciliationContractCampaignId(value: unknown): string {
  const text = typeof value === "string" || typeof value === "number"
    ? String(value).trim()
    : "";
  if (!/^[0-9]+$/.test(text)) {
    throw new BadRequestException("contractCampaignId must be a positive uint256");
  }
  const parsed = BigInt(text);
  if (parsed <= 0n || parsed > MAX_UINT256) {
    throw new BadRequestException("contractCampaignId must be a positive uint256");
  }
  return parsed.toString();
}

function parseReconciliationChainId(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > 2_147_483_647) {
    throw new BadRequestException("chainId must be a positive PostgreSQL integer");
  }
  return parsed;
}

function parseReconciliationAddress(value: unknown): string {
  if (typeof value !== "string") {
    throw new BadRequestException("contractAddress must be a valid nonzero EVM address");
  }
  const address = validateOptionalAddress(value, "contractAddress");
  if (!address || /^0x0{40}$/.test(address)) {
    throw new BadRequestException("contractAddress must be a valid nonzero EVM address");
  }
  return address;
}

function parseAcknowledgementNote(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    throw new BadRequestException("note must be a string");
  }
  const note = value.trim();
  if (!note) return null;
  if (note.length > MAX_RECONCILIATION_ACKNOWLEDGEMENT_NOTE_LENGTH) {
    throw new BadRequestException(
      `note must be at most ${MAX_RECONCILIATION_ACKNOWLEDGEMENT_NOTE_LENGTH} characters`,
    );
  }
  return note;
}

function reconciliationIdentityKey(identity: ReconciliationIdentity): string {
  return `${identity.chainId}:${identity.contractAddress}:${identity.contractCampaignId}`;
}

function reconciliationIdentityFromUnknown(input: {
  chainId: unknown;
  contractAddress: unknown;
  contractCampaignId: unknown;
}): ReconciliationIdentity | null {
  try {
    return {
      chainId: parseReconciliationChainId(input.chainId),
      contractAddress: parseReconciliationAddress(input.contractAddress),
      contractCampaignId: normalizeReconciliationContractCampaignId(input.contractCampaignId),
    };
  } catch {
    return null;
  }
}

function stringOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
}

function configuredNumber(keys: string[], fallback: number) {
  for (const key of keys) {
    const value = process.env[key]?.trim();
    if (!value) continue;
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return fallback;
}

function defaultChainId() {
  return configuredNumber(["SHOWS_DEFAULT_CHAIN_ID", "PAYMENT_CHAIN_ID", "AA_CHAIN_ID", "CHAIN_ID"], 84532);
}

function configuredRpcUrl(keys: string[], fallback?: string): string | null {
  for (const key of keys) {
    const value = process.env[key]?.trim();
    if (value) return value;
  }
  return fallback ?? null;
}

function showEscrowClient(chainId: number) {
  const config = SHOW_ESCROW_CHAIN_CONFIGS[chainId];
  if (!config) return null;
  const rpcUrl = configuredRpcUrl(config.rpcEnvKeys, config.localFallback);
  if (!rpcUrl) return null;
  return createPublicClient({
    chain: { ...config.chain, id: chainId },
    transport: http(rpcUrl),
  });
}

/**
 * Resolve the deployed `ShowCampaignEscrow` address for a chain from
 * deployment-handoff config (#947). Mirrors the per-chain env pattern used for
 * the marketplace/content-protection contracts, with a chain-agnostic
 * `SHOW_CAMPAIGN_ESCROW_ADDRESS` fallback. Returns null for unset, malformed,
 * or zero addresses so callers fail closed rather than binding to 0x0.
 */
const SHOW_CAMPAIGN_ESCROW_ADDRESS_ENVS: Record<number, string[]> = {
  31337: ["SHOW_CAMPAIGN_ESCROW_ADDRESS"],
  11155111: ["SEPOLIA_SHOW_CAMPAIGN_ESCROW_ADDRESS", "SHOW_CAMPAIGN_ESCROW_ADDRESS"],
  84532: ["BASE_SEPOLIA_SHOW_CAMPAIGN_ESCROW_ADDRESS", "SHOW_CAMPAIGN_ESCROW_ADDRESS"],
  421614: ["ARBITRUM_SEPOLIA_SHOW_CAMPAIGN_ESCROW_ADDRESS", "SHOW_CAMPAIGN_ESCROW_ADDRESS"],
};

export function configuredShowCampaignEscrowAddress(chainId: number): string | null {
  const candidates = SHOW_CAMPAIGN_ESCROW_ADDRESS_ENVS[chainId] ?? ["SHOW_CAMPAIGN_ESCROW_ADDRESS"];
  for (const key of candidates) {
    const raw = process.env[key]?.trim();
    if (!raw) continue;
    if (!/^0x[0-9a-fA-F]{40}$/.test(raw)) continue;
    if (/^0x0{40}$/i.test(raw)) continue;
    return raw;
  }
  return null;
}

function defaultPaymentAssetSymbol() {
  return process.env.SHOWS_DEFAULT_PAYMENT_ASSET_SYMBOL?.trim() || "USDC";
}

function parseContractCampaignId(value: string | null | undefined): bigint | null {
  if (!value || !/^[0-9]+$/.test(value)) return null;
  const parsed = BigInt(value);
  return parsed > 0n ? parsed : null;
}

function numberFromChain(value: bigint, field: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`${field} exceeds safe integer range`);
  }
  return Number(value);
}

function showEscrowStatusName(value: number): string {
  return SHOW_ESCROW_STATUS_NAMES[value] ?? `Unknown(${value})`;
}

/**
 * Public campaign DTO (#949). Explicit whitelist for unauthenticated reads:
 * exposes the trust state, immutable terms, and on-chain reconciliation fields
 * the fan-facing UI needs, while NEVER leaking sensitive authority evidence /
 * credential references, internal storage URIs, ops notes, indexer cursors, or
 * the raw lifecycle-event log (which carries actor ids and metadata).
 */
export function serializePublicShowCampaign(campaign: any) {
  const tiers = Array.isArray(campaign.tiers)
    ? campaign.tiers.map((tier: any) => ({
        id: tier.id,
        title: tier.title,
        description: tier.description ?? null,
        amountUnits: tier.amountUnits,
        currency: tier.currency,
        paymentAssetId: tier.paymentAssetId ?? null,
        paymentAssetSymbol: tier.paymentAssetSymbol,
        paymentAssetDecimals: tier.paymentAssetDecimals,
        maxBackers: tier.maxBackers ?? null,
        sortOrder: tier.sortOrder,
        benefits: tier.benefits ?? null,
        isActive: tier.isActive,
      }))
    : undefined;
  const visuals = Array.isArray(campaign.visuals)
    ? campaign.visuals.map((visual: any) => ({
        id: visual.id,
        role: visual.role,
        publicUrl: visual.publicUrl,
        mimeType: visual.mimeType,
        artworkRevision: visual.artworkRevision,
        sortOrder: visual.sortOrder,
        caption: visual.caption ?? null,
        credit: visual.credit ?? null,
      }))
    : undefined;

  // #1224: public artist presentation from the joined `artist` relation
  // (image / summary / social links). These are the same public fields shown on
  // the catalog artist page — never authority evidence — so they are safe to
  // whitelist here for "Meet the artist" surfaces on list + detail.
  // Sample (fixture) campaigns carry their own presentation in metadata: the
  // seed links them to the real catalog artist without writing sample copy
  // onto that profile, so the profile's own fields win and the sample fills gaps.
  const sample = fixtureArtistPresentation(campaign.metadata);
  const artist = campaign.artist || sample
    ? {
        imageUrl: campaign.artist?.imageUrl ?? sample?.imageUrl ?? null,
        summary: campaign.artist?.summary ?? sample?.summary ?? null,
        socialLinks: campaign.artist?.socialLinks ?? sample?.socialLinks ?? null,
      }
    : undefined;

  // #950: fan-visible dispute state. Derived from the disputes relation when
  // included; never exposes operator notes, reasons, or initiator identity.
  const disputeRows: Array<{ status?: string }> = Array.isArray(campaign.disputes)
    ? campaign.disputes
    : [];
  const disputeStatus = disputeRows.some((d) => d.status === "open")
    ? "active"
    : disputeRows.some((d) => d.status === "resolved")
      ? "resolved"
      : "none";
  const disputeWindowClosesAt =
    campaign.status === "fulfilled" && campaign.fulfilledAt
      ? new Date(
          new Date(campaign.fulfilledAt).getTime() +
            (campaign.disputeWindowSeconds ?? 0) * 1000,
        ).toISOString()
      : null;

  return {
    id: campaign.id,
    slug: campaign.slug,
    artistId: campaign.artistId ?? null,
    sourceReleaseId: campaign.sourceReleaseId ?? null,
    artistDisplayName: campaign.artistDisplayName,
    artistImageUrl: campaign.artistImageUrl ?? null,
    heroImageUrl: campaign.heroImageUrl ?? null,
    cardImageUrl: campaign.cardImageUrl ?? null,
    title: campaign.title,
    description: campaign.description ?? null,
    city: campaign.city,
    country: campaign.country,
    venueTarget: campaign.venueTarget ?? null,
    targetDate: campaign.targetDate ?? null,
    deadline: campaign.deadline,
    bookingDeadline: campaign.bookingDeadline ?? null,
    goalAmountUnits: campaign.goalAmountUnits,
    minimumBackers: campaign.minimumBackers ?? null,
    currency: campaign.currency,
    paymentAssetId: campaign.paymentAssetId ?? null,
    paymentAssetSymbol: campaign.paymentAssetSymbol,
    paymentAssetDecimals: campaign.paymentAssetDecimals,
    paymentTokenAddress: campaign.paymentTokenAddress ?? null,
    chainId: campaign.chainId,
    contractAddress: campaign.contractAddress ?? null,
    contractCampaignId: campaign.contractCampaignId ?? null,
    status: campaign.status,
    campaignLevel: campaign.campaignLevel,
    // #2668: `interest` campaigns collect "I would come", never pledges.
    mode: campaign.mode ?? "pledge",
    // Authority/beneficiary SUMMARY only — status + beneficiary (public on-chain
    // data), never the evidence-bundle / credential identifiers.
    artistAuthorityStatus: campaign.artistAuthorityStatus,
    beneficiaryAddress: campaign.beneficiaryAddress ?? null,
    beneficiaryType: campaign.beneficiaryType ?? null,
    // Immutable terms + release policy.
    releasePolicy: campaign.releasePolicy,
    depositReleaseBps: campaign.depositReleaseBps,
    disputeWindowSeconds: campaign.disputeWindowSeconds,
    // #950: fan-visible dispute summary (no operator notes / initiator identity).
    disputeStatus,
    disputeWindowClosesAt,
    // On-chain reconciliation (driven by the #948 indexer).
    onChainStatus: campaign.onChainStatus ?? null,
    raisedAmountUnits: campaign.raisedAmountUnits,
    totalRefundedUnits: campaign.totalRefundedUnits,
    totalReleasedUnits: campaign.totalReleasedUnits,
    feeBps: Number.isSafeInteger(campaign.feeBps) ? campaign.feeBps : null,
    totalFeePaid: campaign.totalFeePaidUnits ?? "0",
    totalFeePaidUnits: campaign.totalFeePaidUnits ?? "0",
    campaignFeeBreakdown: campaignFeeBreakdown(campaign),
    confirmedPledgeCount: campaign.confirmedPledgeCount,
    uniqueBackerCount: campaign.uniqueBackerCount,
    // Lifecycle timestamps (public state transitions).
    activatedAt: campaign.activatedAt ?? null,
    fundedAt: campaign.fundedAt ?? null,
    bookingConfirmedAt: campaign.bookingConfirmedAt ?? null,
    depositReleasedAt: campaign.depositReleasedAt ?? null,
    fulfilledAt: campaign.fulfilledAt ?? null,
    releasedAt: campaign.releasedAt ?? null,
    cancelledAt: campaign.cancelledAt ?? null,
    refundAvailableAt: campaign.refundAvailableAt ?? null,
    refundedAt: campaign.refundedAt ?? null,
    createdAt: campaign.createdAt,
    updatedAt: campaign.updatedAt,
    ...(tiers !== undefined ? { tiers } : {}),
    ...(visuals !== undefined ? { visuals } : {}),
    ...(artist !== undefined ? { artist } : {}),
  };
}

/**
 * Operator/owner view of a campaign (#949 operator-scoped read). Extends the
 * public DTO with the fields the public read withholds — authority evidence /
 * credential ids and the full dispute list (id, reason, outcome, operator note)
 * — so the operator console can prefill review inputs and resolve a specific
 * dispute by id. Only reachable behind owner/operator authorization.
 */
export function serializeManagedShowCampaign(campaign: any) {
  return {
    ...serializePublicShowCampaign(campaign),
    authorityCredentialId: campaign.authorityCredentialId ?? null,
    authorityEvidenceBundleId: campaign.authorityEvidenceBundleId ?? null,
    bookingEvidenceBundleId: campaign.bookingEvidenceBundleId ?? null,
    fulfillmentEvidenceBundleId: campaign.fulfillmentEvidenceBundleId ?? null,
    disputes: Array.isArray(campaign.disputes)
      ? campaign.disputes.map((d: any) => ({
          id: d.id,
          status: d.status,
          outcome: d.outcome ?? null,
          reason: d.reason ?? null,
          operatorNote: d.operatorNote ?? null,
          initiatorRole: d.initiatorRole ?? null,
          createdAt: d.createdAt,
          resolvedAt: d.resolvedAt ?? null,
        }))
      : [],
  };
}

function configuredDefaultPaymentTokenAddress() {
  return validateOptionalAddress(
    optionalText(process.env.SHOWS_DEFAULT_PAYMENT_TOKEN_ADDRESS)
      ?? optionalText(process.env.PAYMENT_USDC_ADDRESS),
    "SHOWS_DEFAULT_PAYMENT_TOKEN_ADDRESS",
  ) ?? null;
}

function configuredAllowedPaymentTokenAddresses() {
  const values = [
    ...(process.env.SHOWS_ALLOWED_PAYMENT_TOKEN_ADDRESSES ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    optionalText(process.env.SHOWS_DEFAULT_PAYMENT_TOKEN_ADDRESS),
    optionalText(process.env.PAYMENT_USDC_ADDRESS),
  ].filter(Boolean) as string[];

  return new Set(values.map((value) => validateOptionalAddress(value, "SHOWS_ALLOWED_PAYMENT_TOKEN_ADDRESSES")!));
}

function visualExtension(mimeType: string) {
  if (mimeType === "image/jpeg") return "jpg";
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  return "bin";
}

@Injectable()
export class ShowsService {
  private readonly logger = new Logger(ShowsService.name);

  private lazyPayoutEligibilityService?: PayoutEligibilityService;

  constructor(
    @Optional() private readonly analyticsInstrumentationService?: AnalyticsInstrumentationService,
    @Optional() private readonly storageProvider?: StorageProvider,
    @Optional() private readonly payoutEligibilityService?: PayoutEligibilityService,
  ) {}

  /**
   * Fail-closed access to the payout-eligibility gate (#1498). Prefers the
   * DI-provided singleton, but always resolves a working instance so the gate
   * can never silently no-op — even when ShowsService is `new`'d in a test.
   */
  private getPayoutEligibilityService(): PayoutEligibilityService {
    if (this.payoutEligibilityService) {
      return this.payoutEligibilityService;
    }
    if (!this.lazyPayoutEligibilityService) {
      this.lazyPayoutEligibilityService = new PayoutEligibilityService();
    }
    return this.lazyPayoutEligibilityService;
  }

  async listCampaigns(query: { includeSignals?: boolean; status?: string; scope?: string } = {}) {
    const includeSignals = query.includeSignals === true;
    const requestedStatus = optionalText(query.status);
    const status = requestedStatus ? assertShowCampaignStatus(requestedStatus) : null;
    const requestedScope = optionalText(query.scope);
    const scope = requestedScope ? assertShowCampaignListScope(requestedScope) : null;
    const campaigns = await prisma.showCampaign.findMany({
      where: {
        ...(status
          ? { status }
          : scope === "all"
            ? {}
            : {
                status: { notIn: [...PUBLIC_DISCOVERY_EXCLUDED_CAMPAIGN_STATUSES] },
                // An `active` campaign whose pledge deadline has passed missed
                // its goal and can no longer take pledges; until its lifecycle
                // moves it to refunds it must not be offered as backable.
                // Funded/booked campaigns stay listed after their deadline.
                NOT: { status: "active", deadline: { lte: new Date() } },
              }),
        ...(includeSignals ? {} : { campaignLevel: { not: "signal" } }),
      },
      include: {
        artist: { select: { imageUrl: true, summary: true, socialLinks: true } },
        tiers: { where: { isActive: true }, orderBy: { sortOrder: "asc" } },
        visuals: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
        disputes: { select: { status: true } },
      },
      orderBy: [{ createdAt: "desc" }],
      take: 100,
    });
    // #949: whitelist DTO — never leak sensitive authority/internal fields.
    return campaigns.map((campaign) => serializePublicShowCampaign(campaign));
  }

  /**
   * Public campaign read by slug or, failing that, by internal id (#2130): the
   * create/update API and some backend-built hrefs carry the id, so `/shows/<id>`
   * must resolve too. The slug is tried first and stays the canonical URL.
   */
  async getCampaign(slugOrId: string) {
    const include = {
      artist: { select: { imageUrl: true, summary: true, socialLinks: true } },
      tiers: { where: { isActive: true }, orderBy: { sortOrder: "asc" as const } },
      visuals: { orderBy: [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }] },
      disputes: { select: { status: true } },
    };
    const campaign =
      (await prisma.showCampaign.findUnique({ where: { slug: slugOrId }, include }))
      ?? (await prisma.showCampaign.findUnique({ where: { id: slugOrId }, include }));
    if (!campaign) {
      throw new NotFoundException("Show campaign not found");
    }
    // #949: public reads go through a whitelist DTO so sensitive authority
    // evidence / credential references and internal fields are never exposed.
    return serializePublicShowCampaign(campaign);
  }

  /**
   * #949: operator/owner-scoped campaign read. Reuses getCampaignForMutation's
   * authorization (operator/admin OR the campaign's managing artist), then
   * returns the managed DTO including the withheld authority evidence ids and
   * the full dispute list (so the operator console can prefill review inputs
   * and resolve a dispute by id, unblocking the #950 operator controls).
   */
  async getManagedCampaign(actor: Actor, campaignId: string) {
    const base = await this.getCampaignForMutation(actor, campaignId, null);
    const campaign = await prisma.showCampaign.findUnique({
      where: { id: base.id },
      include: {
        tiers: { where: { isActive: true }, orderBy: { sortOrder: "asc" } },
        visuals: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
        disputes: { orderBy: { createdAt: "desc" } },
      },
    });
    return serializeManagedShowCampaign(campaign!);
  }

  async createSignal(actor: Actor, input: CreateSignalInput) {
    const normalized = this.normalizeCampaignBase(input, {
      defaultGoalAmountUnits: input.goalAmountUnits ?? "0",
      defaultChainId: input.chainId ?? defaultChainId(),
    });
    const title = campaignTitle(input, normalized.artistDisplayName, normalized.city);
    const slug = await this.uniqueSlug(title, normalized.country);

    const campaign = await prisma.showCampaign.create({
      data: {
        ...normalized,
        slug,
        title,
        status: "draft",
        campaignLevel: "signal",
        artistAuthorityStatus: "none",
        releasePolicy: "refund_only_until_booking",
        events: {
          create: {
            eventType: "campaign_signal_created",
            actorUserId: actor.userId,
            nextStatus: "draft",
            metadata: {
              campaignLevel: "signal",
              source: "shows-api",
            },
          },
        },
      },
      include: { events: true, tiers: true },
    });
    await this.recordShowAnalytics("shows.signal_created", actor, campaign, {
      campaignLevel: "signal",
    });
    return campaign;
  }

  async createDraftCampaign(actor: Actor, input: CreateCampaignInput) {
    const artistIdentity = await this.resolveCampaignArtistIdentity(actor, input.artistId ?? null);
    const beneficiaryArtistIdentity = isPrivilegedActor(actor)
      ? artistIdentity
      : await this.resolveActorArtistProfile(actor);
    const normalized = this.normalizeCampaignBase(
      this.withPlatformArtistIdentity(input, artistIdentity),
      {
        defaultGoalAmountUnits: input.goalAmountUnits ?? undefined,
        defaultChainId: input.chainId ?? defaultChainId(),
      },
    );
    const campaignLevel = input.campaignLevel
      ? assertShowCampaignLevel(input.campaignLevel)
      : "active_escrow_campaign";
    if (campaignLevel === "signal") {
      throw new BadRequestException("Use /shows/signals for fan-proposed demand signals");
    }
    await this.assertCampaignCatalogSubject(actor, normalized, artistIdentity);
    const sourceReleaseId = await this.normalizeDraftSourceReleaseId(
      input.sourceReleaseId,
      artistIdentity,
      normalized.artistDisplayName,
    );

    const depositReleaseBps = input.depositReleaseBps ?? 0;
    if (!Number.isSafeInteger(depositReleaseBps) || depositReleaseBps < 0 || depositReleaseBps > 3000) {
      throw new BadRequestException("depositReleaseBps must be between 0 and 3000");
    }

    const authorityStatus = input.artistAuthorityStatus
      ? assertShowArtistAuthorityStatus(input.artistAuthorityStatus)
      : "none";
    if (TERMINAL_AUTHORITY_STATUSES.includes(authorityStatus)) {
      throw new BadRequestException("Use the authority review endpoints for terminal authority states");
    }
    // #946: escrow authorization is an operator decision. Without this guard a
    // self-serve artist could POST artistAuthorityStatus:"artist_authorized"
    // and then self-activate an escrow campaign with their own payout wallet,
    // bypassing operator review entirely (mirrors the guard in requestAuthority).
    if (AUTHORIZED_STATUSES.includes(authorityStatus) && !isPrivilegedActor(actor)) {
      throw new ForbiddenException("Authority approval must be performed by an operator");
    }
    const beneficiary = await this.normalizeCampaignBeneficiary(actor, beneficiaryArtistIdentity, input);
    const releasePolicy = input.releasePolicy
      ? assertShowCampaignReleasePolicy(input.releasePolicy)
      : "refund_only_until_booking";
    const bookingDeadline = parseOptionalDate(input.bookingDeadline, "bookingDeadline");
    const disputeWindowSeconds = input.disputeWindowSeconds ?? DEFAULT_DISPUTE_WINDOW_SECONDS;
    // #1356: mirror the escrow's createCampaign bounds so we never persist a
    // draft the chain would reject at activation.
    assertContractValidTerms({ deadline: normalized.deadline, bookingDeadline, disputeWindowSeconds });
    const title = campaignTitle(input, normalized.artistDisplayName, normalized.city);
    const slug = await this.uniqueSlug(title, normalized.country);
    const tiers = this.normalizeCampaignTiers(input.tiers ?? [], normalized);

    // #946: if an operator stands a campaign up already authorized, the approved
    // terms must be snapshotted now so the same immutability lock applies as when
    // authority is granted through the review flow.
    const authorizedAtCreate = AUTHORIZED_STATUSES.includes(authorityStatus);
    if (authorizedAtCreate && (!beneficiary.address || !beneficiary.type)) {
      throw new BadRequestException("beneficiaryAddress and beneficiaryType are required to create an authorized campaign");
    }
    const approvedTermsSource: CriticalTermsSource | null = authorizedAtCreate
      ? {
          goalAmountUnits: normalized.goalAmountUnits,
          deadline: normalized.deadline,
          bookingDeadline,
          minimumBackers: normalized.minimumBackers ?? null,
          currency: normalized.currency,
          paymentAssetSymbol: normalized.paymentAssetSymbol,
          paymentAssetDecimals: normalized.paymentAssetDecimals,
          paymentTokenAddress: normalized.paymentTokenAddress ?? null,
          chainId: normalized.chainId,
          beneficiaryAddress: beneficiary.address,
          beneficiaryType: beneficiary.type,
          depositReleaseBps,
          releasePolicy,
          disputeWindowSeconds,
          tiers,
        }
      : null;
    const approvedTermsHash = approvedTermsSource ? hashCriticalTerms(approvedTermsSource) : null;

    const campaign = await prisma.showCampaign.create({
      data: {
        ...normalized,
        sourceReleaseId,
        slug,
        title,
        status: "draft",
        campaignLevel,
        artistAuthorityStatus: authorityStatus,
        authorityCredentialId: optionalText(input.authorityCredentialId),
        authorityEvidenceBundleId: optionalText(input.authorityEvidenceBundleId),
        approvedTermsHash,
        beneficiaryAddress: beneficiary.address,
        beneficiaryType: beneficiary.type,
        bookingDeadline,
        releasePolicy,
        depositReleaseBps,
        disputeWindowSeconds,
        ...(approvedTermsSource
          ? { metadata: mergeMetadata(normalized.metadata as Prisma.JsonValue | undefined, { approvedTerms: buildCriticalTermsSnapshot(approvedTermsSource) }) }
          : {}),
        ...(tiers.length > 0 ? { tiers: { create: tiers } } : {}),
        events: {
          create: {
            eventType: "campaign_created",
            actorUserId: actor.userId,
            nextStatus: "draft",
            metadata: {
              campaignLevel,
              artistAuthorityStatus: authorityStatus,
              ...(approvedTermsHash ? { approvedTermsHash } : {}),
              source: "shows-api",
            },
          },
        },
      },
      include: { events: true, tiers: true },
    });
    await this.recordShowAnalytics("shows.campaign_created", actor, campaign, {
      campaignLevel,
      artistAuthorityStatus: authorityStatus,
    });
    return campaign;
  }

  async updateDraftCampaign(actor: Actor, campaignId: string, input: CreateCampaignInput) {
    const campaign = await this.getCampaignForMutation(actor, campaignId, "update_draft");
    if (campaign.status !== "draft") {
      throw new BadRequestException("Only draft campaigns can be edited");
    }
    if (campaign.campaignLevel === "signal") {
      throw new BadRequestException("Use the signal flow for fan-proposed campaigns");
    }

    const artistIdentity = await this.resolveCampaignArtistIdentity(actor, input.artistId ?? campaign.artistId);
    const beneficiaryArtistIdentity = isPrivilegedActor(actor)
      ? artistIdentity
      : await this.resolveActorArtistProfile(actor);
    const normalized = this.normalizeCampaignBase(
      this.withPlatformArtistIdentity(input, artistIdentity),
      {
        defaultGoalAmountUnits: input.goalAmountUnits ?? undefined,
        defaultChainId: input.chainId ?? campaign.chainId,
      },
    );
    await this.assertCampaignCatalogSubject(actor, normalized, artistIdentity);
    const sourceReleaseId = await this.normalizeDraftSourceReleaseId(
      input.sourceReleaseId === undefined ? campaign.sourceReleaseId : input.sourceReleaseId,
      artistIdentity,
      normalized.artistDisplayName,
    );
    const depositReleaseBps = input.depositReleaseBps ?? campaign.depositReleaseBps;
    if (!Number.isSafeInteger(depositReleaseBps) || depositReleaseBps < 0 || depositReleaseBps > 3000) {
      throw new BadRequestException("depositReleaseBps must be between 0 and 3000");
    }

    const beneficiary = await this.normalizeCampaignBeneficiary(actor, beneficiaryArtistIdentity, input, {
      address: campaign.beneficiaryAddress,
      type: campaign.beneficiaryType,
    });
    const releasePolicy = input.releasePolicy
      ? assertShowCampaignReleasePolicy(input.releasePolicy)
      : campaign.releasePolicy;
    const tiers = this.normalizeCampaignTiers(input.tiers ?? [], normalized);
    const title = campaignTitle(input, normalized.artistDisplayName, normalized.city);
    const bookingDeadline = parseOptionalDate(input.bookingDeadline, "bookingDeadline");
    const disputeWindowSeconds = input.disputeWindowSeconds ?? campaign.disputeWindowSeconds;
    // #1356: edits are subject to the same contract-validity bounds as create.
    assertContractValidTerms({ deadline: normalized.deadline, bookingDeadline, disputeWindowSeconds });

    // #946: once artist authority is approved the critical fan-risk terms are
    // locked. We refuse any edit that would change them (the update endpoint is
    // a full replace, so an unchanged edit re-sends identical terms and hashes
    // the same). To change terms, an operator must revoke authority — which
    // clears the snapshot — then request re-approval.
    if (AUTHORIZED_STATUSES.includes(campaign.artistAuthorityStatus)) {
      const nextTermsHash = hashCriticalTerms({
        goalAmountUnits: normalized.goalAmountUnits,
        deadline: normalized.deadline,
        bookingDeadline,
        minimumBackers: normalized.minimumBackers ?? null,
        currency: normalized.currency,
        paymentAssetSymbol: normalized.paymentAssetSymbol,
        paymentAssetDecimals: normalized.paymentAssetDecimals,
        paymentTokenAddress: normalized.paymentTokenAddress ?? null,
        chainId: normalized.chainId,
        beneficiaryAddress: beneficiary.address,
        beneficiaryType: beneficiary.type,
        depositReleaseBps,
        releasePolicy,
        disputeWindowSeconds,
        tiers,
      });
      let approvedHash = campaign.approvedTermsHash;
      if (!approvedHash) {
        const existingTiers = await prisma.showCampaignTier.findMany({ where: { campaignId: campaign.id } });
        approvedHash = hashCriticalTerms(campaignCriticalTerms(campaign, existingTiers));
      }
      if (nextTermsHash !== approvedHash) {
        throw new BadRequestException(
          "Critical campaign terms are locked after artist authority approval; revoke authority before changing terms, then request re-approval",
        );
      }
    }

    return prisma.$transaction(async (tx) => {
      await tx.showCampaignTier.deleteMany({ where: { campaignId: campaign.id } });
      return tx.showCampaign.update({
        where: { id: campaign.id },
        data: {
          ...normalized,
          sourceReleaseId,
          title,
          beneficiaryAddress: beneficiary.address,
          beneficiaryType: beneficiary.type,
          authorityEvidenceBundleId: optionalText(input.authorityEvidenceBundleId),
          bookingDeadline,
          releasePolicy,
          depositReleaseBps,
          disputeWindowSeconds,
          tiers: tiers.length > 0 ? { create: tiers } : undefined,
          events: {
            create: {
              eventType: "campaign_updated",
              actorUserId: actor.userId,
              previousStatus: campaign.status,
              nextStatus: campaign.status,
              metadata: {
                source: "shows-api",
                tierCount: tiers.length,
              },
            },
          },
        },
        include: { events: { orderBy: { createdAt: "desc" }, take: 5 }, tiers: true },
      });
    });
  }

  async uploadCampaignVisuals(actor: Actor, campaignId: string, input: CampaignVisualUploadInput) {
    if (!this.storageProvider) {
      throw new BadRequestException("Campaign visual storage is not configured");
    }
    const campaign = await this.getCampaignForMutation(actor, campaignId, "upload_visuals");
    if (campaign.status !== "draft") {
      throw new BadRequestException("Campaign visuals can only be changed while the campaign is a draft");
    }
    const galleryFiles = input.gallery?.filter(Boolean) ?? [];
    if (!input.hero && !input.card && galleryFiles.length === 0) {
      throw new BadRequestException("Provide at least one campaign visual");
    }
    if (galleryFiles.length > MAX_SHOWS_GALLERY_VISUALS) {
      throw new BadRequestException(`Provide ${MAX_SHOWS_GALLERY_VISUALS} or fewer gallery visuals`);
    }
    const existingGalleryCount = await prisma.showCampaignVisual.count({
      where: { campaignId: campaign.id, role: "gallery" },
    });
    if (existingGalleryCount + galleryFiles.length > MAX_SHOWS_GALLERY_VISUALS) {
      throw new BadRequestException(`Campaigns can have ${MAX_SHOWS_GALLERY_VISUALS} or fewer gallery visuals`);
    }

    const visualFiles = [
      ...(input.hero ? [{ slot: "hero", file: input.hero }] : []),
      ...(input.card ? [{ slot: "card", file: input.card }] : []),
      ...galleryFiles.map((file, index) => ({ slot: `gallery-${index + 1}`, file })),
    ];
    const totalEncodedBytes = visualFiles.reduce(
      (total, { file }) => total + Math.max(file.buffer.length, file.size ?? 0),
      0,
    );
    const maxTotalBytes = getShowsVisualMaxTotalBytes();
    if (totalEncodedBytes > maxTotalBytes) {
      throw new BadRequestException(
        `Campaign visuals must total ${Math.floor(maxTotalBytes / (1024 * 1024))} MiB or less`,
      );
    }
    for (const { slot, file } of visualFiles) {
      validateArtworkUpload(file, { field: `${slot} visual`, maxBytes: getShowsVisualMaxBytes() });
    }

    const updates: Prisma.ShowCampaignUpdateInput = {};
    if (input.hero) {
      const stored = await this.storeCampaignVisual(campaign.id, "hero", input.hero);
      updates.heroImageStorageUri = stored.storageUri;
      updates.heroImageMimeType = stored.mimeType;
      updates.heroImageUrl = `/shows/campaigns/${campaign.id}/visuals/hero`;
      await this.upsertCampaignVisualAsset(campaign.id, "hero", {
        publicUrl: `/shows/campaigns/${campaign.id}/visuals/hero`,
        storageUri: stored.storageUri,
        mimeType: stored.mimeType,
        sortOrder: 0,
      });
    }
    if (input.card) {
      const stored = await this.storeCampaignVisual(campaign.id, "card", input.card);
      updates.cardImageStorageUri = stored.storageUri;
      updates.cardImageMimeType = stored.mimeType;
      updates.cardImageUrl = `/shows/campaigns/${campaign.id}/visuals/card`;
      await this.upsertCampaignVisualAsset(campaign.id, "card", {
        publicUrl: `/shows/campaigns/${campaign.id}/visuals/card`,
        storageUri: stored.storageUri,
        mimeType: stored.mimeType,
        sortOrder: 1,
      });
    }
    for (const [index, file] of galleryFiles.entries()) {
      const visualId = randomUUID();
      const stored = await this.storeCampaignVisual(campaign.id, `gallery-${index + 1}`, file);
      await prisma.showCampaignVisual.create({
        data: {
          id: visualId,
          campaignId: campaign.id,
          role: "gallery",
          publicUrl: `/shows/campaigns/${campaign.id}/visuals/${visualId}`,
          storageUri: stored.storageUri,
          mimeType: stored.mimeType,
          sortOrder: 10 + index,
        },
      });
    }

    const updated = await prisma.showCampaign.update({
      where: { id: campaign.id },
      data: {
        ...updates,
        events: {
          create: {
            eventType: "campaign_updated",
            actorUserId: actor.userId,
            previousStatus: campaign.status,
            nextStatus: campaign.status,
            metadata: {
              source: "shows-api",
              visualSlots: [
                ...(input.hero ? ["hero"] : []),
                ...(input.card ? ["card"] : []),
                ...(galleryFiles.length > 0 ? ["gallery"] : []),
              ],
              galleryVisualCount: galleryFiles.length,
            },
          },
        },
      },
      include: {
        events: { orderBy: { createdAt: "desc" }, take: 5 },
        tiers: true,
        visuals: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
      },
    });
    await this.recordShowAnalytics("shows.campaign_visuals_updated", actor, updated, {
      visualSlots: [
        ...(input.hero ? ["hero"] : []),
        ...(input.card ? ["card"] : []),
        ...(galleryFiles.length > 0 ? ["gallery"] : []),
      ],
      galleryVisualCount: galleryFiles.length,
    });
    return updated;
  }

  async replaceCampaignVisual(
    actor: Actor,
    campaignId: string,
    visualRef: string,
    file: Express.Multer.File | null,
  ) {
    if (!file) {
      throw new BadRequestException("Provide a campaign visual file");
    }
    const campaign = await this.getCampaignForMutation(actor, campaignId, "replace_visual");
    if (campaign.status !== "draft") {
      throw new BadRequestException("Campaign visuals can only be changed while the campaign is a draft");
    }

    const visual = await this.findCampaignVisualForEdit(campaign.id, visualRef);
    const stored = await this.storeCampaignVisual(campaign.id, visual.role, file);
    const previousStorageUri = visual.storageUri;
    const updates: Prisma.ShowCampaignUpdateInput = {};
    if (visual.role === "hero") {
      updates.heroImageStorageUri = stored.storageUri;
      updates.heroImageMimeType = stored.mimeType;
      updates.heroImageUrl = `/shows/campaigns/${campaign.id}/visuals/hero`;
    }
    if (visual.role === "card") {
      updates.cardImageStorageUri = stored.storageUri;
      updates.cardImageMimeType = stored.mimeType;
      updates.cardImageUrl = `/shows/campaigns/${campaign.id}/visuals/card`;
    }

    const updated = await prisma.showCampaign.update({
      where: { id: campaign.id },
      data: {
        ...updates,
        visuals: {
          update: {
            where: { id: visual.id },
            data: {
              storageUri: stored.storageUri,
              mimeType: stored.mimeType,
              publicUrl: visual.publicUrl,
              artworkRevision: { increment: 1 },
            },
          },
        },
        events: {
          create: {
            eventType: "campaign_updated",
            actorUserId: actor.userId,
            previousStatus: campaign.status,
            nextStatus: campaign.status,
            metadata: {
              source: "shows-api",
              visualAction: "replace",
              visualRole: visual.role,
            },
          },
        },
      },
      include: {
        events: { orderBy: { createdAt: "desc" }, take: 5 },
        tiers: true,
        visuals: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
      },
    });
    await this.deleteStoredCampaignVisual(previousStorageUri);
    await this.recordShowAnalytics("shows.campaign_visuals_updated", actor, updated, {
      visualAction: "replace",
      visualSlots: [visual.role],
      galleryVisualCount: updated.visuals.filter((item) => item.role === "gallery").length,
    });
    return updated;
  }

  async deleteCampaignVisual(actor: Actor, campaignId: string, visualRef: string) {
    const campaign = await this.getCampaignForMutation(actor, campaignId, "delete_visual");
    if (campaign.status !== "draft") {
      throw new BadRequestException("Campaign visuals can only be changed while the campaign is a draft");
    }

    const visual = await this.findCampaignVisualForEdit(campaign.id, visualRef);
    const updates: Prisma.ShowCampaignUpdateInput = {};
    if (visual.role === "hero") {
      updates.heroImageStorageUri = null;
      updates.heroImageMimeType = null;
      updates.heroImageUrl = null;
    }
    if (visual.role === "card") {
      updates.cardImageStorageUri = null;
      updates.cardImageMimeType = null;
      updates.cardImageUrl = null;
    }

    const updated = await prisma.showCampaign.update({
      where: { id: campaign.id },
      data: {
        ...updates,
        visuals: {
          delete: { id: visual.id },
        },
        events: {
          create: {
            eventType: "campaign_updated",
            actorUserId: actor.userId,
            previousStatus: campaign.status,
            nextStatus: campaign.status,
            metadata: {
              source: "shows-api",
              visualAction: "delete",
              visualRole: visual.role,
            },
          },
        },
      },
      include: {
        events: { orderBy: { createdAt: "desc" }, take: 5 },
        tiers: true,
        visuals: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
      },
    });
    await this.deleteStoredCampaignVisual(visual.storageUri);
    await this.recordShowAnalytics("shows.campaign_visuals_updated", actor, updated, {
      visualAction: "delete",
      visualSlots: [visual.role],
      galleryVisualCount: updated.visuals.filter((item) => item.role === "gallery").length,
    });
    return updated;
  }

  async reorderCampaignVisuals(actor: Actor, campaignId: string, input: CampaignVisualOrderInput) {
    const campaign = await this.getCampaignForMutation(actor, campaignId, "reorder_visuals");
    if (campaign.status !== "draft") {
      throw new BadRequestException("Campaign visuals can only be changed while the campaign is a draft");
    }
    const visualIds = input.visualIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0);
    if (visualIds.length > MAX_SHOWS_GALLERY_VISUALS) {
      throw new BadRequestException(`Campaigns can have ${MAX_SHOWS_GALLERY_VISUALS} or fewer gallery visuals`);
    }
    if (new Set(visualIds).size !== visualIds.length) {
      throw new BadRequestException("Gallery visual order contains duplicate items");
    }

    const existing = await prisma.showCampaignVisual.findMany({
      where: { campaignId: campaign.id, role: "gallery" },
      select: { id: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    const existingIds = existing.map((visual) => visual.id);
    if (visualIds.length !== existingIds.length || existingIds.some((id) => !visualIds.includes(id))) {
      throw new BadRequestException("Gallery visual order must include every existing gallery visual exactly once");
    }

    const updated = await prisma.$transaction(async (tx) => {
      await Promise.all(visualIds.map((id, index) => tx.showCampaignVisual.update({
        where: { id },
        data: { sortOrder: 10 + index },
      })));
      return tx.showCampaign.update({
        where: { id: campaign.id },
        data: {
          events: {
            create: {
              eventType: "campaign_updated",
              actorUserId: actor.userId,
              previousStatus: campaign.status,
              nextStatus: campaign.status,
              metadata: {
                source: "shows-api",
                visualAction: "reorder",
                galleryVisualCount: visualIds.length,
              },
            },
          },
        },
        include: {
          events: { orderBy: { createdAt: "desc" }, take: 5 },
          tiers: true,
          visuals: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
        },
      });
    });
    await this.recordShowAnalytics("shows.campaign_visuals_updated", actor, updated, {
      visualAction: "reorder",
      visualSlots: ["gallery"],
      galleryVisualCount: visualIds.length,
    });
    return updated;
  }

  async getCampaignVisual(campaignIdOrSlug: string, visualRef: string, _artworkRevision?: string) {
    if (!this.storageProvider) return null;
    const campaign = await prisma.showCampaign.findFirst({
      where: {
        OR: [
          { id: campaignIdOrSlug },
          { slug: campaignIdOrSlug },
        ],
      },
      select: {
        heroImageStorageUri: true,
        heroImageMimeType: true,
        cardImageStorageUri: true,
        cardImageMimeType: true,
        visuals: {
          where: {
            OR: [
              { id: visualRef },
              ...(visualRef === "hero" || visualRef === "card" ? [{ role: visualRef }] : []),
            ],
          },
          select: { storageUri: true, mimeType: true, artworkRevision: true },
          take: 1,
        },
      },
    });
    if (!campaign) return null;

    const visual = campaign.visuals?.[0];
    if (_artworkRevision !== undefined) {
      if (!/^[1-9]\d*$/.test(_artworkRevision) || !visual) return null;
      const requestedRevision = Number(_artworkRevision);
      if (!Number.isSafeInteger(requestedRevision) || requestedRevision > visual.artworkRevision) {
        return null;
      }
    }

    let storageUri = visualRef === "hero" ? campaign.heroImageStorageUri : visualRef === "card" ? campaign.cardImageStorageUri : null;
    let mimeType = visualRef === "hero" ? campaign.heroImageMimeType : visualRef === "card" ? campaign.cardImageMimeType : null;
    if (!storageUri || !mimeType) {
      storageUri = visual?.storageUri ?? null;
      mimeType = visual?.mimeType ?? null;
    }
    if (!storageUri || !mimeType) return null;

    const data = await this.storageProvider.download(storageUri);
    if (!data) return null;
    return { data, mimeType };
  }

  async requestAuthority(actor: Actor, campaignId: string, input: AuthorityRequestInput) {
    const campaign = await this.getCampaignForMutation(actor, campaignId, "request_authority");
    if (campaign.status !== "draft") {
      throw new BadRequestException("Artist authority can only be requested before campaign activation");
    }
    const requested = input.requestedAuthorityStatus
      ? assertShowArtistAuthorityStatus(input.requestedAuthorityStatus)
      : "artist_acknowledged";
    if (AUTHORIZED_STATUSES.includes(requested)) {
      throw new BadRequestException("Authority approval must be performed by an operator");
    }
    if (TERMINAL_AUTHORITY_STATUSES.includes(requested)) {
      throw new BadRequestException("Use the authority review endpoints for terminal authority states");
    }

    const artistIdentity = isPrivilegedActor(actor)
      ? await this.campaignArtistIdentity(campaign.artistId)
      : await this.resolveActorArtistProfile(actor);
    const beneficiary = await this.normalizeCampaignBeneficiary(actor, artistIdentity, input, {
      address: campaign.beneficiaryAddress,
      type: campaign.beneficiaryType,
    });
    const authorityEvidenceBundleId = optionalText(input.authorityEvidenceBundleId)
      ?? campaign.authorityEvidenceBundleId;
    const evidence = optionalJsonObject(input.evidence, "evidence");

    return prisma.showCampaign.update({
      where: { id: campaign.id },
      data: {
        artistAuthorityStatus: requested,
        beneficiaryAddress: beneficiary.address,
        beneficiaryType: beneficiary.type,
        authorityEvidenceBundleId,
        metadata: mergeMetadata(campaign.metadata, {
          ...(evidence !== undefined ? { authorityRequestEvidence: evidence } : {}),
        }),
        events: {
          create: {
            eventType: "artist_authority_requested",
            actorUserId: actor.userId,
            previousStatus: campaign.status,
            nextStatus: campaign.status,
            metadata: {
              requestedAuthorityStatus: requested,
              authorityEvidenceBundleId,
            },
          },
        },
      },
      include: { events: { orderBy: { createdAt: "desc" }, take: 5 }, tiers: true },
    });
  }

  async approveAuthority(actor: Actor, campaignId: string, input: AuthorityApprovalInput) {
    if (!isPrivilegedActor(actor)) {
      throw new ForbiddenException("Only operators can approve artist authority");
    }
    const campaign = await this.findCampaignOrThrow(campaignId);
    if (campaign.status !== "draft") {
      throw new BadRequestException("Artist authority can only be approved before campaign activation");
    }
    const authorityStatus = assertShowArtistAuthorityStatus(input.authorityStatus);
    if (!AUTHORIZED_STATUSES.includes(authorityStatus)) {
      throw new BadRequestException("Approved authority status must authorize escrow activation");
    }
    const beneficiaryAddress = validateOptionalAddress(optionalText(input.beneficiaryAddress), "beneficiaryAddress")
      ?? campaign.beneficiaryAddress;
    const beneficiaryType = input.beneficiaryType
      ? assertShowCampaignBeneficiaryType(input.beneficiaryType)
      : campaign.beneficiaryType;
    if (!beneficiaryAddress || !beneficiaryType) {
      throw new BadRequestException("beneficiaryAddress and beneficiaryType are required for authority approval");
    }
    // #1356: approval locks the terms, so refuse to lock terms the escrow would
    // reject at activation. Re-validate the CURRENT persisted deadline/dispute
    // values — a draft may predate the create/update validation. The operator
    // must fix the draft (edit the deadlines) before authority can be approved.
    try {
      assertContractValidTerms({
        deadline: campaign.deadline,
        bookingDeadline: campaign.bookingDeadline,
        disputeWindowSeconds: campaign.disputeWindowSeconds,
      });
    } catch (error) {
      const detail = error instanceof BadRequestException ? error.message : "invalid campaign terms";
      throw new BadRequestException(
        `Cannot approve authority: ${detail}. Edit the draft to fix the campaign terms before approving.`,
      );
    }

    // #946: snapshot exactly the fan-risk terms being approved (with the freshly
    // bound beneficiary). approvedTermsHash then locks those terms until
    // authority is revoked, and activation re-verifies the live terms match.
    const tiers = await prisma.showCampaignTier.findMany({ where: { campaignId: campaign.id } });
    const approvedTermsSource = campaignCriticalTerms(campaign, tiers, { beneficiaryAddress, beneficiaryType });
    const approvedTermsHash = hashCriticalTerms(approvedTermsSource);

    return prisma.showCampaign.update({
      where: { id: campaign.id },
      data: {
        artistAuthorityStatus: authorityStatus,
        authorityCredentialId: optionalText(input.authorityCredentialId) ?? campaign.authorityCredentialId,
        authorityEvidenceBundleId: optionalText(input.authorityEvidenceBundleId) ?? campaign.authorityEvidenceBundleId,
        beneficiaryAddress,
        beneficiaryType,
        approvedTermsHash,
        metadata: mergeMetadata(campaign.metadata, { approvedTerms: buildCriticalTermsSnapshot(approvedTermsSource) }),
        artistAcceptedAt: new Date(),
        events: {
          create: {
            eventType: "artist_authority_approved",
            actorUserId: actor.userId,
            previousStatus: campaign.status,
            nextStatus: campaign.status,
            metadata: { artistAuthorityStatus: authorityStatus, approvedTermsHash },
          },
        },
      },
      include: { events: { orderBy: { createdAt: "desc" }, take: 5 }, tiers: true },
    });
  }

  async rejectAuthority(actor: Actor, campaignId: string, input: AuthorityRejectionInput = {}) {
    if (!isPrivilegedActor(actor)) {
      throw new ForbiddenException("Only operators can reject artist authority");
    }
    const campaign = await this.findCampaignOrThrow(campaignId);
    if (campaign.status !== "draft") {
      throw new BadRequestException("Artist authority can only be rejected before campaign activation");
    }
    const evidence = optionalJsonObject(input.evidence, "evidence");
    const authorityEvidenceBundleId = optionalText(input.authorityEvidenceBundleId)
      ?? campaign.authorityEvidenceBundleId;

    return prisma.showCampaign.update({
      where: { id: campaign.id },
      data: {
        artistAuthorityStatus: "rejected",
        authorityCredentialId: null,
        // #946: clear the approved-terms lock so the campaign can be re-edited.
        approvedTermsHash: null,
        authorityEvidenceBundleId,
        metadata: mergeMetadata(campaign.metadata, {
          approvedTerms: null,
          ...(evidence !== undefined ? { authorityRejectionEvidence: evidence } : {}),
        }),
        events: {
          create: {
            eventType: "artist_authority_rejected",
            actorUserId: actor.userId,
            previousStatus: campaign.status,
            nextStatus: campaign.status,
            metadata: {
              reason: optionalText(input.reason),
              authorityEvidenceBundleId,
            },
          },
        },
      },
      include: { events: { orderBy: { createdAt: "desc" }, take: 5 }, tiers: true },
    });
  }

  async revokeAuthority(actor: Actor, campaignId: string, input: AuthorityRevocationInput = {}) {
    if (!isPrivilegedActor(actor)) {
      throw new ForbiddenException("Only operators can revoke artist authority");
    }
    const campaign = await this.findCampaignOrThrow(campaignId);
    if (["released", "refunded"].includes(campaign.status)) {
      throw new BadRequestException("Completed campaigns cannot have authority revoked");
    }
    const evidence = optionalJsonObject(input.evidence, "evidence");
    const authorityEvidenceBundleId = optionalText(input.authorityEvidenceBundleId)
      ?? campaign.authorityEvidenceBundleId;

    return prisma.showCampaign.update({
      where: { id: campaign.id },
      data: {
        artistAuthorityStatus: "revoked",
        authorityCredentialId: null,
        // #946: clearing the lock is what lets an operator amend terms — revoke,
        // edit, then request re-approval (which re-snapshots the new terms).
        approvedTermsHash: null,
        authorityEvidenceBundleId,
        metadata: mergeMetadata(campaign.metadata, {
          approvedTerms: null,
          ...(evidence !== undefined ? { authorityRevocationEvidence: evidence } : {}),
        }),
        events: {
          create: {
            eventType: "artist_authority_revoked",
            actorUserId: actor.userId,
            previousStatus: campaign.status,
            nextStatus: campaign.status,
            metadata: {
              reason: optionalText(input.reason),
              authorityEvidenceBundleId,
            },
          },
        },
      },
      include: { events: { orderBy: { createdAt: "desc" }, take: 5 }, tiers: true },
    });
  }

  async expireAuthority(actor: Actor, campaignId: string, input: AuthorityRevocationInput = {}) {
    if (!isPrivilegedActor(actor)) {
      throw new ForbiddenException("Only operators can expire artist authority");
    }
    const campaign = await this.findCampaignOrThrow(campaignId);
    if (campaign.status !== "draft") {
      throw new BadRequestException("Artist authority can only expire before campaign activation");
    }
    const evidence = optionalJsonObject(input.evidence, "evidence");
    const authorityEvidenceBundleId = optionalText(input.authorityEvidenceBundleId)
      ?? campaign.authorityEvidenceBundleId;

    return prisma.showCampaign.update({
      where: { id: campaign.id },
      data: {
        artistAuthorityStatus: "expired",
        authorityCredentialId: null,
        // #946: clear the approved-terms lock so the campaign can be re-edited.
        approvedTermsHash: null,
        authorityEvidenceBundleId,
        metadata: mergeMetadata(campaign.metadata, {
          approvedTerms: null,
          ...(evidence !== undefined ? { authorityExpiryEvidence: evidence } : {}),
        }),
        events: {
          create: {
            eventType: "artist_authority_expired",
            actorUserId: actor.userId,
            previousStatus: campaign.status,
            nextStatus: campaign.status,
            metadata: {
              reason: optionalText(input.reason),
              authorityEvidenceBundleId,
            },
          },
        },
      },
      include: { events: { orderBy: { createdAt: "desc" }, take: 5 }, tiers: true },
    });
  }

  async activateCampaign(actor: Actor, campaignId: string, input: ActivateCampaignInput = {}) {
    const campaign = await this.getCampaignForMutation(actor, campaignId, "activate");
    if (campaign.campaignLevel !== "active_escrow_campaign") {
      throw new BadRequestException("Only active escrow campaigns can be activated");
    }
    if (!AUTHORIZED_STATUSES.includes(campaign.artistAuthorityStatus)) {
      throw new BadRequestException("Artist authority must be approved before activation");
    }
    if (!campaign.beneficiaryAddress || !campaign.beneficiaryType) {
      throw new BadRequestException("Campaign beneficiary must be bound before activation");
    }
    if (campaign.status !== "draft") {
      throw new BadRequestException("Only draft campaigns can be activated");
    }

    // #946: defense in depth. The update lock should already prevent terms from
    // drifting after approval, but re-verify here so a direct DB edit or any
    // future write path that bypasses updateDraftCampaign can never activate a
    // campaign on terms the artist never approved.
    if (campaign.approvedTermsHash) {
      const tiers = await prisma.showCampaignTier.findMany({ where: { campaignId: campaign.id } });
      const liveTermsHash = hashCriticalTerms(campaignCriticalTerms(campaign, tiers));
      if (liveTermsHash !== campaign.approvedTermsHash) {
        throw new BadRequestException(
          "Campaign terms changed since artist authority approval; re-approval is required before activation",
        );
      }
    }

    const activated = await prisma.showCampaign.update({
      where: { id: campaign.id },
      data: {
        status: "active",
        activatedAt: new Date(),
        // #947: an explicit per-campaign address wins; otherwise discover the
        // deployed escrow for the campaign's chain from deployment-handoff
        // config so operators don't paste addresses by hand.
        contractAddress: validateOptionalAddress(optionalText(input.contractAddress), "contractAddress")
          ?? campaign.contractAddress
          ?? configuredShowCampaignEscrowAddress(campaign.chainId ?? defaultChainId()),
        contractCampaignId: optionalText(input.contractCampaignId) ?? campaign.contractCampaignId,
        events: {
          create: {
            eventType: "campaign_activated",
            actorUserId: actor.userId,
            previousStatus: "draft",
            nextStatus: "active",
            metadata: {
              artistAuthorityStatus: campaign.artistAuthorityStatus,
              beneficiaryAddress: campaign.beneficiaryAddress,
              releasePolicy: campaign.releasePolicy,
            },
          },
        },
      },
      include: { events: { orderBy: { createdAt: "desc" }, take: 5 }, tiers: true },
    });
    const hydrated = await this.hydrateLinkedCampaignFromChainOrWarn(activated);
    return serializeManagedShowCampaign(hydrated);
  }

  async resyncCampaignFromChain(actor: Actor, campaignId: string) {
    if (!isPrivilegedActor(actor)) {
      throw new ForbiddenException("Only operators can re-sync campaign chain state");
    }
    const campaign = await this.findCampaignOrThrow(campaignId);
    const hydrated = await this.hydrateLinkedCampaignFromChain(campaign);
    return serializeManagedShowCampaign(hydrated);
  }

  /**
   * #1271 ops tool + drill assertion surface: list reconciliation mismatches the
   * escrow indexer detected, newest first. Reads the durable analytics facts the
   * domain-event bridge writes for `shows.campaign_reconciliation_mismatch`, so
   * an operator (or the staging drift drill) can confirm a specific on-chain
   * drift was observed without tailing Cloud Logging. Operator/admin only.
   */
  async listReconciliationMismatches(
    actor: Actor,
    query: ReconciliationMismatchQuery = {},
  ): Promise<ReconciliationMismatchRecord[]> {
    if (!isPrivilegedActor(actor)) {
      throw new ForbiddenException("Only operators can read reconciliation mismatches");
    }
    const sinceMinutes = clampInteger(query.sinceMinutes, 1440, 1, 10080);
    const limit = clampInteger(query.limit, 50, 1, 200);
    const since = new Date(Date.now() - sinceMinutes * 60 * 1000);

    const where: Prisma.AnalyticsEventWhereInput = {
      eventName: "shows.campaign_reconciliation_mismatch",
      occurredAt: { gte: since },
    };
    const contractCampaignId = normalizeContractCampaignId(query.contractCampaignId);
    if (contractCampaignId !== undefined) {
      // Bridge stores contractCampaignId as the subjectId (string). Fall back to
      // a payload match so a record is never missed if the subject is absent.
      where.OR = [
        { subjectId: contractCampaignId },
        { payload: { path: ["contractCampaignId"], equals: contractCampaignId } },
      ];
    }

    const rows = await prisma.analyticsEvent.findMany({
      where,
      orderBy: { occurredAt: "desc" },
      take: limit,
      select: { occurredAt: true, subjectId: true, payload: true },
    });

    const records = rows.map((row) => {
      const payload = (row.payload ?? {}) as Record<string, unknown>;
      return {
        occurredAt: row.occurredAt.toISOString(),
        chainId: null as number | null,
        contractAddress: null as string | null,
        contractCampaignId: stringOrNull(payload.contractCampaignId ?? row.subjectId),
        escrowEventName: stringOrNull(payload.escrowEventName),
        transactionHash: stringOrNull(payload.transactionHash),
        blockNumber: stringOrNull(payload.blockNumber),
        reason: stringOrNull(payload.reason),
        identity: reconciliationIdentityFromUnknown({
          chainId: payload.chainId,
          contractAddress: payload.contractAddress,
          contractCampaignId: payload.contractCampaignId ?? row.subjectId,
        }),
      };
    });

    // Facts emitted before #1534 do not carry chain/address. Resolve those from
    // the durable indexed log only when txHash + campaign id identifies exactly
    // one escrow triple; never guess from campaign id alone.
    const legacyRecords = records.filter(
      (record) => !record.identity && record.transactionHash && record.contractCampaignId,
    );
    if (legacyRecords.length > 0) {
      const transactionHashes = [...new Set(legacyRecords.map((record) => record.transactionHash!))];
      const campaignIds = [...new Set(legacyRecords.map((record) => record.contractCampaignId!))];
      const escrowEvents = await prisma.showCampaignEscrowEvent.findMany({
        where: {
          transactionHash: { in: transactionHashes },
          contractCampaignId: { in: campaignIds },
        },
        select: {
          transactionHash: true,
          contractCampaignId: true,
          chainId: true,
          contractAddress: true,
        },
      });
      const candidates = new Map<string, Map<string, ReconciliationIdentity>>();
      for (const event of escrowEvents) {
        if (!event.contractCampaignId) continue;
        const identity = reconciliationIdentityFromUnknown(event);
        if (!identity) continue;
        const correlationKey = `${event.transactionHash}:${event.contractCampaignId}`;
        const identities = candidates.get(correlationKey) ?? new Map();
        identities.set(reconciliationIdentityKey(identity), identity);
        candidates.set(correlationKey, identities);
      }
      for (const record of legacyRecords) {
        const identities = candidates.get(`${record.transactionHash}:${record.contractCampaignId}`);
        if (identities?.size === 1) record.identity = [...identities.values()][0];
      }
    }

    const identities = new Map<string, ReconciliationIdentity>();
    for (const record of records) {
      if (record.identity) identities.set(reconciliationIdentityKey(record.identity), record.identity);
    }
    const acknowledgements = identities.size > 0
      ? await prisma.showEscrowReconciliationAcknowledgement.findMany({
          where: {
            OR: [...identities.values()].map((identity) => ({
              chainId: identity.chainId,
              contractAddress: identity.contractAddress,
              contractCampaignId: identity.contractCampaignId,
            })),
          },
        })
      : [];
    const acknowledgementByIdentity = new Map(
      acknowledgements.map((acknowledgement) => [
        reconciliationIdentityKey(acknowledgement),
        acknowledgement,
      ]),
    );

    return records.map(({ identity, ...record }): ReconciliationMismatchRecord => {
      const acknowledgement = identity
        ? acknowledgementByIdentity.get(reconciliationIdentityKey(identity))
        : undefined;
      return {
        ...record,
        chainId: identity?.chainId ?? null,
        contractAddress: identity?.contractAddress ?? null,
        acknowledged: Boolean(acknowledgement && acknowledgement.revokedAt === null),
        acknowledgedAt: acknowledgement?.acknowledgedAt.toISOString() ?? null,
        acknowledgedByUserId: acknowledgement?.acknowledgedByUserId ?? null,
        acknowledgementNote: acknowledgement?.note ?? null,
        revokedAt: acknowledgement?.revokedAt?.toISOString() ?? null,
        revokedByUserId: acknowledgement?.revokedByUserId ?? null,
      };
    });
  }

  async acknowledgeReconciliationMismatch(
    actor: Actor,
    contractCampaignIdInput: unknown,
    input: ReconciliationAcknowledgementInput,
  ) {
    if (!isPrivilegedActor(actor)) {
      throw new ForbiddenException("Only operators can acknowledge reconciliation mismatches");
    }
    const identity: ReconciliationIdentity = {
      chainId: parseReconciliationChainId(input.chainId),
      contractAddress: parseReconciliationAddress(input.contractAddress),
      contractCampaignId: normalizeReconciliationContractCampaignId(contractCampaignIdInput),
    };
    const note = parseAcknowledgementNote(input.note);
    const indexedEvent = await prisma.showCampaignEscrowEvent.findFirst({
      where: {
        chainId: identity.chainId,
        contractAddress: { equals: identity.contractAddress, mode: "insensitive" },
        contractCampaignId: identity.contractCampaignId,
      },
      select: { id: true },
    });
    if (!indexedEvent) {
      throw new NotFoundException("No indexed escrow event exists for this campaign identity");
    }
    const acknowledgement = await prisma.$transaction(async (tx) => {
      // Reactivation is conditional so concurrent/retried POSTs preserve the
      // first actor/time/note for each active acknowledgement period.
      await tx.showEscrowReconciliationAcknowledgement.updateMany({
        where: { ...identity, revokedAt: { not: null } },
        data: {
          acknowledgedByUserId: actor.userId,
          acknowledgedAt: new Date(),
          note,
          revokedAt: null,
          revokedByUserId: null,
        },
      });
      return tx.showEscrowReconciliationAcknowledgement.upsert({
        where: { chainId_contractAddress_contractCampaignId: identity },
        create: {
          ...identity,
          acknowledgedByUserId: actor.userId,
          note,
        },
        update: {},
      });
    });
    return {
      chainId: acknowledgement.chainId,
      contractAddress: acknowledgement.contractAddress,
      contractCampaignId: acknowledgement.contractCampaignId,
      acknowledged: true,
      acknowledgedAt: acknowledgement.acknowledgedAt.toISOString(),
      acknowledgedByUserId: acknowledgement.acknowledgedByUserId,
      acknowledgementNote: acknowledgement.note,
      revokedAt: null,
      revokedByUserId: null,
    };
  }

  async removeReconciliationAcknowledgement(
    actor: Actor,
    contractCampaignIdInput: unknown,
    input: ReconciliationAcknowledgementInput,
  ) {
    if (!isPrivilegedActor(actor)) {
      throw new ForbiddenException("Only operators can remove reconciliation acknowledgements");
    }
    const identity: ReconciliationIdentity = {
      chainId: parseReconciliationChainId(input.chainId),
      contractAddress: parseReconciliationAddress(input.contractAddress),
      contractCampaignId: normalizeReconciliationContractCampaignId(contractCampaignIdInput),
    };
    const acknowledgement = await prisma.$transaction(async (tx) => {
      // Conditional update makes repeated/concurrent DELETEs idempotent and
      // preserves the first revoker and timestamp for the audit trail.
      await tx.showEscrowReconciliationAcknowledgement.updateMany({
        where: { ...identity, revokedAt: null },
        data: { revokedAt: new Date(), revokedByUserId: actor.userId },
      });
      return tx.showEscrowReconciliationAcknowledgement.findUnique({
        where: { chainId_contractAddress_contractCampaignId: identity },
      });
    });
    return {
      ...identity,
      acknowledged: false,
      acknowledgedAt: acknowledgement?.acknowledgedAt.toISOString() ?? null,
      acknowledgedByUserId: acknowledgement?.acknowledgedByUserId ?? null,
      acknowledgementNote: acknowledgement?.note ?? null,
      revokedAt: acknowledgement?.revokedAt?.toISOString() ?? null,
      revokedByUserId: acknowledgement?.revokedByUserId ?? null,
    };
  }

  /**
   * #1390 Tier 2: discover the on-chain campaign id for a draft by scanning the
   * configured escrow (newest-first, bounded) and matching the draft's
   * on-chain-deterministic terms — beneficiary, payment token, goal amount,
   * minimum backers, funding deadline, and booking deadline. This deliberately
   * does NOT match artistIdHash/authorityHash: those are keccak of arbitrary
   * strings chosen by whoever called createCampaign, not derivable from the
   * backend draft. Read-only (no signer). Zero matches returns an empty list,
   * not an error, so the UI can offer manual entry.
   */
  async discoverOnChainCampaign(actor: Actor, campaignId: string) {
    if (!isPrivilegedActor(actor)) {
      throw new ForbiddenException("Only operators can discover on-chain campaigns");
    }
    const campaign = await this.findCampaignOrThrow(campaignId);
    const chainId = campaign.chainId ?? defaultChainId();

    const escrowAddress =
      validateOptionalAddress(campaign.contractAddress, "contractAddress") ??
      configuredShowCampaignEscrowAddress(chainId);
    if (!escrowAddress) {
      throw new BadRequestException(
        `No escrow contract is configured for chain ${chainId}; link the campaign's escrow address or set the platform escrow env before discovery`,
      );
    }
    const client = showEscrowClient(chainId);
    if (!client) {
      throw new BadRequestException(`No RPC client configured for show campaign chain ${chainId}`);
    }

    const beneficiary = campaign.beneficiaryAddress?.trim().toLowerCase();
    if (!beneficiary) {
      throw new BadRequestException("Campaign beneficiary must be bound before on-chain discovery");
    }
    const paymentToken = (campaign.paymentTokenAddress ?? "").trim().toLowerCase() || null;
    const goalAmount = (() => {
      try {
        return BigInt(campaign.goalAmountUnits);
      } catch {
        return null;
      }
    })();
    if (goalAmount == null) {
      throw new BadRequestException("Campaign goal amount is invalid for on-chain discovery");
    }
    const minimumBackers = BigInt(campaign.minimumBackers ?? 0);
    const deadlineEpoch = BigInt(Math.floor(new Date(campaign.deadline).getTime() / 1000));
    const bookingDeadlineEpoch = campaign.bookingDeadline
      ? BigInt(Math.floor(new Date(campaign.bookingDeadline).getTime() / 1000))
      : null;

    let nextId: bigint;
    try {
      nextId = (await client.readContract({
        address: escrowAddress as Address,
        abi: SHOW_ESCROW_READ_ABI,
        functionName: "nextCampaignId",
      })) as bigint;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new BadRequestException(`Could not read escrow campaign count: ${message}`);
    }

    // ids are 1..nextId-1; scan newest-first, capped so discovery stays cheap.
    const highest = nextId > 0n ? nextId - 1n : 0n;
    const floor = highest > SHOW_DISCOVERY_SCAN_CAP ? highest - SHOW_DISCOVERY_SCAN_CAP + 1n : 1n;
    const matches: Array<{
      contractCampaignId: string;
      onChainStatus: string;
      beneficiary: string;
      paymentToken: string;
      goalAmount: string;
      minimumBackers: number;
      deadline: number;
      bookingDeadline: number;
    }> = [];

    for (let id = highest; id >= floor; id--) {
      let tuple: readonly unknown[];
      try {
        tuple = (await client.readContract({
          address: escrowAddress as Address,
          abi: SHOW_ESCROW_READ_ABI,
          functionName: "campaigns",
          args: [id],
        })) as readonly unknown[];
      } catch {
        continue;
      }

      const chainBeneficiary = String(tuple[2] ?? "").toLowerCase();
      const chainPaymentToken = String(tuple[3] ?? "").toLowerCase();
      const chainGoal = (tuple[4] as bigint | undefined) ?? 0n;
      const chainMinBackers = (tuple[5] as bigint | undefined) ?? 0n;
      const chainDeadline = (tuple[6] as bigint | undefined) ?? 0n;
      const chainBookingDeadline = (tuple[7] as bigint | undefined) ?? 0n;
      const statusCode = Number((tuple[15] as bigint | undefined) ?? 0);

      if (chainBeneficiary !== beneficiary) continue;
      if (paymentToken != null && chainPaymentToken !== paymentToken) continue;
      if (chainGoal !== goalAmount) continue;
      if (chainMinBackers !== minimumBackers) continue;
      if (chainDeadline !== deadlineEpoch) continue;
      if (bookingDeadlineEpoch != null && chainBookingDeadline !== bookingDeadlineEpoch) continue;

      const statusName = showEscrowStatusName(statusCode);
      // For activation we only want a live match; skip terminal states.
      if (["Released", "Refunded", "Cancelled"].includes(statusName)) continue;

      matches.push({
        contractCampaignId: id.toString(),
        onChainStatus: statusName,
        beneficiary: chainBeneficiary,
        paymentToken: chainPaymentToken,
        goalAmount: chainGoal.toString(),
        minimumBackers: numberFromChain(chainMinBackers, "minimumBackers"),
        deadline: numberFromChain(chainDeadline, "deadline"),
        bookingDeadline: numberFromChain(chainBookingDeadline, "bookingDeadline"),
      });
    }

    return { escrowAddress, matches };
  }

  private async hydrateLinkedCampaignFromChainOrWarn(campaign: any) {
    if (!campaign.contractAddress || !campaign.contractCampaignId) return campaign;
    try {
      return await this.hydrateLinkedCampaignFromChain(campaign);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Show campaign chain hydration failed for ${campaign.id} (${campaign.chainId}:${campaign.contractAddress}:${campaign.contractCampaignId}); activation/link preserved for retry: ${message}`,
      );
      await this.recordHydrationFailure(campaign.id, message);
      return campaign;
    }
  }

  private async hydrateLinkedCampaignFromChain(campaign: any) {
    const chainId = campaign.chainId ?? defaultChainId();
    const contractAddress = validateOptionalAddress(campaign.contractAddress, "contractAddress");
    const contractCampaignId = parseContractCampaignId(campaign.contractCampaignId);
    if (!contractAddress || !contractCampaignId) {
      throw new BadRequestException("Campaign must be linked to an escrow contract and contract campaign ID before re-sync");
    }
    const client = showEscrowClient(chainId);
    if (!client) {
      throw new BadRequestException(`No RPC client configured for show campaign chain ${chainId}`);
    }

    try {
      const [campaignSnapshot, feeSnapshot, statusSnapshot, blockNumber] = await Promise.all([
        client.readContract({
          address: contractAddress as Address,
          abi: SHOW_ESCROW_READ_ABI,
          functionName: "campaigns",
          args: [contractCampaignId],
        }),
        client.readContract({
          address: contractAddress as Address,
          abi: SHOW_ESCROW_READ_ABI,
          functionName: "campaignFees",
          args: [contractCampaignId],
        }),
        client.readContract({
          address: contractAddress as Address,
          abi: SHOW_ESCROW_READ_ABI,
          functionName: "campaignStatus",
          args: [contractCampaignId],
        }),
        client.getBlockNumber(),
      ]);

      // The tuple mixes hex-string fields (index 3 is `paymentToken`, an
      // address) with numeric ones, so type it as `unknown[]` and coerce per
      // field. bigint indices below keep behaving exactly as before.
      const campaignTuple = campaignSnapshot as readonly unknown[];
      const feeTuple = feeSnapshot as readonly bigint[];
      const feeBps = (feeTuple[0] as bigint | undefined) ?? (campaignTuple[16] as bigint | undefined) ?? 0n;
      const totalFeePaid = (feeTuple[1] as bigint | undefined) ?? (campaignTuple[17] as bigint | undefined) ?? 0n;
      const onChainStatusCode = Number(statusSnapshot ?? (campaignTuple[15] as bigint | undefined) ?? 0);

      // #1391: the escrow's payment token is authoritative for a linked
      // campaign. Adopt it when present so campaigns created before the
      // platform-default token env was set (paymentTokenAddress = null) become
      // pledgeable. Treat the zero address as absent.
      const chainPaymentToken = String(campaignTuple[3] ?? "");
      const chainPaymentTokenPresent =
        /^0x[0-9a-fA-F]{40}$/.test(chainPaymentToken) &&
        chainPaymentToken.toLowerCase() !== "0x0000000000000000000000000000000000000000";
      const storedPaymentToken = campaign.paymentTokenAddress as string | null | undefined;
      const shouldAdoptPaymentToken =
        chainPaymentTokenPresent &&
        (storedPaymentToken == null || storedPaymentToken.toLowerCase() !== chainPaymentToken.toLowerCase());
      if (shouldAdoptPaymentToken && storedPaymentToken != null) {
        this.logger.warn(
          `Show campaign ${campaign.id} payment token differs from chain; adopting chain value (stored=${storedPaymentToken}, chain=${chainPaymentToken})`,
        );
      }

      return await prisma.showCampaign.update({
        where: { id: campaign.id },
        data: {
          onChainStatus: showEscrowStatusName(onChainStatusCode),
          raisedAmountUnits: String((campaignTuple[10] as bigint | undefined) ?? 0n),
          totalRefundedUnits: String((campaignTuple[11] as bigint | undefined) ?? 0n),
          totalReleasedUnits: String((campaignTuple[12] as bigint | undefined) ?? 0n),
          uniqueBackerCount: numberFromChain((campaignTuple[13] as bigint | undefined) ?? 0n, "uniqueBackers"),
          feeBps: numberFromChain(feeBps, "feeBps"),
          totalFeePaidUnits: String(totalFeePaid),
          ...(shouldAdoptPaymentToken ? { paymentTokenAddress: chainPaymentToken } : {}),
          lastEscrowIndexedBlock: blockNumber,
          reconciliationError: null,
          reconciliationErrorAt: null,
        },
        include: { events: { orderBy: { createdAt: "desc" }, take: 5 }, tiers: true },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.recordHydrationFailure(campaign.id, message);
      throw new BadRequestException(`Could not re-sync campaign from chain: ${message}`);
    }
  }

  private async recordHydrationFailure(campaignId: string, message: string) {
    await prisma.showCampaign.update({
      where: { id: campaignId },
      data: {
        reconciliationErrorAt: new Date(),
        reconciliationError: `show-campaign-chain-hydration: ${message}`.slice(0, 2000),
      },
    }).catch(() => undefined);
  }

  async createPledgeIntent(actor: Actor, campaignId: string, input: PledgeIntentInput) {
    const campaign = await prisma.showCampaign.findUnique({
      where: { id: campaignId },
      include: { tiers: { where: { isActive: true }, orderBy: { sortOrder: "asc" } } },
    });
    if (!campaign) {
      throw new NotFoundException("Show campaign not found");
    }
    this.ensurePledgeableCampaign(campaign);

    const walletAddress = validateOptionalAddress(input.walletAddress, "walletAddress");
    if (!walletAddress) {
      throw new BadRequestException("walletAddress is required");
    }

    // #1221 (from the #948 review): bind the pledge to the caller's own
    // registered wallet. Without this, a client could attach a victim's public
    // address to an intent; the on-chain Pledged event from that victim would
    // then confirm the attacker's intent (escrow indexer matches on backer
    // wallet), attributing the victim's payment — and any community supporter
    // credentials keyed on pledge.userId — to the attacker.
    const callerWallet = await prisma.wallet.findUnique({
      where: { userId: actor.userId },
      select: { address: true },
    });
    if (!callerWallet?.address) {
      throw new BadRequestException("Connect a wallet before pledging");
    }
    if (callerWallet.address.toLowerCase() !== walletAddress.toLowerCase()) {
      throw new ForbiddenException("walletAddress must match your connected wallet");
    }

    const tierId = optionalText(input.tierId);
    const tier = tierId ? campaign.tiers.find((candidate) => candidate.id === tierId) : null;
    if (tierId && !tier) {
      throw new BadRequestException("tierId must reference an active campaign tier");
    }

    const amountUnits = input.amountUnits === undefined || input.amountUnits === null || input.amountUnits === ""
      ? tier?.amountUnits
      : requireAmountUnits(input.amountUnits, "amountUnits");
    if (!amountUnits) {
      throw new BadRequestException("amountUnits is required when no tier is selected");
    }
    if (tier && amountUnits !== tier.amountUnits) {
      throw new BadRequestException("amountUnits must match the selected tier amount");
    }

    const chainId = optionalPositiveSafeInteger(input.chainId, "chainId") ?? campaign.chainId;
    const paymentTokenAddress = this.normalizePaymentTokenAddress(
      optionalText(input.paymentTokenAddress) ?? campaign.paymentTokenAddress,
    );
    const paymentAssetDecimals = optionalPositiveInteger(input.paymentAssetDecimals, "paymentAssetDecimals")
      ?? tier?.paymentAssetDecimals
      ?? campaign.paymentAssetDecimals;
    const paymentAssetSymbol = optionalText(input.paymentAssetSymbol)
      ?? tier?.paymentAssetSymbol
      ?? campaign.paymentAssetSymbol;
    const paymentAssetId = optionalText(input.paymentAssetId)
      ?? tier?.paymentAssetId
      ?? campaign.paymentAssetId;
    const metadata = optionalJsonObject(input.metadata, "metadata");
    const receiptId = randomUUID();
    const createdAt = new Date();
    const receipt = {
      id: receiptId,
      campaignId: campaign.id,
      campaignSlug: campaign.slug,
      campaignTitle: campaign.title,
      tierId: tier?.id ?? null,
      tierTitle: tier?.title ?? null,
      walletAddress,
      amountUnits,
      currency: tier?.currency ?? campaign.currency,
      paymentAssetId,
      paymentAssetSymbol,
      paymentAssetDecimals,
      paymentTokenAddress,
      chainId,
      refundPolicy: campaign.releasePolicy,
      createdAt: createdAt.toISOString(),
    } satisfies Prisma.InputJsonObject;

    const declaredGeo = normalizeShowPledgeDemandGeo(input.geo);
    // Expiry cleanup is independent from this payment transaction. Keep its
    // bounded deletion outside the per-user lock so one intent never locks
    // unrelated listeners' contexts while it creates a pledge.
    const demandDeclaredAt = new Date();
    await deleteExpiredShowPledgeDemandContexts(prisma, demandDeclaredAt);
    const pledge = await prisma.$transaction(async (tx) => {
      const lockedUsers = await tx.$queryRaw<Array<{ id: string; closedAt: Date | null; erasedAt: Date | null }>>(Prisma.sql`
        SELECT "id", "closedAt", "erasedAt"
        FROM "User"
        WHERE "id" = ${actor.userId}
        FOR UPDATE
      `);
      const lockedUser = lockedUsers[0];
      if (!lockedUser || lockedUser.closedAt || lockedUser.erasedAt) {
        throw new ForbiddenException("A closed or erased account cannot create a pledge");
      }

      const consentRows = await tx.$queryRaw<Array<{ productAnalytics: boolean; policyVersion: string }>>(Prisma.sql`
        SELECT "productAnalytics", "policyVersion"
        FROM "AnalyticsConsent"
        WHERE "userId" = ${actor.userId}
        FOR UPDATE
      `);
      const consent = consentRows[0];
      const canCaptureCity = Boolean(
        declaredGeo &&
        consent?.productAnalytics === true &&
        consent.policyVersion === ANALYTICS_CONSENT_POLICY_VERSION,
      );
      const created = await tx.showPledge.create({
        data: {
          campaignId: campaign.id,
          tierId: tier?.id,
          userId: actor.userId,
          walletAddress,
          amountUnits,
          currency: tier?.currency ?? campaign.currency,
          paymentAssetId,
          paymentAssetSymbol,
          paymentAssetDecimals,
          paymentTokenAddress,
          chainId,
          status: "intent_created",
          confirmationStatus: "not_submitted",
          receiptId,
          receipt,
          events: {
            create: {
              campaignId: campaign.id,
              eventType: "pledge_intent_created",
              actorUserId: actor.userId,
              actorWalletAddress: walletAddress,
              nextStatus: "intent_created",
              metadata: {
                tierId: tier?.id ?? null,
                amountUnits,
                paymentAssetSymbol,
                chainId,
                ...(metadata !== undefined ? { clientMetadata: metadata } : {}),
              },
            },
          },
        },
        include: {
          campaign: true,
          tier: true,
          events: { orderBy: { createdAt: "desc" }, take: 5 },
        },
      });
      if (canCaptureCity) {
        await tx.showPledgeDemandContext.create({
          data: {
            pledgeId: created.id,
            ...showPledgeDemandContextFields({
              userId: actor.userId,
              policyVersion: consent!.policyVersion,
              geo: declaredGeo!,
              now: demandDeclaredAt,
            }),
          },
        });
      }
      return created;
    }, { timeout: 30_000, maxWait: 10_000 });
    await this.recordShowAnalytics("shows.pledge_intent_created", actor, campaign, {
      pledgeId: pledge.id,
      tierId: tier?.id,
      amountUnits,
      paymentAssetSymbol,
      chainId,
      // The ledger retains only the campaign target. Listener-declared city is
      // stored separately and only when the current consent gate allows it.
      geo: campaignTargetGeo(campaign),
    });

    return {
      pledge: this.serializePledge(pledge),
      contractCall: this.buildPledgeContractCall(campaign, amountUnits, chainId, paymentTokenAddress),
    };
  }

  async confirmPledge(actor: Actor, pledgeId: string, input: PledgeConfirmationInput) {
    const pledge = await prisma.showPledge.findUnique({
      where: { id: pledgeId },
      include: {
        campaign: true,
        tier: true,
        events: { orderBy: { createdAt: "desc" }, take: 5 },
      },
    });
    if (!pledge) {
      throw new NotFoundException("Show pledge not found");
    }
    if (pledge.userId && pledge.userId !== actor.userId && !isPrivilegedActor(actor)) {
      throw new ForbiddenException("Only the pledge owner or an operator can confirm this pledge");
    }
    // #2380: an operator confirming someone else's pledge is recorded; the pledger's own confirmation is not.
    await this.recordOperatorPledgeAction(actor, pledge, "confirm");

    const transactionHash = validateTransactionHash(input.transactionHash);
    const duplicate = await prisma.showPledge.findFirst({
      where: {
        transactionHash,
        chainId: pledge.chainId,
        id: { not: pledge.id },
      },
    });
    if (duplicate) {
      throw new BadRequestException("transactionHash is already attached to another pledge");
    }

    const requestedConfirmationStatus = input.confirmationStatus
      ? assertShowPledgeConfirmationStatus(input.confirmationStatus)
      : "pending";
    if (requestedConfirmationStatus === "not_submitted") {
      throw new BadRequestException("confirmationStatus cannot return to not_submitted once a transaction is provided");
    }
    // #948: do not trust a wallet-user's "confirmed" claim. A pledge only
    // reaches "confirmed" from an indexed on-chain Pledged event
    // (ShowsEscrowIndexerService). Non-operators recording a tx mark it
    // "pending"; operators retain a manual confirm/fail override.
    const confirmationStatus =
      requestedConfirmationStatus === "confirmed" && !isPrivilegedActor(actor)
        ? "pending"
        : requestedConfirmationStatus;

    const blockNumber = parseOptionalBlockNumber(input.blockNumber);
    const now = new Date();
    const nextStatus = confirmationStatus === "confirmed"
      ? "confirmed"
      : confirmationStatus === "failed"
        ? "failed"
        : "submitted";
    const eventType = confirmationStatus === "confirmed"
      ? "pledge_confirmed"
      : confirmationStatus === "failed"
        ? "pledge_failed"
        : "pledge_submitted";
    const receiptPatch = optionalJsonObject(input.receipt, "receipt");
    const receipt = mergeMetadata(pledge.receipt, {
      transactionHash,
      confirmationStatus,
      submittedAt: pledge.submittedAt?.toISOString() ?? now.toISOString(),
      ...(confirmationStatus === "confirmed" ? { confirmedAt: now.toISOString() } : {}),
      ...(confirmationStatus === "failed" ? { failedAt: now.toISOString() } : {}),
      ...(receiptPatch !== undefined ? { confirmationReceipt: receiptPatch } : {}),
    });

    const updated = await prisma.showPledge.update({
      where: { id: pledge.id },
      data: {
        transactionHash,
        blockNumber,
        confirmationStatus,
        status: nextStatus,
        receipt,
        failureReason: confirmationStatus === "failed" ? optionalText(input.failureReason) : null,
        submittedAt: pledge.submittedAt ?? now,
        confirmedAt: confirmationStatus === "confirmed" ? now : pledge.confirmedAt,
        failedAt: confirmationStatus === "failed" ? now : pledge.failedAt,
        events: {
          create: {
            campaignId: pledge.campaignId,
            eventType,
            actorUserId: actor.userId,
            actorWalletAddress: pledge.walletAddress,
            previousStatus: pledge.status,
            nextStatus,
            transactionHash,
            blockNumber,
            metadata: {
              confirmationStatus,
              source: isPrivilegedActor(actor) ? "operator" : "wallet-user",
            },
          },
        },
      },
      include: {
        campaign: true,
        tier: true,
        events: { orderBy: { createdAt: "desc" }, take: 5 },
      },
    });
    await this.recordShowAnalytics(`shows.${eventType}`, actor, updated.campaign, {
      pledgeId: updated.id,
      tierId: updated.tierId,
      amountUnits: updated.amountUnits,
      paymentAssetSymbol: updated.paymentAssetSymbol,
      chainId: updated.chainId,
      confirmationStatus,
      geo: campaignTargetGeo(updated.campaign),
    });

    return { pledge: this.serializePledge(updated) };
  }

  async confirmPledgeRefund(actor: Actor, pledgeId: string, input: PledgeRefundConfirmationInput) {
    const pledge = await prisma.showPledge.findUnique({
      where: { id: pledgeId },
      include: {
        campaign: true,
        tier: true,
        events: { orderBy: { createdAt: "desc" }, take: 5 },
      },
    });
    if (!pledge) {
      throw new NotFoundException("Show pledge not found");
    }
    if (pledge.userId && pledge.userId !== actor.userId && !isPrivilegedActor(actor)) {
      throw new ForbiddenException("Only the pledge owner or an operator can confirm this refund");
    }
    await this.recordOperatorPledgeAction(actor, pledge, "refund_confirm");
    if (!["submitted", "confirmed", "refund_available"].includes(pledge.status)) {
      throw new BadRequestException("Only submitted or confirmed pledges can be refunded");
    }
    if (!["refund_available", "refunded", "cancelled"].includes(pledge.campaign.status)) {
      throw new BadRequestException("Campaign refunds are not available");
    }

    const transactionHash = validateTransactionHash(input.transactionHash);
    const blockNumber = parseOptionalBlockNumber(input.blockNumber);
    const receiptPatch = optionalJsonObject(input.receipt, "receipt");
    const now = new Date();
    const receipt = mergeMetadata(pledge.receipt, {
      refund: {
        transactionHash,
        blockNumber: blockNumber?.toString() ?? null,
        confirmedAt: now.toISOString(),
        ...(receiptPatch !== undefined ? { receipt: receiptPatch } : {}),
      },
    });

    const updated = await prisma.showPledge.update({
      where: { id: pledge.id },
      data: {
        status: "refunded",
        refundAvailableAt: pledge.refundAvailableAt ?? now,
        refundedAt: now,
        receipt,
        events: {
          create: {
            campaignId: pledge.campaignId,
            eventType: "pledge_refunded",
            actorUserId: actor.userId,
            actorWalletAddress: pledge.walletAddress,
            previousStatus: pledge.status,
            nextStatus: "refunded",
            transactionHash,
            blockNumber,
            metadata: {
              source: isPrivilegedActor(actor) ? "operator" : "wallet-user",
            },
          },
        },
      },
      include: {
        campaign: true,
        tier: true,
        events: { orderBy: { createdAt: "desc" }, take: 5 },
      },
    });

    return { pledge: this.serializePledge(updated) };
  }

  async cancelCampaign(actor: Actor, campaignId: string, input: CampaignLifecycleInput = {}) {
    const campaign = await this.getCampaignForMutation(actor, campaignId, "cancel");
    if (!["draft", "active", "funded", "booking_confirmed"].includes(campaign.status)) {
      throw new BadRequestException("Campaign cannot be cancelled from its current status");
    }

    const evidence = optionalJsonObject(input.evidence, "evidence");
    const now = new Date();
    return prisma.$transaction(async (tx) => {
      const refundablePledges = await tx.showPledge.findMany({
        where: {
          campaignId: campaign.id,
          status: { in: ["submitted", "confirmed"] },
        },
        select: { id: true, status: true, walletAddress: true },
      });

      const updated = await tx.showCampaign.update({
        where: { id: campaign.id },
        data: {
          status: "refund_available",
          cancelledAt: now,
          refundAvailableAt: now,
          metadata: mergeMetadata(campaign.metadata, {
            ...(evidence !== undefined ? { cancellationEvidence: evidence } : {}),
          }),
          events: {
            create: [
              {
                eventType: "campaign_cancelled",
                actorUserId: actor.userId,
                previousStatus: campaign.status,
                nextStatus: "refund_available",
                metadata: {
                  reason: optionalText(input.reason),
                  evidenceBundleId: optionalText(input.evidenceBundleId),
                },
              },
              {
                eventType: "refund_available",
                actorUserId: actor.userId,
                previousStatus: campaign.status,
                nextStatus: "refund_available",
                metadata: {
                  source: "campaign-cancelled",
                },
              },
            ],
          },
        },
        include: { events: { orderBy: { createdAt: "desc" }, take: 5 }, tiers: true },
      });

      if (refundablePledges.length > 0) {
        await tx.showPledge.updateMany({
          where: { id: { in: refundablePledges.map((pledge) => pledge.id) } },
          data: {
            status: "refund_available",
            refundAvailableAt: now,
          },
        });
        await tx.showCampaignEvent.createMany({
          data: refundablePledges.map((pledge) => ({
            campaignId: campaign.id,
            pledgeId: pledge.id,
            eventType: "pledge_refund_available",
            actorUserId: actor.userId,
            actorWalletAddress: pledge.walletAddress,
            previousStatus: pledge.status,
            nextStatus: "refund_available",
            metadata: { source: "campaign-cancelled" },
          })),
        });
      }

      return updated;
    });
  }

  async confirmBooking(actor: Actor, campaignId: string, input: CampaignLifecycleInput = {}) {
    if (!isPrivilegedActor(actor)) {
      throw new ForbiddenException("Only operators can confirm booking evidence");
    }
    const campaign = await this.findCampaignOrThrow(campaignId);
    if (campaign.status !== "funded") {
      throw new BadRequestException("Campaign must be funded before booking can be confirmed");
    }
    if (campaign.bookingDeadline && campaign.bookingDeadline.getTime() < Date.now()) {
      throw new BadRequestException("Booking deadline has passed; refunds should be opened");
    }

    const evidence = optionalJsonObject(input.evidence, "evidence");
    const evidenceBundleId = optionalText(input.evidenceBundleId) ?? campaign.bookingEvidenceBundleId;
    // #950: booking confirmation cannot proceed without an evidence reference.
    if (!evidenceBundleId) {
      throw new BadRequestException("Booking confirmation requires a booking evidence bundle reference");
    }
    const now = new Date();
    return prisma.showCampaign.update({
      where: { id: campaign.id },
      data: {
        status: "booking_confirmed",
        bookingConfirmedAt: now,
        bookingEvidenceBundleId: evidenceBundleId,
        metadata: mergeMetadata(campaign.metadata, {
          ...(evidence !== undefined ? { bookingEvidence: evidence } : {}),
        }),
        events: {
          create: {
            eventType: "booking_confirmed",
            actorUserId: actor.userId,
            previousStatus: campaign.status,
            nextStatus: "booking_confirmed",
            metadata: {
              evidenceBundleId,
              reason: optionalText(input.reason),
            },
          },
        },
      },
      include: { events: { orderBy: { createdAt: "desc" }, take: 5 }, tiers: true },
    });
  }

  async confirmFulfillment(actor: Actor, campaignId: string, input: CampaignLifecycleInput = {}) {
    if (!isPrivilegedActor(actor)) {
      throw new ForbiddenException("Only operators can confirm fulfillment evidence");
    }
    const campaign = await this.findCampaignOrThrow(campaignId);
    if (!["booking_confirmed", "deposit_released"].includes(campaign.status)) {
      throw new BadRequestException("Campaign must be booking-confirmed before fulfillment can be confirmed");
    }

    const evidence = optionalJsonObject(input.evidence, "evidence");
    const evidenceBundleId = optionalText(input.evidenceBundleId) ?? campaign.fulfillmentEvidenceBundleId;
    // #950: fulfillment confirmation cannot proceed without an evidence reference.
    if (!evidenceBundleId) {
      throw new BadRequestException("Fulfillment confirmation requires a fulfillment evidence bundle reference");
    }
    // #950: an open dispute blocks fulfillment progress toward final release.
    await this.assertNoOpenDispute(campaign.id);
    const now = new Date();
    return prisma.showCampaign.update({
      where: { id: campaign.id },
      data: {
        status: "fulfilled",
        fulfilledAt: now,
        fulfillmentEvidenceBundleId: evidenceBundleId,
        metadata: mergeMetadata(campaign.metadata, {
          ...(evidence !== undefined ? { fulfillmentEvidence: evidence } : {}),
        }),
        events: {
          create: {
            eventType: "fulfillment_confirmed",
            actorUserId: actor.userId,
            previousStatus: campaign.status,
            nextStatus: "fulfilled",
            metadata: {
              evidenceBundleId,
              reason: optionalText(input.reason),
            },
          },
        },
      },
      include: { events: { orderBy: { createdAt: "desc" }, take: 5 }, tiers: true },
    });
  }

  /** #950: an open dispute blocks actions that move funds toward final release. */
  private async assertNoOpenDispute(campaignId: string): Promise<void> {
    const open = await prisma.showCampaignDispute.findFirst({
      where: { campaignId, status: "open" },
      select: { id: true },
    });
    if (open) {
      throw new BadRequestException("An open dispute must be resolved before this action");
    }
  }

  /**
   * #950: open an off-chain dispute on a Shows escrow campaign. MVP is
   * operator-driven (fan-initiated disputes are a documented follow-up). Only
   * valid between booking confirmation and final release, and — once fulfilled
   * — only within the on-chain dispute window. An open dispute is the backend
   * signal that final release must wait (the contract independently time-locks).
   */
  async initiateDispute(
    actor: Actor,
    campaignId: string,
    input: { reason?: string | null } = {},
  ) {
    if (!isPrivilegedActor(actor)) {
      throw new ForbiddenException("Only operators can initiate a campaign dispute");
    }
    const campaign = await this.findCampaignOrThrow(campaignId);
    if (!["booking_confirmed", "deposit_released", "fulfilled"].includes(campaign.status)) {
      throw new BadRequestException(
        "Disputes can only be raised between booking confirmation and final release",
      );
    }
    if (campaign.status === "fulfilled" && campaign.fulfilledAt) {
      const windowEnds = campaign.fulfilledAt.getTime() + (campaign.disputeWindowSeconds ?? 0) * 1000;
      if (Date.now() > windowEnds) {
        throw new BadRequestException("The dispute window has closed for this campaign");
      }
    }
    const existing = await prisma.showCampaignDispute.findFirst({
      where: { campaignId: campaign.id, status: "open" },
      select: { id: true },
    });
    if (existing) {
      throw new BadRequestException("An open dispute already exists for this campaign");
    }

    return prisma.$transaction(async (tx) => {
      const dispute = await tx.showCampaignDispute.create({
        data: {
          campaignId: campaign.id,
          initiatorUserId: actor.userId,
          initiatorRole: actor.role ?? "operator",
          reason: optionalText(input.reason),
          status: "open",
        },
      });
      await tx.showCampaignEvent.create({
        data: {
          campaignId: campaign.id,
          eventType: "dispute_initiated",
          actorUserId: actor.userId,
          previousStatus: campaign.status,
          nextStatus: campaign.status,
          metadata: { disputeId: dispute.id, reason: optionalText(input.reason) },
        },
      });
      return dispute;
    });
  }

  /**
   * #950: resolve an open dispute (operator-only). Resolution is audited; it
   * does NOT itself release funds — release stays gated by the contract's
   * time-lock and a separate operator release action.
   */
  async resolveDispute(
    actor: Actor,
    campaignId: string,
    disputeId: string,
    input: { outcome: string; operatorNote?: string | null },
  ) {
    if (!isPrivilegedActor(actor)) {
      throw new ForbiddenException("Only operators can resolve a campaign dispute");
    }
    const outcome = optionalText(input.outcome);
    if (!outcome || !["upheld", "rejected", "inconclusive"].includes(outcome)) {
      throw new BadRequestException("outcome must be one of: upheld, rejected, inconclusive");
    }
    const dispute = await prisma.showCampaignDispute.findFirst({
      where: { id: disputeId, campaignId },
    });
    if (!dispute) {
      throw new NotFoundException("Dispute not found for this campaign");
    }
    if (dispute.status !== "open") {
      throw new BadRequestException("Only an open dispute can be resolved");
    }

    return prisma.$transaction(async (tx) => {
      const resolved = await tx.showCampaignDispute.update({
        where: { id: dispute.id },
        data: {
          status: "resolved",
          outcome: outcome as "upheld" | "rejected" | "inconclusive",
          operatorNote: optionalText(input.operatorNote),
          resolvedByUserId: actor.userId,
          resolvedAt: new Date(),
        },
      });
      await tx.showCampaignEvent.create({
        data: {
          campaignId,
          eventType: "dispute_resolved",
          actorUserId: actor.userId,
          metadata: { disputeId: dispute.id, outcome },
        },
      });
      return resolved;
    });
  }

  async getMyPledges(actor: Actor, query: MyPledgesQuery = {}) {
    const walletAddress = validateOptionalAddress(optionalText(query.walletAddress), "walletAddress");
    const chainId = optionalPositiveSafeInteger(query.chainId, "chainId");
    const pledges = await prisma.showPledge.findMany({
      where: {
        userId: actor.userId,
        ...(walletAddress ? { walletAddress } : {}),
        ...(chainId ? { chainId } : {}),
      },
      include: {
        campaign: true,
        tier: true,
        events: { orderBy: { createdAt: "desc" }, take: 5 },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return pledges.map((pledge) => this.serializePledge(pledge));
  }

  private ensurePledgeableCampaign(campaign: {
    status: string;
    campaignLevel: string;
    artistAuthorityStatus: ShowArtistAuthorityStatus;
    beneficiaryAddress: string | null;
    beneficiaryType: ShowCampaignBeneficiaryType | null;
    contractAddress: string | null;
    contractCampaignId: string | null;
    deadline: Date;
    mode?: string;
  }) {
    // #2668: a campaign collecting "I would come" interest takes no pledges.
    if (campaign.mode === "interest") {
      throw new BadRequestException("This show is collecting interest, not pledges");
    }
    if (campaign.campaignLevel !== "active_escrow_campaign") {
      throw new BadRequestException("Only active escrow campaigns can receive pledges");
    }
    if (campaign.status !== "active") {
      throw new BadRequestException("Campaign must be active before pledges can be created");
    }
    if (!AUTHORIZED_STATUSES.includes(campaign.artistAuthorityStatus)) {
      throw new BadRequestException("Artist authority must be approved before pledges can be created");
    }
    if (!campaign.beneficiaryAddress || !campaign.beneficiaryType) {
      throw new BadRequestException("Campaign beneficiary must be bound before pledges can be created");
    }
    if (!campaign.contractAddress || !campaign.contractCampaignId) {
      throw new BadRequestException("Campaign escrow must be linked before pledges can be created");
    }
    if (campaign.deadline.getTime() <= Date.now()) {
      throw new BadRequestException("Campaign deadline has passed");
    }
  }

  private buildPledgeContractCall(
    campaign: { contractAddress: string | null; contractCampaignId: string | null },
    amountUnits: string,
    chainId: number,
    paymentTokenAddress: string | null | undefined,
  ) {
    if (!campaign.contractAddress || !campaign.contractCampaignId) {
      return null;
    }
    return {
      chainId,
      contractAddress: campaign.contractAddress,
      functionName: "pledge",
      args: [campaign.contractCampaignId, amountUnits],
      value: "0",
      paymentTokenAddress: paymentTokenAddress ?? null,
    };
  }

  private serializePledge<T extends {
    blockNumber: bigint | number | string | null;
    campaign?: any;
    events?: Array<{ blockNumber: bigint | number | string | null }>;
  }>(pledge: T) {
    return {
      ...pledge,
      blockNumber: pledge.blockNumber?.toString() ?? null,
      ...(Object.prototype.hasOwnProperty.call(pledge, "campaign")
        ? {
            campaign: pledge.campaign
              ? serializePublicShowCampaign(pledge.campaign)
              : pledge.campaign,
          }
        : {}),
      events: pledge.events?.map((event) => ({
        ...event,
        blockNumber: event.blockNumber?.toString() ?? null,
      })),
    };
  }

  private async storeCampaignVisual(
    campaignId: string,
    slot: string,
    file: Express.Multer.File,
  ) {
    if (!this.storageProvider) {
      throw new BadRequestException("Campaign visual storage is not configured");
    }
    if (!file.buffer?.length) {
      throw new BadRequestException(`${slot} visual file is empty`);
    }
    const validatedVisual = validateArtworkUpload(file, {
      field: `${slot} visual`,
      maxBytes: getShowsVisualMaxBytes(),
    });

    const storage = await this.storageProvider.upload(
      file.buffer,
      `show-campaign-${campaignId}-${slot}-${randomUUID()}.${visualExtension(validatedVisual.mimeType)}`,
      validatedVisual.mimeType,
    );
    return {
      storageUri: storage.uri,
      mimeType: validatedVisual.mimeType,
    };
  }

  private async deleteStoredCampaignVisual(storageUri: string | null) {
    if (!storageUri || !this.storageProvider) return;
    try {
      await this.storageProvider.delete(storageUri);
    } catch {
      // Visual replacement should not fail after the campaign points at the new asset.
    }
  }

  private async findCampaignVisualForEdit(campaignId: string, visualRef: string) {
    const visual = await prisma.showCampaignVisual.findFirst({
      where: {
        campaignId,
        OR: [
          { id: visualRef },
          ...(visualRef === "hero" || visualRef === "card" ? [{ role: visualRef }] : []),
        ],
      },
      select: {
        id: true,
        role: true,
        publicUrl: true,
        storageUri: true,
      },
    });
    if (!visual) {
      throw new NotFoundException("Campaign visual not found");
    }
    return visual;
  }

  private async upsertCampaignVisualAsset(
    campaignId: string,
    role: "hero" | "card",
    data: {
      publicUrl: string;
      storageUri: string;
      mimeType: string;
      sortOrder: number;
    },
  ) {
    const existing = await prisma.showCampaignVisual.findFirst({
      where: { campaignId, role },
      select: { id: true },
    });
    if (existing) {
      return prisma.showCampaignVisual.update({
        where: { id: existing.id },
        data: {
          ...data,
          artworkRevision: { increment: 1 },
        },
      });
    }
    return prisma.showCampaignVisual.create({
      data: {
        campaignId,
        role,
        ...data,
      },
    });
  }

  private normalizeCampaignBase(input: CampaignBaseInput, defaults: {
    defaultGoalAmountUnits?: string;
    defaultChainId: number;
  }) {
    const deadline = parseDate(input.deadline, "deadline");
    // #1356: funding deadline must be in the future (contract reverts when
    // deadline <= now). booking/dispute bounds are validated by callers once
    // those optional fields are parsed.
    assertContractValidTerms({ deadline });
    const goalAmountUnits = optionalText(input.goalAmountUnits) ?? defaults.defaultGoalAmountUnits;
    if (!goalAmountUnits) {
      throw new BadRequestException("goalAmountUnits is required");
    }

    return {
      artistId: optionalText(input.artistId),
      artistDisplayName: requireText(input.artistDisplayName, "artistDisplayName"),
      artistImageUrl: optionalText(input.artistImageUrl),
      description: optionalText(input.description),
      city: requireText(input.city, "city"),
      country: requireText(input.country, "country"),
      venueTarget: optionalText(input.venueTarget),
      targetDate: parseOptionalDate(input.targetDate, "targetDate"),
      deadline,
      goalAmountUnits,
      minimumBackers: optionalPositiveInteger(input.minimumBackers, "minimumBackers"),
      currency: optionalText(input.currency) ?? DEFAULT_CURRENCY,
      paymentAssetId: optionalText(input.paymentAssetId),
      paymentAssetSymbol: optionalText(input.paymentAssetSymbol) ?? defaultPaymentAssetSymbol(),
      paymentAssetDecimals: input.paymentAssetDecimals ?? DEFAULT_PAYMENT_ASSET_DECIMALS,
      paymentTokenAddress: this.normalizePaymentTokenAddress(input.paymentTokenAddress),
      chainId: input.chainId ?? defaults.defaultChainId,
      bookingTerms: optionalJsonObject(input.bookingTerms, "bookingTerms"),
      fulfillmentNotes: optionalText(input.fulfillmentNotes),
      metadata: optionalJsonObject(input.metadata, "metadata"),
    };
  }

  private normalizeCampaignTiers(
    tiers: CampaignTierInput[],
    campaignDefaults: {
      currency: string;
      paymentAssetId?: string | null;
      paymentAssetSymbol: string;
      paymentAssetDecimals: number;
    },
  ) {
    if (!Array.isArray(tiers)) {
      throw new BadRequestException("tiers must be an array");
    }
    if (tiers.length > 12) {
      throw new BadRequestException("tiers cannot contain more than 12 entries");
    }

    return tiers.map((tier, index) => ({
      title: requireText(tier.title, `tiers[${index}].title`),
      description: optionalText(tier.description),
      amountUnits: requireAmountUnits(tier.amountUnits, `tiers[${index}].amountUnits`),
      currency: optionalText(tier.currency) ?? campaignDefaults.currency,
      paymentAssetId: optionalText(tier.paymentAssetId) ?? campaignDefaults.paymentAssetId,
      paymentAssetSymbol: optionalText(tier.paymentAssetSymbol) ?? campaignDefaults.paymentAssetSymbol,
      paymentAssetDecimals: optionalPositiveInteger(tier.paymentAssetDecimals, `tiers[${index}].paymentAssetDecimals`)
        ?? campaignDefaults.paymentAssetDecimals,
      maxBackers: optionalPositiveInteger(tier.maxBackers, `tiers[${index}].maxBackers`),
      sortOrder: optionalPositiveInteger(tier.sortOrder, `tiers[${index}].sortOrder`) ?? index,
      benefits: optionalJsonObject(tier.benefits, `tiers[${index}].benefits`),
      isActive: true,
    }));
  }

  private async uniqueSlug(...parts: string[]) {
    const base = slugifyParts(parts);
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const slug = attempt === 0 ? base : `${base}-${attempt + 1}`;
      const existing = await prisma.showCampaign.findUnique({ where: { slug } });
      if (!existing) return slug;
    }
    return `${base}-${Date.now()}`;
  }

  private async resolveCampaignArtistIdentity(actor: Actor, artistId?: string | null) {
    if (artistId) {
      const artist = await prisma.artist.findUnique({ where: { id: artistId } });
      if (!artist) {
        throw new BadRequestException("artistId must reference an existing artist profile");
      }
      if (!isPrivilegedActor(actor)) {
        await this.assertActorCanManageCampaignArtist(actor, artist);
      }
      return artist;
    }

    if (isPrivilegedActor(actor)) return null;
    return this.resolveActorArtistProfile(actor);
  }

  private async campaignArtistIdentity(artistId: string | null) {
    if (!artistId) return null;
    return prisma.artist.findUnique({ where: { id: artistId } });
  }

  private async resolveActorArtistProfile(actor: Actor) {
    const artist = await prisma.artist.findFirst({ where: { userId: actor.userId, ...ARTIST_ACCOUNT_WHERE } });
    if (!artist) {
      throw new ForbiddenException("Artist profile or operator role is required");
    }
    return artist;
  }

  private async assertActorCanManageCampaignArtist(actor: Actor, artist: Artist) {
    if (artist.userId === actor.userId) return;

    const managedCredit = await prisma.release.findFirst({
      where: {
        artist: { userId: actor.userId },
        status: { in: SHOWS_CATALOG_CONTENT_STATUSES },
        OR: [
          {
            artistCredits: {
              some: {
                artistId: artist.id,
                role: { in: ["main", "primary"] },
                identityStatus: { not: "ambiguous" },
              },
            },
          },
        ],
      },
      select: { id: true },
    });

    if (!managedCredit) {
      throw new ForbiddenException("Campaign artist identity must be in your managed catalog");
    }
  }

  private async assertCampaignCatalogSubject(
    actor: Actor,
    campaign: { artistDisplayName: string },
    artist: Artist | null,
  ) {
    if (artist) {
      await this.assertArtistHasCatalogContent(artist);
      return;
    }

    if (!isPrivilegedActor(actor)) {
      throw new BadRequestException("active escrow campaigns must select an existing platform artist");
    }

    await this.assertCatalogArtistCreditHasContent(campaign.artistDisplayName);
  }

  private async assertArtistHasCatalogContent(artist: Pick<Artist, "id" | "displayName">) {
    const release = await prisma.release.findFirst({
      where: {
        status: { in: SHOWS_CATALOG_CONTENT_STATUSES },
        OR: [
          {
            artistCredits: {
              some: {
                artistId: artist.id,
                role: { in: ["main", "primary"] },
                identityStatus: { not: "ambiguous" },
              },
            },
          },
          {
            AND: [
              { artistId: artist.id },
              {
                OR: [
                  { primaryArtist: null },
                  { primaryArtist: "" },
                  { primaryArtist: { equals: artist.displayName, mode: "insensitive" } },
                ],
              },
            ],
          },
        ],
      },
      select: { id: true },
    });
    if (!release) {
      throw new BadRequestException(
        "active escrow campaigns must reference a platform artist with at least one ready or published release credited to that artist",
      );
    }
  }

  private async assertCatalogArtistCreditHasContent(artistDisplayName: string) {
    const artistName = requireText(artistDisplayName, "artistDisplayName");
    const release = await prisma.release.findFirst({
      where: {
        status: { in: SHOWS_CATALOG_CONTENT_STATUSES },
        OR: [
          {
            artistCredits: {
              some: {
                displayName: { equals: artistName, mode: "insensitive" },
                role: { in: ["main", "primary"] },
              },
            },
          },
          { primaryArtist: { equals: artistName, mode: "insensitive" } },
          {
            AND: [
              { OR: [{ primaryArtist: null }, { primaryArtist: "" }] },
              { artist: { displayName: { equals: artistName, mode: "insensitive" } } },
            ],
          },
        ],
      },
      select: { id: true },
    });
    if (!release) {
      throw new BadRequestException(
        "active escrow campaigns must select a catalog artist with at least one ready or published release",
      );
    }
  }

  private async normalizeDraftSourceReleaseId(
    value: unknown,
    artist: Pick<Artist, "id" | "displayName"> | null,
    artistDisplayName: string,
  ): Promise<string | null> {
    if (value === undefined || value === null) return null;
    if (typeof value !== "string" || value.trim().length === 0) {
      throw new BadRequestException("sourceReleaseId must be a non-empty string or null");
    }

    const releaseId = value.trim();
    const artistName = requireText(artist?.displayName ?? artistDisplayName, "artistDisplayName");
    const artistCreditWhere: Prisma.ReleaseWhereInput = artist
      ? {
          OR: [
            {
              artistCredits: {
                some: {
                  artistId: artist.id,
                  role: { in: ["main", "primary"] },
                  identityStatus: { not: "ambiguous" },
                },
              },
            },
            {
              AND: [
                { artistId: artist.id },
                {
                  OR: [
                    { primaryArtist: null },
                    { primaryArtist: "" },
                    { primaryArtist: { equals: artistName, mode: "insensitive" } },
                  ],
                },
              ],
            },
          ],
        }
      : {
          OR: [
            {
              artistCredits: {
                some: {
                  displayName: { equals: artistName, mode: "insensitive" },
                  role: { in: ["main", "primary"] },
                  identityStatus: { not: "ambiguous" },
                },
              },
            },
            { primaryArtist: { equals: artistName, mode: "insensitive" } },
            {
              AND: [
                { OR: [{ primaryArtist: null }, { primaryArtist: "" }] },
                { artist: { displayName: { equals: artistName, mode: "insensitive" } } },
              ],
            },
          ],
        };

    const release = await prisma.release.findFirst({
      where: {
        id: releaseId,
        status: { in: SHOWS_CATALOG_CONTENT_STATUSES },
        withdrawnAt: null,
        ...artistCreditWhere,
      },
      select: { id: true },
    });
    if (!release) {
      throw new BadRequestException(
        "sourceReleaseId must reference a ready or published, unwithdrawn release credited to the selected artist",
      );
    }
    return release.id;
  }

  private withPlatformArtistIdentity<T extends CampaignBaseInput>(input: T, artist: Artist | null): T {
    if (!artist) return input;
    return {
      ...input,
      artistId: artist.id,
      artistDisplayName: artist.displayName,
    };
  }

  private async normalizeCampaignBeneficiary(
    actor: Actor,
    artist: Artist | null,
    input: {
      beneficiaryAddress?: string | null;
      beneficiaryType?: ShowCampaignBeneficiaryType | null;
    },
    fallback: {
      address?: string | null;
      type?: ShowCampaignBeneficiaryType | null;
    } = {},
  ) {
    const requestedAddress = validateOptionalAddress(optionalText(input.beneficiaryAddress), "beneficiaryAddress");
    const requestedType = input.beneficiaryType
      ? assertShowCampaignBeneficiaryType(input.beneficiaryType)
      : undefined;

    if (artist && !isPrivilegedActor(actor)) {
      const payoutAddress = validateOptionalAddress(artist.payoutAddress, "artist.payoutAddress");
      if (!payoutAddress) {
        throw new BadRequestException("Authenticated artist profile must have a payout address");
      }
      if (requestedAddress && requestedAddress !== payoutAddress) {
        throw new BadRequestException(
          "beneficiaryAddress must match the authenticated artist payout address; update the artist profile or ask an operator to review an override",
        );
      }
      // #1498 (ADR-BM-5): this is the self-serve branch that binds the artist's
      // own payout wallet as the money destination. Gate it fail-closed — an
      // artist who is not human-verified with a payout-eligible rights state
      // cannot reach an authorized, activatable campaign with themselves as
      // beneficiary. Operator/admin-designated beneficiaries (privileged actor,
      // handled below) are intentionally NOT gated here.
      await this.getPayoutEligibilityService().assertEligible(artist.id, "shows_beneficiary");
      return {
        address: payoutAddress,
        type: "wallet" as ShowCampaignBeneficiaryType,
      };
    }

    return {
      address: requestedAddress ?? fallback.address ?? null,
      type: requestedType ?? fallback.type ?? (requestedAddress ? "wallet" as ShowCampaignBeneficiaryType : null),
    };
  }

  private normalizePaymentTokenAddress(value: unknown) {
    const paymentTokenAddress = validateOptionalAddress(optionalText(value), "paymentTokenAddress");
    if (!paymentTokenAddress) {
      return configuredDefaultPaymentTokenAddress();
    }

    const allowed = configuredAllowedPaymentTokenAddresses();
    if (allowed.size > 0 && !allowed.has(paymentTokenAddress)) {
      throw new BadRequestException("paymentTokenAddress must be one of the configured Shows payment tokens");
    }

    return paymentTokenAddress;
  }

  /**
   * The campaign for a route its artist and the operators both use. An operator
   * or admin who is not the campaign's own artist is recorded (#2380); `via` is a
   * closed code for which route it was, never free text. `null` is the operator
   * console's management read, which is not recorded: it loads on every campaign
   * page an operator opens and every action taken from it is recorded on its own
   * route.
   */
  private async getCampaignForMutation(actor: Actor, campaignId: string, via: OperatorCampaignAccess | null) {
    const campaign = await this.findCampaignOrThrow(campaignId);
    if (isPrivilegedActor(actor)) {
      if (via === null) return campaign;
      const artist = campaign.artistId
        ? await prisma.artist.findUnique({ where: { id: campaign.artistId }, select: { userId: true } })
        : null;
      await auditAdminBranch(actor, "show_campaign.operator_accessed", {
        targetUserId: artist?.userId ?? null,
        detail: { campaignId: auditRef(campaign.id), via },
      });
      return campaign;
    }
    if (!campaign.artistId) {
      throw new ForbiddenException("Artist-owned campaign is required");
    }
    const artist = await prisma.artist.findUnique({ where: { id: campaign.artistId } });
    if (!artist) {
      throw new ForbiddenException("Only the campaign artist or an operator can update this campaign");
    }
    await this.assertActorCanManageCampaignArtist(actor, artist);
    return campaign;
  }

  private async recordOperatorPledgeAction(
    actor: Actor,
    pledge: { id: string; userId: string | null; campaignId: string },
    via: "confirm" | "refund_confirm",
  ) {
    if (!isPrivilegedActor(actor) || !pledge.userId || pledge.userId === actor.userId) return;
    await auditAdminBranch(actor, "show_pledge.operator_acted", {
      targetUserId: pledge.userId,
      detail: { pledgeId: auditRef(pledge.id), campaignId: auditRef(pledge.campaignId), via },
    });
  }

  private async findCampaignOrThrow(campaignId: string) {
    const campaign = await prisma.showCampaign.findUnique({ where: { id: campaignId } });
    if (!campaign) {
      throw new NotFoundException("Show campaign not found");
    }
    return campaign;
  }

  private async recordShowAnalytics(
    eventName: string,
    actor: Actor,
    campaign: {
      id: string;
      slug: string;
      artistId: string | null;
      artistDisplayName: string;
      city: string;
      country: string;
      campaignLevel: string;
    },
    details: {
      pledgeId?: string | null;
      tierId?: string | null;
      amountUnits?: string | null;
      paymentAssetSymbol?: string | null;
      chainId?: number | null;
      campaignLevel?: string | null;
      artistAuthorityStatus?: string | null;
      confirmationStatus?: string | null;
      visualAction?: string | null;
      visualSlots?: string[];
      galleryVisualCount?: number;
      geo?: AnalyticsGeoDimension;
    } = {},
  ) {
    if (!this.analyticsInstrumentationService) {
      return;
    }

    try {
      await this.analyticsInstrumentationService.recordProductEvent({
        eventName,
        producer: "shows-service",
        actorId: pseudonymousAnalyticsActorId(actor.userId),
        subjectType: "show_campaign",
        subjectId: campaign.id,
        source: "shows-api",
        geo: details.geo ?? campaignTargetGeo(campaign),
        payload: {
          campaignId: campaign.id,
          campaignSlug: campaign.slug,
          campaignLevel: details.campaignLevel ?? campaign.campaignLevel,
          artistId: campaign.artistId ?? undefined,
          pledgeId: details.pledgeId ?? undefined,
          tierId: details.tierId ?? undefined,
          amountUnits: details.amountUnits ?? undefined,
          paymentAssetSymbol: details.paymentAssetSymbol ?? undefined,
          chainId: details.chainId ?? undefined,
          artistAuthorityStatus: details.artistAuthorityStatus ?? undefined,
          confirmationStatus: details.confirmationStatus ?? undefined,
          visualAction: details.visualAction ?? undefined,
          visualSlots: details.visualSlots ?? undefined,
          galleryVisualCount: details.galleryVisualCount ?? undefined,
          campaignCountryCode: countryCode(campaign.country),
          campaignCitySlug: slugifyParts([campaign.city]),
        },
        sourceRefs: {
          campaignId: campaign.id,
          ...(details.pledgeId ? { pledgeId: details.pledgeId } : {}),
        },
      });
    } catch (error) {
      console.warn(
        `[Shows] Failed to record analytics event ${eventName}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

function campaignTargetGeo(campaign: { city: string; country: string }): AnalyticsGeoDimension | undefined {
  const code = countryCode(campaign.country);
  if (!code) {
    return undefined;
  }
  return {
    countryCode: code,
    citySlug: slugifyParts([campaign.city]),
    source: "campaign_target",
    precision: "city",
  };
}

function countryCode(country: string) {
  const normalized = country.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(normalized) ? normalized : undefined;
}

/** Sample-campaign "Meet the artist" fields, only from fixture-owned metadata. */
function fixtureArtistPresentation(metadata: unknown): {
  imageUrl: string | null;
  summary: string | null;
  socialLinks: Record<string, string> | null;
} | null {
  if (!metadata || typeof metadata !== "object") return null;
  const record = metadata as { fixture?: unknown; artistPresentation?: unknown };
  if (record.fixture !== true || !record.artistPresentation || typeof record.artistPresentation !== "object") {
    return null;
  }
  const value = record.artistPresentation as Record<string, unknown>;
  const text = (field: unknown) => (typeof field === "string" && field.trim() ? field : null);
  const links = value.socialLinks && typeof value.socialLinks === "object" && !Array.isArray(value.socialLinks)
    ? Object.fromEntries(
        Object.entries(value.socialLinks as Record<string, unknown>)
          .filter((entry): entry is [string, string] => typeof entry[1] === "string" && /^https:\/\//.test(entry[1])),
      )
    : null;
  return {
    imageUrl: text(value.imageUrl),
    summary: text(value.summary),
    socialLinks: links && Object.keys(links).length > 0 ? links : null,
  };
}
