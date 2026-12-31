/**
 * Stem lookup by location — Integration Test
 *
 * `POST /encryption/decrypt` names a stem by its location and takes everything
 * else from the stem's stored row. This covers the lookup against real
 * Postgres: exact location, a local location sent resolved against an origin,
 * the row that carries encryption metadata, and no match.
 *
 * Run: npm run test:integration -- stem_uri_lookup
 */

import { prisma } from '../db/prisma';
import { isAesEncryptionMetadata, lookupStemAtUri } from '../modules/encryption/stem-uri-lookup';

const TEST_PREFIX = `sul_${Date.now()}_`;
const userId = `${TEST_PREFIX}user`;
const artistId = `${TEST_PREFIX}artist`;
const releaseId = `${TEST_PREFIX}release`;
const trackId = `${TEST_PREFIX}track`;

const REMOTE_URI = `https://storage.googleapis.com/resonate-stems-dev/stems/${TEST_PREFIX}vocals.flac`;
const LOCAL_URI = `/catalog/stems/${TEST_PREFIX}drums.mp3/blob`;
const SHARED_URI = `https://storage.googleapis.com/resonate-stems-dev/stems/${TEST_PREFIX}shared.mp3`;
const METADATA = JSON.stringify({
  iv: '00'.repeat(16),
  authTag: '11'.repeat(16),
  keyId: `${TEST_PREFIX}key`,
  ownerAddress: '0xowner',
  allowedAddresses: ['0xowner'],
  version: 1,
});

describe('lookupStemAtUri (integration)', () => {
  beforeAll(async () => {
    await prisma.user.create({ data: { id: userId, email: `${TEST_PREFIX}@test.resonate` } });
    await prisma.artist.create({
      data: { id: artistId, userId, displayName: 'Lookup Artist', payoutAddress: '0x' + 'a'.repeat(40) },
    });
    await prisma.release.create({
      data: { id: releaseId, title: 'Lookup Release', artistId, status: 'published' },
    });
    await prisma.track.create({ data: { id: trackId, title: 'Lookup Track', releaseId, position: 1 } });
    await prisma.stem.createMany({
      data: [
        {
          id: `${TEST_PREFIX}remote`,
          trackId,
          type: 'vocals',
          uri: REMOTE_URI,
          mimeType: 'audio/flac',
          isEncrypted: true,
          encryptionMetadata: METADATA,
        },
        { id: `${TEST_PREFIX}local`, trackId, type: 'drums', uri: LOCAL_URI, mimeType: 'audio/mpeg' },
        // Two rows at one location: an older plain row and the encrypted one.
        { id: `${TEST_PREFIX}a_plain`, trackId, type: 'bass', uri: SHARED_URI },
        {
          id: `${TEST_PREFIX}b_encrypted`,
          trackId,
          type: 'bass',
          uri: SHARED_URI,
          isEncrypted: true,
          encryptionMetadata: METADATA,
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.stem.deleteMany({ where: { trackId } }).catch(() => {});
    await prisma.track.deleteMany({ where: { releaseId } }).catch(() => {});
    await prisma.release.delete({ where: { id: releaseId } }).catch(() => {});
    await prisma.artist.delete({ where: { id: artistId } }).catch(() => {});
    await prisma.user.delete({ where: { id: userId } }).catch(() => {});
  });

  it('returns the stored row of the stem at an exact location', async () => {
    await expect(lookupStemAtUri(REMOTE_URI)).resolves.toEqual({
      id: `${TEST_PREFIX}remote`,
      uri: REMOTE_URI,
      mimeType: 'audio/flac',
      encryptionMetadata: METADATA,
    });
  });

  it('finds a local stem whose location was sent resolved against an origin', async () => {
    const stem = await lookupStemAtUri(`http://localhost:3000${LOCAL_URI}`);
    expect(stem).toMatchObject({ id: `${TEST_PREFIX}local`, uri: LOCAL_URI, encryptionMetadata: null });
    await expect(lookupStemAtUri(LOCAL_URI)).resolves.toMatchObject({ id: `${TEST_PREFIX}local` });
  });

  it('prefers the row that carries encryption metadata when rows share a location', async () => {
    await expect(lookupStemAtUri(SHARED_URI)).resolves.toMatchObject({
      id: `${TEST_PREFIX}b_encrypted`,
      encryptionMetadata: METADATA,
    });
  });

  it('returns null when no stem is stored there, also for a location that only shares a prefix', async () => {
    await expect(lookupStemAtUri(`${REMOTE_URI}.bak`)).resolves.toBeNull();
    await expect(lookupStemAtUri(`https://storage.googleapis.com/resonate-stems-dev/${TEST_PREFIX}none`)).resolves.toBeNull();
    await expect(lookupStemAtUri('not a url')).resolves.toBeNull();
  });

  it('recognises only the stored AES form as decryptable', () => {
    expect(isAesEncryptionMetadata(METADATA)).toBe(true);
    for (const value of [null, undefined, '', '{}', 'not-json', '"text"', JSON.stringify({ iv: 'x', authTag: 'y' })]) {
      expect(isAesEncryptionMetadata(value)).toBe(false);
    }
  });
});
