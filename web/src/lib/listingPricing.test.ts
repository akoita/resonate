import { describe, expect, it } from "vitest";
import {
  convertCanonicalListingPriceToAssetUnits,
  formatListingPrice,
  listingPaymentToken,
  parseListingPriceUnits,
  preferStablecoinListings,
  selectDefaultMarketplaceListingAsset,
} from "./listingPricing";
import { ZERO_PAYMENT_TOKEN, type PaymentAsset } from "./payments";

const native: PaymentAsset = {
  assetId: "base-sepolia:eth",
  chainId: 84532,
  symbol: "ETH",
  name: "Ether",
  kind: "native",
  tokenAddress: ZERO_PAYMENT_TOKEN,
  decimals: 18,
  enabled: true,
  settlement: ["marketplace"],
  pricingStrategy: "fixed_test_price",
};

const usdc: PaymentAsset = {
  assetId: "base-sepolia:usdc",
  chainId: 84532,
  symbol: "USDC",
  name: "USD Coin",
  kind: "stablecoin",
  tokenAddress: "0x00000000000000000000000000000000000000a0",
  decimals: 6,
  enabled: true,
  settlement: ["marketplace", "x402"],
  pricingStrategy: "usd_pegged",
};

describe("marketplace listing pricing", () => {
  it("lists in the configured stablecoin, even when the default names the native token", () => {
    const asset = selectDefaultMarketplaceListingAsset({
      assets: [native, usdc],
      chainId: 84532,
      defaultAssetId: native.assetId,
    });

    expect(asset?.assetId).toBe(usdc.assetId);
    expect(listingPaymentToken(asset)).toBe(usdc.tokenAddress);
  });

  it("picks the default among several stablecoins", () => {
    const eurc: PaymentAsset = { ...usdc, assetId: "base-sepolia:eurc", symbol: "EURC", tokenAddress: "0x00000000000000000000000000000000000000e0" };
    expect(selectDefaultMarketplaceListingAsset({
      assets: [usdc, eurc],
      chainId: 84532,
      defaultAssetId: eurc.assetId,
    })?.assetId).toBe(eurc.assetId);
  });

  it("has nothing to list in when no stablecoin is configured, never the native token", () => {
    expect(selectDefaultMarketplaceListingAsset({
      assets: [native],
      chainId: 84532,
      defaultAssetId: native.assetId,
    })).toBeNull();
    expect(selectDefaultMarketplaceListingAsset({
      assets: [{ ...native, kind: "wrapped_native", tokenAddress: "0x00000000000000000000000000000000000000b0" }],
      chainId: 84532,
    })).toBeNull();
  });

  it("puts stablecoin listings ahead of an older native-priced one, keeping their order", () => {
    const rows = [
      { id: "eth", chainId: 84532, paymentToken: ZERO_PAYMENT_TOKEN },
      { id: "usdc-1", chainId: 84532, paymentToken: usdc.tokenAddress.toUpperCase().replace("0X", "0x") },
      { id: "unknown", chainId: 84532, paymentToken: "0x00000000000000000000000000000000000000ff" },
      { id: "usdc-2", chainId: 84532, paymentToken: usdc.tokenAddress },
    ];
    expect(preferStablecoinListings(rows, [native, usdc]).map((row) => row.id))
      .toEqual(["usdc-1", "usdc-2", "eth", "unknown"]);
    // Nothing known about the assets: the order is left alone.
    expect(preferStablecoinListings(rows, []).map((row) => row.id))
      .toEqual(["eth", "usdc-1", "unknown", "usdc-2"]);
  });

  it("treats an asset configured without a kind as a stablecoin only when dollar-pegged", () => {
    const { kind: _kind, ...usdcNoKind } = usdc;
    const { kind: _nativeKind, ...nativeNoKind } = native;
    void _kind; void _nativeKind;
    expect(selectDefaultMarketplaceListingAsset({
      assets: [nativeNoKind as PaymentAsset, usdcNoKind as PaymentAsset],
      chainId: 84532,
    })?.assetId).toBe(usdc.assetId);
    expect(selectDefaultMarketplaceListingAsset({
      assets: [nativeNoKind as PaymentAsset],
      chainId: 84532,
    })).toBeNull();
  });

  it("parses and formats stablecoin prices with token decimals", () => {
    const units = parseListingPriceUnits({ price: "0.05", asset: usdc });
    expect(units).toBe(50_000n);
    expect(formatListingPrice({ priceUnits: units, asset: usdc })).toBe("0.05 USDC");
  });

  it("converts the existing 18-decimal canonical listing price to USDC units", () => {
    const units = convertCanonicalListingPriceToAssetUnits({
      canonicalPriceWei: 10_000_000_000_000_000n,
      asset: usdc,
    });

    expect(units).toBe(10_000n);
  });
});
