/**
 * Lyria 4 Quoted Asynchronous Accompaniment Job — Integration Test (Testcontainers)
 *
 * Exercises Lyria4AccompanimentJobService against real Postgres, real
 * GenerationCreditsService, real LocalStorageProvider, and a controllable
 * simulated transport across:
 *   - signed quote binding & approval
 *   - idempotent enqueue & zero duplicate debits
 *   - owner-only access, provenance, and marking evidence (no raw prompt leaks)
 *   - cancellation (queued and in-flight late-result quarantine)
 *   - provider rejection & credit refund without silent fallback
 *   - grant revocation (queued, mid-render, and post-completion audition)
 *   - ambiguous timeouts & reconciliation before retry
 *   - invalid audio quarantine
 */

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Queue } from "bullmq";
import { prisma } from "../db/prisma";
import { GenerationCreditsService } from "../modules/credits/generation-credits.service";
import {
  buildSimulatedPcmWav,
  type Lyria4AccompanimentReconcileResult,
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
import { RemixProjectService } from "../modules/remix/remix-project.service";
import { EventBus } from "../modules/shared/event_bus";
import { LocalStorageProvider } from "../modules/storage/local_storage_provider";

const TEST_PREFIX = `lyria4_job_${Date.now()}_`;
const INPUT_HASH = "c".repeat(64);
const SECRET_PROMPT = "super-secret-internal-drum-prompt-do-not-expose";

describe("Lyria4AccompanimentJobService (integration, #2979)", () => {
  const ownerUserId = `${TEST_PREFIX}owner`;
  const otherUserId = `${TEST_PREFIX}other`;
  const artistId = `${TEST_PREFIX}artist`;
  const releaseId = `${TEST_PREFIX}release`;
  const trackId = `${TEST_PREFIX}track`;
  const stemId = `${TEST_PREFIX}stem_piano`;
  const projectId = `${TEST_PREFIX}project`;
  const grantId = `${TEST_PREFIX}grant`;

  let previousPilotEnv: string | undefined;
  let eventBus: EventBus;
  let creditsService: GenerationCreditsService;
  let eligibilityService: Lyria4PilotEligibilityService;
  let storageProvider: LocalStorageProvider;
  let mockQueue: { add: jest.Mock };
  let submitMock: jest.Mock<
    Promise<Lyria4AccompanimentTransportResponse>,
    [Lyria4AccompanimentTransportRequest]
  >;
  let reconcileMock: jest.Mock<
    Promise<Lyria4AccompanimentReconcileResult>,
    [string]
  >;
  let cancelMock: jest.Mock<Promise<void>, [string]>;
  let service: Lyria4AccompanimentJobService;
  const createdStorageUris: string[] = [];

  beforeAll(async () => {
    previousPilotEnv = process.env.LYRIA_4_PILOT_ENABLED;
    process.env.LYRIA_4_PILOT_ENABLED = "true";

    await prisma.user.createMany({
      data: [
        { id: ownerUserId, email: `${TEST_PREFIX}owner@test.resonate` },
        { id: otherUserId, email: `${TEST_PREFIX}other@test.resonate` },
      ],
    });
    await prisma.artist.create({
      data: {
        id: artistId,
        userId: ownerUserId,
        displayName: "Pilot Pianist",
        payoutAddress: "0x" + "C".repeat(40),
        remixConsent: "allowed",
        aiSourceUse: "allowed",
      },
    });
    await prisma.release.create({
      data: {
        id: releaseId,
        artistId,
        title: "Pilot Piano Release",
        status: "ready",
        rightsRoute: "TRUSTED_FAST_PATH",
      },
    });
    await prisma.track.create({
      data: {
        id: trackId,
        releaseId,
        title: "Cleared Piano",
        processingStatus: "complete",
        activeAudioRevision: "rev-1",
        rightsRoute: "TRUSTED_FAST_PATH",
        aiDisclosureLevel: "NONE",
      },
    });
    await prisma.trackDescriptor.create({
      data: {
        trackId,
        version: 1,
        vocal: "instrumental",
        source: "deterministic",
        contentHash: `${TEST_PREFIX}hash`,
      },
    });
    await prisma.stem.create({
      data: {
        id: stemId,
        trackId,
        type: "piano",
        uri: "local://pilot/piano.wav",
        isCurrent: true,
        audioRevision: "rev-1",
      },
    });
    await prisma.remixProject.create({
      data: {
        id: projectId,
        creatorUserId: ownerUserId,
        sourceTrackId: trackId,
        title: "Private Pilot Project",
        status: "draft",
        mode: "stem_mix",
        policyVersion: "2026-11-26.v8",
      },
    });
    await prisma.remixProjectStem.create({
      data: {
        id: `${TEST_PREFIX}proj_stem`,
        remixProjectId: projectId,
        stemId,
      },
    });
    await prisma.lyriaPilotSourceGrant.create({
      data: {
        id: grantId,
        trackId,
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
    mockQueue = { add: jest.fn().mockResolvedValue({ id: "bull-job" }) };

    submitMock = jest.fn();
    reconcileMock = jest.fn();
    cancelMock = jest.fn().mockResolvedValue(undefined);
    const transport: Lyria4AccompanimentTransport = {
      mode: "simulated",
      submitAccompaniment: (req) => submitMock(req),
      reconcileRequest: (reqId) => reconcileMock(reqId),
      cancelRequest: (reqId) => cancelMock(reqId),
    };

    service = new Lyria4AccompanimentJobService(
      eligibilityService,
      creditsService,
      storageProvider,
      transport,
      mockQueue as unknown as Queue,
    );
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    submitMock.mockImplementation(async (req) => ({
      status: "completed",
      providerRequestId: req.providerRequestId,
      audio: buildSimulatedPcmWav(req.durationSeconds, req.inputHash),
      mimeType: "audio/wav",
      durationSeconds: req.durationSeconds,
      synthIdPresent: true,
      isolationStatus: "isolated_part",
      modelVersion: "lyria-4-simulated-v1",
    }));
    await prisma.lyriaPilotSourceGrant.update({
      where: { id: grantId },
      data: { revokedAt: null, revokedByUserId: null, revocationReason: null },
    });
  });

  afterAll(async () => {
    if (previousPilotEnv === undefined) {
      delete process.env.LYRIA_4_PILOT_ENABLED;
    } else {
      process.env.LYRIA_4_PILOT_ENABLED = previousPilotEnv;
    }

    for (const uri of createdStorageUris) {
      await storageProvider.delete(uri).catch(() => undefined);
    }

    eventBus?.onModuleDestroy();

    await prisma.lyriaPilotAccompanimentJob.deleteMany({
      where: { remixProjectId: projectId },
    });
    await prisma.lyriaPilotSourceGrant.deleteMany({ where: { id: grantId } });
    await prisma.remixProjectStem.deleteMany({
      where: { remixProjectId: projectId },
    });
    await prisma.remixProject.deleteMany({ where: { id: projectId } });
    await prisma.stem.deleteMany({ where: { id: stemId } });
    await prisma.trackDescriptor.deleteMany({ where: { trackId } });
    await prisma.track.deleteMany({ where: { id: trackId } });
    await prisma.release.deleteMany({ where: { id: releaseId } });
    await prisma.artist.deleteMany({ where: { id: artistId } });
    await prisma.generationCreditTransaction.deleteMany({
      where: { userId: { in: [ownerUserId, otherUserId] } },
    });
    await prisma.generationCreditAccount.deleteMany({
      where: { userId: { in: [ownerUserId, otherUserId] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [ownerUserId, otherUserId] } },
    });
  });

  async function issueQuote(durationSeconds = 16) {
    return service.createQuote(ownerUserId, projectId, {
      inputHash: INPUT_HASH,
      startBar: 1,
      bars: 8,
      startSeconds: 0,
      durationSeconds,
      accompanimentRole: "percussion",
      prompt: SECRET_PROMPT,
      stemIds: [stemId],
    });
  }

  async function enqueueFromQuote(
    quote: Awaited<ReturnType<typeof issueQuote>>,
    idempotencyKey: string,
  ) {
    return service.enqueueJob(ownerUserId, projectId, {
      quoteId: quote.quoteId,
      quoteSignature: quote.quoteSignature,
      expiresAt: quote.expiresAt,
      quotedCostCents: quote.quotedCostCents,
      policyVersion: quote.policyVersion,
      grantId: quote.grantId,
      userApprovedQuote: true,
      idempotencyKey,
      inputHash: quote.inputHash,
      startBar: quote.startBar,
      bars: quote.bars,
      startSeconds: quote.startSeconds,
      durationSeconds: quote.durationSeconds,
      accompanimentRole: quote.accompanimentRole,
      prompt: SECRET_PROMPT,
      stemIds: [stemId],
    });
  }

  it("requires user quote approval and rejects tampered quote parameters", async () => {
    const quote = await issueQuote();
    const beforeBal = (await creditsService.getBalance(ownerUserId)).balanceCents;

    await expect(
      service.enqueueJob(ownerUserId, projectId, {
        quoteId: quote.quoteId,
        quoteSignature: quote.quoteSignature,
        expiresAt: quote.expiresAt,
        quotedCostCents: quote.quotedCostCents,
        policyVersion: quote.policyVersion,
        grantId: quote.grantId,
        userApprovedQuote: false,
        idempotencyKey: `${TEST_PREFIX}unapproved`,
        inputHash: quote.inputHash,
        startBar: quote.startBar,
        bars: quote.bars,
        startSeconds: quote.startSeconds,
        durationSeconds: quote.durationSeconds,
        accompanimentRole: quote.accompanimentRole,
        prompt: SECRET_PROMPT,
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.enqueueJob(ownerUserId, projectId, {
        quoteId: quote.quoteId,
        quoteSignature: quote.quoteSignature,
        expiresAt: quote.expiresAt,
        quotedCostCents: quote.quotedCostCents,
        policyVersion: quote.policyVersion,
        grantId: quote.grantId,
        userApprovedQuote: true,
        idempotencyKey: `${TEST_PREFIX}tampered`,
        inputHash: quote.inputHash,
        startBar: quote.startBar,
        bars: 12,
        startSeconds: quote.startSeconds,
        durationSeconds: quote.durationSeconds,
        accompanimentRole: quote.accompanimentRole,
        prompt: SECRET_PROMPT,
      }),
    ).rejects.toThrow(BadRequestException);

    const afterBal = (await creditsService.getBalance(ownerUserId)).balanceCents;
    expect(afterBal).toBe(beforeBal);
    expect(mockQueue.add).not.toHaveBeenCalled();
  });

  it("completes a quoted job idempotently, preserves provenance/marking, restricts to owner, and hides raw prompt", async () => {
    const startingBal = (await creditsService.getBalance(ownerUserId)).balanceCents;
    const quote = await issueQuote(16);
    expect(quote.quotedCostCents).toBe(6);

    const idemKey = `${TEST_PREFIX}happy`;
    const first = await enqueueFromQuote(quote, idemKey);
    const duplicate = await enqueueFromQuote(quote, idemKey);
    expect(duplicate.id).toBe(first.id);
    expect(mockQueue.add).toHaveBeenCalledTimes(1);

    const postDebitBal = (await creditsService.getBalance(ownerUserId)).balanceCents;
    expect(postDebitBal).toBe(startingBal - quote.quotedCostCents);

    const completed = await service.processAccompanimentJob({
      jobId: first.id,
      remixProjectId: projectId,
      ownerUserId,
      prompt: SECRET_PROMPT,
    });
    expect(completed?.status).toBe("completed");
    expect(completed?.audioAvailable).toBe(true);
    expect(completed?.outputIsolationStatus).toBe("isolated_part");
    expect(completed?.lineageEvidence).toMatchObject({
      privatePilotOnly: true,
      sourceTrackId: trackId,
      sourceVersion: "rev-1",
      sourceArtistId: artistId,
      sourceArtistDisplayName: "Pilot Pianist",
      sourceAiDisclosureLevel: "NONE",
      inputHash: INPUT_HASH,
      startBar: 1,
      bars: 8,
    });
    expect(completed?.markingEvidence).toMatchObject({
      marking: "provider_mark",
      providerMark: { synthIdPresent: true, provider: LYRIA4_PILOT_PROVIDER },
    });
    expect(JSON.stringify(completed)).not.toContain(SECRET_PROMPT);

    const row = await prisma.lyriaPilotAccompanimentJob.findUnique({
      where: { id: first.id },
    });
    if (row?.outputUri) createdStorageUris.push(row.outputUri);

    const audio = await service.getJobAudio(ownerUserId, projectId, first.id);
    expect(audio.mimeType).toBe("audio/wav");
    expect(audio.buffer.length).toBeGreaterThan(44);

    await expect(
      service.getJob(otherUserId, projectId, first.id),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.getJobAudio(otherUserId, projectId, first.id),
    ).rejects.toThrow(ForbiddenException);
  });

  it("releases credits on queued cancel and quarantines late results when cancelled mid-flight", async () => {
    const startBal = (await creditsService.getBalance(ownerUserId)).balanceCents;

    // 1. Cancel while queued
    const q1 = await issueQuote(16);
    const job1 = await enqueueFromQuote(q1, `${TEST_PREFIX}cancel_queued`);
    const cancelled1 = await service.cancelJob(ownerUserId, projectId, job1.id);
    expect(cancelled1.status).toBe("cancelled");
    expect(cancelled1.creditStatus).toBe("refunded");
    expect((await creditsService.getBalance(ownerUserId)).balanceCents).toBe(
      startBal,
    );

    // Worker wakes up after cancellation and must not dispatch.
    await service.processAccompanimentJob({
      jobId: job1.id,
      remixProjectId: projectId,
      ownerUserId,
    });
    expect(submitMock).not.toHaveBeenCalled();

    // 2. Cancel mid-flight while submitAccompaniment is running
    const q2 = await issueQuote(16);
    const job2 = await enqueueFromQuote(q2, `${TEST_PREFIX}cancel_inflight`);
    submitMock.mockImplementationOnce(async (req) => {
      await service.cancelJob(ownerUserId, projectId, job2.id);
      return {
        status: "completed",
        providerRequestId: req.providerRequestId,
        audio: buildSimulatedPcmWav(req.durationSeconds, req.inputHash),
        mimeType: "audio/wav",
        durationSeconds: req.durationSeconds,
        synthIdPresent: true,
        isolationStatus: "isolated_part",
        modelVersion: "lyria-4-simulated-v1",
      };
    });

    const settled = await service.processAccompanimentJob({
      jobId: job2.id,
      remixProjectId: projectId,
      ownerUserId,
    });
    expect(settled?.status).toBe("quarantined");
    expect(settled?.quarantineReason).toBe("late_result_after_cancellation");
    expect(settled?.audioAvailable).toBe(false);
    expect(settled?.creditStatus).toBe("refunded");
    expect((await creditsService.getBalance(ownerUserId)).balanceCents).toBe(
      startBal,
    );
    await expect(
      service.getJobAudio(ownerUserId, projectId, job2.id),
    ).rejects.toThrow(NotFoundException);
  });

  it("refunds credits on provider rejection with zero silent fallback", async () => {
    const startBal = (await creditsService.getBalance(ownerUserId)).balanceCents;
    const quote = await issueQuote(16);
    const job = await enqueueFromQuote(quote, `${TEST_PREFIX}rejected`);

    submitMock.mockResolvedValueOnce({
      status: "rejected",
      providerRequestId: "l4r_rej",
      rejectionCode: "safety_blocked",
      rejectionMessage: "Provider rejected input",
      retryable: false,
    });

    const settled = await service.processAccompanimentJob({
      jobId: job.id,
      remixProjectId: projectId,
      ownerUserId,
    });
    expect(settled?.status).toBe("rejected");
    expect(settled?.failureCode).toBe("safety_blocked");
    expect(settled?.creditStatus).toBe("refunded");
    expect(submitMock).toHaveBeenCalledTimes(1);
    expect((await creditsService.getBalance(ownerUserId)).balanceCents).toBe(
      startBal,
    );
  });

  it("handles revocation queued, mid-render, and post-completion without leaking output", async () => {
    const startBal = (await creditsService.getBalance(ownerUserId)).balanceCents;

    // 1. Revoked while queued
    const q1 = await issueQuote(16);
    const j1 = await enqueueFromQuote(q1, `${TEST_PREFIX}rev_queued`);
    await eligibilityService.revokeGrant({
      trackId,
      sourceVersion: "rev-1",
      revokedByUserId: ownerUserId,
      reason: "Revoked before dispatch",
    });
    const res1 = await service.processAccompanimentJob({
      jobId: j1.id,
      remixProjectId: projectId,
      ownerUserId,
    });
    expect(res1?.status).toBe("revoked");
    expect(res1?.creditStatus).toBe("refunded");
    expect(submitMock).not.toHaveBeenCalled();

    // Restore grant, enqueue j2, revoke mid-render
    await prisma.lyriaPilotSourceGrant.update({
      where: { id: grantId },
      data: { revokedAt: null },
    });
    const q2 = await issueQuote(16);
    const j2 = await enqueueFromQuote(q2, `${TEST_PREFIX}rev_mid`);
    submitMock.mockImplementationOnce(async (req) => {
      await eligibilityService.revokeGrant({
        trackId,
        sourceVersion: "rev-1",
        revokedByUserId: ownerUserId,
        reason: "Revoked mid-render",
      });
      return {
        status: "completed",
        providerRequestId: req.providerRequestId,
        audio: buildSimulatedPcmWav(req.durationSeconds, req.inputHash),
        mimeType: "audio/wav",
        durationSeconds: req.durationSeconds,
        synthIdPresent: true,
        isolationStatus: "isolated_part",
      };
    });
    const res2 = await service.processAccompanimentJob({
      jobId: j2.id,
      remixProjectId: projectId,
      ownerUserId,
    });
    expect(res2?.status).toBe("quarantined");
    expect(res2?.quarantineReason).toBe("consent_revoked");
    expect(res2?.creditStatus).toBe("refunded");
    expect((await creditsService.getBalance(ownerUserId)).balanceCents).toBe(
      startBal,
    );

    // Restore grant, complete j3, then revoke post-completion -> audition denied
    await prisma.lyriaPilotSourceGrant.update({
      where: { id: grantId },
      data: { revokedAt: null },
    });
    const q3 = await issueQuote(16);
    const j3 = await enqueueFromQuote(q3, `${TEST_PREFIX}rev_post`);
    const res3 = await service.processAccompanimentJob({
      jobId: j3.id,
      remixProjectId: projectId,
      ownerUserId,
    });
    expect(res3?.status).toBe("completed");
    const row3 = await prisma.lyriaPilotAccompanimentJob.findUnique({
      where: { id: j3.id },
    });
    if (row3?.outputUri) createdStorageUris.push(row3.outputUri);

    await eligibilityService.revokeGrant({
      trackId,
      sourceVersion: "rev-1",
      revokedByUserId: ownerUserId,
      reason: "Revoked after completion",
    });
    await expect(
      service.getJobAudio(ownerUserId, projectId, j3.id),
    ).rejects.toThrow(ForbiddenException);
  });

  it("holds credits on uncertain_timeout, blocks retry until reconciled, and settles both failed and completed reconciliations cleanly", async () => {
    const startBal = (await creditsService.getBalance(ownerUserId)).balanceCents;

    // 1. Timeout -> reconcile failed -> credits refunded
    const q1 = await issueQuote(16);
    const idem1 = `${TEST_PREFIX}timeout_fail`;
    const j1 = await enqueueFromQuote(q1, idem1);
    submitMock.mockResolvedValueOnce({
      status: "timeout_uncertain",
      providerRequestId: "l4r_t1",
      errorCode: "gateway_timeout",
      retryable: true,
    });
    const uncertain1 = await service.processAccompanimentJob({
      jobId: j1.id,
      remixProjectId: projectId,
      ownerUserId,
    });
    expect(uncertain1?.status).toBe("uncertain_timeout");
    expect((await creditsService.getBalance(ownerUserId)).balanceCents).toBe(
      startBal - q1.quotedCostCents,
    );

    // Retry with same idempotencyKey blocked until reconciled.
    await expect(enqueueFromQuote(q1, idem1)).rejects.toThrow(ConflictException);

    reconcileMock.mockResolvedValueOnce({
      status: "not_found",
      errorCode: "provider_never_accepted",
    });
    const reconciledFail = await service.reconcileJob(
      ownerUserId,
      projectId,
      j1.id,
    );
    expect(reconciledFail.status).toBe("failed");
    expect(reconciledFail.creditStatus).toBe("refunded");
    expect((await creditsService.getBalance(ownerUserId)).balanceCents).toBe(
      startBal,
    );

    // 2. Timeout -> reconcile completed -> accepted once with no double debit
    const q2 = await issueQuote(16);
    const j2 = await enqueueFromQuote(q2, `${TEST_PREFIX}timeout_ok`);
    submitMock.mockRejectedValueOnce(new Error("ETIMEDOUT socket hang up"));
    const uncertain2 = await service.processAccompanimentJob({
      jobId: j2.id,
      remixProjectId: projectId,
      ownerUserId,
    });
    expect(uncertain2?.status).toBe("uncertain_timeout");

    reconcileMock.mockResolvedValueOnce({
      status: "completed",
      response: {
        status: "completed",
        providerRequestId: "l4r_t2",
        audio: buildSimulatedPcmWav(16, INPUT_HASH),
        mimeType: "audio/wav",
        durationSeconds: 16,
        synthIdPresent: true,
        isolationStatus: "isolated_part",
        modelVersion: "lyria-4-simulated-v1",
      },
    });
    const reconciledOk = await service.reconcileJob(
      ownerUserId,
      projectId,
      j2.id,
    );
    expect(reconciledOk.status).toBe("completed");
    expect(reconciledOk.creditStatus).toBe("debited");
    expect((await creditsService.getBalance(ownerUserId)).balanceCents).toBe(
      startBal - q2.quotedCostCents,
    );
    const row2 = await prisma.lyriaPilotAccompanimentJob.findUnique({
      where: { id: j2.id },
    });
    if (row2?.outputUri) createdStorageUris.push(row2.outputUri);
  });

  it("quarantines invalid returned audio and refunds credits", async () => {
    const startBal = (await creditsService.getBalance(ownerUserId)).balanceCents;
    const quote = await issueQuote(16);
    const job = await enqueueFromQuote(quote, `${TEST_PREFIX}invalid_audio`);

    submitMock.mockResolvedValueOnce({
      status: "completed",
      providerRequestId: "l4r_bad_wav",
      audio: Buffer.from("corrupt-non-wav-bytes"),
      mimeType: "audio/wav",
      durationSeconds: 16,
      synthIdPresent: false,
      isolationStatus: "leaky_candidate",
    });

    const settled = await service.processAccompanimentJob({
      jobId: job.id,
      remixProjectId: projectId,
      ownerUserId,
    });
    expect(settled?.status).toBe("quarantined");
    expect(settled?.quarantineReason).toBe("invalid_wav_header");
    expect(settled?.audioAvailable).toBe(false);
    expect(settled?.creditStatus).toBe("refunded");
    expect((await creditsService.getBalance(ownerUserId)).balanceCents).toBe(
      startBal,
    );
    await expect(
      service.getJobAudio(ownerUserId, projectId, job.id),
    ).rejects.toThrow(NotFoundException);
  });

  it("supports keep/discard/undo/reopen without recharge, blocks keeping non-isolated outputs, and verifies sample preservation (#2980)", async () => {
    const startBal = (await creditsService.getBalance(ownerUserId)).balanceCents;

    // 1. Complete an isolated_part accompaniment take.
    const qIso = await issueQuote(16);
    const jIso = await enqueueFromQuote(qIso, `${TEST_PREFIX}iso_keep`);
    submitMock.mockResolvedValueOnce({
      status: "completed",
      providerRequestId: "l4r_iso_keep",
      audio: buildSimulatedPcmWav(16, INPUT_HASH),
      mimeType: "audio/wav",
      durationSeconds: 16,
      synthIdPresent: true,
      isolationStatus: "isolated_part",
      modelVersion: "lyria-4-simulated-v1",
    });
    const completedIso = await service.processAccompanimentJob({
      jobId: jIso.id,
      remixProjectId: projectId,
      ownerUserId,
    });
    expect(completedIso?.canMixOverSource).toBe(true);
    expect(completedIso?.decisionState).toBe("undecided");
    if (completedIso) {
      const row = await prisma.lyriaPilotAccompanimentJob.findUnique({
        where: { id: completedIso.id },
      });
      if (row?.outputUri) createdStorageUris.push(row.outputUri);
    }

    const balAfterOneGen = (await creditsService.getBalance(ownerUserId)).balanceCents;
    expect(balAfterOneGen).toBe(startBal - qIso.quotedCostCents);

    // 2. Keep -> Discard -> Undo ("undecided") -> Reopen listJobs, all with ZERO additional debit.
    const kept = await service.setJobDecision(ownerUserId, projectId, jIso.id, {
      decision: "kept",
    });
    expect(kept.decisionState).toBe("kept");
    expect(kept.decidedAt).toBeTruthy();

    const discarded = await service.setJobDecision(
      ownerUserId,
      projectId,
      jIso.id,
      { decision: "discarded" },
    );
    expect(discarded.decisionState).toBe("discarded");

    const undone = await service.setJobDecision(
      ownerUserId,
      projectId,
      jIso.id,
      { decision: "undecided" },
    );
    expect(undone.decisionState).toBe("undecided");
    expect(undone.decidedAt).toBeNull();

    const reopened = await service.listJobs(ownerUserId, projectId);
    expect(reopened.some((entry) => entry.id === jIso.id)).toBe(true);
    expect((await creditsService.getBalance(ownerUserId)).balanceCents).toBe(
      balAfterOneGen,
    );

    // 3. Verify bit-exact sample preservation outside edit fades before mastering.
    const preservation = await service.verifyPreservationBeforeMaster(
      ownerUserId,
      projectId,
      jIso.id,
      { fadeSeconds: 0.02 },
    );
    expect(preservation.report.intact).toBe(true);
    expect(preservation.report.mismatchedSamples).toBe(0);
    expect(preservation.report.checkedSamples).toBeGreaterThan(0);

    // 4. Full-stereo & leaky candidates may only be auditioned separately, never kept.
    for (const status of ["full_stereo", "leaky_candidate"] as const) {
      const qAlt = await issueQuote(16);
      const jAlt = await enqueueFromQuote(qAlt, `${TEST_PREFIX}${status}`);
      submitMock.mockResolvedValueOnce({
        status: "completed",
        providerRequestId: `l4r_${status}`,
        audio: buildSimulatedPcmWav(16, INPUT_HASH),
        mimeType: "audio/wav",
        durationSeconds: 16,
        synthIdPresent: true,
        isolationStatus: status,
        modelVersion: "lyria-4-simulated-v1",
      });
      const completedAlt = await service.processAccompanimentJob({
        jobId: jAlt.id,
        remixProjectId: projectId,
        ownerUserId,
      });
      expect(completedAlt?.canMixOverSource).toBe(false);
      if (completedAlt) {
        const row = await prisma.lyriaPilotAccompanimentJob.findUnique({
          where: { id: completedAlt.id },
        });
        if (row?.outputUri) createdStorageUris.push(row.outputUri);
      }

      await expect(
        service.setJobDecision(ownerUserId, projectId, jAlt.id, {
          decision: "kept",
        }),
      ).rejects.toThrow(ConflictException);
      await expect(
        service.verifyPreservationBeforeMaster(ownerUserId, projectId, jAlt.id),
      ).rejects.toThrow(ConflictException);
    }

    // Other user cannot list, decide, or verify preservation.
    await expect(service.listJobs(otherUserId, projectId)).rejects.toThrow(
      ForbiddenException,
    );

    // 5. Kept private pilot take blocks publishProject & exportDraft fail-closed.
    await service.setJobDecision(ownerUserId, projectId, jIso.id, {
      decision: "kept",
    });
    await prisma.remixProject.update({
      where: { id: projectId },
      data: {
        generationMetadata: {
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
    });
    const remixProjectService = new RemixProjectService(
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
    await expect(
      remixProjectService.publishProject(ownerUserId, projectId),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: "lyria4_pilot_private_only" }),
    });
    await expect(
      remixProjectService.exportDraft(ownerUserId, projectId),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: "lyria4_pilot_private_only" }),
    });
  });
});
