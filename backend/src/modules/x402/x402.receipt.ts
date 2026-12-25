import { createHash, randomUUID } from 'node:crypto';
import { type QuoteLicenseKey, formatUsdcAmount, quoteEntitledNet } from './x402.quote';
import { ZERO_PAYMENT_TOKEN } from '../payments/payment-asset-metadata';
import { plainLicenseTerms } from '../contracts/stem_license_tier';
import { stemSourceFacts } from '../shared/stem-source';

export type X402ReceiptInput = {
  stemId: string;
  stemType: string;
  stemTitle: string | null;
  trackTitle: string | null;
  artist: string | null;
  releaseTitle: string | null;
  hasNft: boolean;
  tokenId: string | null;
  /** Where the stem's audio comes from (#1976); recorded on the receipt next to the license. */
  stemSource?: { source?: string | null; separationModel?: string | null } | null;
  licenseKey?: QuoteLicenseKey;
  amountUsd: number;
  /** Exact decimal token amount from the server's canonical payment terms. */
  amount?: string;
  paymentAsset?: {
    assetId: string;
    tokenAddress: string;
    symbol: string;
    decimals: number;
    amountUnits: string;
  };
  network: string;
  payTo: string;
  resource: string;
  quoteUrl: string;
  mimeType: string;
  contentLength: number;
  eventTransactionHash: string;
  paymentHeader?: string | null;
  purchasedAt?: Date;
  /**
   * The platform fee rate of the license that was quoted (#2344). When given, the
   * receipt records the quoted `netToSeller` (the artist's entitled net) beside
   * the gross, so artist reporting never has to guess it later.
   */
  feeBps?: number;
  settlement?: {
    status: 'download_only' | 'contract_required_missing' | 'contract_backed' | 'contract_failed';
    entitlement: 'download_access' | 'marketplace_purchase' | 'license';
    listingId?: string | null;
    listingChainId?: number | null;
    listingContractAddress?: string | null;
    tokenId?: string | null;
    transactionHash?: string | null;
    eventName?: string | null;
    reason?: string | null;
  };
};

const LICENSE_NAMES: Record<QuoteLicenseKey, string> = {
  personal: 'Personal',
  remix: 'Remix',
  commercial: 'Commercial',
};

export function buildStemX402Receipt(input: X402ReceiptInput) {
  const purchasedAt = input.purchasedAt ?? new Date();
  const licenseKey = input.licenseKey ?? 'personal';
  const normalizedAmount = input.amount ?? formatUsdcAmount(input.amountUsd);
  const paymentAsset = input.paymentAsset ?? {
    assetId: 'x402:usdc',
    tokenAddress: ZERO_PAYMENT_TOKEN,
    symbol: 'USDC',
    decimals: 6,
    amountUnits: toTokenAmount(input.amountUsd, 6),
  };
  const paymentProofDigest = input.paymentHeader
    ? createHash('sha256').update(input.paymentHeader).digest('hex')
    : null;

  return {
    receiptId: `x402r_${randomUUID()}`,
    version: '1',
    type: 'resonate.x402.purchase_receipt',
    protocol: 'x402',
    purchasedAt: purchasedAt.toISOString(),
    resource: {
      kind: 'stem',
      stemId: input.stemId,
      stemType: input.stemType,
      stemTitle: input.stemTitle,
      trackTitle: input.trackTitle,
      artist: input.artist,
      releaseTitle: input.releaseTitle,
      hasNft: input.hasNft,
      tokenId: input.tokenId,
      source: input.stemSource
        ? stemSourceFacts({
            type: input.stemType,
            source: input.stemSource.source,
            separationModel: input.stemSource.separationModel,
            mimeType: input.mimeType,
          })
        : null,
      endpoint: input.resource,
      quoteUrl: input.quoteUrl,
      mimeType: input.mimeType,
      contentLength: input.contentLength,
    },
    payment: {
      protocol: 'x402',
      scheme: 'exact',
      network: input.network,
      payTo: input.payTo,
      currency: paymentAsset.symbol,
      amount: normalizedAmount,
      amountUsd: normalizedAmount,
      canonicalAmountUsd: normalizedAmount,
      settlementAmount: normalizedAmount,
      settlementAmountUnits: paymentAsset.amountUnits,
      displayAmount: `${normalizedAmount} ${paymentAsset.symbol}`,
      asset: {
        assetId: paymentAsset.assetId,
        tokenAddress: paymentAsset.tokenAddress,
        symbol: paymentAsset.symbol,
        decimals: paymentAsset.decimals,
      },
      paymentProofSha256: paymentProofDigest,
      ...(input.feeBps === undefined
        ? {}
        : { quote: quoteEntitledNet(paymentAsset.amountUnits, input.feeBps) }),
    },
    license: {
      key: licenseKey,
      name: LICENSE_NAMES[licenseKey],
      terms: plainLicenseTerms(licenseKey),
      currency: paymentAsset.symbol,
      amount: normalizedAmount,
      amountUsd: normalizedAmount,
      settlementAmount: normalizedAmount,
      settlementAmountUnits: paymentAsset.amountUnits,
      displayAmount: `${normalizedAmount} ${paymentAsset.symbol}`,
      scope: 'base stem download access via x402',
    },
    settlement: {
      rail: 'x402',
      status: input.settlement?.status ?? 'download_only',
      entitlement: input.settlement?.entitlement ?? 'download_access',
      listingId: input.settlement?.listingId ?? null,
      listingChainId: input.settlement?.listingChainId ?? null,
      listingContractAddress: input.settlement?.listingContractAddress ?? null,
      tokenId: input.settlement?.tokenId ?? input.tokenId,
      transactionHash: input.settlement?.transactionHash ?? null,
      eventName: input.settlement?.eventName ?? null,
      reason: input.settlement?.reason ?? null,
    },
    provenance: {
      eventName: 'x402.purchase',
      transactionHash: input.eventTransactionHash,
    },
  };
}

export function encodeX402ReceiptHeader(receipt: ReturnType<typeof buildStemX402Receipt>) {
  return Buffer.from(JSON.stringify(receipt)).toString('base64url');
}

function toTokenAmount(amount: number, decimals: number): string {
  const [intPart, decPart = ''] = String(amount).split('.');
  const paddedDec = decPart.padEnd(decimals, '0').slice(0, decimals);
  return (intPart + paddedDec).replace(/^0+/, '') || '0';
}
