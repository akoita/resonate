/**
 * PaymentRouterService x402 rail integration test.
 *
 * Uses real Testcontainer Postgres for stem/pricing/provenance records while
 * stubbing the external x402 facilitator helper.
 */

import { prisma } from "../db/prisma";
import { PaymentRouterService } from "../modules/agents/payment_router.service";
import { PolicyGuardService } from "../modules/agents/policy_guard.service";
import { x402DirectPurchaseSettlementKey } from "../modules/analytics/analytics_commerce_settled";
import type { CommerceSettledEvent } from "../events/event_types";
import { EventBus } from "../modules/shared/event_bus";

const TEST_PREFIX = `router_x402_${Date.now()}_`;

describe("PaymentRouterService x402 rail (integration)", () => {
  let stemId: string;

  const x402Config = {
    enabled: true,
    payoutAddress: "0x1111111111111111111111111111111111111111",
    facilitatorUrl: "https://facilitator.example.test",
    network: "eip155:84532",
    chainId: 84532,
    licensePricing: {
      personal: { amountUsd: 0.05, feeBps: 1500 },
      remix: { amountUsd: 5, feeBps: 1000 },
      commercial: { amountUsd: 25, feeBps: 1000 },
    },
  };

  const challenge = {
    scheme: "x402" as const,
    facilitatorUrl: x402Config.facilitatorUrl,
    paymentRequirements: {
      scheme: "exact",
      network: x402Config.network,
      amount: "5000000",
      asset: "0x2222222222222222222222222222222222222222",
      payTo: x402Config.payoutAddress,
    },
  };

  beforeAll(async () => {
    await prisma.user.create({
      data: {
        id: `${TEST_PREFIX}user`,
        email: `${TEST_PREFIX}user@test.resonate`,
      },
    });
    await prisma.artist.create({
      data: {
        id: `${TEST_PREFIX}artist`,
        userId: `${TEST_PREFIX}user`,
        displayName: "Router x402 Artist",
        payoutAddress: "0x" + "A".repeat(40),
      },
    });
    await prisma.release.create({
      data: {
        id: `${TEST_PREFIX}release`,
        artistId: `${TEST_PREFIX}artist`,
        title: "Router x402 Release",
        primaryArtist: "Router x402 Artist",
        status: "published",
      },
    });
    await prisma.track.create({
      data: {
        id: `${TEST_PREFIX}track`,
        releaseId: `${TEST_PREFIX}release`,
        title: "Router x402 Track",
        position: 1,
      },
    });
    const stem = await prisma.stem.create({
      data: {
        id: `${TEST_PREFIX}stem`,
        trackId: `${TEST_PREFIX}track`,
        type: "vocals",
        uri: "/uploads/router-x402.mp3",
        title: "Router x402 Vocals",
        mimeType: "audio/mpeg",
        // Only an official stem is sold as a file (#3134).
        source: "official",
      },
    });
    stemId = stem.id;
    await prisma.stem.create({
      data: {
        id: `${TEST_PREFIX}stem_separated`,
        trackId: `${TEST_PREFIX}track`,
        type: "drums",
        uri: "/uploads/router-x402-separated.mp3",
        title: "Router x402 Separated Drums",
        mimeType: "audio/mpeg",
        source: "separated",
      },
    });
    await prisma.stemPricing.create({
      data: {
        stemId: `${TEST_PREFIX}stem_separated`,
        basePlayPriceUsd: 0.25,
        remixLicenseUsd: 5,
        commercialLicenseUsd: 25,
      },
    });
    await prisma.stemPricing.create({
      data: {
        stemId,
        basePlayPriceUsd: 0.25,
        remixLicenseUsd: 5,
        commercialLicenseUsd: 25,
      },
    });
  });

  afterAll(async () => {
    await prisma.contractEvent.deleteMany({
      where: { transactionHash: { startsWith: `x402:agent:${stemId}:` } },
    }).catch(() => {});
    await prisma.stemPricing
      .deleteMany({ where: { stemId: { startsWith: `${TEST_PREFIX}stem` } } })
      .catch(() => {});
    await prisma.stem
      .deleteMany({ where: { id: { startsWith: `${TEST_PREFIX}stem` } } })
      .catch(() => {});
    await prisma.track.deleteMany({ where: { id: `${TEST_PREFIX}track` } }).catch(() => {});
    await prisma.release.deleteMany({ where: { id: `${TEST_PREFIX}release` } }).catch(() => {});
    await prisma.artist.deleteMany({ where: { id: `${TEST_PREFIX}artist` } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: `${TEST_PREFIX}user` } }).catch(() => {});
  });

  function makeService(
    verifyResult: { ok: true } | { ok: false; reason: string } = { ok: true },
    eventBus?: EventBus,
  ) {
    const x402Rail = {
      resolveLicenseAmountUsd: jest.fn((pricing, licenseType) => {
        if (licenseType === "commercial") return pricing.commercialLicenseUsd;
        if (licenseType === "remix") return pricing.remixLicenseUsd;
        return pricing.basePlayPriceUsd;
      }),
      buildPaymentChallenge: jest.fn().mockResolvedValue(challenge),
      verifyAndSettle: jest.fn().mockResolvedValue(verifyResult),
    };
    const paymentsService = {
      getPaymentAssets: jest.fn().mockReturnValue({ assets: [] }),
    };

    return {
      x402Rail,
      service: new PaymentRouterService(
        new PolicyGuardService(),
        x402Rail as any,
        x402Config as any,
        paymentsService as any,
        eventBus,
      ),
    };
  }

  it("returns a payment challenge before settlement", async () => {
    const { service, x402Rail } = makeService();

    const result = await service.purchase({
      sessionId: `${TEST_PREFIX}session`,
      userId: `${TEST_PREFIX}user`,
      rail: "x402",
      stemId,
      licenseType: "remix",
      budgetRemainingUsd: 10,
    });

    expect(result).toEqual(
      expect.objectContaining({
        success: false,
        rail: "x402",
        status: "payment_required",
        reason: "payment_required",
        stemId,
        licenseType: "remix",
        priceUsd: 5,
        remaining: 5,
        paymentChallenge: challenge,
      }),
    );
    expect(x402Rail.verifyAndSettle).not.toHaveBeenCalled();
  });

  it("rejects over-budget x402 purchases before verification", async () => {
    const { service, x402Rail } = makeService();

    const result = await service.purchase({
      sessionId: `${TEST_PREFIX}session`,
      userId: `${TEST_PREFIX}user`,
      rail: "x402",
      stemId,
      licenseType: "remix",
      budgetRemainingUsd: 2,
      paymentProof: "proof",
    });

    expect(result).toEqual(
      expect.objectContaining({
        success: false,
        rail: "x402",
        status: "rejected",
        reason: "budget_exceeded",
        priceUsd: 5,
      }),
    );
    expect(x402Rail.verifyAndSettle).not.toHaveBeenCalled();
  });

  it("never buys business use: no challenge is built and nothing is charged (#3133)", async () => {
    const { service, x402Rail } = makeService();

    const result = await service.purchase({
      sessionId: `${TEST_PREFIX}session`,
      userId: `${TEST_PREFIX}user`,
      rail: "x402",
      stemId,
      licenseType: "commercial",
      budgetRemainingUsd: 1000,
      allowedLicenseTypes: ["personal", "remix", "commercial"],
      paymentProof: "proof",
    });

    expect(result).toEqual(
      expect.objectContaining({
        success: false,
        rail: "x402",
        status: "rejected",
        reason: "license_not_allowed",
        message: expect.stringContaining("Ask the artist"),
      }),
    );
    expect(x402Rail.buildPaymentChallenge).not.toHaveBeenCalled();
    expect(x402Rail.verifyAndSettle).not.toHaveBeenCalled();
  });

  it("never buys a separated part, under any licence: it is not sold as a file (#3134)", async () => {
    const { service, x402Rail } = makeService();

    for (const licenseType of ["personal", "remix"] as const) {
      // With and without a proof: neither a challenge nor a settlement.
      for (const paymentProof of [undefined, "proof"]) {
        const result = await service.purchase({
          sessionId: `${TEST_PREFIX}session`,
          userId: `${TEST_PREFIX}user`,
          rail: "x402",
          stemId: `${TEST_PREFIX}stem_separated`,
          licenseType,
          budgetRemainingUsd: 1000,
          allowedLicenseTypes: ["personal", "remix"],
          paymentProof,
        });

        expect(result).toEqual(
          expect.objectContaining({
            success: false,
            rail: "x402",
            status: "rejected",
            reason: "separated_stem_not_sold",
            message: expect.stringContaining("not sold as a file"),
            stemId: `${TEST_PREFIX}stem_separated`,
          }),
        );
      }
    }
    expect(x402Rail.buildPaymentChallenge).not.toHaveBeenCalled();
    expect(x402Rail.verifyAndSettle).not.toHaveBeenCalled();
    expect(
      await prisma.contractEvent.count({
        where: { transactionHash: { startsWith: `x402:agent:${TEST_PREFIX}stem_separated:` } },
      }),
    ).toBe(0);
  });

  it("normalizes x402 verification failures", async () => {
    const { service } = makeService({ ok: false, reason: "invalid_payment" });

    const result = await service.purchase({
      sessionId: `${TEST_PREFIX}session`,
      userId: `${TEST_PREFIX}user`,
      rail: "x402",
      stemId,
      licenseType: "personal",
      budgetRemainingUsd: 10,
      paymentProof: "bad-proof",
    });

    expect(result).toEqual(
      expect.objectContaining({
        success: false,
        rail: "x402",
        status: "failed",
        reason: "invalid_payment",
        priceUsd: 0.25,
      }),
    );
  });

  it("settles x402 payments and records normalized receipt provenance", async () => {
    const eventBus = new EventBus();
    const settled: CommerceSettledEvent[] = [];
    eventBus.subscribe<CommerceSettledEvent>("commerce.settled", (event) => {
      settled.push(event);
    });
    const { service, x402Rail } = makeService({ ok: true }, eventBus);

    const result = await service.purchase({
      sessionId: `${TEST_PREFIX}session`,
      userId: `${TEST_PREFIX}user`,
      rail: "x402",
      stemId,
      licenseType: "remix",
      budgetRemainingUsd: 10,
      paymentProof: "paid-proof",
    });

    expect(result).toEqual(
      expect.objectContaining({
        success: true,
        rail: "x402",
        status: "confirmed",
        reason: "payment_confirmed",
        stemId,
        licenseType: "remix",
        priceUsd: 5,
        remaining: 5,
      }),
    );
    expect(result.receiptId).toMatch(/^x402r_/);
    expect(result.receipt?.license.key).toBe("remix");
    expect(x402Rail.verifyAndSettle).toHaveBeenCalledWith(
      "paid-proof",
      challenge.paymentRequirements,
    );

    const event = await prisma.contractEvent.findFirst({
      where: {
        eventName: "x402.purchase",
        transactionHash: result.txHash,
      },
    });
    expect(event).not.toBeNull();
    expect(event!.args).toEqual(
      expect.objectContaining({
        source: "agent_payment_router",
        stemId,
        receiptId: result.receiptId,
        licenseKey: "remix",
        amountUsd: "5",
        // #2344: the quoted net to the seller is recorded at the time of sale.
        quote: { feeBps: 1000, platformFeeUnits: "500000", netToSellerUnits: "4500000" },
      }),
    );

    // #2144: the direct purchase counts as settled commerce, once.
    expect(settled).toHaveLength(1);
    expect(settled[0]).toEqual(
      expect.objectContaining({
        settlementKey: x402DirectPurchaseSettlementKey({
          paymentProofSha256: (event!.args as { paymentProofSha256: string }).paymentProofSha256,
          transactionHash: result.txHash!,
          logIndex: 0,
        }),
        paymentId: event!.id,
        rail: "x402",
        paymentRail: "agent_payment_router",
        stemId,
        licenseType: "remix",
        receiptId: result.receiptId,
      }),
    );
    eventBus.destroy();
  });
});
