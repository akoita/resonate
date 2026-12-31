import { Injectable, type OnModuleInit, type OnModuleDestroy, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { shouldRunBackgroundLoop } from "../../config/runtime_mode";
import { writeStructuredLog } from "../shared/structured_logging";
import { EventBus } from "../shared/event_bus";
import { AdaptiveBlockWindow, fetchWithAdaptiveWindow } from "../shared/adaptive_block_window";
import { prisma } from "../../db/prisma";
import { createPublicClient, http, parseAbiItem, decodeEventLog, type Log, type Address } from "viem";
import { foundry, sepolia, baseSepolia } from "viem/chains";
import { ZERO_PAYMENT_TOKEN } from "../payments/payment-asset-metadata";

// Contract ABIs for event parsing
const STEM_MINTED_EVENT = parseAbiItem(
  "event StemMinted(uint256 indexed tokenId, address indexed creator, uint256[] parentIds, string tokenURI)"
);
const LISTED_EVENT = parseAbiItem(
  "event Listed(uint256 indexed listingId, address indexed seller, uint256 tokenId, uint256 amount, uint256 price)"
);
const SOLD_EVENT = parseAbiItem(
  "event Sold(uint256 indexed listingId, address indexed buyer, uint256 amount, uint256 totalPaid)"
);
const ROYALTY_PAID_EVENT = parseAbiItem(
  "event RoyaltyPaid(uint256 indexed tokenId, address indexed recipient, uint256 amount)"
);
const CANCELLED_EVENT = parseAbiItem("event Cancelled(uint256 indexed listingId)");

// Standard ERC-1155 events
const TRANSFER_SINGLE_EVENT = parseAbiItem(
  "event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value)"
);
const TRANSFER_BATCH_EVENT = parseAbiItem(
  "event TransferBatch(address indexed operator, address indexed from, address indexed to, uint256[] ids, uint256[] values)"
);

// Content Protection Phase 2 events
const CONTENT_ATTESTED_EVENT = parseAbiItem(
  "event ContentAttested(uint256 indexed tokenId, address indexed attester, bytes32 contentHash, bytes32 fingerprintHash, string metadataURI)"
);
const STAKE_DEPOSITED_EVENT = parseAbiItem(
  "event StakeDeposited(uint256 indexed tokenId, address indexed staker, uint256 amount)"
);
const STAKE_DEPOSITED_WITH_ASSET_EVENT = parseAbiItem(
  "event StakeDepositedWithAsset(uint256 indexed tokenId, address indexed staker, address indexed token, uint256 amount)"
);
const STAKE_SLASHED_EVENT = parseAbiItem(
  "event StakeSlashed(uint256 indexed tokenId, address indexed reporter, uint256 reporterAmount, uint256 treasuryAmount, uint256 burnedAmount)"
);
const STAKE_SLASHED_WITH_ASSET_EVENT = parseAbiItem(
  "event StakeSlashedWithAsset(uint256 indexed tokenId, address indexed reporter, address indexed token, uint256 reporterAmount, uint256 treasuryAmount, uint256 burnedAmount)"
);
const STAKE_REFUNDED_EVENT = parseAbiItem(
  "event StakeRefunded(uint256 indexed tokenId, address indexed staker, uint256 amount)"
);
const STAKE_REFUNDED_WITH_ASSET_EVENT = parseAbiItem(
  "event StakeRefundedWithAsset(uint256 indexed tokenId, address indexed staker, address indexed token, uint256 amount)"
);
// #1759: the attester's own claim (ContentProtection V7).
const STAKE_REFUND_CLAIMED_EVENT = parseAbiItem(
  "event StakeRefundClaimed(uint256 indexed tokenId, address indexed attester, address indexed token, uint256 amount)"
);
const ESCROW_RELEASED_EVENT = parseAbiItem(
  "event EscrowReleased(uint256 indexed tokenId, address indexed beneficiary, uint256 amount)"
);
const ESCROW_RELEASED_WITH_ASSET_EVENT = parseAbiItem(
  "event EscrowReleasedWithAsset(uint256 indexed tokenId, address indexed beneficiary, address indexed token, uint256 amount)"
);
const ESCROW_FROZEN_EVENT = parseAbiItem("event EscrowFrozen(uint256 indexed tokenId)");
const ESCROW_FROZEN_WITH_ASSET_EVENT = parseAbiItem(
  "event EscrowFrozenWithAsset(uint256 indexed tokenId, address indexed token)"
);
const ESCROW_REDIRECTED_EVENT = parseAbiItem(
  "event EscrowRedirected(uint256 indexed tokenId, address indexed newRecipient, uint256 amount)"
);
const ESCROW_REDIRECTED_WITH_ASSET_EVENT = parseAbiItem(
  "event EscrowRedirectedWithAsset(uint256 indexed tokenId, address indexed newRecipient, address token, uint256 amount)"
);
const BLACKLISTED_EVENT = parseAbiItem("event Blacklisted(address indexed account)");

// Community Curation Phase 3 events
const DISPUTE_FILED_EVENT = parseAbiItem(
  "event DisputeFiled(uint256 indexed disputeId, uint256 indexed tokenId, address indexed reporter, address creator, string evidenceURI, uint256 counterStake)"
);
const DISPUTE_RESOLVED_EVENT = parseAbiItem(
  "event DisputeResolved(uint256 indexed disputeId, uint256 indexed tokenId, uint8 outcome, address resolver)"
);
const DISPUTE_APPEALED_EVENT = parseAbiItem(
  "event DisputeAppealed(uint256 indexed disputeId, address indexed appealer, uint8 appealNumber)"
);
const CONTENT_REPORTED_EVENT = parseAbiItem(
  "event ContentReported(uint256 indexed disputeId, uint256 indexed tokenId, address indexed reporter, uint256 counterStake, string evidenceURI)"
);
const CONTENT_REPORTED_WITH_ASSET_EVENT = parseAbiItem(
  "event ContentReportedWithAsset(uint256 indexed disputeId, uint256 indexed tokenId, address indexed reporter, address token, uint256 counterStake, string evidenceURI)"
);
const BOUNTY_CLAIMED_EVENT = parseAbiItem(
  "event BountyClaimed(uint256 indexed disputeId, address indexed reporter, uint256 amount)"
);
const BOUNTY_CLAIMED_WITH_ASSET_EVENT = parseAbiItem(
  "event BountyClaimedWithAsset(uint256 indexed disputeId, address indexed reporter, address indexed token, uint256 amount)"
);
const APPEAL_STAKE_DEPOSITED_EVENT = parseAbiItem(
  "event AppealStakeDeposited(uint256 indexed disputeId, address indexed appealer, uint256 amount)"
);
const APPEAL_STAKE_DEPOSITED_WITH_ASSET_EVENT = parseAbiItem(
  "event AppealStakeDepositedWithAsset(uint256 indexed disputeId, address indexed appealer, address indexed token, uint256 amount)"
);

// ABI for querying on-chain listing state (to get actual expiry)
const MARKETPLACE_GET_LISTING_ABI = [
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

// Chain configurations
// Global override: when set, routes ALL chains through this RPC (e.g., local Anvil fork)
const RPC_OVERRIDE = process.env.RPC_URL || "";
const DEFAULT_SEPOLIA_RPC_URL = "https://sepolia.drpc.org";

const CHAIN_CONFIGS: Record<number, { chain: any; rpcUrl: string }> = {
  31337: {
    chain: foundry,
    rpcUrl: RPC_OVERRIDE || process.env.LOCAL_RPC_URL || "http://localhost:8545",
  },
  11155111: {
    chain: sepolia,
    rpcUrl:
      RPC_OVERRIDE ||
      process.env.LOCAL_RPC_URL ||
      process.env.SEPOLIA_RPC_URL ||
      DEFAULT_SEPOLIA_RPC_URL,
  },
  84532: {
    chain: baseSepolia,
    rpcUrl: RPC_OVERRIDE || process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org",
  },
};

// Contract addresses by chain
// For forked Sepolia, SEPOLIA_* vars may not be set — fall back to generic STEM_NFT_ADDRESS/MARKETPLACE_ADDRESS
const CONTRACT_ADDRESSES: Record<number, { stemNFT: Address; marketplace: Address; contentProtection: Address; disputeResolution: Address; curationRewards: Address }> = {
  31337: {
    stemNFT: (process.env.STEM_NFT_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
    marketplace: (process.env.MARKETPLACE_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
    contentProtection: (process.env.CONTENT_PROTECTION_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
    disputeResolution: (process.env.DISPUTE_RESOLUTION_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
    curationRewards: (process.env.CURATION_REWARDS_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
  },
  11155111: {
    stemNFT: (process.env.SEPOLIA_STEM_NFT_ADDRESS || process.env.STEM_NFT_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
    marketplace: (process.env.SEPOLIA_MARKETPLACE_ADDRESS || process.env.MARKETPLACE_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
    contentProtection: (process.env.SEPOLIA_CONTENT_PROTECTION_ADDRESS || process.env.CONTENT_PROTECTION_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
    disputeResolution: (process.env.SEPOLIA_DISPUTE_RESOLUTION_ADDRESS || process.env.DISPUTE_RESOLUTION_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
    curationRewards: (process.env.SEPOLIA_CURATION_REWARDS_ADDRESS || process.env.CURATION_REWARDS_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
  },
  84532: {
    stemNFT: (process.env.BASE_SEPOLIA_STEM_NFT_ADDRESS || process.env.STEM_NFT_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
    marketplace: (process.env.BASE_SEPOLIA_MARKETPLACE_ADDRESS || process.env.MARKETPLACE_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
    contentProtection: (process.env.BASE_SEPOLIA_CONTENT_PROTECTION_ADDRESS || process.env.CONTENT_PROTECTION_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
    disputeResolution: (process.env.BASE_SEPOLIA_DISPUTE_RESOLUTION_ADDRESS || process.env.DISPUTE_RESOLUTION_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
    curationRewards: (process.env.BASE_SEPOLIA_CURATION_REWARDS_ADDRESS || process.env.CURATION_REWARDS_ADDRESS || "0x0000000000000000000000000000000000000000") as Address,
  },
};

function isEphemeralLocalRpc(rpcUrl: string): boolean {
  return /localhost|127\.0\.0\.1|host\.docker\.internal/i.test(rpcUrl);
}

/**
 * Single source of truth for the chain the indexer watches.
 *
 * Every path that stamps a chainId onto listing/purchase rows MUST use this
 * resolver — the polling indexer correlates Sold/Cancelled events back to
 * StemListing rows by (listingId, chainId), so a row written under any other
 * chainId becomes invisible to event processing (listings never marked sold,
 * purchases never recorded).
 */
export function resolveIndexerChainId(): number {
  return parseInt(process.env.INDEXER_CHAIN_ID || process.env.CHAIN_ID || process.env.AA_CHAIN_ID || "31337", 10);
}

/**
 * The read-only chain and marketplace the indexer watches for `chainId`, from
 * the same environment variables the indexer itself uses (RPC_URL,
 * MARKETPLACE_ADDRESS and their per-chain variants). Other readers of the
 * marketplace (the crate quote, #1964) use this instead of redeclaring them. A
 * chain the indexer does not know returns null parts, so callers treat it as
 * unconfigured.
 */
export function resolveMarketplaceReadConfig(chainId: number = resolveIndexerChainId()): {
  chainId: number;
  chain: any | null;
  rpcUrl: string | null;
  marketplace: Address | null;
} {
  const chain = CHAIN_CONFIGS[chainId];
  const marketplace = CONTRACT_ADDRESSES[chainId]?.marketplace;
  return {
    chainId,
    chain: chain?.chain ?? null,
    rpcUrl: chain?.rpcUrl ?? null,
    marketplace: marketplace && marketplace !== ZERO_PAYMENT_TOKEN ? marketplace : null,
  };
}

type IndexerProgressLogLevel = "silent" | "debug" | "log";

function parsePositiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;

  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function parseIndexerProgressLogLevel(): IndexerProgressLogLevel {
  const raw = process.env.INDEXER_PROGRESS_LOG_LEVEL?.trim().toLowerCase();
  if (raw === "debug" || raw === "log" || raw === "silent") {
    return raw;
  }
  return "silent";
}

class IndexerLeaseLostError extends Error {
  constructor() {
    super("Contract indexer lease lost");
    this.name = "IndexerLeaseLostError";
  }
}

/** A held lease on one chain's cursor row (`IndexerState`), fenced by epoch. */
type IndexerLease = {
  stateId: string;
  epoch: bigint;
  chainId: number;
};

/**
 * Contract indexer (#2360 adds the lease). A database-backed, fenced lease per
 * chain elects exactly one poller: only the holder reads the cursor, fetches
 * logs and advances it. The database clock is authoritative for expiry, and the
 * monotonically increasing `leaseEpoch` rejects writes from a holder that lost
 * the lease (for example after a GC pause or a slow RPC call), so an overlap
 * during a cut-over, or an autoscaled second instance, cannot index the same
 * range twice. This is the Shows escrow indexer pattern (#1567).
 */
@Injectable()
export class IndexerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IndexerService.name);
  private indexingInterval: NodeJS.Timeout | null = null;
  private isIndexing = false;
  private activeCycle: Promise<void> | null = null;
  // Set once this process has held a lease, so shutdown only touches the
  // database when there is something to release.
  private leaseEverAcquired = false;
  private readonly leaseOwnerId = randomUUID();
  private readonly pollIntervalMs = parsePositiveIntegerEnv("INDEXER_POLL_INTERVAL_MS", 5000);
  private readonly blocksPerBatch = parsePositiveIntegerEnv("INDEXER_BLOCKS_PER_BATCH", 1000);
  // Shrinks when the RPC provider rejects a getLogs range as too large (#2218).
  private readonly logWindow = new AdaptiveBlockWindow({
    configured: this.blocksPerBatch,
    label: "Contract indexer",
    logger: this.logger,
  });
  private readonly maxBatchesPerCycle = parsePositiveIntegerEnv("INDEXER_MAX_BATCHES_PER_CYCLE", 20);
  private readonly progressLogLevel = parseIndexerProgressLogLevel();
  private readonly leaseTtlMs = this.resolveLeaseTtlMs();
  private clientCache = new Map<number, any>();

  constructor(private readonly eventBus: EventBus) { }

  private resolveLeaseTtlMs(): number {
    const fallback = Math.max(30_000, this.pollIntervalMs * 3);
    const raw = process.env.INDEXER_LEASE_TTL_MS;
    const value = raw ? Number(raw) : fallback;
    if (!Number.isInteger(value) || value < 5_000 || value > 300_000) {
      throw new Error("INDEXER_LEASE_TTL_MS must be an integer from 5000 to 300000");
    }
    if (raw && value <= this.pollIntervalMs * 2) {
      throw new Error("INDEXER_LEASE_TTL_MS must be greater than twice the poll interval");
    }
    return value;
  }

  private getClient(chainId: number) {
    let client = this.clientCache.get(chainId);
    if (!client) {
      const config = CHAIN_CONFIGS[chainId];
      if (!config) return null;
      client = createPublicClient({ chain: config.chain, transport: http(config.rpcUrl) });
      this.clientCache.set(chainId, client);
    }
    return client;
  }

  async onModuleInit() {
    const enableIndexer = process.env.ENABLE_CONTRACT_INDEXER === "true";

    if (!enableIndexer) {
      this.logger.log("Contract indexer disabled (set ENABLE_CONTRACT_INDEXER=true to enable)");
      return;
    }

    if (!shouldRunBackgroundLoop("contractIndexer", this.logger)) return;

    this.logger.log(
      `Starting contract indexer (poll=${this.pollIntervalMs}ms, blocksPerBatch=${this.blocksPerBatch} (upper bound), maxBatchesPerCycle=${this.maxBatchesPerCycle}, progressLogLevel=${this.progressLogLevel})`,
    );
    await this.startIndexing();
  }

  async onModuleDestroy() {
    this.stopIndexing();
    await this.activeCycle;
    await this.releaseOwnedLeases();
  }

  /** Graceful shutdown: release only leases this process still owns. */
  private async releaseOwnedLeases() {
    if (!this.leaseEverAcquired) return;
    const owned = await prisma.indexerState.findMany({
      where: { leaseOwnerId: this.leaseOwnerId },
      select: { id: true, chainId: true, leaseEpoch: true },
    });
    for (const lease of owned) {
      const released = await prisma.indexerState.updateMany({
        where: { id: lease.id, leaseOwnerId: this.leaseOwnerId, leaseEpoch: lease.leaseEpoch },
        data: { leaseOwnerId: null, leaseExpiresAt: null, leaseHeartbeatAt: null },
      });
      if (released.count === 1) {
        writeStructuredLog({
          level: "info",
          event: "contract_indexer.lease_released",
          message: "Contract indexer lease released",
          chainId: lease.chainId,
          ownerId: this.leaseOwnerId,
          leaseEpoch: lease.leaseEpoch.toString(),
        });
      }
    }
  }

  /**
   * Claim (or renew) the chain's lease on the database clock. Returns null when
   * another live holder owns it. The epoch increments on every change of owner
   * and survives release, which is what fences a stale holder.
   */
  private async acquireLease(stateId: string, chainId: number): Promise<IndexerLease | null> {
    const rows = await prisma.$queryRaw<
      Array<{
        id: string;
        leaseEpoch: bigint;
        leaseExpiresAt: Date;
        previousOwner: string | null;
        previousExpiry: Date | null;
        previousEpoch: bigint;
      }>
    >(Prisma.sql`
      WITH previous AS (
        SELECT id, "leaseOwnerId", "leaseExpiresAt", "leaseEpoch" FROM "IndexerState"
        WHERE id = ${stateId} FOR UPDATE
      )
      UPDATE "IndexerState" AS state
      SET "leaseOwnerId" = ${this.leaseOwnerId},
          "leaseEpoch" = CASE WHEN state."leaseOwnerId" = ${this.leaseOwnerId} THEN state."leaseEpoch" ELSE state."leaseEpoch" + 1 END,
          "leaseHeartbeatAt" = NOW(),
          "leaseExpiresAt" = NOW() + (${this.leaseTtlMs} * INTERVAL '1 millisecond'),
          "updatedAt" = NOW()
      FROM previous
      WHERE state.id = previous.id
        AND (state."leaseOwnerId" IS NULL OR state."leaseOwnerId" = ${this.leaseOwnerId} OR state."leaseExpiresAt" <= NOW())
      RETURNING state.id, state."leaseEpoch", state."leaseExpiresAt", previous."leaseOwnerId" AS "previousOwner",
        previous."leaseExpiresAt" AS "previousExpiry", previous."leaseEpoch" AS "previousEpoch"
    `);
    const row = rows[0];
    if (!row) return null;
    this.leaseEverAcquired = true;
    const takeover = row.previousOwner !== null && row.previousOwner !== this.leaseOwnerId;
    if (row.previousOwner !== this.leaseOwnerId) {
      writeStructuredLog({
        level: takeover ? "warn" : "info",
        event: takeover ? "contract_indexer.lease_takeover" : "contract_indexer.lease_acquired",
        message: takeover
          ? "Contract indexer lease taken over after expiry"
          : "Contract indexer lease acquired",
        chainId,
        ownerId: this.leaseOwnerId,
        previousOwnerId: row.previousOwner,
        previousLeaseExpiredAt: row.previousExpiry?.toISOString() ?? null,
        previousLeaseEpoch: takeover ? row.previousEpoch.toString() : null,
        leaseEpoch: row.leaseEpoch.toString(),
        leaseExpiresAt: row.leaseExpiresAt.toISOString(),
        leaseTtlMs: this.leaseTtlMs,
      });
    }
    return { stateId: row.id, epoch: row.leaseEpoch, chainId };
  }

  private emitLeaseLost(lease: IndexerLease, phase: "cursor" | "lease" | "reconciliation", reason: string) {
    writeStructuredLog({
      level: "error",
      event: "contract_indexer.lease_lost",
      message: "Contract indexer lease lost",
      chainId: lease.chainId,
      ownerId: this.leaseOwnerId,
      leaseEpoch: lease.epoch.toString(),
      leaseTtlMs: this.leaseTtlMs,
      phase,
      reason,
    });
  }

  /**
   * Renew the lease, rejecting when the owner, the epoch or the database-time
   * expiry no longer match. Optionally moves the cursor in the same statement.
   */
  private async fenceCursor(
    lease: IndexerLease,
    lastBlockNumber: bigint | null,
    phase: "cursor" | "lease" = "cursor",
  ): Promise<void> {
    const count = await prisma.$executeRaw(Prisma.sql`
      UPDATE "IndexerState"
      SET "lastBlockNumber" = COALESCE(${lastBlockNumber}::bigint, "lastBlockNumber"),
          "leaseHeartbeatAt" = NOW(),
          "leaseExpiresAt" = NOW() + (${this.leaseTtlMs} * INTERVAL '1 millisecond'), "updatedAt" = NOW()
      WHERE id = ${lease.stateId} AND "leaseOwnerId" = ${this.leaseOwnerId}
        AND "leaseEpoch" = ${lease.epoch} AND "leaseExpiresAt" > NOW()
    `);
    if (count !== 1) {
      this.emitLeaseLost(lease, phase, "owner, epoch, or database-time expiry fence rejected");
      throw new IndexerLeaseLostError();
    }
  }

  private async startIndexing() {
    // Initial index
    await this.runIndexCycle();

    // Set up polling interval
    this.indexingInterval = setInterval(async () => {
      if (!this.isIndexing) {
        await this.runIndexCycle();
      }
    }, this.pollIntervalMs);
  }

  private stopIndexing() {
    if (this.indexingInterval) {
      clearInterval(this.indexingInterval);
      this.indexingInterval = null;
    }
  }

  private async purgeEphemeralChainState(chainId: number, lease?: IndexerLease) {
    // The purge is destructive, so only the current lease holder may start it.
    if (lease) await this.fenceCursor(lease, null, "lease");
    this.logger.warn(`Purging stale contract state for ephemeral local chain ${chainId}`);

    const affectedStemIds = new Set<string>();

    const [mintedStemIds, listedStemIds] = await Promise.all([
      prisma.stemNftMint.findMany({
        where: { chainId },
        select: { stemId: true },
      }),
      prisma.stemListing.findMany({
        where: { chainId, stemId: { not: null } },
        select: { stemId: true },
      }),
    ]);

    for (const record of mintedStemIds) {
      affectedStemIds.add(record.stemId);
    }
    for (const record of listedStemIds) {
      if (record.stemId) {
        affectedStemIds.add(record.stemId);
      }
    }

    await prisma.stemPurchase.deleteMany({
      where: {
        listing: { chainId },
      },
    });
    await prisma.royaltyPayment.deleteMany({ where: { chainId } });
    await prisma.stemListing.deleteMany({ where: { chainId } });
    await prisma.stemNftMint.deleteMany({ where: { chainId } });
    await prisma.contentProtectionStake.deleteMany({ where: { chainId } });
    await prisma.contentAttestation.deleteMany({ where: { chainId } });
    await prisma.contractEvent.deleteMany({ where: { chainId } });

    if (affectedStemIds.size > 0) {
      await prisma.stem.updateMany({
        where: { id: { in: Array.from(affectedStemIds) } },
        data: { ipnftId: null },
      });
    }
  }

  private logIndexProgress(message: string) {
    if (this.progressLogLevel === "debug") {
      this.logger.debug(message);
    } else if (this.progressLogLevel === "log") {
      this.logger.log(message);
    }
  }

  /** One poll cycle; concurrent callers in this process share the active one. */
  private runIndexCycle(): Promise<void> {
    if (this.activeCycle) return this.activeCycle;
    this.isIndexing = true;
    const cycle = this.runIndexCycleInner();
    const tracked = cycle.finally(() => {
      if (this.activeCycle === tracked) this.activeCycle = null;
      this.isIndexing = false;
    });
    this.activeCycle = tracked;
    return tracked;
  }

  private async runIndexCycleInner(): Promise<void> {
    try {
      const chainId = resolveIndexerChainId();
      const config = CHAIN_CONFIGS[chainId];
      const addresses = CONTRACT_ADDRESSES[chainId];

      if (!config || !addresses) {
        this.logger.warn(`No configuration for chain ${chainId}`);
        return;
      }

      // Skip if addresses not configured
      if (addresses.stemNFT === "0x0000000000000000000000000000000000000000") {
        this.logger.debug("Contract addresses not configured, skipping indexing");
        return;
      }

      const client = this.getClient(chainId);
      if (!client) {
        this.logger.warn(`Failed to create client for chain ${chainId}`);
        return;
      }

      const currentBlock = await client.getBlockNumber();

      // Get last indexed block
      let indexerState = await prisma.indexerState.findUnique({
        where: { chainId },
      });

      if (!indexerState) {
        // Start from near-current block rather than 0 to avoid scanning millions
        // of blocks on forked chains (e.g., Sepolia fork starts at block ~10M)
        const startBlock = currentBlock > 100n ? currentBlock - 100n : 0n;
        this.logger.log(`First run: starting indexer at block ${startBlock} (current: ${currentBlock})`);
        // Upsert: two processes can race to create the first cursor row.
        indexerState = await prisma.indexerState.upsert({
          where: { chainId },
          create: { chainId, lastBlockNumber: startBlock },
          update: {},
        });
      }

      // Only the lease holder polls and advances the cursor (#2360).
      const lease = await this.acquireLease(indexerState.id, chainId);
      if (!lease) {
        this.logIndexProgress(`Contract indexer lease for chain ${chainId} is held by another process; skipping cycle`);
        return;
      }
      // Read the cursor only after winning the lease: a previous holder may
      // have advanced it between the first read and the acquisition.
      indexerState = await prisma.indexerState.findUniqueOrThrow({ where: { chainId } });

      let fromBlock = indexerState.lastBlockNumber + 1n;

      if (fromBlock > currentBlock) {
        if (currentBlock === 0n) {
          // RPC returned 0 — likely a network glitch, skip this cycle
          this.logger.warn(`RPC returned block 0, skipping cycle (last indexed: ${indexerState.lastBlockNumber})`);
          return;
        }

        const gap = indexerState.lastBlockNumber - currentBlock;
        if (gap > 10n) {
          // Chain reset detected (e.g., Anvil fork restarted with different tip).
          // Jump to near chain tip rather than re-scanning from 0.
          const safeBlock = currentBlock > 50n ? currentBlock - 50n : 0n;
          if (isEphemeralLocalRpc(config.rpcUrl)) {
            await this.purgeEphemeralChainState(chainId, lease);
          }
          this.logger.warn(`Chain reset detected: last indexed ${indexerState.lastBlockNumber} >> current ${currentBlock}. Resetting to ${safeBlock}`);
          await this.fenceCursor(lease, safeBlock);
        } else {
          // Caught up, just waiting for new blocks. Heartbeat (@updatedAt bumps
          // on any update) so /metadata/indexer/status can distinguish
          // "caught up and idle" from "poller dead".
          await this.fenceCursor(lease, indexerState.lastBlockNumber);
        }
        return;
      }

      // Process multiple batches in one cycle to catch up quickly, bounded by
      // environment configuration so shared environments can reduce idle churn.
      let batchCount = 0;
      let totalEvents = 0;

      while (fromBlock <= currentBlock && batchCount < this.maxBatchesPerCycle) {
        // Renew and re-check ownership before each (possibly slow) batch.
        await this.fenceCursor(lease, null, "lease");
        // Fetch every contract's logs for one range. The range-limit retry lives
        // here so all contracts in a batch share the same fromBlock/toBlock and the
        // cursor only advances over fully fetched blocks (#2218).
        const {
          result: { stemNftLogs, marketplaceLogs, contentProtectionLogs, disputeResolutionLogs, curationRewardsLogs },
          toBlock: effectiveToBlock,
        } = await fetchWithAdaptiveWindow(this.logWindow, fromBlock, currentBlock, async (from, to) => {
          // Fetch logs for StemNFT contract
          const stemNftLogs = await client.getLogs({
            address: addresses.stemNFT,
            fromBlock: from,
            toBlock: to,
          });

          // Fetch logs for Marketplace contract
          const marketplaceLogs = await client.getLogs({
            address: addresses.marketplace,
            fromBlock: from,
            toBlock: to,
          });

          // Fetch logs for ContentProtection contract
          let contentProtectionLogs: any[] = [];
          if (addresses.contentProtection && addresses.contentProtection !== "0x0000000000000000000000000000000000000000") {
            contentProtectionLogs = await client.getLogs({
              address: addresses.contentProtection,
              fromBlock: from,
              toBlock: to,
            });
          }

          // Fetch logs for DisputeResolution contract
          let disputeResolutionLogs: any[] = [];
          if (addresses.disputeResolution && addresses.disputeResolution !== "0x0000000000000000000000000000000000000000") {
            disputeResolutionLogs = await client.getLogs({
              address: addresses.disputeResolution,
              fromBlock: from,
              toBlock: to,
            });
          }

          // Fetch logs for CurationRewards contract
          let curationRewardsLogs: any[] = [];
          if (addresses.curationRewards && addresses.curationRewards !== "0x0000000000000000000000000000000000000000") {
            curationRewardsLogs = await client.getLogs({
              address: addresses.curationRewards,
              fromBlock: from,
              toBlock: to,
            });
          }

          return { stemNftLogs, marketplaceLogs, contentProtectionLogs, disputeResolutionLogs, curationRewardsLogs };
        });

        this.logIndexProgress(`Indexing blocks ${fromBlock} to ${effectiveToBlock} on chain ${chainId} (batch ${batchCount + 1})`);

        // Process all logs
        for (const log of [...stemNftLogs, ...marketplaceLogs, ...contentProtectionLogs, ...disputeResolutionLogs, ...curationRewardsLogs]) {
          await this.processLog(log, chainId, { lease });
        }

        // Update last indexed block (fenced: rejected if the lease moved on)
        await this.fenceCursor(lease, effectiveToBlock);

        totalEvents += stemNftLogs.length + marketplaceLogs.length + contentProtectionLogs.length + disputeResolutionLogs.length + curationRewardsLogs.length;
        fromBlock = effectiveToBlock + 1n;
        batchCount++;
      }

      if (totalEvents > 0 || batchCount > 1) {
        this.logger.log(
          `Indexed ${totalEvents} events in ${batchCount} batch(es), now at block ${fromBlock - 1n}`
        );
      }
    } catch (error) {
      if (error instanceof IndexerLeaseLostError) {
        this.logger.warn("Contract indexer lease lost mid-cycle; abandoning it so the current holder continues");
      } else {
        this.logger.error(`Indexing error: ${error}`);
      }
    }
  }

  private async processLog(log: Log, chainId: number, options?: { force?: boolean; lease?: IndexerLease }) {
    const { transactionHash, logIndex, blockNumber, blockHash, address, topics, data } = log;

    // Check if already processed
    const existing = await prisma.contractEvent.findUnique({
      where: {
        transactionHash_logIndex: {
          transactionHash: transactionHash!,
          logIndex: logIndex!,
        },
      },
    });

    if (existing && !options?.force) {
      return; // Already processed
    }

    try {
      // Decode event using viem
      const { eventName, decodedArgs } = this.decodeEvent(log);

      // Store raw event — sanitize BigInt values that Prisma can't serialize to JSON
      const sanitizeArgs = (obj: any): any => {
        if (obj === null || obj === undefined) return obj;
        if (typeof obj === "bigint") return obj.toString();
        if (Array.isArray(obj)) return obj.map(sanitizeArgs);
        if (typeof obj === "object") {
          const result: any = {};
          for (const [k, v] of Object.entries(obj)) {
            result[k] = sanitizeArgs(v);
          }
          return result;
        }
        return obj;
      };

      const safeArgs = sanitizeArgs(decodedArgs || {
        topics: topics.map((t) => t.toString()),
        data: data,
      });

      if (!existing) {
        const data = {
          eventName: eventName || "Unknown",
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          logIndex: logIndex!,
          blockNumber: blockNumber!,
          blockHash: blockHash!,
          args: safeArgs,
        };
        const lease = options?.lease;
        if (lease) {
          // The fence and the event row commit together: a holder that lost
          // the lease records nothing, and the row's creator is the only
          // process that publishes the typed event.
          await prisma.$transaction(async (tx) => {
            const count = await tx.$executeRaw(Prisma.sql`
              UPDATE "IndexerState"
              SET "leaseHeartbeatAt" = NOW(),
                  "leaseExpiresAt" = NOW() + (${this.leaseTtlMs} * INTERVAL '1 millisecond'), "updatedAt" = NOW()
              WHERE id = ${lease.stateId} AND "leaseOwnerId" = ${this.leaseOwnerId}
                AND "leaseEpoch" = ${lease.epoch} AND "leaseExpiresAt" > NOW()
            `);
            if (count !== 1) throw new IndexerLeaseLostError();
            await tx.contractEvent.create({ data });
          });
        } else {
          await prisma.contractEvent.create({ data });
        }
      } else if (options?.lease) {
        await this.fenceCursor(options.lease, null, "lease");
      }

      // Publish typed event
      if (eventName && decodedArgs) {
        await this.publishTypedEvent(eventName, decodedArgs, log, chainId);
      }
    } catch (error) {
      if (error instanceof IndexerLeaseLostError) {
        if (options?.lease) this.emitLeaseLost(options.lease, "reconciliation", "owner, epoch, or database-time expiry fence rejected");
        throw error;
      }
      this.logger.error(`Failed to process log: ${error}`);
    }
  }

  private decodeEvent(log: Log): { eventName: string | null; decodedArgs: any } {

    const ABIs = [
      STEM_MINTED_EVENT,
      LISTED_EVENT,
      SOLD_EVENT,
      ROYALTY_PAID_EVENT,
      CANCELLED_EVENT,
      TRANSFER_SINGLE_EVENT,
      TRANSFER_BATCH_EVENT,
      CONTENT_ATTESTED_EVENT,
      STAKE_DEPOSITED_WITH_ASSET_EVENT,
      STAKE_DEPOSITED_EVENT,
      STAKE_SLASHED_WITH_ASSET_EVENT,
      STAKE_SLASHED_EVENT,
      STAKE_REFUNDED_WITH_ASSET_EVENT,
      STAKE_REFUNDED_EVENT,
      STAKE_REFUND_CLAIMED_EVENT,
      ESCROW_RELEASED_WITH_ASSET_EVENT,
      ESCROW_RELEASED_EVENT,
      ESCROW_FROZEN_WITH_ASSET_EVENT,
      ESCROW_FROZEN_EVENT,
      ESCROW_REDIRECTED_WITH_ASSET_EVENT,
      ESCROW_REDIRECTED_EVENT,
      BLACKLISTED_EVENT,
      DISPUTE_FILED_EVENT,
      DISPUTE_RESOLVED_EVENT,
      DISPUTE_APPEALED_EVENT,
      CONTENT_REPORTED_WITH_ASSET_EVENT,
      CONTENT_REPORTED_EVENT,
      BOUNTY_CLAIMED_WITH_ASSET_EVENT,
      BOUNTY_CLAIMED_EVENT,
      APPEAL_STAKE_DEPOSITED_WITH_ASSET_EVENT,
      APPEAL_STAKE_DEPOSITED_EVENT,
    ];

    for (const abiItem of ABIs) {
      try {
        const decoded = decodeEventLog({
          abi: [abiItem],
          data: log.data,
          topics: log.topics,
        });

        const eventName = (abiItem as any).name;
        // Cast to any — viem's decodeEventLog returns a union type across all ABIs
        // that TS can't narrow via string comparison; the eventName check guarantees shape
        const args = decoded.args as any;

        // Custom formatting for our events
        if (eventName === "StemMinted") {
          return {
            eventName,
            decodedArgs: {
              tokenId: args.tokenId.toString(),
              creator: args.creator,
              parentIds: args.parentIds.map((id: bigint) => id.toString()),
              tokenURI: args.tokenURI,
            },
          };
        }

        if (eventName === "Listed") {
          return {
            eventName,
            decodedArgs: {
              listingId: args.listingId.toString(),
              seller: args.seller,
              tokenId: args.tokenId.toString(),
              amount: args.amount.toString(),
              price: args.price.toString(),
            },
          };
        }

        if (eventName === "Sold") {
          return {
            eventName,
            decodedArgs: {
              listingId: args.listingId.toString(),
              buyer: args.buyer,
              amount: args.amount.toString(),
              totalPaid: args.totalPaid.toString(),
            },
          };
        }

        if (eventName === "RoyaltyPaid") {
          return {
            eventName,
            decodedArgs: {
              tokenId: args.tokenId.toString(),
              recipient: args.recipient,
              amount: args.amount.toString(),
            },
          };
        }

        if (eventName === "Cancelled") {
          return {
            eventName,
            decodedArgs: {
              listingId: args.listingId.toString(),
            },
          };
        }

        // Generic decoding for other events
        return {
          eventName,
          decodedArgs: decoded.args
        };
      } catch {
        continue;
      }
    }

    return { eventName: null, decodedArgs: null };
  }

  private async publishTypedEvent(eventName: string, decodedArgs: any, log: Log, chainId: number) {
    const { transactionHash, blockNumber, address, logIndex } = log;
    const occurredAt = new Date().toISOString();

    switch (eventName) {
      case "StemMinted":
        this.eventBus.publish({
          eventName: "contract.stem_minted",
          eventVersion: 1,
          occurredAt,
          tokenId: decodedArgs.tokenId,
          creatorAddress: decodedArgs.creator,
          parentIds: decodedArgs.parentIds,
          tokenUri: decodedArgs.tokenURI,
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      case "Listed": {
        // Query on-chain listing to get actual expiry (not emitted in the event)
        let onChainExpiry = "0";
        try {
          const marketplaceAddr = CONTRACT_ADDRESSES[chainId]?.marketplace;
          const listingClient = this.getClient(chainId);
          if (listingClient && marketplaceAddr && marketplaceAddr !== "0x0000000000000000000000000000000000000000") {
            const onChainListing = await listingClient.readContract({
              address: marketplaceAddr,
              abi: MARKETPLACE_GET_LISTING_ABI,
              functionName: "getListing",
              args: [BigInt(decodedArgs.listingId)],
            });
            const expiry = (onChainListing as any).expiry;
            if (expiry && Number(expiry) > 0) {
              onChainExpiry = expiry.toString();
            }
          }
        } catch (err) {
          this.logger.warn(`Failed to query on-chain expiry for listing ${decodedArgs.listingId}: ${err}`);
        }

        this.eventBus.publish({
          eventName: "contract.stem_listed",
          eventVersion: 1,
          occurredAt,
          listingId: decodedArgs.listingId,
          sellerAddress: decodedArgs.seller,
          tokenId: decodedArgs.tokenId,
          amount: decodedArgs.amount,
          pricePerUnit: decodedArgs.price,
          paymentToken: "0x0000000000000000000000000000000000000000", // ETH - event doesn't include this
          expiresAt: onChainExpiry,
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          logIndex: logIndex ?? undefined,
          blockNumber: blockNumber!.toString(),
        });
        break;
      }

      case "Sold":
        this.eventBus.publish({
          eventName: "contract.stem_sold",
          eventVersion: 1,
          occurredAt,
          listingId: decodedArgs.listingId,
          buyerAddress: decodedArgs.buyer,
          amount: decodedArgs.amount,
          totalPaid: decodedArgs.totalPaid,
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          logIndex: logIndex!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      case "RoyaltyPaid":
        this.eventBus.publish({
          eventName: "contract.royalty_paid",
          eventVersion: 1,
          occurredAt,
          tokenId: decodedArgs.tokenId,
          recipientAddress: decodedArgs.recipient,
          amount: decodedArgs.amount,
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          logIndex: logIndex!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      case "Cancelled":
        this.eventBus.publish({
          eventName: "contract.listing_cancelled",
          eventVersion: 1,
          occurredAt,
          listingId: decodedArgs.listingId,
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      // ============ Content Protection Phase 2 Events ============

      case "ContentAttested":
        this.eventBus.publish({
          eventName: "contract.content_attested",
          eventVersion: 1,
          occurredAt,
          tokenId: decodedArgs.tokenId?.toString(),
          attesterAddress: decodedArgs.attester,
          contentHash: decodedArgs.contentHash,
          fingerprintHash: decodedArgs.fingerprintHash,
          metadataURI: decodedArgs.metadataURI,
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      case "StakeDeposited":
      case "StakeDepositedWithAsset":
        this.eventBus.publish({
          eventName: "contract.stake_deposited",
          eventVersion: 1,
          occurredAt,
          tokenId: decodedArgs.tokenId?.toString(),
          stakerAddress: decodedArgs.staker,
          amount: decodedArgs.amount?.toString(),
          paymentToken: decodedArgs.token ?? ZERO_PAYMENT_TOKEN,
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      case "StakeSlashed":
      case "StakeSlashedWithAsset":
        this.eventBus.publish({
          eventName: "contract.stake_slashed",
          eventVersion: 1,
          occurredAt,
          tokenId: decodedArgs.tokenId?.toString(),
          reporterAddress: decodedArgs.reporter,
          paymentToken: decodedArgs.token ?? ZERO_PAYMENT_TOKEN,
          reporterAmount: decodedArgs.reporterAmount?.toString(),
          treasuryAmount: decodedArgs.treasuryAmount?.toString(),
          burnedAmount: decodedArgs.burnedAmount?.toString(),
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      case "StakeRefunded":
      case "StakeRefundedWithAsset":
      case "StakeRefundClaimed":
        this.eventBus.publish({
          eventName: "contract.stake_refunded",
          eventVersion: 1,
          occurredAt,
          tokenId: decodedArgs.tokenId?.toString(),
          stakerAddress: decodedArgs.staker ?? decodedArgs.attester,
          amount: decodedArgs.amount?.toString(),
          paymentToken: decodedArgs.token ?? ZERO_PAYMENT_TOKEN,
          selfClaimed: eventName === "StakeRefundClaimed",
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      case "EscrowReleased":
      case "EscrowReleasedWithAsset":
        this.eventBus.publish({
          eventName: "contract.escrow_released",
          eventVersion: 1,
          occurredAt,
          tokenId: decodedArgs.tokenId?.toString(),
          beneficiaryAddress: decodedArgs.beneficiary,
          amount: decodedArgs.amount?.toString(),
          paymentToken: decodedArgs.token ?? ZERO_PAYMENT_TOKEN,
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      case "EscrowFrozen":
      case "EscrowFrozenWithAsset":
        this.eventBus.publish({
          eventName: "contract.escrow_frozen",
          eventVersion: 1,
          occurredAt,
          tokenId: decodedArgs.tokenId?.toString(),
          paymentToken: decodedArgs.token ?? ZERO_PAYMENT_TOKEN,
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      case "EscrowRedirected":
      case "EscrowRedirectedWithAsset":
        this.eventBus.publish({
          eventName: "contract.escrow_redirected",
          eventVersion: 1,
          occurredAt,
          tokenId: decodedArgs.tokenId?.toString(),
          newRecipient: decodedArgs.newRecipient,
          amount: decodedArgs.amount?.toString(),
          paymentToken: decodedArgs.token ?? ZERO_PAYMENT_TOKEN,
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      case "Blacklisted":
        this.eventBus.publish({
          eventName: "contract.address_blacklisted",
          eventVersion: 1,
          occurredAt,
          account: decodedArgs.account,
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      // ============ Community Curation Phase 3 Events ============

      case "DisputeFiled":
        this.eventBus.publish({
          eventName: "contract.dispute_filed",
          eventVersion: 1,
          occurredAt,
          disputeId: decodedArgs.disputeId?.toString(),
          tokenId: decodedArgs.tokenId?.toString(),
          reporterAddress: decodedArgs.reporter,
          creatorAddress: decodedArgs.creator,
          evidenceURI: decodedArgs.evidenceURI,
          counterStake: decodedArgs.counterStake?.toString(),
          paymentToken: ZERO_PAYMENT_TOKEN,
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      case "DisputeResolved":
        this.eventBus.publish({
          eventName: "contract.dispute_resolved",
          eventVersion: 1,
          occurredAt,
          disputeId: decodedArgs.disputeId?.toString(),
          tokenId: decodedArgs.tokenId?.toString(),
          outcome: decodedArgs.outcome?.toString(),
          resolverAddress: decodedArgs.resolver,
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      case "DisputeAppealed":
        this.eventBus.publish({
          eventName: "contract.dispute_appealed",
          eventVersion: 1,
          occurredAt,
          disputeId: decodedArgs.disputeId?.toString(),
          appealerAddress: decodedArgs.appealer,
          appealNumber: decodedArgs.appealNumber?.toString(),
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      case "ContentReported":
      case "ContentReportedWithAsset":
        this.eventBus.publish({
          eventName: "contract.content_reported",
          eventVersion: 1,
          occurredAt,
          disputeId: decodedArgs.disputeId?.toString(),
          tokenId: decodedArgs.tokenId?.toString(),
          reporterAddress: decodedArgs.reporter,
          counterStake: decodedArgs.counterStake?.toString(),
          paymentToken: decodedArgs.token ?? ZERO_PAYMENT_TOKEN,
          evidenceURI: decodedArgs.evidenceURI,
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      case "BountyClaimed":
      case "BountyClaimedWithAsset":
        this.eventBus.publish({
          eventName: "contract.bounty_claimed",
          eventVersion: 1,
          occurredAt,
          disputeId: decodedArgs.disputeId?.toString(),
          reporterAddress: decodedArgs.reporter,
          amount: decodedArgs.amount?.toString(),
          paymentToken: decodedArgs.token ?? ZERO_PAYMENT_TOKEN,
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          blockNumber: blockNumber!.toString(),
        });
        break;

      case "AppealStakeDeposited":
      case "AppealStakeDepositedWithAsset":
        this.eventBus.publish({
          eventName: "contract.appeal_stake_deposited",
          eventVersion: 1,
          occurredAt,
          disputeId: decodedArgs.disputeId?.toString(),
          appealerAddress: decodedArgs.appealer,
          appealStake: decodedArgs.amount?.toString(),
          paymentToken: decodedArgs.token ?? ZERO_PAYMENT_TOKEN,
          chainId,
          contractAddress: address,
          transactionHash: transactionHash!,
          blockNumber: blockNumber!.toString(),
        });
        break;
    }
  }

  // ============ Manual Indexing Methods ============

  /**
   * Manually index a specific transaction (for testing/debugging).
   *
   * `force` republishes typed events even when the raw ContractEvent row was
   * already recorded — used to replay events whose downstream handlers were
   * skipped (e.g. a Sold event indexed under a mismatched chainId).
   */
  async indexTransaction(txHash: string, chainId: number, options?: { force?: boolean }) {
    const config = CHAIN_CONFIGS[chainId];
    if (!config) {
      throw new Error(`No configuration for chain ${chainId}`);
    }

    const client = createPublicClient({
      chain: config.chain,
      transport: http(config.rpcUrl),
    });

    const receipt = await client.getTransactionReceipt({ hash: txHash as `0x${string}` });

    for (const log of receipt.logs) {
      await this.processLog(log, chainId, options);
    }

    return { processed: receipt.logs.length };
  }

  /**
   * Reset indexer to reprocess from a specific block
   */
  async resetIndexer(chainId: number, fromBlock: bigint) {
    // Bumping the epoch fences a poller that is mid-batch (in any process), so
    // it cannot overwrite this reset with its own progress. Its next cycle
    // re-acquires the lease and reads the reset cursor.
    await prisma.indexerState.update({
      where: { chainId },
      data: { lastBlockNumber: fromBlock - 1n, leaseEpoch: { increment: 1 } },
    });

    this.logger.log(`Reset indexer for chain ${chainId} to block ${fromBlock}`);
  }

  /**
   * Get indexer status.
   *
   * `staleSeconds` is time since the chain's cursor heartbeat; `healthy`
   * reflects the watched chain only (enabled + cursor row exists + not
   * stale), so a monitor can alert on it directly. Threshold is tunable via
   * INDEXER_STALE_THRESHOLD_SECONDS (default 300).
   */
  async getStatus() {
    const enabled = process.env.ENABLE_CONTRACT_INDEXER === "true";
    const watchedChainId = resolveIndexerChainId();
    const staleThresholdSeconds = parsePositiveIntegerEnv("INDEXER_STALE_THRESHOLD_SECONDS", 300);
    const now = Date.now();

    const states = await prisma.indexerState.findMany();
    const chains = states.map((s) => {
      const staleSeconds = Math.max(0, Math.floor((now - s.updatedAt.getTime()) / 1000));
      return {
        chainId: s.chainId,
        lastBlockNumber: s.lastBlockNumber.toString(),
        updatedAt: s.updatedAt,
        staleSeconds,
        stale: staleSeconds > staleThresholdSeconds,
        leaseEpoch: s.leaseEpoch.toString(),
        leaseHeld: s.leaseOwnerId !== null && s.leaseExpiresAt !== null && s.leaseExpiresAt.getTime() > now,
        leaseExpiresAt: s.leaseExpiresAt,
      };
    });

    const watched = chains.find((c) => c.chainId === watchedChainId) ?? null;
    return {
      enabled,
      watchedChainId,
      staleThresholdSeconds,
      healthy: enabled && watched !== null && !watched.stale,
      chains,
    };
  }
}
