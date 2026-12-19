/**
 * IngestionController — E2E Test
 *
 * Tests the HTTP contract:
 *   - Guard enforcement (401 on protected routes)
 *   - Routing (POST /ingestion/upload, GET /ingestion/status/:trackId)
 *   - HTTP status codes
 */

import request from 'supertest';
import { type INestApplication } from '@nestjs/common';
import { IngestionController } from '../modules/ingestion/ingestion.controller';
import { IngestionService } from '../modules/ingestion/ingestion.service';
import { createControllerTestApp, authToken } from './e2e-helpers';

const mockIngestionService = {
  handleFileUpload: jest.fn().mockResolvedValue({ releaseId: 'rel-1', status: 'queued' }),
  replaceTrackAudio: jest.fn().mockResolvedValue({ releaseId: 'rel-1', trackId: 'trk-1', status: 'processing' }),
  handleProgress: jest.fn().mockResolvedValue({ ok: true }),
  retryRelease: jest.fn().mockResolvedValue({ ok: true }),
  cancelProcessing: jest.fn().mockResolvedValue({ ok: true }),
  getStatus: jest.fn().mockResolvedValue({ status: 'processing' }),
  enqueueUpload: jest.fn().mockResolvedValue({ trackId: 'trk-1', status: 'queued' }),
};

describe('IngestionController (e2e)', () => {
  let app: INestApplication;
  const token = authToken('user-1');
  const originalInternalServiceKey = process.env.INTERNAL_SERVICE_KEY;
  const originalNodeEnv = process.env.NODE_ENV;

  beforeAll(async () => {
    app = await createControllerTestApp(IngestionController, [
      { provide: IngestionService, useValue: mockIngestionService },
    ]);
  });

  afterAll(async () => {
    if (originalInternalServiceKey === undefined) {
      delete process.env.INTERNAL_SERVICE_KEY;
    } else {
      process.env.INTERNAL_SERVICE_KEY = originalInternalServiceKey;
    }
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.INTERNAL_SERVICE_KEY;
    process.env.NODE_ENV = 'test';
  });

  // ----- Guard enforcement -----

  it('POST /ingestion/upload → 401 without JWT', async () => {
    await request(app.getHttpServer())
      .post('/ingestion/upload')
      .expect(401);
  });

  it('POST track audio replacement requires JWT and one file', async () => {
    await request(app.getHttpServer())
      .post('/ingestion/releases/rel-1/tracks/trk-1/audio')
      .attach('file', Buffer.from('audio'), 'song.mp3')
      .expect(401);

    await request(app.getHttpServer())
      .post('/ingestion/releases/rel-1/tracks/trk-1/audio')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    const replacementResponse = await request(app.getHttpServer())
      .post('/ingestion/releases/rel-1/tracks/trk-1/audio')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('audio'), 'song.mp3');
    expect({ status: replacementResponse.status, body: replacementResponse.body }).toEqual({
      status: 201,
      body: { releaseId: 'rel-1', trackId: 'trk-1', status: 'processing' },
    });

    expect(mockIngestionService.replaceTrackAudio).toHaveBeenCalledWith(
      'rel-1', 'trk-1', 'user-1', expect.objectContaining({ originalname: 'song.mp3' }),
    );
  });

  it('POST /ingestion/retry/:releaseId → 401 without JWT', async () => {
    await request(app.getHttpServer())
      .post('/ingestion/retry/rel-1')
      .expect(401);
  });

  it('GET /ingestion/status/:trackId → 401 without JWT', async () => {
    await request(app.getHttpServer())
      .get('/ingestion/status/trk-1')
      .expect(401);
  });

  // ----- Routing with auth -----

  it('GET /ingestion/status/:trackId → 200 with JWT', async () => {
    const res = await request(app.getHttpServer())
      .get('/ingestion/status/trk-1')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body.status).toBe('processing');
  });

  it('POST /ingestion/enqueue → 201 with JWT', async () => {
    const res = await request(app.getHttpServer())
      .post('/ingestion/enqueue')
      .set('Authorization', `Bearer ${token}`)
      .send({ artistId: 'art-1', fileUris: ['gs://bucket/track.wav'] })
      .expect(201);

    expect(res.body.trackId).toBeDefined();
  });

  it('POST /ingestion/retry/:releaseId passes JWT userId to service', async () => {
    await request(app.getHttpServer())
      .post('/ingestion/retry/rel-1')
      .set('Authorization', `Bearer ${token}`)
      .expect(201);

    expect(mockIngestionService.retryRelease).toHaveBeenCalledWith('rel-1', 'user-1');
  });

  it('POST /ingestion/cancel/:releaseId passes JWT userId to service', async () => {
    await request(app.getHttpServer())
      .post('/ingestion/cancel/rel-1')
      .set('Authorization', `Bearer ${token}`)
      .expect(201);

    expect(mockIngestionService.cancelProcessing).toHaveBeenCalledWith('rel-1', 'user-1');
  });

  // ----- Public route (progress webhook) -----

  it('POST /ingestion/progress/:releaseId/:trackId → 201 without internal key in non-production', async () => {
    await request(app.getHttpServer())
      .post('/ingestion/progress/rel-1/trk-1')
      .send({ progress: 50 })
      .expect(201);
  });

  it('POST /ingestion/progress rejects a non-numeric progress or a non-string revision with 400 (#1890)', async () => {
    await request(app.getHttpServer()).post('/ingestion/progress/rel-1/trk-1').send({ progress: '50' }).expect(400);
    await request(app.getHttpServer()).post('/ingestion/progress/rel-1/trk-1').send({}).expect(400);
    await request(app.getHttpServer())
      .post('/ingestion/progress/rel-1/trk-1')
      .send({ progress: 50, audioRevision: { not: 'a string' } })
      .expect(400);
  });

  it('POST /ingestion/progress checks the internal key before the body (#1890)', async () => {
    process.env.INTERNAL_SERVICE_KEY = 'worker-secret';
    await request(app.getHttpServer()).post('/ingestion/progress/rel-1/trk-1').send({ progress: 'bad' }).expect(401);
  });

  it('POST /ingestion/progress/:releaseId/:trackId → 401 with missing internal key when configured', async () => {
    process.env.INTERNAL_SERVICE_KEY = 'worker-secret';

    await request(app.getHttpServer())
      .post('/ingestion/progress/rel-1/trk-1')
      .send({ progress: 50 })
      .expect(401);
  });

  it('POST /ingestion/progress/:releaseId/:trackId → 201 with matching internal key', async () => {
    process.env.INTERNAL_SERVICE_KEY = 'worker-secret';

    await request(app.getHttpServer())
      .post('/ingestion/progress/rel-1/trk-1')
      .set('x-internal-service-key', 'worker-secret')
      .send({ progress: 50 })
      .expect(201);
  });

  it('POST /ingestion/progress/:releaseId/:trackId → 500 in production without configured key', async () => {
    delete process.env.INTERNAL_SERVICE_KEY;
    process.env.NODE_ENV = 'production';

    await request(app.getHttpServer())
      .post('/ingestion/progress/rel-1/trk-1')
      .send({ progress: 50 })
      .expect(500);
  });
});
