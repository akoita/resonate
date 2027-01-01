import { BadRequestException, NotFoundException } from "@nestjs/common";
import { prisma } from "../../db/prisma";
import { bytesToBuffer } from "../../db/bytes";
import { hasReleaseManagementAccess } from "../management/management-access";
import { EncryptionService } from "../encryption/encryption.service";
import { StorageProvider } from "../storage/storage_provider";
import { assertSafeLocalFilename, resolveLocalStorageUri } from "../storage/storage_uri_policy";
import { RELEASE_STATUS_WITHDRAWN } from "./track-availability";
import { isPaidLosslessStem } from "../shared/stem-source";
import { lossyPreviewFor } from "../shared/stem-preview";
import { STREAMABLE_STEM_SELECT } from "./catalog-release-fields";
import type { AudioPayload, AudioRequestOptions, StreamableStemRecord } from "./catalog.types";
import { getMostRestrictiveRoute, isStreamingAllowed } from "./catalog-visibility";

/** Track, stem and preview audio: who may hear it, and where its bytes come from. */
export class CatalogAudio {
  constructor(
    private readonly encryptionService: EncryptionService,
    private readonly storageProvider: StorageProvider,
  ) {}

  private async fetchStemSourceBuffer(uri: string): Promise<Buffer> {
    if (typeof uri !== "string" || !uri.trim()) {
      throw new BadRequestException("Stem has no source URI");
    }

    // All complete source reads go through EncryptionService so provider
    // selection, URI policy, redirects, response limits, and local
    // compatibility handling stay in one boundary.  In particular, do not
    // fall back to a generic fetch after a provider rejection.
    return this.encryptionService.loadSourceBuffer(uri);
  }

  private getLocalStemFilename(stem: { id: string; uri: string }) {
    const trimmedUri = stem.uri.trim();
    if (!trimmedUri.includes("/")) {
      return assertSafeLocalFilename(trimmedUri || stem.id);
    }

    const backendOrigin = `http://localhost:${process.env.PORT || 3000}`;
    return resolveLocalStorageUri(trimmedUri, { backendOrigin }).filename;
  }

  async getTrackStreamForUser(
    releaseId: string,
    trackId: string,
    userId: string,
    options?: { range?: string },
  ) {
    const track = await prisma.track.findUnique({
      where: { id: trackId },
      select: {
        releaseId: true,
        release: {
          select: {
            artist: {
              select: { userId: true },
            },
          },
        },
      },
    });

    if (
      !track ||
      track.releaseId !== releaseId ||
      !(await hasReleaseManagementAccess(userId, releaseId, "catalog_read"))
    ) {
      return null;
    }

    return this.getTrackStream(trackId, { includeRestricted: true, range: options?.range });
  }

  /** The owner's track rendition (#2661), when one exists and they manage the release. */
  async resolveOwnerTrackRendition(
    releaseId: string,
    trackId: string,
    userId: string,
  ): Promise<StreamableStemRecord | null> {
    const track = await prisma.track.findUnique({ where: { id: trackId }, select: { releaseId: true } });
    if (!track || track.releaseId !== releaseId) return null;
    if (!(await hasReleaseManagementAccess(userId, releaseId, "catalog_read"))) return null;
    const stem = await this.resolveTrackStreamStem(trackId, { includeRestricted: true });
    return stem?.streamUri ? stem : null;
  }

  async getTrackStream(trackId: string, options?: AudioRequestOptions) {
    // Find the track's stems, preferring unencrypted playable audio
    const track = await prisma.track.findUnique({
      where: { id: trackId },
      select: {
        rightsRoute: true,
        release: {
          select: {
            rightsRoute: true,
            status: true,
          },
        },
        stems: {
          where: { isCurrent: true },
          select: { id: true, type: true, isEncrypted: true },
          orderBy: { type: 'asc' },
        },
      },
    });

    if (!track || track.stems.length === 0) return null;

    // #1793: a withdrawn release no longer licenses public streaming. The owner
    // path (getTrackStreamForUser) passes includeRestricted so an artist can
    // still listen to their own withdrawn release before deciding to restore it.
    // Purchased stems are NOT served from here — buyers download through
    // StemPurchase authorization, which withdrawal never touches.
    if (
      !options?.includeRestricted &&
      track.release.status === RELEASE_STATUS_WITHDRAWN
    ) {
      return null;
    }

    const effectiveRoute = getMostRestrictiveRoute(
      track.rightsRoute,
      track.release.rightsRoute,
    );
    if (!options?.includeRestricted && !isStreamingAllowed(effectiveRoute)) {
      return null;
    }

    // Priority: original → master → first unencrypted → first stem
    // Without this, alphabetical sort picks 'bass' (encrypted) before 'original'
    const preferredStem =
      track.stems.find(s => s.type === 'original') ||
      track.stems.find(s => s.type === 'master') ||
      track.stems.find(s => !s.isEncrypted) ||
      track.stems[0];

    return this.getStemBlob(preferredStem.id, options);
  }

  /**
   * The stem whose streaming rendition plays for a track (#2661), with the
   * same withdrawal and rights gating as the original stream path. The
   * preference order is unchanged: original, master, first unencrypted.
   */
  async resolveTrackStreamStem(
    trackId: string,
    options?: { includeRestricted?: boolean },
  ): Promise<StreamableStemRecord | null> {
    const track = await prisma.track.findUnique({
      where: { id: trackId },
      select: {
        rightsRoute: true,
        release: { select: { rightsRoute: true, status: true } },
        stems: {
          where: { isCurrent: true },
          select: STREAMABLE_STEM_SELECT,
          orderBy: { type: "asc" },
        },
      },
    });
    if (!track || track.stems.length === 0) return null;
    if (!options?.includeRestricted && track.release.status === RELEASE_STATUS_WITHDRAWN) return null;
    const effectiveRoute = getMostRestrictiveRoute(track.rightsRoute, track.release.rightsRoute);
    if (!options?.includeRestricted && !isStreamingAllowed(effectiveRoute)) return null;
    return (
      track.stems.find((stem) => stem.type === "original") ||
      track.stems.find((stem) => stem.type === "master") ||
      track.stems.find((stem) => !stem.isEncrypted) ||
      track.stems[0]
    );
  }

  /**
   * A stem the public blob and preview routes may play (#2661): current, not
   * withdrawn, streaming allowed. Callers serve its rendition only.
   */
  async resolvePublicStreamStem(stemId: string): Promise<StreamableStemRecord | null> {
    const stem = await prisma.stem.findUnique({
      where: { id: stemId },
      select: {
        ...STREAMABLE_STEM_SELECT,
        isCurrent: true,
        track: {
          select: {
            rightsRoute: true,
            release: { select: { rightsRoute: true, status: true } },
          },
        },
      },
    });
    if (!stem || !stem.isCurrent) return null;
    if (stem.track.release.status === RELEASE_STATUS_WITHDRAWN) return null;
    const effectiveRoute = getMostRestrictiveRoute(stem.track.rightsRoute, stem.track.release.rightsRoute);
    if (!isStreamingAllowed(effectiveRoute)) return null;
    const { isCurrent: _current, track: _track, ...streamable } = stem;
    return streamable;
  }

  async getStemBlob(stemId: string, options?: AudioRequestOptions): Promise<AudioPayload | null> {
    // Try finding by exact ID first
    let stem = await prisma.stem.findUnique({
      where: { id: stemId },
      select: {
        id: true,
        isCurrent: true,
        data: true,
        mimeType: true,
        uri: true,
        storageProvider: true,
        isEncrypted: true,
        source: true,
        track: {
          select: {
            rightsRoute: true,
            release: {
              select: {
                rightsRoute: true,
                status: true,
              },
            },
          },
        },
      },
    });

    // Fallback: if stemId looks like a filename (e.g. from a mockup URI), try searching by URI
    if (!stem) {
      stem = await prisma.stem.findFirst({
        // The filename lookup exists for local development URIs only
        // (`/catalog/stems/<file>/blob`); it must never match a cloud object.
        where: {
          uri: { contains: stemId },
          ...(options?.includeRestricted ? {} : { storageProvider: "local" }),
        },
        select: {
          id: true,
          isCurrent: true,
          data: true,
          mimeType: true,
          uri: true,
          storageProvider: true,
          isEncrypted: true,
          source: true,
          track: {
            select: {
              rightsRoute: true,
              release: {
                select: {
                  rightsRoute: true,
                  status: true,
                },
              },
            },
          },
        },
      });
    }

    if (!stem) return null;

    // #2661: the public route never returns an archive file from cloud storage.
    // Listeners receive the streaming rendition instead (StreamRenditionService);
    // only encrypted rows (ciphertext) and local development rows pass here.
    if (!options?.includeRestricted && stem.storageProvider !== "local" && !stem.isEncrypted) return null;

    // #1976: an official stem is a lossless file buyers pay for. This route is
    // unauthenticated, so it never serves one; buyers download through
    // `POST /encryption/download`, and internal callers pass `includeRestricted`.
    if (!options?.includeRestricted && isPaidLosslessStem(stem)) return null;

    // Replaced and pending stems are retained for audit and existing entitlements,
    // but the unauthenticated blob route must only serve the active revision.
    if (!options?.includeRestricted && !stem.isCurrent) return null;

    // #1793: the public side door. This route is unauthenticated and serves the
    // full stem, so a withdrawal that only gated `getTrackStream` would be one
    // anyone could step around with a URL. Gated behind `includeRestricted`
    // exactly like the rights check below, which is what keeps every internal
    // caller working — ingestion, stem quality and the artist's own playback
    // all pass that flag, and only the public controller route does not.
    //
    // This does not touch a buyer: purchased audio is served by
    // `EncryptionService` against a `StemPurchase` row and never comes through
    // here.
    if (!options?.includeRestricted && stem.track.release.status === "withdrawn") {
      return null;
    }

    const effectiveRoute = getMostRestrictiveRoute(
      stem.track.rightsRoute,
      stem.track.release.rightsRoute,
    );
    if (!options?.includeRestricted && !isStreamingAllowed(effectiveRoute)) {
      return null;
    }

    // 1. Data is stored in DB
    if (stem.data) {
      return { data: bytesToBuffer(stem.data), mimeType: stem.mimeType || "audio/mpeg" };
    }

    // 2. Local storage provider - try to read from disk
    if (stem.storageProvider === "local") {
      try {
        const { join } = await import("path");
        const { existsSync, readFileSync } = await import("fs");

        const filename = this.getLocalStemFilename(stem);
        const uploadDir = join(process.cwd(), "uploads", "stems");
        // DB-derived filename — containment (sweep from #1189 review).
        const { resolveContainedPath } = await import("../storage/path_containment");
        const absolutePath = resolveContainedPath(uploadDir, filename);

        if (absolutePath && existsSync(absolutePath)) {
          console.log(`[Catalog] Serving stem ${stem.id} from disk: ${absolutePath}`);
          return {
            data: readFileSync(absolutePath),
            mimeType: stem.mimeType || "audio/mpeg"
          };
        }
      } catch (err) {
        console.error(`[Catalog] Failed to read stem ${stem.id} from disk:`, err);
      }

      // A local catalog URI points back to this handler. Once its contained
      // disk lookup misses, fetching the URI would recursively call this same
      // route rather than discover another source.
      return null;
    }

    // 3. Provider-aware range reads remain available for callers that request
    // a byte range.  Full reads below use EncryptionService so a range
    // failure can never turn into an arbitrary network fetch.
    if (stem.uri && stem.storageProvider && stem.storageProvider !== "local") {
      if (options?.range) {
        try {
          const rangedData = await this.storageProvider.downloadRange(stem.uri, options.range);
          if (rangedData) {
            return {
              data: rangedData.data,
              mimeType: stem.mimeType || rangedData.mimeType || "audio/mpeg",
              range: {
                start: rangedData.start,
                end: rangedData.end,
                total: rangedData.total,
              },
            };
          }
        } catch (err) {
          console.error(`[Catalog] Failed to fetch range for stem ${stem.id} via storage provider:`, err);
        }
      }
    }

    // 4. Complete reads use the contained source loader.  Operational
    // failures retain the existing null result expected by catalog callers;
    // there is deliberately no generic HTTP fallback here.
    if (stem.uri) {
      try {
        console.log(`[Catalog] Fetching stem ${stem.id} through contained source loader: ${stem.uri}`);
        const fetchedData = await this.encryptionService.loadSourceBuffer(stem.uri);
        if (fetchedData) {
          return { data: fetchedData, mimeType: stem.mimeType || "audio/mpeg" };
        }
      } catch (err) {
        console.error(`[Catalog] Failed to load stem ${stem.id} through source loader:`, err);
      }
    }

    return null;
  }

  /**
   * The archive audio of a stem, decrypted when needed, for internal work only
   * (the streaming rendition transcode, #2661). Never send it to a listener.
   */
  async loadStemArchiveAudio(stemId: string): Promise<{ data: Buffer; mimeType: string } | null> {
    const stem = await prisma.stem.findUnique({
      where: { id: stemId },
      select: { uri: true, encryptionMetadata: true, data: true, mimeType: true },
    });
    if (!stem) return null;
    if (stem.encryptionMetadata) return this.loadStemPreviewAudio(stem);
    const blob = await this.getStemBlob(stemId, { includeRestricted: true });
    if (!blob) return null;
    return { data: Buffer.from(blob.data), mimeType: blob.mimeType || "audio/mpeg" };
  }

  async getStemPreview(stemId: string, _options?: { range?: string }) {
    const stem = await prisma.stem.findUnique({
      where: { id: stemId },
      select: {
        id: true,
        isCurrent: true,
        uri: true,
        encryptionMetadata: true,
        data: true,
        mimeType: true,
        source: true,
        track: {
          select: {
            rightsRoute: true,
            release: {
              select: {
                rightsRoute: true,
              },
            },
          },
        },
      },
    });

    if (!stem || !stem.isCurrent) throw new NotFoundException("Stem not found");
    if (
      !isStreamingAllowed(
        getMostRestrictiveRoute(
          stem.track.rightsRoute,
          stem.track.release.rightsRoute,
        ),
      )
    ) {
      throw new NotFoundException("Stem not found");
    }

    if (!stem.uri && !stem.data) throw new BadRequestException("Stem has no source URI or data");

    const load = () => this.loadStemPreviewAudio(stem);
    // #1976: an official stem is a lossless file buyers pay for; the public route
    // sends only a lossy MP3 transcode of it, bounded and cached (stem-preview.ts).
    // A separated stem kept as FLAC follows the same rule, but waits its turn: a
    // page that mixes the stems of a new track asks for all six at once.
    if (isPaidLosslessStem(stem)) {
      return lossyPreviewFor(stem.id, load, { queue: stem.source === "separated" });
    }
    return load();
  }

  private async loadStemPreviewAudio(stem: {
    uri: string | null;
    encryptionMetadata: string | null;
    data: Uint8Array | Buffer | null;
    mimeType: string | null;
  }): Promise<{ data: Buffer; mimeType: string }> {
    // Handle encrypted content
    // We prioritize this over stem.data because stem.data might contain the encrypted blob
    if (stem.encryptionMetadata) {
      // Use internal service credential (SBPR-004) for backend-initiated decryption.
      // The AES provider's verifyAccess() recognizes the sentinel zero-address + internalKey
      // combo and grants access without requiring a user wallet signature.
      const internalAuthSig = {
        address: "0x0000000000000000000000000000000000000000",
        sig: "preview-authorized",
        signedMessage: "Marketplace preview authorization",
        internalKey: process.env.INTERNAL_SERVICE_KEY,
      };

      const decryptedBuffer = await this.encryptionService.decrypt(
        stem.uri!,
        stem.encryptionMetadata,
        [], // No specific access conditions for public preview if we want to bypass Lit checks on backend
        internalAuthSig,
      );

      return { data: decryptedBuffer, mimeType: stem.mimeType || "audio/mpeg" };
    }

    if (stem.data) {
      return { data: Buffer.isBuffer(stem.data) ? stem.data : Buffer.from(stem.data), mimeType: stem.mimeType || "audio/mpeg" };
    }

    // Unencrypted external content
    const buffer = await this.fetchStemSourceBuffer(stem.uri!);

    return { data: buffer, mimeType: stem.mimeType || "audio/mpeg" };
  }
}
