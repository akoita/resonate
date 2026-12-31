import { Injectable, Logger, Optional } from "@nestjs/common";
import { prisma } from "../../db/prisma";
import type { AgentLicenseType } from "./agent_runtime.types";
import {
  isSelfServeLicenseTier,
  LICENSE_BY_REQUEST_MESSAGE,
} from "../contracts/stem_license_tier";
import {
  type AgentPaymentRail,
  PolicyGuardService,
  type PolicyGuardResult,
} from "./policy_guard.service";
import { X402Config } from "../x402/x402.config";
import {
  type X402PaymentChallenge,
  X402PaymentService,
} from "../x402/x402.payment.service";
import { buildStemX402Receipt } from "../x402/x402.receipt";
import { getX402ChainId, resolveX402AssetInfo } from "../x402/x402.public";
import { PaymentsService } from "../payments/payments.service";
import { loadX402DirectPurchaseCommerceSettled, publishCommerceSettled } from "../analytics/analytics_commerce_settled";
import { EventBus } from "../shared/event_bus";
import {
  isSeparatedStem,
  SEPARATED_STEM_NOT_SOLD_CODE,
  SEPARATED_STEM_NOT_SOLD_REFUSAL,
} from "../shared/stem-source";

export interface PaymentRouterInput {
  sessionId: string;
  userId: string;
  rail?: AgentPaymentRail;
  licenseType?: AgentLicenseType;
  priceUsd?: number;
  budgetRemainingUsd: number;
  allowedRails?: AgentPaymentRail[];
  allowedLicenseTypes?: AgentLicenseType[];
  stemId?: string;
  paymentProof?: string;
  paymentRequirements?: unknown;
  resourceUrl?: string;
}

export interface PaymentRouterResult {
  success: boolean;
  rail: AgentPaymentRail;
  status: "confirmed" | "rejected" | "failed" | "payment_required";
  reason?: string;
  message?: string;
  transactionId?: string;
  txHash?: string;
  remaining?: number;
  priceUsd?: number;
  licenseType?: AgentLicenseType;
  stemId?: string;
  paymentChallenge?: X402PaymentChallenge;
  paymentRequirements?: unknown;
  receiptId?: string;
  receipt?: ReturnType<typeof buildStemX402Receipt>;
  policy?: PolicyGuardResult;
}

type X402Stem = NonNullable<Awaited<ReturnType<PaymentRouterService["findX402Stem"]>>>;

@Injectable()
export class PaymentRouterService {
  constructor(
    private readonly policyGuard: PolicyGuardService,
    @Optional()
    private readonly x402Rail?: X402PaymentService,
    @Optional()
    private readonly x402Config?: X402Config,
    @Optional()
    private readonly paymentsService?: PaymentsService,
    @Optional()
    private readonly eventBus?: EventBus,
  ) {}

  private readonly logger = new Logger(PaymentRouterService.name);

  /**
   * The x402 rail is the only one: without a payment proof it answers with a
   * priced quote (`payment_required`), and it settles only the proof a person's
   * client sends back. The server holds no key that can pay for a listener.
   */
  async purchase(input: PaymentRouterInput): Promise<PaymentRouterResult> {
    const rail = input.rail ?? "x402";
    const licenseType = input.licenseType ?? "personal";
    return this.purchaseWithX402({ ...input, rail, licenseType });
  }

  private async purchaseWithX402(
    input: PaymentRouterInput & { rail: "x402"; licenseType: AgentLicenseType },
  ): Promise<PaymentRouterResult> {
    if (!this.x402Rail || !this.x402Config?.enabled || !this.x402Config.payoutAddress) {
      return {
        success: false,
        rail: "x402",
        status: "rejected",
        reason: "x402_not_configured",
      };
    }

    if (!input.stemId) {
      return {
        success: false,
        rail: "x402",
        status: "rejected",
        reason: "stem_required",
      };
    }

    // Business use is a request to the artist: no challenge is built and
    // nothing is charged, whatever the session allows (ADR-LD-12 §5, #3133).
    if (!isSelfServeLicenseTier(input.licenseType)) {
      return {
        success: false,
        rail: "x402",
        status: "rejected",
        reason: "license_not_allowed",
        message: LICENSE_BY_REQUEST_MESSAGE,
        licenseType: input.licenseType,
        stemId: input.stemId,
      };
    }

    const stem = await this.findX402Stem(input.stemId);
    if (!stem) {
      return {
        success: false,
        rail: "x402",
        status: "rejected",
        reason: "stem_not_found",
        stemId: input.stemId,
      };
    }
    // ADR-LD-11 §2 (#3134): a separated part is not sold as a file. No
    // challenge is built and nothing is charged.
    if (isSeparatedStem(stem)) {
      return {
        success: false,
        rail: "x402",
        status: "rejected",
        reason: SEPARATED_STEM_NOT_SOLD_CODE,
        message: SEPARATED_STEM_NOT_SOLD_REFUSAL.message,
        licenseType: input.licenseType,
        stemId: input.stemId,
      };
    }

    const amountUsd = this.x402Rail.resolveLicenseAmountUsd(
      stem.pricing,
      input.licenseType,
    );
    const paymentChallenge = await this.x402Rail.buildPaymentChallenge({
      stemId: stem.id,
      licenseType: input.licenseType,
      resourceUrl: input.resourceUrl ?? `/api/stems/${stem.id}/x402`,
      description: `Purchase ${input.licenseType} license for stem ${stem.id} via agent x402 rail`,
      mimeType: this.mimeType(stem),
    });
    const policy = this.policyGuard.evaluate({
      sessionId: input.sessionId,
      userId: input.userId,
      rail: "x402",
      licenseType: input.licenseType,
      priceUsd: amountUsd,
      budgetRemainingUsd: input.budgetRemainingUsd,
      allowedRails: input.allowedRails,
      allowedLicenseTypes: input.allowedLicenseTypes,
    });

    if (!policy.allowed) {
      return {
        success: false,
        rail: "x402",
        status: "rejected",
        reason: policy.reason,
        remaining: policy.remainingUsd,
        priceUsd: amountUsd,
        licenseType: input.licenseType,
        stemId: stem.id,
        policy,
      };
    }

    if (!input.paymentProof) {
      return {
        success: false,
        rail: "x402",
        status: "payment_required",
        reason: "payment_required",
        remaining: policy.remainingUsd,
        priceUsd: amountUsd,
        licenseType: input.licenseType,
        stemId: stem.id,
        paymentChallenge,
        paymentRequirements: paymentChallenge.paymentRequirements,
        policy,
      };
    }

    const verified = await this.x402Rail.verifyAndSettle(
      input.paymentProof,
      input.paymentRequirements ?? paymentChallenge.paymentRequirements,
    );
    if (!verified.ok) {
      return {
        success: false,
        rail: "x402",
        status: "failed",
        reason: verified.reason,
        remaining: policy.remainingUsd,
        priceUsd: amountUsd,
        licenseType: input.licenseType,
        stemId: stem.id,
        paymentChallenge,
        paymentRequirements: paymentChallenge.paymentRequirements,
        policy,
      };
    }

    const purchasedAt = new Date();
    const transactionHash = `x402:agent:${stem.id}:${purchasedAt.getTime()}`;
    const assetInfo = resolveX402AssetInfo(
      this.x402Config.network,
      this.paymentsService?.getPaymentAssets(this.x402Config.chainId).assets,
    );
    const receipt = buildStemX402Receipt({
      stemId: stem.id,
      stemType: stem.type,
      stemTitle: stem.title ?? null,
      trackTitle: stem.track?.title ?? null,
      artist: stem.track?.release?.primaryArtist ?? null,
      releaseTitle: stem.track?.release?.title ?? null,
      hasNft: !!stem.nftMint,
      tokenId: stem.nftMint?.tokenId?.toString() ?? null,
      stemSource: stem,
      licenseKey: input.licenseType,
      amountUsd,
      paymentAsset: {
        assetId: assetInfo.assetId,
        tokenAddress: assetInfo.address,
        symbol: assetInfo.symbol,
        decimals: assetInfo.decimals,
        amountUnits: this.toTokenAmount(amountUsd, assetInfo.decimals),
      },
      network: this.x402Config.network,
      payTo: this.x402Config.payoutAddress,
      resource: input.resourceUrl ?? `/api/stems/${stem.id}/x402`,
      quoteUrl: `/api/stems/${stem.id}/x402/info`,
      mimeType: this.mimeType(stem),
      contentLength: 0,
      eventTransactionHash: transactionHash,
      paymentHeader: input.paymentProof,
      purchasedAt,
      feeBps: this.x402Config.licensePricing[input.licenseType].feeBps,
    });

    await prisma.contractEvent.create({
      data: {
        eventName: "x402.purchase",
        chainId: getX402ChainId(this.x402Config.network),
        contractAddress: this.x402Config.payoutAddress,
        transactionHash,
        logIndex: 0,
        blockNumber: BigInt(0),
        blockHash: "",
        args: {
          source: "agent_payment_router",
          sessionId: input.sessionId,
          userId: input.userId,
          stemId: stem.id,
          stemType: stem.type,
          trackId: stem.trackId,
          trackTitle: stem.track?.title,
          payTo: this.x402Config.payoutAddress,
          network: this.x402Config.network,
          receiptId: receipt.receiptId,
          licenseKey: receipt.license.key,
          amount: receipt.payment.amount,
          amountUsd: receipt.payment.amountUsd,
          canonicalAmountUsd: receipt.payment.canonicalAmountUsd,
          settlementAmount: receipt.payment.settlementAmount,
          settlementAmountUnits: receipt.payment.settlementAmountUnits,
          currency: receipt.payment.currency,
          paymentToken: receipt.payment.asset.tokenAddress,
          paymentAssetId: receipt.payment.asset.assetId,
          paymentAssetSymbol: receipt.payment.asset.symbol,
          paymentAssetDecimals: receipt.payment.asset.decimals,
          paymentProofSha256: receipt.payment.paymentProofSha256,
          // The quoted net to the seller (#2344): an entitlement, recorded at the time of sale.
          quote: receipt.payment.quote,
        },
        processedAt: purchasedAt,
      },
    });

    // #2144: a direct x402 payment, never through the marketplace contract, so
    // no other rail counts it. Never fails the purchase.
    await publishCommerceSettled(
      this.eventBus,
      () => loadX402DirectPurchaseCommerceSettled({ transactionHash, logIndex: 0 }),
      this.logger,
      `agent x402 receipt=${receipt.receiptId}`,
    );

    return {
      success: true,
      rail: "x402",
      status: "confirmed",
      reason: "payment_confirmed",
      transactionId: receipt.receiptId,
      txHash: transactionHash,
      remaining: policy.remainingUsd,
      priceUsd: amountUsd,
      licenseType: input.licenseType,
      stemId: stem.id,
      receiptId: receipt.receiptId,
      receipt,
      policy,
    };
  }

  private findX402Stem(stemId: string) {
    return prisma.stem.findUnique({
      where: { id: stemId },
      include: {
        pricing: true,
        nftMint: { select: { tokenId: true } },
        track: {
          include: {
            release: { select: { title: true, primaryArtist: true } },
          },
        },
      },
    });
  }

  private mimeType(stem: X402Stem) {
    return stem.mimeType || "audio/mpeg";
  }

  private toTokenAmount(amount: number, decimals: number): string {
    const [intPart, decPart = ""] = String(amount).split(".");
    const paddedDec = decPart.padEnd(decimals, "0").slice(0, decimals);
    return (intPart + paddedDec).replace(/^0+/, "") || "0";
  }
}
