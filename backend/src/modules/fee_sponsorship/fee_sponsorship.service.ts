import { createHash, timingSafeEqual } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { getAddress, isAddress, type Address } from "viem";
import { isStablecoinPaymentAsset } from "../payments/payment-asset-metadata";
import { PaymentsService } from "../payments/payments.service";
import { configuredShowCampaignEscrowAddress } from "../shows/shows.service";
import { AccountNonceReader } from "./account_nonce_reader";
import { type SponsoredFeeLedger } from "./fee_sponsorship_ledger";
import { SponsoredAccountDirectory } from "./sponsored_account_directory";
import {
  judgeSponsoredCalls,
  readSponsoredNonce,
  type SponsoredAction,
  type SponsoredCallTargets,
  type SponsorshipRefusal,
} from "./sponsored_calls";

export const SPONSORED_FEE_LEDGER = Symbol("SPONSORED_FEE_LEDGER");

export const DEFAULT_SPONSORED_OPERATIONS_PER_DAY = 20;
const MAX_SPONSORED_OPERATIONS_PER_DAY = 1_000;
/** A shorter token is treated as not set. */
const MIN_TOKEN_LENGTH = 32;

export type FeeSponsorshipRefusal =
  | SponsorshipRefusal
  | "unreadable_request"
  | "wrong_project"
  | "chain_not_supported"
  | "unknown_account"
  | "nonce_not_expected"
  | "daily_limit";

export type FeeSponsorshipDecision =
  | { proceed: true; action: SponsoredAction; account: Address; usedToday: number }
  | { proceed: false; reason: FeeSponsorshipRefusal };

const ZERO_ADDRESS_PATTERN = /^0x0{40}$/i;

/** Per-chain setting names, most specific first, as the contracts module reads them. */
// A chain not named here has no contracts, so nothing is sponsored on it.
const CHAIN_PREFIXES: Record<number, string[]> = {
  31337: [""],
  11155111: ["SEPOLIA_", ""],
  84532: ["BASE_SEPOLIA_", ""],
};

function configuredAddress(env: NodeJS.ProcessEnv, chainId: number, name: string): Address | null {
  for (const prefix of CHAIN_PREFIXES[chainId] ?? []) {
    const raw = env[`${prefix}${name}`]?.trim();
    if (!raw || !isAddress(raw, { strict: false }) || ZERO_ADDRESS_PATTERN.test(raw)) continue;
    return getAddress(raw);
  }
  return null;
}

/**
 * This deployment's provider project, when it names one. Older deployments
 * name it only at the end of the passkey service address.
 */
function configuredProviderProjectId(env: NodeJS.ProcessEnv = process.env): string | null {
  const projectId =
    (env.ZERODEV_PROJECT_ID ?? "").trim() ||
    ((env.PASSKEY_SERVER_URL ?? "").trim().replace(/\/+$/, "").split("/").pop() ?? "");
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId) ? projectId : null;
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** A nonce as the provider sends it: a hex string, a decimal string or a number. */
function nonceOf(nonce: unknown): bigint | null {
  if (typeof nonce === "number") return Number.isSafeInteger(nonce) && nonce >= 0 ? BigInt(nonce) : null;
  if (typeof nonce !== "string") return null;
  const trimmed = nonce.trim().toLowerCase();
  return /^(0x[0-9a-f]{1,64}|[0-9]{1,78})$/.test(trimmed) ? BigInt(trimmed) : null;
}

function chainIdOf(value: unknown): number | null {
  const parsed = typeof value === "string" && /^[0-9]{1,12}$/.test(value) ? Number(value) : value;
  return typeof parsed === "number" && Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Answers the paymaster provider's question "should this operation be
 * sponsored?".
 *
 * Yes needs all of: every call is on the list (`sponsored_calls.ts`), the
 * sender is a Resonate account, the nonce is the one the chain expects next
 * from it, and the account is under its daily cap. Any doubt is a no. A no never blocks a person: the app sends the same operation
 * again with the account's own fee money.
 *
 * The provider applies its own limits on top (the answer leaves its default,
 * which requires both to agree), so a project-wide budget set there still
 * holds whatever this service answers.
 */
@Injectable()
export class FeeSponsorshipService {
  private readonly logger = new Logger(FeeSponsorshipService.name);

  constructor(
    private readonly payments: PaymentsService,
    private readonly accounts: SponsoredAccountDirectory,
    private readonly nonces: AccountNonceReader,
    @Inject(SPONSORED_FEE_LEDGER) private readonly ledger: SponsoredFeeLedger,
  ) {}

  private token(): string | null {
    const token = process.env.FEE_SPONSORSHIP_WEBHOOK_TOKEN?.trim() ?? "";
    return token.length >= MIN_TOKEN_LENGTH ? token : null;
  }

  /** Whether `candidate` is the secret the provider was given. False when none is set. */
  tokenMatches(candidate: string | undefined): boolean {
    const token = this.token();
    if (!token || typeof candidate !== "string" || candidate.length === 0) return false;
    return timingSafeEqual(digest(candidate), digest(token));
  }

  dailyLimit(): number {
    const raw = process.env.FEE_SPONSORSHIP_DAILY_LIMIT?.trim();
    if (!raw) return DEFAULT_SPONSORED_OPERATIONS_PER_DAY;
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 1) return DEFAULT_SPONSORED_OPERATIONS_PER_DAY;
    return Math.min(parsed, MAX_SPONSORED_OPERATIONS_PER_DAY);
  }

  targets(chainId: number): SponsoredCallTargets | null {
    // The show escrow setting has a fallback that answers for any chain, so the chain is checked first.
    if (!CHAIN_PREFIXES[chainId]) return null;
    const env = process.env;
    const contentProtection = configuredAddress(env, chainId, "CONTENT_PROTECTION_ADDRESS");
    const marketplace = configuredAddress(env, chainId, "MARKETPLACE_ADDRESS");
    const escrow = configuredShowCampaignEscrowAddress(chainId);
    const showEscrow = escrow ? getAddress(escrow) : null;
    const purchasePayTo = configuredAddress(env, chainId, "X402_PAYOUT_ADDRESS");
    if (!contentProtection && !marketplace && !showEscrow && !purchasePayTo) return null;

    const paymentTokens = this.payments
      .getPaymentAssets(chainId)
      .assets.filter((asset) => asset.enabled !== false && isStablecoinPaymentAsset(asset))
      .map((asset) => asset.tokenAddress)
      .filter((address): address is string => !!address && isAddress(address, { strict: false }))
      .map((address) => getAddress(address));
    return { contentProtection, marketplace, showEscrow, paymentTokens, purchasePayTo };
  }

  async decide(body: unknown, now: Date = new Date()): Promise<FeeSponsorshipDecision> {
    const decision = await this.judge(body, now);
    if (decision.proceed) {
      this.logger.log(
        `Sponsoring ${decision.action} for ${decision.account} (${decision.usedToday} of ${this.dailyLimit()} today)`,
      );
    } else {
      this.logger.log(`Not sponsoring: ${decision.reason}`);
    }
    return decision;
  }

  private async judge(body: unknown, now: Date): Promise<FeeSponsorshipDecision> {
    const request = asRecord(body);
    const userOp = asRecord(request?.userOp);
    const chainId = chainIdOf(request?.chainId);
    const sender = userOp?.sender;
    const callData = userOp?.callData;
    const nonce = nonceOf(userOp?.nonce);
    if (
      !request ||
      !userOp ||
      chainId === null ||
      nonce === null ||
      typeof sender !== "string" ||
      !isAddress(sender, { strict: false }) ||
      typeof callData !== "string"
    ) {
      return { proceed: false, reason: "unreadable_request" };
    }

    const expectedProject = configuredProviderProjectId();
    if (expectedProject && request.projectId !== expectedProject) {
      return { proceed: false, reason: "wrong_project" };
    }

    const targets = this.targets(chainId);
    if (!targets) return { proceed: false, reason: "chain_not_supported" };

    const verdict = judgeSponsoredCalls(sender, callData, targets);
    if (!verdict.sponsored) return { proceed: false, reason: verdict.reason };

    const account = getAddress(sender);
    if (!(await this.accounts.isResonateAccount(account))) {
      return { proceed: false, reason: "unknown_account" };
    }

    // The provider asks before anything is signed, so anyone can ask about
    // anyone's account. Only the nonce the chain expects next is counted: it
    // is the one the owner's next operation uses, so a stranger's question
    // takes nothing from the owner's day.
    const expected = readSponsoredNonce(nonce);
    if (!expected || (await this.nonces.nextNonce(chainId, account, expected.key)) !== nonce) {
      return { proceed: false, reason: "nonce_not_expected" };
    }

    const { allowed, count } = await this.ledger.record({
      account: `${chainId}:${account.toLowerCase()}`,
      day: now.toISOString().slice(0, 10),
      operation: expected.canonical,
      limit: this.dailyLimit(),
    });
    if (!allowed) return { proceed: false, reason: "daily_limit" };

    return { proceed: true, action: verdict.action, account, usedToday: count };
  }
}
