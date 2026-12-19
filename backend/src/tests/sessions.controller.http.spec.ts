/**
 * SessionsController — E2E Test
 *
 * Tests the HTTP contract:
 *   - Guard enforcement (401 on all routes)
 *   - Routing with auth
 */

import request from 'supertest';
import { type INestApplication } from '@nestjs/common';
import { SessionsController } from '../modules/sessions/sessions.controller';
import { PlaybackIntentsService } from '../modules/sessions/playback_intents.service';
import { SessionsService } from '../modules/sessions/sessions.service';
import { createControllerTestApp, authToken } from './e2e-helpers';
import { AskDjService } from '../modules/sessions/ask_dj.service';

const mockAskDjService = {
  ask: jest.fn().mockResolvedValue({ intent: 'ask', topics: ['who'], routedBy: 'rules', answer: [], trackId: 't1' }),
};

const mockSessionsService = {
  startSession: jest.fn().mockResolvedValue({ sessionId: 's1' }),
  stopSession: jest.fn().mockResolvedValue({ ok: true }),
  playTrack: jest.fn().mockResolvedValue({ ok: true }),
  agentNext: jest.fn().mockResolvedValue({ trackId: 'trk-1' }),
  steerSession: jest.fn().mockResolvedValue({ status: 'ok', steer: { kinds: ['tempo_down'] } }),
  getPlaylist: jest.fn().mockResolvedValue([{ id: 'trk-1', title: 'Track 1' }]),
};

const mockPlaybackIntentsService = {
  capabilitiesForOwner: jest.fn().mockReturnValue({ ownerUserId: 'user-1', available: false }),
  createCapability: jest.fn().mockReturnValue({ id: 'cap-1' }),
  revokeCapability: jest.fn().mockReturnValue({ status: 'revoked' }),
  registerDevice: jest.fn().mockReturnValue({ deviceId: 'web-1' }),
  resolve: jest.fn().mockResolvedValue({ outcome: 'queued', candidates: [] }),
  requestQueue: jest.fn().mockReturnValue({ outcome: 'queued', commandId: 'cmd-1' }),
  requestPlay: jest.fn().mockReturnValue({ outcome: 'confirmation_required', commandId: 'cmd-2' }),
  requestControl: jest.fn().mockReturnValue({ outcome: 'queued', commandId: 'cmd-3' }),
  confirmCommand: jest.fn().mockReturnValue({ outcome: 'playing', commandId: 'cmd-2' }),
  status: jest.fn().mockReturnValue({ commands: [] }),
};

describe('SessionsController (e2e)', () => {
  let app: INestApplication;
  const token = authToken('user-1');

  beforeAll(async () => {
    app = await createControllerTestApp(SessionsController, [
      { provide: SessionsService, useValue: mockSessionsService },
      { provide: PlaybackIntentsService, useValue: mockPlaybackIntentsService },
      { provide: AskDjService, useValue: mockAskDjService },
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => jest.clearAllMocks());

  // ----- Guard enforcement -----

  it('POST /sessions/start → 401 without JWT', async () => {
    await request(app.getHttpServer())
      .post('/sessions/start')
      .send({ userId: 'u1', budgetCapUsd: 10 })
      .expect(401);
  });

  it('GET /sessions/playlist → 401 without JWT', async () => {
    await request(app.getHttpServer())
      .get('/sessions/playlist')
      .expect(401);
  });

  it('POST /sessions/playback/resolve → 401 without JWT', async () => {
    await request(app.getHttpServer())
      .post('/sessions/playback/resolve')
      .send({ query: 'late night' })
      .expect(401);
  });

  // ----- Routing with auth -----

  it('POST /sessions/start → 201 with JWT', async () => {
    const res = await request(app.getHttpServer())
      .post('/sessions/start')
      .set('Authorization', `Bearer ${token}`)
      .send({ userId: 'u1', budgetCapUsd: 10 })
      .expect(201);

    expect(res.body.sessionId).toBe('s1');
    expect(mockSessionsService.startSession).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1' }),
    );
  });

  it('POST /sessions/agent/next binds private next-pick responses to the JWT owner', async () => {
    await request(app.getHttpServer())
      .post('/sessions/agent/next')
      .set('Authorization', `Bearer ${token}`)
      .send({ userId: 'attacker', sessionId: 'owned-session' })
      .expect(201);

    expect(mockSessionsService.agentNext).toHaveBeenCalledWith({
      userId: 'user-1',
      sessionId: 'owned-session',
    });
  });

  it('POST /sessions/agent/steer requires a JWT and binds the steer to its owner (#2772)', async () => {
    await request(app.getHttpServer())
      .post('/sessions/agent/steer')
      .send({ sessionId: 's1', text: 'slower' })
      .expect(401);

    await request(app.getHttpServer())
      .post('/sessions/agent/steer')
      .set('Authorization', `Bearer ${token}`)
      .send({ userId: 'attacker', sessionId: 's1', text: 'slower', currentTrackId: 't1' })
      .expect(201);
    expect(mockSessionsService.steerSession).toHaveBeenCalledWith({
      sessionId: 's1',
      text: 'slower',
      currentTrackId: 't1',
      steer: undefined,
      userId: 'user-1',
    });
  });

  it('POST /sessions/agent/ask requires a JWT and asks as the token owner (#2773)', async () => {
    await request(app.getHttpServer()).post('/sessions/agent/ask').send({ text: 'who is this?' }).expect(401);
    const res = await request(app.getHttpServer())
      .post('/sessions/agent/ask')
      .set('Authorization', `Bearer ${token}`)
      .send({ userId: 'attacker', text: 'who is this?', sessionId: 's1', currentTrackId: 't1' })
      .expect(201);
    expect(res.body.intent).toBe('ask');
    expect(mockAskDjService.ask).toHaveBeenCalledWith({
      text: 'who is this?',
      sessionId: 's1',
      currentTrackId: 't1',
      userId: 'user-1',
    });
  });

  it('POST /sessions/agent/ask rejects malformed bodies with 400 (#2773)', async () => {
    const post = (body: unknown) =>
      request(app.getHttpServer())
        .post('/sessions/agent/ask')
        .set('Authorization', `Bearer ${token}`)
        .send(body as object);
    await post({}).expect(400);
    await post({ text: '' }).expect(400);
    await post({ text: 'x'.repeat(201) }).expect(400);
    await post({ text: 'who', currentTrackId: 42 }).expect(400);
    await post({ text: 'who', sessionId: 'x'.repeat(101) }).expect(400);
  });

  it('POST /sessions/agent/steer rejects malformed bodies with 400 (#2772)', async () => {
    const post = (body: unknown) =>
      request(app.getHttpServer())
        .post('/sessions/agent/steer')
        .set('Authorization', `Bearer ${token}`)
        .send(body as object);
    await post({ sessionId: 's1' }).expect(400);
    await post({ sessionId: 's1', text: '' }).expect(400);
    await post({ sessionId: 's1', text: 'x'.repeat(201) }).expect(400);
    await post({ sessionId: 's1', text: 'slower', currentTrackId: 42 }).expect(400);
    await post({ sessionId: 's1', text: 'slower', steer: 'slower' }).expect(400);
    await post({ text: 'slower' }).expect(400);
    await request(app.getHttpServer())
      .post('/sessions/agent/next')
      .set('Authorization', `Bearer ${token}`)
      .send({ sessionId: 's1', preferences: { steer: 'slower' } })
      .expect(400);
    expect(mockSessionsService.steerSession).not.toHaveBeenCalled();
    expect(mockSessionsService.agentNext).not.toHaveBeenCalled();
  });

  it('POST /sessions/stop → 201 with JWT', async () => {
    await request(app.getHttpServer())
      .post('/sessions/stop')
      .set('Authorization', `Bearer ${token}`)
      .send({ sessionId: 's1' })
      .expect(201);
  });

  it('GET /sessions/playlist → 200 with JWT', async () => {
    const res = await request(app.getHttpServer())
      .get('/sessions/playlist')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(Array.isArray(res.body)).toBe(true);
  });

  it('POST /sessions/playback/resolve → 201 with JWT', async () => {
    const res = await request(app.getHttpServer())
      .post('/sessions/playback/resolve')
      .set('Authorization', `Bearer ${token}`)
      .send({ query: 'late night', constraints: { maxTracks: 2 } })
      .expect(201);

    expect(res.body.outcome).toBe('queued');
    expect(mockPlaybackIntentsService.resolve).toHaveBeenCalledWith('user-1', expect.objectContaining({
      query: 'late night',
    }));
  });

  it('POST /sessions/playback/play → 201 with explicit confirmation outcome', async () => {
    const res = await request(app.getHttpServer())
      .post('/sessions/playback/play')
      .set('Authorization', `Bearer ${token}`)
      .send({ trackIds: ['track-1'], deviceId: 'web-1' })
      .expect(201);

    expect(res.body.outcome).toBe('confirmation_required');
  });

  // ----- Body validation (#1890) -----

  it('rejects oversized preference lists and strings with 400', async () => {
    const post = (path: string, preferences: unknown) =>
      request(app.getHttpServer())
        .post(path)
        .set('Authorization', `Bearer ${token}`)
        .send(path === '/sessions/start' ? { budgetCapUsd: 10, preferences } : { sessionId: 's1', preferences });
    const tooMany = Array.from({ length: 33 }, (_, i) => `genre ${i}`);
    const tooLong = 'x'.repeat(65);

    for (const path of ['/sessions/start', '/sessions/agent/next']) {
      await post(path, { genres: tooMany }).expect(400);
      await post(path, { genres: [tooLong] }).expect(400);
      await post(path, { artists: tooMany }).expect(400);
      await post(path, { mood: 'x'.repeat(101) }).expect(400);
      await post(path, { sessionIntent: 'x'.repeat(101) }).expect(400);
      await post(path, { source: 'x'.repeat(101) }).expect(400);
    }
  });

  it('rejects wrongly typed session bodies with 400 before the service runs', async () => {
    const post = (path: string, body: unknown) =>
      request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${token}`).send(body as object);

    await post('/sessions/start', { budgetCapUsd: '10' }).expect(400);
    await post('/sessions/start', { budgetCapUsd: -1 }).expect(400);
    await post('/sessions/start', { budgetCapUsd: 10, preferences: { genres: 'jazz' } }).expect(400);
    await post('/sessions/start', { budgetCapUsd: 10, preferences: { allowExplicit: 'yes' } }).expect(400);
    await post('/sessions/stop', { sessionId: 42 }).expect(400);
    await post('/sessions/play', { sessionId: 's1', trackId: 't1', priceUsd: -1 }).expect(400);
    await post('/sessions/agent/next', { sessionId: ['s1'] }).expect(400);
    await post('/sessions/agent/next', { sessionId: 's1', preferences: 'chill' }).expect(400);
    // "Fill with similar sounds" is a boolean (#2316).
    await post('/sessions/agent/next', { sessionId: 's1', preferences: { fillSimilar: 'yes' } }).expect(400);
    await post('/sessions/start', { budgetCapUsd: 10, preferences: { fillSimilar: 1 } }).expect(400);
    // "New artists" is a boolean too (#2249).
    await post('/sessions/agent/next', { sessionId: 's1', preferences: { newArtists: 'yes' } }).expect(400);
    await post('/sessions/start', { budgetCapUsd: 10, preferences: { newArtists: 1 } }).expect(400);
    // Discovery (#2327) takes one of three steps, nothing else.
    for (const discovery of ['wild', 'NEW', '', 1, true, ['new']]) {
      await post('/sessions/agent/next', { sessionId: 's1', preferences: { discovery } }).expect(400);
      await post('/sessions/start', { budgetCapUsd: 10, preferences: { discovery } }).expect(400);
    }
    // "Right now" (#2245) takes one of the eight coarse buckets, never a timezone or a timestamp.
    for (const listeningContext of ['Europe/Paris', 'lunch:weekday', '2026-10-24T18:00:00Z', 7]) {
      await post('/sessions/agent/next', { sessionId: 's1', preferences: { listeningContext } }).expect(400);
      await post('/sessions/start', { budgetCapUsd: 10, preferences: { listeningContext } }).expect(400);
    }

    expect(mockSessionsService.startSession).not.toHaveBeenCalled();
    expect(mockSessionsService.stopSession).not.toHaveBeenCalled();
    expect(mockSessionsService.playTrack).not.toHaveBeenCalled();
    expect(mockSessionsService.agentNext).not.toHaveBeenCalled();
  });

  it('validates the session seed (#2244) before the service runs', async () => {
    const post = (path: string, body: unknown) =>
      request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${token}`).send(body as object);
    const seed = (value: unknown) => ({ budgetCapUsd: 10, preferences: { seed: value } });

    await post('/sessions/start', seed({ kind: 'album', id: 'x', label: 'X' })).expect(400);
    await post('/sessions/start', seed({ kind: 'playlist' })).expect(400);
    await post('/sessions/start', seed({ kind: 'playlist', id: '' })).expect(400);
    await post('/sessions/start', seed({ kind: 'playlist', id: 'p'.repeat(101) })).expect(400);
    await post('/sessions/start', seed({ kind: 'track', id: 42 })).expect(400);
    await post('/sessions/start', seed({ kind: 'track', id: 't1', label: 'l'.repeat(121) })).expect(400);
    await post('/sessions/start', seed('playlist:p1')).expect(400);
    await post('/sessions/agent/next', { sessionId: 's1', preferences: { seed: { kind: 'nope', id: 'x' } } }).expect(400);
    expect(mockSessionsService.startSession).not.toHaveBeenCalled();
    expect(mockSessionsService.agentNext).not.toHaveBeenCalled();

    // A well-formed seed, a removed seed (null) and an absent one all reach the service.
    await post('/sessions/start', seed({ kind: 'playlist', id: 'p1', label: 'Late night' })).expect(201);
    await post('/sessions/agent/next', { sessionId: 's1', preferences: { seed: null } }).expect(201);
    expect(mockSessionsService.startSession).toHaveBeenCalledWith(
      expect.objectContaining({
        preferences: expect.objectContaining({ seed: expect.objectContaining({ kind: 'playlist', id: 'p1' }) }),
      }),
    );
    expect(mockSessionsService.agentNext).toHaveBeenCalledWith(
      expect.objectContaining({ preferences: expect.objectContaining({ seed: null }) }),
    );
  });

  it('accepts well-typed session bodies, including the runtime-validated fields', async () => {
    await request(app.getHttpServer())
      .post('/sessions/agent/next')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sessionId: 's1',
        preferences: { genres: ['Jazz'], allowExplicit: false, myMix: null, request: { genres: ['jazz'] }, listeningContext: 'evening:weekday' },
      })
      .expect(201);
    expect(mockSessionsService.agentNext).toHaveBeenCalledTimes(1);
    expect(mockSessionsService.agentNext).toHaveBeenCalledWith(
      expect.objectContaining({ preferences: expect.objectContaining({ listeningContext: 'evening:weekday' }) }),
    );
  });
});
