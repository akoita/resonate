import { Injectable } from '@nestjs/common';
import { readFile } from 'fs/promises';

export interface StorageResult {
    uri: string;
    provider: 'local' | 'ipfs' | 'filecoin' | 'gcs';
    cid?: string;
    metadata?: any;
}

export interface StorageRangeResult {
    data: Buffer;
    start: number;
    end: number;
    total: number;
    mimeType?: string | null;
}

export interface StorageUploadOptions {
    /**
     * Object prefix for providers that organise by prefix (GCS). Defaults to
     * `originals`. Streaming renditions (#2661) go under `renditions`, so the
     * archive and the listener copy can carry different access rules.
     * Listeners' own files go under `personal`, apart from the catalog.
     */
    prefix?: 'originals' | 'renditions' | 'personal';
}

export abstract class StorageProvider {
    /**
     * Whether stored files are out of public reach and can really be deleted.
     * A provider that publishes what it stores must say no: listeners' own
     * files are refused there.
     */
    readonly keepsFilesPrivate: boolean = true;

    abstract upload(data: Buffer, filename: string, mimeType: string, options?: StorageUploadOptions): Promise<StorageResult>;
    abstract download(uri: string): Promise<Buffer | null>;
    abstract delete(uri: string): Promise<void>;

    /** Stores a file from disk. Providers that can stream it override this. */
    async uploadFile(path: string, filename: string, mimeType: string, options?: StorageUploadOptions): Promise<StorageResult> {
        return this.upload(await readFile(path), filename, mimeType, options);
    }

    /**
     * Deletes and says whether the object is gone (already absent counts).
     * `delete` may swallow a storage failure; callers that must try again
     * later, such as the personal upload sweep, use this one.
     */
    async deleteConfirmed(uri: string): Promise<boolean> {
        try {
            await this.delete(uri);
            return true;
        } catch {
            return false;
        }
    }

    async downloadRange(_uri: string, _range: string): Promise<StorageRangeResult | null> {
        return null;
    }

    /**
     * Canonical absolute form of a stored URI that another service (the demucs
     * worker) can fetch on its own. Providers without one omit it and callers
     * keep their own mapping. Throws on a URI the provider rejects. Used by the
     * job-mode audio-feature backfill (#2013).
     */
    resolveFetchUri?(uri: string): string;
}
