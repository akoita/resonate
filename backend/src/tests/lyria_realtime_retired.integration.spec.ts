/**
 * Lyria RealTime Retirement — Integration Test (Testcontainers)
 *
 * Verifies against real Postgres that retired Lyria RealTime session attempts
 * (start, stale-client controls/recording/stop, and reconnects) fail closed
 * without debiting generation credits, creating generation jobs/cost records,
 * or disturbing existing saved Remix Studio drafts.
 */

import { ConfigService } from '@nestjs/config';
import { prisma } from '../db/prisma';
import {
  LYRIA_REALTIME_RETIRED_MESSAGE,
  LYRIA_REALTIME_RETIRED_REASON,
  LyriaRealtimeService,
} from '../modules/generation/lyria_realtime.service';
import { EventBus } from '../modules/shared/event_bus';
import { EventsGateway } from '../modules/shared/events.gateway';

const TEST_PREFIX = `lyria_rt_retired_${Date.now()}_`;

describe('Lyria RealTime retired session compatibility (#2977)', () => {
  const userId = `${TEST_PREFIX}user`;
  const artistId = `${TEST_PREFIX}artist`;
  const releaseId = `${TEST_PREFIX}release`;
  const trackId = `${TEST_PREFIX}track`;
  const draftId = `${TEST_PREFIX}draft`;

  let eventBus: EventBus;
  let lyriaRealtime: LyriaRealtimeService;
  let gateway: EventsGateway;

  beforeAll(async () => {
    await prisma.user.create({
      data: {
        id: userId,
        email: `${TEST_PREFIX}@test.resonate`,
      },
    });
    await prisma.artist.create({
      data: {
        id: artistId,
        userId,
        displayName: 'Retired RT Artist',
        payoutAddress: '0x' + '1'.repeat(40),
      },
    });
    await prisma.release.create({
      data: {
        id: releaseId,
        artistId,
        title: 'Manual Mix Source',
        status: 'ready',
      },
    });
    await prisma.track.create({
      data: {
        id: trackId,
        releaseId,
        title: 'Piano Stem Source',
        processingStatus: 'complete',
      },
    });
    await prisma.generationCreditAccount.create({
      data: {
        userId,
        balanceCents: 500,
      },
    });
    await prisma.generationCreditTransaction.create({
      data: {
        userId,
        type: 'grant',
        amountCents: 500,
        reason: 'starter',
        balanceAfterCents: 500,
      },
    });
    await prisma.remixProject.create({
      data: {
        id: draftId,
        creatorUserId: userId,
        sourceTrackId: trackId,
        title: 'Saved Manual Mix Draft',
        status: 'draft',
        mode: 'stem_mix',
        policyVersion: 'v1',
      },
    });

    eventBus = new EventBus();
    const configService = new ConfigService({ GOOGLE_AI_API_KEY: 'configured-key' });
    lyriaRealtime = new LyriaRealtimeService(configService, eventBus);
    const authService = {
      verifyAccessToken: jest.fn().mockReturnValue({ userId }),
    } as any;
    gateway = new EventsGateway(eventBus, lyriaRealtime, authService);
    gateway.server = {
      emit: jest.fn(),
      to: jest.fn().mockReturnValue({ emit: jest.fn() }),
      sockets: { sockets: new Map() },
    } as any;
  });

  afterAll(async () => {
    gateway?.onModuleDestroy();
    lyriaRealtime?.onModuleDestroy();
    eventBus?.onModuleDestroy();

    await prisma.remixProject.deleteMany({ where: { id: draftId } });
    await prisma.generationCreditTransaction.deleteMany({ where: { userId } });
    await prisma.generationCreditAccount.deleteMany({ where: { userId } });
    await prisma.track.deleteMany({ where: { id: trackId } });
    await prisma.release.deleteMany({ where: { id: releaseId } });
    await prisma.artist.deleteMany({ where: { id: artistId } });
    await prisma.user.deleteMany({ where: { id: userId } });
  });

  function createSocket(id: string) {
    return {
      id,
      connected: true,
      handshake: { auth: { token: 'valid-jwt' } },
      emit: jest.fn(),
      on: jest.fn(),
      join: jest.fn(),
    } as any;
  }

  it('refuses unavailable sessions across start, stale controls, and reconnects without touching credits or drafts', async () => {
    const firstClient = createSocket(`${TEST_PREFIX}sock_1`);
    await gateway.handleRealtimeStart(firstClient, { trackId });
    await gateway.handleRealtimeControl(firstClient, { sessionId: 'rt_stale_1', bpm: 132 });
    await gateway.handleRecordStart(firstClient, { sessionId: 'rt_stale_1' });
    await gateway.handleRecordStop(firstClient, { sessionId: 'rt_stale_1' });
    await gateway.handleRealtimeStop(firstClient, { sessionId: 'rt_stale_1' });

    firstClient.connected = false;
    gateway.handleDisconnect(firstClient);

    const reconnectedClient = createSocket(`${TEST_PREFIX}sock_2`);
    await gateway.handleRealtimeStart(reconnectedClient, { trackId });
    await gateway.handleRealtimeControl(reconnectedClient, { sessionId: 'rt_stale_1', bpm: 140 });

    for (const client of [firstClient, reconnectedClient]) {
      expect(client.emit).not.toHaveBeenCalledWith('realtime:started', expect.anything());
      expect(client.emit).not.toHaveBeenCalledWith('realtime:recorded', expect.anything());
      expect(client.emit).not.toHaveBeenCalledWith('realtime:stopped', expect.anything());
      for (const call of client.emit.mock.calls) {
        expect(call[0]).toBe('realtime:error');
        expect(call[1]).toEqual({
          code: 'REALTIME_UNAVAILABLE',
          reason: LYRIA_REALTIME_RETIRED_REASON,
          retired: true,
          message: LYRIA_REALTIME_RETIRED_MESSAGE,
        });
      }
    }

    const account = await prisma.generationCreditAccount.findUnique({ where: { userId } });
    expect(account?.balanceCents).toBe(500);

    const txns = await prisma.generationCreditTransaction.findMany({ where: { userId } });
    expect(txns).toHaveLength(1);
    expect(txns[0]?.type).toBe('grant');

    const jobOutcomes = await prisma.generationJobOutcome.findMany({ where: { userId } });
    expect(jobOutcomes).toEqual([]);

    const costRecords = await prisma.generationCostRecord.findMany({ where: { userId } });
    expect(costRecords).toEqual([]);

    const draft = await prisma.remixProject.findUnique({ where: { id: draftId } });
    expect(draft).toEqual(expect.objectContaining({
      id: draftId,
      creatorUserId: userId,
      sourceTrackId: trackId,
      title: 'Saved Manual Mix Draft',
      status: 'draft',
      mode: 'stem_mix',
    }));
  });
});
