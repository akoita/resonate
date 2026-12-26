import type { X402LicenseKey, X402LicensePricing } from "./x402.config";
import {
  LICENSE_BY_REQUEST_CODE,
  LICENSE_BY_REQUEST_MESSAGE,
  plainLicenseTerms,
} from "../contracts/stem_license_tier";
import { stemSourceFacts, type StemSourceFacts } from "../shared/stem-source";

export type QuoteLicenseKey = X402LicenseKey;

export type X402QuoteInput = {
  stemId: string;
  /** The stem's track, so a by-request entry can name what to ask about. */
  trackId?: string | null;
  type: string;
  title: string | null;
  trackTitle: string | null;
  artist: string | null;
  releaseTitle: string | null;
  hasNft: boolean;
  tokenId: string | null;
  /**
   * Where the stem's audio comes from (#1976): the quote shows it next to the
   * license terms. Omitted for callers that carry no stem row; the source is
   * then reported as unknown (null) rather than guessed.
   */
  source?: { source?: string | null; separationModel?: string | null; mimeType?: string | null } | null;
  basePlayPriceUsd?: number | null;
  remixLicenseUsd?: number | null;
  listingWei?: string | null;
  network: string;
  payTo: string;
  licensePricing: X402LicensePricing;
};

export function formatUsdcAmount(value: number): string {
  return value.toFixed(6).replace(/\.?0+$/, "");
}

/**
 * Convert a USD amount into the token's smallest-unit integer string (e.g.
 * 0.50 → "500000" at 6 decimals). Shared by every x402 resource so stem and
 * moment challenges encode amounts identically.
 */
export function toX402TokenAmount(amount: number, decimals: number): string {
  const [intPart, decPart = ""] = String(amount).split(".");
  const paddedDec = decPart.padEnd(decimals, "0").slice(0, decimals);
  return (intPart + paddedDec).replace(/^0+/, "") || "0";
}

/**
 * What the quote promised the seller for one sale, in the payment token's
 * smallest unit (#2344): the platform fee at the license's rate
 * (`floor(amount x bps / 10000)`, as the quote and the marketplace contract round
 * it) and the remainder, `netToSeller`. Recorded on the receipt at settlement
 * time so a later change of the configured rate never rewrites a past sale. This
 * is an ENTITLEMENT (what the artist is owed), not a payout fact.
 */
export type X402EntitledNetQuote = {
  feeBps: number;
  platformFeeUnits: string;
  netToSellerUnits: string;
};

export function quoteEntitledNet(amountUnits: string, feeBps: number): X402EntitledNetQuote | null {
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 10_000) return null;
  if (!/^\d+$/.test(amountUnits)) return null;
  const amount = BigInt(amountUnits);
  const fee = (amount * BigInt(feeBps)) / 10_000n;
  return { feeBps, platformFeeUnits: fee.toString(), netToSellerUnits: (amount - fee).toString() };
}

export function toUsdBreakdown(amount: number, feeBps: number) {
  const feeUsd = amount * feeBps / 10_000;
  const netToSellerUsd = Math.max(0, amount - feeUsd);
  return {
    feeBps,
    royaltyBps: null,
    platformFee: {
      currency: "USDC",
      amount: formatUsdcAmount(feeUsd),
      usd: feeUsd,
    },
    royalty: null,
    netToSeller: {
      currency: "USDC",
      amount: formatUsdcAmount(netToSellerUsd),
      usd: netToSellerUsd,
    },
  };
}

function makeLicenseOption(key: QuoteLicenseKey, amount: number, feeBps: number) {
  const normalized = formatUsdcAmount(amount);
  return {
    key,
    terms: plainLicenseTerms(key),
    price: {
      currency: "USDC",
      amount: normalized,
    },
    displayPrice: `${normalized} USDC`,
    breakdown: toUsdBreakdown(amount, feeBps),
  };
}

function resolveQuoteSource(input: X402QuoteInput): StemSourceFacts | null {
  if (!input.source) return null;
  return stemSourceFacts({
    type: input.type,
    source: input.source.source,
    separationModel: input.source.separationModel,
    mimeType: input.source.mimeType,
  });
}

export function buildStemX402Quote(input: X402QuoteInput) {
  const personalPrice = input.basePlayPriceUsd ?? input.licensePricing.personal.amountUsd;
  const remixPrice = input.remixLicenseUsd ?? input.licensePricing.remix.amountUsd;

  const purchaseUrl = `/api/stems/${input.stemId}/x402`;
  const quoteUrl = `/api/stems/${input.stemId}/x402/info`;

  const licenseOptions = [
    makeLicenseOption("personal", personalPrice, input.licensePricing.personal.feeBps),
    makeLicenseOption("remix", remixPrice, input.licensePricing.remix.feeBps),
  ];

  const fromAmount = formatUsdcAmount(Math.min(personalPrice, remixPrice));
  const toAmount = formatUsdcAmount(Math.max(personalPrice, remixPrice));

  return {
    stemId: input.stemId,
    type: input.type,
    title: input.title,
    trackTitle: input.trackTitle,
    artist: input.artist,
    releaseTitle: input.releaseTitle,
    hasNft: input.hasNft,
    tokenId: input.tokenId,
    // Official (lossless, uploaded by the artist) or Separated (AI), with the
    // plain description and the separation model (#1976).
    source: resolveQuoteSource(input),
    price: {
      currency: "USDC",
      amount: fromAmount,
      display: `${fromAmount} USDC`,
      usd: personalPrice,
    },
    priceSummary: {
      currency: "USDC",
      from: fromAmount,
      to: toAmount,
      display:
        fromAmount === toAmount
          ? `${fromAmount} USDC`
          : `${fromAmount}-${toAmount} USDC`,
    },
    licenseOptions,
    // Use in adverts, films or branded content is not sold at a fixed price
    // (ADR-LD-12 §5, #3133): the buyer asks the artist.
    byRequest: [
      {
        key: "business_use",
        code: LICENSE_BY_REQUEST_CODE,
        terms: LICENSE_BY_REQUEST_MESSAGE,
        requestUrl: `/api/license-requests`,
        trackId: input.trackId ?? null,
      },
    ],
    purchase: {
      protocol: "x402",
      scheme: "exact",
      network: input.network,
      payTo: input.payTo,
      endpoint: purchaseUrl,
      quoteUrl,
    },
    x402: {
      network: input.network,
      payTo: input.payTo,
      scheme: "exact",
      endpoint: purchaseUrl,
      quoteUrl,
    },
    alternativeOffers: input.listingWei
      ? [
          {
            type: "marketplace_listing",
            currency: "ETH",
            amountWei: input.listingWei,
          },
        ]
      : [],
  };
}
