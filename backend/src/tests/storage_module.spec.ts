import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { GcsStorageProvider } from '../modules/storage/gcs_storage_provider';
import { LocalStorageProvider } from '../modules/storage/local_storage_provider';
import { StorageModule } from '../modules/storage/storage.module';
import { StorageProvider } from '../modules/storage/storage_provider';

describe('StorageModule', () => {
    const saved = process.env.STORAGE_PROVIDER;

    afterEach(() => {
        if (saved === undefined) delete process.env.STORAGE_PROVIDER;
        else process.env.STORAGE_PROVIDER = saved;
    });

    async function providerFor(value: string | undefined): Promise<StorageProvider> {
        if (value === undefined) delete process.env.STORAGE_PROVIDER;
        else process.env.STORAGE_PROVIDER = value;
        const moduleRef = await Test.createTestingModule({
            imports: [ConfigModule.forRoot({ ignoreEnvFile: true }), StorageModule],
        }).compile();
        return moduleRef.get(StorageProvider);
    }

    it('keeps files on local disk by default', async () => {
        expect(await providerFor(undefined)).toBeInstanceOf(LocalStorageProvider);
    });

    it('uses the bucket when asked', async () => {
        expect(await providerFor('gcs')).toBeInstanceOf(GcsStorageProvider);
    });

    // Storage that could not delete audio was removed. A deployment still
    // asking for it must stop, not write to the instance's disk unnoticed.
    it.each(['ipfs', 'filecoin'])('refuses to start on the removed "%s" storage', async (value) => {
        await expect(providerFor(value)).rejects.toThrow(/no longer supported/);
    });
});
