/**
 * Lyria 4 Private Trial Eligibility — Integration Test (Testcontainers)
 *
 * Exercises Lyria4PilotEligibilityService against real Postgres across all
 * five lifecycle stages (enqueue, dispatch, completion, audition,
 * subsequent_edit), proves denied requests fail before any transfer, and
 * verifies manual Remix Studio creation remains available for artists
 * declining AI.
 */

import { ForbiddenException } from "@nestjs/common";
import { prisma } from "../db/prisma";
import {
  LYRIA4_PILOT_OPERATION,
  LYRIA4_PILOT_POLICY_VERSION,
  LYRIA4_PILOT_PROVIDER,
  LYRIA4_PROVIDER_REQUIREMENTS,
  type Lyria4PilotRuntimeConfig,
} from "../modules/remix/lyria4-pilot-eligibility.policy";
import { Lyria4PilotEligibilityService } from "../modules/remix/lyria4-pilot-eligibility.service";
import { RemixEligibilityService } from "../modules/remix/remix-eligibility.service";

const TEST_PREFIX = `lyria4_pilot_${Date.now()}_`;

const SIMULATED_ENABLED_CONFIG: Lyria4PilotRuntimeConfig = {
  pilotEnabled: true,
  externalRequestsEnabled: false,
  resolvedRequirements: [],
};

describe("Lyria4PilotEligibilityService (integration, #2978)", () => {
  const authorizedUserId = `${TEST_PREFIX}tester`;
  const unauthorizedUserId = `${TEST_PREFIX}other_user`;
  const decliningArtistUserId = `${TEST_PREFIX}declining_user`;

  const clearedArtistId = `${TEST_PREFIX}artist_cleared`;
  const decliningArtistId = `${TEST_PREFIX}artist_declining`;

  const clearedReleaseId = `${TEST_PREFIX}release_cleared`;
  const decliningReleaseId = `${TEST_PREFIX}release_declining`;

  const fixtureTrackId = `${TEST_PREFIX}track_fixture`;
  const noGrantTrackId = `${TEST_PREFIX}track_no_grant`;
  const thirdPartyTrackId = `${TEST_PREFIX}track_third_party`;
  const vocalTrackId = `${TEST_PREFIX}track_vocals`;
  const speechTrackId = `${TEST_PREFIX}track_speech`;
  const nonInternalTrackId = `${TEST_PREFIX}track_non_internal`;
  const decliningTrackId = `${TEST_PREFIX}track_declining`;

  const fixturePianoStemId = `${TEST_PREFIX}stem_fixture_piano`;
  const fixtureHistoricalStemId = `${TEST_PREFIX}stem_fixture_old`;
  const fixtureVocalStemId = `${TEST_PREFIX}stem_fixture_vocal`;
  const decliningStemId = `${TEST_PREFIX}stem_declining_piano`;

  const pilotService = new Lyria4PilotEligibilityService();
  const remixEligibilityService = new RemixEligibilityService();

  beforeAll(async () => {
    await prisma.user.createMany({
      data: [
        { id: authorizedUserId, email: `${TEST_PREFIX}tester@test.resonate` },
        { id: unauthorizedUserId, email: `${TEST_PREFIX}other@test.resonate` },
        { id: decliningArtistUserId, email: `${TEST_PREFIX}declining@test.resonate` },
      ],
    });

    await prisma.artist.createMany({
      data: [
        {
          id: clearedArtistId,
          userId: authorizedUserId,
          displayName: "Internal Fixture Artist",
          payoutAddress: "0x" + "A".repeat(40),
          remixConsent: "allowed",
          aiSourceUse: "allowed",
        },
        {
          id: decliningArtistId,
          userId: decliningArtistUserId,
          displayName: "Manual Only Artist",
          payoutAddress: "0x" + "B".repeat(40),
          remixConsent: "allowed",
          aiSourceUse: "disabled",
        },
      ],
    });

    await prisma.release.createMany({
      data: [
        {
          id: clearedReleaseId,
          artistId: clearedArtistId,
          title: "Internal Fixture Release",
          status: "ready",
          rightsRoute: "TRUSTED_FAST_PATH",
        },
        {
          id: decliningReleaseId,
          artistId: decliningArtistId,
          title: "Manual Creation Release",
          status: "ready",
          rightsRoute: "TRUSTED_FAST_PATH",
        },
      ],
    });

    await prisma.track.createMany({
      data: [
        {
          id: fixtureTrackId,
          releaseId: clearedReleaseId,
          title: "Cleared Piano Fixture",
          processingStatus: "complete",
          activeAudioRevision: "rev-1",
          rightsRoute: "TRUSTED_FAST_PATH",
          aiDisclosureLevel: "NONE",
        },
        {
          id: noGrantTrackId,
          releaseId: clearedReleaseId,
          title: "Ordinary Licensed Track Without Grant",
          processingStatus: "complete",
          activeAudioRevision: "rev-1",
          rightsRoute: "TRUSTED_FAST_PATH",
          aiDisclosureLevel: "NONE",
        },
        {
          id: thirdPartyTrackId,
          releaseId: clearedReleaseId,
          title: "Sampled Track",
          processingStatus: "complete",
          activeAudioRevision: "rev-1",
          rightsRoute: "TRUSTED_FAST_PATH",
          aiDisclosureLevel: "NONE",
        },
        {
          id: vocalTrackId,
          releaseId: clearedReleaseId,
          title: "Vocal Track",
          processingStatus: "complete",
          activeAudioRevision: "rev-1",
          rightsRoute: "TRUSTED_FAST_PATH",
          aiDisclosureLevel: "NONE",
        },
        {
          id: speechTrackId,
          releaseId: clearedReleaseId,
          title: "Speech Track",
          processingStatus: "complete",
          activeAudioRevision: "rev-1",
          rightsRoute: "TRUSTED_FAST_PATH",
          aiDisclosureLevel: "NONE",
        },
        {
          id: nonInternalTrackId,
          releaseId: clearedReleaseId,
          title: "External Track",
          processingStatus: "complete",
          activeAudioRevision: "rev-1",
          rightsRoute: "TRUSTED_FAST_PATH",
          aiDisclosureLevel: "NONE",
        },
        {
          id: decliningTrackId,
          releaseId: decliningReleaseId,
          title: "Artist Manual Track",
          processingStatus: "complete",
          activeAudioRevision: "rev-1",
          rightsRoute: "TRUSTED_FAST_PATH",
          aiDisclosureLevel: "NONE",
        },
      ],
    });

    await prisma.trackDescriptor.createMany({
      data: [
        {
          trackId: fixtureTrackId,
          version: 1,
          vocal: "instrumental",
          source: "deterministic",
          contentHash: `${TEST_PREFIX}hash_1`,
        },
        {
          trackId: noGrantTrackId,
          version: 1,
          vocal: "instrumental",
          source: "deterministic",
          contentHash: `${TEST_PREFIX}hash_2`,
        },
        {
          trackId: thirdPartyTrackId,
          version: 1,
          vocal: "instrumental",
          source: "deterministic",
          contentHash: `${TEST_PREFIX}hash_3`,
        },
        {
          trackId: vocalTrackId,
          version: 1,
          vocal: "vocals",
          source: "deterministic",
          contentHash: `${TEST_PREFIX}hash_4`,
        },
        {
          trackId: speechTrackId,
          version: 1,
          vocal: "speech",
          source: "deterministic",
          contentHash: `${TEST_PREFIX}hash_5`,
        },
        {
          trackId: nonInternalTrackId,
          version: 1,
          vocal: "instrumental",
          source: "deterministic",
          contentHash: `${TEST_PREFIX}hash_6`,
        },
        {
          trackId: decliningTrackId,
          version: 1,
          vocal: "instrumental",
          source: "deterministic",
          contentHash: `${TEST_PREFIX}hash_7`,
        },
      ],
    });

    await prisma.trackComposition.create({
      data: {
        trackId: thirdPartyTrackId,
        artistId: clearedArtistId,
        coverOrSamples: true,
        coverNote: "Contains third-party sample",
      },
    });

    await prisma.stem.createMany({
      data: [
        {
          id: fixturePianoStemId,
          trackId: fixtureTrackId,
          type: "piano",
          uri: "local://fixture/piano.wav",
          isCurrent: true,
          audioRevision: "rev-1",
        },
        {
          id: fixtureHistoricalStemId,
          trackId: fixtureTrackId,
          type: "piano",
          uri: "local://fixture/piano-old.wav",
          isCurrent: false,
          audioRevision: "rev-0",
        },
        {
          id: fixtureVocalStemId,
          trackId: fixtureTrackId,
          type: "vocals",
          uri: "local://fixture/vocals.wav",
          isCurrent: true,
          audioRevision: "rev-1",
        },
        {
          id: decliningStemId,
          trackId: decliningTrackId,
          type: "piano",
          uri: "local://declining/piano.wav",
          isCurrent: true,
          audioRevision: "rev-1",
        },
      ],
    });

    await prisma.lyriaPilotSourceGrant.createMany({
      data: [
        {
          id: `${TEST_PREFIX}grant_fixture`,
          trackId: fixtureTrackId,
          sourceVersion: "rev-1",
          provider: LYRIA4_PILOT_PROVIDER,
          operation: LYRIA4_PILOT_OPERATION,
          internalFixture: true,
          containsThirdParty: false,
          containsVocals: false,
          containsSpeech: false,
          grantedByUserId: authorizedUserId,
          authorizedUserIds: [authorizedUserId],
          policyVersion: LYRIA4_PILOT_POLICY_VERSION,
        },
        {
          id: `${TEST_PREFIX}grant_third_party`,
          trackId: thirdPartyTrackId,
          sourceVersion: "rev-1",
          provider: LYRIA4_PILOT_PROVIDER,
          operation: LYRIA4_PILOT_OPERATION,
          internalFixture: true,
          containsThirdParty: true,
          containsVocals: false,
          containsSpeech: false,
          grantedByUserId: authorizedUserId,
          authorizedUserIds: [authorizedUserId],
          policyVersion: LYRIA4_PILOT_POLICY_VERSION,
        },
        {
          id: `${TEST_PREFIX}grant_vocal`,
          trackId: vocalTrackId,
          sourceVersion: "rev-1",
          provider: LYRIA4_PILOT_PROVIDER,
          operation: LYRIA4_PILOT_OPERATION,
          internalFixture: true,
          containsThirdParty: false,
          containsVocals: true,
          containsSpeech: false,
          grantedByUserId: authorizedUserId,
          authorizedUserIds: [authorizedUserId],
          policyVersion: LYRIA4_PILOT_POLICY_VERSION,
        },
        {
          id: `${TEST_PREFIX}grant_speech`,
          trackId: speechTrackId,
          sourceVersion: "rev-1",
          provider: LYRIA4_PILOT_PROVIDER,
          operation: LYRIA4_PILOT_OPERATION,
          internalFixture: true,
          containsThirdParty: false,
          containsVocals: false,
          containsSpeech: true,
          grantedByUserId: authorizedUserId,
          authorizedUserIds: [authorizedUserId],
          policyVersion: LYRIA4_PILOT_POLICY_VERSION,
        },
        {
          id: `${TEST_PREFIX}grant_non_internal`,
          trackId: nonInternalTrackId,
          sourceVersion: "rev-1",
          provider: LYRIA4_PILOT_PROVIDER,
          operation: LYRIA4_PILOT_OPERATION,
          internalFixture: false,
          containsThirdParty: false,
          containsVocals: false,
          containsSpeech: false,
          grantedByUserId: authorizedUserId,
          authorizedUserIds: [authorizedUserId],
          policyVersion: LYRIA4_PILOT_POLICY_VERSION,
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.lyriaPilotSourceGrant.deleteMany({
      where: {
        trackId: {
          in: [
            fixtureTrackId,
            noGrantTrackId,
            thirdPartyTrackId,
            vocalTrackId,
            speechTrackId,
            nonInternalTrackId,
            decliningTrackId,
          ],
        },
      },
    });
    await prisma.trackComposition.deleteMany({
      where: { trackId: thirdPartyTrackId },
    });
    await prisma.trackDescriptor.deleteMany({
      where: {
        trackId: {
          in: [
            fixtureTrackId,
            noGrantTrackId,
            thirdPartyTrackId,
            vocalTrackId,
            speechTrackId,
            nonInternalTrackId,
            decliningTrackId,
          ],
        },
      },
    });
    await prisma.stem.deleteMany({
      where: {
        id: {
          in: [
            fixturePianoStemId,
            fixtureHistoricalStemId,
            fixtureVocalStemId,
            decliningStemId,
          ],
        },
      },
    });
    await prisma.track.deleteMany({
      where: {
        id: {
          in: [
            fixtureTrackId,
            noGrantTrackId,
            thirdPartyTrackId,
            vocalTrackId,
            speechTrackId,
            nonInternalTrackId,
            decliningTrackId,
          ],
        },
      },
    });
    await prisma.release.deleteMany({
      where: { id: { in: [clearedReleaseId, decliningReleaseId] } },
    });
    await prisma.artist.deleteMany({
      where: { id: { in: [clearedArtistId, decliningArtistId] } },
    });
    await prisma.user.deleteMany({
      where: {
        id: { in: [authorizedUserId, unauthorizedUserId, decliningArtistUserId] },
      },
    });
  });

  it("denies default-off, unresolved external, missing grant, disqualified material, unapproved versions, and unauthorized callers before any transfer", async () => {
    const transferMock = jest.fn(async () => "never-called");

    const cases: Array<{
      label: string;
      params: Parameters<Lyria4PilotEligibilityService["guardBeforeTransfer"]>[0];
      expectedCode: string;
    }> = [
      {
        label: "default-off pilot (no config override)",
        params: {
          userId: authorizedUserId,
          trackId: fixtureTrackId,
          stemIds: [fixturePianoStemId],
        },
        expectedCode: "pilot_disabled",
      },
      {
        label: "external transfer while requirements unresolved",
        params: {
          userId: authorizedUserId,
          trackId: fixtureTrackId,
          stemIds: [fixturePianoStemId],
          transportMode: "external",
          configOverride: {
            pilotEnabled: true,
            externalRequestsEnabled: true,
            resolvedRequirements: LYRIA4_PROVIDER_REQUIREMENTS.slice(0, 5),
          },
        },
        expectedCode: "provider_requirement_unresolved",
      },
      {
        label: "missing version-specific grant despite artist defaults",
        params: {
          userId: authorizedUserId,
          trackId: noGrantTrackId,
          configOverride: SIMULATED_ENABLED_CONFIG,
        },
        expectedCode: "grant_missing",
      },
      {
        label: "third-party material",
        params: {
          userId: authorizedUserId,
          trackId: thirdPartyTrackId,
          configOverride: SIMULATED_ENABLED_CONFIG,
        },
        expectedCode: "third_party_material_denied",
      },
      {
        label: "vocal track",
        params: {
          userId: authorizedUserId,
          trackId: vocalTrackId,
          configOverride: SIMULATED_ENABLED_CONFIG,
        },
        expectedCode: "vocals_denied",
      },
      {
        label: "vocal stem selected on instrumental fixture",
        params: {
          userId: authorizedUserId,
          trackId: fixtureTrackId,
          stemIds: [fixtureVocalStemId],
          configOverride: SIMULATED_ENABLED_CONFIG,
        },
        expectedCode: "vocals_denied",
      },
      {
        label: "speech track",
        params: {
          userId: authorizedUserId,
          trackId: speechTrackId,
          configOverride: SIMULATED_ENABLED_CONFIG,
        },
        expectedCode: "speech_denied",
      },
      {
        label: "non-internal fixture",
        params: {
          userId: authorizedUserId,
          trackId: nonInternalTrackId,
          configOverride: SIMULATED_ENABLED_CONFIG,
        },
        expectedCode: "not_internal_fixture",
      },
      {
        label: "unauthorized caller",
        params: {
          userId: unauthorizedUserId,
          trackId: fixtureTrackId,
          stemIds: [fixturePianoStemId],
          configOverride: SIMULATED_ENABLED_CONFIG,
        },
        expectedCode: "caller_not_authorized",
      },
      {
        label: "unapproved source version",
        params: {
          userId: authorizedUserId,
          trackId: fixtureTrackId,
          sourceVersion: "rev-old",
          stemIds: [fixturePianoStemId],
          configOverride: SIMULATED_ENABLED_CONFIG,
        },
        expectedCode: "source_version_unapproved",
      },
      {
        label: "historical stem version",
        params: {
          userId: authorizedUserId,
          trackId: fixtureTrackId,
          stemIds: [fixtureHistoricalStemId],
          configOverride: SIMULATED_ENABLED_CONFIG,
        },
        expectedCode: "source_version_unapproved",
      },
    ];

    for (const testCase of cases) {
      let thrown: unknown;
      try {
        await pilotService.guardBeforeTransfer(testCase.params, transferMock);
      } catch (err) {
        thrown = err;
      }
      expect(thrown).toBeInstanceOf(ForbiddenException);
      const response = (thrown as ForbiddenException).getResponse() as {
        code: string;
      };
      expect(response.code).toBe(testCase.expectedCode);
    }

    expect(transferMock).not.toHaveBeenCalled();
  });

  it("enforces all 5 reusable stages and fails closed immediately after grant revocation", async () => {
    const baseParams = {
      userId: authorizedUserId,
      trackId: fixtureTrackId,
      sourceVersion: "rev-1",
      stemIds: [fixturePianoStemId],
      selectionDurationSeconds: 16,
      inputBytes: 2 * 1024 * 1024,
      configOverride: SIMULATED_ENABLED_CONFIG,
    };

    await expect(pilotService.assertEnqueue(baseParams)).resolves.toMatchObject({
      allowed: true,
      stage: "enqueue",
    });
    await expect(pilotService.assertDispatch(baseParams)).resolves.toMatchObject({
      allowed: true,
      stage: "dispatch",
    });
    await expect(
      pilotService.assertCompletion(baseParams),
    ).resolves.toMatchObject({
      allowed: true,
      stage: "completion",
    });
    await expect(pilotService.assertAudition(baseParams)).resolves.toMatchObject({
      allowed: true,
      stage: "audition",
    });
    await expect(
      pilotService.assertSubsequentEdit(baseParams),
    ).resolves.toMatchObject({
      allowed: true,
      stage: "subsequent_edit",
    });

    const simulatedTransfer = jest.fn(async (decision) => decision.grantSnapshot);
    const snapshot = await pilotService.guardBeforeTransfer(
      baseParams,
      simulatedTransfer,
    );
    expect(simulatedTransfer).toHaveBeenCalledTimes(1);
    expect(snapshot).toMatchObject({
      grantId: `${TEST_PREFIX}grant_fixture`,
      trackId: fixtureTrackId,
      sourceVersion: "rev-1",
    });

    await pilotService.revokeGrant({
      trackId: fixtureTrackId,
      sourceVersion: "rev-1",
      revokedByUserId: authorizedUserId,
      reason: "Operator ended pilot fixture",
    });

    for (const check of [
      pilotService.assertEnqueue(baseParams),
      pilotService.assertDispatch(baseParams),
      pilotService.assertCompletion(baseParams),
      pilotService.assertAudition(baseParams),
      pilotService.assertSubsequentEdit(baseParams),
    ]) {
      await expect(check).rejects.toThrow(ForbiddenException);
    }

    await expect(
      pilotService.guardBeforeTransfer(baseParams, simulatedTransfer),
    ).rejects.toThrow(ForbiddenException);
    expect(simulatedTransfer).toHaveBeenCalledTimes(1);
  });

  it("denies Lyria 4 for artists declining AI while preserving manual Remix Studio creation", async () => {
    const pilotDecision = await pilotService.checkEnqueue({
      userId: decliningArtistUserId,
      trackId: decliningTrackId,
      stemIds: [decliningStemId],
      configOverride: SIMULATED_ENABLED_CONFIG,
    });

    expect(pilotDecision.allowed).toBe(false);
    expect(pilotDecision.reasons.map((r) => r.code)).toContain(
      "artist_ai_declined",
    );

    const manualEligibility = await remixEligibilityService.checkEligibility({
      userId: decliningArtistUserId,
      trackId: decliningTrackId,
      stemIds: [decliningStemId],
    });

    expect(manualEligibility.allowed).toBe(true);
    expect(manualEligibility.allowedActions).toContain("private_draft");
  });
});
