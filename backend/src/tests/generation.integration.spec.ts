/**
 * Generation Service — Integration Test (Testcontainers)
 *
 * Tests GenerationService against real Postgres and real BullMQ/Redis.
 * LyriaClient stays mocked — external Google AI service (no local container).
 *
 * Run: npm run test:integration
 */

import { ArtistService } from '../modules/artist/artist.service';
import { AdultConfirmationService, AdultConfirmedGuard } from '../modules/generation/adult-confirmation';
import { prisma } from '../db/prisma';
import { EventBus } from '../modules/shared/event_bus';
import { GenerationService } from '../modules/generation/generation.service';
import { LocalStorageProvider } from '../modules/storage/local_storage_provider';
import { ConfigService } from '@nestjs/config';
import { ForbiddenException } from '@nestjs/common';
import { Queue } from 'bullmq';
import { stubGenerationCredits } from './e2e-helpers';

const TEST_PREFIX = `gen_${Date.now()}_`;

// Real storage provider — writes to local filesystem (no external deps)
const storageProvider = new LocalStorageProvider();

// LyriaClient must stay mocked — external Google AI service (no local container)
const mockLyriaClient = {
  generate: jest.fn().mockResolvedValue({
    audioBytes: Buffer.from('fake-audio-data'),
    mimeType: 'audio/mpeg',
    synthIdPresent: true,
    seed: 42,
    durationSeconds: 30,
    sampleRate: 44100,
    provider: 'lyria-3-pro-preview',
    lyrics: [],
  }),
};

// Real ConfigService with test defaults
const configService = new ConfigService({
  STRIKE_RATE_LIMIT: 5,
});

describe('GenerationService (integration)', () => {
  let service: GenerationService;
  let eventBus: EventBus;
  let generationQueue: Queue | null = null;

  const isIgnorableQueueError = (error: Error) =>
    error.message.includes('Connection is closed') ||
    error.message.includes('ECONNREFUSED');

  const cleanupQueue = async () => {
    if (!generationQueue) return;

    const queue = generationQueue;
    generationQueue = null;

    await queue.disconnect().catch((error: Error) => {
      if (!isIgnorableQueueError(error)) {
        throw error;
      }
    });
  };

  beforeAll(async () => {
    // Seed user + artist for generation tests
    await prisma.user.create({ data: { id: `${TEST_PREFIX}user`, email: `${TEST_PREFIX}@test.resonate` } });
    await prisma.artist.create({
      data: { id: `${TEST_PREFIX}artist`, userId: `${TEST_PREFIX}user`, displayName: 'Gen Artist', payoutAddress: '0x' + 'G'.repeat(40) },
    });
    // #1888: a second user's artist profile, used to prove a caller cannot
    // generate under someone else's artistId.
    await prisma.user.create({ data: { id: `${TEST_PREFIX}other_user`, email: `${TEST_PREFIX}other@test.resonate` } });
    await prisma.artist.create({
      data: { id: `${TEST_PREFIX}other_artist`, userId: `${TEST_PREFIX}other_user`, displayName: 'Other Artist', payoutAddress: '0x' + 'H'.repeat(40) },
    });
  });

  afterAll(async () => {
    // Clean up generated releases
    const releases = await prisma.release.findMany({ where: { artistId: `${TEST_PREFIX}artist` } });
    const releaseIds = releases.map((release) => release.id);
    if (releaseIds.length > 0) {
      const evidenceBundleIds = (await prisma.rightsEvidenceBundle.findMany({
        where: { subjectType: 'release', subjectId: { in: releaseIds } },
        select: { id: true },
      })).map((bundle) => bundle.id);
      await prisma.rightsEvidence.deleteMany({ where: { bundleId: { in: evidenceBundleIds } } }).catch(() => {});
      await prisma.rightsEvidenceBundle.deleteMany({ where: { id: { in: evidenceBundleIds } } }).catch(() => {});
      await prisma.releaseRightsUpgradeRequest.deleteMany({ where: { releaseId: { in: releaseIds } } }).catch(() => {});
    }
    for (const r of releases) {
      await prisma.stem.deleteMany({ where: { track: { releaseId: r.id } } }).catch(() => {});
      await prisma.track.deleteMany({ where: { releaseId: r.id } }).catch(() => {});
    }
    await prisma.release.deleteMany({ where: { artistId: `${TEST_PREFIX}artist` } }).catch(() => {});
    await prisma.artist.delete({ where: { id: `${TEST_PREFIX}other_artist` } }).catch(() => {});
    await prisma.artist.delete({ where: { id: `${TEST_PREFIX}artist` } }).catch(() => {});
    await prisma.user.delete({ where: { id: `${TEST_PREFIX}other_user` } }).catch(() => {});
    await prisma.user.delete({ where: { id: `${TEST_PREFIX}user` } }).catch(() => {});
    await cleanupQueue();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    eventBus = new EventBus();

    // Real BullMQ Queue backed by Testcontainers Redis
    const redisUrl = new URL(process.env.REDIS_URL || 'redis://localhost:6379');
    generationQueue = new Queue(`generation_test_${Date.now()}`, {
      connection: { host: redisUrl.hostname, port: parseInt(redisUrl.port || '6379') },
    });
    generationQueue.on('error', (error) => {
      if (!isIgnorableQueueError(error)) {
        // Surface unexpected BullMQ failures without crashing Jest teardown.
        console.error(error);
      }
    });

    service = new GenerationService(
      eventBus,
      storageProvider as any,
      {} as any,  // CatalogService — not called in create/process paths
      mockLyriaClient as any,
      configService as any,
      generationQueue as any,
      stubGenerationCredits() as any,
    );
  });

  afterEach(async () => {
    await cleanupQueue();
  });

  describe('createGeneration', () => {
    it('enqueues a BullMQ job and returns a jobId', async () => {
      const result = await service.createGeneration(
        { prompt: 'Chill lo-fi beats', artistId: `${TEST_PREFIX}artist` },
        `${TEST_PREFIX}user`,
      );
      expect(result.jobId).toBeDefined();
      expect(typeof result.jobId).toBe('string');

      // Verify job was actually enqueued in real Redis
      expect(generationQueue).not.toBeNull();
      const job = await generationQueue!.getJob(result.jobId);
      expect(job).not.toBeNull();
    });

    it('emits generation.started event', async () => {
      let receivedEvent: any;
      eventBus.subscribe('generation.started', (event: any) => {
        receivedEvent = event;
      });

      await service.createGeneration(
        { prompt: 'Ambient space music', artistId: `${TEST_PREFIX}artist` },
        `${TEST_PREFIX}user`,
      );

      expect(receivedEvent).toBeDefined();
      expect(receivedEvent.eventName).toBe('generation.started');
      expect(receivedEvent.prompt).toBe('Ambient space music');
    });

    it('enforces rate limiting after max generations', async () => {
      for (let i = 0; i < 5; i++) {
        await service.createGeneration(
          { prompt: `Track ${i}`, artistId: `${TEST_PREFIX}artist` },
          'rate-limit-user',
        );
      }
      await expect(
        service.createGeneration(
          { prompt: 'One too many', artistId: `${TEST_PREFIX}artist` },
          'rate-limit-user',
        ),
      ).rejects.toThrow('Rate limit exceeded');
    });
  });

  describe('createGenerationForCaller (#1888 artist ownership)', () => {
    const buildService = (credits: ReturnType<typeof stubGenerationCredits>) =>
      new GenerationService(
        eventBus,
        storageProvider as any,
        {} as any,
        mockLyriaClient as any,
        configService as any,
        generationQueue as any,
        credits as any,
      );

    it("rejects another user's artistId before any debit or enqueue", async () => {
      const credits = stubGenerationCredits();
      const debit = jest.spyOn(credits, 'debit');
      const callerService = buildService(credits);

      await expect(
        callerService.createGenerationForCaller(
          { prompt: 'Not my profile', artistId: `${TEST_PREFIX}other_artist` },
          `${TEST_PREFIX}user`,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(debit).not.toHaveBeenCalled();
      expect(await generationQueue!.count()).toBe(0);
    });

    it("proceeds with the caller's own artistId", async () => {
      const credits = stubGenerationCredits();
      const debit = jest.spyOn(credits, 'debit');
      const callerService = buildService(credits);

      const result = await callerService.createGenerationForCaller(
        { prompt: 'My own profile', artistId: `${TEST_PREFIX}artist` },
        `${TEST_PREFIX}user`,
      );

      expect(result.jobId).toEqual(expect.any(String));
      expect(debit).toHaveBeenCalledTimes(1);
      const job = await generationQueue!.getJob(result.jobId);
      expect(job?.data.artistId).toBe(`${TEST_PREFIX}artist`);
    });

    it('proceeds for the legacy owner after management moved to another user', async () => {
      // Omitting artistId would auto-resolve this same artist via Artist.userId,
      // so an explicit artistId must not be stricter than that path.
      await prisma.artist.update({
        where: { id: `${TEST_PREFIX}artist` },
        data: { managementOwnerUserId: `${TEST_PREFIX}other_user` },
      });
      try {
        const credits = stubGenerationCredits();
        const callerService = buildService(credits);
        const result = await callerService.createGenerationForCaller(
          { prompt: 'Managed profile', artistId: `${TEST_PREFIX}artist` },
          `${TEST_PREFIX}user`,
        );
        expect(result.jobId).toEqual(expect.any(String));
      } finally {
        await prisma.artist.update({
          where: { id: `${TEST_PREFIX}artist` },
          data: { managementOwnerUserId: null },
        });
      }
    });

    it('rejects an unknown artistId before any debit', async () => {
      const credits = stubGenerationCredits();
      const debit = jest.spyOn(credits, 'debit');
      const callerService = buildService(credits);

      await expect(
        callerService.createGenerationForCaller(
          { prompt: 'Ghost profile', artistId: `${TEST_PREFIX}missing_artist` },
          `${TEST_PREFIX}user`,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(debit).not.toHaveBeenCalled();
    });

    it('proceeds when artistId is omitted (resolved to the caller at processing time)', async () => {
      const credits = stubGenerationCredits();
      const debit = jest.spyOn(credits, 'debit');
      const callerService = buildService(credits);

      const result = await callerService.createGenerationForCaller(
        { prompt: 'No artist supplied' },
        `${TEST_PREFIX}user`,
      );

      expect(result.jobId).toEqual(expect.any(String));
      expect(debit).toHaveBeenCalledTimes(1);
      const job = await generationQueue!.getJob(result.jobId);
      expect(job?.data.artistId).toBeUndefined();
    });
  });

  describe('listener without an artist profile (#3000)', () => {
    const listener = `${TEST_PREFIX}listener`;
    const artists = new ArtistService(new EventBus());

    beforeAll(async () => {
      await prisma.user.create({ data: { id: listener, email: `${TEST_PREFIX}listener@test.resonate` } });
    });

    afterAll(async () => {
      const releases = await prisma.release.findMany({ where: { artist: { userId: listener } }, select: { id: true } });
      const ids = releases.map(({ id }) => id);
      await prisma.rightsEvidence.deleteMany({ where: { subjectId: { in: ids } } });
      await prisma.rightsEvidenceBundle.deleteMany({ where: { subjectId: { in: ids } } });
      await prisma.releaseRightsUpgradeRequest.deleteMany({ where: { releaseId: { in: ids } } });
      await prisma.stem.deleteMany({ where: { track: { releaseId: { in: ids } } } });
      await prisma.track.deleteMany({ where: { releaseId: { in: ids } } });
      await prisma.generationJobOutcome.deleteMany({ where: { userId: listener } });
      await prisma.generationCostRecord.deleteMany({ where: { userId: listener } });
      await prisma.release.deleteMany({ where: { id: { in: ids } } });
      await prisma.artist.deleteMany({ where: { userId: listener } });
      await prisma.user.delete({ where: { id: listener } });
    });

    it('keeps the date of the first 18+ confirmation, and refuses until there is one', async () => {
      const confirmations = new AdultConfirmationService();
      const guard = new AdultConfirmedGuard(confirmations);
      const context = {
        switchToHttp: () => ({ getRequest: () => ({ user: { userId: listener } }) }),
      } as any;

      await expect(guard.canActivate(context)).rejects.toMatchObject({
        response: { code: 'adult_confirmation_required' },
      });
      const first = await confirmations.confirm(listener);
      expect(first).toBeInstanceOf(Date);
      expect(await confirmations.confirm(listener)).toEqual(first);
      await expect(guard.canActivate(context)).resolves.toBe(true);
    });

    it('generates, stays a listener, and keeps the track when an artist profile is set up later', async () => {
      const jobId = `${TEST_PREFIX}listener-job`;
      await prisma.generationJobOutcome.create({
        data: { jobId, userId: listener, status: 'in_flight', attemptCount: 1 },
      });
      const { trackId } = await service.processGenerationJob({ jobId, userId: listener, prompt: 'Rainy night piano' });

      const track = await prisma.track.findUniqueOrThrow({
        where: { id: trackId },
        include: { release: { include: { artist: true } } },
      });
      expect(track.aiDisclosureLevel).toBe('ALL');
      expect(track.release.artist).toMatchObject({ userId: listener, profileType: 'creator', payoutAddress: null });
      expect(await artists.getProfile(listener)).toBeNull();
      expect(await service.listUserGenerations(listener)).toHaveLength(1);
      await expect(service.listTrackVersionsForCaller(trackId, listener)).resolves.toHaveLength(1);
      await expect(
        service.publishGeneration(trackId, { title: 'Rainy night', artist: 'AI (Lyria)' }, listener),
      ).resolves.toMatchObject({ success: true });

      const profile = await artists.createProfile(listener, { displayName: 'Nora' });
      expect(profile).toMatchObject({
        id: track.release.artistId,
        displayName: 'Nora',
        profileType: 'manager',
      });
      expect(await artists.getProfile(listener)).toMatchObject({ id: profile.id });
      await expect(artists.createProfile(listener, { displayName: 'Again' })).rejects.toThrow('already exists');
    });
  });

  describe('processGenerationJob', () => {
    it('calls LyriaClient, stores audio, creates DB records, and emits events', async () => {
      const events: any[] = [];
      eventBus.subscribe('generation.progress', (e: any) => events.push(e));
      eventBus.subscribe('generation.completed', (e: any) => events.push(e));
      eventBus.subscribe('catalog.ai_disclosure_recorded', (e: any) => events.push(e));
      await prisma.generationJobOutcome.create({
        data: { jobId: 'job-1', userId: `${TEST_PREFIX}user`, status: 'in_flight', attemptCount: 1 },
      });

      const jobResult = await service.processGenerationJob({
        jobId: 'job-1',
        userId: `${TEST_PREFIX}user`,
        artistId: `${TEST_PREFIX}artist`,
        prompt: 'Epic orchestral',
        seed: 42,
      });

      expect(mockLyriaClient.generate).toHaveBeenCalled();

      const progressEvents = events.filter(e => e.eventName === 'generation.progress');
      expect(progressEvents.length).toBe(3);

      const completedEvent = events.find(e => e.eventName === 'generation.completed');
      expect(completedEvent).toBeDefined();
      expect(completedEvent.trackId).toBeDefined();
      expect(completedEvent.releaseId).toBeDefined();
      expect(jobResult).toEqual({
        trackId: completedEvent.trackId,
        releaseId: completedEvent.releaseId,
      });

      // Verify real release was created in DB
      const release = await prisma.release.findUnique({ where: { id: completedEvent.releaseId } });
      expect(release).not.toBeNull();
      expect(release?.rightsRoute).toBe('STANDARD_ESCROW');
      expect(release?.rightsSourceType).toBe('ai_generation');
      expect(release?.rightsFlags).toEqual([]);

      const generatedTrack = await prisma.track.findUniqueOrThrow({
        where: { id: completedEvent.trackId },
      });
      expect(generatedTrack).toMatchObject({
        aiDisclosureLevel: 'ALL',
        aiContributionFacets: [],
        aiDisclosureSource: 'resonate_native',
      });
      expect(events).toContainEqual(expect.objectContaining({
        eventName: 'catalog.ai_disclosure_recorded',
        trackId: completedEvent.trackId,
        level: 'ALL',
        source: 'resonate_native',
      }));
      expect(
        await prisma.generationJobOutcome.findUnique({ where: { jobId: 'job-1' } }),
      ).toMatchObject({
        status: 'completed',
        trackId: completedEvent.trackId,
        releaseId: completedEvent.releaseId,
      });

      await expect(service.getStatus('job-1')).resolves.toMatchObject({
        status: 'completed',
        trackId: completedEvent.trackId,
        releaseId: completedEvent.releaseId,
      });

      const masterStem = await prisma.stem.findFirst({
        where: {
          trackId: completedEvent.trackId,
          type: 'master',
        },
        select: {
          data: true,
          storageProvider: true,
        },
      });
      expect(masterStem?.storageProvider).toBe('local');
      expect((masterStem?.data && Buffer.from(masterStem.data).equals(Buffer.from('fake-audio-data')))).toBe(true);

      const rightsRequest = await prisma.releaseRightsUpgradeRequest.findFirst({
        where: {
          releaseId: completedEvent.releaseId,
          requestedByAddress: 'system:ai-generation',
        },
        include: {
          evidenceBundles: {
            include: { evidences: true },
          },
        },
      });
      expect(rightsRequest?.status).toBe('approved_standard_escrow');
      expect(rightsRequest?.evidenceBundles[0]?.submittedByRole).toBe('system');
      expect(rightsRequest?.evidenceBundles[0]?.evidences[0]).toMatchObject({
        kind: 'rights_metadata',
        strength: 'very_high',
        verificationStatus: 'system_generated',
      });
    });

    it('emits generation.failed on LyriaClient error', async () => {
      mockLyriaClient.generate.mockRejectedValueOnce(new Error('Quota exceeded'));

      let failedEvent: any;
      eventBus.subscribe('generation.failed', (e: any) => {
        failedEvent = e;
      });
      await prisma.generationJobOutcome.create({
        data: { jobId: 'job-fail', userId: `${TEST_PREFIX}user`, status: 'in_flight', attemptCount: 1 },
      });

      await expect(
        service.processGenerationJob({
          jobId: 'job-fail',
          userId: `${TEST_PREFIX}user`,
          artistId: `${TEST_PREFIX}artist`,
          prompt: 'Test failure',
        }),
      ).rejects.toThrow('Quota exceeded');

      expect(failedEvent).toBeDefined();
      expect(failedEvent.eventName).toBe('generation.failed');
    });
  });

  describe('publishGeneration', () => {
    it('increments artworkRevision when publishing a replacement AI cover', async () => {
      const release = await prisma.release.create({
        data: {
          artistId: `${TEST_PREFIX}artist`,
          title: 'AI Artwork Revision Draft',
          status: 'ready',
          type: 'ai_generated',
          artworkData: Buffer.from('initial-artwork'),
          artworkMimeType: 'image/png',
          tracks: {
            create: {
              title: 'AI Artwork Revision Draft',
              processingStatus: 'complete',
              generationMetadata: {
                jobId: 'artwork-revision-job',
                provider: 'lyria-3-pro-preview',
                prompt: 'A bright synthwave cover',
                generatedAt: '2026-05-16T00:00:00.000Z',
                synthIdPresent: true,
                durationSeconds: 30,
              },
            },
          },
        },
        include: { tracks: true },
      });
      const image = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      );

      const result = await service.publishGeneration(
        release.tracks[0].id,
        {
          title: 'Published AI Artwork Revision',
          artist: 'AI (Lyria)',
          genre: 'Electronic',
          label: 'Resonate Records',
        } as any,
        `${TEST_PREFIX}user`,
        {
          buffer: image,
          mimetype: 'image/png',
          fieldname: 'artworkBlob',
          originalname: 'cover.png',
          encoding: '7bit',
          size: image.length,
        } as Express.Multer.File,
      );

      expect(result).toMatchObject({
        artworkRevision: 2,
        artworkUrl: `/catalog/releases/${release.id}/artwork/v2`,
      });
      await expect(
        prisma.release.findUnique({ where: { id: release.id }, select: { artworkRevision: true } }),
      ).resolves.toMatchObject({ artworkRevision: 2 });
    });

    it('backfills automated rights provenance for legacy AI-generated releases', async () => {
      const legacyRelease = await prisma.release.create({
        data: {
          artistId: `${TEST_PREFIX}artist`,
          title: 'Legacy AI Draft',
          status: 'ready',
          type: 'ai_generated',
          rightsRoute: 'LIMITED_MONITORING',
          rightsFlags: ['NEEDS_PROOF_OF_CONTROL', 'RESTRICT_MARKETPLACE'],
          tracks: {
            create: {
              title: 'Legacy AI Draft',
              processingStatus: 'complete',
              generationMetadata: {
                jobId: 'legacy-job',
                provider: 'lyria-3-pro-preview',
                prompt: 'Legacy generated track',
                generatedAt: '2026-05-16T00:00:00.000Z',
                synthIdPresent: true,
                durationSeconds: 30,
              },
            },
          },
        },
        include: { tracks: true },
      });

      await service.publishGeneration(
        legacyRelease.tracks[0].id,
        {
          title: 'Published Legacy AI',
          artist: 'AI (Lyria)',
          genre: 'Electronic',
          label: 'Resonate Records',
        } as any,
        `${TEST_PREFIX}user`,
      );

      const release = await prisma.release.findUnique({
        where: { id: legacyRelease.id },
      });
      expect(release?.rightsRoute).toBe('STANDARD_ESCROW');
      expect(release?.rightsSourceType).toBe('ai_generation');
      expect(release?.rightsFlags).toEqual([]);
      const publishedTrack = await prisma.track.findUniqueOrThrow({
        where: { id: legacyRelease.tracks[0].id },
      });
      expect(publishedTrack).toMatchObject({
        aiDisclosureLevel: 'ALL',
        aiContributionFacets: [],
        aiDisclosureSource: 'resonate_native',
      });

      const rightsRequest = await prisma.releaseRightsUpgradeRequest.findFirst({
        where: {
          releaseId: legacyRelease.id,
          requestedByAddress: 'system:ai-generation',
        },
        include: {
          evidenceBundles: {
            include: { evidences: true },
          },
        },
      });
      expect(rightsRequest?.status).toBe('approved_standard_escrow');
      expect(rightsRequest?.evidenceBundles[0]?.evidences[0]?.verificationStatus).toBe(
        'system_generated',
      );
    });
  });

  describe('getStatus', () => {
    it('returns job status from real BullMQ', async () => {
      // Enqueue a real job first
      const result = await service.createGeneration(
        { prompt: 'Status check track', artistId: `${TEST_PREFIX}artist` },
        `${TEST_PREFIX}user`,
      );

      const status = await service.getStatus(result.jobId);
      // Job is waiting (no worker to process it)
      expect(['waiting', 'delayed', 'active', 'queued']).toContain(status.status);
    });

    it('returns failed status for unknown job', async () => {
      const status = await service.getStatus('nonexistent');
      expect(status.status).toBe('failed');
      expect(status.error).toBe('Job not found');
    });
  });

  describe('listUserGenerations', () => {
    it('returns empty array when user has no artist', async () => {
      const result = await service.listUserGenerations('no-artist-user');
      expect(result).toEqual([]);
    });
  });
});
