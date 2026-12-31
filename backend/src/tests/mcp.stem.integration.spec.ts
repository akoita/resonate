import { prisma } from "../db/prisma";
import { McpStemService } from "../modules/mcp/mcp-stem.service";
import { X402Config } from "../modules/x402/x402.config";
import { X402PaymentService } from "../modules/x402/x402.payment.service";
import { x402DirectPurchaseSettlementKey } from "../modules/analytics/analytics_commerce_settled";
import type { CommerceSettledEvent } from "../events/event_types";
import { EventBus } from "../modules/shared/event_bus";

const TEST_PREFIX = `mcp_stem_${Date.now()}_`;

function mockConfig(): X402Config {
  return {
    enabled: true,
    payoutAddress: `0x${"a".repeat(40)}`,
    facilitatorUrl: "https://facilitator.example.com",
    network: "eip155:84532",
    chainId: 84532,
    licensePricing: {
      personal: { amountUsd: 0.05, feeBps: 1500 },
      remix: { amountUsd: 5, feeBps: 1000 },
      commercial: { amountUsd: 25, feeBps: 1000 },
    },
  } as X402Config;
}

describe("McpStemService (integration)", () => {
  let service: McpStemService;
  let paymentService: {
    buildPaymentChallenge: jest.Mock;
    resolveLicenseAmountUsd: jest.Mock;
    verifyAndSettle: jest.Mock;
  };
  let encryptionService: {
    decrypt: jest.Mock;
    loadSourceBuffer: jest.Mock;
  };
  const stemId = `${TEST_PREFIX}stem`;
  const noFileStemId = `${TEST_PREFIX}stem_no_file`;
  const officialStemId = `${TEST_PREFIX}stem_official`;
  const separatedStemId = `${TEST_PREFIX}stem_separated`;

  const createService = (config = mockConfig(), eventBus?: EventBus) =>
    new McpStemService(
      config,
      paymentService as unknown as X402PaymentService,
      encryptionService as any,
      eventBus,
    );

  beforeAll(async () => {
    paymentService = {
      buildPaymentChallenge: jest.fn(async ({ stemId: quotedStemId, licenseType }) => ({
        scheme: "x402" as const,
        facilitatorUrl: "https://facilitator.example.com",
        paymentRequirements: {
          scheme: "exact",
          network: "eip155:84532",
          amount: licenseType === "commercial" ? "19000000" : "9000000",
          asset: `0x${"b".repeat(40)}`,
          payTo: `0x${"a".repeat(40)}`,
          maxTimeoutSeconds: 300,
          extra: {
            tool: "stem.download",
            stemId: quotedStemId,
            licenseType,
          },
        },
      })),
      resolveLicenseAmountUsd: jest.fn((pricing, licenseType) => {
        if (licenseType === "commercial") {
          return pricing?.commercialLicenseUsd ?? 25;
        }
        if (licenseType === "remix") {
          return pricing?.remixLicenseUsd ?? 5;
        }
        return pricing?.basePlayPriceUsd ?? 0.05;
      }),
      verifyAndSettle: jest.fn(),
    };
    encryptionService = {
      decrypt: jest.fn(),
      loadSourceBuffer: jest.fn(),
    };
    service = createService();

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
        displayName: "MCP Stem Artist",
        payoutAddress: `0x${"c".repeat(40)}`,
      },
    });
    await prisma.release.create({
      data: {
        id: `${TEST_PREFIX}release`,
        artistId: `${TEST_PREFIX}artist`,
        title: "Paid Stems",
        status: "published",
        primaryArtist: "MCP Stem Artist",
      },
    });
    await prisma.track.create({
      data: {
        id: `${TEST_PREFIX}track`,
        releaseId: `${TEST_PREFIX}release`,
        title: "Paid Stem Track",
      },
    });
    await prisma.stem.create({
      data: {
        id: stemId,
        trackId: `${TEST_PREFIX}track`,
        type: "vocals",
        title: "Paid Vocals",
        uri: "https://audio.example.com/paid-vocals.mp3",
        mimeType: "audio/mpeg",
        // Only an official stem is sold as a file (#3134).
        source: "official",
      },
    });
    await prisma.stem.create({
      data: {
        id: separatedStemId,
        trackId: `${TEST_PREFIX}track`,
        type: "other",
        title: "Separated Other",
        uri: "https://audio.example.com/separated-other.mp3",
        mimeType: "audio/mpeg",
        source: "separated",
        separationModel: "demucs-htdemucs-6s",
      },
    });
    await prisma.stem.create({
      data: {
        id: noFileStemId,
        trackId: `${TEST_PREFIX}track`,
        type: "drums",
        title: "Unavailable Drums",
        uri: "",
        mimeType: "audio/mpeg",
        source: "official",
      },
    });
    await prisma.stem.create({
      data: {
        id: officialStemId,
        trackId: `${TEST_PREFIX}track`,
        type: "bass",
        title: "Official Bass",
        uri: "https://audio.example.com/official-bass.flac",
        mimeType: "audio/flac",
        source: "official",
      },
    });
    await prisma.stemPricing.create({
      data: {
        id: `${TEST_PREFIX}pricing`,
        stemId,
        basePlayPriceUsd: 0.25,
        remixLicenseUsd: 9,
        commercialLicenseUsd: 19,
      },
    });
  });

  afterAll(async () => {
    await prisma.contractEvent.deleteMany({
      where: { transactionHash: { startsWith: `x402:mcp:${stemId}` } },
    });
    await prisma.stemPricing.deleteMany({ where: { stemId } });
    await prisma.stem.deleteMany({
      where: { id: { in: [stemId, noFileStemId, officialStemId, separatedStemId] } },
    });
    await prisma.track.deleteMany({
      where: { release: { artistId: `${TEST_PREFIX}artist` } },
    });
    await prisma.release.deleteMany({ where: { artistId: `${TEST_PREFIX}artist` } });
    await prisma.artist.delete({ where: { id: `${TEST_PREFIX}artist` } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    paymentService.verifyAndSettle.mockResolvedValue({ ok: true });
    encryptionService.loadSourceBuffer.mockResolvedValue(Buffer.from([1, 2, 3, 4]));
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => Uint8Array.from([1, 2, 3, 4]).buffer,
    } as Response) as jest.Mock;
  });

  it("quotes the source of the stem and the license terms in plain words (#1976)", async () => {
    const official = await service.quote(officialStemId, "remix");
    expect(official.stem).toEqual(
      expect.objectContaining({
        mimeType: "audio/flac",
        source: expect.objectContaining({
          source: "official",
          label: "Official",
          lossless: true,
          separationModel: null,
        }),
      }),
    );
    expect(official.rights.terms).toMatch(/remix, mashup or new composition/);

    const personal = await service.quote(stemId, "personal");
    expect(personal.stem.source).toEqual(
      expect.objectContaining({ source: "official", label: "Official" }),
    );
    expect(personal.rights.terms).toMatch(/own listening/);
  });

  it("neither quotes nor delivers a separated part: it is not sold as a file (#3134)", async () => {
    const refusal = {
      code: "RESOURCE_UNAVAILABLE",
      message: expect.stringContaining("not sold as a file"),
      context: { stemId: separatedStemId, reason: "separated_stem_not_sold" },
    };
    for (const licenseType of ["personal", "remix"] as const) {
      await expect(service.quote(separatedStemId, licenseType)).rejects.toMatchObject(refusal);
    }
    await expect(
      service.download(separatedStemId, "personal", "payment-proof"),
    ).rejects.toMatchObject(refusal);

    // No challenge was built, no proof checked and no file read.
    expect(paymentService.buildPaymentChallenge).not.toHaveBeenCalled();
    expect(paymentService.verifyAndSettle).not.toHaveBeenCalled();
    expect(encryptionService.loadSourceBuffer).not.toHaveBeenCalled();
    expect(encryptionService.decrypt).not.toHaveBeenCalled();
  });

  it("passes persisted unencrypted URIs directly to the bounded source loader", async () => {
    const sourceError = new Error("source policy rejected");
    encryptionService.loadSourceBuffer.mockRejectedValue(sourceError);

    await expect(
      (service as any).readStemAudio({
        uri: "https://evil.example/escape.mp3",
        encryptionMetadata: null,
      }),
    ).rejects.toBe(sourceError);
    expect(encryptionService.loadSourceBuffer).toHaveBeenCalledWith(
      "https://evil.example/escape.mp3",
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("passes persisted encrypted URIs directly to decryption", async () => {
    const metadata = JSON.stringify({ iv: "iv", authTag: "tag", keyId: "key" });
    const encryptedUri = "/catalog/stems/encrypted.mp3/blob";
    const decrypted = Buffer.from("decrypted");
    encryptionService.decrypt.mockResolvedValue(decrypted);

    await expect(
      (service as any).readStemAudio({
        uri: encryptedUri,
        encryptionMetadata: metadata,
      }),
    ).resolves.toEqual(decrypted);
    expect(encryptionService.decrypt).toHaveBeenCalledWith(
      encryptedUri,
      metadata,
      [],
      expect.objectContaining({ sig: "x402-payment-verified" }),
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("returns a quote with the requested license price and x402 challenge", async () => {
    const quote = await service.quote(stemId, "remix");

    expect(quote).toEqual(
      expect.objectContaining({
        stemId,
        licenseType: "remix",
        priceUsdc: "9",
        summary: expect.stringContaining("Quote 9 USDC"),
        availableActions: expect.arrayContaining([
          expect.objectContaining({
            action: "download_after_payment",
            tool: "stem.download",
            requiresPayment: true,
          }),
        ]),
        rights: expect.objectContaining({
          licenseType: "remix",
          stemId,
          artist: "MCP Stem Artist",
          trackTitle: "Paid Stem Track",
          releaseTitle: "Paid Stems",
          constraints: expect.arrayContaining([
            expect.stringContaining("not a license grant"),
          ]),
        }),
        policy: expect.objectContaining({
          paymentRequired: true,
          proofRequiredForDownload: true,
          publicRouter: false,
        }),
        docs: expect.objectContaining({
          mcp: "docs/architecture/mcp_server.md",
          externalAgentContract:
            "docs/architecture/external_agent_application_contract.md",
        }),
        paymentChallenge: expect.objectContaining({
          scheme: "x402",
          facilitatorUrl: "https://facilitator.example.com",
        }),
        stem: expect.objectContaining({
          title: "Paid Vocals",
          trackTitle: "Paid Stem Track",
          artist: "MCP Stem Artist",
          releaseTitle: "Paid Stems",
        }),
      }),
    );
  });

  it("returns a recoverable payment error when download lacks proof", async () => {
    const result = await service.download(stemId, "remix");

    expect(result.ok).toBe(false);
    expect(result.structuredContent).toEqual(
      expect.objectContaining({
        code: "PAYMENT_REQUIRED",
        recovery: expect.stringContaining("stem.quote"),
        challenge: expect.objectContaining({
          stemId,
          licenseType: "remix",
          priceUsdc: "9",
        }),
      }),
    );
    expect(paymentService.verifyAndSettle).not.toHaveBeenCalled();
  });

  it("returns payment-proof recovery when proof verification fails", async () => {
    paymentService.verifyAndSettle.mockResolvedValue({
      ok: false,
      reason: "payment_proof_decode_failed: malformed header",
    });

    const result = await service.download(stemId, "remix", "invalid-proof");

    expect(result.ok).toBe(false);
    expect(paymentService.verifyAndSettle).toHaveBeenCalledWith(
      "invalid-proof",
      expect.objectContaining({
        scheme: "exact",
        amount: "9000000",
      }),
    );
    expect(result.structuredContent).toEqual(
      expect.objectContaining({
        code: "PAYMENT_PROOF_INVALID",
        message: "The paymentProof could not be verified by the x402 facilitator.",
        recovery: expect.stringContaining("Recreate the x402 proof"),
        reason: "payment_proof_decode_failed: malformed header",
        challenge: expect.objectContaining({
          stemId,
          licenseType: "remix",
          priceUsdc: "9",
        }),
      }),
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("returns facilitator recovery when facilitator verification fails", async () => {
    paymentService.verifyAndSettle.mockResolvedValue({
      ok: false,
      reason: "facilitator_unreachable: timeout",
    });

    const result = await service.download(stemId, "remix", "proof-header");

    expect(result.ok).toBe(false);
    expect(result.structuredContent).toEqual(
      expect.objectContaining({
        code: "FACILITATOR_FAILED",
        recovery: expect.stringContaining("Retry later"),
        reason: "facilitator_unreachable: timeout",
        challenge: expect.objectContaining({ stemId }),
      }),
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("returns settlement recovery when facilitator settlement fails", async () => {
    paymentService.verifyAndSettle.mockResolvedValue({
      ok: false,
      reason: "settle_failed: nonce too low",
    });

    const result = await service.download(stemId, "remix", "proof-header");

    expect(result.ok).toBe(false);
    expect(result.structuredContent).toEqual(
      expect.objectContaining({
        code: "SETTLEMENT_FAILED",
        recovery: expect.stringContaining("Do not serve the stem"),
        reason: "settle_failed: nonce too low",
        challenge: expect.objectContaining({ stemId }),
      }),
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("throws stable resource and config errors for quote failures", async () => {
    await expect(service.quote(`${TEST_PREFIX}missing`, "personal")).rejects.toMatchObject({
      code: "RESOURCE_NOT_FOUND",
      context: { stemId: `${TEST_PREFIX}missing` },
    });

    await expect(service.quote(noFileStemId, "personal")).rejects.toMatchObject({
      code: "RESOURCE_UNAVAILABLE",
      context: { stemId: noFileStemId },
    });

    const disabledService = createService({
      ...mockConfig(),
      enabled: false,
      payoutAddress: "",
    } as X402Config);
    await expect(disabledService.quote(stemId, "personal")).rejects.toMatchObject({
      code: "X402_DISABLED",
    });
  });

  it("verifies proof, embeds the purchased stem resource, and records provenance", async () => {
    const eventBus = new EventBus();
    const settled: CommerceSettledEvent[] = [];
    eventBus.subscribe<CommerceSettledEvent>("commerce.settled", (event) => {
      settled.push(event);
    });
    const result = await createService(mockConfig(), eventBus).download(stemId, "remix", "proof-header");

    expect(result.ok).toBe(true);
    expect(paymentService.verifyAndSettle).toHaveBeenCalledWith(
      "proof-header",
      expect.objectContaining({
        scheme: "exact",
        amount: "9000000",
      }),
    );
    expect(encryptionService.loadSourceBuffer).toHaveBeenCalledWith(
      "https://audio.example.com/paid-vocals.mp3",
    );
    expect(global.fetch).not.toHaveBeenCalled();
    expect(result.content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "resource",
          resource: expect.objectContaining({
            mimeType: "audio/mpeg",
            blob: Buffer.from([1, 2, 3, 4]).toString("base64"),
          }),
        }),
      ]),
    );
    expect(result.structuredContent).toEqual(
      expect.objectContaining({
        summary: expect.stringContaining("Purchased remix license"),
        availableActions: expect.arrayContaining([
          expect.objectContaining({ action: "store_receipt" }),
          expect.objectContaining({ action: "save_resource" }),
        ]),
        receiptVerification: expect.objectContaining({
          receiptId: expect.any(String),
          encodedReceiptPresent: true,
          licenseKey: "remix",
          settlementStatus: "download_only",
          checklist: expect.arrayContaining([
            expect.stringContaining("Store the encoded receipt"),
          ]),
        }),
      }),
    );

    const event = await prisma.contractEvent.findFirstOrThrow({
      where: { transactionHash: { startsWith: `x402:mcp:${stemId}` } },
      orderBy: { processedAt: "desc" },
    });
    expect(event.args).toEqual(
      expect.objectContaining({
        source: "mcp",
        tool: "stem.download",
        stemId,
        licenseKey: "remix",
        amount: "9",
        currency: "USDC",
        // #2344: the quoted net to the seller is recorded at the time of sale.
        quote: { feeBps: 1000, platformFeeUnits: "900000", netToSellerUnits: "8100000" },
      }),
    );

    // #2144: the direct purchase counts as settled commerce, once.
    expect(settled).toHaveLength(1);
    expect(settled[0]).toEqual(
      expect.objectContaining({
        settlementKey: x402DirectPurchaseSettlementKey({
          paymentProofSha256: (event.args as { paymentProofSha256: string }).paymentProofSha256,
          transactionHash: event.transactionHash,
          logIndex: 0,
        }),
        paymentId: event.id,
        rail: "x402",
        paymentRail: "mcp",
        stemId,
        licenseType: "remix",
      }),
    );
    eventBus.destroy();
  });

  it("never quotes or sells business use: it is a request to the artist (#3133)", async () => {
    paymentService.buildPaymentChallenge.mockClear();
    paymentService.verifyAndSettle.mockClear();
    for (const attempt of [
      () => service.quote(stemId, "commercial"),
      () => service.download(stemId, "commercial", "proof-header"),
      () => service.quote(stemId, "sync"),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ code: "LICENSE_UNAVAILABLE" });
    }
    await expect(service.quote(stemId, "commercial")).rejects.toMatchObject({
      message: expect.stringContaining("Ask the artist"),
      context: expect.objectContaining({ stemId, reason: "license_by_request" }),
    });
    expect(paymentService.buildPaymentChallenge).not.toHaveBeenCalled();
    expect(paymentService.verifyAndSettle).not.toHaveBeenCalled();
  });
});
