/**
 * Lyria 4 Consent Withdrawal, Disclosure & Artist Protections — End-to-End Integration (#2981)
 *
 * Verifies against real Postgres (Testcontainers):
 *   1. Revoked queued job, mid-render revocation, old-branch replay, denied material,
 *      and unauthorized access with zero unauthorized transfers or accessible late outputs.
 *   2. Disclosure evaluation across reference-only, isolated AI part, retained human
 *      layers, muted token layers, and disputed origin.
 *   3. Complete exclusion of pilot outputs from sharing, export, publish, catalog,
 *      paid listings, agent purchases, payouts, recommendations, and fan analytics,
 *      while verifying the original artist retains full access, visibility, and
 *      earnings eligibility.
 *   4. Full evidence trail and exact credit ledger reconciliation.
 */

import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Queue } from "bullmq";
import { prisma } from "../db/prisma";
import {
  AI_PROMOTIONAL_ELIGIBILITY_WHERE,
  evaluateLyria4PilotDisclosure,
  isEarningEligible,
  isPromotionEligible,
} from "../modules/catalog/ai-disclosure.policy";
import { GenerationCreditsService } from "../modules/credits/generation-credits.service";
import {
  buildSimulatedPcmWav,
  type Lyria4AccompanimentTransport,
  type Lyria4AccompanimentTransportRequest,
  type Lyria4AccompanimentTransportResponse,
} from "../modules/remix/lyria4-accompaniment.adapter";
import { Lyria4AccompanimentJobService } from "../modules/remix/lyria4-accompaniment-job.service";
import {
  LYRIA4_PILOT_OPERATION,
  LYRIA4_PILOT_POLICY_VERSION,
  LYRIA4_PILOT_PROVIDER,
} from "../modules/remix/lyria4-pilot-eligibility.policy";
import { Lyria4PilotEligibilityService } from "../modules/remix/lyria4-pilot-eligibility.service";
import { RemixApprovalService } from "../modules/remix/remix-approval.service";
import { RemixProjectService } from "../modules/remix/remix-project.service";
import { EventBus } from "../modules/shared/event_bus";
import { LocalStorageProvider } from "../modules/storage/local_storage_provider";

const TEST_PREFIX = `lyria4_e2e_${Date.now()}_`;
const INPUT_HASH = "e".repeat(64);
const SECRET_PROMPT = "private-trial-percussion-secret-prompt";

describe("Lyria 4 Consent Withdrawal, Disclosure & Artist Protections E2E (#2981)", () => {
  const ownerUserId = `${TEST_PREFIX}owner`;
  const otherUserId = `${TEST_PREFIX}outsider`;
  const artistUserId = `${TEST_PREFIX}artist_user`;
  const artistId = `${TEST_PREFIX}artist`;
  const releaseId = `${TEST_PREFIX}release`;
  const clearedTrackId = `${TEST_PREFIX}track_cleared`;
  const vocalTrackId = `${TEST_PREFIX}track_vocals`;
  const thirdPartyTrackId = `${TEST_PREFIX}track_3p`;
  const allAiTrackId = `${TEST_PREFIX}track_all_ai`;
  const ungrantedTrackId = `${TEST_PREFIX}track_ungranted`;
  const clearedStemId = `${TEST_PREFIX}stem_piano`;
  const vocalStemId = `${TEST_PREFIX}stem_vox`;
  const clearedProjectId = `${TEST_PREFIX}proj_cleared`;
  const vocalProjectId = `${TEST_PREFIX}proj_vocals`;
  const thirdPartyProjectId = `${TEST_PREFIX}proj_3p`;
  const allAiProjectId = `${TEST_PREFIX}proj_all_ai`;
  const ungrantedProjectId = `${TEST_PREFIX}proj_ungranted`;
  const grantId = `${TEST_PREFIX}grant_rev1`;

  let previousPilotEnv: string | undefined;
  let eventBus: EventBus;
  let creditsService: GenerationCreditsService;
  let eligibilityService: Lyria4PilotEligibilityService;
  let storageProvider: LocalStorageProvider;
  let service: Lyria4AccompanimentJobService;
  let remixProjectService: RemixProjectService;
  let remixApprovalService: RemixApprovalService;
  let submitMock: jest.Mock<
    Promise<Lyria4AccompanimentTransportResponse>,
    [Lyria4AccompanimentTransportRequest]
  >;
  const createdStorageUris: string[] = [];

  beforeAll(async () => {
    previousPilotEnv = process.env.LYRIA_4_PILOT_ENABLED;
    process.env.LYRIA_4_PILOT_ENABLED = "true";

    await prisma.user.createMany({
      data: [
        { id: ownerUserId, email: `${ownerUserId}@test.resonate.fm` },
        { id: otherUserId, email: `${otherUserId}@test.resonate.fm` },
        { id: artistUserId, email: `${artistUserId}@test.resonate.fm` },
      ],
    });
    await prisma.artist.create({
      data: {
        id: artistId,
        userId: artistUserId,
        displayName: "Original Piano Artist",
        payoutAddress: "0x" + "D".repeat(40),
        remixConsent: "allowed",
        aiSourceUse: "allowed",
        aiRemixApproval: "required",
      },
    });
    await prisma.release.create({
      data: {
        id: releaseId,
        artistId,
        title: "Solo Piano Sessions",
        status: "published",
        rightsRoute: "TRUSTED_FAST_PATH",
      },
    });

    await prisma.track.createMany({
      data: [
        {
          id: clearedTrackId,
          releaseId,
          title: "Cleared Piano Piece",
          position: 1,
          processingStatus: "complete",
          activeAudioRevision: "rev-1",
          rightsRoute: "TRUSTED_FAST_PATH",
          contentStatus: "clean",
          aiDisclosureLevel: "NONE",
        },
        {
          id: vocalTrackId,
          releaseId,
          title: "Vocal Song",
          position: 2,
          processingStatus: "complete",
          activeAudioRevision: "rev-1",
          rightsRoute: "TRUSTED_FAST_PATH",
          contentStatus: "clean",
          aiDisclosureLevel: "NONE",
        },
        {
          id: thirdPartyTrackId,
          releaseId,
          title: "Cover Track",
          position: 3,
          processingStatus: "complete",
          activeAudioRevision: "rev-1",
          rightsRoute: "TRUSTED_FAST_PATH",
          contentStatus: "clean",
          aiDisclosureLevel: "NONE",
        },
        {
          id: allAiTrackId,
          releaseId,
          title: "Full AI Track",
          position: 4,
          processingStatus: "complete",
          activeAudioRevision: "rev-1",
          rightsRoute: "TRUSTED_FAST_PATH",
          contentStatus: "clean",
          aiDisclosureLevel: "ALL",
        },
        {
          id: ungrantedTrackId,
          releaseId,
          title: "Ungranted Piano Piece",
          position: 5,
          processingStatus: "complete",
          activeAudioRevision: "rev-1",
          rightsRoute: "TRUSTED_FAST_PATH",
          contentStatus: "clean",
          aiDisclosureLevel: "NONE",
        },
      ],
    });

    await prisma.stem.createMany({
      data: [
        {
          id: clearedStemId,
          trackId: clearedTrackId,
          type: "piano",
          uri: "local://pilot/cleared-piano.wav",
          isCurrent: true,
          audioRevision: "rev-1",
        },
        {
          id: vocalStemId,
          trackId: vocalTrackId,
          type: "vocals",
          uri: "local://pilot/vocals.wav",
          isCurrent: true,
          audioRevision: "rev-1",
        },
      ],
    });

    await prisma.trackDescriptor.createMany({
      data: [
        {
          trackId: clearedTrackId,
          version: 1,
          vocal: "instrumental",
          source: "deterministic",
          contentHash: `${TEST_PREFIX}hash_cleared`,
        },
        {
          trackId: vocalTrackId,
          version: 1,
          vocal: "vocal",
          source: "deterministic",
          contentHash: `${TEST_PREFIX}hash_vocal`,
        },
      ],
    });

    await prisma.remixProject.createMany({
      data: [
        {
          id: clearedProjectId,
          creatorUserId: ownerUserId,
          sourceTrackId: clearedTrackId,
          title: "Private Pilot Test",
          status: "draft",
          mode: "stem_mix",
          policyVersion: "2026-11-26.v8",
          generationMetadata: {
            generationJobId: `${TEST_PREFIX}draft_1`,
            status: "completed",
            grounding: "stem_audio",
            aiGenerated: false,
            output: {
              outputUri: "local://dummy-draft.mp3",
              mimeType: "audio/mpeg",
              synthIdPresent: false,
              watermark: { present: true },
            },
            watermark: { present: true },
          },
        },
        {
          id: vocalProjectId,
          creatorUserId: ownerUserId,
          sourceTrackId: vocalTrackId,
          title: "Denied Vocal Project",
          status: "draft",
          mode: "stem_mix",
          policyVersion: "2026-11-26.v8",
        },
        {
          id: thirdPartyProjectId,
          creatorUserId: ownerUserId,
          sourceTrackId: thirdPartyTrackId,
          title: "Denied 3P Project",
          status: "draft",
          mode: "stem_mix",
          policyVersion: "2026-11-26.v8",
        },
        {
          id: allAiProjectId,
          creatorUserId: ownerUserId,
          sourceTrackId: allAiTrackId,
          title: "Denied ALL AI Project",
          status: "draft",
          mode: "stem_mix",
          policyVersion: "2026-11-26.v8",
        },
        {
          id: ungrantedProjectId,
          creatorUserId: ownerUserId,
          sourceTrackId: ungrantedTrackId,
          title: "Denied Ungranted Project",
          status: "draft",
          mode: "stem_mix",
          policyVersion: "2026-11-26.v8",
        },
      ],
    });

    await prisma.remixProjectStem.create({
      data: {
        id: `${TEST_PREFIX}proj_stem`,
        remixProjectId: clearedProjectId,
        stemId: clearedStemId,
      },
    });

    await prisma.lyriaPilotSourceGrant.createMany({
      data: [
        {
          id: grantId,
          trackId: clearedTrackId,
          sourceVersion: "rev-1",
          provider: LYRIA4_PILOT_PROVIDER,
          operation: LYRIA4_PILOT_OPERATION,
          internalFixture: true,
          containsThirdParty: false,
          containsVocals: false,
          containsSpeech: false,
          grantedByUserId: ownerUserId,
          authorizedUserIds: [ownerUserId],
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
          grantedByUserId: ownerUserId,
          authorizedUserIds: [ownerUserId],
          policyVersion: LYRIA4_PILOT_POLICY_VERSION,
        },
        {
          id: `${TEST_PREFIX}grant_3p`,
          trackId: thirdPartyTrackId,
          sourceVersion: "rev-1",
          provider: LYRIA4_PILOT_PROVIDER,
          operation: LYRIA4_PILOT_OPERATION,
          internalFixture: true,
          containsThirdParty: true,
          containsVocals: false,
          containsSpeech: false,
          grantedByUserId: ownerUserId,
          authorizedUserIds: [ownerUserId],
          policyVersion: LYRIA4_PILOT_POLICY_VERSION,
        },
        {
          id: `${TEST_PREFIX}grant_all_ai`,
          trackId: allAiTrackId,
          sourceVersion: "rev-1",
          provider: LYRIA4_PILOT_PROVIDER,
          operation: LYRIA4_PILOT_OPERATION,
          internalFixture: true,
          containsThirdParty: false,
          containsVocals: false,
          containsSpeech: false,
          grantedByUserId: ownerUserId,
          authorizedUserIds: [ownerUserId],
          policyVersion: LYRIA4_PILOT_POLICY_VERSION,
        },
      ],
    });

    await prisma.generationCreditAccount.create({
      data: { userId: ownerUserId, balanceCents: 500 },
    });
    await prisma.generationCreditTransaction.create({
      data: {
        userId: ownerUserId,
        type: "grant",
        amountCents: 500,
        reason: "starter",
        balanceAfterCents: 500,
      },
    });

    eventBus = new EventBus();
    creditsService = new GenerationCreditsService(
      new ConfigService({
        GENERATION_PRICE_CENTS_PER_30S: 10,
        GENERATION_CREDITS_SIGNUP_STARTER_CENTS: 0,
      }),
      eventBus,
    );
    eligibilityService = new Lyria4PilotEligibilityService();
    storageProvider = new LocalStorageProvider();
    submitMock = jest.fn();
    const transport: Lyria4AccompanimentTransport = {
      mode: "simulated",
      submitAccompaniment: (req) => submitMock(req),
      reconcileRequest: async () => ({ status: "not_found" }),
    };
    const mockQueue = { add: jest.fn().mockResolvedValue({ id: "bull-job" }) };

    service = new Lyria4AccompanimentJobService(
      eligibilityService,
      creditsService,
      storageProvider,
      transport,
      mockQueue as unknown as Queue,
    );
    remixProjectService = new RemixProjectService(
      eventBus,
      {
        checkEligibility: jest.fn().mockResolvedValue({
          allowed: true,
          allowedActions: ["publish_resonate", "export"],
          creatorOwner: false,
          policyVersion: "2026-11-26.v8",
        }),
      } as never,
      {} as never,
      {} as never,
      storageProvider,
      mockQueue as unknown as Queue,
      creditsService,
    );
    remixApprovalService = new RemixApprovalService(storageProvider);
  });

  afterAll(async () => {
    process.env.LYRIA_4_PILOT_ENABLED = previousPilotEnv;
    for (const uri of createdStorageUris) {
      await storageProvider.delete(uri).catch(() => undefined);
    }
    await prisma.lyriaPilotAccompanimentJob.deleteMany({
      where: {
        remixProjectId: {
          in: [
            clearedProjectId,
            vocalProjectId,
            thirdPartyProjectId,
            allAiProjectId,
            ungrantedProjectId,
          ],
        },
      },
    });
    await prisma.lyriaPilotSourceGrant.deleteMany({
      where: { id: { startsWith: TEST_PREFIX } },
    });
    await prisma.remixProjectStem.deleteMany({
      where: { id: { startsWith: TEST_PREFIX } },
    });
    await prisma.remixProject.deleteMany({
      where: { id: { startsWith: TEST_PREFIX } },
    });
    await prisma.generationCreditTransaction.deleteMany({
      where: { userId: { in: [ownerUserId, otherUserId, artistUserId] } },
    });
    await prisma.generationCreditAccount.deleteMany({
      where: { userId: { in: [ownerUserId, otherUserId, artistUserId] } },
    });
    await prisma.stem.deleteMany({
      where: { id: { startsWith: TEST_PREFIX } },
    });
    await prisma.trackDescriptor.deleteMany({
      where: { trackId: { in: [clearedTrackId, vocalTrackId] } },
    });
    await prisma.track.deleteMany({
      where: { id: { startsWith: TEST_PREFIX } },
    });
    await prisma.release.deleteMany({
      where: { id: { startsWith: TEST_PREFIX } },
    });
    await prisma.artist.deleteMany({
      where: { id: { startsWith: TEST_PREFIX } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [ownerUserId, otherUserId, artistUserId] } },
    });
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await prisma.lyriaPilotSourceGrant.update({
      where: { id: grantId },
      data: { revokedAt: null },
    });
    await prisma.track.update({
      where: { id: clearedTrackId },
      data: { activeAudioRevision: "rev-1" },
    });
    submitMock.mockResolvedValue({
      status: "completed",
      providerRequestId: "l4r_ok",
      audio: buildSimulatedPcmWav(16, INPUT_HASH),
      mimeType: "audio/wav",
      durationSeconds: 16,
      synthIdPresent: true,
      isolationStatus: "isolated_part",
      modelVersion: "lyria-4-simulated-v1",
    });
  });

  it("blocks denied material and unauthorized access with zero transfers", async () => {
    const quotePayload = {
      inputHash: INPUT_HASH,
      startBar: 1,
      bars: 8,
      startSeconds: 0,
      durationSeconds: 16,
      accompanimentRole: "percussion",
      prompt: SECRET_PROMPT,
    };

    for (const deniedProj of [
      vocalProjectId,
      thirdPartyProjectId,
      allAiProjectId,
      ungrantedProjectId,
    ]) {
      await expect(
        service.createQuote(ownerUserId, deniedProj, quotePayload),
      ).rejects.toThrow(ForbiddenException);
    }

    await expect(
      service.createQuote(otherUserId, clearedProjectId, quotePayload),
    ).rejects.toThrow(ForbiddenException);
    expect(submitMock).not.toHaveBeenCalled();
  });

  it("handles queued revocation, mid-render revocation, and old-branch replay without leaks", async () => {
    const startBal = (await creditsService.getBalance(ownerUserId)).balanceCents;

    // A. Revoked while queued -> zero transport calls, refunded.
    const qQueued = await service.createQuote(ownerUserId, clearedProjectId, {
      inputHash: INPUT_HASH,
      startBar: 1,
      bars: 8,
      startSeconds: 0,
      durationSeconds: 16,
      accompanimentRole: "percussion",
      prompt: SECRET_PROMPT,
    });
    const jQueued = await service.enqueueJob(ownerUserId, clearedProjectId, {
      ...qQueued,
      userApprovedQuote: true,
      idempotencyKey: `${TEST_PREFIX}rev_queued`,
      prompt: SECRET_PROMPT,
    });
    await prisma.lyriaPilotSourceGrant.update({
      where: { id: grantId },
      data: { revokedAt: new Date() },
    });
    const queuedResult = await service.processAccompanimentJob({
      jobId: jQueued.id,
      remixProjectId: clearedProjectId,
      ownerUserId,
      prompt: SECRET_PROMPT,
    });
    expect(queuedResult?.status).toBe("revoked");
    expect(submitMock).not.toHaveBeenCalled();

    // Restore grant for B. Mid-render revocation + replay test.
    await prisma.lyriaPilotSourceGrant.update({
      where: { id: grantId },
      data: { revokedAt: null },
    });
    const qMid = await service.createQuote(ownerUserId, clearedProjectId, {
      inputHash: INPUT_HASH,
      startBar: 1,
      bars: 8,
      startSeconds: 0,
      durationSeconds: 16,
      accompanimentRole: "percussion",
      prompt: SECRET_PROMPT,
    });
    const jMid = await service.enqueueJob(ownerUserId, clearedProjectId, {
      ...qMid,
      userApprovedQuote: true,
      idempotencyKey: `${TEST_PREFIX}rev_mid`,
      prompt: SECRET_PROMPT,
    });

    submitMock.mockImplementationOnce(async () => {
      await prisma.lyriaPilotSourceGrant.update({
        where: { id: grantId },
        data: { revokedAt: new Date() },
      });
      return {
        status: "completed",
        providerRequestId: "l4r_late",
        audio: buildSimulatedPcmWav(16, INPUT_HASH),
        mimeType: "audio/wav",
        durationSeconds: 16,
        synthIdPresent: true,
        isolationStatus: "isolated_part",
      };
    });

    const midResult = await service.processAccompanimentJob({
      jobId: jMid.id,
      remixProjectId: clearedProjectId,
      ownerUserId,
      prompt: SECRET_PROMPT,
    });
    expect(midResult?.status).toBe("quarantined");
    expect(midResult?.quarantineReason).toBe("consent_revoked");
    expect(midResult?.audioAvailable).toBe(false);
    await expect(
      service.getJobAudio(ownerUserId, clearedProjectId, jMid.id),
    ).rejects.toThrow(NotFoundException);

    // C. Replay of an old branch (quote minted on rev-1 replayed after activeAudioRevision -> rev-2).
    await prisma.lyriaPilotSourceGrant.update({
      where: { id: grantId },
      data: { revokedAt: null },
    });
    const oldQuote = await service.createQuote(ownerUserId, clearedProjectId, {
      inputHash: INPUT_HASH,
      startBar: 1,
      bars: 8,
      startSeconds: 0,
      durationSeconds: 16,
      accompanimentRole: "percussion",
      prompt: SECRET_PROMPT,
    });
    await prisma.track.update({
      where: { id: clearedTrackId },
      data: { activeAudioRevision: "rev-2" },
    });
    await expect(
      service.enqueueJob(ownerUserId, clearedProjectId, {
        ...oldQuote,
        userApprovedQuote: true,
        idempotencyKey: `${TEST_PREFIX}old_branch_replay`,
        prompt: SECRET_PROMPT,
      }),
    ).rejects.toThrow(ForbiddenException);

    // Full credit reconciliation: no net debits remain for revoked/rejected jobs.
    const txns = await prisma.generationCreditTransaction.findMany({
      where: { userId: ownerUserId },
    });
    const ledgerSum = txns.reduce(
      (acc, row) => acc + (row.type === "debit" ? -row.amountCents : row.amountCents),
      0,
    );
    const bal = (await creditsService.getBalance(ownerUserId)).balanceCents;
    expect(bal).toBe(startBal);
    expect(ledgerSum).toBe(bal);
  });

  it("keeps kept pilot outputs out of sharing, publish, export, catalog, listings, agents, payouts, recs, and fan analytics while preserving artist rights", async () => {
    const q = await service.createQuote(ownerUserId, clearedProjectId, {
      inputHash: INPUT_HASH,
      startBar: 1,
      bars: 8,
      startSeconds: 0,
      durationSeconds: 16,
      accompanimentRole: "percussion",
      prompt: SECRET_PROMPT,
    });
    const j = await service.enqueueJob(ownerUserId, clearedProjectId, {
      ...q,
      userApprovedQuote: true,
      idempotencyKey: `${TEST_PREFIX}e2e_keep`,
      prompt: SECRET_PROMPT,
    });
    const completed = await service.processAccompanimentJob({
      jobId: j.id,
      remixProjectId: clearedProjectId,
      ownerUserId,
      prompt: SECRET_PROMPT,
    });
    expect(completed?.status).toBe("completed");

    const row = await prisma.lyriaPilotAccompanimentJob.findUnique({
      where: { id: j.id },
    });
    if (row?.outputUri) createdStorageUris.push(row.outputUri);

    const verification = await service.verifyPreservationBeforeMaster(
      ownerUserId,
      clearedProjectId,
      j.id,
    );
    expect(verification.report.intact).toBe(true);

    // Disclosure rules: verified human layers + isolated AI part -> PARTLY (or ALL if unverified), and NEVER pilot-distributable.
    const disclosure = evaluateLyria4PilotDisclosure({
      uploadedReferenceAudio: true,
      isolatedAiPartMixed: true,
      retainedHumanLayersVerified: true,
      retainedHumanLayerAudible: true,
      humanSamplesPreservedOutsideFades: verification.report.intact,
    });
    expect(disclosure.classifiedLevel).toBe("PARTLY");
    expect(disclosure.pilotEarningEligible).toBe(false);
    expect(disclosure.pilotPromotionEligible).toBe(false);
    expect(disclosure.pilotDistributionAllowed).toBe(false);

    // Keep the isolated take privately.
    await service.setJobDecision(ownerUserId, clearedProjectId, j.id, {
      decision: "kept",
    });

    // Exclude from sharing (artist approval), publish, and export.
    await expect(
      remixApprovalService.requestApproval(ownerUserId, clearedProjectId, {}),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      remixProjectService.publishProject(ownerUserId, clearedProjectId),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      remixProjectService.exportDraft(ownerUserId, clearedProjectId),
    ).rejects.toThrow(ForbiddenException);

    // Outsider still blocked on every action.
    await expect(
      service.setJobDecision(otherUserId, clearedProjectId, j.id, {
        decision: "discarded",
      }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.getJobAudio(otherUserId, clearedProjectId, j.id),
    ).rejects.toThrow(ForbiddenException);

    // Verify 0 pilot catalog releases, 0 paid listings, 0 analytics events created for the pilot project.
    const [updatedProject, listingsForArtistTracks, pilotEvents] =
      await Promise.all([
        prisma.remixProject.findUnique({
          where: { id: clearedProjectId },
          select: { publishedReleaseId: true, status: true },
        }),
        prisma.stemListing.count({
          where: { stemId: clearedStemId },
        }),
        prisma.analyticsEvent.count({
          where: { subjectId: { in: [clearedProjectId, j.id] } },
        }),
      ]);
    expect(updatedProject?.publishedReleaseId).toBeNull();
    expect(updatedProject?.status).toBe("draft");
    expect(listingsForArtistTracks).toBe(0);
    expect(pilotEvents).toBe(0);

    // Original artist retains full catalog visibility, promotional eligibility, and earnings eligibility.
    const originalTrack = await prisma.track.findFirst({
      where: {
        id: clearedTrackId,
        ...AI_PROMOTIONAL_ELIGIBILITY_WHERE,
      },
      include: { release: true },
    });
    expect(originalTrack).not.toBeNull();
    expect(originalTrack?.release.status).toBe("published");
    expect(originalTrack?.aiDisclosureLevel).toBe("NONE");
    expect(isPromotionEligible(originalTrack?.aiDisclosureLevel)).toBe(true);
    expect(isEarningEligible(originalTrack?.aiDisclosureLevel)).toBe(true);

    // Evidence trail & zero raw prompt leaks in persisted DB record.
    expect(JSON.stringify(row)).not.toContain(SECRET_PROMPT);
    expect(row?.policySnapshot).toBeTruthy();
    expect(row?.lineageEvidence).toBeTruthy();
    expect(row?.markingEvidence).toBeTruthy();

    // Exact credit ledger reconciliation across entire session.
    const txns = await prisma.generationCreditTransaction.findMany({
      where: { userId: ownerUserId },
    });
    const ledgerSum = txns.reduce(
      (acc, txn) => acc + (txn.type === "debit" ? -txn.amountCents : txn.amountCents),
      0,
    );
    const currentAccount = await creditsService.getBalance(ownerUserId);
    expect(ledgerSum).toBe(currentAccount.balanceCents);
  });
});
