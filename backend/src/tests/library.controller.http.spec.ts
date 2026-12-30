import { type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { LibraryController } from '../modules/library/library.controller';
import { LibraryService } from '../modules/library/library.service';
import { AlbumLookupService } from '../modules/library/album_lookup.service';
import { PersonalUploadService } from '../modules/library/personal_upload.service';
import { CatalogMatchesService } from '../modules/library/catalog_matches.service';
import { authToken, createControllerTestApp } from './e2e-helpers';

const mockLibraryService = {
  saveTrack: jest.fn().mockResolvedValue({ id: 'local_1' }),
  deleteTrack: jest.fn().mockResolvedValue({ id: 'track-1' }),
  deleteTracks: jest.fn().mockResolvedValue({ count: 2 }),
  clearLocalTracks: jest.fn().mockResolvedValue({ count: 1 }),
};

const mockCatalogMatches = {
  list: jest.fn().mockResolvedValue({ matches: [] }),
  swaps: jest.fn().mockResolvedValue({ swaps: [{ trackId: 'local_1', catalogTrackId: 'trk_1' }] }),
  swap: jest.fn().mockResolvedValue({ swapped: ['local_1'] }),
  restore: jest.fn().mockResolvedValue({ restored: ['local_1'] }),
  decline: jest.fn().mockResolvedValue({ declined: ['local_1'] }),
  annotate: jest.fn(async (_userId: string, rows: unknown[]) => rows),
};

const mockAlbumLookup = {
  search: jest.fn().mockResolvedValue({ matches: [] }),
  details: jest.fn().mockResolvedValue({ id: 'r', year: 2021, genre: null, label: null, sourceUrl: 'u' }),
};

describe('LibraryController (HTTP)', () => {
  let app: INestApplication;
  const token = authToken('user-1');

  beforeAll(async () => {
    app = await createControllerTestApp(LibraryController, [
      { provide: LibraryService, useValue: mockLibraryService },
      { provide: AlbumLookupService, useValue: mockAlbumLookup },
      { provide: CatalogMatchesService, useValue: mockCatalogMatches },
      { provide: PersonalUploadService, useValue: { annotate: jest.fn(async (_userId: string, rows: unknown[]) => rows) } },
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => jest.clearAllMocks());

  describe('playing the artist\'s release in place of a file (#3180)', () => {
    const pairs = [{ trackId: 'local_1', catalogTrackId: 'trk_1' }];
    const post = (path: string, body: unknown, bearer: string | null = token) => {
      const call = request(app.getHttpServer()).post(path);
      return (bearer ? call.set('Authorization', `Bearer ${bearer}`) : call).send(body as object);
    };

    it('lists the swaps in force, not a track called "catalog-swaps"', async () => {
      const res = await request(app.getHttpServer())
        .get('/library/tracks/catalog-swaps')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(res.body).toEqual({ swaps: pairs });
      expect(mockCatalogMatches.swaps).toHaveBeenCalledWith('user-1');
    });

    it('swaps, takes back and declines for the signed-in listener only', async () => {
      expect((await post('/library/tracks/catalog-swaps', { pairs }).expect(200)).body).toEqual({ swapped: ['local_1'] });
      expect(mockCatalogMatches.swap).toHaveBeenCalledWith('user-1', pairs);
      expect((await post('/library/tracks/catalog-swaps/restore', { trackIds: ['local_1'] }).expect(200)).body)
        .toEqual({ restored: ['local_1'] });
      expect(mockCatalogMatches.restore).toHaveBeenCalledWith('user-1', ['local_1']);
      expect((await post('/library/tracks/catalog-matches/decline', { pairs }).expect(200)).body).toEqual({ declined: ['local_1'] });
      expect(mockCatalogMatches.decline).toHaveBeenCalledWith('user-1', pairs);
    });

    it('needs a session', async () => {
      await request(app.getHttpServer()).get('/library/tracks/catalog-swaps').expect(401);
      await post('/library/tracks/catalog-swaps', { pairs }, null).expect(401);
      await post('/library/tracks/catalog-swaps/restore', { trackIds: ['local_1'] }, null).expect(401);
      await post('/library/tracks/catalog-matches/decline', { pairs }, null).expect(401);
      expect(mockCatalogMatches.swap).not.toHaveBeenCalled();
    });

    it('refuses a body that is not a list of pairs, or is too long', async () => {
      const tooMany = Array.from({ length: 1001 }, (_unused, index) => ({ trackId: `local_${index}`, catalogTrackId: 'trk_1' }));
      for (const path of ['/library/tracks/catalog-swaps', '/library/tracks/catalog-matches/decline']) {
        await post(path, {}).expect(400);
        await post(path, { pairs: 'local_1' }).expect(400);
        await post(path, { pairs: [{ trackId: 'local_1' }] }).expect(400);
        await post(path, { pairs: [{ trackId: 1, catalogTrackId: 'trk_1' }] }).expect(400);
        await post(path, { pairs: [{ trackId: 'x'.repeat(201), catalogTrackId: 'trk_1' }] }).expect(400);
        await post(path, { pairs: tooMany }).expect(400);
      }
      await post('/library/tracks/catalog-swaps/restore', {}).expect(400);
      await post('/library/tracks/catalog-swaps/restore', { trackIds: [1] }).expect(400);
      await post('/library/tracks/catalog-swaps/restore', { trackIds: tooMany.map((pair) => pair.trackId) }).expect(400);
      expect(mockCatalogMatches.swap).not.toHaveBeenCalled();
      expect(mockCatalogMatches.restore).not.toHaveBeenCalled();
      expect(mockCatalogMatches.decline).not.toHaveBeenCalled();
    });
  });

  it('routes DELETE /library/tracks/batch to the batch handler', async () => {
    const res = await request(app.getHttpServer())
      .delete('/library/tracks/batch')
      .set('Authorization', `Bearer ${token}`)
      .send({ ids: ['track-1', 'track-2'] })
      .expect(200);

    expect(res.body).toEqual({ count: 2 });
    expect(mockLibraryService.deleteTracks).toHaveBeenCalledWith('user-1', ['track-1', 'track-2']);
    expect(mockLibraryService.deleteTrack).not.toHaveBeenCalled();
  });

  it('routes DELETE /library/tracks/local to the local-clear handler', async () => {
    const res = await request(app.getHttpServer())
      .delete('/library/tracks/local')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body).toEqual({ count: 1 });
    expect(mockLibraryService.clearLocalTracks).toHaveBeenCalledWith('user-1');
    expect(mockLibraryService.deleteTrack).not.toHaveBeenCalled();
  });

  it('requires a known source on POST /library/tracks (#2505)', async () => {
    await request(app.getHttpServer())
      .post('/library/tracks')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'No source' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/library/tracks')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Odd source', source: 'release' })
      .expect(400);
    expect(mockLibraryService.saveTrack).not.toHaveBeenCalled();

    await request(app.getHttpServer())
      .post('/library/tracks')
      .set('Authorization', `Bearer ${token}`)
      .send({ id: 'local_1', title: 'Song', source: 'local' })
      .expect(201);
    expect(mockLibraryService.saveTrack).toHaveBeenCalledWith('user-1', expect.objectContaining({ source: 'local' }));
  });

  it('routes the album lookup with only artist, album and track count (#2538)', async () => {
    await request(app.getHttpServer())
      .get('/library/lookup/releases')
      .query({ artist: 'Furax Barbarossa', album: 'Caravelle', tracks: '15' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(mockAlbumLookup.search).toHaveBeenCalledWith({ artist: 'Furax Barbarossa', album: 'Caravelle', tracks: '15' });

    const id = '0f6c1b7a-1d2e-4f3a-9b8c-7d6e5f4a3b2c';
    await request(app.getHttpServer())
      .get(`/library/lookup/releases/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(mockAlbumLookup.details).toHaveBeenCalledWith(id);
  });

  it('requires a signed-in listener for the album lookup', async () => {
    await request(app.getHttpServer()).get('/library/lookup/releases').query({ album: 'x' }).expect(401);
    expect(mockAlbumLookup.search).not.toHaveBeenCalled();
  });
});
