/**
 * RemixController — HTTP Contract Test
 *
 * Tests the HTTP contract:
 *   - Guard enforcement (401 on all remix routes)
 *   - Routing for eligibility, project CRUD, and legacy endpoints
 *   - Identity comes from the JWT, not the request body
 *   - HTTP status codes including policy/ownership errors
 */

import request from 'supertest';
import {
  ConflictException,
  ForbiddenException,
  type INestApplication,
  NotFoundException,
} from '@nestjs/common';
import { RemixController } from '../modules/remix/remix.controller';
import { RemixService } from '../modules/remix/remix.service';
import { RemixEligibilityService } from '../modules/remix/remix-eligibility.service';
import { RemixProjectService } from '../modules/remix/remix-project.service';
import { RemixGenerationProviderError } from '../modules/remix/remix-generation.provider';
import { RemixWorkerPrewarmService } from '../modules/remix/remix-worker-prewarm.service';
import { RemixApprovalService } from '../modules/remix/remix-approval.service';
import { createControllerTestApp, authToken } from './e2e-helpers';

const mockRemixService = {
  createRemix: jest.fn().mockReturnValue({ remixId: 'rmx-1', status: 'submitted' }),
  getRemix: jest.fn().mockReturnValue({ remixId: 'rmx-1' }),
};

const mockEligibilityService = {
  checkEligibility: jest.fn().mockResolvedValue({
    allowed: true,
    requiredLicense: null,
    allowedActions: ['private_draft', 'publish_resonate'],
    reasons: [],
    policyVersion: 'test.v1',
    source: { trackId: 'track-1', rightsRoute: 'STANDARD_ESCROW', contentStatus: 'clean' },
    stems: [],
  }),
  checkSourcesEligibility: jest.fn().mockResolvedValue({
    allowed: true,
    requiredLicense: null,
    allowedActions: ['private_draft'],
    reasons: [],
    policyVersion: 'test.v1',
    source: { trackId: 'track-1', rightsRoute: 'STANDARD_ESCROW', contentStatus: 'clean' },
    stems: [],
  }),
};

const mockProjectService = {
  listMashupCandidates: jest.fn().mockResolvedValue({ items: [] }),
  createProject: jest.fn().mockResolvedValue({ id: 'proj-1', status: 'draft' }),
  getProject: jest.fn().mockResolvedValue({ id: 'proj-1' }),
  listProjects: jest.fn().mockResolvedValue([]),
  updateProject: jest.fn().mockResolvedValue({ id: 'proj-1', title: 'Renamed' }),
  generateDraft: jest
    .fn()
    .mockResolvedValue({ id: 'proj-1', generationJobId: 'rmxgen_proj-1' }),
  getDraftAudio: jest
    .fn()
    .mockResolvedValue({ data: Buffer.from('draft-audio'), mimeType: 'audio/mpeg' }),
  deleteDraftVersion: jest.fn().mockResolvedValue({
    id: 'proj-1',
    generationMetadata: { previousDrafts: [] },
    availableStems: [],
  }),
  exportDraft: jest.fn().mockResolvedValue({
    data: Buffer.from('export-audio'),
    mimeType: 'audio/mpeg',
    filename: 'my-remix.mp3',
  }),
  generatePartTakes: jest.fn().mockResolvedValue({
    batchId: 'batch-1',
    quoteCents: 30,
    perTakeCents: 10,
    takes: [{ id: 'take-1', status: 'pending' }],
  }),
  getPartTakeAudio: jest
    .fn()
    .mockResolvedValue({ data: Buffer.from('fLaC-take-audio'), mimeType: 'audio/flac' }),
  deletePartTake: jest.fn().mockResolvedValue({ id: 'proj-1', partTakes: [] }),
  publishProject: jest.fn().mockResolvedValue({
    id: 'proj-1',
    status: 'published',
    publishedReleaseId: 'rel-1',
    publishedRelease: { releaseId: 'rel-1', trackId: 'trk-1' },
  }),
};

const mockWorkerPrewarmService = {
  prewarm: jest.fn(),
};

const mockApprovalService = {
  projectState: jest.fn().mockResolvedValue({ requiredArtists: [], current: [], approved: false }),
  requestApproval: jest.fn().mockResolvedValue({ requiredArtists: [], current: [], approved: false }),
  listIncoming: jest.fn().mockResolvedValue([]),
  previewAudio: jest.fn().mockResolvedValue({ data: Buffer.from('version-audio'), mimeType: 'audio/mpeg' }),
  decide: jest.fn().mockResolvedValue({ id: 'apr-1', status: 'approved' }),
};

describe('RemixController (e2e)', () => {
  let app: INestApplication;
  const token = authToken('user-1');

  beforeAll(async () => {
    app = await createControllerTestApp(RemixController, [
      { provide: RemixService, useValue: mockRemixService },
      { provide: RemixEligibilityService, useValue: mockEligibilityService },
      { provide: RemixProjectService, useValue: mockProjectService },
      { provide: RemixWorkerPrewarmService, useValue: mockWorkerPrewarmService },
      { provide: RemixApprovalService, useValue: mockApprovalService },
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => jest.clearAllMocks());

  // ----- Guard enforcement -----

  it('GET /remix/eligibility → 401 without JWT', async () => {
    await request(app.getHttpServer()).get('/remix/eligibility?trackId=t1').expect(401);
  });

  it('POST /remix/projects → 401 without JWT', async () => {
    await request(app.getHttpServer()).post('/remix/projects').send({}).expect(401);
  });

  it('GET /remix/projects/:id → 401 without JWT', async () => {
    await request(app.getHttpServer()).get('/remix/projects/proj-1').expect(401);
  });

  it('GET /remix/projects/:id/draft-audio → 401 without JWT', async () => {
    await request(app.getHttpServer())
      .get('/remix/projects/proj-1/draft-audio')
      .expect(401);
  });

  it('PATCH /remix/projects/:id → 401 without JWT', async () => {
    await request(app.getHttpServer()).patch('/remix/projects/proj-1').send({}).expect(401);
  });

  it('POST /remix/create → 401 without JWT', async () => {
    await request(app.getHttpServer()).post('/remix/create').send({}).expect(401);
  });

  // ----- Eligibility -----

  it('GET /remix/eligibility → 200 and passes JWT user + parsed stem ids', async () => {
    const res = await request(app.getHttpServer())
      .get('/remix/eligibility?trackId=track-1&stemIds=s1,%20s2,')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body.allowed).toBe(true);
    expect(mockEligibilityService.checkEligibility).toHaveBeenCalledWith({
      userId: 'user-1',
      trackId: 'track-1',
      stemIds: ['s1', 's2'],
    });
  });

  it('GET /remix/eligibility → checks each source when a second track is given (#2560)', async () => {
    await request(app.getHttpServer())
      .get('/remix/eligibility?trackId=track-1&stemIds=s1,s2&secondaryTrackId=track-2')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(mockEligibilityService.checkSourcesEligibility).toHaveBeenCalledWith({
      userId: 'user-1',
      sourceTrackId: 'track-1',
      secondarySourceTrackId: 'track-2',
      stemIds: ['s1', 's2'],
    });
  });

  it('GET /remix/projects/:id/mashup-candidates → passes the owner and the query (#2560)', async () => {
    await request(app.getHttpServer())
      .get('/remix/projects/proj-1/mashup-candidates?q=low')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(mockProjectService.listMashupCandidates).toHaveBeenCalledWith('user-1', 'proj-1', 'low');
  });

  it('GET /remix/eligibility → 400 without trackId', async () => {
    await request(app.getHttpServer())
      .get('/remix/eligibility')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    expect(mockEligibilityService.checkEligibility).not.toHaveBeenCalled();
  });

  it('GET /remix/eligibility?projectId → checks the caller\'s own project (#2682)', async () => {
    (mockProjectService as any).getProjectEligibility = jest
      .fn()
      .mockResolvedValue({ allowed: true, allowedActions: ['private_draft'] });
    await request(app.getHttpServer())
      .get('/remix/eligibility?projectId=proj-1')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect((mockProjectService as any).getProjectEligibility).toHaveBeenCalledWith('user-1', 'proj-1');
    expect(mockEligibilityService.checkEligibility).not.toHaveBeenCalled();
  });

  // ----- Artist approval (#2682) -----

  it('approval routes → 401 without JWT', async () => {
    await request(app.getHttpServer()).get('/remix/approvals').expect(401);
    await request(app.getHttpServer()).post('/remix/projects/proj-1/approval').send({}).expect(401);
    await request(app.getHttpServer())
      .post('/remix/approvals/apr-1/decision')
      .send({ decision: 'approve' })
      .expect(401);
  });

  it('POST /remix/projects/:id/approval → asks as the JWT user', async () => {
    await request(app.getHttpServer())
      .post('/remix/projects/proj-1/approval')
      .set('Authorization', `Bearer ${token}`)
      .send({ message: 'Hello' })
      .expect(201);
    expect(mockApprovalService.requestApproval).toHaveBeenCalledWith('user-1', 'proj-1', { message: 'Hello' });
  });

  it('POST /remix/projects/:id/approval → 400 for a note over 500 characters', async () => {
    await request(app.getHttpServer())
      .post('/remix/projects/proj-1/approval')
      .set('Authorization', `Bearer ${token}`)
      .send({ message: 'x'.repeat(501) })
      .expect(400);
    expect(mockApprovalService.requestApproval).not.toHaveBeenCalled();
  });

  it('POST /remix/approvals/:id/decision → 200 and 400 for an unknown decision', async () => {
    await request(app.getHttpServer())
      .post('/remix/approvals/apr-1/decision')
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'approve' })
      .expect(200);
    expect(mockApprovalService.decide).toHaveBeenCalledWith('user-1', 'apr-1', { decision: 'approve' });
    await request(app.getHttpServer())
      .post('/remix/approvals/apr-1/decision')
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'maybe' })
      .expect(400);
  });

  it('GET /remix/approvals and the version audio use the JWT user', async () => {
    await request(app.getHttpServer())
      .get('/remix/approvals?status=pending')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(mockApprovalService.listIncoming).toHaveBeenCalledWith('user-1', 'pending');
    const res = await request(app.getHttpServer())
      .get('/remix/approvals/apr-1/audio')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(mockApprovalService.previewAudio).toHaveBeenCalledWith('user-1', 'apr-1');
  });

  // ----- Projects -----

  it('POST /remix/projects → 201 and takes creator from JWT, not body', async () => {
    await request(app.getHttpServer())
      .post('/remix/projects')
      .set('Authorization', `Bearer ${token}`)
      .send({
        userId: 'attacker',
        sourceTrackId: 'track-1',
        stemIds: ['s1'],
        title: 'Draft',
      })
      .expect(201);

    expect(mockProjectService.createProject).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', sourceTrackId: 'track-1' }),
    );
  });

  it('POST /remix/projects → 403 when policy denies', async () => {
    mockProjectService.createProject.mockRejectedValueOnce(
      new ForbiddenException({ message: 'denied', eligibility: { allowed: false } }),
    );
    const res = await request(app.getHttpServer())
      .post('/remix/projects')
      .set('Authorization', `Bearer ${token}`)
      .send({ sourceTrackId: 'track-1', stemIds: ['s1'], title: 'Draft' })
      .expect(403);
    expect(res.body.eligibility).toEqual({ allowed: false });
  });

  it('GET /remix/projects → 200 owner-scoped list', async () => {
    await request(app.getHttpServer())
      .get('/remix/projects')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(mockProjectService.listProjects).toHaveBeenCalledWith('user-1');
  });

  it('GET /remix/projects/:id → 200 with JWT', async () => {
    await request(app.getHttpServer())
      .get('/remix/projects/proj-1')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(mockProjectService.getProject).toHaveBeenCalledWith('user-1', 'proj-1');
    expect(mockWorkerPrewarmService.prewarm).toHaveBeenCalledTimes(1);
  });

  it('GET /remix/projects/:id → 404 for missing projects', async () => {
    mockProjectService.getProject.mockRejectedValueOnce(new NotFoundException());
    await request(app.getHttpServer())
      .get('/remix/projects/missing')
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
  });

  it('GET /remix/projects/:id → 403 for non-owners', async () => {
    mockProjectService.getProject.mockRejectedValueOnce(new ForbiddenException());
    await request(app.getHttpServer())
      .get('/remix/projects/proj-1')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('GET /remix/projects/:id/draft-audio → 200 streams owner draft audio', async () => {
    const res = await request(app.getHttpServer())
      .get('/remix/projects/proj-1/draft-audio')
      .set('Authorization', `Bearer ${token}`)
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        response.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .expect(200);

    expect(mockProjectService.getDraftAudio).toHaveBeenCalledWith(
      'user-1',
      'proj-1',
      undefined,
    );
    expect(res.headers['content-type']).toContain('audio/mpeg');
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.body.toString()).toBe('draft-audio');
  });

  it('GET /remix/projects/:id/draft-audio?jobId= → forwards the version key (#1320)', async () => {
    await request(app.getHttpServer())
      .get('/remix/projects/proj-1/draft-audio?jobId=rmxgen_old')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(mockProjectService.getDraftAudio).toHaveBeenCalledWith(
      'user-1',
      'proj-1',
      'rmxgen_old',
    );
  });

  it('GET /remix/projects/:id/draft-audio → 404 when no draft exists', async () => {
    mockProjectService.getDraftAudio.mockRejectedValueOnce(new NotFoundException());
    await request(app.getHttpServer())
      .get('/remix/projects/proj-1/draft-audio')
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
  });

  it('PATCH /remix/projects/:id → 200 and routes patch to the service', async () => {
    await request(app.getHttpServer())
      .patch('/remix/projects/proj-1')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Renamed' })
      .expect(200);
    expect(mockProjectService.updateProject).toHaveBeenCalledWith('user-1', 'proj-1', {
      title: 'Renamed',
    });
  });

  it('PATCH /remix/projects/:id → passes aiTarget through to the service (#1882)', async () => {
    await request(app.getHttpServer())
      .patch('/remix/projects/proj-1')
      .set('Authorization', `Bearer ${token}`)
      .send({ aiTarget: { kind: 'replace_stem', stemId: 'stem-drums' } })
      .expect(200);
    expect(mockProjectService.updateProject).toHaveBeenLastCalledWith('user-1', 'proj-1', {
      aiTarget: { kind: 'replace_stem', stemId: 'stem-drums' },
    });

    await request(app.getHttpServer())
      .patch('/remix/projects/proj-1')
      .set('Authorization', `Bearer ${token}`)
      .send({ aiTarget: null })
      .expect(200);
    expect(mockProjectService.updateProject).toHaveBeenLastCalledWith('user-1', 'proj-1', {
      aiTarget: null,
    });
  });

  it('PATCH /remix/projects/:id → passes effects through to the service (#1897)', async () => {
    const effects = { master: { speed: 0.85, space: 0.45 } };
    await request(app.getHttpServer())
      .patch('/remix/projects/proj-1')
      .set('Authorization', `Bearer ${token}`)
      .send({ effects })
      .expect(200);
    expect(mockProjectService.updateProject).toHaveBeenLastCalledWith('user-1', 'proj-1', {
      effects,
    });

    await request(app.getHttpServer())
      .patch('/remix/projects/proj-1')
      .set('Authorization', `Bearer ${token}`)
      .send({ effects: null })
      .expect(200);
    expect(mockProjectService.updateProject).toHaveBeenLastCalledWith('user-1', 'proj-1', {
      effects: null,
    });
  });

  // ----- Generation -----

  it('POST /remix/projects/:id/generate → 401 without JWT', async () => {
    await request(app.getHttpServer())
      .post('/remix/projects/proj-1/generate')
      .send({})
      .expect(401);
  });

  it('POST /remix/projects/:id/generate → 201 and routes options to the service', async () => {
    await request(app.getHttpServer())
      .post('/remix/projects/proj-1/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ constraints: { durationSeconds: 60 }, retry: true, force: true })
      .expect(201);
    expect(mockProjectService.generateDraft).toHaveBeenCalledWith('user-1', 'proj-1', {
      constraints: { durationSeconds: 60 },
      retry: true,
      force: true,
    });
  });

  it('POST /remix/projects/:id/generate → passes renderStems and rejects a non-boolean (#2550)', async () => {
    await request(app.getHttpServer())
      .post('/remix/projects/proj-1/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ retry: true, renderStems: true })
      .expect(201);
    expect(mockProjectService.generateDraft).toHaveBeenLastCalledWith('user-1', 'proj-1', {
      constraints: undefined,
      retry: true,
      force: undefined,
      renderStems: true,
    });
    const calls = mockProjectService.generateDraft.mock.calls.length;
    await request(app.getHttpServer())
      .post('/remix/projects/proj-1/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ renderStems: 'yes' })
      .expect(400);
    expect(mockProjectService.generateDraft.mock.calls.length).toBe(calls);
  });

  it('POST /remix/projects/:id/generate → 400 with field problems for out-of-bounds constraints (#1162)', async () => {
    const res = await request(app.getHttpServer())
      .post('/remix/projects/proj-1/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ constraints: { durationSeconds: 45, bpm: 600 } })
      .expect(400);
    expect(res.body.message).toBe('Invalid generation constraints');
    expect(res.body.problems.join(' ')).toContain('durationSeconds');
    expect(res.body.problems.join(' ')).toContain('bpm');
    expect(mockProjectService.generateDraft).not.toHaveBeenCalled();
  });

  it('POST /remix/projects/:id/generate → 503 with the normalized error contract when disabled', async () => {
    mockProjectService.generateDraft.mockRejectedValueOnce(
      new RemixGenerationProviderError(
        'provider_disabled',
        'AI remix generation is not enabled on this environment yet.',
        false,
      ),
    );
    const res = await request(app.getHttpServer())
      .post('/remix/projects/proj-1/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(503);
    expect(res.body).toEqual({
      code: 'provider_disabled',
      message: 'AI remix generation is not enabled on this environment yet.',
      retryable: false,
    });
  });

  it('POST /remix/projects/:id/generate → 422 for provider rejections', async () => {
    mockProjectService.generateDraft.mockRejectedValueOnce(
      new RemixGenerationProviderError('provider_rejected', 'Prompt rejected.', false),
    );
    await request(app.getHttpServer())
      .post('/remix/projects/proj-1/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(422);
  });

  // ----- Publish (#1196) -----

  it('POST /remix/projects/:id/publish → 401 without JWT', async () => {
    await request(app.getHttpServer())
      .post('/remix/projects/proj-1/publish')
      .send({})
      .expect(401);
  });

  it('POST /remix/projects/:id/publish → 201 and takes owner from JWT', async () => {
    const res = await request(app.getHttpServer())
      .post('/remix/projects/proj-1/publish')
      .set('Authorization', `Bearer ${token}`)
      .send({ userId: 'attacker' })
      .expect(201);
    expect(mockProjectService.publishProject).toHaveBeenCalledWith('user-1', 'proj-1');
    expect(res.body.publishedRelease).toEqual({ releaseId: 'rel-1', trackId: 'trk-1' });
  });

  it('POST /remix/projects/:id/publish → 403 with eligibility payload when policy denies', async () => {
    mockProjectService.publishProject.mockRejectedValueOnce(
      new ForbiddenException({ message: 'denied', eligibility: { allowed: false } }),
    );
    const res = await request(app.getHttpServer())
      .post('/remix/projects/proj-1/publish')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(403);
    expect(res.body.eligibility).toEqual({ allowed: false });
  });

  it('POST /remix/projects/:id/publish → 409 with a normalized reason for incomplete drafts', async () => {
    mockProjectService.publishProject.mockRejectedValueOnce(
      new ConflictException({
        code: 'draft_not_completed',
        message: 'Only a completed draft can be published.',
        generationStatus: 'processing',
      }),
    );
    const res = await request(app.getHttpServer())
      .post('/remix/projects/proj-1/publish')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(409);
    expect(res.body.code).toBe('draft_not_completed');
  });

  // ----- Export (#1323) -----

  it('POST /remix/projects/:id/export → 401 without JWT', async () => {
    await request(app.getHttpServer())
      .post('/remix/projects/proj-1/export')
      .send({})
      .expect(401);
  });

  it('POST /remix/projects/:id/export → 200 streams an attachment download from the JWT owner', async () => {
    const res = await request(app.getHttpServer())
      .post('/remix/projects/proj-1/export')
      .set('Authorization', `Bearer ${token}`)
      .send({ userId: 'attacker' })
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        response.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .expect(201);

    expect(mockProjectService.exportDraft).toHaveBeenCalledWith('user-1', 'proj-1', 'draft');
    expect(res.headers['content-type']).toContain('audio/mpeg');
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="my-remix.mp3"',
    );
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.body.toString()).toBe('export-audio');
  });

  it('POST /remix/projects/:id/export → passes the DJ extended variant (#2540)', async () => {
    await request(app.getHttpServer())
      .post('/remix/projects/proj-1/export')
      .set('Authorization', `Bearer ${token}`)
      .send({ variant: 'dj_extended' })
      .expect(201);
    expect(mockProjectService.exportDraft).toHaveBeenLastCalledWith('user-1', 'proj-1', 'dj_extended');
  });

  it('POST /remix/projects/:id/export → 400 for an unknown variant (#2540)', async () => {
    const callsBefore = mockProjectService.exportDraft.mock.calls.length;
    await request(app.getHttpServer())
      .post('/remix/projects/proj-1/export')
      .set('Authorization', `Bearer ${token}`)
      .send({ variant: 'multitrack' })
      .expect(400);
    expect(mockProjectService.exportDraft.mock.calls.length).toBe(callsBefore);
  });

  it('POST /remix/projects/:id/export → streams the stems zip without Content-Length (#2550)', async () => {
    mockProjectService.exportDraft.mockResolvedValueOnce({
      streamed: true,
      mimeType: 'application/zip',
      filename: 'my-remix-Stems.zip',
      async writeTo(write: (chunk: Buffer) => Promise<void>) {
        await write(Buffer.from('PK-part-1;'));
        await write(Buffer.from('part-2'));
      },
    });
    const res = await request(app.getHttpServer())
      .post('/remix/projects/proj-1/export')
      .set('Authorization', `Bearer ${token}`)
      .send({ variant: 'stems' })
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        response.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(mockProjectService.exportDraft).toHaveBeenLastCalledWith('user-1', 'proj-1', 'stems');
    expect(res.headers['content-type']).toContain('application/zip');
    expect(res.headers['content-length']).toBeUndefined();
    expect(res.headers['content-disposition']).toBe('attachment; filename="my-remix-Stems.zip"');
    expect(res.body.toString()).toBe('PK-part-1;part-2');
  });

  it('POST /remix/projects/:id/export → aborts a stems stream that fails midway (#2550)', async () => {
    mockProjectService.exportDraft.mockResolvedValueOnce({
      streamed: true,
      mimeType: 'application/zip',
      filename: 'my-remix-Stems.zip',
      async writeTo(write: (chunk: Buffer) => Promise<void>) {
        await write(Buffer.from('PK-part-1;'));
        throw new Error('storage gone');
      },
    });
    await expect(
      request(app.getHttpServer())
        .post('/remix/projects/proj-1/export')
        .set('Authorization', `Bearer ${token}`)
        .send({ variant: 'stems' }),
    ).rejects.toThrow();
  });

  it('POST /remix/projects/:id/export → 403 with eligibility payload when export is not allowed', async () => {
    mockProjectService.exportDraft.mockRejectedValueOnce(
      new ForbiddenException({
        code: 'export_not_allowed',
        message: 'commercial license required',
        eligibility: { allowed: true, allowedActions: ['private_draft', 'publish_resonate'] },
      }),
    );
    const res = await request(app.getHttpServer())
      .post('/remix/projects/proj-1/export')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(403);
    expect(res.body.code).toBe('export_not_allowed');
  });

  it('POST /remix/projects/:id/export → 409 for an incomplete draft', async () => {
    mockProjectService.exportDraft.mockRejectedValueOnce(
      new ConflictException({
        code: 'draft_not_completed',
        message: 'Only a completed draft can be exported.',
        generationStatus: 'processing',
      }),
    );
    const res = await request(app.getHttpServer())
      .post('/remix/projects/proj-1/export')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(409);
    expect(res.body.code).toBe('draft_not_completed');
  });

  // ----- Delete draft version (#1910) -----

  it('DELETE /remix/projects/:id/drafts/:jobId → 401 without JWT', async () => {
    await request(app.getHttpServer())
      .delete('/remix/projects/proj-1/drafts/rmxgen_old')
      .expect(401);
    expect(mockProjectService.deleteDraftVersion).not.toHaveBeenCalled();
  });

  it('DELETE /remix/projects/:id/drafts/:jobId → 200 routes the JWT owner, never the body', async () => {
    const res = await request(app.getHttpServer())
      .delete('/remix/projects/proj-1/drafts/rmxgen_old')
      .set('Authorization', `Bearer ${token}`)
      .send({ userId: 'attacker' })
      .expect(200);
    expect(mockProjectService.deleteDraftVersion).toHaveBeenCalledWith(
      'user-1',
      'proj-1',
      'rmxgen_old',
    );
    expect(res.body.id).toBe('proj-1');
    expect(res.body.availableStems).toEqual([]);
  });

  it('DELETE /remix/projects/:id/drafts/:jobId → 404 for an unknown or current version', async () => {
    mockProjectService.deleteDraftVersion.mockRejectedValueOnce(
      new NotFoundException({
        code: 'draft_version_not_found',
        message: 'This draft version does not exist.',
      }),
    );
    const res = await request(app.getHttpServer())
      .delete('/remix/projects/proj-1/drafts/rmxgen_nope')
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
    expect(res.body.code).toBe('draft_version_not_found');
  });

  it('DELETE /remix/projects/:id/drafts/:jobId → 403 for non-owners', async () => {
    mockProjectService.deleteDraftVersion.mockRejectedValueOnce(new ForbiddenException());
    await request(app.getHttpServer())
      .delete('/remix/projects/proj-1/drafts/rmxgen_old')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('DELETE /remix/projects/:id/drafts/:jobId → 409 when the project is published', async () => {
    mockProjectService.deleteDraftVersion.mockRejectedValueOnce(
      new ConflictException({ code: 'project_published', message: 'locked' }),
    );
    const res = await request(app.getHttpServer())
      .delete('/remix/projects/proj-1/drafts/rmxgen_old')
      .set('Authorization', `Bearer ${token}`)
      .expect(409);
    expect(res.body.code).toBe('project_published');
  });

  // ----- AI parts (#1901) -----

  it.each([
    ['post', '/remix/projects/proj-1/parts/generate'],
    ['get', '/remix/projects/proj-1/parts/takes/take-1/audio'],
    ['delete', '/remix/projects/proj-1/parts/takes/take-1'],
  ] as const)('%s %s → 401 without JWT', async (method, path) => {
    await request(app.getHttpServer())[method](path).send({}).expect(401);
    expect(mockProjectService.generatePartTakes).not.toHaveBeenCalled();
    expect(mockProjectService.getPartTakeAudio).not.toHaveBeenCalled();
    expect(mockProjectService.deletePartTake).not.toHaveBeenCalled();
  });

  it('POST /remix/projects/:id/parts/generate → 202 with only the documented fields, owner from the JWT', async () => {
    const res = await request(app.getHttpServer())
      .post('/remix/projects/proj-1/parts/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ role: 'bass', bars: 8, style: 'funky', takes: 2, userId: 'attacker', costCents: 0 })
      .expect(202);
    expect(res.body.quoteCents).toBe(30);
    expect(mockProjectService.generatePartTakes).toHaveBeenCalledWith('user-1', 'proj-1', {
      role: 'bass',
      bars: 8,
      style: 'funky',
      takes: 2,
    });
  });

  it.each([
    [{ bars: 4 }],
    [{ role: 'vocals', bars: 4 }],
    [{ role: 'keys', bars: 16 }],
    [{ role: 'keys', bars: 4, takes: 0 }],
    [{ role: 'keys', bars: 4, takes: 5 }],
    [{ role: 'keys', bars: 4, takes: 1.5 }],
    [{ role: 'keys', bars: 4, style: 12 }],
    [{ role: 'keys', bars: 4, style: 'x'.repeat(201) }],
  ])('POST /remix/projects/:id/parts/generate → 400 for %j', async (body) => {
    await request(app.getHttpServer())
      .post('/remix/projects/proj-1/parts/generate')
      .set('Authorization', `Bearer ${token}`)
      .send(body)
      .expect(400);
    expect(mockProjectService.generatePartTakes).not.toHaveBeenCalled();
  });

  it('POST /remix/projects/:id/parts/generate → 503 provider_disabled with the normalized contract', async () => {
    mockProjectService.generatePartTakes.mockRejectedValueOnce(
      new RemixGenerationProviderError('provider_disabled', 'AI remix generation is not enabled on this environment yet.', false),
    );
    const res = await request(app.getHttpServer())
      .post('/remix/projects/proj-1/parts/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ role: 'keys', bars: 4 })
      .expect(503);
    expect(res.body).toMatchObject({ code: 'provider_disabled', retryable: false });
  });

  it('POST /remix/projects/:id/parts/generate → 403 for non-owners', async () => {
    mockProjectService.generatePartTakes.mockRejectedValueOnce(
      new ForbiddenException('You do not have access to this remix project'),
    );
    await request(app.getHttpServer())
      .post('/remix/projects/proj-1/parts/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ role: 'keys', bars: 4 })
      .expect(403);
  });

  it('GET /remix/projects/:id/parts/takes/:takeId/audio → 200 full and 206 ranged FLAC for the JWT owner', async () => {
    const full = await request(app.getHttpServer())
      .get('/remix/projects/proj-1/parts/takes/take-1/audio')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(full.headers['content-type']).toContain('audio/flac');
    expect(full.headers['cache-control']).toBe('private, no-store');
    expect(mockProjectService.getPartTakeAudio).toHaveBeenCalledWith('user-1', 'proj-1', 'take-1');
    const ranged = await request(app.getHttpServer())
      .get('/remix/projects/proj-1/parts/takes/take-1/audio')
      .set('Authorization', `Bearer ${token}`)
      .set('Range', 'bytes=0-3')
      .expect(206);
    expect(ranged.headers['content-range']).toBe('bytes 0-3/15');
  });

  it('DELETE /remix/projects/:id/parts/takes/:takeId → 200 for the JWT owner, 409 take_in_use', async () => {
    await request(app.getHttpServer())
      .delete('/remix/projects/proj-1/parts/takes/take-1')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(mockProjectService.deletePartTake).toHaveBeenCalledWith('user-1', 'proj-1', 'take-1');
    mockProjectService.deletePartTake.mockRejectedValueOnce(
      new ConflictException({ code: 'take_in_use', message: 'in use' }),
    );
    const res = await request(app.getHttpServer())
      .delete('/remix/projects/proj-1/parts/takes/take-1')
      .set('Authorization', `Bearer ${token}`)
      .expect(409);
    expect(res.body.code).toBe('take_in_use');
  });

  // ----- Legacy compatibility -----

  it('POST /remix/create → 201 and ignores body creatorId in favor of JWT', async () => {
    await request(app.getHttpServer())
      .post('/remix/create')
      .set('Authorization', `Bearer ${token}`)
      .send({
        creatorId: 'attacker',
        sourceTrackId: 'track-1',
        stemIds: ['s1'],
        title: 'Legacy',
      })
      .expect(201);

    expect(mockRemixService.createRemix).toHaveBeenCalledWith(
      expect.objectContaining({ creatorId: 'user-1' }),
    );
  });

  it('GET /remix/:remixId → 200 with JWT (legacy read)', async () => {
    await request(app.getHttpServer())
      .get('/remix/rmx-1')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(mockRemixService.getRemix).toHaveBeenCalledWith('rmx-1');
  });

  // ----- Body validation (#1890) -----

  it('rejects wrongly typed project bodies with 400 before the service runs', async () => {
    const auth = { Authorization: `Bearer ${token}` };
    const create = { sourceTrackId: 'trk-1', stemIds: ['stem-1'], title: 'My remix' };

    for (const body of [
      { ...create, title: 42 },
      { ...create, stemIds: 'stem-1' },
      { ...create, stemIds: [1] },
      { ...create, stemIds: [] },
      { ...create, prompt: { text: 'x' } },
    ]) {
      await request(app.getHttpServer()).post('/remix/projects').set(auth).send(body).expect(400);
    }
    for (const body of [
      { title: 7 },
      { prompt: ['x'] },
      { stems: { stemId: 'stem-1' } },
      { stems: [{ stemId: 'stem-1', muted: 'yes' }] },
      { stems: [{ stemId: 'stem-1', role: 3 }] },
      { addStemIds: { a: 1 } },
    ]) {
      await request(app.getHttpServer()).patch('/remix/projects/proj-1').set(auth).send(body).expect(400);
    }
    expect(mockProjectService.createProject).not.toHaveBeenCalled();
    expect(mockProjectService.updateProject).not.toHaveBeenCalled();
  });

  it('passes the recipes the service validates through untouched', async () => {
    const effects = { version: 'remix-fx/v3', anything: true };
    await request(app.getHttpServer())
      .patch('/remix/projects/proj-1')
      .set('Authorization', `Bearer ${token}`)
      .send({ stems: [{ stemId: 'stem-1', gainDb: -3, muted: false, arrangement: { x: 1 } }], effects })
      .expect(200);
    expect(mockProjectService.updateProject).toHaveBeenCalledWith(
      'user-1',
      'proj-1',
      expect.objectContaining({ effects }),
    );
  });
});
