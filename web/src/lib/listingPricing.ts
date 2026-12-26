import { formatUnits, parseUnits, type Address } from "viem";
import {
  findPaymentAssetForToken,
  isStablecoinAsset,
  paymentAssetSupportsSurface,
  ZERO_PAYMENT_TOKEN,
  type PaymentAsset,
} from "./payments";

export type MarketplaceListingAsset = PaymentAsset | null;

export function selectDefaultMarketplaceListingAsset(input: {
  assets: PaymentAsset[];
  chainId?: number;
  defaultAssetId?: string | null;
}): MarketplaceListingAsset {
  const candidates = input.assets.filter((asset) => {
    if (input.chainId && asset.chainId !== input.chainId) return false;
    return paymentAssetSupportsSurface(asset, "marketplace");
  });

  // Prices are in stablecoins only, so the candidates are all stablecoins.
  // With none configured there is nothing to list in: callers must not list.
  const defaultAsset = input.defaultAssetId
    ? candidates.find((asset) => asset.assetId === input.defaultAssetId)
    : null;
  return defaultAsset ?? candidates[0] ?? null;
}

/**
 * Listings priced in a configured stablecoin first, the order otherwise kept.
 * An older listing priced in the native token cannot be bought, so it must not
 * stand in front of one that can.
 */
export function preferStablecoinListings<T extends { paymentToken?: string | null; chainId?: number }>(
  listings: readonly T[],
  assets: PaymentAsset[],
): T[] {
  const inStablecoin = (listing: T) => {
    const asset = findPaymentAssetForToken(assets, listing.chainId, listing.paymentToken);
    return asset !== null && isStablecoinAsset(asset);
  };
  return [...listings.filter(inStablecoin), ...listings.filter((listing) => !inStablecoin(listing))];
}

export function listingPaymentToken(asset: MarketplaceListingAsset): Address {
  return (asset?.tokenAddress ?? ZERO_PAYMENT_TOKEN) as Address;
}

export function listingAssetSymbol(asset: MarketplaceListingAsset): string {
  return asset?.symbol ?? "ETH";
}

export function listingAssetDecimals(asset: MarketplaceListingAsset): number {
  return asset?.decimals ?? 18;
}

export function parseListingPriceUnits(input: {
  price: string;
  asset: MarketplaceListingAsset;
}): bigint {
  return parseUnits(input.price || "0", listingAssetDecimals(input.asset));
}

export function convertCanonicalListingPriceToAssetUnits(input: {
  canonicalPriceWei: bigint;
  asset: MarketplaceListingAsset;
}): bigint {
  const canonicalAmount = formatUnits(input.canonicalPriceWei, 18);
  return parseUnits(canonicalAmount, listingAssetDecimals(input.asset));
}

export function formatListingPrice(input: {
  priceUnits: bigint;
  asset: MarketplaceListingAsset;
}): string {
  const formatted = formatUnits(input.priceUnits, listingAssetDecimals(input.asset));
  const [whole, fraction = ""] = formatted.split(".");
  const trimmed = fraction.replace(/0+$/, "").slice(0, 6);
  return `${trimmed ? `${whole}.${trimmed}` : whole} ${listingAssetSymbol(input.asset)}`;
}
