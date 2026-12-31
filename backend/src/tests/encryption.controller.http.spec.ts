import request from 'supertest';
import { type INestApplication, Logger } from '@nestjs/common';
import { EncryptionController } from '../modules/encryption/encryption.controller';
import { EncryptionService } from '../modules/encryption/encryption.service';
import { AuthService } from '../modules/auth/auth.service';
import { authToken, createControllerTestApp } from './e2e-helpers';

jest.mock('../modules/encryption/stem-uri-lookup', () => ({
    ...jest.requireActual('../modules/encryption/stem-uri-lookup'),
    lookupStemAtUri: jest.fn(),
}));
import { lookupStemAtUri } from '../modules/encryption/stem-uri-lookup';

/** Metadata as stored when a stem is encrypted, owner and allowed addresses included. */
const STORED_METADATA = JSON.stringify({
    iv: '00'.repeat(16),
    authTag: '11'.repeat(16),
    keyId: 'stem-1',
    ownerAddress: '0xowner',
    allowedAddresses: ['0xowner'],
    version: 1,
});
const storedStem = (extra: Record<string, unknown> = {}) => ({
    id: 'stem-1',
    uri: 'https://storage.googleapis.com/resonate-stems-dev/originals/stem.mp3',
    mimeType: null,
    encryptionMetadata: STORED_METADATA,
    ...extra,
});

const mockEncryptionService = {
    providerName: 'aes',
    decrypt: jest.fn(),
    loadSourceBuffer: jest.fn(),
};
const mockAuthService = {
    isAddressForUser: jest.fn(),
};

describe('EncryptionController (HTTP contract)', () => {
    let app: INestApplication;
    let loggerErrorSpy: jest.SpyInstance;

    beforeAll(async () => {
        app = await createControllerTestApp(EncryptionController, [
            { provide: EncryptionService, useValue: mockEncryptionService },
            { provide: AuthService, useValue: mockAuthService },
        ]);
        loggerErrorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    });

    afterAll(async () => {
        await app.close();
        loggerErrorSpy.mockRestore();
    });

    beforeEach(() => {
        jest.clearAllMocks();
        loggerErrorSpy.mockClear();
        mockAuthService.isAddressForUser.mockResolvedValue(false);
        mockEncryptionService.decrypt.mockResolvedValue(Buffer.from('decrypted'));
        mockEncryptionService.loadSourceBuffer.mockResolvedValue(Buffer.from('audio'));
        (lookupStemAtUri as jest.Mock).mockResolvedValue(storedStem());
    });

    it('POST /encryption/decrypt returns 401 without JWT', async () => {
        await request(app.getHttpServer())
            .post('/encryption/decrypt')
            .send({
                uri: 'https://storage.googleapis.com/resonate-stems-dev/originals/stem.mp3',
                authSig: { address: 'user-1', sig: 'sig', signedMessage: 'message' },
            })
            .expect(401);
        expect(mockEncryptionService.decrypt).not.toHaveBeenCalled();
    });

    it('POST /encryption/download returns 401 without JWT', async () => {
        await request(app.getHttpServer())
            .post('/encryption/download')
            .send({ stemId: 'stem-1', walletAddress: 'user-1' })
            .expect(401);
        expect(mockEncryptionService.decrypt).not.toHaveBeenCalled();
        expect(mockEncryptionService.loadSourceBuffer).not.toHaveBeenCalled();
    });

    it('rejects decrypt authSig identity mismatch before the service boundary', async () => {
        await request(app.getHttpServer())
            .post('/encryption/decrypt')
            .set('Authorization', `Bearer ${authToken('user-1')}`)
            .send({
                uri: 'https://storage.googleapis.com/resonate-stems-dev/originals/stem.mp3',
                authSig: { address: 'attacker', sig: 'sig', signedMessage: 'message' },
            })
            .expect(403);

        expect(mockEncryptionService.decrypt).not.toHaveBeenCalled();
        expect(mockEncryptionService.loadSourceBuffer).not.toHaveBeenCalled();
    });

    it('rejects download wallet identity mismatch before Prisma or storage access', async () => {
        await request(app.getHttpServer())
            .post('/encryption/download')
            .set('Authorization', `Bearer ${authToken('user-1')}`)
            .send({ stemId: 'stem-1', walletAddress: 'attacker' })
            .expect(403);

        expect(mockEncryptionService.decrypt).not.toHaveBeenCalled();
        expect(mockEncryptionService.loadSourceBuffer).not.toHaveBeenCalled();
    });

    it('allows a persisted linked wallet claim and preserves it for decryption', async () => {
        mockAuthService.isAddressForUser.mockResolvedValue(true);
        const authSig = {
            address: '0xLinkedSmartAccount',
            sig: 'sig',
            signedMessage: 'message',
        };
        const decryptedAudio = Buffer.from('decrypted');
        mockEncryptionService.decrypt.mockResolvedValueOnce(decryptedAudio);

        const res = await request(app.getHttpServer())
            .post('/encryption/decrypt')
            .set('Authorization', `Bearer ${authToken('owner-user')}`)
            .send({
                uri: 'https://storage.googleapis.com/resonate-stems-dev/originals/stem.mp3',
                authSig,
            })
            .buffer(true)
            .parse((response, callback) => {
                const chunks: Buffer[] = [];
                response.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
                response.on('end', () => callback(null, Buffer.concat(chunks)));
            })
            .expect(201);

        expect(res.headers['content-type']).toContain('audio/mpeg');
        expect(res.body).toEqual(decryptedAudio);
        expect(mockAuthService.isAddressForUser).toHaveBeenCalledWith(
            'owner-user',
            authSig.address,
        );
        expect(mockEncryptionService.decrypt).toHaveBeenCalledWith(
            storedStem().uri,
            STORED_METADATA,
            [],
            authSig,
        );
    });

    it('decrypts with the stem\'s stored metadata and location, whatever the body carries', async () => {
        mockAuthService.isAddressForUser.mockResolvedValue(true);
        const requestMetadata = JSON.stringify({
            iv: '22'.repeat(16),
            authTag: '33'.repeat(16),
            keyId: 'stem-1',
            ownerAddress: '0xcaller',
            allowedAddresses: ['0xcaller'],
        });

        await request(app.getHttpServer())
            .post('/encryption/decrypt')
            .set('Authorization', `Bearer ${authToken('caller-user')}`)
            .send({
                uri: 'http://localhost:3000/catalog/stems/local.mp3/blob',
                metadata: requestMetadata,
                dataToEncryptHash: requestMetadata,
                accessControlConditions: [{ any: 'condition' }],
                authSig: {
                    address: '0xCaller',
                    sig: '0xabc',
                    signedMessage: 'message',
                    internalKey: 'from-the-body',
                },
            })
            .expect(201);

        expect(lookupStemAtUri).toHaveBeenCalledWith('http://localhost:3000/catalog/stems/local.mp3/blob');
        // Stored location, stored metadata, and a wallet signature only.
        expect(mockEncryptionService.decrypt).toHaveBeenCalledTimes(1);
        expect(mockEncryptionService.decrypt).toHaveBeenCalledWith(
            storedStem().uri,
            STORED_METADATA,
            [],
            { address: '0xCaller', sig: '0xabc', signedMessage: 'message' },
        );
    });

    it('answers 404 and reads nothing when no stem is stored at the location', async () => {
        mockAuthService.isAddressForUser.mockResolvedValue(true);
        (lookupStemAtUri as jest.Mock).mockResolvedValueOnce(null);

        const res = await request(app.getHttpServer())
            .post('/encryption/decrypt')
            .set('Authorization', `Bearer ${authToken('owner-user')}`)
            .send({
                uri: 'https://storage.googleapis.com/resonate-stems-dev/other/object.bin',
                metadata: STORED_METADATA,
                authSig: { address: '0xOwner', sig: 'sig', signedMessage: 'message' },
            })
            .expect(404);

        expect(res.body).toEqual({ error: 'stem_not_found', message: expect.any(String) });
        expect(mockEncryptionService.decrypt).not.toHaveBeenCalled();
        expect(mockEncryptionService.loadSourceBuffer).not.toHaveBeenCalled();
    });

    it.each([
        ['no stored metadata', null],
        ['empty stored metadata', '{}'],
        ['stored metadata of another format', JSON.stringify({ ciphertext: 'x', dataToEncryptHash: 'y' })],
        ['stored metadata that is not JSON', 'not-json'],
    ])('answers 409 and reads nothing for a stem with %s', async (_label, encryptionMetadata) => {
        mockAuthService.isAddressForUser.mockResolvedValue(true);
        (lookupStemAtUri as jest.Mock).mockResolvedValueOnce(storedStem({ encryptionMetadata }));

        const res = await request(app.getHttpServer())
            .post('/encryption/decrypt')
            .set('Authorization', `Bearer ${authToken('owner-user')}`)
            .send({
                uri: storedStem().uri,
                // A body that carries usable metadata changes nothing.
                metadata: STORED_METADATA,
                authSig: { address: '0xOwner', sig: 'sig', signedMessage: 'message' },
            })
            .expect(409);

        expect(res.body).toEqual({ error: 'stem_not_encrypted', message: expect.any(String) });
        expect(mockEncryptionService.decrypt).not.toHaveBeenCalled();
        expect(mockEncryptionService.loadSourceBuffer).not.toHaveBeenCalled();
    });

    it('fails closed when the stem cannot be looked up', async () => {
        mockAuthService.isAddressForUser.mockResolvedValue(true);
        (lookupStemAtUri as jest.Mock).mockRejectedValueOnce(new Error('database unavailable'));

        const res = await request(app.getHttpServer())
            .post('/encryption/decrypt')
            .set('Authorization', `Bearer ${authToken('owner-user')}`)
            .send({
                uri: storedStem().uri,
                metadata: STORED_METADATA,
                authSig: { address: '0xOwner', sig: 'sig', signedMessage: 'message' },
            })
            .expect(500);

        expect(res.body).toEqual({ error: 'decryption_failed', message: 'Decryption failed.' });
        expect(mockEncryptionService.decrypt).not.toHaveBeenCalled();
    });

    it('decrypts an official stem with its stored lossless Content-Type (#1976)', async () => {
        mockAuthService.isAddressForUser.mockResolvedValue(true);
        (lookupStemAtUri as jest.Mock).mockResolvedValueOnce(
            storedStem({
                uri: 'https://storage.googleapis.com/resonate-stems-dev/stems/official.flac',
                mimeType: 'audio/flac',
            }),
        );

        const res = await request(app.getHttpServer())
            .post('/encryption/decrypt')
            .set('Authorization', `Bearer ${authToken('owner-user')}`)
            .send({
                uri: 'https://storage.googleapis.com/resonate-stems-dev/stems/official.flac',
                authSig: { address: '0xOwner', sig: 'sig', signedMessage: 'message' },
            })
            .expect(201);

        expect(lookupStemAtUri).toHaveBeenCalledWith(
            'https://storage.googleapis.com/resonate-stems-dev/stems/official.flac',
        );
        expect(res.headers['content-type']).toContain('audio/flac');
    });

    it('returns an opaque JSON error when decryption fails', async () => {
        mockAuthService.isAddressForUser.mockResolvedValue(true);
        const marker = '<script>alert("decrypt")</script>';
        mockEncryptionService.decrypt.mockRejectedValueOnce(new Error(marker));

        const res = await request(app.getHttpServer())
            .post('/encryption/decrypt')
            .set('Authorization', `Bearer ${authToken('owner-user')}`)
            .send({
                uri: 'https://storage.googleapis.com/resonate-stems-dev/originals/stem.mp3',
                authSig: {
                    address: '0xLinkedSmartAccount',
                    sig: 'sig',
                    signedMessage: 'message',
                },
            })
            .expect(500)
            .expect('Content-Type', /json/);

        expect(res.body).toEqual({
            error: 'decryption_failed',
            message: 'Decryption failed.',
        });
        expect(res.text).not.toContain(marker);
        expect(loggerErrorSpy).toHaveBeenCalledWith(
            'Encryption decrypt operation failed (provider: aes)',
            expect.stringContaining(marker),
        );
    });

    it('returns an opaque JSON error when decryption throws a non-Error value', async () => {
        mockAuthService.isAddressForUser.mockResolvedValue(true);
        const marker = '<img src=x onerror=alert("decrypt")>';
        mockEncryptionService.decrypt.mockRejectedValueOnce(marker);

        const res = await request(app.getHttpServer())
            .post('/encryption/decrypt')
            .set('Authorization', `Bearer ${authToken('owner-user')}`)
            .send({
                uri: 'https://storage.googleapis.com/resonate-stems-dev/originals/stem.mp3',
                authSig: {
                    address: '0xLinkedSmartAccount',
                    sig: 'sig',
                    signedMessage: 'message',
                },
            })
            .expect(500)
            .expect('Content-Type', /json/);

        expect(res.body).toEqual({
            error: 'decryption_failed',
            message: 'Decryption failed.',
        });
        expect(res.text).not.toContain(marker);
        expect(loggerErrorSpy).toHaveBeenCalledWith(
            'Encryption decrypt operation failed (provider: aes)',
            undefined,
        );
    });
});
