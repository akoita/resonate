import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Body,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
  Request,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { ContractsService } from "./contracts.service";
import { IndexerService, resolveIndexerChainId } from "./indexer.service";
import { NotificationService } from "../notifications/notification.service";
import { EventBus } from "../shared/event_bus";
import { LicenseType, type AiDisclosureLevel, type Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { createPublicClient, http, keccak256, toHex, type Address, type Chain } from "viem";
import { foundry, sepolia, baseSepolia } from "viem/chains";
import { NATIVE_STAKE_TOKEN, type StakeAssetTotal, sumStakesByAsset } from "./stake-totals";
import { CuratorReputationService } from "./curator-reputation.service";
import { HumanVerificationService } from "./human-verification.service";
import { isListableLicenseTier, isPubliclyPurchasableListing, isSellerStemCreator, REFUSED_LISTING_STATUS } from "./listing-lifecycle";
import {
  LICENSE_BY_REQUEST_CODE,
  LICENSE_BY_REQUEST_MESSAGE,
  SELF_SERVE_LICENSE_TIERS,
} from "./stem_license_tier";
import { mintedStemIdForToken, reconcileIndexedListingsWithIntents } from "./listing-intent-matching";
import type {
  RightsEvidenceBundleInput,
  RightsEvidenceDraftInput,
} from "../rights/rights-evidence";
import { RightsRouteReassessmentService } from "../rights/rights-route-reassessment.service";
import { TrustedSourceService } from "../rights/trusted-source.service";
import { toAiDisclosureRecord } from "../catalog/ai-disclosure.policy";
import {
  isStemSource,
  isTierListableForStem,
  SEPARATED_STEM_NOT_SOLD_CODE,
  SEPARATED_STEM_PERSONAL_LISTING_MESSAGE,
  stemSourceFields,
  type StemSourceValue,
} from "../shared/stem-source";
import {
  CastJuryVoteDto,
  CreateRightsRouteReassessmentDto,
  EscalateDisputeToJuryDto,
  ReleaseRightsUpgradeRequestDto,
  ReviewReleaseRightsUpgradeRequestDto,
  ReviewRightsRouteReassessmentDto,
  ReviewTrustedSourceLinkRequestDto,
  RevokeTrustedSourceLinkDto,
  SubmitDisputeEvidenceDto,
  TrustedSourceLinkRequestDto,
  UpdateNotificationPreferencesDto,
  VerifyCuratorHumanityDto,
} from "./metadata.dto";
import { AllowWhileSuspended } from "../accounts/allow_while_suspended.decorator";
import { AdminAudit, auditBody, auditBoolean, auditCode, auditNumber, auditRef } from "../admin_audit/admin_audit.interceptor";
import { RequireStepUp } from "../admin_step_up/require_step_up.decorator";
import { auditAdminBranch, isAdminOrOperatorRole } from "../admin_audit/admin_branch_audit";
import type { SignedInRequest } from "../auth/request_user";

const DEFAULT_SEPOLIA_RPC_URL = "https://sepolia.drpc.org";
const DIAGNOSTIC_CHAIN_CONFIGS: Record<number, { chain: Chain; rpcUrl: string }> = {
  31337: {
    chain: foundry,
    rpcUrl: process.env.RPC_URL || process.env.LOCAL_RPC_URL || "http://localhost:8545",
  },
  11155111: {
    chain: sepolia,
    rpcUrl:
      process.env.RPC_URL ||
      process.env.LOCAL_RPC_URL ||
      process.env.SEPOLIA_RPC_URL ||
      DEFAULT_SEPOLIA_RPC_URL,
  },
  84532: {
    chain: baseSepolia,
    rpcUrl: process.env.RPC_URL || process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org",
  },
};

const releaseDiagnosticsArgs = {
  include: {
    artist: {
      select: {
        id: true,
        payoutAddress: true,
        userId: true,
      },
    },
    tracks: {
      select: {
        id: true,
        title: true,
        processingStatus: true,
        stems: {
          select: {
            id: true,
            uri: true,
            isEncrypted: true,
            encryptionMetadata: true,
            nftMint: {
              select: {
                tokenId: true,
              },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.ReleaseDefaultArgs;

type ReleaseDiagnosticsPayload = Prisma.ReleaseGetPayload<typeof releaseDiagnosticsArgs>;

const CONTENT_PROTECTION_DIAGNOSTIC_ABI = [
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
    name: "stakeAmount",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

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
 * NFT Metadata Controller
 * Serves ERC-1155 compliant metadata for StemNFT tokens
 * 
 * IMPORTANT: Static routes must be defined BEFORE parameterized routes
 * to avoid route shadowing (e.g., "listings" matching ":chainId")
 */
@Controller("metadata")
export class MetadataController {
  private readonly logger = new Logger(MetadataController.name);
  private readonly curatorReputationService = new CuratorReputationService();
  private readonly humanVerificationService = new HumanVerificationService();

  constructor(
    private readonly contractsService: ContractsService,
    private readonly indexerService: IndexerService,
    private readonly notificationService: NotificationService,
    private readonly eventBus: EventBus,
    private readonly rightsRouteReassessmentService: RightsRouteReassessmentService = new RightsRouteReassessmentService(),
    private readonly trustedSourceService: TrustedSourceService = new TrustedSourceService(),
  ) { }

  private getAdminAddresses() {
    return Array.from(
      new Set(
        (process.env.ADMIN_ADDRESSES ?? "")
          .split(",")
          .map((value) => value.trim().toLowerCase())
          .filter(Boolean),
      ),
    );
  }

  private getReleaseRightsRealtimeRecipients(request: {
    requestedByAddress?: string | null;
  }) {
    return Array.from(
      new Set(
        [request.requestedByAddress, ...this.getAdminAddresses()]
          .map((value) => String(value || "").trim().toLowerCase())
          .filter(Boolean),
      ),
    );
  }

  private publishReleaseRightsRequestUpdated(request: {
    id: string;
    releaseId: string;
    status: string;
    requestedByAddress?: string | null;
  }) {
    this.eventBus?.publish({
      eventName: "release_rights.request_updated" as const,
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      requestId: request.id,
      releaseId: request.releaseId,
      status: request.status,
      walletAddresses: this.getReleaseRightsRealtimeRecipients(request),
    });
  }

  private async notifyAdminsOfReleaseRightsSubmission(request: {
    id: string;
    releaseId: string;
    requestedByAddress: string;
    release?: { title?: string | null };
  }) {
    if (!this.notificationService) {
      return;
    }

    const releaseTitle = request.release?.title || "Release";
    await Promise.all(
      this.getAdminAddresses().map((walletAddress) =>
        this.notificationService.createNotification({
          walletAddress,
          type: "release_rights_submitted",
          title: "Marketplace rights request submitted",
          message: `${releaseTitle} was submitted for marketplace-rights review.`,
          releaseId: request.releaseId,
        }),
      ),
    );
  }

  private async notifyCreatorOfReleaseRightsDecision(request: {
    releaseId: string;
    status: string;
    requestedByAddress: string;
    decisionReason?: string | null;
    release?: { title?: string | null };
  }) {
    if (!this.notificationService) {
      return;
    }

    const releaseTitle = request.release?.title || "Release";
    const typeMap: Record<string, { type: string; title: string; message: string }> = {
      under_review: {
        type: "release_rights_under_review",
        title: "Marketplace rights review started",
        message: `${releaseTitle} is now under marketplace-rights review.`,
      },
      more_evidence_requested: {
        type: "release_rights_more_evidence_requested",
        title: "More marketplace-rights evidence requested",
        message:
          request.decisionReason ||
          `${releaseTitle} needs stronger proof before marketplace access can be granted.`,
      },
      approved_standard_escrow: {
        type: "release_rights_approved_standard_escrow",
        title: "Marketplace access approved",
        message:
          request.decisionReason ||
          `${releaseTitle} now has marketplace access under the standard escrow route.`,
      },
      approved_trusted_fast_path: {
        type: "release_rights_approved_trusted_fast_path",
        title: "Marketplace access approved",
        message:
          request.decisionReason ||
          `${releaseTitle} now has marketplace access under the trusted fast path.`,
      },
      denied: {
        type: "release_rights_denied",
        title: "Marketplace rights request denied",
        message:
          request.decisionReason ||
          `${releaseTitle} remains restricted because the submitted evidence was not sufficient.`,
      },
    };

    const config = typeMap[request.status];
    if (!config) {
      return;
    }

    await this.notificationService.createNotification({
      walletAddress: request.requestedByAddress,
      type: config.type,
      title: config.title,
      message: config.message,
      releaseId: request.releaseId,
    });
  }

  // ============ STATIC ROUTES (must come first) ============

  /**
   * Get NFT info for a stem
   * GET /api/metadata/stem/:stemId
   */
  @Get("stem/:stemId")
  async getStemNftInfo(@Param("stemId") stemId: string) {
    const mint = await prisma.stemNftMint.findUnique({
      where: { stemId },
    });

    if (!mint) {
      return null;
    }

    return {
      tokenId: mint.tokenId.toString(),
      chainId: mint.chainId,
      contractAddress: mint.contractAddress,
      creator: mint.creatorAddress,
      transactionHash: mint.transactionHash,
      mintedAt: mint.mintedAt.toISOString(),
    };
  }

  /**
   * Diagnose local publish/content-protection consistency for a release.
   * GET /metadata/diagnostics/release/:releaseId
   */
  @Get("diagnostics/release/:releaseId")
  async diagnoseReleasePublish(@Param("releaseId") releaseId: string) {
    const release: ReleaseDiagnosticsPayload | null = await prisma.release.findUnique({
      where: { id: releaseId },
      ...releaseDiagnosticsArgs,
    });

    if (!release) {
      throw new NotFoundException("Release not found");
    }

    const chainId = Number(
      process.env.AA_CHAIN_ID || process.env.CHAIN_ID || process.env.INDEXER_CHAIN_ID || "11155111",
    );
    const config = DIAGNOSTIC_CHAIN_CONFIGS[chainId];
    if (!config) {
      throw new BadRequestException(`Unsupported diagnostic chain ${chainId}`);
    }

    const contentProtectionAddress = this.resolveContentProtectionAddress(chainId);
    const publicClient = createPublicClient({
      chain: config.chain,
      transport: http(config.rpcUrl),
    });
    const [liveChainId, latestBlock, indexerStatus] = await Promise.all([
      publicClient.getChainId(),
      publicClient.getBlockNumber(),
      this.indexerService.getStatus(),
    ]);

    const metadataUris = getReleaseMetadataUriCandidates(release.title);
    const metadataURI = metadataUris[0];
    const attesterCandidates = Array.from(
      new Set(
        [
          release.artist?.userId?.toLowerCase(),
          release.artist?.payoutAddress?.toLowerCase(),
        ].filter((address): address is string => Boolean(address)),
      ),
    );

    const dbAttestation = attesterCandidates.length > 0
      ? await prisma.contentAttestation.findFirst({
          where: {
            chainId,
            attesterAddress: { in: attesterCandidates },
            metadataURI: { in: metadataUris },
          },
          orderBy: { attestedAt: "desc" },
        })
      : null;

    const dbStake = dbAttestation
      ? await prisma.contentProtectionStake.findFirst({
          where: {
            chainId,
            tokenId: dbAttestation.tokenId,
          },
          orderBy: { depositedAt: "desc" },
        })
      : null;

    let onChainAttestation: {
      contentHash: string;
      fingerprintHash: string;
      metadataURI: string;
      attester: string;
      timestamp: string;
      valid: boolean;
    } | null = null;
    let onChainStake: {
      amount: string;
      depositedAt: string;
      active: boolean;
    } | null = null;
    let configuredStakeAmount: string | null = null;

    if (contentProtectionAddress !== "0x0000000000000000000000000000000000000000") {
      configuredStakeAmount = (
        await publicClient.readContract({
          address: contentProtectionAddress,
          abi: CONTENT_PROTECTION_DIAGNOSTIC_ABI,
          functionName: "stakeAmount",
        })
      ).toString();

      if (dbAttestation?.tokenId) {
        const tokenId = BigInt(dbAttestation.tokenId);
        const [attestation, stake] = await Promise.all([
          publicClient.readContract({
            address: contentProtectionAddress,
            abi: CONTENT_PROTECTION_DIAGNOSTIC_ABI,
            functionName: "attestations",
            args: [tokenId],
          }),
          publicClient.readContract({
            address: contentProtectionAddress,
            abi: CONTENT_PROTECTION_DIAGNOSTIC_ABI,
            functionName: "stakes",
            args: [tokenId],
          }),
        ]);

        onChainAttestation = {
          contentHash: attestation[0],
          fingerprintHash: attestation[1],
          metadataURI: attestation[2],
          attester: attestation[3],
          timestamp: attestation[4].toString(),
          valid: attestation[5],
        };
        onChainStake = {
          amount: stake[0].toString(),
          depositedAt: stake[1].toString(),
          active: stake[2],
        };
      }
    }

    const indexerChain = indexerStatus.chains.find((entry) => entry.chainId === chainId);
    const indexedBlock = indexerChain ? BigInt(indexerChain.lastBlockNumber) : null;

    return {
      release: {
        id: release.id,
        title: release.title,
        status: release.status,
        artistId: release.artistId,
        payoutAddress: release.artist?.payoutAddress || null,
        creatorWalletAddress: release.artist?.userId || null,
        metadataURI,
      },
      chain: {
        configuredChainId: chainId,
        liveChainId,
        latestBlock: latestBlock.toString(),
        rpcUrl: config.rpcUrl,
      },
      contracts: {
        stemNft: this.resolveEnvAddress(chainId, "STEM_NFT"),
        marketplace: this.resolveEnvAddress(chainId, "MARKETPLACE"),
        contentProtection: contentProtectionAddress,
      },
      indexer: {
        enabled: indexerStatus.enabled,
        lastIndexedBlock: indexedBlock?.toString() || null,
        lagBlocks: indexedBlock !== null ? (latestBlock - indexedBlock).toString() : null,
      },
      contentProtection: {
        configuredStakeAmount,
        dbAttestation: dbAttestation
          ? {
              tokenId: dbAttestation.tokenId,
              attesterAddress: dbAttestation.attesterAddress,
              metadataURI: dbAttestation.metadataURI,
              attestedAt: dbAttestation.attestedAt.toISOString(),
            }
          : null,
        dbStake: dbStake
          ? {
              tokenId: dbStake.tokenId,
              amount: dbStake.amount,
              active: dbStake.active,
              depositedAt: dbStake.depositedAt.toISOString(),
            }
          : null,
        onChainAttestation,
        onChainStake,
      },
      tracks: release.tracks.map((track) => ({
        id: track.id,
        title: track.title,
        processingStatus: track.processingStatus,
        stems: track.stems.map((stem) => ({
          id: stem.id,
          tokenId: stem.nftMint?.tokenId?.toString() || null,
          uri: stem.uri,
          isEncrypted: stem.isEncrypted,
          hasEncryptionMetadata: !!stem.encryptionMetadata,
        })),
      })),
    };
  }

  /**
   * Get all stems a wallet holds (purchased or listed), with the license tier
   * it bought. GET /api/metadata/collection/:walletAddress
   *
   * Owner-only (#2139): holdings and license tiers are private to the account.
   * Requires a JWT; the requested address must be one of the caller's own
   * addresses (wallet-auth userId, Wallet.address, Wallet.ownerAddress).
   * admin/operator may read any wallet for support.
   */
  @UseGuards(AuthGuard("jwt"))
  @Get("collection/:walletAddress")
  async getCollection(
    @Request() req: SignedInRequest,
    @Param("walletAddress") walletAddress: string,
  ) {
    const access = await this.assertCanAccessCollection(req?.user, walletAddress);
    // #2380: a support read of someone else's collection is recorded; the owner's own read is not.
    if (access === "support") {
      await auditAdminBranch(req.user, "collection.support_viewed", { detail: { address: auditRef(walletAddress.toLowerCase()) } });
    }
    // #1776: delivery state is the holder's own; a support read of another wallet carries none.
    const callerId = typeof req?.user?.userId === "string" ? req.user.userId : "";
    const isSupportRead = req?.user?.role === "admin" || req?.user?.role === "operator";
    const ownAddresses =
      callerId && !isSupportRead
        ? await this.contractsService.getCallerWalletAddresses(callerId)
        : new Set<string>();
    const stems = await this.contractsService.getStemsByOwner(walletAddress, {
      deliveryUserId: ownAddresses.has(walletAddress.toLowerCase()) ? callerId : undefined,
    });

    return {
      total: stems.length,
      stems: stems.map((stem: any) => {
        const release = stem.track?.release;

        // Artwork logic: Stem > Release URL > Release blob endpoint > Default
        let artworkUrl = this.toRelativeUrl(stem.artworkUrl || release?.artworkUrl);
        if (!artworkUrl && release?.id && release?.artworkMimeType) {
          artworkUrl = `/catalog/releases/${release.id}/artwork`;
        }
        if (!artworkUrl) {
          artworkUrl = `/default-stem-cover.png`;
        }

        return {
          id: stem.id,
          title: stem.title || stem.type,
          type: stem.type,
          ...stemSourceFields(stem),
          artist: release?.primaryArtist,
          // Source catalog track id: the library Stems tab needs it to
          // drive the eligibility-backed Remix CTA on owned stems (#1175).
          trackId: stem.track?.id ?? stem.trackId,
          trackTitle: stem.track?.title,
          releaseTitle: release?.title,
          genre: release?.genre,
          artworkUrl,
          previewUrl: this.toRelativeUrl(stem.previewUrl, stem.id),
          uri: this.toRelativeUrl(stem.uri, stem.id),
          tokenId: stem.tokenId?.toString(),
          chainId: stem.chainId,
          purchasedAt: stem.purchasedAt?.toISOString(),
          durationSeconds: stem.durationSeconds,
          activeListingId: stem.activeListingId,
          // Best standard license tier this wallet bought for the stem
          // (personal < remix < commercial), or null when it only lists the
          // stem; `holding` says which (#2042).
          licenseType: stem.licenseType ?? null,
          holding: stem.holding,
          // False when the licence bought carries no file: a separated part
          // licensed for Remix Studio (#3134). Absent for a stem only listed.
          ...(stem.holding === "purchased" ? { deliversFile: stem.deliversFile !== false } : {}),
          // Released, or held until the end of the withdrawal period (#1776).
          delivery: stem.delivery ?? null,
        };
      }),
    };
  }

  private async assertCanAccessCollection(user: any, walletAddress: string) {
    // Generic denial on purpose: never reveal whether the wallet holds anything.
    return this.assertCallerOwnsAddress(user, walletAddress, {
      paramName: "walletAddress",
      allowSupportAccess: true,
      deniedMessage: "Cannot access another account's collection",
    });
  }

  /**
   * Require `address` to be a well-formed address (else 400) that belongs to
   * the caller: the wallet-auth userId, Wallet.address or Wallet.ownerAddress
   * (else 403 with `deniedMessage`). With `allowSupportAccess`, admin/operator
   * pass without owning the address. Returns `"support"` when that branch let the
   * caller in (the caller then records it, #2380) and `"owner"` otherwise.
   */
  private async assertCallerOwnsAddress(
    user: any,
    address: string,
    options: { paramName: string; allowSupportAccess: boolean; deniedMessage: string },
  ): Promise<"owner" | "support"> {
    if (!/^0x[0-9a-fA-F]{40}$/.test(address ?? "")) {
      throw new BadRequestException(`${options.paramName} must be a 0x-prefixed 20-byte hex address`);
    }
    const userId = typeof user?.userId === "string" ? user.userId : "";
    if (!userId) {
      throw new ForbiddenException("Authentication required");
    }
    const support = options.allowSupportAccess && isAdminOrOperatorRole(user.role);
    const ownAddresses = await this.contractsService.getCallerWalletAddresses(userId);
    if (ownAddresses.has(address.toLowerCase())) return "owner";
    if (support) return "support";
    throw new ForbiddenException(options.deniedMessage);
  }

  /** Dispute actions are taken in the caller's own name, admins included. */
  private assertActsAsSelf(req: any, address: string, paramName: string) {
    return this.assertCallerOwnsAddress(req?.user, address, {
      paramName,
      allowSupportAccess: false,
      deniedMessage: "You can only do this from your own account",
    });
  }

  /** A notification read: own addresses, or a support read that is recorded (#2380). */
  private async readNotificationsAccess(req: any, address: string) {
    const access = await this.assertCanAccessNotifications(req?.user, address, "read");
    if (access === "support") {
      await auditAdminBranch(req.user, "notifications.support_viewed", { detail: { address: auditRef(address.toLowerCase()) } });
    }
  }

  /** Notification routes: own addresses only; admin/operator may read for support. */
  private assertCanAccessNotifications(user: any, address: string, access: "read" | "write") {
    return this.assertCallerOwnsAddress(user, address, {
      paramName: "address",
      allowSupportAccess: access === "read",
      deniedMessage: "Cannot access another account's notifications",
    });
  }

  /**
   * List marketplace listings
   */
  @Get("listings")
  async getListings(
    @Query("status") status?: string,
    @Query("seller") seller?: string,
    @Query("chainId") chainIdStr?: string,
    @Query("artistId") artistId?: string,
    @Query("releaseId") releaseId?: string,
    @Query("genre") genre?: string,
    @Query("search") search?: string,
    @Query("sortBy") sortBy?: string,
    @Query("minPrice") minPrice?: string,
    @Query("maxPrice") maxPrice?: string,
    @Query("excludeSeller") excludeSeller?: string,
    @Query("limit") limitStr?: string,
    @Query("offset") offsetStr?: string,
    @Query("stemId") stemId?: string,
    @Query("source") source?: string,
  ) {
    if (source !== undefined && source !== "" && !isStemSource(source)) {
      throw new BadRequestException("source must be official or separated");
    }
    const chainId = chainIdStr ? parseInt(chainIdStr) : undefined;
    const limit = limitStr ? parseInt(limitStr) : 20;
    const offset = offsetStr ? parseInt(offsetStr) : 0;

    const listings = await this.contractsService.getListings({
      status,
      sellerAddress: seller,
      chainId,
      stemId,
      artistId,
      releaseId,
      genre,
      search: search?.trim() || undefined,
      sortBy,
      minPrice,
      maxPrice,
      excludeSellerAddress: excludeSeller?.toLowerCase(),
      source: source ? (source as StemSourceValue) : undefined,
      limit,
      offset,
    });

    const stemIds = Array.from(
      new Set(
        listings
          .map((listing) => listing.stem?.id)
          .filter((stemId): stemId is string => Boolean(stemId)),
      ),
    );
    const tierListingRows = stemIds.length
      ? await prisma.stemListing.findMany({
        where: {
          stemId: { in: stemIds },
          status: "active",
          amount: { gt: 0 },
          expiresAt: { gt: new Date() },
          licenseType: {
            in: [LicenseType.personal, LicenseType.remix, LicenseType.commercial],
          },
        },
        select: {
          stemId: true,
          listingId: true,
          licenseType: true,
        },
        orderBy: { listedAt: "desc" },
      })
      : [];
    const tierListingsByStem = new Map<string, Partial<Record<"personal" | "remix" | "commercial", string>>>();
    for (const row of tierListingRows) {
      if (!row.stemId) continue;
      const tierMap = tierListingsByStem.get(row.stemId) ?? {};
      if (row.licenseType === "personal" || row.licenseType === "remix" || row.licenseType === "commercial") {
        tierMap[row.licenseType] ??= row.listingId.toString();
      }
      tierListingsByStem.set(row.stemId, tierMap);
    }

    return {
      listings: listings.map((l) => {
        const stem = l.stem;
        const track = stem?.track;
        const release = track?.release;

        // Artwork logic: Stem > Release URL > Release blob endpoint > Default
        let artworkUrl = this.toRelativeUrl(stem?.artworkUrl || release?.artworkUrl);

        // If no direct URL but release has artwork data, use the catalog endpoint
        if (!artworkUrl && release?.id && release?.artworkMimeType) {
          artworkUrl = `/catalog/releases/${release.id}/artwork`;
        }

        if (!artworkUrl) {
          artworkUrl = `/default-stem-cover.png`;
        }

        return {
          listingId: l.listingId.toString(),
          tokenId: l.tokenId.toString(),
          chainId: l.chainId,
          seller: l.sellerAddress,
          price: l.pricePerUnit,
          paymentToken: l.paymentToken,
          licenseType: l.licenseType,
          royaltyBps: stem?.nftMint?.royaltyBps ?? null,
          amount: l.amount.toString(),
          status: l.status,
          expiresAt: l.expiresAt.toISOString(),
          tierListings: stem?.id ? tierListingsByStem.get(stem.id) ?? null : null,
          stem: stem
            ? {
              id: stem.id,
              title: stem.title || `${stem.type.charAt(0).toUpperCase() + stem.type.slice(1)} Stem`,
              type: stem.type,
              ...stemSourceFields(stem),
              track: track?.title || "Unknown Track",
              artist: release?.primaryArtist || "Unknown Artist",
              trackId: track?.id,
              releaseId: release?.id,
              artistId: release?.artistId,
              artworkUrl,
              uri: this.toRelativeUrl(stem.uri, stem.id),
              isAiGenerated: release?.type === 'ai_generated' || !!track?.generationMetadata,
              generationProvider: (track?.generationMetadata as any)?.provider,
              aiDisclosure: track ? toAiDisclosureRecord(track) : undefined,
            }
            : null,
        };
      }),
      total: listings.length,
      limit,
      offset,
    };
  }

  /**
   * ADR-LD-11 §2 (#3134): a separated part is not listed for personal use,
   * which would be a paid download. The stem is the one the token was minted
   * for; the body's `stemId` only helps before the mint is indexed. When the
   * stem is not known yet the intent is stored and the indexer decides.
   */
  private async assertTiersListableForStem(
    body: { tokenId?: string; stemId?: string },
    licenseTypes: readonly string[],
  ): Promise<void> {
    const tokenId = typeof body.tokenId === "string" && /^\d+$/.test(body.tokenId) ? body.tokenId : null;
    const namedStemId = typeof body.stemId === "string" && body.stemId ? body.stemId : null;
    const select = { type: true, source: true } as const;
    // Judged on the stem the token was minted for and on the stem the client
    // names, as the indexer will: naming another stem never makes a separated
    // part listable.
    let stems = await prisma.stem.findMany({
      where: {
        OR: [
          ...(tokenId
            ? [{ nftMint: { tokenId: BigInt(tokenId), chainId: resolveIndexerChainId() } }]
            : []),
          ...(namedStemId ? [{ id: namedStemId }] : []),
        ],
      },
      select,
    });
    if (stems.length === 0 && tokenId) {
      // Same last resort as the indexer, for a token with no mint record yet.
      stems = await prisma.stem.findMany({ where: { ipnftId: tokenId }, select, take: 1 });
    }
    const refused = stems.some((stem) =>
      licenseTypes.some((licenseType) => !isTierListableForStem(stem, licenseType)),
    );
    if (refused) {
      throw new BadRequestException({
        code: SEPARATED_STEM_NOT_SOLD_CODE,
        message: SEPARATED_STEM_PERSONAL_LISTING_MESSAGE,
      });
    }
  }

  /**
   * Get owner-visible marketplace listing inventory.
   * GET /api/metadata/listings/owner/:seller
   */
  @UseGuards(AuthGuard("jwt"))
  @Get("listings/owner/:seller")
  async getOwnerListings(
    @Request() req: SignedInRequest,
    @Param("seller") seller: string,
    @Query("chainId") chainIdStr?: string,
    @Query("lifecycle") lifecycle?: "all" | "active" | "expiring_soon" | "expired" | "sold" | "cancelled" | "stale",
    @Query("search") search?: string,
    @Query("sortBy") sortBy?: string,
    @Query("limit") limitStr?: string,
    @Query("offset") offsetStr?: string,
  ) {
    const listingsAccess = await this.assertCanAccessOwnerListings(req.user, seller);
    // #2380: an admin reading another seller's inventory is recorded; a seller's own read is not.
    if (listingsAccess === "support") {
      await auditAdminBranch(req.user, "seller_listings.support_viewed", { detail: { seller: auditRef(seller.toLowerCase()) } });
    }
    const chainId = chainIdStr ? parseInt(chainIdStr) : undefined;
    const limit = Math.min(parseInt(limitStr || "50"), 100);
    const offset = parseInt(offsetStr || "0");

    const listings = await this.contractsService.getOwnerListings({
      sellerAddress: seller,
      chainId,
      lifecycle: lifecycle ?? "all",
      search: search?.trim() || undefined,
      sortBy,
      limit,
      offset,
    });

    return {
      listings: listings.map((listing) => this.toListingResponse(listing, true)),
      total: listings.length,
      limit,
      offset,
    };
  }

  private async assertCanAccessOwnerListings(user: any, seller: string): Promise<"owner" | "support"> {
    const requestedSeller = seller.toLowerCase();
    const userId = user?.userId?.toLowerCase();
    if (!userId) {
      throw new ForbiddenException("Authentication required");
    }
    if (userId === requestedSeller) {
      return "owner";
    }

    const linkedWallet = await prisma.wallet.findFirst({
      where: {
        OR: [
          {
            address: { equals: requestedSeller, mode: "insensitive" },
            ownerAddress: { equals: userId, mode: "insensitive" },
          },
          {
            address: { equals: userId, mode: "insensitive" },
            ownerAddress: { equals: requestedSeller, mode: "insensitive" },
          },
        ],
      },
      select: { id: true },
    });
    if (linkedWallet) return "owner";
    if (user.role === "admin") return "support";
    throw new ForbiddenException("Cannot access another seller's listing inventory");
  }

  /**
   * Get listing by ID
   * GET /api/metadata/listings/:chainId/:listingId
   */
  @Get("listings/:chainId/:listingId")
  async getListingById(
    @Param("chainId") chainIdStr: string,
    @Param("listingId") listingIdStr: string
  ) {
    const chainId = parseInt(chainIdStr);
    const listingId = BigInt(listingIdStr);

    const listing = await this.contractsService.getListingById(listingId, chainId);

    if (!listing || !isPubliclyPurchasableListing(listing)) {
      throw new NotFoundException(`Listing ${listingId} not found on chain ${chainId}`);
    }

    const stem = listing.stem;
    const track = stem?.track;
    const release = track?.release;

    return {
      listingId: listing.listingId.toString(),
      tokenId: listing.tokenId.toString(),
      chainId: listing.chainId,
      seller: listing.sellerAddress,
      price: listing.pricePerUnit,
      amount: listing.amount.toString(),
      paymentToken: listing.paymentToken,
      licenseType: listing.licenseType,
      royaltyBps: stem?.nftMint?.royaltyBps ?? null,
      status: listing.status,
      expiresAt: listing.expiresAt.toISOString(),
      listedAt: listing.listedAt.toISOString(),
      soldAt: listing.soldAt?.toISOString(),
      stem: stem
        ? {
          id: stem.id,
          title: stem.title,
          type: stem.type,
          ...stemSourceFields(stem),
          uri: this.toRelativeUrl(stem.uri, stem.id),
          track: track?.title,
          artist: release?.primaryArtist,
          artistId: release?.artistId,
          releaseId: release?.id,
          artworkUrl: this.toRelativeUrl(stem.artworkUrl || release?.artworkUrl),
        }
        : null,
      purchases: listing.purchases.map((p) => ({
        buyer: p.buyerAddress,
        amount: p.amount.toString(),
        totalPaid: p.totalPaid,
        licenseType: p.licenseType,
        purchasedAt: p.purchasedAt.toISOString(),
      })),
    };
  }

  private toListingResponse(
    listing: {
      id?: string;
      listingId: bigint;
      tokenId: bigint;
      chainId?: number;
      contractAddress?: string;
      sellerAddress: string;
      pricePerUnit: string;
      amount: bigint;
      paymentToken: string;
      licenseType: LicenseType;
      status: string;
      lifecycleStatus?: string;
      expiresAt: Date;
      listedAt?: Date;
      soldAt?: Date | null;
      cancelledAt?: Date | null;
      stem?: {
        id: string;
        title: string | null;
        type: string;
        uri?: string | null;
        artworkUrl?: string | null;
        track?: {
          id?: string;
          title: string;
          generationMetadata?: unknown;
          aiDisclosureLevel: AiDisclosureLevel;
          aiContributionFacets: string[];
          aiDisclosureSource: string;
          aiDisclosureVersion: string | null;
          aiDeclaredAt: Date | null;
          release?: {
            id: string;
            title?: string;
            primaryArtist?: string | null;
            artistId?: string | null;
            artworkUrl?: string | null;
            artworkMimeType?: string | null;
            type?: string | null;
          } | null;
        } | null;
        nftMint?: {
          royaltyBps: number;
          creatorAddress?: string;
        } | null;
      } | null;
    },
    includeOwnerFields = false,
  ) {
    const stem = listing.stem;
    const track = stem?.track;
    const release = track?.release;
    let artworkUrl = this.toRelativeUrl(stem?.artworkUrl || release?.artworkUrl);
    if (!artworkUrl && release?.id && release?.artworkMimeType) {
      artworkUrl = `/catalog/releases/${release.id}/artwork`;
    }
    if (!artworkUrl) {
      artworkUrl = `/default-stem-cover.png`;
    }

    const durationDays = listing.listedAt
      ? Math.max(1, Math.round((listing.expiresAt.getTime() - listing.listedAt.getTime()) / 86_400_000))
      : undefined;
    const lifecycleStatus = listing.lifecycleStatus ?? listing.status;
    // A license is a receipt tied to its buyer: only the stem's creator lists
    // it again. A buyer's older resale listing can be cancelled, not relisted
    // or edited. With no recorded mint the seller is taken for the creator.
    const sellerIsCreator = isSellerStemCreator(listing.sellerAddress, stem?.nftMint?.creatorAddress);
    const offeredTier =
      isListableLicenseTier(listing.licenseType) && isTierListableForStem(stem, listing.licenseType);
    const relistable =
      includeOwnerFields &&
      sellerIsCreator &&
      ["expired", "cancelled"].includes(lifecycleStatus) &&
      // A refused listing (fully AI-generated track) cannot be relisted.
      listing.status !== REFUSED_LISTING_STATUS &&
      // Nor can a tier that is by request only (#3133), or the Personal tier
      // of a separated part (#3134).
      offeredTier &&
      listing.amount > 0n;
    // A tier Resonate stopped offering (by request since #3133, the Personal
    // tier of a separated part since #3134) is hidden here but may still be
    // open on the chain: the seller is offered the cancel action to close it.
    const openOnChain =
      includeOwnerFields &&
      listing.status === REFUSED_LISTING_STATUS &&
      !offeredTier &&
      listing.amount > 0n &&
      listing.expiresAt.getTime() > Date.now();

    return {
      id: listing.id,
      listingId: listing.listingId.toString(),
      tokenId: listing.tokenId.toString(),
      chainId: listing.chainId,
      contractAddress: listing.contractAddress,
      seller: listing.sellerAddress,
      price: listing.pricePerUnit,
      paymentToken: listing.paymentToken,
      licenseType: listing.licenseType,
      royaltyBps: stem?.nftMint?.royaltyBps ?? null,
      amount: listing.amount.toString(),
      status: listing.status,
      lifecycleStatus,
      expiresAt: listing.expiresAt.toISOString(),
      listedAt: listing.listedAt?.toISOString(),
      soldAt: listing.soldAt?.toISOString(),
      cancelledAt: listing.cancelledAt?.toISOString(),
      durationDays,
      relistable,
      ...(includeOwnerFields ? { sellerIsCreator, openOnChain } : {}),
      stem: stem
        ? {
          id: stem.id,
          title: stem.title || `${stem.type.charAt(0).toUpperCase() + stem.type.slice(1)} Stem`,
          type: stem.type,
          ...stemSourceFields(stem),
          track: track?.title || "Unknown Track",
          artist: release?.primaryArtist || "Unknown Artist",
          trackId: track?.id,
          releaseId: release?.id,
          artistId: release?.artistId,
          artworkUrl,
          uri: this.toRelativeUrl(stem.uri, stem.id),
          isAiGenerated: release?.type === "ai_generated" || !!track?.generationMetadata,
          generationProvider: (track?.generationMetadata as any)?.provider,
          aiDisclosure: track ? toAiDisclosureRecord(track) : undefined,
        }
        : null,
    };
  }

  /**
   * Get royalty earnings for an artist
   * GET /api/metadata/earnings/:address
   */
  @Get("earnings/:address")
  async getEarnings(@Param("address") address: string) {
    const earnings = await this.contractsService.getArtistEarnings(address);

    // Format wei to ETH with decimal precision (avoid integer division truncation)
    const totalWei = BigInt(earnings.totalWei);
    const wholePart = totalWei / BigInt(1e18);
    const fracPart = totalWei % BigInt(1e18);
    const fracStr = fracPart.toString().padStart(18, "0").replace(/0+$/, "");
    const totalEth = fracStr.length > 0 ? `${wholePart}.${fracStr}` : wholePart.toString();

    return {
      address,
      totalWei: earnings.totalWei,
      totalEth,
      totalPayments: earnings.totalPayments,
      recentPayments: earnings.payments.map((p) => ({
        tokenId: p.tokenId.toString(),
        amount: p.amount,
        paidAt: p.paidAt.toISOString(),
        transactionHash: p.transactionHash,
      })),
    };
  }

  // ============ CONTENT PROTECTION ROUTES ============

  /**
   * Get all stakes for a wallet address
   * GET /api/metadata/stakes/:owner
   */
  @Get("stakes/:owner")
  async getStakesByOwner(@Param("owner") owner: string) {
    const stakes = await this.contractsService.getStakesByOwner(owner);
    // #1759: claim deadline, dispute lock and claimability come live from the
    // contract, so the wallet only offers Claim when the transaction can succeed.
    const claimStates = await this.contractsService.getStakeClaimStates(stakes);

    return {
      owner: owner.toLowerCase(),
      total: stakes.length,
      stakes: stakes.map((s) => {
        const claim = claimStates.get(`${s.chainId}:${s.tokenId}`);
        return {
          tokenId: s.tokenId.toString(),
          chainId: s.chainId,
          amount: s.amount,
          // `amount` is in base units of this asset (e.g. 5_000_000 for 5 USDC).
          assetSymbol: s.paymentAssetSymbol,
          assetDecimals: s.paymentAssetDecimals,
          assetToken: s.paymentToken,
          amountUsd: s.canonicalAmountUsd ?? null,
          active: s.active,
          depositedAt: s.depositedAt.toISOString(),
          refundedAt: s.refundedAt?.toISOString() || null,
          slashedAt: s.slashedAt?.toISOString() || null,
          transactionHash: s.transactionHash,
          releaseTitle: (s as any).releaseTitle || null,
          claimableAt: claim?.claimableAt ?? null,
          failSafeAt: claim?.failSafeAt ?? null,
          locked: claim?.locked ?? null,
          claimable: claim?.claimable ?? false,
        };
      }),
    };
  }

  /**
   * Get aggregate staking analytics for an owner
   * GET /api/metadata/stakes/analytics/:owner
   */
  @Get("stakes/analytics/:owner")
  async getStakeAnalytics(@Param("owner") owner: string) {
    const stakes = await this.contractsService.getStakesByOwner(owner);

    const active = stakes.filter(s => s.active);
    const slashed = stakes.filter(s => !!(s as any).slashedAt);
    const refunded = stakes.filter(s => !!(s as any).refundedAt);

    // Stakes are paid in different assets (stablecoins with 6 decimals, ETH
    // with 18), so base-unit amounts must never be summed across assets.
    // Totals are grouped per asset; `totalStaked`/`totalSlashed` stay as the
    // native-ETH subtotal for older clients.
    const totalStakedByAsset = sumStakesByAsset(active);
    const totalSlashedByAsset = sumStakesByAsset(slashed);
    const nativeTotal = (groups: StakeAssetTotal[]) =>
      groups.find((g) => g.assetToken === NATIVE_STAKE_TOKEN)?.amount ?? "0";

    return {
      owner: owner.toLowerCase(),
      totalStaked: nativeTotal(totalStakedByAsset),
      totalSlashed: nativeTotal(totalSlashedByAsset),
      totalStakedByAsset,
      totalSlashedByAsset,
      counts: {
        total: stakes.length,
        active: active.length,
        slashed: slashed.length,
        refunded: refunded.length,
      },
      stakes: stakes.map((s) => ({
        releaseTitle: (s as any).releaseTitle || null,
        amount: s.amount,
        assetSymbol: s.paymentAssetSymbol,
        assetDecimals: s.paymentAssetDecimals,
        assetToken: s.paymentToken,
        amountUsd: s.canonicalAmountUsd ?? null,
        active: s.active,
        depositedAt: s.depositedAt.toISOString(),
        slashedAt: s.slashedAt?.toISOString() || null,
        refundedAt: s.refundedAt?.toISOString() || null,
      })),
    };
  }

  /**
   * Get content protection status for a release
   * GET /api/metadata/content-protection/release/:releaseId
   */
  @Get("content-protection/release/:releaseId")
  async getContentProtectionByRelease(@Param("releaseId") releaseId: string) {
    const result = await this.contractsService.getContentProtectionByRelease(releaseId);

    if (!result) {
      throw new NotFoundException(`Release ${releaseId} not found`);
    }

    return result;
  }

  // ============ DISPUTE & CURATION ROUTES ============

  /**
   * Get disputes for a token
   * GET /api/metadata/disputes/token/:tokenId
   */
  @Get("disputes/token/:tokenId")
  async getDisputesByToken(@Param("tokenId") tokenId: string) {
    return this.contractsService.getDisputesByToken(tokenId);
  }

  /**
   * Get disputes filed by a reporter
   * GET /api/metadata/disputes/reporter/:address
   */
  @Get("disputes/reporter/:address")
  async getDisputesByReporter(@Param("address") address: string) {
    return this.contractsService.getDisputesByReporter(address.toLowerCase());
  }

  /**
   * Get disputes against a creator
   * GET /api/metadata/disputes/creator/:address
   */
  @Get("disputes/creator/:address")
  async getDisputesByCreator(@Param("address") address: string) {
    return this.contractsService.getDisputesByCreator(address.toLowerCase());
  }

  /**
   * Get disputes assigned to a juror
   * GET /api/metadata/disputes/juror/:address
   */
  @Get("disputes/juror/:address")
  async getDisputesForJuror(@Param("address") address: string) {
    return this.contractsService.getDisputesForJuror(address.toLowerCase());
  }

  /**
   * File a new dispute
   * POST /api/metadata/disputes
   */
  @UseGuards(AuthGuard("jwt"))
  @Post("disputes")
  async fileDispute(
    @Request() req: SignedInRequest,
    @Body()
    body: {
      tokenId: string;
      chainId?: number;
      reporterAddr: string;
      evidenceURI?: string;
      counterStake: string;
      narrativeSummary?: string;
      primaryEvidence?: RightsEvidenceDraftInput;
    },
  ) {
    // The column is a 32-bit integer.
    if (body.chainId != null && !(Number.isInteger(body.chainId) && body.chainId > 0 && body.chainId <= 2_147_483_647)) {
      throw new BadRequestException("chainId must be a valid chain number");
    }
    if (
      !body.tokenId ||
      !body.reporterAddr ||
      (!body.evidenceURI && !body.primaryEvidence)
    ) {
      throw new BadRequestException("Missing required fields");
    }
    await this.assertActsAsSelf(req, body.reporterAddr, "reporterAddr");
    // The reporting limit is checked inside the filing, across the whole account.
    const accountAddresses = await this.contractsService.getCallerWalletAddresses(req.user.userId);
    return this.contractsService.createDispute(body, { accountAddresses });
  }

  /**
   * Create a typed evidence bundle that can attach to uploads, releases,
   * tracks, or disputes before and after a formal dispute exists.
   * POST /api/metadata/evidence/bundles
   */
  @UseGuards(AuthGuard("jwt"))
  @Post("evidence/bundles")
  async createEvidenceBundle(
    @Request() req: SignedInRequest,
    @Body() body: RightsEvidenceBundleInput,
  ) {
    if (!body?.subjectType || !body?.subjectId || !body?.submittedByRole || !body?.purpose) {
      throw new BadRequestException("Missing required fields");
    }

    const callerAddress = String(req?.user?.userId || "").toLowerCase();
    const callerRole = String(req?.user?.role || "listener").toLowerCase();
    const requestedRole = body.submittedByRole;
    const privilegedRoles = new Set(["ops", "system", "trusted_source"]);

    if (privilegedRoles.has(requestedRole) && callerRole !== "admin") {
      throw new ForbiddenException("Only admins can submit privileged evidence roles");
    }

    if (!privilegedRoles.has(requestedRole) && !["creator", "reporter"].includes(requestedRole)) {
      throw new ForbiddenException("Unsupported evidence role for this account");
    }

    const submittedByAddress = (body.submittedByAddress || callerAddress).toLowerCase();
    if (!privilegedRoles.has(requestedRole) && submittedByAddress !== callerAddress) {
      throw new ForbiddenException("Evidence bundles can only be submitted for the authenticated wallet");
    }

    if (body.subjectType === "dispute" && !privilegedRoles.has(requestedRole)) {
      await this.contractsService.assertCanAttachDisputeEvidence(body.subjectId, requestedRole, submittedByAddress);
    }

    const bundle = await this.contractsService.createEvidenceBundle({
      ...body,
      submittedByAddress,
    });
    await this.rightsRouteReassessmentService.createReassessmentFromEvidenceBundle(bundle);
    // #2380: only an admin can get here with a privileged evidence role (ops, system,
    // trusted source); that is an admin action taken inside a user-facing route.
    if (privilegedRoles.has(requestedRole)) {
      await auditAdminBranch(req.user, "rights_evidence.privileged_submitted", {
        detail: {
          evidenceRole: auditCode(requestedRole, ["ops", "system", "trusted_source"] as const),
          subjectType: auditRef(body.subjectType),
          subjectId: auditRef(body.subjectId),
        },
      });
    }
    return bundle;
  }

  /**
   * Create a manual route reassessment for a release (admin).
   * POST /api/metadata/rights-reassessments/releases/:releaseId
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Post("rights-reassessments/releases/:releaseId")
  @AdminAudit("rights_reassessment.created", (c) => ({ detail: { releaseId: auditRef(c.params.releaseId) } }))
  async createRightsRouteReassessment(
    @Request() req: SignedInRequest,
    @Param("releaseId") releaseId: string,
    @Body() body: CreateRightsRouteReassessmentDto,
  ) {
    return this.rightsRouteReassessmentService.createReassessment({
      releaseId,
      trigger: body?.trigger || "manual_review",
      reason: body?.reason,
      recommendedRoute: body?.recommendedRoute,
      actorAddress: String(req?.user?.userId || "").toLowerCase(),
      evidenceSubjectType: body?.evidenceSubjectType,
      evidenceSubjectId: body?.evidenceSubjectId,
      trustedSourceLinkId: body?.trustedSourceLinkId,
      rightsUpgradeRequestId: body?.rightsUpgradeRequestId,
      flags: body?.flags,
    });
  }

  /**
   * Create policy-driven audit samples for low-friction routes (admin).
   * POST /api/metadata/rights-reassessments/audit-sample
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Post("rights-reassessments/audit-sample")
  @AdminAudit("rights_reassessment.audit_sampled", (c) => ({ detail: { limit: auditNumber(auditBody(c).limit) } }))
  async sampleRightsRouteAudits(
    @Request() req: SignedInRequest,
    @Body() body: { limit?: number; reason?: string },
  ) {
    return this.rightsRouteReassessmentService.sampleLowFrictionAudits({
      limit: body?.limit,
      reason: body?.reason,
      actorAddress: String(req?.user?.userId || "").toLowerCase(),
    });
  }

  /**
   * List pending rights-route reassessments for ops review (admin).
   * GET /api/metadata/rights-reassessments/pending
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Get("rights-reassessments/pending")
  @AdminAudit("rights_reassessments.viewed")
  async listPendingRightsRouteReassessments(@Query("limit") limitStr?: string) {
    const limit = Math.min(parseInt(limitStr || "20", 10) || 20, 100);
    return this.rightsRouteReassessmentService.listPendingReassessments(limit);
  }

  /**
   * List route reassessment history for a release visible to owner/admin.
   * GET /api/metadata/rights-reassessments/releases/:releaseId
   */
  @UseGuards(AuthGuard("jwt"))
  @Get("rights-reassessments/releases/:releaseId")
  async listRightsRouteReassessmentHistory(
    @Request() req: SignedInRequest,
    @Param("releaseId") releaseId: string,
  ) {
    return this.rightsRouteReassessmentService.listReleaseHistory(
      releaseId,
      String(req?.user?.userId || "").toLowerCase(),
      String(req?.user?.role || "listener").toLowerCase(),
      req?.user,
    );
  }

  /**
   * Review or apply a route reassessment (admin).
   * PATCH /api/metadata/rights-reassessments/:id/review
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Patch("rights-reassessments/:id/review")
  @AdminAudit("rights_reassessment.reviewed", (c) => ({ detail: { reassessmentId: auditRef(c.params.id), action: auditCode(auditBody(c).action, ["apply_route", "confirm_current", "dismiss"] as const) } }))
  async reviewRightsRouteReassessment(
    @Request() req: SignedInRequest,
    @Param("id") id: string,
    @Body() body: ReviewRightsRouteReassessmentDto,
  ) {
    if (!body?.action) {
      throw new BadRequestException("Review action is required");
    }
    return this.rightsRouteReassessmentService.reviewReassessment({
      reassessmentId: id,
      action: body.action,
      nextRoute: body.nextRoute,
      reason: body.reason,
      reviewedBy: String(req?.user?.userId || "").toLowerCase(),
    });
  }

  /**
   * Submit a trusted-source / distributor link request for the caller's artist profile.
   * POST /api/metadata/trusted-sources/link-requests
   */
  @UseGuards(AuthGuard("jwt"))
  @Post("trusted-sources/link-requests")
  async submitTrustedSourceLinkRequest(
    @Request() req: SignedInRequest,
    @Body() body: TrustedSourceLinkRequestDto,
  ) {
    return this.trustedSourceService.submitLinkRequest({
      requesterAddress: String(req?.user?.userId || "").toLowerCase(),
      requestedSourceType: body?.requestedSourceType,
      sourceName: body?.sourceName,
      sourceKey: body?.sourceKey,
      requestedTrustLevel: body?.requestedTrustLevel,
      proofSummary: body?.proofSummary,
      domain: body?.domain,
      feedUrl: body?.feedUrl,
      traceability: body?.traceability,
      evidences: body?.evidences || [],
    });
  }

  /**
   * List trusted-source link requests for the caller's artist profile.
   * GET /api/metadata/trusted-sources/link-requests/me
   */
  @UseGuards(AuthGuard("jwt"))
  @Get("trusted-sources/link-requests/me")
  async listMyTrustedSourceLinkRequests(@Request() req: SignedInRequest) {
    return this.trustedSourceService.listMyLinkRequests(
      String(req?.user?.userId || "").toLowerCase(),
    );
  }

  /**
   * List active/revoked trusted-source links for the caller's artist profile.
   * GET /api/metadata/trusted-sources/links/me
   */
  @UseGuards(AuthGuard("jwt"))
  @Get("trusted-sources/links/me")
  async listMyTrustedSourceLinks(@Request() req: SignedInRequest) {
    return this.trustedSourceService.listMyTrustedSourceLinks(
      String(req?.user?.userId || "").toLowerCase(),
    );
  }

  /**
   * List pending trusted-source link requests (admin).
   * GET /api/metadata/trusted-sources/link-requests/pending
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Get("trusted-sources/link-requests/pending")
  @AdminAudit("trusted_source_link_requests.viewed")
  async listPendingTrustedSourceLinkRequests(@Query("limit") limitStr?: string) {
    const limit = Math.min(parseInt(limitStr || "20", 10) || 20, 100);
    return this.trustedSourceService.listPendingLinkRequests(limit);
  }

  /**
   * Review a trusted-source link request (admin).
   * PATCH /api/metadata/trusted-sources/link-requests/:id/review
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Patch("trusted-sources/link-requests/:id/review")
  @AdminAudit("trusted_source_link.reviewed", (c) => ({ detail: { requestId: auditRef(c.params.id), action: auditCode(auditBody(c).action, ["under_review", "approve", "deny"] as const) } }))
  async reviewTrustedSourceLinkRequest(
    @Request() req: SignedInRequest,
    @Param("id") id: string,
    @Body() body: ReviewTrustedSourceLinkRequestDto,
  ) {
    if (!body?.action) {
      throw new BadRequestException("Review action is required");
    }
    return this.trustedSourceService.reviewLinkRequest({
      id,
      action: body.action,
      reviewedBy: String(req?.user?.userId || "").toLowerCase(),
      decisionReason: body.decisionReason,
      trustLevel: body.trustLevel,
      reviewState: body.reviewState,
    });
  }

  /**
   * Revoke an active trusted-source artist link (admin).
   * PATCH /api/metadata/trusted-sources/links/:id/revoke
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Patch("trusted-sources/links/:id/revoke")
  @AdminAudit("trusted_source_link.revoked", (c) => ({ detail: { linkId: auditRef(c.params.id) } }))
  async revokeTrustedSourceArtistLink(
    @Request() req: SignedInRequest,
    @Param("id") id: string,
    @Body() body: RevokeTrustedSourceLinkDto,
  ) {
    const revokedBy = String(req?.user?.userId || "").toLowerCase();
    const link = await this.trustedSourceService.revokeArtistLink({
      linkId: id,
      revokedBy,
      reason: body?.reason,
    });
    const reassessments =
      await this.rightsRouteReassessmentService.createTrustedSourceRevocationReassessments({
        linkId: link.id,
        artistId: link.artistId,
        sourceType: link.sourceType,
        revokedBy,
        reason: body?.reason,
      });
    return {
      ...link,
      reassessments,
    };
  }

  /**
   * Get the latest release rights-upgrade request visible to the owner/admin.
   * GET /api/metadata/release-rights/releases/:releaseId
   */
  @UseGuards(AuthGuard("jwt"))
  @Get("release-rights/releases/:releaseId")
  async getLatestReleaseRightsUpgradeRequest(
    @Request() req: SignedInRequest,
    @Param("releaseId") releaseId: string,
  ) {
    return this.contractsService.getLatestReleaseRightsUpgradeRequest(
      releaseId,
      String(req?.user?.userId || "").toLowerCase(),
      String(req?.user?.role || "listener").toLowerCase(),
      req?.user,
    );
  }

  /**
   * Submit or resubmit a creator rights-upgrade request for a restricted release.
   * POST /api/metadata/release-rights/releases/:releaseId/request
   */
  @UseGuards(AuthGuard("jwt"))
  @Post("release-rights/releases/:releaseId/request")
  async submitReleaseRightsUpgradeRequest(
    @Request() req: SignedInRequest,
    @Param("releaseId") releaseId: string,
    @Body() body: ReleaseRightsUpgradeRequestDto,
  ) {
    const request = await this.contractsService.submitReleaseRightsUpgradeRequest({
      releaseId,
      requesterAddress: String(req?.user?.userId || "").toLowerCase(),
      summary: body?.summary,
      requestedRoute: body?.requestedRoute,
      evidences: body?.evidences || [],
    });
    if (!request) {
      throw new NotFoundException("Release rights-upgrade request was not created");
    }
    const ensuredRequest = request as NonNullable<typeof request>;

    this.publishReleaseRightsRequestUpdated(ensuredRequest);
    await this.notifyAdminsOfReleaseRightsSubmission(ensuredRequest);

    return ensuredRequest;
  }

  /**
   * Get pending release rights-upgrade requests (admin queue).
   * GET /api/metadata/release-rights/requests/pending
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Get("release-rights/requests/pending")
  @AdminAudit("release_rights_requests.viewed")
  async listPendingReleaseRightsUpgradeRequests(@Query("limit") limitStr?: string) {
    const limit = Math.min(parseInt(limitStr || "20", 10) || 20, 100);
    return this.contractsService.listPendingReleaseRightsUpgradeRequests(limit);
  }

  /**
   * Get a single release rights-upgrade request with linked evidence (admin).
   * GET /api/metadata/release-rights/requests/:id
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Get("release-rights/requests/:id")
  @AdminAudit("release_rights_request.viewed", (c) => ({ detail: { requestId: auditRef(c.params.id) } }))
  async getReleaseRightsUpgradeRequest(@Param("id") id: string) {
    return this.contractsService.getReleaseRightsUpgradeRequestById(id);
  }

  /**
   * Review a release rights-upgrade request (admin).
   * PATCH /api/metadata/release-rights/requests/:id/review
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Patch("release-rights/requests/:id/review")
  @AdminAudit("release_rights_request.reviewed", (c) => ({
    detail: {
      requestId: auditRef(c.params.id),
      action: auditCode(auditBody(c).action, [
        "under_review",
        "more_evidence_requested",
        "approved_standard_escrow",
        "approved_trusted_fast_path",
        "denied",
      ] as const),
    },
  }))
  async reviewReleaseRightsUpgradeRequest(
    @Request() req: SignedInRequest,
    @Param("id") id: string,
    @Body() body: ReviewReleaseRightsUpgradeRequestDto,
  ) {
    if (!body?.action) {
      throw new BadRequestException("Review action is required");
    }

    const request = await this.contractsService.reviewReleaseRightsUpgradeRequest({
      requestId: id,
      action: body.action,
      reviewedBy: String(req?.user?.userId || "").toLowerCase(),
      decisionReason: body.decisionReason,
      note: body.note,
      evidences: body.evidences,
    });
    if (!request) {
      throw new NotFoundException("Release rights-upgrade request was not found");
    }
    const ensuredRequest = request as NonNullable<typeof request>;

    this.publishReleaseRightsRequestUpdated(ensuredRequest);
    await this.notifyCreatorOfReleaseRightsDecision(ensuredRequest);

    return ensuredRequest;
  }

  /**
   * Submit evidence to a dispute (its reporter or creator only)
   * POST /api/metadata/disputes/:id/evidence
   */
  @UseGuards(AuthGuard("jwt"))
  @Post("disputes/:id/evidence")
  async submitEvidence(
    @Request() req: SignedInRequest,
    @Param("id") id: string,
    @Body() body: SubmitDisputeEvidenceDto,
  ) {
    if (!body.submitter || !body.party || !body.evidenceURI) {
      throw new BadRequestException("Missing required fields");
    }
    await this.assertActsAsSelf(req, body.submitter, "submitter");
    return this.contractsService.submitDisputeEvidence(id, body);
  }

  /**
   * Resolve a dispute (admin)
   * PATCH /api/metadata/disputes/:id/resolve
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Patch("disputes/:id/resolve")
  @RequireStepUp()
  @AdminAudit("dispute.resolved", (c) => ({
    detail: {
      disputeId: auditRef(c.params.id),
      outcome: auditCode(auditBody(c).outcome, ["upheld", "rejected", "inconclusive"] as const),
    },
  }))
  async resolveDispute(
    @Param("id") id: string,
    @Body() body: { outcome: string },
  ) {
    if (!body.outcome || !["upheld", "rejected", "inconclusive"].includes(body.outcome)) {
      throw new BadRequestException("Invalid outcome. Must be: upheld, rejected, or inconclusive");
    }
    return this.contractsService.resolveDispute(id, body.outcome);
  }

  /**
   * Get pending disputes (admin queue)
   * GET /api/metadata/disputes/pending
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Get("disputes/pending")
  @AdminAudit("disputes.queue_viewed")
  async getPendingDisputes(@Query("limit") limitStr?: string) {
    const limit = Math.min(parseInt(limitStr || "20"), 100);
    return this.contractsService.getPendingDisputes(limit);
  }

  /**
   * Get single dispute detail with all evidence
   * GET /api/metadata/disputes/detail/:id
   */
  @Get("disputes/detail/:id")
  async getDisputeDetail(@Param("id") id: string) {
    return this.contractsService.getDisputeById(id);
  }

  /**
   * Mark dispute as under review (admin)
   * PATCH /api/metadata/disputes/:id/review
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Patch("disputes/:id/review")
  @AdminAudit("dispute.review_started", (c) => ({ detail: { disputeId: auditRef(c.params.id) } }))
  async markDisputeUnderReview(@Param("id") id: string) {
    return this.contractsService.markDisputeUnderReview(id);
  }

  /**
   * Escalate dispute into DAO jury arbitration (admin)
   * PATCH /api/metadata/disputes/:id/escalate-jury
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Patch("disputes/:id/escalate-jury")
  @AdminAudit("dispute.escalated_to_jury", (c) => ({ detail: { disputeId: auditRef(c.params.id) } }))
  async escalateDisputeToJury(
    @Param("id") id: string,
    @Body() body: EscalateDisputeToJuryDto,
  ) {
    if (!Array.isArray(body.jurors) || body.jurors.length < 3) {
      throw new BadRequestException("At least 3 jurors are required");
    }
    return this.contractsService.escalateDisputeToJury(id, body);
  }

  /**
   * Cast a jury vote on a dispute (as the signed-in juror)
   * PATCH /api/metadata/disputes/:id/jury-vote
   */
  @UseGuards(AuthGuard("jwt"))
  @Patch("disputes/:id/jury-vote")
  async castJuryVote(
    @Request() req: SignedInRequest,
    @Param("id") id: string,
    @Body() body: CastJuryVoteDto,
  ) {
    if (!body.jurorAddr || !["reporter", "creator"].includes(body.vote)) {
      throw new BadRequestException("Body must include jurorAddr and vote=reporter|creator");
    }
    await this.assertActsAsSelf(req, body.jurorAddr, "jurorAddr");
    return this.contractsService.castJuryVote(id, body);
  }

  /**
   * Finalize jury decision once majority or deadline is reached (admin)
   * PATCH /api/metadata/disputes/:id/finalize-jury
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Patch("disputes/:id/finalize-jury")
  @RequireStepUp()
  @AdminAudit("dispute.jury_finalized", (c) => ({ detail: { disputeId: auditRef(c.params.id) } }))
  async finalizeJuryDecision(@Param("id") id: string) {
    return this.contractsService.finalizeJuryDecision(id);
  }

  // ============ NOTIFICATION ENDPOINTS ============
  //
  // All notification routes require a JWT. `:address` must be one of the
  // caller's own addresses (wallet-auth userId, Wallet.address,
  // Wallet.ownerAddress); admin/operator may read (not modify) any address
  // for support.

  /**
   * Get notifications for a wallet
   * GET /api/metadata/notifications/:address
   */
  @UseGuards(AuthGuard("jwt"))
  @Get("notifications/:address")
  async getNotifications(
    @Request() req: SignedInRequest,
    @Param("address") address: string,
    @Query("limit") limitStr?: string,
    @Query("offset") offsetStr?: string,
  ) {
    await this.readNotificationsAccess(req, address);
    const limit = Math.min(parseInt(limitStr || "20"), 100);
    const offset = parseInt(offsetStr || "0");
    const [notifications, unreadCount] = await Promise.all([
      this.notificationService.getNotifications(address.toLowerCase(), limit, offset),
      this.notificationService.getUnreadCount(address.toLowerCase()),
    ]);
    return { notifications, unreadCount };
  }

  /**
   * Mark notification as read
   * PATCH /api/metadata/notifications/:id/read
   *
   * The notification must belong to one of the caller's own addresses;
   * otherwise 404, so the route never confirms that an id exists.
   */
  @UseGuards(AuthGuard("jwt"))
  @AllowWhileSuspended()
  @Patch("notifications/:id/read")
  async markNotificationRead(@Request() req: SignedInRequest, @Param("id") id: string) {
    const userId = typeof req?.user?.userId === "string" ? req.user.userId : "";
    if (!userId) {
      throw new ForbiddenException("Authentication required");
    }
    const owner = await this.notificationService.getNotificationWalletAddress(id);
    const ownAddresses = owner ? await this.contractsService.getCallerWalletAddresses(userId) : null;
    if (!owner || !ownAddresses?.has(owner.toLowerCase())) {
      throw new NotFoundException("Notification not found");
    }
    return this.notificationService.markAsRead(id);
  }

  /**
   * Mark all notifications as read for a wallet
   * PATCH /api/metadata/notifications/:address/read-all
   */
  @UseGuards(AuthGuard("jwt"))
  @AllowWhileSuspended()
  @Patch("notifications/:address/read-all")
  async markAllNotificationsRead(@Request() req: SignedInRequest, @Param("address") address: string) {
    await this.assertCanAccessNotifications(req?.user, address, "write");
    return this.notificationService.markAllAsRead(address.toLowerCase());
  }

  /**
   * Get notification preferences
   * GET /api/metadata/notifications/:address/preferences
   */
  @UseGuards(AuthGuard("jwt"))
  @Get("notifications/:address/preferences")
  async getNotificationPreferences(@Request() req: SignedInRequest, @Param("address") address: string) {
    await this.readNotificationsAccess(req, address);
    return this.notificationService.getPreferences(address.toLowerCase());
  }

  /**
   * Update notification preferences
   * PATCH /api/metadata/notifications/:address/preferences
   */
  @UseGuards(AuthGuard("jwt"))
  @Patch("notifications/:address/preferences")
  async updateNotificationPreferences(
    @Request() req: SignedInRequest,
    @Param("address") address: string,
    @Body() body: UpdateNotificationPreferencesDto,
  ) {
    await this.assertCanAccessNotifications(req?.user, address, "write");
    return this.notificationService.updatePreferences(address.toLowerCase(), body);
  }

  /**
   * Get curator leaderboard
   * GET /api/metadata/curators/leaderboard
   */
  @Get("curators/leaderboard")
  async getCuratorLeaderboard(@Query("limit") limitStr?: string) {
    const limit = Math.min(parseInt(limitStr || "20"), 100);
    return this.contractsService.getCuratorLeaderboard(limit);
  }

  /**
   * Get curator reporting policy
   * GET /api/metadata/curators/:address/reporting-policy
   */
  @Get("curators/:address/reporting-policy")
  async getCuratorReportingPolicy(@Param("address") address: string) {
    return this.curatorReputationService.getReportingPolicy(address.toLowerCase());
  }

  /**
   * Get human verification status
   * GET /api/metadata/curators/:address/verification
   */
  @Get("curators/:address/verification")
  async getCuratorVerificationStatus(@Param("address") address: string) {
    const profile = await this.curatorReputationService.getProfile(address.toLowerCase());
    return {
      ...profile.humanVerification,
      ...this.humanVerificationService.getClientConfig(),
    };
  }

  /**
   * Submit proof-of-humanity verification (for the caller's own address)
   * POST /api/metadata/curators/:address/verification
   */
  @UseGuards(AuthGuard("jwt"))
  @Post("curators/:address/verification")
  async verifyCuratorHumanity(
    @Request() req: SignedInRequest,
    @Param("address") address: string,
    @Body() body: VerifyCuratorHumanityDto,
  ) {
    await this.assertActsAsSelf(req, address, "address");
    const normalized = address.toLowerCase();
    const verification = await this.humanVerificationService.verify({
      walletAddress: normalized,
      provider: body.provider,
      proof: body.proof,
    });

    await this.curatorReputationService.saveHumanVerificationStatus(normalized, verification);
    return this.contractsService.getCuratorReputation(normalized);
  }

  /**
   * Get curator reputation/profile
   * GET /api/metadata/curators/:address
   */
  @Get("curators/:address")
  async getCuratorReputation(@Param("address") address: string) {
    return this.contractsService.getCuratorReputation(address.toLowerCase());
  }

  // ============ INDEXER MANAGEMENT ============
  // NOTE: declared BEFORE the parameterized routes below — NestJS registers
  // routes in declaration order, so "indexer/status" would otherwise be
  // shadowed by ":chainId/:tokenId" (chainId="indexer" → 500).

  /**
   * GET /metadata/indexer/status
   * Returns indexer state (enabled, last indexed block per chain)
   */
  @Get("indexer/status")
  async getIndexerStatus() {
    return this.indexerService.getStatus();
  }

  /**
   * POST /metadata/indexer/reset (admin only)
   * Reset indexer to reprocess from a specific block
   * Body: { chainId: number, fromBlock: number }
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Post("indexer/reset")
  @RequireStepUp()
  @AdminAudit("indexer.reset", (c) => ({ detail: { chainId: auditNumber(auditBody(c).chainId), fromBlock: auditNumber(auditBody(c).fromBlock) } }))
  async resetIndexer(@Body() body: { chainId: number; fromBlock: number }) {
    const { chainId, fromBlock } = body;
    this.logger.log(`Resetting indexer for chain ${chainId} to block ${fromBlock}`);
    await this.indexerService.resetIndexer(chainId, BigInt(fromBlock));
    return { success: true, chainId, fromBlock };
  }

  /**
   * POST /metadata/indexer/reindex-tx (admin only)
   * Manually index a specific transaction
   * Body: { txHash: string, chainId: number, force?: boolean }
   */
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles("admin")
  @Post("indexer/reindex-tx")
  @RequireStepUp()
  @AdminAudit("indexer.tx_reindexed", (c) => ({ detail: { chainId: auditNumber(auditBody(c).chainId), txHash: auditRef(auditBody(c).txHash), force: auditBoolean(auditBody(c).force) } }))
  async reindexTransaction(@Body() body: { txHash: string; chainId: number; force?: boolean }) {
    const { txHash, chainId, force } = body;
    this.logger.log(`Manually reindexing tx ${txHash} on chain ${chainId}${force ? " (force)" : ""}`);
    const result = await this.indexerService.indexTransaction(txHash, chainId, { force });
    return { success: true, ...result };
  }

  // ============ PARAMETERIZED ROUTES (must come after static routes) ============

  /**
   * Get contract metadata (collection info)
   * GET /api/metadata/:chainId/contract
   */
  @Get(":chainId/contract")
  async getContractMetadata(@Param("chainId") chainIdStr: string) {
    return {
      name: "Resonate Stems",
      description: "Audio stem NFTs from Resonate Protocol. Each stem represents a unique layer of music that can be licensed, remixed, and traded.",
      image: `${process.env.FRONTEND_URL || "https://resonate.audio"}/collection-image.png`,
      external_link: process.env.FRONTEND_URL || "https://resonate.audio",
      seller_fee_basis_points: 500, // 5% default royalty
      fee_recipient: process.env.PROTOCOL_FEE_RECIPIENT || "0x0000000000000000000000000000000000000000",
    };
  }

  /**
   * ERC-1155 Token URI endpoint
   * Returns OpenSea-compatible metadata JSON
   * 
   * GET /api/metadata/:chainId/:tokenId
   */
  @Get(":chainId/:tokenId")
  async getTokenMetadata(
    @Param("chainId") chainIdStr: string,
    @Param("tokenId") tokenIdStr: string
  ) {
    const chainId = parseInt(chainIdStr);
    const tokenId = BigInt(tokenIdStr);

    // Get NFT mint data with related stem info
    const nftData = await this.contractsService.getStemNftData(tokenId, chainId);

    if (!nftData) {
      throw new NotFoundException(`Token ${tokenId} not found on chain ${chainId}`);
    }

    const stem = nftData.stem;
    const track = stem?.track;
    const release = track?.release;
    const genMeta = (track?.generationMetadata as any) || null;

    // Build OpenSea-compatible metadata
    const properties: Record<string, any> = {
      creator: nftData.creatorAddress,
      royalty_bps: nftData.royaltyBps,
      remixable: nftData.remixable,
      chain_id: chainId,
      contract_address: nftData.contractAddress,
      // Catalog identifiers so app surfaces can resolve eligibility/licensing
      // for this token. Same public IDs the :chainId/stem/:stemId route and
      // the public listings payload already expose.
      stem_id: stem?.id,
      track_id: track?.id,
      release_id: release?.id,
      // Public AI disclosure level of the track. `all` (fully AI-generated)
      // is never sold, so app surfaces hide buy and list controls for it.
      ai_disclosure_level: track?.aiDisclosureLevel
        ? String(track.aiDisclosureLevel).toLowerCase()
        : undefined,
      // Where the audio comes from and the format a buyer receives (#1976).
      ...(stem ? this.sourceProperties(stem) : {}),
    };

    // Add generation provenance for AI-created stems
    if (genMeta) {
      properties.generation = {
        provider: genMeta.provider || 'lyria-002',
        prompt_hash: genMeta.prompt
          ? keccak256(toHex(genMeta.prompt))
          : undefined,
        seed: genMeta.seed,
        synthid: genMeta.synthIdPresent ?? false,
        generated_at: genMeta.generatedAt,
        cost_usd: genMeta.cost != null
          ? String(genMeta.cost)
          : undefined,
      };
    }

    const metadata = {
      name: stem?.title || track?.title || (stem?.type ? `${stem.type.charAt(0).toUpperCase() + stem.type.slice(1)} Stem` : `Stem #${tokenId}`),
      description: this.buildDescription(stem, track, release),
      image: this.toPublicUrl(stem?.artworkUrl || release?.artworkUrl) || `${process.env.FRONTEND_URL || "https://resonate.audio"}/default-stem-cover.png`,
      animation_url: this.animationUrl(stem),
      external_url: `${process.env.FRONTEND_URL || "https://resonate.audio"}/stem/${tokenId}`,
      attributes: this.buildAttributes(nftData, stem, track, release),
      properties,
    };

    return metadata;
  }

  /**
   * Get metadata by stemId (Used before token is centrally indexed)
   * GET /api/metadata/:chainId/stem/:stemId
   */
  @Get(":chainId/stem/:stemId")
  async getMetadataByStemId(
    @Param("chainId") chainIdStr: string,
    @Param("stemId") stemId: string
  ) {
    const stem = await this.contractsService.getStemData(stemId);

    if (!stem) {
      throw new NotFoundException(`Stem ${stemId} not found`);
    }

    const track = stem.track;
    const release = track?.release;
    const nftMint = stem.nftMint;

    return {
      name: stem.title || track?.title || `${stem.type.charAt(0).toUpperCase() + stem.type.slice(1)} Stem`,
      description: this.buildDescription(stem, track, release),
      image: this.toPublicUrl(stem.artworkUrl || release?.artworkUrl) || `${process.env.FRONTEND_URL || "https://resonate.audio"}/default-stem-cover.png`,
      animation_url: this.animationUrl(stem),
      external_url: `${process.env.FRONTEND_URL || "https://resonate.audio"}/stem/${stem.id}`,
      attributes: this.buildAttributes(nftMint, stem, track, release),
      properties: {
        creator: nftMint?.creatorAddress,
        type: stem.type,
        trackId: track?.id,
        releaseId: release?.id,
        ...this.sourceProperties(stem),
      }
    };
  }

  // ============ Helper Methods ============

  /**
   * Convert a DB-stored URI to a relative path for frontend consumption.
   * The frontend prepends its own API_BASE (e.g., http://localhost:3000).
   */
  private toRelativeUrl(uri?: string | null, stemId?: string): string | undefined {
    if (!uri) return undefined;

    // If stemId is provided, proxy through the backend for audio playback
    if (stemId) {
      return `/catalog/stems/${stemId}/preview`;
    }

    // Handle ipfs:// protocol — return absolute gateway URL
    if (uri.startsWith("ipfs://")) {
      return `https://ipfs.io/ipfs/${uri.replace("ipfs://", "")}`;
    }

    // Normalize Lighthouse gateway links
    if (uri.includes("gateway.lighthouse.storage/ipfs/")) {
      return uri.replace("https://gateway.lighthouse.storage/ipfs/", "https://ipfs.io/ipfs/");
    }

    // Strip any absolute backend URL prefix to make it relative
    if (uri.startsWith("http")) {
      try {
        const url = new URL(uri);
        return url.pathname + url.search;
      } catch {
        return uri;
      }
    }

    return uri;
  }

  /**
   * Convert a DB-stored URI to an absolute public URL for NFT metadata.
   * On-chain consumers (OpenSea, wallets) need full URLs.
   */
  /** `stem_source`, `stem_source_label`, `separation_model`, `mime_type`, `lossless` (#1976). */
  private sourceProperties(stem: any): Record<string, unknown> {
    const fields = stemSourceFields(stem);
    if (!fields.source) return {};
    return {
      stem_source: fields.source,
      stem_source_label: fields.sourceLabel,
      separation_model: fields.separationModel,
      lossless: fields.lossless,
      mime_type: fields.mimeType,
    };
  }

  /**
   * The audio URL in token metadata. An official stem is a lossless file buyers
   * pay for, so its metadata points at the public preview (an MP3 transcode),
   * never at the stored file (#1976).
   */
  private animationUrl(stem: any): string | undefined {
    if (stem?.source === "official" && stem?.id) {
      return `${process.env.BACKEND_URL || "http://localhost:3000"}/catalog/stems/${stem.id}/preview`;
    }
    return this.toPublicUrl(stem?.uri, stem?.id);
  }

  private toPublicUrl(uri?: string | null, stemId?: string): string | undefined {
    const relative = this.toRelativeUrl(uri, stemId);
    if (!relative) return undefined;

    // Already absolute (IPFS, etc)
    if (relative.startsWith("http")) return relative;

    // Prepend BACKEND_URL for relative paths
    return `${process.env.BACKEND_URL || "http://localhost:3000"}${relative}`;
  }

  private resolveContentProtectionAddress(chainId: number): Address {
    return this.resolveEnvAddress(chainId, "CONTENT_PROTECTION");
  }

  private resolveEnvAddress(chainId: number, prefix: "STEM_NFT" | "MARKETPLACE" | "CONTENT_PROTECTION"): Address {
    const keyPrefix =
      chainId === 11155111
        ? "SEPOLIA_"
        : chainId === 84532
          ? "BASE_SEPOLIA_"
          : "";
    const value =
      process.env[`${keyPrefix}${prefix}_ADDRESS`] ||
      process.env[`${prefix}_ADDRESS`] ||
      "0x0000000000000000000000000000000000000000";
    return value as Address;
  }

  private buildDescription(stem: any, track: any, release: any): string {
    const isAi = release?.type === 'ai_generated' || !!track?.generationMetadata;
    const parts: string[] = [];

    if (isAi) {
      parts.push('AI-Generated');
    }

    if (stem?.type) {
      parts.push(`${stem.type.charAt(0).toUpperCase() + stem.type.slice(1)} stem`);
    }

    if (track?.title) {
      parts.push(`from "${track.title}"`);
    }

    if (release?.primaryArtist) {
      parts.push(`by ${release.primaryArtist}`);
    }

    if (parts.length === 0) {
      return "Audio stem NFT from Resonate Protocol";
    }

    return parts.join(" ") + ". Licensed through Resonate Protocol.";
  }

  private buildAttributes(nftData: any, stem: any, track: any, release: any): Array<{ trait_type: string; value: any }> {
    const attributes: Array<{ trait_type: string; value: any }> = [];

    if (stem?.type) {
      attributes.push({ trait_type: "Type", value: stem.type });
    }

    const sourceFields = stem ? stemSourceFields(stem) : null;
    if (sourceFields?.sourceLabel) {
      attributes.push({ trait_type: "Source", value: sourceFields.sourceLabel });
    }

    if (release?.primaryArtist) {
      attributes.push({ trait_type: "Artist", value: release.primaryArtist });
    }

    if (release?.title) {
      attributes.push({ trait_type: "Release", value: release.title });
    }

    if (track?.title) {
      attributes.push({ trait_type: "Track", value: track.title });
    }

    if (release?.genre) {
      attributes.push({ trait_type: "Genre", value: release.genre });
    }

    if (stem?.durationSeconds) {
      attributes.push({
        trait_type: "Duration",
        value: Math.round(stem.durationSeconds),
      });
    }

    if (nftData) {
      attributes.push({
        trait_type: "Remixable",
        value: nftData.remixable ? "Yes" : "No",
      });

      attributes.push({
        trait_type: "Royalty",
        value: `${nftData.royaltyBps / 100}%`,
      });
    }

    if (stem?.storageProvider) {
      attributes.push({
        trait_type: "Storage",
        value: stem.storageProvider.toUpperCase(),
      });
    }

    // AI generation provenance attributes
    const genMeta = track?.generationMetadata as any;
    const isAi = release?.type === 'ai_generated' || !!genMeta;
    attributes.push({
      trait_type: "AI Generated",
      value: isAi ? "Yes" : "No",
    });

    if (isAi && genMeta?.provider) {
      attributes.push({
        trait_type: "AI Provider",
        value: genMeta.provider,
      });
    }

    if (isAi && genMeta?.synthIdPresent) {
      attributes.push({
        trait_type: "SynthID Verified",
        value: "Yes",
      });
    }

    return attributes;
  }

  /**
   * notify-listing writes listing intents for `sellerAddress`; only that
   * seller (one of the caller's own addresses) or admin/operator may do so.
   */
  /**
   * `"owner"` when the caller owns or manages the stem's release artist,
   * `"support"` when only their admin/operator role lets them link it (the
   * caller records that, #2380), `false` otherwise.
   */
  private async callerMayLinkStem(user: any, stemId: string): Promise<false | "owner" | "support"> {
    const support = isAdminOrOperatorRole(user?.role);
    const userId = typeof user?.userId === "string" ? user.userId : "";
    if (!userId) return false;
    const stem = await prisma.stem.findUnique({
      where: { id: stemId },
      select: {
        track: {
          select: {
            release: {
              select: {
                managementOwnerUserId: true,
                artist: { select: { userId: true, managementOwnerUserId: true } },
              },
            },
          },
        },
      },
    });
    const release = stem?.track?.release;
    if (!release) return support ? "support" : false;
    const owners = [release.managementOwnerUserId, release.artist?.userId, release.artist?.managementOwnerUserId]
      .filter((value): value is string => Boolean(value))
      .map((value) => value.toLowerCase());
    if (owners.includes(userId.toLowerCase())) return "owner";
    const ownAddresses = await this.contractsService.getCallerWalletAddresses(userId);
    if (owners.some((owner) => ownAddresses.has(owner))) return "owner";
    return support ? "support" : false;
  }

  /** `"support"` when only the admin/operator role let the caller name this seller (recorded by the caller, #2380). */
  private async assertCallerOwnsSellerAddress(user: any, sellerAddress: string): Promise<"owner" | "support"> {
    const userId = typeof user?.userId === "string" ? user.userId : "";
    if (!userId) {
      throw new ForbiddenException("Authentication required");
    }
    const ownAddresses = await this.contractsService.getCallerWalletAddresses(userId);
    if (ownAddresses.has(sellerAddress)) return "owner";
    if (isAdminOrOperatorRole(user.role)) return "support";
    throw new ForbiddenException("sellerAddress is not one of your addresses");
  }

  /**
   * POST /metadata/notify-listing
   * Frontend calls this after a successful on-chain mintAndList / list to
   * broadcast a WebSocket event to all connected clients immediately,
   * bypassing the indexer polling delay, and to record the listing intent
   * (license tier, payment asset) the on-chain Listed event does not carry.
   *
   * #2041: `tiers` describes several list() calls for the same token in one
   * transaction (one per license tier). When present, the top-level
   * licenseType/price/amount are ignored and one intent is stored per tier.
   * Requires a JWT; `sellerAddress` must be one of the caller's addresses.
   */
  @Post("notify-listing")
  @UseGuards(AuthGuard("jwt"))
  async notifyListingCreated(@Request() req: SignedInRequest, @Body() body: {
    tokenId?: string;
    chainId?: number | string;
    /** Required: the listing seller, one of the caller's own addresses. */
    sellerAddress?: string;
    price?: string;
    amount?: string;
    paymentToken?: string;
    durationSeconds?: string;
    transactionHash?: string;
    stemId?: string;
    licenseType?: "personal" | "remix";
    tiers?: NotifyListingTierInput[];
  }) {
    this.logger.log(`Notify listing: tokenId=${body?.tokenId}, stemId=${body?.stemId}`);
    // Validate and authorize before the best-effort block below so a bad body
    // is a 400 and a foreign seller a 403, with nothing written.
    if (typeof body?.sellerAddress !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(body.sellerAddress)) {
      throw new BadRequestException("sellerAddress must be a 0x-prefixed 20-byte hex address");
    }
    const seller = body.sellerAddress.toLowerCase();
    const tiers = parseNotifyListingTiers(body.tiers);
    if (!tiers) assertListableLicenseTier(body.licenseType, "licenseType");
    const sellerAccess = await this.assertCallerOwnsSellerAddress(req?.user, seller);
    // Checked once the caller is known to act for the seller, and only when
    // an intent will be stored: without one the indexer judges the listing on
    // the default tier.
    if (body.transactionHash && body.tokenId) {
      await this.assertTiersListableForStem(
        body,
        tiers ? tiers.map((tier) => tier.licenseType) : [body.licenseType ?? "personal"],
      );
    }
    // #2380: an admin/operator recording a listing intent for someone else's address (or
    // linking someone else's stem) is recorded once; an owner's own call is not.
    let supportRecorded = false;
    const recordSupport = async (stemId?: string) => {
      if (supportRecorded) return;
      supportRecorded = true;
      await auditAdminBranch(req.user, "listing_intent.support_recorded", {
        detail: { sellerAddress: auditRef(seller), stemId: auditRef(stemId) },
      });
    };
    if (sellerAccess === "support") await recordSupport(typeof body.stemId === "string" ? body.stemId : undefined);

    try {
      // Listing rows MUST be stamped with the same chainId the polling
      // indexer uses — Sold/Cancelled processing looks listings up by
      // (listingId, chainId), so a row written under any other chainId is
      // never marked sold and its purchases are never recorded. The
      // client-supplied chainId is only used as a sanity check.
      const notifiedChainId =
        typeof body.chainId === "number"
          ? body.chainId
          : body.chainId
            ? parseInt(body.chainId, 10)
            : NaN;
      const chainId = resolveIndexerChainId();
      if (Number.isFinite(notifiedChainId) && notifiedChainId !== chainId) {
        this.logger.warn(
          `notify-listing received chainId=${notifiedChainId} but the indexer watches chain ${chainId}; ` +
          `using ${chainId} for listing records (tx=${body.transactionHash})`,
        );
      }
      let reindexResult: { processed: number } | null = null;

      // Link stem to its NFT tokenId so the indexer can correlate
      // StemListed events (which carry tokenId) back to our stem record.
      // Only the stem's own artist (owner or manager) or an operator may link
      // it; a foreign caller is skipped, not refused, so its listing intents
      // still record (#2041).
      const stemAccess = body.stemId && body.tokenId ? await this.callerMayLinkStem(req?.user, body.stemId) : false;
      if (stemAccess === "support") await recordSupport(body.stemId);
      if (body.stemId && body.tokenId && stemAccess) {
        await prisma.stem.update({
          where: { id: body.stemId },
          data: { ipnftId: body.tokenId },
        }).catch((e) => this.logger.warn(`Failed to set ipnftId on stem: ${e}`));
      }
      // The stem this listing is recorded under: the one the token was minted
      // for, or, until the mint is indexed, a stem the caller may link. The
      // tiers of any other caller still record, without a stem.
      const mintedStemId =
        body.transactionHash && typeof body.tokenId === "string" && /^\d+$/.test(body.tokenId)
          ? await mintedStemIdForToken(BigInt(body.tokenId), chainId)
          : null;
      const linkedStemId = mintedStemId ?? (stemAccess && body.stemId ? body.stemId : null);
      if (body.transactionHash && body.tokenId) {
        const transactionHash = body.transactionHash;
        const tokenId = BigInt(body.tokenId);
        const intentTiers: Array<{
          licenseType: LicenseType;
          pricePerUnit?: string;
          amount?: string;
          logOrdinal: number | null;
          listingId: bigint | null;
        }> = tiers
          ? tiers.map((tier) => ({
            licenseType: tier.licenseType,
            pricePerUnit: tier.pricePerUnit,
            amount: tier.amount,
            logOrdinal: tier.ordinal,
            listingId: tier.listingId ?? null,
          }))
          : [{
            licenseType: (body.licenseType ?? "personal") as LicenseType,
            pricePerUnit: body.price,
            amount: body.amount,
            logOrdinal: null,
            listingId: null,
          }];

        // A tiers notify replaces every earlier intent of this seller for the
        // tx/token; a single-tier notify replaces the seller's other
        // single-tier intents, so a corrected retry wins.
        await prisma.$transaction(async (db) => {
          await db.stemListingIntent.deleteMany({
            where: tiers
              ? { transactionHash, tokenId, sellerAddress: seller }
              : {
                transactionHash,
                tokenId,
                sellerAddress: seller,
                logOrdinal: null,
                licenseType: { not: intentTiers[0].licenseType },
              },
          });
          for (const tier of intentTiers) {
            // Price and amount are recorded for reference only: indexed
            // listings always keep the on-chain values.
            const intentData = {
              stemId: linkedStemId,
              pricePerUnit: tier.pricePerUnit,
              amount: tier.amount ? BigInt(tier.amount) : undefined,
              paymentToken: body.paymentToken,
              logOrdinal: tier.logOrdinal,
              listingId: tier.listingId,
            };
            await db.stemListingIntent.upsert({
              where: {
                transactionHash_tokenId_sellerAddress_licenseType: {
                  transactionHash,
                  tokenId,
                  sellerAddress: seller,
                  licenseType: tier.licenseType,
                },
              },
              create: {
                transactionHash,
                tokenId,
                chainId,
                sellerAddress: seller,
                licenseType: tier.licenseType,
                ...intentData,
              },
              update: intentData,
            });
          }
        }).catch((e) => this.logger.warn(`Failed to store listing intent: ${e}`));

        // The Listed event may already be indexed (it can beat this call):
        // apply each tier to its own listing row.
        await reconcileIndexedListingsWithIntents({
          transactionHash,
          tokenId,
          chainId,
          logger: this.logger,
        }).catch((e) => this.logger.warn(`Failed to reconcile listing intent: ${e}`));

        try {
          reindexResult = await this.indexerService.indexTransaction(body.transactionHash, chainId);
        } catch (e) {
          this.logger.warn(`Failed to reindex listing transaction ${body.transactionHash} on chain ${chainId}: ${e}`);
        }
      }

      // Broadcast WebSocket notification for instant UI feedback.
      // Uses 'marketplace.listing_notify' (not 'contract.stem_listed')
      // so that only the WebSocket broadcast fires — no DB handler.
      // The actual DB listing is created by the indexer when it picks up
      // the on-chain StemListed event with the correct listing ID.
      // One notification per tier (#2041).
      const broadcastTiers = tiers ?? [{
        licenseType: body.licenseType ?? "personal",
        pricePerUnit: body.price,
        amount: body.amount,
      }];
      for (const tier of broadcastTiers) {
        this.eventBus.publish({
          eventName: "marketplace.listing_notify",
          eventVersion: 1,
          occurredAt: new Date().toISOString(),
          listingId: "pending",
          tokenId: body.tokenId || "0",
          chainId,
          sellerAddress: seller,
          amount: tier.amount || "1",
          pricePerUnit: tier.pricePerUnit || "10000000000000000",
          paymentToken: body.paymentToken,
          licenseType: tier.licenseType,
          stemId: linkedStemId ?? undefined,
          transactionHash: body.transactionHash,
        } as any);
      }

      this.logger.log(`Listing notification sent for stemId=${linkedStemId ?? "none"}, tokenId=${body.tokenId}.`);
      return {
        success: true,
        message: reindexResult
          ? "Notification sent and listing transaction reindexed"
          : "Notification sent, indexer will create listing",
        reindex: reindexResult,
      };
    } catch (error) {
      this.logger.error(`Failed to notify listing: ${error}`);
      return { success: false, error: String(error) };
    }
  }
}

/** One license tier of a multi-tier notify-listing body (#2041). */
export interface NotifyListingTierInput {
  licenseType: "personal" | "remix";
  pricePerUnit: string;
  amount: string;
  /** 0-based order of this token's list() calls inside the transaction. */
  ordinal: number;
  /** On-chain listing id, when the client read it from the receipt. */
  listingId?: string;
}

const NOTIFY_LISTING_TIER_LICENSES = new Set<string>(SELF_SERVE_LICENSE_TIERS);
// One above the tiers on offer, so a body that still names the Commercial
// tier gets the by-request refusal and not a length error.
const NOTIFY_LISTING_MAX_TIERS = SELF_SERVE_LICENSE_TIERS.length + 1;

/**
 * Business use is a request to the artist, never a listing (ADR-LD-12 §5,
 * #3133). A listing intent that names the Commercial tier is refused.
 */
export function assertListableLicenseTier(licenseType: unknown, field: string): void {
  if (licenseType === "commercial") {
    throw new BadRequestException({
      code: LICENSE_BY_REQUEST_CODE,
      message: `${field}: ${LICENSE_BY_REQUEST_MESSAGE}`,
    });
  }
}
const NUMERIC_STRING = /^\d+$/;

/**
 * Validates the optional `tiers` array of POST /metadata/notify-listing.
 * Returns undefined when the body uses the legacy single-tier shape.
 */
export function parseNotifyListingTiers(
  raw: unknown,
): Array<Omit<NotifyListingTierInput, "listingId" | "licenseType"> & {
  licenseType: LicenseType;
  listingId?: bigint;
}> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > NOTIFY_LISTING_MAX_TIERS) {
    throw new BadRequestException(
      `tiers must be an array of 1 to ${NOTIFY_LISTING_MAX_TIERS} entries`,
    );
  }
  const seenLicenses = new Set<string>();
  const seenOrdinals = new Set<number>();
  return raw.map((entry, index) => {
    if (!entry || typeof entry !== "object") {
      throw new BadRequestException(`tiers[${index}] must be an object`);
    }
    const tier = entry as Record<string, unknown>;
    assertListableLicenseTier(tier.licenseType, `tiers[${index}].licenseType`);
    if (typeof tier.licenseType !== "string" || !NOTIFY_LISTING_TIER_LICENSES.has(tier.licenseType)) {
      throw new BadRequestException(
        `tiers[${index}].licenseType must be one of personal, remix`,
      );
    }
    if (seenLicenses.has(tier.licenseType)) {
      throw new BadRequestException(`tiers[${index}].licenseType duplicates another tier`);
    }
    seenLicenses.add(tier.licenseType);
    if (typeof tier.ordinal !== "number" || !Number.isInteger(tier.ordinal) || tier.ordinal < 0) {
      throw new BadRequestException(`tiers[${index}].ordinal must be a non-negative integer`);
    }
    if (seenOrdinals.has(tier.ordinal)) {
      throw new BadRequestException(`tiers[${index}].ordinal duplicates another tier`);
    }
    seenOrdinals.add(tier.ordinal);
    if (typeof tier.pricePerUnit !== "string" || !NUMERIC_STRING.test(tier.pricePerUnit)) {
      throw new BadRequestException(`tiers[${index}].pricePerUnit must be a numeric string`);
    }
    if (typeof tier.amount !== "string" || !NUMERIC_STRING.test(tier.amount)) {
      throw new BadRequestException(`tiers[${index}].amount must be a numeric string`);
    }
    if (
      tier.listingId !== undefined &&
      (typeof tier.listingId !== "string" || !NUMERIC_STRING.test(tier.listingId))
    ) {
      throw new BadRequestException(`tiers[${index}].listingId must be a numeric string`);
    }
    return {
      licenseType: tier.licenseType as LicenseType,
      pricePerUnit: tier.pricePerUnit,
      amount: tier.amount,
      ordinal: tier.ordinal,
      listingId: tier.listingId === undefined ? undefined : BigInt(tier.listingId),
    };
  });
}
