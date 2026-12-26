import { ConfigService } from '@nestjs/config';
import { GcsStorageProvider } from './gcs_storage_provider';
import { LocalStorageProvider } from './local_storage_provider';
import { StorageProvider } from './storage_provider';

/**
 * The storage the `STORAGE_PROVIDER` setting asks for: `gcs`, or local disk
 * by default. One place decides, for the application and for scripts.
 */
export function createStorageProvider(config: ConfigService): StorageProvider {
    const provider = config.get<string>('STORAGE_PROVIDER', 'local');
    if (provider === 'gcs') {
        return new GcsStorageProvider(config);
    }
    if (provider === 'ipfs' || provider === 'filecoin') {
        // Removed: audio stored there could not be deleted. Stop rather than
        // fall back to the instance's disk unnoticed.
        throw new Error(`STORAGE_PROVIDER "${provider}" is no longer supported; use "gcs" or "local".`);
    }
    return new LocalStorageProvider();
}
