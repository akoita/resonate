import { HumanVerificationService } from "./human-verification.service";

describe("HumanVerificationService", () => {
  const originalEnv = process.env;
  const originalFetch = global.fetch;

  afterEach(() => {
    process.env = originalEnv;
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("verifies mock proofs with the configured token", async () => {
    process.env = {
      ...originalEnv,
      HUMAN_VERIFICATION_PROVIDER: "mock",
      HUMAN_VERIFICATION_MOCK_PROOF: "resonate-human",
    };

    const service = new HumanVerificationService();
    const result = await service.verify({
      walletAddress: "0xabc",
      proof: "resonate-human",
    });

    expect(result.verified).toBe(true);
    expect(result.provider).toBe("mock");
  });

  it.each(["passport", "worldcoin", "pasport"])("refuses the mock once %s is the provider", async (provider) => {
    process.env = { ...originalEnv, HUMAN_VERIFICATION_PROVIDER: provider, HUMAN_VERIFICATION_MOCK_PROOF: "resonate-human" };
    const service = new HumanVerificationService();

    await expect(
      service.verify({ walletAddress: "0xabc", provider: "mock", proof: "resonate-human" }),
    ).rejects.toThrow("Mock verification is not enabled");
    expect(service.getClientConfig().availableProviders).not.toContain("mock");
  });

  it("verifies passport scores against the configured threshold", async () => {
    process.env = {
      ...originalEnv,
      HUMAN_VERIFICATION_PROVIDER: "passport",
      GITCOIN_PASSPORT_API_KEY: "test-key",
      GITCOIN_PASSPORT_SCORER_ID: "test-scorer",
      GITCOIN_PASSPORT_THRESHOLD: "20",
    };

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ score: 21.5 }),
    } as any);

    const service = new HumanVerificationService();
    const result = await service.verify({
      walletAddress: "0xabc",
    });

    expect(result.provider).toBe("passport");
    expect(result.verified).toBe(true);
    expect(result.score).toBe(21.5);
  });

  it("offers nothing, not the mock, when the configured provider lacks its credentials", () => {
    process.env = {
      ...originalEnv,
      HUMAN_VERIFICATION_PROVIDER: "passport",
    };

    const service = new HumanVerificationService();

    expect(service.getClientConfig()).toEqual({
      availableProviders: [],
      defaultProvider: "passport",
    });
  });

  it("exposes configured passport verification to the client", () => {
    process.env = {
      ...originalEnv,
      HUMAN_VERIFICATION_PROVIDER: "passport",
      GITCOIN_PASSPORT_API_KEY: "test-key",
      GITCOIN_PASSPORT_SCORER_ID: "test-scorer",
    };

    const service = new HumanVerificationService();

    expect(service.getClientConfig()).toEqual({
      availableProviders: ["passport"],
      defaultProvider: "passport",
    });
  });

  it("fails fast when the passport provider times out", async () => {
    process.env = {
      ...originalEnv,
      HUMAN_VERIFICATION_PROVIDER: "passport",
      GITCOIN_PASSPORT_API_KEY: "test-key",
      GITCOIN_PASSPORT_SCORER_ID: "test-scorer",
      HUMAN_VERIFICATION_TIMEOUT_MS: "50",
    };

    const timeoutError = new Error("timed out");
    timeoutError.name = "TimeoutError";
    global.fetch = jest.fn().mockRejectedValue(timeoutError) as any;

    const service = new HumanVerificationService();

    await expect(
      service.verify({
        walletAddress: "0xabc",
      }),
    ).rejects.toThrow("Gitcoin Passport timed out. Please try again.");
  });

  describe("World ID", () => {
    const worldEnv = (level?: string) => ({
      ...originalEnv,
      HUMAN_VERIFICATION_PROVIDER: "worldcoin",
      WORLD_ID_APP_ID: "app_test",
      WORLD_ID_ACTION: "curator",
      ...(level ? { WORLD_ID_VERIFICATION_LEVEL: level } : {}),
    });
    const proof = (extra: Record<string, unknown> = {}) =>
      JSON.stringify({ proof: "0xproof", merkle_root: "0xroot", nullifier_hash: "0xABC123", verification_level: "orb", ...extra });

    it("returns the nullifier, lowercased, and sends the proof's level", async () => {
      process.env = worldEnv();
      const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) } as any);
      global.fetch = fetchMock as any;

      const result = await new HumanVerificationService().verify({ walletAddress: "0xAbC", proof: proof() });

      expect(result.verified).toBe(true);
      expect(result.nullifier).toBe("0xabc123");
      const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(sent).toMatchObject({ nullifier_hash: "0xabc123", verification_level: "orb", signal: "0xabc" });
    });

    it("refuses a proof weaker than the configured level without calling World ID", async () => {
      process.env = worldEnv("orb");
      const fetchMock = jest.fn();
      global.fetch = fetchMock as any;

      await expect(
        new HumanVerificationService().verify({ walletAddress: "0xabc", proof: proof({ verification_level: "device" }) }),
      ).rejects.toThrow("orb level is required");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("accepts a stronger proof than the configured level", async () => {
      process.env = worldEnv("device");
      global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) } as any) as any;

      const result = await new HumanVerificationService().verify({ walletAddress: "0xabc", proof: proof() });
      expect(result.verified).toBe(true);
    });

    it("refuses a proof with no nullifier, or an unknown level", async () => {
      process.env = worldEnv();
      global.fetch = jest.fn() as any;
      const service = new HumanVerificationService();

      await expect(service.verify({ walletAddress: "0xabc", proof: proof({ nullifier_hash: undefined }) })).rejects.toThrow(
        "nullifier hash",
      );
      await expect(
        service.verify({ walletAddress: "0xabc", proof: proof({ verification_level: "selfie" }) }),
      ).rejects.toThrow("level is required");
    });
  });
});
