import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  type OnModuleInit,
  Logger,
} from "@nestjs/common";
import { EventBus } from "../shared/event_bus";
import { prisma } from "../../db/prisma";
import { shouldRunBackgroundLoop } from "../../config/runtime_mode";
import { createPublicClient, http, type Address } from "viem";
import { foundry, sepolia, baseSepolia } from "viem/chains";
import { LicenseType, Prisma } from "@prisma/client";
import type {
  ContractStemMintedEvent,
  ContractStemListedEvent,
  ContractStemSoldEvent,
  ContractRoyaltyPaidEvent,
  ContractListingCancelledEvent,
  ContractContentAttestedEvent,
  ContractStakeDepositedEvent,
  ContractStakeSlashedEvent,
  ContractStakeRefundedEvent,
} from "../../events/event_types";
import { CuratorReputationService } from "./curator-reputation.service";
import { resolveIndexerChainId } from "./indexer.service";
import {
  deriveCreatorVerificationStates,
  deriveReleaseVerificationStates,
  isReleaseRightsUpgradeTransitionAllowed,
} from "../trust/verification-semantics";
import { TrustService } from "../trust/trust.service";
import { NotificationService } from "../notifications/notification.service";
import {
  deriveListingLifecycleStatus,
  indexedListingStatus,
  isListableLicenseTier,
  listingRefusalCode,
  LISTING_EXPIRING_SOON_WINDOW_MS,
  REFUSED_LISTING_STATUS,
  type ListingLifecycleStatus,
} from "./listing-lifecycle";
import { FULLY_AI_NOT_PAID_REFUSAL } from "../catalog/ai-disclosure.policy";
import {
  isSeparatedStem,
  isTierListableForStem,
  SEPARATED_STEM_NOT_SOLD_CODE,
} from "../shared/stem-source";
import { bestStandardLicenseTier, LICENSE_BY_REQUEST_CODE } from "./stem_license_tier";
import { toStakeClaimView, UNKNOWN_STAKE_CLAIM_STATE, type StakeClaimView } from "./stake-claim-state";
import {
  intentsForSeller,
  loadTokenListingSiblings,
  matchListingIntent,
  sellerListingOrdinal,
} from "./listing-intent-matching";
import type {
  NormalizedRightsEvidenceBundle,
  RightsEvidenceBundleInput,
  RightsEvidenceDraftInput,
} from "../rights/rights-evidence";
import {
  normalizeDisputeReportBundle,
  normalizeEvidenceBundleInput,
} from "../rights/rights-evidence";
import {
  decoratePaymentAmount,
  ZERO_PAYMENT_TOKEN,
} from "../payments/payment-asset-metadata";
import {
  loadMarketplaceCommerceSettled,
  publishCommerceSettled,
} from "../analytics/analytics_commerce_settled";
import {
  finalizeMarketplaceSaleSplit,
  finalizePendingMarketplaceSplits,
  type MarketplaceSplitChainReader,
} from "./marketplace_sale_split";
import { recordRoyaltyPayment } from "./royalty_payment_record";
import { auditAdminBranch } from "../admin_audit/admin_branch_audit";
import { auditRef } from "../admin_audit/admin_audit.interceptor";
import { evaluatePurchaseDeliveries } from "../purchase_consent/purchase_consent_delivery";
import {
  dedupeFlags,
  getUploadRightsActions,
  type UploadRightsFlag,
  type UploadRightsRoute,
  UPLOAD_RIGHTS_POLICY_VERSION,
} from "../rights/upload-rights-policy";
import type { StemSourceValue } from "../shared/stem-source";

// ABI for the marketplace getListing view function
const MARKETPLACE_ABI = [
  {
    name: "getListing",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "listingId", type: "uint256" }],
    outputs: [{
      name: "",
      type: "tuple",
      components: [
        { name: "seller", type: "address" },
        { name: "tokenId", type: "uint256" },
        { name: "amount", type: "uint256" },
        { name: "pricePerUnit", type: "uint256" },
        { name: "paymentToken", type: "address" },
        { name: "expiry", type: "uint40" },
      ],
    }],
  },
] as const;

// #2172: the reads that finalise a sale's split (fee rate and ERC-2981 royalty).
const MARKETPLACE_PROTOCOL_FEE_ABI = [
  {
    name: "protocolFeeBps",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

const STEM_NFT_ROYALTY_INFO_ABI = [
  {
    name: "royaltyInfo",
    type: "function",
    stateMutability: "view",
    inputs: [
      { name: "tokenId", type: "uint256" },
      { name: "salePrice", type: "uint256" },
    ],
    outputs: [
      { name: "", type: "address" },
      { name: "", type: "uint256" },
    ],
  },
] as const;

const CONTENT_PROTECTION_ABI = [
  {
    name: "attestations",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [
      { name: "contentHash", type: "bytes32" },
      { name: "fingerprintHash", type: "bytes32" },
      { name: "metadataURI", type: "string" },
      { name: "attester", type: "address" },
      { name: "timestamp", type: "uint256" },
      { name: "valid", type: "bool" },
    ],
  },
  {
    name: "stakes",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [
      { name: "amount", type: "uint256" },
      { name: "depositedAt", type: "uint256" },
      { name: "active", type: "bool" },
    ],
  },
  {
    // #1759 (ContentProtection V7): self-claim deadline, fail-safe, dispute lock.
    name: "getStakeClaimState",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [
      { name: "claimableAt", type: "uint256" },
      { name: "failSafeAt", type: "uint256" },
      { name: "locked", type: "bool" },
      { name: "claimable", type: "bool" },
    ],
  },
] as const;

// Chain configurations (shared with indexer)
// Global override: when set, routes ALL chains through this RPC (e.g., local Anvil fork)
const RPC_OVERRIDE = process.env.RPC_URL || "";
const DEFAULT_SEPOLIA_RPC_URL = "https://sepolia.drpc.org";

const CHAIN_CONFIGS: Record<number, { chain: any; rpcUrl: string }> = {
  31337: { chain: foundry, rpcUrl: RPC_OVERRIDE || process.env.LOCAL_RPC_URL || "http://localhost:8545" },
  11155111: {
    chain: sepolia,
    rpcUrl:
      RPC_OVERRIDE ||
      process.env.LOCAL_RPC_URL ||
      process.env.SEPOLIA_RPC_URL ||
      DEFAULT_SEPOLIA_RPC_URL,
  },
  84532: { chain: baseSepolia, rpcUrl: RPC_OVERRIDE || process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org" },
};

const MARKETPLACE_ADDRESSES: Record<number, Address> = {
  31337: (process.env.MARKETPLACE_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
  11155111: (process.env.SEPOLIA_MARKETPLACE_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
  84532: (process.env.BASE_SEPOLIA_MARKETPLACE_ADDRESS || process.env.MARKETPLACE_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
};

const LISTING_LICENSE_TYPES = new Set<LicenseType>([
  LicenseType.personal,
  LicenseType.remix,
  LicenseType.commercial,
]);

function normalizeListingLicenseType(value?: string | null): LicenseType {
  return value && LISTING_LICENSE_TYPES.has(value as LicenseType)
    ? (value as LicenseType)
    : LicenseType.personal;
}

const CONTENT_PROTECTION_ADDRESSES: Record<number, Address> = {
  31337: (process.env.CONTENT_PROTECTION_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
  11155111: (
    process.env.SEPOLIA_CONTENT_PROTECTION_ADDRESS ||
    process.env.CONTENT_PROTECTION_ADDRESS ||
    "0x0000000000000000000000000000000000000000"
  ) as Address,
  84532: (
    process.env.BASE_SEPOLIA_CONTENT_PROTECTION_ADDRESS ||
    process.env.CONTENT_PROTECTION_ADDRESS ||
    "0x0000000000000000000000000000000000000000"
  ) as Address,
};

function getReleaseMetadataUriCandidates(title: string): string[] {
  const canonicalSlug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const legacySlug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");

  return Array.from(
    new Set(
      [canonicalSlug, legacySlug]
        .filter(Boolean)
        .map((slug) => `resonate://release/${slug}`),
    ),
  );
}

/**
 * The production reader for a sale's split (#2172): `protocolFeeBps` and ERC-2981
 * `royaltyInfo`, read at the Sold block over the chain's configured RPC. Shared
 * by the service and the `backfill_sale_splits` script (#2344).
 */
export function createMarketplaceSplitChainReader(): MarketplaceSplitChainReader {
  return {
    protocolFeeBpsAt: async ({ chainId, marketplaceAddress, blockNumber }) => {
      const config = CHAIN_CONFIGS[chainId];
      if (!config) throw new Error(`No chain configuration for ${chainId}`);
      const client = createPublicClient({ chain: config.chain, transport: http(config.rpcUrl) });
      return client.readContract({
        address: marketplaceAddress as Address,
        abi: MARKETPLACE_PROTOCOL_FEE_ABI,
        functionName: "protocolFeeBps",
        blockNumber,
      });
    },
    royaltyAmountAt: async ({ chainId, stemNftAddress, tokenId, salePrice, blockNumber }) => {
      const config = CHAIN_CONFIGS[chainId];
      if (!config) throw new Error(`No chain configuration for ${chainId}`);
      const client = createPublicClient({ chain: config.chain, transport: http(config.rpcUrl) });
      const [, amount] = await client.readContract({
        address: stemNftAddress as Address,
        abi: STEM_NFT_ROYALTY_INFO_ABI,
        functionName: "royaltyInfo",
        args: [tokenId, salePrice],
        blockNumber,
      });
      return amount;
    },
  };
}

@Injectable()
export class ContractsService implements OnModuleInit {
  private readonly logger = new Logger(ContractsService.name);
  private readonly curatorReputationService = new CuratorReputationService();

  /**
   * Chain reads for a sale's split (#2172), pinned to the Sold block. Replaceable
   * so a spec can point it at its own node.
   */
  splitChainReader: MarketplaceSplitChainReader = createMarketplaceSplitChainReader();

  constructor(
    private readonly eventBus: EventBus,
    private readonly trustService: TrustService,
    private readonly notificationService?: NotificationService,
  ) {}

  /**
   * Finalises the real split of marketplace sales still pending (#2172): those of
   * one transaction, or the most recent pending ones. Safe to repeat.
   */
  finalizePendingSaleSplits(options: { transactionHash?: string; limit?: number } = {}) {
    return finalizePendingMarketplaceSplits(this.splitChainReader, this.logger, options);
  }

  /** Never fails the indexing path: an unreadable split just stays pending. */
  private async tryFinalizeSaleSplit(purchaseId: string) {
    try {
      const result = await finalizeMarketplaceSaleSplit(purchaseId, this.splitChainReader, this.logger);
      if (result.state === "pending") {
        this.logger.log(`Sale split pending for purchase ${purchaseId}: ${result.reason}`);
      }
    } catch (error) {
      this.logger.warn(`Sale split not finalized for purchase ${purchaseId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private readonly releaseRightsUpgradeOpenStatuses = [
    "submitted",
    "under_review",
  ] as const;

  private readonly releaseRightsUpgradePendingStatuses = [
    "submitted",
    "under_review",
  ] as const;

  private getDerivedRightsReviewState(input: {
    rightsRoute?: string | null;
    rightsUpgradeRequestStatus?: string | null;
  }) {
    return deriveReleaseVerificationStates({
      attested: false,
      rightsRoute: input.rightsRoute,
      rightsUpgradeRequestStatus: input.rightsUpgradeRequestStatus,
    }).rightsReviewState;
  }

  private decorateReleaseRightsUpgradeRequest<
    T extends {
      status: string;
      release?: { rightsRoute?: string | null } | null;
    },
  >(request: T): T & {
    derivedRightsReviewState: string;
    derivedRightsVerificationStatus: string;
  } {
    const derivedRightsReviewState = this.getDerivedRightsReviewState({
      rightsRoute: request.release?.rightsRoute || null,
      rightsUpgradeRequestStatus: request.status,
    });

    return {
      ...request,
      derivedRightsReviewState,
      derivedRightsVerificationStatus: derivedRightsReviewState,
    };
  }

  private sanitizeRequestedUpgradeRoute(
    route?: string | null,
  ): "STANDARD_ESCROW" | "TRUSTED_FAST_PATH" {
    const normalized = (route || "STANDARD_ESCROW").toUpperCase();
    if (normalized === "STANDARD_ESCROW" || normalized === "TRUSTED_FAST_PATH") {
      return normalized;
    }
    throw new BadRequestException("Requested route must be STANDARD_ESCROW or TRUSTED_FAST_PATH");
  }

  private async getOwnedReleaseForRightsRequest(releaseId: string, requesterAddress: string) {
    const release = await prisma.release.findUnique({
      where: { id: releaseId },
      include: {
        artist: {
          select: {
            id: true,
            userId: true,
            displayName: true,
          },
        },
      },
    });

    if (!release) {
      throw new NotFoundException(`Release ${releaseId} not found`);
    }

    const ownerUserId = release.artist.userId?.toLowerCase();
    if (!ownerUserId || ownerUserId !== requesterAddress.toLowerCase()) {
      throw new ForbiddenException("You do not own this release");
    }

    return release;
  }

  private async getReleaseForRightsRequestAdmin(requestId: string) {
    const request = await prisma.releaseRightsUpgradeRequest.findUnique({
      where: { id: requestId },
      include: {
        release: {
          include: {
            artist: {
              select: {
                id: true,
                userId: true,
                displayName: true,
              },
            },
          },
        },
        evidenceBundles: {
          include: {
            evidences: {
              orderBy: { createdAt: "asc" },
            },
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!request) {
      throw new NotFoundException(`Rights upgrade request ${requestId} not found`);
    }

    return request;
  }

  private sanitizeReleaseFlagsForApprovedRoute(
    flags: readonly string[] | null | undefined,
  ): UploadRightsFlag[] {
    const removableFlags = new Set<UploadRightsFlag>([
      "NEEDS_PROOF_OF_CONTROL",
      "NEEDS_HUMAN_REVIEW",
      "RESTRICT_MARKETPLACE",
      "RESTRICT_PAYOUTS",
    ]);

    return dedupeFlags((flags || []).filter((flag) => !removableFlags.has(flag as UploadRightsFlag)));
  }

  private async applyApprovedReleaseRightsRoute(input: {
    releaseId: string;
    approvedRoute: "STANDARD_ESCROW" | "TRUSTED_FAST_PATH";
    decisionReason: string;
  }) {
    const release = await prisma.release.findUnique({
      where: { id: input.releaseId },
      select: {
        id: true,
        rightsRoute: true,
        rightsFlags: true,
        rightsSourceType: true,
      },
    });

    if (!release) {
      throw new NotFoundException(`Release ${input.releaseId} not found`);
    }

    const nextFlags = this.sanitizeReleaseFlagsForApprovedRoute(
      Array.isArray(release.rightsFlags) ? (release.rightsFlags as string[]) : [],
    );

    await prisma.release.update({
      where: { id: input.releaseId },
      data: {
        rightsRoute: input.approvedRoute,
        rightsFlags: nextFlags as Prisma.InputJsonValue,
        rightsReason: input.decisionReason,
        rightsPolicyVersion: UPLOAD_RIGHTS_POLICY_VERSION,
        rightsSourceType: release.rightsSourceType || "direct_upload",
        rightsEvaluatedAt: new Date(),
      },
    });

    await prisma.track.updateMany({
      where: { releaseId: input.releaseId },
      data: {
        rightsRoute: input.approvedRoute,
        rightsFlags: nextFlags as Prisma.InputJsonValue,
        rightsReason: input.decisionReason,
        rightsPolicyVersion: UPLOAD_RIGHTS_POLICY_VERSION,
        rightsEvaluatedAt: new Date(),
      },
    });
  }

  private async persistOpsReviewBundle(input: {
    requestId: string;
    releaseId: string;
    reviewedBy: string;
    note?: string | null;
    evidences?: RightsEvidenceDraftInput[] | null;
  }) {
    const evidences = [...(input.evidences || [])];
    const note = input.note?.trim();
    if (note) {
      evidences.unshift({
        kind: "internal_review_note",
        title: "Ops review note",
        description: note,
        strength: "medium",
        verificationStatus: "verified",
      });
    }

    if (evidences.length === 0) {
      return null;
    }

    return this.persistEvidenceBundle(
      normalizeEvidenceBundleInput({
        subjectType: "release",
        subjectId: input.releaseId,
        submittedByRole: "ops",
        submittedByAddress: input.reviewedBy.toLowerCase(),
        purpose: "ops_review",
        summary: note || null,
        evidences,
      }),
      { rightsUpgradeRequestId: input.requestId },
    );
  }

  async onModuleInit() {
    // Event handlers react to events published in this process (the indexer's
    // when it runs here, request paths' otherwise), so they register in every mode.
    this.subscribeToContractEvents();

    // The startup reconcilers are background work: not in an `api` process (#1608).
    if (!shouldRunBackgroundLoop("contractsStartupReconcile", this.logger)) return;

    // Reconcile stale listings on startup (non-blocking)
    this.reconcileListings().catch(err =>
      this.logger.error(`Listing reconciliation failed: ${err}`)
    );

    this.reconcileListingLifecycle().catch(err =>
      this.logger.error(`Listing lifecycle reconciliation failed: ${err}`)
    );

    // Fix orphan listings (no stemId) on startup (non-blocking)
    this.reconcileOrphanListings().catch(err =>
      this.logger.error(`Orphan listing reconciliation failed: ${err}`)
    );

    // #2172: retry the most recent sales whose split was still pending (bounded,
    // non-blocking; one that cannot be read from the chain just stays pending).
    this.finalizePendingSaleSplits({ limit: 50 }).catch(err =>
      this.logger.error(`Sale split reconciliation failed: ${err}`)
    );
  }

  /**
   * Reconcile DB listings with on-chain state.
   * Any "active" listing whose on-chain record shows seller=0x0 (deleted)
   * or amount=0 is marked as "sold" in the DB.
   * `readListing` is an optional override for the on-chain read (used by tests).
   */
  async reconcileListings(
    readListing?: (listingId: bigint) => Promise<{ seller: string; amount: bigint; expiry: number | bigint }>
  ) {
    const chainId = resolveIndexerChainId();
    const config = CHAIN_CONFIGS[chainId];
    const marketplaceAddr = MARKETPLACE_ADDRESSES[chainId];

    if (!config || !marketplaceAddr || marketplaceAddr === "0x0000000000000000000000000000000000000000") {
      this.logger.debug("Skipping listing reconciliation: no chain/contract config");
      return;
    }

    const client = createPublicClient({ chain: config.chain, transport: http(config.rpcUrl) });
    const read =
      readListing ??
      ((listingId: bigint) =>
        client.readContract({
          address: marketplaceAddr,
          abi: MARKETPLACE_ABI,
          functionName: "getListing",
          args: [listingId],
        }));

    // Get all "active" listings from DB for this chain
    const activeListings = await prisma.stemListing.findMany({
      where: {
        status: "active",
        chainId,
        // A listing on another marketplace contract cannot be judged by this one.
        contractAddress: { equals: marketplaceAddr, mode: "insensitive" },
      },
      select: { id: true, listingId: true, expiresAt: true },
    });

    if (activeListings.length === 0) return;

    this.logger.log(`Reconciling ${activeListings.length} active listings against on-chain state...`);
    let staleCount = 0;
    let expiryFixCount = 0;

    for (const dbListing of activeListings) {
      try {
        const onChain = await read(dbListing.listingId);

        const seller = onChain.seller as string;
        const amount = onChain.amount as bigint;

        // seller == 0x0 means listing was deleted on-chain (sold out or cancelled)
        if (seller === "0x0000000000000000000000000000000000000000" || amount === 0n) {
          await prisma.stemListing.update({
            where: { id: dbListing.id },
            data: { status: "sold", amount: 0n, soldAt: new Date() },
          });
          staleCount++;
          this.logger.log(`Reconciled stale listing ${dbListing.listingId} -> sold`);
        } else {
          // Listing is still active on-chain — fix expiresAt if it's stale in DB
          const onChainExpiry = new Date(Number((onChain as any).expiry) * 1000);
          if (onChainExpiry > new Date() && dbListing.expiresAt < new Date()) {
            await prisma.stemListing.update({
              where: { id: dbListing.id },
              data: { expiresAt: onChainExpiry },
            });
            expiryFixCount++;
            this.logger.log(`Fixed expired listing ${dbListing.listingId}: DB expiresAt updated to ${onChainExpiry.toISOString()}`);
          }
        }
      } catch (error) {
        this.logger.warn(`Failed to reconcile listing ${dbListing.listingId}: ${error}`);
      }
    }

    if (staleCount > 0 || expiryFixCount > 0) {
      this.logger.log(`Reconciliation complete: ${staleCount} sold, ${expiryFixCount} expiry fixes`);
    } else {
      this.logger.log("Reconciliation complete: all active listings are valid on-chain");
    }
  }

  /**
   * Fix orphan listings that have no stemId link.
   * Attempts to match listings to stems via the StemNftMint tokenId → Stem relationship.
   */
  private async reconcileOrphanListings() {
    const orphans = await prisma.stemListing.findMany({
      where: { stemId: null, status: "active" },
      select: { id: true, tokenId: true, chainId: true, listingId: true, licenseType: true },
    });

    if (orphans.length === 0) return;

    this.logger.log(`Reconciling ${orphans.length} orphan listings (no stemId)...`);
    let fixedCount = 0;

    for (const listing of orphans) {
      try {
        // Try to find stem via StemNftMint
        const nftMint = await prisma.stemNftMint.findFirst({
          where: { tokenId: listing.tokenId, chainId: listing.chainId },
        });

        let stemId = nftMint?.stemId;

        // Fallback: try finding stem via ipnftId
        if (!stemId) {
          const stemByToken = await prisma.stem.findFirst({
            where: { ipnftId: listing.tokenId.toString() },
          });
          stemId = stemByToken?.id;
        }

        if (stemId) {
          // Same refusal as the Listed handler: a late-linked listing of a
          // fully AI-generated track is never offered (ADR-BM-5 amendment).
          const linkedStem = await prisma.stem.findUnique({
            where: { id: stemId },
            select: { type: true, source: true, track: { select: { aiDisclosureLevel: true } } },
          });
          // The Personal tier of a separated part is not offered either
          // (ADR-LD-11 §2, #3134).
          const refusal = listingRefusalCode({
            licenseType: listing.licenseType,
            stem: linkedStem,
            trackAiDisclosureLevel: linkedStem?.track?.aiDisclosureLevel,
          });
          await prisma.stemListing.update({
            where: { id: listing.id },
            data: refusal
              ? { stemId, status: REFUSED_LISTING_STATUS, cancelledAt: new Date() }
              : { stemId },
          });
          if (refusal) {
            this.logger.warn(`Refused orphan listing ${listing.listingId}: ${refusal}`);
          }
          fixedCount++;
          this.logger.log(`Linked orphan listing ${listing.listingId} to stem ${stemId}`);
        }
      } catch (err) {
        this.logger.warn(`Failed to reconcile orphan listing ${listing.listingId}: ${err}`);
      }
    }

    this.logger.log(`Orphan reconciliation complete: linked ${fixedCount} of ${orphans.length} listings`);
  }

  private subscribeToContractEvents() {
    // Handle StemMinted events
    this.eventBus.subscribe("contract.stem_minted", async (event: ContractStemMintedEvent) => {
      this.logger.log(`Processing StemMinted: tokenId=${event.tokenId}, tx=${event.transactionHash}`);

      try {
        // Find the stem by tokenURI
        // 1. Try to extract stemId from metadata URL (e.g., .../metadata/:chainId/:stemId)
        let stemIdFromUrl: string | undefined;
        try {
          const urlParts = event.tokenUri.split("/");
          const lastPart = urlParts[urlParts.length - 1];
          // Simple check: is the last part a uuid-like string or one of our IDs?
          if (lastPart && (lastPart.startsWith("stem_") || lastPart.length > 20)) {
            stemIdFromUrl = lastPart;
          }
        } catch (e) {
          // ignore
        }

        const stem = stemIdFromUrl
          ? await prisma.stem.findUnique({ where: { id: stemIdFromUrl } })
          : await prisma.stem.findFirst({
            where: { uri: { contains: event.tokenUri } },
          });

        // Determine royaltyBps: try to read from metadata URI query params or use default
        let royaltyBps = 500; // 5% default
        try {
          const url = new URL(event.tokenUri);
          const bpsParam = url.searchParams.get("royaltyBps");
          if (bpsParam) royaltyBps = parseInt(bpsParam, 10);
        } catch {
          // tokenUri may not be a full URL, use default
        }

        const createData: any = {
          tokenId: BigInt(event.tokenId),
          chainId: event.chainId,
          contractAddress: event.contractAddress,
          creatorAddress: event.creatorAddress,
          royaltyBps,
          remixable: event.parentIds.length === 0,
          metadataUri: event.tokenUri,
          transactionHash: event.transactionHash,
          blockNumber: BigInt(event.blockNumber),
          mintedAt: new Date(event.occurredAt),
        };

        if (!stem?.id) {
          this.logger.debug(
            `Skipping StemMinted tokenId=${event.tokenId}: no matching stem in DB (historical on-chain event)`,
          );
          return;
        }

        createData.stem = { connect: { id: stem.id } };

        await prisma.stemNftMint.upsert({
          where: {
            transactionHash_tokenId: {
              transactionHash: event.transactionHash,
              tokenId: BigInt(event.tokenId),
            },
          },
          create: createData,
          update: {},
        });

        // Update stem with NFT token ID
        if (stem) {
          await prisma.stem.update({
            where: { id: stem.id },
            data: { ipnftId: event.tokenId },
          });
        }

        this.logger.log(`Stored StemMinted: tokenId=${event.tokenId}`);
      } catch (error) {
        this.logger.error(`Failed to process StemMinted: ${error}`);
      }
    });

    // Handle Listed events
    this.eventBus.subscribe("contract.stem_listed", async (event: ContractStemListedEvent) => {
      this.logger.log(`Processing StemListed: listingId=${event.listingId}, tx=${event.transactionHash}`);

      try {
        // Find stem by tokenId
        const nftMint = await prisma.stemNftMint.findFirst({
          where: {
            tokenId: BigInt(event.tokenId),
            chainId: event.chainId,
          },
        });
        // #2041: a transaction can list the same token under several license
        // tiers — match this Listed log to its own per-tier intent.
        const allTokenIntents = await prisma.stemListingIntent.findMany({
          where: {
            transactionHash: event.transactionHash,
            tokenId: BigInt(event.tokenId),
          },
          orderBy: { createdAt: "desc" },
        });
        // Only the on-chain seller's own intents may describe this listing.
        const { applicable: tokenIntents, foreign } = intentsForSeller(
          allTokenIntents,
          event.sellerAddress,
        );
        if (foreign > 0) {
          this.logger.warn(
            `Ignoring ${foreign} listing intent(s) from another seller for listingId=${event.listingId} ` +
            `tokenId=${event.tokenId} tx=${event.transactionHash}`,
          );
        }
        const listingIdValue = BigInt(event.listingId);
        const siblings = tokenIntents.length > 1
          ? await loadTokenListingSiblings({
            transactionHash: event.transactionHash,
            tokenId: BigInt(event.tokenId),
            chainId: event.chainId,
          })
          : [];
        const { intent: listingIntent } = matchListingIntent(tokenIntents, {
          listingId: listingIdValue,
          ordinal: tokenIntents.length > 1
            ? sellerListingOrdinal(listingIdValue, event.sellerAddress, siblings)
            : null,
        });
        if (tokenIntents.length > 0 && !listingIntent) {
          this.logger.warn(
            `No unambiguous listing intent for listingId=${event.listingId} tokenId=${event.tokenId} ` +
            `tx=${event.transactionHash} (${tokenIntents.length} intents); using the default license tier`,
          );
        }
        // Token-level fields (stem, payment asset) are shared by every tier of
        // one notify call, so any of the seller's intents can supply them.
        // Price, amount and seller always come from the chain event.
        const tokenIntent = listingIntent ?? tokenIntents[0] ?? null;
        const licenseType = normalizeListingLicenseType(
          listingIntent?.licenseType ?? event.licenseType,
        );
        // The Listed event carries no payment token (the indexer stamps the
        // zero address), so the seller's intent supplies the payment asset.
        const paymentToken =
          event.paymentToken.toLowerCase() === ZERO_PAYMENT_TOKEN && tokenIntent?.paymentToken
            ? tokenIntent.paymentToken
            : event.paymentToken;

        let expiresAt = new Date(parseInt(event.expiresAt) * 1000);
        // If expiresAt is 0 (on-chain query failed or not available), default to 1 year
        // to prevent listings from silently disappearing. The actual on-chain expiry
        // is enforced by the smart contract regardless of this DB value.
        if (parseInt(event.expiresAt) === 0) {
          expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
        }

        const listingData: any = {
          listingId: BigInt(event.listingId),
          tokenId: BigInt(event.tokenId),
          chainId: event.chainId,
          contractAddress: event.contractAddress,
          sellerAddress: event.sellerAddress.toLowerCase(),
          pricePerUnit: event.pricePerUnit,
          amount: BigInt(event.amount),
          paymentToken,
          expiresAt,
          transactionHash: event.transactionHash,
          blockNumber: BigInt(event.blockNumber),
          licenseType,
          status: "active",
          listedAt: new Date(event.occurredAt),
        };

        // Business use is a request to the artist, never a listing (ADR-LD-12
        // §5, #3133). The chain cannot know the tier, so the indexer refuses
        // the row: kept for audit, never offered in Resonate.
        if (!isListableLicenseTier(licenseType)) {
          listingData.status = REFUSED_LISTING_STATUS;
          listingData.cancelledAt = new Date(event.occurredAt);
          this.logger.warn(
            `Refused listingId=${event.listingId} tokenId=${event.tokenId}: ` +
            `${LICENSE_BY_REQUEST_CODE} (${licenseType} tier is by request)`,
          );
        }

        let listedStemId: string | null = null;
        if (nftMint?.stemId) {
          listedStemId = nftMint.stemId;
        } else if (tokenIntent?.stemId) {
          listedStemId = tokenIntent.stemId;
        } else {
          // Fallback: try finding stem via ipnftId (handles race condition
          // where Listed event arrives before StemMinted is fully processed)
          const stemByToken = await prisma.stem.findFirst({
            where: { ipnftId: event.tokenId },
          });
          if (stemByToken) {
            listedStemId = stemByToken.id;
          }
        }
        if (listedStemId) {
          listingData.stem = { connect: { id: listedStemId } };
          // ADR-BM-5 amendment (2026-12-05): fully AI-generated music is never
          // sold. The contract cannot know a track's AI disclosure, so the
          // indexer refuses the listing: the row is kept for audit but is
          // never offered or purchasable in Resonate.
          const listedStem = await prisma.stem.findUnique({
            where: { id: listedStemId },
            select: { type: true, source: true, track: { select: { aiDisclosureLevel: true } } },
          });
          const status = indexedListingStatus(listedStem?.track?.aiDisclosureLevel);
          if (status === REFUSED_LISTING_STATUS && listingData.status !== REFUSED_LISTING_STATUS) {
            listingData.status = status;
            listingData.cancelledAt = new Date(event.occurredAt);
            this.logger.warn(
              `Refused listingId=${event.listingId} tokenId=${event.tokenId}: ` +
              `${FULLY_AI_NOT_PAID_REFUSAL.code} (fully AI-generated track)`,
            );
          }
          // ADR-LD-11 §2 (#3134): a separated part is not sold for personal
          // use, which would be a paid download. A listing indexed before its
          // intent arrives carries the default (personal) tier and is refused
          // here; the intent that names the Remix tier restores it
          // (`reconcileIndexedListingsWithIntents`).
          if (
            listingData.status !== REFUSED_LISTING_STATUS &&
            !isTierListableForStem(listedStem, licenseType)
          ) {
            listingData.status = REFUSED_LISTING_STATUS;
            listingData.cancelledAt = new Date(event.occurredAt);
            this.logger.warn(
              `Refused listingId=${event.listingId} tokenId=${event.tokenId}: ` +
              `${SEPARATED_STEM_NOT_SOLD_CODE} (${licenseType} tier of a separated stem)`,
            );
          }
        }

        // Mark any previous active listings for same tokenId/seller as cancelled
        await prisma.stemListing.updateMany({
          where: {
            tokenId: BigInt(event.tokenId),
            chainId: event.chainId,
            sellerAddress: event.sellerAddress.toLowerCase(),
            licenseType,
            status: "active",
            NOT: { transactionHash: event.transactionHash } // Don't cancel the one we just (might) have upserted
          },
          data: {
            status: "cancelled",
            cancelledAt: new Date(event.occurredAt),
          },
        });

        await prisma.stemListing.upsert({
          where: {
            transactionHash_listingId: {
              transactionHash: event.transactionHash,
              listingId: BigInt(event.listingId),
            },
          },
          create: listingData,
          update: {},
        });

        this.logger.log(`Stored StemListing: listingId=${event.listingId}`);
      } catch (error) {
        this.logger.error(`Failed to process StemListed: ${error}`);
      }
    });

    // Handle Sold events
    this.eventBus.subscribe("contract.stem_sold", async (event: ContractStemSoldEvent) => {
      this.logger.log(`Processing StemSold: listingId=${event.listingId}, tx=${event.transactionHash}`);

      try {
        // Find the listing. Fall back to the marketplace contract address so
        // a chainId label mismatch (e.g. a listing row created by the
        // notify-listing path under a different chainId than the polling
        // indexer uses) cannot orphan the sale.
        let listing = await prisma.stemListing.findFirst({
          where: {
            listingId: BigInt(event.listingId),
            chainId: event.chainId,
          },
        });

        if (!listing) {
          listing = await prisma.stemListing.findFirst({
            where: {
              listingId: BigInt(event.listingId),
              contractAddress: { equals: event.contractAddress, mode: "insensitive" },
            },
          });
          if (listing) {
            this.logger.warn(
              `StemSold listing ${event.listingId} matched by contract address but stored under ` +
              `chainId=${listing.chainId} (event chainId=${event.chainId})`,
            );
          }
        }

        if (!listing) {
          this.logger.warn(`Listing not found for StemSold: ${event.listingId}`);
          return;
        }

        // Idempotency: a purchase is the (transactionHash, logIndex) of its Sold
        // log, because one transaction can carry several (a batched purchase of
        // many listings, #1964). A row indexed before logIndex existed has a
        // null logIndex: it is the same sale when it is for the same listing row
        // in the same transaction. A replay must not double-decrement the listing
        // below, so it is skipped here and again by the unique key on create.
        const existingPurchase = await prisma.stemPurchase.findFirst({
          where: {
            transactionHash: event.transactionHash,
            OR: [
              { logIndex: event.logIndex },
              { logIndex: null, listingId: listing.id },
            ],
          },
          select: { id: true },
        });
        if (existingPurchase) {
          this.logger.log(
            `StemPurchase already recorded for tx ${event.transactionHash} log ${event.logIndex}, skipping`,
          );
          // A replay is also the retry for a split that was still pending (#2172).
          await this.tryFinalizeSaleSplit(existingPurchase.id);
          return;
        }

        // Create purchase record. Decorate with the listing's chainId — the
        // payment token address comes from the listing row, so asset metadata
        // must be resolved against the same chain even when the event arrived
        // under a mismatched chainId label.
        const purchasePayment = decoratePaymentAmount({
          chainId: listing.chainId,
          paymentToken: listing.paymentToken,
          amountUnits: event.totalPaid,
        });
        const soldAt = new Date(event.occurredAt);
        // ADR-LD-11 §2 (#3134): a separated part is not delivered as a file.
        // Its Remix licence is used in Remix Studio, and a sale made on the
        // chain around a refused listing delivers no download either.
        // Purchases recorded before the rule keep the file (column default).
        // The stem the token was minted for counts with the stem the listing
        // is linked to: a listing's link comes from its intent, so the link
        // alone never turns a separated part into a file sale.
        const mintedFor = await prisma.stemNftMint.findFirst({
          where: { tokenId: listing.tokenId, chainId: listing.chainId },
          select: { stemId: true },
        });
        const soldStemIds = [
          ...new Set([listing.stemId, mintedFor?.stemId].filter((id): id is string => !!id)),
        ];
        const soldStems = soldStemIds.length
          ? await prisma.stem.findMany({
              where: { id: { in: soldStemIds } },
              select: { type: true, source: true },
            })
          : [];
        const deliversFile = !soldStems.some((stem) => isSeparatedStem(stem));
        const createdPurchase: { id?: string } = {};
        try {
          // The purchase and the listing decrement commit together, and the
          // decrement is atomic so two Sold logs for one listing row in the same
          // transaction cannot lose an update.
          await prisma.$transaction(async (tx) => {
            const created = await tx.stemPurchase.create({
              data: {
                listingId: listing.id,
                buyerAddress: event.buyerAddress.toLowerCase(),
                amount: BigInt(event.amount),
                totalPaid: event.totalPaid,
                paymentToken: purchasePayment.paymentToken,
                paymentAssetId: purchasePayment.paymentAssetId,
                paymentAssetSymbol: purchasePayment.paymentAssetSymbol,
                paymentAssetDecimals: purchasePayment.paymentAssetDecimals,
                settlementAmount: purchasePayment.settlementAmount,
                settlementAmountUnits: purchasePayment.settlementAmountUnits,
                canonicalAmountUsd: purchasePayment.canonicalAmountUsd,
                // "0" here means "not known yet" until splitFinalizedAt is set (#2172).
                royaltyPaid: "0",
                protocolFeePaid: "0",
                sellerReceived: "0",
                licenseType: listing.licenseType,
                deliversFile,
                transactionHash: event.transactionHash,
                logIndex: event.logIndex,
                blockNumber: BigInt(event.blockNumber),
                purchasedAt: soldAt,
              },
            });
            createdPurchase.id = created.id;
            const updated = await tx.stemListing.update({
              where: { id: listing.id },
              data: { amount: { decrement: BigInt(event.amount) } },
              select: { amount: true },
            });
            const soldOut = updated.amount <= 0n;
            await tx.stemListing.update({
              where: { id: listing.id },
              data: {
                status: soldOut ? "sold" : "active",
                soldAt: soldOut ? soldAt : null,
              },
            });
          });
        } catch (error) {
          if ((error as { code?: unknown } | null)?.code === "P2002") {
            // A concurrent delivery of the same Sold log won the race.
            this.logger.log(
              `StemPurchase already recorded for tx ${event.transactionHash} log ${event.logIndex}, skipping`,
            );
            return;
          }
          throw error;
        }

        this.logger.log(`Stored StemPurchase: listingId=${event.listingId}`);

        // #2172: royalty/fee/seller start pending ("0" is not a split); derive the
        // real split from the RoyaltyPaid log before this Sold log. Stays pending
        // (never zero) if any part cannot be established yet.
        if (createdPurchase.id) await this.tryFinalizeSaleSplit(createdPurchase.id);

        // #1894: one settled-commerce fact per NEW purchase (the replay paths
        // above return before this point). Never fails the indexing path.
        await publishCommerceSettled(
          this.eventBus,
          () => loadMarketplaceCommerceSettled({
            transactionHash: event.transactionHash,
            logIndex: event.logIndex,
          }),
          this.logger,
          `marketplace tx=${event.transactionHash} log=${event.logIndex}`,
        );
      } catch (error) {
        this.logger.error(`Failed to process StemSold: ${error}`);
      }
    });

    // Handle RoyaltyPaid events
    this.eventBus.subscribe("contract.royalty_paid", async (event: ContractRoyaltyPaidEvent) => {
      this.logger.log(`Processing RoyaltyPaid: tokenId=${event.tokenId}, tx=${event.transactionHash}`);

      try {
        const paymentToken = await this.findPaymentTokenForTokenId(event.tokenId, event.chainId);
        const royaltyPayment = decoratePaymentAmount({
          chainId: event.chainId,
          paymentToken,
          amountUnits: event.amount,
        });
        // Keyed on the RoyaltyPaid log (tx + log index), not on the token: a batched
        // transaction can carry several sales of one token (#2344). A replay is a no-op.
        await recordRoyaltyPayment({
          tokenId: BigInt(event.tokenId),
          chainId: event.chainId,
          recipientAddress: event.recipientAddress,
          amount: event.amount,
          paymentToken: royaltyPayment.paymentToken,
          paymentAssetId: royaltyPayment.paymentAssetId,
          paymentAssetSymbol: royaltyPayment.paymentAssetSymbol,
          paymentAssetDecimals: royaltyPayment.paymentAssetDecimals,
          settlementAmount: royaltyPayment.settlementAmount,
          settlementAmountUnits: royaltyPayment.settlementAmountUnits,
          canonicalAmountUsd: royaltyPayment.canonicalAmountUsd,
          transactionHash: event.transactionHash,
          logIndex: event.logIndex,
          blockNumber: BigInt(event.blockNumber),
          paidAt: new Date(event.occurredAt),
        });

        this.logger.log(`Stored RoyaltyPayment: tokenId=${event.tokenId}, amount=${event.amount}`);

        // #2172: a sale of this transaction whose Sold log was handled first is
        // still pending; its split can be derived now.
        await this.finalizePendingSaleSplits({ transactionHash: event.transactionHash, limit: 10 });
      } catch (error) {
        this.logger.error(`Failed to process RoyaltyPaid: ${error}`);
      }
    });

    // Handle Cancelled events
    this.eventBus.subscribe("contract.listing_cancelled", async (event: ContractListingCancelledEvent) => {
      this.logger.log(`Processing ListingCancelled: listingId=${event.listingId}, tx=${event.transactionHash}`);

      try {
        await prisma.stemListing.updateMany({
          where: {
            listingId: BigInt(event.listingId),
            chainId: event.chainId,
          },
          data: {
            status: "cancelled",
            cancelledAt: new Date(event.occurredAt),
          },
        });

        this.logger.log(`Cancelled listing: listingId=${event.listingId}`);
      } catch (error) {
        this.logger.error(`Failed to process ListingCancelled: ${error}`);
      }
    });

    // ============ Content Protection Event Handlers ============

    // Handle ContentAttested events
    this.eventBus.subscribe("contract.content_attested", async (event: ContractContentAttestedEvent) => {
      this.logger.log(`Processing ContentAttested: tokenId=${event.tokenId}, tx=${event.transactionHash}`);

      try {
        await prisma.contentAttestation.upsert({
          where: {
            tokenId_chainId: {
              tokenId: event.tokenId.toString(),
              chainId: event.chainId,
            },
          },
          create: {
            tokenId: event.tokenId.toString(),
            chainId: event.chainId,
            attesterAddress: event.attesterAddress.toLowerCase(),
            contentHash: event.contentHash,
            fingerprintHash: event.fingerprintHash,
            metadataURI: event.metadataURI,
            transactionHash: event.transactionHash,
            blockNumber: BigInt(event.blockNumber),
            attestedAt: new Date(event.occurredAt),
          },
          update: {},
        });

        this.logger.log(`Stored ContentAttestation: tokenId=${event.tokenId}`);
      } catch (error) {
        this.logger.error(`Failed to process ContentAttested: ${error}`);
      }
    });

    // Handle StakeDeposited events
    this.eventBus.subscribe("contract.stake_deposited", async (event: ContractStakeDepositedEvent) => {
      this.logger.log(`Processing StakeDeposited: tokenId=${event.tokenId}, amount=${event.amount}, tx=${event.transactionHash}`);

      try {
        const stakePayment = decoratePaymentAmount({
          chainId: event.chainId,
          paymentToken: event.paymentToken,
          amountUnits: event.amount,
        });
        await prisma.contentProtectionStake.upsert({
          where: {
            tokenId_chainId: {
              tokenId: event.tokenId.toString(),
              chainId: event.chainId,
            },
          },
          create: {
            tokenId: event.tokenId.toString(),
            chainId: event.chainId,
            stakerAddress: event.stakerAddress.toLowerCase(),
            amount: event.amount,
            paymentToken: stakePayment.paymentToken,
            paymentAssetId: stakePayment.paymentAssetId,
            paymentAssetSymbol: stakePayment.paymentAssetSymbol,
            paymentAssetDecimals: stakePayment.paymentAssetDecimals,
            settlementAmount: stakePayment.settlementAmount,
            settlementAmountUnits: stakePayment.settlementAmountUnits,
            canonicalAmountUsd: stakePayment.canonicalAmountUsd,
            active: true,
            depositedAt: new Date(event.occurredAt),
            transactionHash: event.transactionHash,
            blockNumber: BigInt(event.blockNumber),
          },
          update: {
            amount: event.amount,
            paymentToken: stakePayment.paymentToken,
            paymentAssetId: stakePayment.paymentAssetId,
            paymentAssetSymbol: stakePayment.paymentAssetSymbol,
            paymentAssetDecimals: stakePayment.paymentAssetDecimals,
            settlementAmount: stakePayment.settlementAmount,
            settlementAmountUnits: stakePayment.settlementAmountUnits,
            canonicalAmountUsd: stakePayment.canonicalAmountUsd,
            active: true,
            stakerAddress: event.stakerAddress.toLowerCase(),
          },
        });

        this.logger.log(`Stored ContentProtectionStake: tokenId=${event.tokenId}, amount=${event.amount}`);
      } catch (error) {
        this.logger.error(`Failed to process StakeDeposited: ${error}`);
      }
    });

    // Handle StakeSlashed events
    this.eventBus.subscribe("contract.stake_slashed", async (event: ContractStakeSlashedEvent) => {
      this.logger.log(`Processing StakeSlashed: tokenId=${event.tokenId}, tx=${event.transactionHash}`);

      try {
        await prisma.contentProtectionStake.updateMany({
          where: {
            tokenId: event.tokenId.toString(),
            chainId: event.chainId,
          },
          data: {
            active: false,
            slashedAt: new Date(event.occurredAt),
          },
        });

        this.logger.log(`Slashed stake: tokenId=${event.tokenId}`);
      } catch (error) {
        this.logger.error(`Failed to process StakeSlashed: ${error}`);
      }
    });

    // Handle StakeRefunded / StakeRefundClaimed (#1759): the owner refund and the
    // attester's own claim both end the stake and return it to the attester.
    this.eventBus.subscribe("contract.stake_refunded", async (event: ContractStakeRefundedEvent) => {
      this.logger.log(
        `Processing stake refund: tokenId=${event.tokenId}, selfClaimed=${event.selfClaimed}, tx=${event.transactionHash}`,
      );

      try {
        await prisma.contentProtectionStake.updateMany({
          where: {
            tokenId: event.tokenId.toString(),
            chainId: event.chainId,
            active: true,
          },
          data: {
            active: false,
            refundedAt: new Date(event.occurredAt),
          },
        });
      } catch (error) {
        this.logger.error(`Failed to process stake refund: ${error}`);
      }
    });

    // ============ Community Curation Phase 3 Events ============

    // Handle DisputeFiled → create/update dispute in DB
    this.eventBus.subscribe("contract.dispute_filed", async (event: any) => {
      this.logger.log(`Processing DisputeFiled: disputeId=${event.disputeId}, tokenId=${event.tokenId}`);
      try {
        const counterStakePayment = decoratePaymentAmount({
          chainId: event.chainId,
          paymentToken: event.paymentToken,
          amountUnits: event.counterStake || "0",
        });
        await prisma.dispute.upsert({
          where: { id: `dispute_${event.disputeId}_${event.chainId}` },
          create: {
            id: `dispute_${event.disputeId}_${event.chainId}`,
            disputeIdOnChain: event.disputeId,
            tokenId: event.tokenId,
            reporterAddr: event.reporterAddress?.toLowerCase(),
            creatorAddr: event.creatorAddress?.toLowerCase(),
            evidenceURI: event.evidenceURI || "",
            counterStake: event.counterStake || "0",
            counterStakeToken: counterStakePayment.paymentToken,
            counterStakeAssetId: counterStakePayment.paymentAssetId,
            counterStakeAssetSymbol: counterStakePayment.paymentAssetSymbol,
            counterStakeAssetDecimals: counterStakePayment.paymentAssetDecimals,
            counterStakeAmount: counterStakePayment.settlementAmount,
            counterStakeAmountUnits: counterStakePayment.settlementAmountUnits,
            counterStakeAmountUsd: counterStakePayment.canonicalAmountUsd,
            status: "FILED",
            chainId: event.chainId,
            transactionHash: event.transactionHash,
          },
          update: {
            status: "FILED",
            // ContentReported can arrive first, and it doesn't name the creator.
            creatorAddr: event.creatorAddress?.toLowerCase(),
            counterStakeToken: counterStakePayment.paymentToken,
            counterStakeAssetId: counterStakePayment.paymentAssetId,
            counterStakeAssetSymbol: counterStakePayment.paymentAssetSymbol,
            counterStakeAssetDecimals: counterStakePayment.paymentAssetDecimals,
            counterStakeAmount: counterStakePayment.settlementAmount,
            counterStakeAmountUnits: counterStakePayment.settlementAmountUnits,
            counterStakeAmountUsd: counterStakePayment.canonicalAmountUsd,
            transactionHash: event.transactionHash,
          },
        });
        this.logger.log(`Stored DisputeFiled: disputeId=${event.disputeId}`);
      } catch (error) {
        this.logger.error(`Failed to process DisputeFiled: ${error}`);
      }
    });

    // Handle ContentReported → preserve the real counter-stake amount from CurationRewards
    this.eventBus.subscribe("contract.content_reported", async (event: any) => {
      this.logger.log(`Processing ContentReported: disputeId=${event.disputeId}, counterStake=${event.counterStake}`);
      try {
        const counterStakePayment = decoratePaymentAmount({
          chainId: event.chainId,
          paymentToken: event.paymentToken,
          amountUnits: event.counterStake || "0",
        });
        await prisma.dispute.upsert({
          where: { id: `dispute_${event.disputeId}_${event.chainId}` },
          create: {
            id: `dispute_${event.disputeId}_${event.chainId}`,
            disputeIdOnChain: event.disputeId,
            tokenId: event.tokenId,
            reporterAddr: event.reporterAddress?.toLowerCase(),
            creatorAddr: "",
            evidenceURI: event.evidenceURI || "",
            counterStake: event.counterStake || "0",
            counterStakeToken: counterStakePayment.paymentToken,
            counterStakeAssetId: counterStakePayment.paymentAssetId,
            counterStakeAssetSymbol: counterStakePayment.paymentAssetSymbol,
            counterStakeAssetDecimals: counterStakePayment.paymentAssetDecimals,
            counterStakeAmount: counterStakePayment.settlementAmount,
            counterStakeAmountUnits: counterStakePayment.settlementAmountUnits,
            counterStakeAmountUsd: counterStakePayment.canonicalAmountUsd,
            status: "FILED",
            chainId: event.chainId,
            transactionHash: event.transactionHash,
          },
          update: {
            reporterAddr: event.reporterAddress?.toLowerCase(),
            evidenceURI: event.evidenceURI || "",
            counterStake: event.counterStake || "0",
            counterStakeToken: counterStakePayment.paymentToken,
            counterStakeAssetId: counterStakePayment.paymentAssetId,
            counterStakeAssetSymbol: counterStakePayment.paymentAssetSymbol,
            counterStakeAssetDecimals: counterStakePayment.paymentAssetDecimals,
            counterStakeAmount: counterStakePayment.settlementAmount,
            counterStakeAmountUnits: counterStakePayment.settlementAmountUnits,
            counterStakeAmountUsd: counterStakePayment.canonicalAmountUsd,
            transactionHash: event.transactionHash,
          },
        });
        if (event.reporterAddress) {
          await this.curatorReputationService.noteReportFiled(event.reporterAddress);
        }
        this.logger.log(`Stored ContentReported: disputeId=${event.disputeId}`);
      } catch (error) {
        this.logger.error(`Failed to process ContentReported: ${error}`);
      }
    });

    // Handle DisputeResolved → update status/outcome, update reputation
    this.eventBus.subscribe("contract.dispute_resolved", async (event: any) => {
      this.logger.log(`Processing DisputeResolved: disputeId=${event.disputeId}, outcome=${event.outcome}`);
      try {
        const outcomeMap: Record<string, string> = { "1": "UPHELD", "2": "REJECTED", "3": "INCONCLUSIVE" };
        const outcome = outcomeMap[event.outcome] || "INCONCLUSIVE";

        await prisma.dispute.updateMany({
          where: { disputeIdOnChain: event.disputeId },
          data: {
            status: "RESOLVED",
            outcome,
            resolvedAt: new Date(),
          },
        });

        // Update curator reputation based on outcome
        const dispute = await prisma.dispute.findFirst({
          where: { disputeIdOnChain: event.disputeId },
        });

        if (dispute?.reporterAddr) {
          await this.curatorReputationService.recordDisputeOutcome(dispute.reporterAddr, outcome);
        }

        this.logger.log(`Resolved dispute ${event.disputeId}: ${outcome}`);
      } catch (error) {
        this.logger.error(`Failed to process DisputeResolved: ${error}`);
      }
    });

    // Handle DisputeAppealed → update dispute status
    this.eventBus.subscribe("contract.dispute_appealed", async (event: any) => {
      this.logger.log(`Processing DisputeAppealed: disputeId=${event.disputeId}`);
      try {
        await prisma.dispute.updateMany({
          where: { disputeIdOnChain: event.disputeId },
          data: {
            status: "APPEALED",
            outcome: null,
            resolvedAt: null,
          },
        });
        this.logger.log(`Appealed dispute ${event.disputeId}`);
      } catch (error) {
        this.logger.error(`Failed to process DisputeAppealed: ${error}`);
      }
    });

    this.eventBus.subscribe("contract.appeal_stake_deposited", async (event: any) => {
      this.logger.log(`Processing AppealStakeDeposited: disputeId=${event.disputeId}, amount=${event.appealStake}`);
      try {
        const appealStakePayment = decoratePaymentAmount({
          chainId: event.chainId,
          paymentToken: event.paymentToken,
          amountUnits: event.appealStake || "0",
        });
        await prisma.dispute.updateMany({
          where: { disputeIdOnChain: event.disputeId },
          data: {
            appealStakeToken: appealStakePayment.paymentToken,
            appealStakeAssetId: appealStakePayment.paymentAssetId,
            appealStakeAssetSymbol: appealStakePayment.paymentAssetSymbol,
            appealStakeAssetDecimals: appealStakePayment.paymentAssetDecimals,
            appealStakeAmount: appealStakePayment.settlementAmount,
            appealStakeAmountUnits: appealStakePayment.settlementAmountUnits,
            appealStakeAmountUsd: appealStakePayment.canonicalAmountUsd,
          },
        });
        this.logger.log(`Stored AppealStakeDeposited: disputeId=${event.disputeId}`);
      } catch (error) {
        this.logger.error(`Failed to process AppealStakeDeposited: ${error}`);
      }
    });

    // Handle BountyClaimed → update total bounties
    this.eventBus.subscribe("contract.bounty_claimed", async (event: any) => {
      this.logger.log(`Processing BountyClaimed: disputeId=${event.disputeId}, amount=${event.amount}`);
      try {
        if (event.reporterAddress) {
          await this.curatorReputationService.noteBountyClaimed(event.reporterAddress);
        }
        this.logger.log(`Updated bounties for ${event.reporterAddress}`);
      } catch (error) {
        this.logger.error(`Failed to process BountyClaimed: ${error}`);
      }
    });

    this.logger.log("Subscribed to contract events");
  }

  // ============ Query Methods ============

  async getListings(options: {
    status?: string;
    sellerAddress?: string;
    chainId?: number;
    stemId?: string;
    artistId?: string;
    releaseId?: string;
    genre?: string;
    search?: string;
    sortBy?: string;
    minPrice?: string;
    maxPrice?: string;
    excludeSellerAddress?: string;
    /** Only stems of this source (#1976): official (lossless) or separated (AI). */
    source?: StemSourceValue;
    limit?: number;
    offset?: number;
  }) {
    const { status, sellerAddress, chainId, stemId, artistId, releaseId, genre, search, sortBy, minPrice, maxPrice, excludeSellerAddress, source, limit = 20, offset = 0 } = options;

    // Build stem relation filter for artist/release/genre/search
    const stemFilter: any = {};
    const trackFilter: any = {};
    const releaseFilter: any = {};

    if (stemId) stemFilter.id = stemId;
    if (source) stemFilter.source = source;
    if (artistId) releaseFilter.artistId = artistId;
    if (releaseId) releaseFilter.id = releaseId;
    if (genre) releaseFilter.genre = { contains: genre, mode: "insensitive" as const };

    if (Object.keys(releaseFilter).length > 0) {
      trackFilter.release = releaseFilter;
    }
    if (Object.keys(trackFilter).length > 0) {
      stemFilter.track = trackFilter;
    }

    // Build search filter (OR across stem title, track title, artist name)
    const searchConditions: any[] = [];
    if (search) {
      searchConditions.push(
        { stem: { title: { contains: search, mode: "insensitive" as const } } },
        { stem: { track: { title: { contains: search, mode: "insensitive" as const } } } },
        { stem: { track: { release: { primaryArtist: { contains: search, mode: "insensitive" as const } } } } },
      );
    }

    const listings = await prisma.stemListing.findMany({
      where: {
        // Safety: always exclude sold-out and expired listings regardless of status field
        amount: { gt: 0 },
        expiresAt: { gt: new Date() },
        // Public listings are what can be bought: active ones unless a status
        // is asked for.
        status: status || "active",
        ...(sellerAddress && { sellerAddress }),
        ...(excludeSellerAddress && { NOT: { sellerAddress: excludeSellerAddress } }),
        ...(chainId && { chainId }),
        ...(minPrice && { pricePerUnit: { gte: minPrice } }),
        ...(maxPrice && { pricePerUnit: { lte: maxPrice } }),
        ...(Object.keys(stemFilter).length > 0 ? { stem: stemFilter } : {}),
        ...(searchConditions.length > 0 ? { OR: searchConditions } : {}),
        // ADR-BM-5 amendment (2026-12-05): fully AI-generated music is never
        // sold, so listings minted before the rule are not offered either.
        // A listing with no linked stem yet is kept, as before.
        AND: [{
          OR: [
            { stemId: null },
            { stem: { track: { aiDisclosureLevel: { not: "ALL" } } } },
          ],
        },
        // A refused listing (a by-request tier, #3133, or a track Resonate
        // never offers) is not returned, whatever status is asked for.
        { status: { not: REFUSED_LISTING_STATUS } }],
      },
      select: {
        id: true,
        listingId: true,
        tokenId: true,
        chainId: true,
        contractAddress: true,
        sellerAddress: true,
        pricePerUnit: true,
        amount: true,
        paymentToken: true,
        licenseType: true,
        status: true,
        expiresAt: true,
        listedAt: true,
        transactionHash: true,
        blockNumber: true,
        stem: {
          select: {
            id: true,
            type: true,
            title: true,
            uri: true,
            artworkUrl: true,
            durationSeconds: true,
            source: true,
            separationModel: true,
            mimeType: true,
            nftMint: {
              select: { royaltyBps: true },
            },
            track: {
              include: {
                release: true
              }
            }
          }
        },
        purchases: true,
      },
      orderBy: { listedAt: "desc" },
      // We don't take/skip yet because we need to deduplicate in-memory
    });

    const hydratedListings = await this.hydrateListingsFromIntents(listings);

    // Deduplicate: Keep only the latest listing for each (tokenId, sellerAddress, chainId, licenseType)
    // Since we ordered by listedAt desc, the first one we encounter is the most recent
    const dedupedMap = new Map<string, typeof hydratedListings[number]>();
    for (const l of hydratedListings) {
      const key = `${l.chainId}-${l.tokenId}-${l.sellerAddress.toLowerCase()}-${l.licenseType}`;
      if (!dedupedMap.has(key)) {
        dedupedMap.set(key, l);
      }
    }

    const allDeduped = Array.from(dedupedMap.values());

    const isE2eFixtureListing = (listing: typeof allDeduped[number]) => {
      const stemId = listing.stem?.id ?? "";
      const trackId = listing.stem?.track?.id ?? "";
      const releaseId = listing.stem?.track?.release?.id ?? "";
      return stemId.startsWith("e2e-") || trackId.startsWith("e2e-") || releaseId.startsWith("e2e-");
    };

    const hasRealListings = allDeduped.some((listing) => !isE2eFixtureListing(listing));
    const withoutFixturePollution = hasRealListings
      ? allDeduped.filter((listing) => !isE2eFixtureListing(listing))
      : allDeduped;

    // Filter out orphan listings (no linked stem) — these have no useful metadata
    const withStems = withoutFixturePollution.filter(l => l.stem !== null);

    // Apply sorting after deduplication
    const sorted = this.sortListings(withStems, sortBy);

    // Apply pagination manually after deduplication + sorting
    return sorted.slice(offset, offset + limit);
  }

  async reconcileListingLifecycle(now = new Date()) {
    const expiringSoonAt = new Date(now.getTime() + LISTING_EXPIRING_SOON_WINDOW_MS);
    const [expiredListings, expiringSoonListings] = await Promise.all([
      prisma.stemListing.findMany({
        where: {
          status: "active",
          amount: { gt: 0 },
          expiresAt: { lte: now },
        },
        select: {
          id: true,
          listingId: true,
          sellerAddress: true,
          expiresAt: true,
          stem: {
            select: {
              title: true,
              type: true,
              track: {
                select: {
                  title: true,
                },
              },
            },
          },
        },
      }),
      prisma.stemListing.findMany({
        where: {
          status: "active",
          amount: { gt: 0 },
          expiresAt: {
            gt: now,
            lte: expiringSoonAt,
          },
        },
        select: {
          id: true,
          listingId: true,
          sellerAddress: true,
          expiresAt: true,
          stem: {
            select: {
              title: true,
              type: true,
              track: {
                select: {
                  title: true,
                },
              },
            },
          },
        },
      }),
    ]);

    if (expiredListings.length > 0) {
      await prisma.stemListing.updateMany({
        where: { id: { in: expiredListings.map((listing) => listing.id) } },
        data: { status: "expired" },
      });
    }

    if (this.notificationService) {
      await Promise.all([
        ...expiredListings.map((listing) =>
          this.notificationService!.createListingLifecycleNotification({
            walletAddress: listing.sellerAddress.toLowerCase(),
            type: "listing_expired",
            title: "Listing expired",
            message: `${this.getListingNotificationLabel(listing)} expired on ${listing.expiresAt.toLocaleDateString()}. You can relist it from your listing manager.`,
            stemListingId: listing.id,
          }),
        ),
        ...expiringSoonListings.map((listing) =>
          this.notificationService!.createListingLifecycleNotification({
            walletAddress: listing.sellerAddress.toLowerCase(),
            type: "listing_expiring_soon",
            title: "Listing ending soon",
            message: `${this.getListingNotificationLabel(listing)} expires on ${listing.expiresAt.toLocaleDateString()}.`,
            stemListingId: listing.id,
          }),
        ),
      ]);
    }

    return {
      expired: expiredListings.length,
      expiringSoon: expiringSoonListings.length,
    };
  }

  private getListingNotificationLabel(listing: {
    listingId: bigint;
    stem?: {
      title: string | null;
      type: string;
      track?: { title: string } | null;
    } | null;
  }) {
    const stemTitle = listing.stem?.title?.trim();
    const trackTitle = listing.stem?.track?.title?.trim();
    if (stemTitle) return stemTitle;
    if (trackTitle && listing.stem?.type) return `${trackTitle} ${listing.stem.type} stem`;
    return `Listing #${listing.listingId.toString()}`;
  }

  async getOwnerListings(options: {
    sellerAddress: string;
    chainId?: number;
    lifecycle?: ListingLifecycleStatus | "all";
    search?: string;
    sortBy?: string;
    limit?: number;
    offset?: number;
  }) {
    const {
      sellerAddress,
      chainId,
      lifecycle = "all",
      search,
      sortBy,
      limit = 50,
      offset = 0,
    } = options;
    const now = new Date();

    await this.reconcileListingLifecycle(now);

    const searchConditions: Prisma.StemListingWhereInput[] = [];
    if (search) {
      searchConditions.push(
        { stem: { title: { contains: search, mode: "insensitive" } } },
        { stem: { track: { title: { contains: search, mode: "insensitive" } } } },
        { stem: { track: { release: { primaryArtist: { contains: search, mode: "insensitive" } } } } },
      );
    }

    const listings = await prisma.stemListing.findMany({
      where: {
        sellerAddress: sellerAddress.toLowerCase(),
        ...(chainId ? { chainId } : {}),
        ...(searchConditions.length > 0 ? { OR: searchConditions } : {}),
      },
      select: {
        id: true,
        listingId: true,
        tokenId: true,
        chainId: true,
        contractAddress: true,
        sellerAddress: true,
        pricePerUnit: true,
        amount: true,
        paymentToken: true,
        licenseType: true,
        status: true,
        expiresAt: true,
        listedAt: true,
        soldAt: true,
        cancelledAt: true,
        transactionHash: true,
        blockNumber: true,
        stem: {
          select: {
            id: true,
            type: true,
            title: true,
            uri: true,
            artworkUrl: true,
            durationSeconds: true,
            source: true,
            separationModel: true,
            mimeType: true,
            nftMint: {
              select: { royaltyBps: true, creatorAddress: true },
            },
            track: {
              include: {
                release: true,
              },
            },
          },
        },
        purchases: true,
      },
      orderBy: { listedAt: "desc" },
    });

    const hydratedListings = await this.hydrateListingsFromIntents(listings);
    const withLifecycle = hydratedListings.map((listing) => ({
      ...listing,
      lifecycleStatus: deriveListingLifecycleStatus(listing, now),
    }));
    const filtered = lifecycle === "all"
      ? withLifecycle
      : withLifecycle.filter((listing) => listing.lifecycleStatus === lifecycle);
    const sorted = this.sortOwnerListings(filtered, sortBy);

    return sorted.slice(offset, offset + limit);
  }

  private sortOwnerListings<T extends { lifecycleStatus: ListingLifecycleStatus; expiresAt: Date; listedAt: Date; pricePerUnit: string }>(
    listings: T[],
    sortBy?: string,
  ): T[] {
    switch (sortBy) {
      case "expiry_asc":
        return [...listings].sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime());
      case "price_asc":
      case "price_desc":
      case "ending_soon":
        return this.sortListings(listings, sortBy);
      case "status":
        return [...listings].sort((a, b) => a.lifecycleStatus.localeCompare(b.lifecycleStatus));
      case "newest":
      default:
        return listings;
    }
  }

  private async hydrateListingsFromIntents<T extends {
    id: string;
    listingId: bigint;
    transactionHash: string;
    tokenId: bigint;
    licenseType: LicenseType;
    sellerAddress: string;
    paymentToken: string;
  }>(listings: T[]): Promise<T[]> {
    const nativeListings = listings.filter((listing) =>
      listing.paymentToken.toLowerCase() === ZERO_PAYMENT_TOKEN,
    );
    if (nativeListings.length === 0) return listings;

    const intents = await prisma.stemListingIntent.findMany({
      where: {
        OR: nativeListings.map((listing) => ({
          transactionHash: listing.transactionHash,
          tokenId: listing.tokenId,
        })),
      },
      select: {
        transactionHash: true,
        tokenId: true,
        licenseType: true,
        listingId: true,
        sellerAddress: true,
        paymentToken: true,
      },
    });
    if (intents.length === 0) return listings;

    // The Listed event carries no payment token, so the indexer stamps the
    // zero address; the seller's intent supplies the real payment asset. Only
    // the asset is backfilled — price and amount stay the on-chain values,
    // which are already denominated in that asset's units.
    // #2041: one transaction can carry several tiers of the same token, so an
    // intent is matched per listing — only the on-chain seller's intents, by
    // listingId first, then by the tier the listing was indexed under, then
    // the sole intent of a legacy single-tier notify.
    const intentsByToken = new Map<string, typeof intents>();
    for (const intent of intents) {
      if (intent.tokenId === null) continue;
      const key = `${intent.transactionHash}:${intent.tokenId.toString()}`;
      const group = intentsByToken.get(key);
      if (group) group.push(intent);
      else intentsByToken.set(key, [intent]);
    }
    const intentForListing = (listing: T) => {
      const group = intentsForSeller(
        intentsByToken.get(`${listing.transactionHash}:${listing.tokenId.toString()}`) ?? [],
        listing.sellerAddress,
      ).applicable;
      return (
        group.find((intent) => intent.listingId === listing.listingId) ??
        group.find((intent) =>
          intent.licenseType === listing.licenseType &&
          (intent.listingId === null || intent.listingId === listing.listingId)) ??
        (group.length === 1 && group[0].listingId === null ? group[0] : undefined)
      );
    };
    const updates: Promise<unknown>[] = [];

    const hydrated = listings.map((listing) => {
      if (listing.paymentToken.toLowerCase() !== ZERO_PAYMENT_TOKEN) return listing;
      const intent = intentForListing(listing);
      if (!intent?.paymentToken || intent.paymentToken.toLowerCase() === ZERO_PAYMENT_TOKEN) return listing;

      const data = { paymentToken: intent.paymentToken };
      updates.push(
        prisma.stemListing.update({
          where: { id: listing.id },
          data,
        }).catch((error) => {
          this.logger.warn(`Failed to hydrate listing payment token from intent: ${error}`);
        }),
      );

      return {
        ...listing,
        ...data,
      };
    });

    if (updates.length > 0) {
      await Promise.all(updates);
    }

    return hydrated;
  }

  /**
   * Sort listings by the given strategy.
   * Price comparison treats the string value as wei (numeric sort).
   */
  private sortListings<T extends { pricePerUnit: string; expiresAt: Date; listedAt: Date }>(listings: T[], sortBy?: string): T[] {
    switch (sortBy) {
      case 'price_asc':
        return [...listings].sort((a, b) => {
          try { return Number(BigInt(a.pricePerUnit) - BigInt(b.pricePerUnit)); } catch { return 0; }
        });
      case 'price_desc':
        return [...listings].sort((a, b) => {
          try { return Number(BigInt(b.pricePerUnit) - BigInt(a.pricePerUnit)); } catch { return 0; }
        });
      case 'ending_soon':
        return [...listings].sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime());
      case 'newest':
      default:
        // Already ordered by listedAt desc from the DB query
        return listings;
    }
  }

  async getListingById(listingId: bigint, chainId: number) {
    return prisma.stemListing.findFirst({
      where: { listingId, chainId },
      include: {
        stem: {
          include: {
            nftMint: true,
            track: {
              include: { release: true }
            }
          },
        },
        purchases: true,
      },
    });
  }

  async getStemNftData(tokenId: bigint, chainId: number) {
    return prisma.stemNftMint.findFirst({
      where: { tokenId, chainId },
      include: {
        stem: {
          include: { track: { include: { release: true } } },
        },
      },
    });
  }

  async getRoyaltyPayments(options: {
    recipientAddress?: string;
    tokenId?: bigint;
    chainId?: number;
    limit?: number;
    offset?: number;
  }) {
    const { recipientAddress, tokenId, chainId, limit = 20, offset = 0 } = options;

    return prisma.royaltyPayment.findMany({
      where: {
        ...(recipientAddress && { recipientAddress }),
        ...(tokenId && chainId && { tokenId, chainId }),
      },
      orderBy: { paidAt: "desc" },
      take: limit,
      skip: offset,
    });
  }

  private async findPaymentTokenForTokenId(tokenId: string, chainId: number) {
    const listing = await prisma.stemListing.findFirst({
      where: {
        tokenId: BigInt(tokenId),
        chainId,
      },
      orderBy: { listedAt: "desc" },
      select: { paymentToken: true },
    });

    return listing?.paymentToken ?? ZERO_PAYMENT_TOKEN;
  }

  async getArtistEarnings(artistAddress: string) {
    // Sum all royalty payments for this artist
    const payments = await prisma.royaltyPayment.findMany({
      where: { recipientAddress: artistAddress.toLowerCase() },
    });

    const totalWei = payments.reduce((sum, p) => sum + BigInt(p.amount), 0n);
    const assetMap = new Map<string, {
      paymentToken: string;
      paymentAssetId: string | null;
      symbol: string;
      decimals: number;
      amountUnits: bigint;
      canonicalAmountUsd: number;
      count: number;
    }>();
    for (const payment of payments) {
      const paymentToken = payment.paymentToken ?? ZERO_PAYMENT_TOKEN;
      const stats = assetMap.get(paymentToken) ?? {
        paymentToken,
        paymentAssetId: payment.paymentAssetId,
        symbol: payment.paymentAssetSymbol,
        decimals: payment.paymentAssetDecimals,
        amountUnits: 0n,
        canonicalAmountUsd: 0,
        count: 0,
      };
      stats.amountUnits += BigInt(payment.settlementAmountUnits ?? payment.amount);
      stats.canonicalAmountUsd += Number(payment.canonicalAmountUsd ?? 0);
      stats.count += 1;
      assetMap.set(paymentToken, stats);
    }
    const count = payments.length;

    return {
      totalWei: totalWei.toString(),
      totalCanonicalUsd: [...assetMap.values()].reduce((sum, asset) => sum + asset.canonicalAmountUsd, 0),
      totalPayments: count,
      assets: [...assetMap.values()].map((asset) => ({
        paymentToken: asset.paymentToken,
        paymentAssetId: asset.paymentAssetId,
        symbol: asset.symbol,
        decimals: asset.decimals,
        amountUnits: asset.amountUnits.toString(),
        canonicalAmountUsd: asset.canonicalAmountUsd,
        count: asset.count,
      })),
      payments: payments.slice(0, 10), // Last 10
    };
  }

  async getStemData(stemId: string) {
    return prisma.stem.findUnique({
      where: { id: stemId },
      include: {
        track: {
          include: { release: true },
        },
        nftMint: true,
      },
    });
  }

  /**
   * The addresses an authenticated caller may act as (#2139): the wallet-auth
   * userId when it is an address (it is the lowercased smart-account address),
   * plus the address and ownerAddress of the caller's own Wallet row. All
   * lowercased. Never includes another user's addresses.
   */
  async getCallerWalletAddresses(userId: string): Promise<Set<string>> {
    const addresses = new Set<string>();
    if (/^0x[0-9a-fA-F]{40}$/.test(userId)) {
      addresses.add(userId.toLowerCase());
    }
    const wallet = await prisma.wallet.findUnique({
      where: { userId },
      select: { address: true, ownerAddress: true },
    });
    if (wallet?.address) addresses.add(wallet.address.toLowerCase());
    if (wallet?.ownerAddress) addresses.add(wallet.ownerAddress.toLowerCase());
    return addresses;
  }

  /**
   * Get all stems owned by a wallet address (via purchases).
   * Also checks purchases made by the user's linked smart account
   * (agent purchases go through the Kernel AA wallet, not the EOA).
   */
  async getStemsByOwner(walletAddress: string, options: { deliveryUserId?: string } = {}) {
    this.logger.log(`Fetching collection for wallet: ${walletAddress}`);

    // Collect all addresses linked to this wallet (EOA + smart account)
    const addresses = new Set<string>([walletAddress.toLowerCase()]);

    // Check if this address has a linked smart account (or is a smart account with an owner)
    const wallets = await prisma.wallet.findMany({
      where: {
        OR: [
          { address: { equals: walletAddress, mode: "insensitive" } },
          { ownerAddress: { equals: walletAddress, mode: "insensitive" } },
        ],
      },
      select: { address: true, ownerAddress: true },
    });

    for (const w of wallets) {
      if (w.address) addresses.add(w.address.toLowerCase());
      if (w.ownerAddress) addresses.add(w.ownerAddress.toLowerCase());
    }

    // Also resolve buyer addresses from agent purchases (the Kernel smart
    // account address used on-chain differs from both the EOA and the Wallet
    // address). We join AgentTransaction (userId) → StemPurchase (txHash)
    // to discover the actual on-chain buyer address.
    const agentTxs = await prisma.agentTransaction.findMany({
      where: { userId: walletAddress.toLowerCase(), status: "confirmed", txHash: { not: null } },
      select: { txHash: true },
    });
    if (agentTxs.length > 0) {
      const txHashes = agentTxs.map(t => t.txHash!);
      const agentPurchases = await prisma.stemPurchase.findMany({
        where: { transactionHash: { in: txHashes } },
        select: { buyerAddress: true },
      });
      for (const p of agentPurchases) {
        addresses.add(p.buyerAddress.toLowerCase());
      }
    }

    const allAddresses = Array.from(addresses);
    this.logger.debug(`Querying purchases for addresses: ${allAddresses.join(", ")}`);

    const purchases = await prisma.stemPurchase.findMany({
      where: { buyerAddress: { in: allAddresses } },
      include: {
        listing: {
          include: {
            stem: {
              select: {
                id: true,
                trackId: true,
                type: true,
                uri: true,
                ipnftId: true,
                checksum: true,
                artist: true,
                artworkUrl: true,
                title: true,
                mimeType: true,
                source: true,
                separationModel: true,
                durationSeconds: true,
                encryptionMetadata: true,
                isEncrypted: true,
                storageProvider: true,
                track: {
                  include: { release: true },
                },
                nftMint: true,
              },
            },
          },
        },
      },
      orderBy: { purchasedAt: "desc" },
    });

    // 2. Fetch all active listings where this user is the seller
    const activeListings = await prisma.stemListing.findMany({
      where: {
        sellerAddress: { in: allAddresses },
        status: "active",
      },
      include: {
        stem: {
          include: {
            track: { include: { release: true } },
            nftMint: true,
          },
        },
      },
    });

    // Every license the holder bought per stem: a buyer can hold a stem under
    // several tiers (personal first, remix later), and Library › Stems shows
    // the best one (#2042).
    const licensesByStem = new Map<string, string[]>();
    // Stems with at least one purchase that carries the file (#3134): a
    // separated part licensed after the rule has none.
    const stemsWithFile = new Set<string>();
    for (const purchase of purchases) {
      const stem = purchase.listing?.stem;
      if (!stem) continue;
      const licenses = licensesByStem.get(stem.id) ?? [];
      licenses.push(purchase.licenseType);
      licensesByStem.set(stem.id, licenses);
      if (purchase.deliversFile) stemsWithFile.add(stem.id);
    }

    // #1776: whether each purchased stem is delivered or held until the end of
    // the withdrawal period. Computed only for the holder themselves (support
    // reads of another wallet carry no delivery state).
    const deliveryByStem = new Map<
      string,
      { state: "released" } | { state: "held"; availableAt: string }
    >();
    if (options.deliveryUserId) {
      const withStem = purchases.filter((purchase) => purchase.listing?.stem);
      const decisions = await evaluatePurchaseDeliveries(
        options.deliveryUserId,
        withStem.map((purchase) => ({
          surface: "stem_purchase" as const,
          subjectId: purchase.listing.stem!.id,
          purchasedAt: purchase.purchasedAt,
          refs: [purchase.transactionHash],
        })),
      );
      withStem.forEach((purchase, index) => {
        const stemId = purchase.listing.stem!.id;
        const decision = decisions[index];
        const current = deliveryByStem.get(stemId);
        if (decision.state === "released") {
          deliveryByStem.set(stemId, { state: "released" });
        } else if (!current) {
          deliveryByStem.set(stemId, { state: "held", availableAt: decision.availableAt.toISOString() });
        } else if (current.state === "held" && decision.availableAt.toISOString() < current.availableAt) {
          deliveryByStem.set(stemId, { state: "held", availableAt: decision.availableAt.toISOString() });
        }
      });
    }

    // Deduplicate stems
    const stemMap = new Map<string, any>();

    // Add purchased stems (they might or might not be listed now)
    for (const purchase of purchases) {
      const stem = purchase.listing?.stem;
      if (stem && !stemMap.has(stem.id)) {
        stemMap.set(stem.id, {
          ...stem,
          delivery: deliveryByStem.get(stem.id) ?? null,
          purchasedAt: purchase.purchasedAt,
          tokenId: purchase.listing.tokenId,
          chainId: purchase.listing.chainId,
          holding: "purchased" as const,
          deliversFile: stemsWithFile.has(stem.id),
          licenseType: bestStandardLicenseTier(licensesByStem.get(stem.id) ?? []),
          // We'll fill activeListingId later
        });
      }
    }

    // Add/Update with active listings
    // If a stem is in activeListings, it means the user currently owns it (and has it for sale)
    for (const listing of activeListings) {
      const stem = listing.stem;
      if (stem) {
        if (!stemMap.has(stem.id)) {
          // This might be a stem they minted but didn't "buy"
          stemMap.set(stem.id, {
            ...stem,
            tokenId: listing.tokenId,
            chainId: listing.chainId,
            activeListingId: listing.listingId.toString(),
            // Listed but not bought by this wallet: no purchased license.
            holding: "listed" as const,
            licenseType: null,
          });
        } else {
          // Update existing entry from purchase with the active listing info
          const entry = stemMap.get(stem.id);
          entry.activeListingId = listing.listingId.toString();
        }
      }
    }

    return Array.from(stemMap.values());
  }

  // ============ Content Protection Query Methods ============

  async getStakesByOwner(ownerAddress: string) {
    const stakes = await prisma.contentProtectionStake.findMany({
      where: { stakerAddress: ownerAddress.toLowerCase() },
      orderBy: { depositedAt: "desc" },
    });

    // Enrich with release title from attestation metadataURI
    const tokenIds = stakes.map(s => s.tokenId);
    const attestations = await prisma.contentAttestation.findMany({
      where: { tokenId: { in: tokenIds } },
      select: { tokenId: true, metadataURI: true },
    });
    const uriMap = new Map(attestations.map(a => [a.tokenId, a.metadataURI]));

    return stakes.map(s => {
      const uri = uriMap.get(s.tokenId) || "";
      // metadataURI format: "resonate://release/my-slug" → "My Slug"
      const slug = uri.replace(/^resonate:\/\/release\//, "");
      const releaseTitle = slug
        ? slug.split("-").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ")
        : undefined;
      return { ...s, releaseTitle };
    });
  }

  /**
   * Live self-claim state for active stakes (#1759), keyed by `chainId:tokenId`.
   * Inactive stakes and unreadable chains/contracts (including a proxy that is
   * not yet on the V7 implementation) map to the unknown state, which the
   * wallet renders as "not claimable" rather than guessing.
   */
  async getStakeClaimStates(
    stakes: Array<{ tokenId: string; chainId: number; active: boolean }>,
  ): Promise<Map<string, StakeClaimView>> {
    const states = new Map<string, StakeClaimView>();

    await Promise.all(
      stakes.map(async (stake) => {
        const key = `${stake.chainId}:${stake.tokenId}`;
        if (!stake.active) {
          states.set(key, UNKNOWN_STAKE_CLAIM_STATE);
          return;
        }
        const address = CONTENT_PROTECTION_ADDRESSES[stake.chainId];
        const chainConfig = CHAIN_CONFIGS[stake.chainId];
        if (!address || address === "0x0000000000000000000000000000000000000000" || !chainConfig) {
          states.set(key, UNKNOWN_STAKE_CLAIM_STATE);
          return;
        }
        try {
          const client = createPublicClient({ chain: chainConfig.chain, transport: http(chainConfig.rpcUrl) });
          const tuple = await client.readContract({
            address,
            abi: CONTENT_PROTECTION_ABI,
            functionName: "getStakeClaimState",
            args: [BigInt(stake.tokenId)],
          });
          states.set(key, toStakeClaimView(tuple as readonly [bigint, bigint, boolean, boolean]));
        } catch (error) {
          this.logger.warn(`Could not read stake claim state for ${key}: ${error}`);
          states.set(key, UNKNOWN_STAKE_CLAIM_STATE);
        }
      }),
    );

    return states;
  }

  async getContentProtectionByRelease(releaseId: string) {
    // Look up the release's artist to get the trust tier
    const release = await prisma.release.findUnique({
      where: { id: releaseId },
      include: {
        artist: {
          include: { creatorTrust: true },
        },
      },
    });

    if (!release) return null;

    const trust = await this.trustService.getStakeRequirement(release.artist.id);
    const tier = trust.tier;
    const stakeAmountWei = trust.stakeAmountWei;
    const escrowDays = trust.escrowDays;
    const chainId = Number(
      process.env.AA_CHAIN_ID || process.env.CHAIN_ID || process.env.INDEXER_CHAIN_ID || "11155111",
    );
    const attesterCandidates = Array.from(
      new Set(
        [
          release.artist.userId?.toLowerCase(),
          release.artist.payoutAddress?.toLowerCase(),
        ].filter((address): address is string => Boolean(address)),
      ),
    );
    const creatorWalletAddress = release.artist.userId?.toLowerCase() || null;
    const releaseMetadataUris = getReleaseMetadataUriCandidates(release.title);
    const releaseMetadataUri = releaseMetadataUris[0];

    const attestation = attesterCandidates.length > 0
      ? await prisma.contentAttestation.findFirst({
          where: {
            chainId,
            attesterAddress: { in: attesterCandidates },
            metadataURI: { in: releaseMetadataUris },
          },
          orderBy: { attestedAt: "desc" },
        })
      : null;

    let stake = attestation
      ? await prisma.contentProtectionStake.findFirst({
          where: {
            chainId,
            tokenId: attestation.tokenId,
          },
          orderBy: { depositedAt: "desc" },
        })
      : null;

    let currentAttestation = attestation;
    const contentProtectionAddress = CONTENT_PROTECTION_ADDRESSES[chainId];
    const chainConfig = CHAIN_CONFIGS[chainId];

    if (
      currentAttestation?.tokenId &&
      chainConfig &&
      contentProtectionAddress &&
      contentProtectionAddress !== "0x0000000000000000000000000000000000000000"
    ) {
      try {
        const client = createPublicClient({
          chain: chainConfig.chain,
          transport: http(chainConfig.rpcUrl),
        });

        const onChainAttestation = await client.readContract({
          address: contentProtectionAddress,
          abi: CONTENT_PROTECTION_ABI,
          functionName: "attestations",
          args: [BigInt(currentAttestation.tokenId)],
        });

        const onChainValid = Boolean(onChainAttestation[5]);
        const onChainMetadataUri = onChainAttestation[2];
        const onChainAttester = String(onChainAttestation[3]).toLowerCase();

        if (
          !onChainValid ||
          !releaseMetadataUris.includes(onChainMetadataUri) ||
          !attesterCandidates.includes(onChainAttester)
        ) {
          currentAttestation = null;
          stake = null;
        } else if (stake) {
          const onChainStake = await client.readContract({
            address: contentProtectionAddress,
            abi: CONTENT_PROTECTION_ABI,
            functionName: "stakes",
            args: [BigInt(stake.tokenId)],
          });

          if (!Boolean(onChainStake[2])) {
            stake = null;
          }
        }
      } catch (error) {
        this.logger.warn(`Failed to validate content protection release state on-chain: ${error}`);
      }
    }

    const latestRightsUpgradeRequest = await prisma.releaseRightsUpgradeRequest.findFirst({
      where: { releaseId },
      orderBy: { createdAt: "desc" },
    });

    const verification = deriveReleaseVerificationStates({
      attested: !!currentAttestation,
      rightsRoute: release.rightsRoute,
      rightsUpgradeRequestStatus: latestRightsUpgradeRequest?.status || null,
    });
    const curatorProfile = creatorWalletAddress
      ? await this.curatorReputationService.getProfile(creatorWalletAddress)
      : null;
    const creatorVerification = deriveCreatorVerificationStates({
      economicTier: tier,
      // The profile has already checked expiry and the provider.
      humanVerificationStatus: curatorProfile?.humanVerification.verified ? "verified" : "unverified",
      humanVerifiedAt: curatorProfile?.humanVerification.verifiedAt
        ? new Date(curatorProfile.humanVerification.verifiedAt)
        : null,
    });

    return {
      tokenId: currentAttestation?.tokenId || null,
      staked: !!stake,
      attested: !!currentAttestation,
      // `stakeAmount` is in base units of `stakeAssetSymbol` / `stakeAssetDecimals`.
      // A recorded stake carries its own payment asset (usually a stablecoin with
      // 6 decimals). Without one, the amount is the native-ETH policy requirement
      // (18 decimals), so the pair never mixes units.
      stakeAmount: stake?.amount || stakeAmountWei,
      stakeAssetSymbol: stake ? stake.paymentAssetSymbol : "ETH",
      stakeAssetDecimals: stake ? stake.paymentAssetDecimals : 18,
      stakeAssetToken: stake ? stake.paymentToken : "0x0000000000000000000000000000000000000000",
      stakeAmountUsd: stake ? (stake.canonicalAmountUsd ?? null) : (trust.stakeAmountUsd ?? null),
      depositedAt: stake?.depositedAt?.toISOString() || "",
      active: stake?.active ?? false,
      escrowDays,
      // #2659: publishing currently needs no deposit, so an unstaked release
      // is the normal state rather than a missing protection.
      depositWaived: trust.depositWaived === true,
      trustTier: tier,
      economicTrustTier: tier,
      humanVerificationStatus: creatorVerification.humanVerificationStatus,
      humanVerifiedAt: creatorVerification.humanVerifiedAt,
      platformReviewStatus: creatorVerification.platformReviewStatus,
      attestedAt: currentAttestation?.attestedAt?.toISOString() || "",
      provenanceStatus: verification.provenanceStatus,
      rightsReviewState: verification.rightsReviewState,
      rightsVerificationStatus: verification.rightsVerificationStatus,
      rightsUpgradeRequestStatus: latestRightsUpgradeRequest?.status || null,
      rightsUpgradeRequestedRoute: latestRightsUpgradeRequest?.requestedRoute || null,
      rightsUpgradeDecisionReason: latestRightsUpgradeRequest?.decisionReason || null,
      rightsUpgradeReviewedAt: latestRightsUpgradeRequest?.reviewedAt?.toISOString() || null,
    };
  }

  // ============ DISPUTES & CURATION ============

  private mapLegacyDisputeEvidence(evidence: any) {
    return {
      id: evidence.id,
      submitter: evidence.submitter,
      party: evidence.party,
      submittedByRole: evidence.party,
      submittedByAddress: evidence.submitter,
      evidenceURI: evidence.evidenceURI,
      sourceUrl: evidence.evidenceURI,
      description: evidence.description,
      title: evidence.description || evidence.evidenceURI || "Legacy evidence",
      kind: "narrative_statement",
      strength: "low",
      verificationStatus: "unverified",
      sourceLabel: null,
      claimedRightsholder: null,
      createdAt: evidence.createdAt instanceof Date ? evidence.createdAt.toISOString() : evidence.createdAt,
    };
  }

  private mapTypedDisputeEvidence(evidence: any) {
    return {
      id: evidence.id,
      submitter: evidence.submittedByAddress || "",
      party: evidence.submittedByRole,
      submittedByRole: evidence.submittedByRole,
      submittedByAddress: evidence.submittedByAddress,
      evidenceURI: evidence.sourceUrl || "",
      sourceUrl: evidence.sourceUrl,
      description: evidence.description,
      title: evidence.title,
      kind: evidence.kind,
      strength: evidence.strength,
      verificationStatus: evidence.verificationStatus,
      sourceLabel: evidence.sourceLabel,
      claimedRightsholder: evidence.claimedRightsholder,
      createdAt: evidence.createdAt instanceof Date ? evidence.createdAt.toISOString() : evidence.createdAt,
    };
  }

  private async hydrateDisputesWithTypedEvidence(disputes: any[] | any | null) {
    if (!disputes) {
      return disputes;
    }

    const disputeList = Array.isArray(disputes) ? disputes : [disputes];
    if (disputeList.length === 0) {
      return disputes;
    }

    const typedEvidence = await prisma.rightsEvidence.findMany({
      where: {
        subjectType: "dispute",
        subjectId: { in: disputeList.map((dispute) => dispute.id) },
      },
      orderBy: { createdAt: "asc" },
    });

    const typedBySubject = new Map<string, any[]>();
    for (const evidence of typedEvidence) {
      const current = typedBySubject.get(evidence.subjectId) || [];
      current.push(this.mapTypedDisputeEvidence(evidence));
      typedBySubject.set(evidence.subjectId, current);
    }

    const merged = disputeList.map((dispute) => {
      const legacy = (dispute.evidences || []).map((evidence: any) =>
        this.mapLegacyDisputeEvidence(evidence),
      );
      const typed = typedBySubject.get(dispute.id) || [];
      const evidences = [...legacy, ...typed].sort(
        (left, right) =>
          new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime(),
      );

      return {
        ...dispute,
        evidences,
      };
    });

    return Array.isArray(disputes) ? merged : merged[0];
  }

  private async persistEvidenceBundle(
    normalized: NormalizedRightsEvidenceBundle,
    options?: {
      rightsUpgradeRequestId?: string | null;
      db?: Prisma.TransactionClient;
    },
  ) {
    const db = options?.db ?? prisma;
    return db.rightsEvidenceBundle.create({
      data: {
        rightsUpgradeRequestId: options?.rightsUpgradeRequestId || null,
        subjectType: normalized.subjectType,
        subjectId: normalized.subjectId,
        submittedByRole: normalized.submittedByRole,
        submittedByAddress: normalized.submittedByAddress,
        purpose: normalized.purpose,
        summary: normalized.summary,
        evidences: {
          create: normalized.evidences.map((evidence) => ({
            subjectType: evidence.subjectType,
            subjectId: evidence.subjectId,
            submittedByRole: evidence.submittedByRole,
            submittedByAddress: evidence.submittedByAddress,
            kind: evidence.kind,
            title: evidence.title,
            description: evidence.description,
            sourceUrl: evidence.sourceUrl,
            sourceLabel: evidence.sourceLabel,
            claimedRightsholder: evidence.claimedRightsholder,
            artistName: evidence.artistName,
            releaseTitle: evidence.releaseTitle,
            publicationDate: evidence.publicationDate,
            isrc: evidence.isrc,
            upc: evidence.upc,
            fingerprintConfidence: evidence.fingerprintConfidence,
            strength: evidence.strength,
            verificationStatus: evidence.verificationStatus,
            attachments: (evidence.attachments as Prisma.InputJsonValue | undefined) ?? undefined,
            metadata: (evidence.metadata as Prisma.InputJsonValue | undefined) ?? undefined,
          })),
        },
      },
      include: {
        evidences: {
          orderBy: { createdAt: "asc" },
        },
      },
    });
  }

  async createEvidenceBundle(data: RightsEvidenceBundleInput) {
    return this.persistEvidenceBundle(normalizeEvidenceBundleInput(data));
  }

  /**
   * `auditActor` is the signed-in caller of a user-facing route. When only the
   * admin role lets it in (it does not own the release), that is recorded (#2380).
   * Internal calls made after an admin action pass none.
   */
  async getLatestReleaseRightsUpgradeRequest(
    releaseId: string,
    requesterAddress: string,
    role?: string,
    auditActor?: { userId?: string; role?: string },
  ) {
    const release = await prisma.release.findUnique({
      where: { id: releaseId },
      include: {
        artist: {
          select: {
            id: true,
            userId: true,
            displayName: true,
          },
        },
      },
    });

    if (!release) {
      throw new NotFoundException(`Release ${releaseId} not found`);
    }

    const normalizedRequester = requesterAddress.toLowerCase();
    const ownerUserId = release.artist.userId?.toLowerCase();
    const isOwner = Boolean(ownerUserId) && ownerUserId === normalizedRequester;
    if (role !== "admin" && !isOwner) {
      throw new ForbiddenException("You do not have access to this release review");
    }
    if (role === "admin" && !isOwner && auditActor) {
      await auditAdminBranch(auditActor, "release_rights_request.support_viewed", {
        targetUserId: release.artist.userId,
        detail: { releaseId: auditRef(releaseId) },
      });
    }

    const request = await prisma.releaseRightsUpgradeRequest.findFirst({
      where: { releaseId },
      include: {
        release: {
          include: {
            artist: {
              select: {
                id: true,
                userId: true,
                displayName: true,
              },
            },
          },
        },
        evidenceBundles: {
          include: {
            evidences: {
              orderBy: { createdAt: "asc" },
            },
          },
          orderBy: { createdAt: "asc" },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return request ? this.decorateReleaseRightsUpgradeRequest(request) : null;
  }

  async submitReleaseRightsUpgradeRequest(input: {
    releaseId: string;
    requesterAddress: string;
    summary?: string | null;
    requestedRoute?: string | null;
    evidences: RightsEvidenceDraftInput[];
  }) {
    const normalizedAddress = input.requesterAddress.toLowerCase();
    const release = await this.getOwnedReleaseForRightsRequest(input.releaseId, normalizedAddress);
    const currentRoute = (release.rightsRoute || "").toUpperCase() as UploadRightsRoute | "";

    if (!currentRoute) {
      throw new BadRequestException("This release has not been routed yet");
    }

    if (currentRoute === "BLOCKED") {
      throw new BadRequestException("Blocked releases cannot request marketplace-rights upgrades");
    }

    if (getUploadRightsActions(currentRoute).marketplaceAllowed) {
      throw new BadRequestException("This release already has marketplace access");
    }

    if (!input.evidences?.length) {
      throw new BadRequestException("At least one evidence item is required");
    }

    const summary = input.summary?.trim() || null;
    if (!summary) {
      throw new BadRequestException("A rights-upgrade summary is required");
    }

    const requestedRoute = this.sanitizeRequestedUpgradeRoute(input.requestedRoute);

    const normalizedBundle = normalizeEvidenceBundleInput({
      subjectType: "release",
      subjectId: input.releaseId,
      submittedByRole: "creator",
      submittedByAddress: normalizedAddress,
      purpose: "rights_upgrade_request",
      summary,
      evidences: input.evidences,
    });

    const request = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Release" WHERE id = ${input.releaseId} FOR UPDATE`;

      const existingOpen = await tx.releaseRightsUpgradeRequest.findFirst({
        where: {
          releaseId: input.releaseId,
          status: {
            in: [...this.releaseRightsUpgradeOpenStatuses],
          },
        },
        orderBy: { createdAt: "desc" },
      });

      if (existingOpen) {
        throw new ConflictException("A rights-upgrade request for this release is already open");
      }

      const existingMoreEvidenceRequest = await tx.releaseRightsUpgradeRequest.findFirst({
        where: {
          releaseId: input.releaseId,
          status: "more_evidence_requested",
        },
        orderBy: { createdAt: "desc" },
      });

      if (
        existingMoreEvidenceRequest &&
        !isReleaseRightsUpgradeTransitionAllowed(existingMoreEvidenceRequest.status, "submitted")
      ) {
        throw new BadRequestException(
          `Invalid rights-upgrade transition from ${existingMoreEvidenceRequest.status} to submitted`,
        );
      }

      const requestRecord = existingMoreEvidenceRequest
        ? await tx.releaseRightsUpgradeRequest.update({
            where: { id: existingMoreEvidenceRequest.id },
            data: {
              status: "submitted",
              requestedRoute,
              summary,
              decisionReason: null,
              reviewedBy: null,
              reviewedAt: null,
            },
          })
        : await tx.releaseRightsUpgradeRequest.create({
            data: {
              releaseId: input.releaseId,
              artistId: release.artist.id,
              requestedByAddress: normalizedAddress,
              status: "submitted",
              requestedRoute,
              currentRouteAtSubmission: currentRoute,
              summary,
            },
          });

      await this.persistEvidenceBundle(
        {
          ...normalizedBundle,
          purpose: existingMoreEvidenceRequest ? "creator_response" : "rights_upgrade_request",
        },
        {
          rightsUpgradeRequestId: requestRecord.id,
          db: tx,
        },
      );

      return requestRecord;
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });

    return this.getLatestReleaseRightsUpgradeRequest(input.releaseId, normalizedAddress, "admin");
  }

  async listPendingReleaseRightsUpgradeRequests(limit: number) {
    const requests = await prisma.releaseRightsUpgradeRequest.findMany({
      where: {
        status: {
          in: [...this.releaseRightsUpgradePendingStatuses],
        },
      },
      include: {
        release: {
          include: {
            artist: {
              select: {
                id: true,
                userId: true,
                displayName: true,
              },
            },
          },
        },
        evidenceBundles: {
          include: {
            evidences: {
              orderBy: { createdAt: "asc" },
            },
          },
          orderBy: { createdAt: "asc" },
        },
      },
      orderBy: { createdAt: "asc" },
      take: limit,
    });

    return requests.map((request) => this.decorateReleaseRightsUpgradeRequest(request));
  }

  async getReleaseRightsUpgradeRequestById(requestId: string) {
    const request = await this.getReleaseForRightsRequestAdmin(requestId);
    return this.decorateReleaseRightsUpgradeRequest(request);
  }

  async reviewReleaseRightsUpgradeRequest(input: {
    requestId: string;
    action:
      | "under_review"
      | "more_evidence_requested"
      | "approved_standard_escrow"
      | "approved_trusted_fast_path"
      | "denied";
    reviewedBy: string;
    decisionReason?: string | null;
    note?: string | null;
    evidences?: RightsEvidenceDraftInput[] | null;
  }) {
    const reviewedBy = input.reviewedBy.toLowerCase();
    const request = await this.getReleaseForRightsRequestAdmin(input.requestId);

    if (
      request.status === "approved_standard_escrow" ||
      request.status === "approved_trusted_fast_path" ||
      request.status === "denied"
    ) {
      throw new BadRequestException("This rights-upgrade request has already been finalized");
    }

    if (!isReleaseRightsUpgradeTransitionAllowed(request.status, input.action)) {
      throw new BadRequestException(
        `Invalid rights-upgrade transition from ${request.status} to ${input.action}`,
      );
    }

    await this.persistOpsReviewBundle({
      requestId: request.id,
      releaseId: request.releaseId,
      reviewedBy,
      note: input.note,
      evidences: input.evidences,
    });

    const decisionReason = input.decisionReason?.trim() || null;
    const now = new Date();

    if (input.action === "under_review") {
      const updated = await prisma.releaseRightsUpgradeRequest.update({
        where: { id: request.id },
        data: {
          status: "under_review",
          decisionReason,
          reviewedBy,
          reviewedAt: now,
        },
        include: {
          release: {
            include: {
              artist: {
                select: {
                  id: true,
                  userId: true,
                  displayName: true,
                },
              },
            },
          },
          evidenceBundles: {
            include: {
              evidences: {
                orderBy: { createdAt: "asc" },
              },
            },
            orderBy: { createdAt: "asc" },
          },
        },
      });
      return this.decorateReleaseRightsUpgradeRequest(updated);
    }

    if (input.action === "more_evidence_requested") {
      const updated = await prisma.releaseRightsUpgradeRequest.update({
        where: { id: request.id },
        data: {
          status: "more_evidence_requested",
          decisionReason:
            decisionReason ||
            "More evidence is needed to confirm control of this release before marketplace access can be granted.",
          reviewedBy,
          reviewedAt: now,
        },
        include: {
          release: {
            include: {
              artist: {
                select: {
                  id: true,
                  userId: true,
                  displayName: true,
                },
              },
            },
          },
          evidenceBundles: {
            include: {
              evidences: {
                orderBy: { createdAt: "asc" },
              },
            },
            orderBy: { createdAt: "asc" },
          },
        },
      });
      return this.decorateReleaseRightsUpgradeRequest(updated);
    }

    if (input.action === "denied") {
      const updated = await prisma.releaseRightsUpgradeRequest.update({
        where: { id: request.id },
        data: {
          status: "denied",
          decisionReason:
            decisionReason ||
            "The submitted evidence was not sufficient to unlock marketplace access for this release.",
          reviewedBy,
          reviewedAt: now,
        },
        include: {
          release: {
            include: {
              artist: {
                select: {
                  id: true,
                  userId: true,
                  displayName: true,
                },
              },
            },
          },
          evidenceBundles: {
            include: {
              evidences: {
                orderBy: { createdAt: "asc" },
              },
            },
            orderBy: { createdAt: "asc" },
          },
        },
      });
      return this.decorateReleaseRightsUpgradeRequest(updated);
    }

    const approvedRoute =
      input.action === "approved_trusted_fast_path"
        ? "TRUSTED_FAST_PATH"
        : "STANDARD_ESCROW";
    const approvalReason =
      decisionReason ||
      (approvedRoute === "TRUSTED_FAST_PATH"
        ? "Marketplace access was approved after release rights review and trusted-source quality evidence."
        : "Marketplace access was approved after release rights review under the standard escrow path.");

    await this.applyApprovedReleaseRightsRoute({
      releaseId: request.releaseId,
      approvedRoute,
      decisionReason: approvalReason,
    });

    const updated = await prisma.releaseRightsUpgradeRequest.update({
      where: { id: request.id },
      data: {
        status:
          approvedRoute === "TRUSTED_FAST_PATH"
            ? "approved_trusted_fast_path"
            : "approved_standard_escrow",
        decisionReason: approvalReason,
        reviewedBy,
        reviewedAt: now,
      },
      include: {
        release: {
          include: {
            artist: {
              select: {
                id: true,
                userId: true,
                displayName: true,
              },
            },
          },
        },
        evidenceBundles: {
          include: {
            evidences: {
              orderBy: { createdAt: "asc" },
            },
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });
    return this.decorateReleaseRightsUpgradeRequest(updated);
  }

  async getDisputesByToken(tokenId: string) {
    const prismaDb = prisma as any;
    const disputes = await prismaDb.dispute.findMany({
      where: { tokenId },
      include: {
        evidences: true,
        juryAssignments: { orderBy: { assignedAt: "asc" } },
      },
      orderBy: { createdAt: "desc" },
    });
    return this.hydrateDisputesWithTypedEvidence(disputes);
  }

  async getDisputesByReporter(reporterAddr: string) {
    const prismaDb = prisma as any;
    const disputes = await prismaDb.dispute.findMany({
      where: { reporterAddr },
      include: {
        evidences: true,
        juryAssignments: { orderBy: { assignedAt: "asc" } },
      },
      orderBy: { createdAt: "desc" },
    });
    return this.hydrateDisputesWithTypedEvidence(disputes);
  }

  async getDisputesByCreator(creatorAddr: string) {
    const prismaDb = prisma as any;
    const disputes = await prismaDb.dispute.findMany({
      where: { creatorAddr },
      include: {
        evidences: true,
        juryAssignments: { orderBy: { assignedAt: "asc" } },
      },
      orderBy: { createdAt: "desc" },
    });
    return this.hydrateDisputesWithTypedEvidence(disputes);
  }

  async getDisputesForJuror(jurorAddr: string) {
    const prismaDb = prisma as any;
    const disputes = await prismaDb.dispute.findMany({
      where: {
        juryAssignments: {
          some: {
            jurorAddr,
          },
        },
      },
      include: {
        evidences: true,
        juryAssignments: { orderBy: { assignedAt: "asc" } },
      },
      orderBy: { createdAt: "desc" },
    });
    return this.hydrateDisputesWithTypedEvidence(disputes);
  }

  async createDispute(data: {
    tokenId: string;
    /** Needed only when the token is attested on several chains; must match an attestation. */
    chainId?: number | null;
    reporterAddr: string;
    evidenceURI?: string;
    counterStake: string;
    narrativeSummary?: string;
    primaryEvidence?: RightsEvidenceDraftInput;
  }, options: {
    /** Every address of the reporter's account: the reporting limit counts them together. */
    accountAddresses?: Iterable<string>;
  } = {}) {
    // The attestation names the creator. Token ids repeat across chains.
    const attestations = await prisma.contentAttestation.findMany({
      where: { tokenId: data.tokenId, ...(data.chainId == null ? {} : { chainId: data.chainId }) },
      take: 2,
    });
    if (attestations.length > 1) {
      throw new BadRequestException("This token exists on several chains: send its chainId");
    }
    const attestation = attestations[0];
    if (!attestation && data.chainId != null) {
      throw new BadRequestException("This token isn't registered on that chain");
    }

    const evidenceURI =
      data.primaryEvidence?.sourceUrl?.trim() ||
      data.evidenceURI?.trim() ||
      "";

    // Checked before anything is saved, so a refused report leaves no trace.
    const disputeId = randomUUID();
    const bundle =
      data.primaryEvidence && data.narrativeSummary
        ? normalizeDisputeReportBundle(
            {
              tokenId: data.tokenId,
              reporterAddr: data.reporterAddr,
              counterStake: data.counterStake,
              narrativeSummary: data.narrativeSummary,
              primaryEvidence: data.primaryEvidence,
            },
            disputeId,
          )
        : null;

    const reporter = data.reporterAddr.toLowerCase();
    const accountAddresses = [
      ...new Set([reporter, ...(options.accountAddresses ?? [])].map((address) => address.toLowerCase())),
    ].sort();

    await prisma.$transaction(async (db) => {
      // Reports from one account are checked against the limit one at a time,
      // so several sent at once cannot all pass on the same count. Locks are
      // taken in address order, so overlapping accounts cannot deadlock.
      for (const address of accountAddresses) {
        await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('dispute-reporting-limit'), hashtext(${address}))::text AS locked`;
      }
      await this.curatorReputationService.assertCanFileDispute(reporter, { accountAddresses, db });

      await db.dispute.create({
        data: {
          id: disputeId,
          tokenId: data.tokenId,
          reporterAddr: reporter,
          creatorAddr: attestation?.attesterAddress?.toLowerCase() || "",
          chainId: attestation?.chainId ?? null,
          evidenceURI,
          counterStake: data.counterStake || "0",
          status: "filed",
        },
      });

      if (bundle) {
        await this.persistEvidenceBundle(bundle, { db });
      }
    });

    return this.getDisputeById(disputeId);
  }

  /** Refuses unless `address` is the dispute's reporter or creator, whichever `party` names. */
  private async assertDisputeParty(
    dispute: { reporterAddr: string; creatorAddr: string; tokenId: string; chainId: number | null },
    party: string,
    address: string,
  ) {
    const caller = address.toLowerCase();
    if (party === "reporter" && dispute.reporterAddr.toLowerCase() === caller) return;
    if (party === "creator") {
      if (dispute.creatorAddr.toLowerCase() === caller) return;
      // Some records are saved before their creator is known: the attestation names them.
      if (!dispute.creatorAddr) {
        const attested = await prisma.contentAttestation.count({
          where: {
            tokenId: dispute.tokenId,
            attesterAddress: { equals: caller, mode: "insensitive" },
            ...(dispute.chainId === null ? {} : { chainId: dispute.chainId }),
          },
        });
        if (attested > 0) return;
      }
    }
    throw new ForbiddenException("Only the reporter or the creator can add evidence to this dispute");
  }

  /** The same rule for an evidence bundle attached to a dispute. */
  async assertCanAttachDisputeEvidence(disputeId: string, party: string, address: string) {
    const dispute = await prisma.dispute.findUnique({ where: { id: disputeId } });
    if (!dispute) {
      throw new NotFoundException("Dispute not found");
    }
    await this.assertDisputeParty(dispute, party, address);
  }

  async submitDisputeEvidence(
    disputeId: string,
    data: {
      submitter: string;
      party: string;
      evidenceURI: string;
      description?: string;
    },
  ) {
    const dispute = await prisma.dispute.findUnique({
      where: { id: disputeId },
    });
    if (!dispute) {
      throw new NotFoundException("Dispute not found");
    }
    await this.assertDisputeParty(dispute, data.party, data.submitter);

    // Update dispute status to "evidence" if still "filed"
    if (dispute.status === "filed") {
      await prisma.dispute.update({
        where: { id: disputeId },
        data: { status: "evidence" },
      });
    }

    return prisma.disputeEvidence.create({
      data: {
        disputeId,
        submitter: data.submitter.toLowerCase(),
        party: data.party,
        evidenceURI: data.evidenceURI,
        description: data.description || null,
      },
    });
  }

  async resolveDispute(disputeId: string, outcome: string) {
    const dispute = await prisma.dispute.update({
      where: { id: disputeId },
      data: {
        status: "resolved",
        outcome,
        resolvedAt: new Date(),
      },
    });

    await this.curatorReputationService.recordDisputeOutcome(dispute.reporterAddr, outcome);

    return dispute;
  }

  async getPendingDisputes(limit: number) {
    const prismaDb = prisma as any;
    const disputes = await prismaDb.dispute.findMany({
      where: {
        status: {
          in: [
            "filed",
            "evidence",
            "review",
            "escalated",
            "jury_voting",
            "FILED",
            "EVIDENCE",
            "APPEALED",
          ],
        },
      },
      include: {
        evidences: true,
        juryAssignments: { orderBy: { assignedAt: "asc" } },
      },
      orderBy: { createdAt: "asc" },
      take: limit,
    });
    return this.hydrateDisputesWithTypedEvidence(disputes);
  }

  async getDisputeById(disputeId: string) {
    const prismaDb = prisma as any;
    const dispute = await prismaDb.dispute.findUnique({
      where: { id: disputeId },
      include: {
        evidences: { orderBy: { createdAt: "asc" } },
        juryAssignments: { orderBy: { assignedAt: "asc" } },
      },
    });
    return this.hydrateDisputesWithTypedEvidence(dispute);
  }

  async markDisputeUnderReview(disputeId: string) {
    return prisma.dispute.update({
      where: { id: disputeId },
      data: { status: "review" },
    });
  }

  async escalateDisputeToJury(
    disputeId: string,
    body: { jurors: string[]; deadlineHours?: number },
  ) {
    const prismaDb = prisma as any;
    const jurors = Array.from(
      new Set(
        (body.jurors || [])
          .map((juror) => juror.toLowerCase())
          .filter(Boolean),
      ),
    );
    if (jurors.length < 3) {
      throw new BadRequestException("At least 3 jurors are required");
    }

    const dispute = await prismaDb.dispute.findUnique({
      where: { id: disputeId },
    });
    if (!dispute) {
      throw new NotFoundException("Dispute not found");
    }

    const now = new Date();
    const deadlineHours = Math.max(24, Math.min(body.deadlineHours || 168, 24 * 30));
    const juryDeadlineAt = new Date(now.getTime() + deadlineHours * 60 * 60 * 1000);

    const updated = await prismaDb.dispute.update({
      where: { id: disputeId },
      data: {
        status: "escalated",
        outcome: null,
        resolvedAt: null,
        escalatedToJuryAt: now,
        juryDeadlineAt,
        jurySize: jurors.length,
        juryVotesForReporter: 0,
        juryVotesForCreator: 0,
        juryFinalizedAt: null,
        juryAssignments: {
          deleteMany: {},
          create: jurors.map((jurorAddr) => ({
            jurorAddr,
          })),
        },
      },
      include: {
        evidences: { orderBy: { createdAt: "asc" } },
        juryAssignments: { orderBy: { assignedAt: "asc" } },
      },
    });

    await Promise.all(
      jurors.map((jurorAddr) =>
        prismaDb.notification.create({
          data: {
            walletAddress: jurorAddr,
            type: "jury_assignment",
            title: "Jury Duty Assigned",
            message: `You were assigned to dispute ${disputeId} for token #${dispute.tokenId}. Voting closes ${juryDeadlineAt.toISOString()}.`,
            disputeId,
          },
        }),
      ),
    );

    return updated;
  }

  async castJuryVote(
    disputeId: string,
    body: { jurorAddr: string; vote: "reporter" | "creator" },
  ) {
    const prismaDb = prisma as any;
    const jurorAddr = body.jurorAddr.toLowerCase();
    const vote = body.vote;
    if (!["reporter", "creator"].includes(vote)) {
      throw new BadRequestException("Invalid vote");
    }

    const dispute = await prismaDb.dispute.findUnique({
      where: { id: disputeId },
      include: { juryAssignments: true },
    });
    if (!dispute) {
      throw new NotFoundException("Dispute not found");
    }
    if (!["escalated", "jury_voting"].includes(dispute.status.toLowerCase())) {
      throw new BadRequestException("Dispute is not in jury arbitration");
    }

    const assignment = dispute.juryAssignments.find((entry: { jurorAddr: string; vote?: string | null }) => entry.jurorAddr === jurorAddr);
    if (!assignment) {
      throw new BadRequestException("Juror is not assigned to this dispute");
    }
    if (assignment.vote) {
      throw new BadRequestException("Juror has already voted");
    }

    const votedAt = new Date();

    return prismaDb.$transaction(async (tx: any) => {
      // Claiming the empty vote and counting it go together, so parallel
      // requests from one juror still count once.
      const claimed = await tx.disputeJurorAssignment.updateMany({
        where: { disputeId, jurorAddr, vote: null },
        data: { vote, votedAt },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException("Juror has already voted");
      }
      return tx.dispute.update({
        where: { id: disputeId },
        data: {
          status: "jury_voting",
          ...(vote === "reporter" ? { juryVotesForReporter: { increment: 1 } } : {}),
          ...(vote === "creator" ? { juryVotesForCreator: { increment: 1 } } : {}),
        },
        include: {
          evidences: { orderBy: { createdAt: "asc" } },
          juryAssignments: { orderBy: { assignedAt: "asc" } },
        },
      });
    });
  }

  async finalizeJuryDecision(disputeId: string) {
    const prismaDb = prisma as any;
    const dispute = await prismaDb.dispute.findUnique({
      where: { id: disputeId },
      include: { juryAssignments: true },
    });
    if (!dispute) {
      throw new NotFoundException("Dispute not found");
    }

    const reporterVotes = dispute.juryVotesForReporter;
    const creatorVotes = dispute.juryVotesForCreator;
    const jurySize = dispute.jurySize || dispute.juryAssignments.length;
    const majority = Math.floor(jurySize / 2) + 1;
    const deadlinePassed = dispute.juryDeadlineAt ? dispute.juryDeadlineAt <= new Date() : false;

    if (reporterVotes < majority && creatorVotes < majority && !deadlinePassed) {
      throw new BadRequestException("Jury vote is still pending");
    }

    const outcome =
      reporterVotes >= majority ? "upheld" : creatorVotes >= majority ? "rejected" : "inconclusive";

    const resolved = await prismaDb.dispute.update({
      where: { id: disputeId },
      data: {
        status: "resolved",
        outcome,
        resolvedAt: new Date(),
        juryFinalizedAt: new Date(),
      },
      include: {
        evidences: { orderBy: { createdAt: "asc" } },
        juryAssignments: { orderBy: { assignedAt: "asc" } },
      },
    });

    await this.curatorReputationService.recordDisputeOutcome(resolved.reporterAddr, outcome);

    return resolved;
  }

  async getCuratorReputation(walletAddress: string) {
    return this.curatorReputationService.getProfile(walletAddress);
  }

  async getCuratorLeaderboard(limit: number) {
    return this.curatorReputationService.getLeaderboard(limit);
  }
}
