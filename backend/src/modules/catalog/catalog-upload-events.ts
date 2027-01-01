import { Prisma } from "@prisma/client";
import { EventBus } from "../shared/event_bus";
import { prisma } from "../../db/prisma";
import { toPrismaBytes } from "../../db/bytes";
import type {
  CatalogTrackStatusEvent,
  IpNftMintedEvent,
  StemsFailedEvent,
  StemsProcessedEvent,
  StemsUploadedEvent,
  ArtistRemixConsentUpdatedEvent,
} from "../../events/event_types";
import { UploadRightsRoutingService } from "../rights/upload-rights-routing.service";
import { AI_DISCLOSURE_VERSION, normalizeAiDisclosureInput } from "./ai-disclosure.policy";
import { SOURCE_STEM_TYPES, normalizeMoodTags, workerStemSourceColumns } from "./catalog-release-fields";
import { syncReleaseArtistCredits } from "./catalog-artist-credits";
import { releaseHasOnlySourceAudio } from "./catalog-release-access";
import { CatalogReleaseRemoval } from "./catalog-release-removal";

/** Keeps the catalog in step with uploads: what each ingestion event writes, and swapping a track's audio. */
export class CatalogUploadEvents {
  constructor(
    private readonly clearCache: () => void,
    private readonly eventBus: EventBus,
    private readonly reconcileRemixSourceHolds: CatalogReleaseRemoval["reconcileRemixSourceHolds"],
    private readonly uploadRightsRoutingService: UploadRightsRoutingService,
  ) {}

  async consolidateAiDemucsDuplicate(releaseId: string) {
    const canonical = await prisma.release.findUnique({
      where: { id: releaseId },
      include: {
        tracks: {
          orderBy: { position: "asc" },
          include: { stems: { where: { isCurrent: true } } },
        },
      },
    });

    if (
      !canonical ||
      canonical.type !== "ai_generated" ||
      !releaseHasOnlySourceAudio(canonical)
    ) {
      return false;
    }

    const duplicate = await prisma.release.findFirst({
      where: {
        id: { not: canonical.id },
        artistId: canonical.artistId,
        title: { equals: canonical.title, mode: "insensitive" },
        status: { in: ["ready", "published"] },
        rightsSourceType: "ai_generated",
        tracks: {
          some: {
            stems: {
              some: {
                isCurrent: true,
                type: { notIn: ["original", "ORIGINAL", "master", "MASTER"] },
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      include: {
        tracks: {
          orderBy: { position: "asc" },
          include: { stems: { where: { isCurrent: true } } },
        },
      },
    });

    if (!duplicate) {
      return false;
    }

    const canonicalTrack = canonical.tracks[0];
    if (!canonicalTrack) {
      return false;
    }

    const separatedStemIds = duplicate.tracks
      .flatMap((track) => track.stems)
      .filter((stem) => !SOURCE_STEM_TYPES.has(stem.type.toLowerCase()))
      .map((stem) => stem.id);

    if (separatedStemIds.length === 0) {
      return false;
    }

    const canonicalRightsUpdate = {
      status: "ready",
      processingError: null,
      rightsRoute: duplicate.rightsRoute ?? canonical.rightsRoute,
      rightsFlags: (duplicate.rightsFlags ?? canonical.rightsFlags ?? undefined) as Prisma.InputJsonValue | undefined,
      rightsReason: duplicate.rightsReason ?? canonical.rightsReason,
      rightsPolicyVersion: duplicate.rightsPolicyVersion ?? canonical.rightsPolicyVersion,
      rightsSourceType: duplicate.rightsSourceType ?? canonical.rightsSourceType ?? "ai_generated",
      rightsEvaluatedAt: duplicate.rightsEvaluatedAt ?? canonical.rightsEvaluatedAt,
    };

    try {
      await prisma.$transaction(async (tx) => {
        await tx.release.update({
          where: { id: canonical.id },
          data: canonicalRightsUpdate,
        });
        await tx.track.update({
          where: { id: canonicalTrack.id },
          data: {
            processingStatus: "complete",
            processingError: null,
            rightsRoute: canonicalRightsUpdate.rightsRoute,
            rightsFlags: canonicalRightsUpdate.rightsFlags,
            rightsReason: canonicalRightsUpdate.rightsReason,
            rightsPolicyVersion: canonicalRightsUpdate.rightsPolicyVersion,
            rightsEvaluatedAt: canonicalRightsUpdate.rightsEvaluatedAt,
          },
        });
        await tx.stem.updateMany({
          where: { id: { in: separatedStemIds } },
          data: { trackId: canonicalTrack.id },
        });
        await tx.stem.deleteMany({
          where: { track: { releaseId: duplicate.id } },
        });
        await tx.track.deleteMany({
          where: { releaseId: duplicate.id },
        });
        await tx.release.delete({
          where: { id: duplicate.id },
        });
      });
    } catch (error) {
      console.warn(
        `[Catalog] Could not delete duplicate release ${duplicate.id}; hiding it after consolidation:`,
        error,
      );
      await prisma.stem.updateMany({
        where: { id: { in: separatedStemIds } },
        data: { trackId: canonicalTrack.id },
      });
      await prisma.track.update({
        where: { id: canonicalTrack.id },
        data: { processingStatus: "complete", processingError: null },
      });
      await prisma.release.update({
        where: { id: canonical.id },
        data: canonicalRightsUpdate,
      });
      await prisma.release.update({
        where: { id: duplicate.id },
        data: {
          status: "duplicate_consolidated",
          processingError: `Consolidated into ${canonical.id}`,
        },
      });
    }

    this.clearCache();
    console.log(`[Catalog] Consolidated duplicate Demucs release ${duplicate.id} into AI release ${canonical.id}`);
    return true;
  }

  async activateAudioReplacement(
    event: StemsProcessedEvent,
  ): Promise<{ applied: boolean; reason?: string }> {
    const audioRevision = event.audioRevision;
    if (!audioRevision) {
      return { applied: false, reason: "audio_revision_required" };
    }

    const tracks = event.tracks ?? [];
    if (tracks.length !== 1) {
      return { applied: false, reason: "replacement_requires_one_track" };
    }
    const trackData = tracks[0];

    const result = await prisma.$transaction(async (tx) => {
      const lockedRelease = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Release" WHERE "id" = ${event.releaseId} FOR UPDATE
      `;
      if (lockedRelease.length === 0) {
        return { applied: false, reason: "release_not_found" };
      }

      const release = await tx.release.findUnique({
        where: { id: event.releaseId },
        select: { status: true },
      });
      if (!release) {
        return { applied: false, reason: "release_not_found" };
      }

      const lockedTrack = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Track" WHERE "id" = ${trackData.id} FOR UPDATE
      `;
      if (lockedTrack.length === 0) {
        return { applied: false, reason: "track_not_found" };
      }

      const track = await tx.track.findUnique({
        where: { id: trackData.id },
        select: {
          releaseId: true,
          pendingAudioRevision: true,
          activeAudioRevision: true,
          pendingAudioFingerprint: true,
          pendingAudioFingerprintHash: true,
          pendingAudioFingerprintDuration: true,
        },
      });
      if (!track) {
        return { applied: false, reason: "track_not_found" };
      }
      if (track.releaseId !== event.releaseId) {
        return { applied: false, reason: "track_release_mismatch" };
      }
      if (track.pendingAudioRevision !== audioRevision) {
        return {
          applied: false,
          reason: track.activeAudioRevision === audioRevision
            ? "duplicate_audio_revision"
            : "stale_audio_revision",
        };
      }

      const failPendingAttempt = async (reason: string) => {
        await tx.track.update({
          where: { id: trackData.id },
          data: {
            pendingAudioRevision: null,
            audioReplacementStatus: "failed",
            audioReplacementError: "The replacement could not be activated. The existing audio remains available.",
            pendingAudioFingerprint: null,
            pendingAudioFingerprintHash: null,
            pendingAudioFingerprintDuration: null,
          },
        });
        return { applied: false, reason };
      };

      if (release.status !== "ready") {
        return failPendingAttempt("Release is no longer ready for audio replacement");
      }
      const mintedStem = await tx.stem.findFirst({
        where: { trackId: trackData.id, isCurrent: true, nftMint: { isNot: null } },
        select: { id: true },
      });
      if (mintedStem) {
        return failPendingAttempt("A current stem was minted while the replacement was processing");
      }

      const incomingStems = trackData.stems ?? [];
      const stemIds = incomingStems.map((stem) => stem.id);
      if (
        incomingStems.some((stem) => !stem.id?.trim() || !stem.type?.trim()) ||
        new Set(stemIds).size !== stemIds.length
      ) {
        return failPendingAttempt("Replacement result contains invalid or duplicate stem IDs");
      }

      const hasOriginal = incomingStems.some(
        (stem) => stem.type.toLowerCase() === "original",
      );
      const hasProcessedStem = incomingStems.some(
        (stem) => !SOURCE_STEM_TYPES.has(stem.type.toLowerCase()),
      );
      if (!hasOriginal || !hasProcessedStem) {
        return failPendingAttempt("Replacement result must contain an original and at least one processed stem");
      }

      const existingStems = await tx.stem.findMany({
        where: { id: { in: stemIds } },
        select: { id: true, trackId: true, audioRevision: true, isCurrent: true },
      });
      for (const stem of existingStems) {
        if (stem.trackId !== trackData.id) {
          return failPendingAttempt(`Replacement stem ${stem.id} belongs to another track`);
        }
        if (stem.audioRevision !== audioRevision || stem.isCurrent) {
          return failPendingAttempt(`Replacement stem ${stem.id} is not staged for this audio revision`);
        }
      }

      const fingerprintFields = [
        track.pendingAudioFingerprint,
        track.pendingAudioFingerprintHash,
        track.pendingAudioFingerprintDuration,
      ];
      const fingerprintHasAnyValue = fingerprintFields.some((value) => value !== null);
      const hasCompleteFingerprint = fingerprintFields.every((value) => value !== null);
      if (fingerprintHasAnyValue && !hasCompleteFingerprint) {
        return failPendingAttempt("Replacement fingerprint is incomplete");
      }
      if (
        hasCompleteFingerprint &&
        (!track.pendingAudioFingerprint?.trim() ||
          !track.pendingAudioFingerprintHash?.trim() ||
          !Number.isFinite(track.pendingAudioFingerprintDuration) ||
          (track.pendingAudioFingerprintDuration ?? 0) <= 0)
      ) {
        return failPendingAttempt("Replacement fingerprint is invalid");
      }

      await tx.stem.updateMany({
        where: { trackId: trackData.id, isCurrent: true },
        data: { isCurrent: false },
      });

      for (const stem of incomingStems) {
        await tx.stem.upsert({
          where: { id: stem.id, trackId: trackData.id },
          create: {
            id: stem.id,
            trackId: trackData.id,
            type: stem.type,
            uri: stem.uri,
            data: toPrismaBytes(stem.data),
            mimeType: stem.mimeType,
            durationSeconds: stem.durationSeconds,
            audioFeatures:
              (stem.audioFeatures as Prisma.InputJsonValue | null | undefined) ?? undefined,
            isEncrypted: stem.isEncrypted ?? false,
            encryptionMetadata: stem.encryptionMetadata,
            storageProvider: stem.storageProvider ?? "local",
            ...workerStemSourceColumns(stem.type, event.modelVersion),
            audioRevision,
            isCurrent: true,
          },
          update: {
            type: stem.type,
            uri: stem.uri,
            data: toPrismaBytes(stem.data),
            mimeType: stem.mimeType,
            durationSeconds: stem.durationSeconds,
            audioFeatures:
              (stem.audioFeatures as Prisma.InputJsonValue | null | undefined) ?? undefined,
            isEncrypted: stem.isEncrypted ?? false,
            encryptionMetadata: stem.encryptionMetadata,
            storageProvider: stem.storageProvider ?? "local",
            ...workerStemSourceColumns(stem.type, event.modelVersion),
            audioRevision,
            isCurrent: true,
          },
        });
      }

      if (hasCompleteFingerprint) {
        const fingerprint = track.pendingAudioFingerprint!;
        const fingerprintHash = track.pendingAudioFingerprintHash!;
        const duration = track.pendingAudioFingerprintDuration!;
        await tx.audioFingerprint.upsert({
          where: { trackId: trackData.id },
          create: {
            trackId: trackData.id,
            fingerprint,
            fingerprintHash,
            duration,
            source: "upload",
          },
          update: {
            fingerprint,
            fingerprintHash,
            duration,
            source: "upload",
          },
        });
      } else {
        // A replacement without a measured fingerprint must not inherit the
        // previous audio's fingerprint and later produce false duplicates.
        await tx.audioFingerprint.deleteMany({ where: { trackId: trackData.id } });
      }

      await tx.track.update({
        where: { id: trackData.id },
        data: {
          activeAudioRevision: audioRevision,
          pendingAudioRevision: null,
          audioReplacementStatus: "complete",
          audioReplacementError: null,
          pendingAudioFingerprint: null,
          pendingAudioFingerprintHash: null,
          pendingAudioFingerprintDuration: null,
        },
      });
      return { applied: true, trackId: trackData.id };
    }, { timeout: 30_000 });

    if (result.applied) {
      this.clearCache();
      this.eventBus.publish({
        eventName: "catalog.track_status",
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        releaseId: event.releaseId,
        trackId: result.trackId,
        status: "complete",
      } as CatalogTrackStatusEvent);
    }
    return result;
  }

  onModuleInit() {
    // Remix consent switched off or back on: published remixes follow (#2601).
    this.eventBus.subscribe("artist.remix_consent_updated", async (event: ArtistRemixConsentUpdatedEvent) => {
      try {
        await this.reconcileRemixSourceHolds({ artistIds: [event.artistId] });
      } catch (error) {
        console.error(
          `[Catalog] Remix source hold reconcile failed for artist ${event.artistId} (error=${error instanceof Error ? error.name : "unknown"})`,
        );
      }
    });
    // A hold placed by another module (takedown, quarantine) changes what is public.
    this.eventBus.subscribe("remix.source_hold_changed", () => this.clearCache());
    this.eventBus.subscribe("stems.uploaded", async (event: StemsUploadedEvent) => {
      console.log(`[Catalog] Received stems.uploaded for release ${event.releaseId} (artist: ${event.artistId})`);
      this.clearCache();
      try {
        await prisma.$transaction(async (tx) => {
          await tx.release.upsert({
            where: { id: event.releaseId },
            update: {
              artistId: event.artistId,
              status: "processing",
              processingError: null,
              rightsSourceType: event.sourceType || "direct_upload",
              artworkData: toPrismaBytes(event.artworkData),
              artworkMimeType: event.artworkMimeType,
              title: event.metadata?.title ?? undefined,
              type: event.metadata?.type ?? undefined,
              primaryArtist: event.metadata?.primaryArtist ?? undefined,
              featuredArtists: event.metadata?.featuredArtists?.join(", ") ?? undefined,
              genre: event.metadata?.genre ?? undefined,
              moods: normalizeMoodTags(event.metadata?.moods),
              label: event.metadata?.label ?? undefined,
              releaseDate: event.metadata?.releaseDate ? new Date(event.metadata.releaseDate) : undefined,
              explicit: event.metadata?.explicit ?? undefined,
              tracks: event.checksum === "retry" ? {
                updateMany: {
                  where: { releaseId: event.releaseId },
                  data: {
                    processingStatus: "pending",
                    processingError: null,
                    processingStartedAt: null,
                    lastProgressAt: null,
                  }
                }
              } : undefined
            },
            create: {
              id: event.releaseId,
              artistId: event.artistId,
              title: event.metadata?.title || "Untitled Release",
              status: "processing",
              processingError: null,
              rightsSourceType: event.sourceType || "direct_upload",
              type: event.metadata?.type || "single",
              primaryArtist: event.metadata?.primaryArtist,
              featuredArtists: event.metadata?.featuredArtists?.join(", "),
              genre: event.metadata?.genre,
              moods: normalizeMoodTags(event.metadata?.moods),
              label: event.metadata?.label,
              releaseDate: event.metadata?.releaseDate
                ? new Date(event.metadata.releaseDate)
                : undefined,
              explicit: event.metadata?.explicit ?? false,
              artworkData: toPrismaBytes(event.artworkData),
              artworkMimeType: event.artworkMimeType,
              tracks: {
                create: event.metadata?.tracks?.map((t: any) => {
                  const disclosure = normalizeAiDisclosureInput(t.aiDisclosure);
                  return {
                    id: t.id,
                    title: t.title,
                    artist: t.artist,
                    position: t.position,
                    explicit: t.explicit ?? false,
                    isrc: t.isrc,
                    aiDisclosureLevel: disclosure.level,
                    aiContributionFacets: disclosure.facets,
                    aiDisclosureSource:
                      t.aiDisclosure?.source === "resonate_native" ||
                      t.aiDisclosure?.source === "remix_derived" ||
                      t.aiDisclosure?.source === "catalog_attestation"
                        ? t.aiDisclosure.source
                        : "artist",
                    aiDisclosureVersion: AI_DISCLOSURE_VERSION,
                    aiDeclaredAt: new Date(event.occurredAt),
                    // #2669: composition details given at upload (already validated).
                    composition: t.composition
                      ? {
                          create: {
                            artistId: event.artistId,
                            writers: t.composition.writers ?? [],
                            publisher: t.composition.publisher ?? null,
                            selfPublished: t.composition.selfPublished === true,
                            iswc: t.composition.iswc ?? null,
                            coverOrSamples: t.composition.coverOrSamples === true,
                            coverNote: t.composition.coverNote ?? null,
                          },
                        }
                      : undefined,
                    stems: {
                      create: t.stems?.map((s: any) => ({
                        id: s.id,
                        type: s.type,
                        uri: s.uri,
                        storageProvider: s.storageProvider || "local"
                      }))
                    }
                  };
                }),
              },
            },
          });
          if (event.checksum !== "retry") {
            await syncReleaseArtistCredits(tx, {
              releaseId: event.releaseId,
              managerArtistId: event.artistId,
              primaryArtist: event.metadata?.primaryArtist,
              featuredArtists: event.metadata?.featuredArtists,
              artistCredits: event.metadata?.artistCredits,
            });
          }
        });
        await this.uploadRightsRoutingService.evaluateAndPersistInitialDecision({
          releaseId: event.releaseId,
          artistId: event.artistId,
          title: event.metadata?.title,
          primaryArtist: event.metadata?.primaryArtist,
          sourceType: event.sourceType,
        });
        for (const track of event.metadata?.tracks ?? []) {
          if (!track.id || !track.aiDisclosure) continue;
          this.eventBus.publish({
            eventName: "catalog.ai_disclosure_recorded",
            eventVersion: 1,
            occurredAt: event.occurredAt,
            releaseId: event.releaseId,
            trackId: track.id,
            level: track.aiDisclosure.level,
            source: track.aiDisclosure.source,
            facets: track.aiDisclosure.facets,
          });
        }
        console.log(`[Catalog] Created/Updated release ${event.releaseId} with ${event.metadata?.tracks?.length} tracks`);
      } catch (err) {
        console.error(`[Catalog] Failed to create/update release ${event.releaseId}:`, err);
      }
    });

    this.eventBus.subscribe("stems.processed", async (event: StemsProcessedEvent) => {
      console.log(`[Catalog] Received stems.processed for release ${event.releaseId}`);
      if (event.audioRevision) {
        const result = await this.activateAudioReplacement(event);
        if (!result.applied) {
          console.warn(
            `[Catalog] Skipped audio replacement ${event.audioRevision} for release ${event.releaseId}: ${result.reason}`,
          );
        }
        return;
      }

      this.clearCache();

      let release = await prisma.release.findUnique({ where: { id: event.releaseId } });
      let attempts = 0;
      const maxAttempts = 5;

      while (!release && attempts < maxAttempts) {
        attempts++;
        console.warn(`[Catalog] Release ${event.releaseId} not found yet (attempt ${attempts}/${maxAttempts}). Retrying in 1s...`);
        await new Promise((resolve) => setTimeout(resolve, 1000));
        release = await prisma.release.findUnique({ where: { id: event.releaseId } });
      }

      if (!release) {
        console.error(`[Catalog] Release ${event.releaseId} still not found after ${maxAttempts} attempts. Dropping stems.`);
        return;
      }

      try {
        const result = await prisma.$transaction(async (tx) => {
          // Serialize result application with stems.failed by locking the release
          // before checking its state or touching any tracks and stems.
          const lockedReleases = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "Release" WHERE "id" = ${event.releaseId} FOR UPDATE
          `;
          if (lockedReleases.length === 0) return { skipped: "missing" as const };

          const currentRelease = await tx.release.findUnique({
            where: { id: event.releaseId },
            select: {
              status: true,
              rightsRoute: true,
              rightsFlags: true,
              rightsReason: true,
              rightsPolicyVersion: true,
              rightsEvaluatedAt: true,
            },
          });
          if (!currentRelease) return { skipped: "missing" as const };
          if (currentRelease.status === "failed") return { skipped: "failed" as const };

          const tracks = event.tracks ?? [];
          const trackIds = tracks.map((track) => track.id);
          if (new Set(trackIds).size !== trackIds.length) {
            throw new Error(`Rejecting stems.processed for release ${event.releaseId}: duplicate track ID`);
          }

          const expectedStemTrackIds = new Map<string, string>();
          for (const track of tracks) {
            for (const stem of track.stems) {
              const existingTrackId = expectedStemTrackIds.get(stem.id);
              if (existingTrackId && existingTrackId !== track.id) {
                throw new Error(
                  `Rejecting stems.processed for release ${event.releaseId}: stem ${stem.id} is assigned to multiple tracks`,
                );
              }
              expectedStemTrackIds.set(stem.id, track.id);
            }
          }

          // Validate every existing reference in batches before the first write.
          const existingTracks = await tx.track.findMany({
            where: { id: { in: trackIds } },
            select: {
              id: true,
              releaseId: true,
              pendingAudioRevision: true,
              activeAudioRevision: true,
            },
          });
          for (const track of existingTracks) {
            if (track.releaseId !== event.releaseId) {
              throw new Error(
                `Rejecting stems.processed for release ${event.releaseId}: track ${track.id} belongs to another release`,
              );
            }
            if (track.pendingAudioRevision || track.activeAudioRevision) {
              throw new Error(
                `Rejecting tokenless stems.processed for track ${track.id} with an audio replacement revision`,
              );
            }
          }

          // #2257: stems.processed carries no AI disclosure, so it must never
          // create a track (it would fall back to UNDECLARED / migration).
          // Reject the whole event atomically; the release stays unchanged.
          const existingTrackIds = new Set(existingTracks.map((track) => track.id));
          const missingTrackIds = trackIds.filter((id) => !existingTrackIds.has(id));
          if (missingTrackIds.length > 0) {
            throw new Error(
              `Rejecting stems.processed for release ${event.releaseId}: track ${missingTrackIds.join(", ")} was not created with an AI disclosure by stems.uploaded`,
            );
          }

          const existingStems = await tx.stem.findMany({
            where: { id: { in: Array.from(expectedStemTrackIds.keys()) } },
            select: { id: true, trackId: true },
          });
          for (const stem of existingStems) {
            if (stem.trackId !== expectedStemTrackIds.get(stem.id)) {
              throw new Error(
                `Rejecting stems.processed for release ${event.releaseId}: stem ${stem.id} belongs to another track`,
              );
            }
          }

          const completedTrackIds: string[] = [];
          const cleanedStaleStems: Array<{ trackId: string; count: number }> = [];
          const upsertedStemIds: Array<{ trackId: string; stemId: string }> = [];
          if (tracks.length) {
            for (const trackData of tracks) {
              // The track row must already exist: stems.uploaded (or createRelease)
              // creates it together with its explicit AI disclosure. Updating
              // never writes disclosure fields, so a declaration is never lost.
              await tx.track.update({
                where: { id: trackData.id, releaseId: event.releaseId },
                data: {
                  artist: trackData.artist,
                  position: trackData.position,
                  processingStatus: "complete", // Mark as complete when processed
                  processingError: null,
                  rightsRoute: currentRelease.rightsRoute,
                  rightsFlags: (currentRelease.rightsFlags ?? undefined) as Prisma.InputJsonValue | undefined,
                  rightsReason: currentRelease.rightsReason,
                  rightsPolicyVersion: currentRelease.rightsPolicyVersion,
                  rightsEvaluatedAt: currentRelease.rightsEvaluatedAt,
                },
              });
              completedTrackIds.push(trackData.id);

              // Clean up stale separated stems from previous (possibly crashed) runs
              const newStemIds = trackData.stems.map((s: any) => s.id);
              const deletedStale = await tx.stem.deleteMany({
                where: {
                  trackId: trackData.id,
                  type: { not: "original" },
                  id: { notIn: newStemIds },
                  // Official stems (#1976) are the artist's uploads, not leftovers
                  // of a crashed separation run.
                  OR: [{ source: null }, { source: "separated" }],
                },
              });
              if (deletedStale.count > 0) {
                cleanedStaleStems.push({ trackId: trackData.id, count: deletedStale.count });
              }

              for (const stem of trackData.stems) {
                await tx.stem.upsert({
                  where: { id: stem.id, trackId: trackData.id },
                  create: {
                    id: stem.id,
                    trackId: trackData.id,
                    type: stem.type,
                    uri: stem.uri,
                    data: toPrismaBytes(stem.data), // Present in sync/test mode, undefined in production (fetched from storage URI)
                    mimeType: stem.mimeType,
                    durationSeconds: stem.durationSeconds,
                    // Sanitized worker measurements (#1184); undefined (old
                    // payloads) leaves the column untouched.
                    audioFeatures:
                      (stem.audioFeatures as Prisma.InputJsonValue | null | undefined) ?? undefined,
                    isEncrypted: stem.isEncrypted ?? false,
                    encryptionMetadata: stem.encryptionMetadata,
                    storageProvider: stem.storageProvider ?? "local",
                    ...workerStemSourceColumns(stem.type, event.modelVersion),
                    isCurrent: true,
                  },
                  update: {
                    type: stem.type,
                    uri: stem.uri,
                    data: toPrismaBytes(stem.data), // Present in sync/test mode, undefined in production
                    mimeType: stem.mimeType,
                    durationSeconds: stem.durationSeconds,
                    audioFeatures:
                      (stem.audioFeatures as Prisma.InputJsonValue | null | undefined) ?? undefined,
                    isEncrypted: stem.isEncrypted ?? false,
                    encryptionMetadata: stem.encryptionMetadata,
                    storageProvider: stem.storageProvider ?? "local",
                    ...workerStemSourceColumns(stem.type, event.modelVersion),
                    isCurrent: true,
                  },
                });
                upsertedStemIds.push({ trackId: trackData.id, stemId: stem.id });
              }
            }
          }

          await tx.release.update({
            where: { id: event.releaseId },
            data: { status: "ready", processingError: null },
          });
          return { skipped: null, completedTrackIds, cleanedStaleStems, upsertedStemIds };
        }, { timeout: 30_000 });

        if (result.skipped === "missing") {
          console.warn(`[Catalog] Release ${event.releaseId} disappeared before stems.processed could be applied`);
          return;
        }
        if (result.skipped === "failed") {
          console.warn(
            `[Catalog] Release ${event.releaseId} is already failed; skipping late stems.processed result`,
          );
          return;
        }

        for (const { trackId, count } of result.cleanedStaleStems) {
          console.log(`[Catalog] Cleaned up ${count} stale stems for track ${trackId}`);
        }
        for (const { trackId, stemId } of result.upsertedStemIds) {
          console.log(`[Catalog] Upserted stem ${stemId} for track ${trackId}`);
        }
        for (const trackId of result.completedTrackIds) {
          this.eventBus.publish({
            eventName: "catalog.track_status",
            eventVersion: 1,
            occurredAt: new Date().toISOString(),
            releaseId: event.releaseId,
            trackId,
            status: "complete",
          } as CatalogTrackStatusEvent);
        }
        console.log(`[Catalog] Release ${event.releaseId} updated to ready`);

        this.eventBus.publish({
          eventName: "catalog.release_ready",
          eventVersion: 1,
          occurredAt: new Date().toISOString(),
          releaseId: event.releaseId,
          artistId: event.artistId,
          metadata: event.metadata,
        });
      } catch (err) {
        // Extract error message only - Prisma errors can have circular refs that cause stack overflow
        const errMsg = err instanceof Error ? err.message : String(err);
        console.error(`[Catalog] Failed to finalise release ${event.releaseId}: ${errMsg}`);
      }
    });

    // Note: stems.progress status updates are now handled by IngestionService.emitTrackStage()
    // which persists granular statuses (separating, encrypting, storing) directly

    this.eventBus.subscribe("ipnft.minted", async (event: IpNftMintedEvent) => {
      this.clearCache();
      await prisma.stem
        .update({
          where: { id: event.stemId },
          data: { ipnftId: event.tokenId },
        })
        .catch(() => null);
    });

    this.eventBus.subscribe("stems.failed", async (event: StemsFailedEvent) => {
      console.log(`[Catalog] Received stems.failed for release ${event.releaseId}: ${event.error}`);
      this.clearCache();
      try {
        if (event.audioRevision) {
          if (!event.trackId) {
            console.warn(
              `[Catalog] Ignoring audio replacement failure without a track ID for revision ${event.audioRevision}`,
            );
            return;
          }

          const failedTrack = await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT "id" FROM "Release" WHERE "id" = ${event.releaseId} FOR UPDATE`;
            await tx.$queryRaw`SELECT "id" FROM "Track" WHERE "id" = ${event.trackId} FOR UPDATE`;
            const track = await tx.track.findUnique({
              where: { id: event.trackId },
              select: { releaseId: true, pendingAudioRevision: true },
            });
            if (
              track?.releaseId !== event.releaseId ||
              track.pendingAudioRevision !== event.audioRevision
            ) {
              return false;
            }

            await tx.track.update({
              where: { id: event.trackId },
              data: {
                pendingAudioRevision: null,
                audioReplacementStatus: "failed",
                audioReplacementError: "Audio processing failed. The existing audio remains available.",
                pendingAudioFingerprint: null,
                pendingAudioFingerprintHash: null,
                pendingAudioFingerprintDuration: null,
              },
            });
            return true;
          });

          if (!failedTrack) {
            console.warn(
              `[Catalog] Ignoring stale stems.failed for audio revision ${event.audioRevision} on track ${event.trackId}`,
            );
          }
          return;
        }

        const releaseUpdate = await prisma.release.updateMany({
          where: {
            id: event.releaseId,
            status: "processing",
          },
          data: { status: "failed", processingError: event.error || "Unknown processing error" },
        });

        if (releaseUpdate.count === 0) {
          const release = await prisma.release.findUnique({
            where: { id: event.releaseId },
            select: { id: true, status: true },
          });
          if (release) {
            console.warn(
              `[Catalog] Ignoring late stems.failed for release ${event.releaseId} in status ${release.status}`,
            );
            return;
          }
          console.warn(
            `[Catalog] Ignoring late stems.failed for missing release ${event.releaseId}`,
          );
          return;
        }

        // Also update all non-complete tracks to failed
        const tracksToFail = await prisma.track.findMany({
          where: {
            releaseId: event.releaseId,
            processingStatus: { in: ["pending", "separating", "encrypting", "storing"] }
          },
          select: { id: true }
        });

        await prisma.track.updateMany({
          where: {
            releaseId: event.releaseId,
            processingStatus: { in: ["pending", "separating", "encrypting", "storing"] }
          },
          data: {
            processingStatus: "failed",
            processingError: event.error || "Unknown processing error",
          }
        });

        // Emit status event for each failed track
        for (const track of tracksToFail) {
          this.eventBus.publish({
            eventName: "catalog.track_status",
            eventVersion: 1,
            occurredAt: new Date().toISOString(),
            releaseId: event.releaseId,
            trackId: track.id,
            status: "failed",
            error: event.error || "Unknown processing error",
          } as CatalogTrackStatusEvent);
        }
      } catch (err) {
        console.error(`[Catalog] Failed to update release status to failed for ${event.releaseId}:`, err);
      }
    });
  }
}
