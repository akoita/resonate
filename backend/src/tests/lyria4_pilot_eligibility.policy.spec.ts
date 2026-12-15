import {
  evaluateLyria4PilotEligibility,
  getUnresolvedLyria4Requirements,
  LYRIA4_AUDIO_REFERENCE_MAX_BYTES,
  LYRIA4_AUDIO_REFERENCE_MAX_SECONDS,
  LYRIA4_PILOT_OPERATION,
  LYRIA4_PILOT_POLICY_VERSION,
  LYRIA4_PILOT_PROVIDER,
  LYRIA4_PILOT_STAGES,
  LYRIA4_PROVIDER_REQUIREMENTS,
  resolveLyria4PilotConfigFromEnv,
  type Lyria4PilotEligibilityPolicyInput,
  type Lyria4PilotGrantRecord,
  type Lyria4PilotRuntimeConfig,
} from "../modules/remix/lyria4-pilot-eligibility.policy";

function makeGrant(
  overrides: Partial<Lyria4PilotGrantRecord> = {},
): Lyria4PilotGrantRecord {
  return {
    id: "grant-1",
    trackId: "track-1",
    sourceVersion: "rev-1",
    provider: LYRIA4_PILOT_PROVIDER,
    operation: LYRIA4_PILOT_OPERATION,
    internalFixture: true,
    containsThirdParty: false,
    containsVocals: false,
    containsSpeech: false,
    grantedByUserId: "operator-1",
    authorizedUserIds: ["tester-1"],
    policyVersion: LYRIA4_PILOT_POLICY_VERSION,
    grantedAt: new Date("2026-12-15T20:00:00.000Z"),
    revokedAt: null,
    ...overrides,
  };
}

function makeConfig(
  overrides: Partial<Lyria4PilotRuntimeConfig> = {},
): Lyria4PilotRuntimeConfig {
  return {
    pilotEnabled: true,
    externalRequestsEnabled: false,
    resolvedRequirements: [],
    ...overrides,
  };
}

function makeInput(
  overrides: Partial<Lyria4PilotEligibilityPolicyInput> = {},
): Lyria4PilotEligibilityPolicyInput {
  return {
    config: makeConfig(),
    stage: "dispatch",
    transportMode: "simulated",
    callerUserId: "tester-1",
    provider: LYRIA4_PILOT_PROVIDER,
    operation: LYRIA4_PILOT_OPERATION,
    requestedSourceVersion: "rev-1",
    activeAudioRevision: "rev-1",
    contentStatus: "clean",
    rightsRoute: "TRUSTED_FAST_PATH",
    aiDisclosureLevel: "NONE",
    artistRemixConsent: "allowed",
    artistAiSourceUse: "allowed",
    remixLicenseHeld: true,
    compositionCoverOrSamples: false,
    descriptorVocal: "instrumental",
    containsSpeech: false,
    selectedStemTypes: ["piano"],
    hasHistoricalOrMismatchedStem: false,
    selectionDurationSeconds: 16,
    inputBytes: 1024 * 1024,
    grant: makeGrant(),
    ...overrides,
  };
}

describe("lyria4-pilot-eligibility.policy (#2978)", () => {
  it("defaults environment config to off with all 6 provider requirements unresolved", () => {
    const config = resolveLyria4PilotConfigFromEnv({});
    expect(config).toEqual({
      pilotEnabled: false,
      externalRequestsEnabled: false,
      resolvedRequirements: [],
    });
    expect(getUnresolvedLyria4Requirements(config.resolvedRequirements)).toEqual([
      ...LYRIA4_PROVIDER_REQUIREMENTS,
    ]);
  });

  it("parses only known requirements from LYRIA_4_RESOLVED_REQUIREMENTS", () => {
    const config = resolveLyria4PilotConfigFromEnv({
      LYRIA_4_PILOT_ENABLED: "true",
      LYRIA_4_EXTERNAL_REQUESTS_ENABLED: "true",
      LYRIA_4_RESOLVED_REQUIREMENTS:
        "provider_terms_cleared, unknown_key, audience_approved, provider_terms_cleared",
    });

    expect(config.pilotEnabled).toBe(true);
    expect(config.externalRequestsEnabled).toBe(true);
    expect(config.resolvedRequirements).toEqual([
      "provider_terms_cleared",
      "audience_approved",
    ]);
  });

  it("denies all requests when default-off even with a valid grant", () => {
    const decision = evaluateLyria4PilotEligibility(
      makeInput({ config: resolveLyria4PilotConfigFromEnv({}) }),
    );

    expect(decision.allowed).toBe(false);
    expect(decision.externalTransferAllowed).toBe(false);
    expect(decision.grantSnapshot).toBeNull();
    expect(decision.reasons.map((r) => r.code)).toEqual(["pilot_disabled"]);
  });

  it("allows simulated mode across all 5 lifecycle stages when pilot is enabled and grant is valid", () => {
    for (const stage of LYRIA4_PILOT_STAGES) {
      const decision = evaluateLyria4PilotEligibility(makeInput({ stage }));
      expect(decision.allowed).toBe(true);
      expect(decision.stage).toBe(stage);
      expect(decision.externalTransferAllowed).toBe(false);
      expect(decision.reasons).toEqual([]);
      expect(decision.grantSnapshot).toEqual({
        grantId: "grant-1",
        trackId: "track-1",
        sourceVersion: "rev-1",
        provider: LYRIA4_PILOT_PROVIDER,
        operation: LYRIA4_PILOT_OPERATION,
        grantPolicyVersion: LYRIA4_PILOT_POLICY_VERSION,
        grantedAt: "2026-12-15T20:00:00.000Z",
      });
    }
  });

  it("blocks external requests whenever externalRequestsEnabled is false", () => {
    const decision = evaluateLyria4PilotEligibility(
      makeInput({
        transportMode: "external",
        config: makeConfig({
          pilotEnabled: true,
          externalRequestsEnabled: false,
          resolvedRequirements: [...LYRIA4_PROVIDER_REQUIREMENTS],
        }),
      }),
    );

    expect(decision.allowed).toBe(false);
    expect(decision.externalTransferAllowed).toBe(false);
    expect(decision.reasons.map((r) => r.code)).toContain(
      "external_transfer_blocked",
    );
  });

  it.each(LYRIA4_PROVIDER_REQUIREMENTS)(
    "blocks external transfer when requirement %s is unresolved",
    (missingRequirement) => {
      const partial = LYRIA4_PROVIDER_REQUIREMENTS.filter(
        (req) => req !== missingRequirement,
      );
      const decision = evaluateLyria4PilotEligibility(
        makeInput({
          transportMode: "external",
          config: makeConfig({
            pilotEnabled: true,
            externalRequestsEnabled: true,
            resolvedRequirements: partial,
          }),
        }),
      );

      expect(decision.allowed).toBe(false);
      expect(decision.externalTransferAllowed).toBe(false);
      expect(decision.unresolvedRequirements).toEqual([missingRequirement]);
      expect(decision.reasons.map((r) => r.code)).toContain(
        "provider_requirement_unresolved",
      );
    },
  );

  it("allows external transfer only when pilot, external switch, all 6 requirements, and grant are satisfied", () => {
    const decision = evaluateLyria4PilotEligibility(
      makeInput({
        transportMode: "external",
        config: makeConfig({
          pilotEnabled: true,
          externalRequestsEnabled: true,
          resolvedRequirements: [...LYRIA4_PROVIDER_REQUIREMENTS],
        }),
      }),
    );

    expect(decision.allowed).toBe(true);
    expect(decision.externalTransferAllowed).toBe(true);
    expect(decision.unresolvedRequirements).toEqual([]);
    expect(decision.reasons).toEqual([]);
  });

  it("denies missing grant even when caller holds an ordinary remix license and artist defaults allow AI", () => {
    const decision = evaluateLyria4PilotEligibility(
      makeInput({
        remixLicenseHeld: true,
        artistRemixConsent: "allowed",
        artistAiSourceUse: "allowed",
        grant: null,
      }),
    );

    expect(decision.allowed).toBe(false);
    expect(decision.reasons.map((r) => r.code)).toEqual(["grant_missing"]);
  });

  it("denies revoked consent, unauthorized callers, and non-internal fixtures", () => {
    expect(
      evaluateLyria4PilotEligibility(
        makeInput({
          grant: makeGrant({ revokedAt: new Date("2026-12-15T21:00:00.000Z") }),
        }),
      ).reasons.map((r) => r.code),
    ).toContain("consent_revoked");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ callerUserId: "other-user" }),
      ).reasons.map((r) => r.code),
    ).toContain("caller_not_authorized");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ grant: makeGrant({ internalFixture: false }) }),
      ).reasons.map((r) => r.code),
    ).toContain("not_internal_fixture");
  });

  it("denies third-party material, vocals, speech, unverified descriptors, and AI-generated sources", () => {
    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ compositionCoverOrSamples: true }),
      ).reasons.map((r) => r.code),
    ).toContain("third_party_material_denied");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ grant: makeGrant({ containsThirdParty: true }) }),
      ).reasons.map((r) => r.code),
    ).toContain("third_party_material_denied");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ descriptorVocal: "vocals" }),
      ).reasons.map((r) => r.code),
    ).toContain("vocals_denied");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ selectedStemTypes: ["piano", "vocals"] }),
      ).reasons.map((r) => r.code),
    ).toContain("vocals_denied");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ grant: makeGrant({ containsVocals: true }) }),
      ).reasons.map((r) => r.code),
    ).toContain("vocals_denied");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ descriptorVocal: "speech" }),
      ).reasons.map((r) => r.code),
    ).toContain("speech_denied");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ containsSpeech: true }),
      ).reasons.map((r) => r.code),
    ).toContain("speech_denied");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ grant: makeGrant({ containsSpeech: true }) }),
      ).reasons.map((r) => r.code),
    ).toContain("speech_denied");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ descriptorVocal: null }),
      ).reasons.map((r) => r.code),
    ).toContain("instrumental_not_verified");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ aiDisclosureLevel: "ALL" }),
      ).reasons.map((r) => r.code),
    ).toContain("source_not_human_instrumental");
  });

  it("denies unapproved source versions, mismatched stems, wrong provider/operation, declined AI, and reference limit breaches", () => {
    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ requestedSourceVersion: "rev-0" }),
      ).reasons.map((r) => r.code),
    ).toContain("source_version_unapproved");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ hasHistoricalOrMismatchedStem: true }),
      ).reasons.map((r) => r.code),
    ).toContain("source_version_unapproved");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ provider: "lyria-3-pro-preview" }),
      ).reasons.map((r) => r.code),
    ).toContain("provider_not_allowed");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ operation: "full_generation" }),
      ).reasons.map((r) => r.code),
    ).toContain("operation_not_allowed");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ artistAiSourceUse: "disabled" }),
      ).reasons.map((r) => r.code),
    ).toContain("artist_ai_declined");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ contentStatus: "quarantined" }),
      ).reasons.map((r) => r.code),
    ).toContain("source_not_cleared");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({
          selectionDurationSeconds: LYRIA4_AUDIO_REFERENCE_MAX_SECONDS + 1,
        }),
      ).reasons.map((r) => r.code),
    ).toContain("audio_reference_limit_exceeded");

    expect(
      evaluateLyria4PilotEligibility(
        makeInput({ inputBytes: LYRIA4_AUDIO_REFERENCE_MAX_BYTES + 1 }),
      ).reasons.map((r) => r.code),
    ).toContain("audio_reference_limit_exceeded");
  });
});
