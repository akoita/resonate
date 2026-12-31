/**
 * PunchlineController — HTTP contract (#1479 featured shelf, #1510 browse)
 *
 * Tests routing and the public (no-auth) contract of GET /punchline/featured,
 * including limit parsing and that it does not shadow sibling routes.
 */

import request from 'supertest';
import { type INestApplication } from '@nestjs/common';
import { PunchlineController } from '../modules/punchline/punchline.controller';
import { PunchlineCollectService } from '../modules/punchline/punchline-collect.service';
import { PunchlineDropService } from '../modules/punchline/punchline-drop.service';
import { PunchlineX402Service } from '../modules/punchline/punchline-x402.service';
import { PunchlineEligibilityService } from '../modules/punchline/punchline-eligibility.service';
import { PunchlineMetricsService } from '../modules/punchline/punchline-metrics.service';
import { PunchlineUnlockService } from '../modules/punchline/punchline-unlock.service';
import { PunchlineClipService } from '../modules/punchline/punchline-clip.service';
import { authToken, createControllerTestApp } from './e2e-helpers';

const mockDropService = {
  listDrops: jest.fn().mockResolvedValue({
    items: [],
    meta: { count: 0, page: 1, limit: 24, totalCount: 0, totalPages: 0, hasNextPage: false },
    facets: { genres: [] },
  }),
  listFeaturedDrops: jest.fn().mockResolvedValue({
    items: [
      {
        id: 'drop-1',
        status: 'published',
        moments: [],
        context: { releaseId: 'rel-1', trackTitle: 'T', releaseTitle: 'R', artistName: 'A', releaseHasArtwork: false },
      },
    ],
    meta: { count: 1, limit: 6 },
  }),
  listPublishedDropsForTrack: jest.fn().mockResolvedValue({ items: [], meta: { count: 0, limit: 24 } }),
  getDropDetail: jest.fn().mockResolvedValue({ id: 'drop-1' }),
  createDraft: jest.fn().mockResolvedValue({ id: 'drop-2' }),
};
const mockClipService = {
  readMomentClip: jest.fn(),
  readUnlockClip: jest.fn(),
};
const mockCollectService = { getClaimStatus: jest.fn() };
const mockMetricsService = { getDropHolders: jest.fn() };
const mockX402Service = {
  collectWithSmartAccount: jest.fn().mockResolvedValue({ status: 'collected' }),
};

describe('PunchlineController featured (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createControllerTestApp(PunchlineController, [
      { provide: PunchlineDropService, useValue: mockDropService },
      { provide: PunchlineCollectService, useValue: mockCollectService },
      { provide: PunchlineX402Service, useValue: mockX402Service },
      { provide: PunchlineEligibilityService, useValue: {} },
      { provide: PunchlineMetricsService, useValue: mockMetricsService },
      { provide: PunchlineUnlockService, useValue: {} },
      { provide: PunchlineClipService, useValue: mockClipService },
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => jest.clearAllMocks());

  it('GET /punchline/featured → 200 without auth (public shelf)', async () => {
    const res = await request(app.getHttpServer())
      .get('/punchline/featured')
      .expect(200);

    expect(mockDropService.listFeaturedDrops).toHaveBeenCalledWith({ limit: undefined });
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].context.releaseId).toBe('rel-1');
  });

  it('GET /punchline/featured?limit=3 → parses the limit', async () => {
    await request(app.getHttpServer())
      .get('/punchline/featured?limit=3')
      .expect(200);
    expect(mockDropService.listFeaturedDrops).toHaveBeenCalledWith({ limit: 3 });
  });

  it('does not shadow GET /punchline/tracks/:trackId/drops', async () => {
    await request(app.getHttpServer())
      .get('/punchline/tracks/trk-1/drops')
      .expect(200);
    expect(mockDropService.listPublishedDropsForTrack).toHaveBeenCalled();
    expect(mockDropService.listFeaturedDrops).not.toHaveBeenCalled();
  });

  it('GET /punchline/drops uses public browse defaults', async () => {
    await request(app.getHttpServer()).get('/punchline/drops').expect(200);

    expect(mockDropService.listDrops).toHaveBeenCalledWith({
      page: 1,
      limit: 24,
      kind: 'all',
      genre: undefined,
      price: 'all',
      availability: 'available',
    });
  });

  it('normalizes and forwards every browse query', async () => {
    await request(app.getHttpServer())
      .get('/punchline/drops?page=2&limit=48&kind=punchline&genre=%20Hip-Hop%20&price=paid&availability=all')
      .expect(200);

    expect(mockDropService.listDrops).toHaveBeenCalledWith({
      page: 2,
      limit: 48,
      kind: 'punchline',
      genre: 'Hip-Hop',
      price: 'paid',
      availability: 'all',
    });
  });

  it('treats a blank trimmed genre as no genre filter', async () => {
    await request(app.getHttpServer()).get('/punchline/drops?genre=%20%20').expect(200);
    expect(mockDropService.listDrops).toHaveBeenCalledWith(
      expect.objectContaining({ genre: undefined }),
    );
  });

  it.each([
    ['page partial integer', 'page=2x'],
    ['page zero', 'page=0'],
    ['page negative', 'page=-1'],
    ['page float', 'page=1.5'],
    ['limit zero', 'limit=0'],
    ['limit too large', 'limit=49'],
    ['unknown kind', 'kind=album'],
    ['unknown price', 'price=cheap'],
    ['unknown availability', 'availability=soon'],
    ['overlong genre', `genre=${'x'.repeat(101)}`],
    ['repeated scalar', 'kind=all&kind=punchline'],
  ])('rejects invalid browse query: %s', async (_label, query) => {
    await request(app.getHttpServer())
      .get(`/punchline/drops?${query}`)
      .expect(400);
    expect(mockDropService.listDrops).not.toHaveBeenCalled();
  });

  it('keeps browse, detail, and create routes separate', async () => {
    await request(app.getHttpServer()).get('/punchline/drops/drop-1').expect(200);
    expect(mockDropService.getDropDetail).toHaveBeenCalledWith('drop-1', undefined);
    expect(mockDropService.listDrops).not.toHaveBeenCalled();

    await request(app.getHttpServer()).post('/punchline/drops').send({}).expect(401);
    expect(mockDropService.listDrops).not.toHaveBeenCalled();
  });

  // ----- Body validation (#1890) -----

  it('rejects non-string drop and smart-account fields with 400', async () => {
    const auth = { Authorization: `Bearer ${authToken('user-1')}` };
    await request(app.getHttpServer()).post('/punchline/drops').set(auth).send({ trackId: 12 }).expect(400);
    await request(app.getHttpServer()).post('/punchline/drops').set(auth).send({ trackId: 't1', title: ['x'] }).expect(400);
    await request(app.getHttpServer())
      .post('/punchline/moments/m1/collect/smart-account')
      .set(auth)
      .send({ txHash: ['0xabc'] })
      .expect(400);
    expect(mockDropService.createDraft).not.toHaveBeenCalled();
    expect(mockX402Service.collectWithSmartAccount).not.toHaveBeenCalled();

    await request(app.getHttpServer()).post('/punchline/drops').set(auth).send({ trackId: 't1', title: null }).expect(201);
    expect(mockDropService.createDraft).toHaveBeenCalledTimes(1);
  });

  it('GET /punchline/moments/:id/claim-status needs a signed-in caller (#3144)', async () => {
    await request(app.getHttpServer()).get('/punchline/moments/m1/claim-status').expect(401);
    expect(mockCollectService.getClaimStatus).not.toHaveBeenCalled();

    const auth = { Authorization: `Bearer ${authToken('user-1')}` };
    mockCollectService.getClaimStatus.mockResolvedValueOnce({
      momentId: 'm1',
      claimRule: 'track_listeners',
      earned: true,
    });
    const res = await request(app.getHttpServer())
      .get('/punchline/moments/m1/claim-status')
      .set(auth)
      .expect(200);
    expect(res.body.earned).toBe(true);
    expect(mockCollectService.getClaimStatus).toHaveBeenCalledWith('user-1', 'm1');
  });

  it('GET /punchline/me/drops/:id/holders needs a signed-in caller (#3146)', async () => {
    await request(app.getHttpServer()).get('/punchline/me/drops/d1/holders').expect(401);
    expect(mockMetricsService.getDropHolders).not.toHaveBeenCalled();

    const auth = { Authorization: `Bearer ${authToken('user-1')}` };
    mockMetricsService.getDropHolders.mockResolvedValueOnce({
      dropId: 'd1',
      collectors: 0,
      completeSets: 0,
      moments: [],
    });
    await request(app.getHttpServer()).get('/punchline/me/drops/d1/holders').set(auth).expect(200);
    expect(mockMetricsService.getDropHolders).toHaveBeenCalledWith('user-1', 'd1');
  });

  // ----- Clip delivery from private storage -----

  it('GET /punchline/moments/:id/clip serves the clip bytes without auth', async () => {
    mockClipService.readMomentClip.mockResolvedValueOnce({ data: Buffer.from('ID3clip'), mimeType: 'audio/mpeg' });
    const res = await request(app.getHttpServer()).get('/punchline/moments/m1/clip').expect(200);
    expect(res.headers['content-type']).toContain('audio/mpeg');
    expect(res.headers['cache-control']).toBe('private, max-age=3600');
    expect(mockClipService.readMomentClip).toHaveBeenCalledWith('m1', undefined);
  });

  it('GET /punchline/moments/:id/clip passes the signed-in caller and answers 404 when refused', async () => {
    mockClipService.readMomentClip.mockResolvedValueOnce(null);
    await request(app.getHttpServer())
      .get('/punchline/moments/m1/clip')
      .set({ Authorization: `Bearer ${authToken('user-1')}` })
      .expect(404);
    expect(mockClipService.readMomentClip).toHaveBeenCalledWith('m1', 'user-1');
  });

  it('GET /punchline/unlocks/:id/clip requires sign-in', async () => {
    await request(app.getHttpServer()).get('/punchline/unlocks/u1/clip').expect(401);
    expect(mockClipService.readUnlockClip).not.toHaveBeenCalled();
  });

  it('GET /punchline/unlocks/:id/clip serves the bonus clip to an allowed caller, 404 otherwise', async () => {
    const auth = { Authorization: `Bearer ${authToken('user-1')}` };
    mockClipService.readUnlockClip.mockResolvedValueOnce({ data: Buffer.from('ID3bonus'), mimeType: 'audio/mpeg' });
    await request(app.getHttpServer()).get('/punchline/unlocks/u1/clip').set(auth).expect(200);
    expect(mockClipService.readUnlockClip).toHaveBeenCalledWith('u1', 'user-1');
    mockClipService.readUnlockClip.mockResolvedValueOnce(null);
    await request(app.getHttpServer()).get('/punchline/unlocks/u2/clip').set(auth).expect(404);
  });
});
