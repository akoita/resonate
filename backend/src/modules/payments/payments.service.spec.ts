import { ConfigService } from "@nestjs/config";
import { PaymentsService } from "./payments.service";

function createService(config: Record<string, string | undefined>) {
  return new PaymentsService(new ConfigService(config));
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("PaymentsService local payment metadata", () => {
  const assets = [
    {
      assetId: "local:eth",
      chainId: 31337,
      symbol: "ETH",
      name: "Local Ether",
      kind: "native",
      tokenAddress: "0x0000000000000000000000000000000000000000",
      decimals: 18,
      enabled: true,
      settlement: ["marketplace", "stake", "dispute", "escrow"],
      pricingStrategy: "fixed_test_price",
    },
    {
      assetId: "local:usdc",
      chainId: 31337,
      symbol: "USDC",
      name: "Mock USD Coin",
      kind: "stablecoin",
      tokenAddress: "0x2222222222222222222222222222222222222222",
      decimals: 6,
      enabled: true,
      settlement: ["marketplace", "stake", "dispute", "escrow", "x402"],
      pricingStrategy: "usd_pegged",
    },
    {
      assetId: "local:weth",
      chainId: 31337,
      symbol: "WETH",
      name: "Wrapped Local Ether",
      kind: "wrapped_native",
      tokenAddress: "0x3333333333333333333333333333333333333333",
      decimals: 18,
      enabled: false,
      settlement: ["marketplace", "stake", "dispute", "escrow"],
      pricingStrategy: "fixed_test_price",
    },
    {
      assetId: "base-sepolia:eth",
      chainId: 84532,
      symbol: "ETH",
      name: "Base Sepolia Ether",
      kind: "native",
      tokenAddress: "0x0000000000000000000000000000000000000000",
      decimals: 18,
      enabled: true,
      settlement: ["marketplace", "stake", "dispute", "escrow"],
      pricingStrategy: "chainlink_feed",
    },
    {
      assetId: "base-sepolia:usdc",
      chainId: 84532,
      symbol: "USDC",
      name: "USD Coin",
      kind: "stablecoin",
      tokenAddress: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
      decimals: 6,
      enabled: true,
      settlement: ["x402"],
      pricingStrategy: "usd_pegged",
    },
  ];
  const enabledAssets = assets.filter((asset) => asset.enabled);

  it("returns enabled payment assets from PAYMENT_ASSETS_JSON", () => {
    const service = createService({
      PAYMENT_ASSETS_JSON: JSON.stringify(assets),
      PAYMENT_DEFAULT_ASSET: "local:eth",
    });

    expect(service.getPaymentAssets()).toEqual({
      chainId: 31337,
      assets: enabledAssets,
      // A native default is ignored: prices default to a stablecoin or nothing.
      defaultAsset: null,
      source: "env",
    });
    expect(createService({
      PAYMENT_ASSETS_JSON: JSON.stringify(assets),
      PAYMENT_DEFAULT_ASSET: "local:usdc",
    }).getPaymentAssets().defaultAsset).toBe("local:usdc");
  });

  it("filters funding options by requested chain", () => {
    const service = createService({
      PAYMENT_ASSETS_JSON: JSON.stringify(assets),
      PAYMENT_FUNDING_OPTIONS_JSON: JSON.stringify([
        { id: "eth", assetId: "local:eth", kind: "local_faucet", label: "ETH" },
        { id: "usdc", assetId: "base-sepolia:usdc", kind: "testnet_faucet", label: "USDC" },
      ]),
    });

    expect(service.getFundingOptions({ chainId: 84532 })).toEqual({
      chainId: 84532,
      wallet: null,
      options: [
        { id: "usdc", assetId: "base-sepolia:usdc", kind: "testnet_faucet", label: "USDC" },
      ],
    });
  });

  it("filters funding options by asset and payment surface", () => {
    const service = createService({
      PAYMENT_ASSETS_JSON: JSON.stringify(assets),
      PAYMENT_FUNDING_OPTIONS_JSON: JSON.stringify([
        {
          id: "eth",
          assetId: "local:eth",
          kind: "local_faucet",
          label: "ETH",
          surfaces: ["marketplace"],
        },
        {
          id: "usdc",
          assetId: "local:usdc",
          kind: "local_faucet",
          label: "USDC",
          surfaces: ["upload_stake"],
        },
      ]),
    });

    expect(service.getFundingOptions({
      chainId: 31337,
      assetId: "local:usdc",
      surface: "upload_stake",
    })).toEqual({
      chainId: 31337,
      wallet: null,
      options: [
        {
          id: "usdc",
          assetId: "local:usdc",
          kind: "local_faucet",
          label: "USDC",
          surfaces: ["upload_stake"],
        },
      ],
    });
  });

  it("synthesizes Base Sepolia funding options from asset and faucet env config", () => {
    const service = createService({
      PAYMENT_ASSETS_JSON: JSON.stringify(assets),
      PAYMENT_DEV_ARTIFACT_PATH: "missing-local-payments.json",
      PAYMENT_BASE_SEPOLIA_ETH_FAUCET_URL: "https://example.test/base-eth",
      PAYMENT_BASE_SEPOLIA_USDC_FAUCET_URL: "https://example.test/circle-usdc",
      PAYMENT_BASE_SEPOLIA_USDC_FAUCET_PROVIDER: "Circle",
    });

    expect(service.getFundingOptions({ chainId: 84532 })).toEqual({
      chainId: 84532,
      wallet: null,
      options: [
        expect.objectContaining({
          id: "base-sepolia-eth-transfer",
          assetId: "base-sepolia:eth",
          kind: "transfer",
          requiresWallet: true,
        }),
        expect.objectContaining({
          id: "base-sepolia-eth-faucet",
          assetId: "base-sepolia:eth",
          kind: "testnet_faucet",
          url: "https://example.test/base-eth",
        }),
        expect.objectContaining({
          id: "base-sepolia-usdc-transfer",
          assetId: "base-sepolia:usdc",
          kind: "transfer",
          requiresWallet: true,
        }),
        expect.objectContaining({
          id: "base-sepolia-usdc-faucet",
          assetId: "base-sepolia:usdc",
          kind: "testnet_faucet",
          provider: "Circle",
          url: "https://example.test/circle-usdc",
        }),
      ],
    });
  });

  it("keeps provider faucet actions disabled by omission when URLs are not configured", () => {
    const service = createService({
      PAYMENT_ASSETS_JSON: JSON.stringify(assets),
      PAYMENT_DEV_ARTIFACT_PATH: "missing-local-payments.json",
    });

    expect(service.getFundingOptions({ chainId: 84532 }).options.map((option) => option.kind)).toEqual([
      "transfer",
      "transfer",
    ]);
  });

  it("quotes USD-pegged stablecoins with token decimals", () => {
    const service = createService({
      PAYMENT_ASSETS_JSON: JSON.stringify(assets),
    });

    const quote = service.quotePayment({
      amountUsd: "12.345678",
      chainId: 31337,
      assetId: "local:usdc",
    });

    expect(quote.quotes).toHaveLength(1);
    expect(quote.quotes[0]).toMatchObject({
      assetId: "local:usdc",
      amount: "12.345678",
      amountUnits: "12345678",
      priceUsd: "1",
    });
  });

  it("adds fee, royalty, and net-to-seller breakdowns when quote bps are provided", () => {
    const service = createService({
      PAYMENT_ASSETS_JSON: JSON.stringify(assets),
    });

    const quote = service.quotePayment({
      amountUsd: "10",
      chainId: 31337,
      assetId: "local:usdc",
      surface: "marketplace",
      feeBps: 1000,
      royaltyBps: 500,
    });

    expect(quote.breakdown).toEqual({
      feeBps: 1000,
      royaltyBps: 500,
      grossUsd: "10",
      platformFeeUsd: "1",
      royaltyUsd: "0.5",
      netToSellerUsd: "8.5",
    });
  });

  it("rounds ETH quotes up to the smallest token unit", () => {
    const service = createService({
      PAYMENT_ASSETS_JSON: JSON.stringify(assets),
      PAYMENT_ASSET_PRICES_JSON: JSON.stringify({
        "local:eth": { priceUsd: "3000" },
      }),
    });

    const quote = service.quotePayment({
      amountUsd: "0.01",
      chainId: 31337,
      assetId: "local:eth",
    });

    expect(quote.quotes[0]).toMatchObject({
      assetId: "local:eth",
      amount: "0.000003333333333334",
      amountUnits: "3333333333334",
      priceUsd: "3000",
    });
  });

  it("omits disabled assets from quotes and policies", () => {
    const service = createService({
      PAYMENT_ASSETS_JSON: JSON.stringify(assets),
    });

    const quote = service.quotePayment({
      amountUsd: "1",
      chainId: 31337,
      surface: "marketplace",
    });
    const policy = service.getPaymentPolicy({
      chainId: 31337,
      surface: "marketplace",
    });

    expect(quote.quotes.map((asset) => asset.assetId)).toEqual(["local:usdc"]);
    expect(policy.policies[0].acceptedAssetIds).toEqual(["local:usdc"]);
  });

  it("prices the marketplace, x402 and escrow surfaces in stablecoins only", () => {
    const service = createService({
      PAYMENT_ASSETS_JSON: JSON.stringify(assets),
      PAYMENT_DEFAULT_ASSET: "local:eth",
    });

    for (const surface of ["marketplace", "x402", "revenue_escrow"] as const) {
      const policy = service.getPaymentPolicy({ chainId: 31337, surface }).policies[0];
      expect(policy.acceptedAssetIds).not.toContain("local:eth");
      expect(policy.defaultAsset === null || policy.defaultAsset === "local:usdc").toBe(true);
    }
    expect(() => service.quotePayment({
      amountUsd: "1",
      chainId: 31337,
      assetId: "local:eth",
      surface: "marketplace",
    })).toThrow("stablecoins only");
    // A chain with no stablecoin on the surface quotes nothing instead of ETH.
    expect(() => service.quotePayment({
      amountUsd: "1",
      chainId: 84532,
      surface: "marketplace",
    })).toThrow("No enabled payment assets");
    expect(service.getPaymentPolicy({ chainId: 84532, surface: "marketplace" }).policies[0]).toMatchObject({
      acceptedAssetIds: [],
      defaultAsset: null,
    });
  });

  it("accepts a dollar-pegged asset configured without a kind, never the native one", () => {
    const withoutKind = assets
      .filter((asset) => asset.chainId === 31337 && asset.enabled)
      .map(({ kind: _kind, ...asset }) => asset);
    const service = createService({ PAYMENT_ASSETS_JSON: JSON.stringify(withoutKind) });

    expect(service.getPaymentPolicy({ chainId: 31337, surface: "marketplace" }).policies[0].acceptedAssetIds)
      .toEqual(["local:usdc"]);
  });

  it("leaves the stake surfaces and fee funding on their configured assets", () => {
    const service = createService({
      PAYMENT_ASSETS_JSON: JSON.stringify(assets),
      PAYMENT_FUNDING_OPTIONS_JSON: JSON.stringify([
        { id: "eth", assetId: "local:eth", kind: "local_faucet", label: "ETH", surfaces: ["marketplace"] },
      ]),
    });

    expect(service.getPaymentPolicy({ chainId: 31337, surface: "upload_stake" }).policies[0].acceptedAssetIds)
      .toEqual(["local:eth", "local:usdc"]);
    expect(service.getFundingOptions({ chainId: 31337, surface: "marketplace" }).options.map((o) => o.id))
      .toEqual(["eth"]);
  });

  it("rejects stale oracle price entries", () => {
    const service = createService({
      PAYMENT_ASSETS_JSON: JSON.stringify(assets),
      PAYMENT_ASSET_PRICES_JSON: JSON.stringify({
        "local:eth": {
          priceUsd: "3000",
          updatedAt: "2020-01-01T00:00:00.000Z",
          maxAgeSeconds: 60,
        },
      }),
    });

    expect(() => service.quotePayment({
      amountUsd: "1",
      chainId: 31337,
      assetId: "local:eth",
    })).toThrow("stale");
  });

  it("rejects invalid local funding wallet addresses before touching RPC", async () => {
    const service = createService({
      PAYMENT_ASSETS_JSON: JSON.stringify(assets),
      PAYMENT_DEV_FAUCET_ENABLED: "true",
    });

    await expect(
      service.fundLocalDevWallet({
        wallet: "not-an-address",
        assetId: "local:eth",
      }),
    ).resolves.toEqual({ status: "invalid_wallet", wallet: "not-an-address" });
  });

  it("keeps local funding disabled until explicitly enabled", async () => {
    const service = createService({
      PAYMENT_ASSETS_JSON: JSON.stringify(assets),
    });

    await expect(
      service.fundLocalDevWallet({
        wallet: "0x1111111111111111111111111111111111111111",
        assetId: "local:eth",
      }),
    ).rejects.toThrow("PAYMENT_DEV_FAUCET_ENABLED");
  });
});
