import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { EventBus } from "../shared/event_bus";
import { prisma } from "../../db/prisma";
import { hasReleaseManagementAccess } from "../management/management-access";
import { StorageProvider } from "../storage/storage_provider";
import { RELEASE_STATUS_WITHDRAWN, WITHDRAWABLE_RELEASE_STATUSES } from "./track-availability";
import {
  currentSourceHoldReason,
  reconcileAndAnnounceRemixSourceHolds,
  type RemixSourceHoldScope,
} from "./remix-source-hold";
import { remixDraftStorageUris } from "../remix/remix-draft-storage";
import {
  RELEASE_HAS_PUBLISHED_REMIXES,
  RELEASE_WITHDRAWAL_SELECT,
  SOURCE_HOLD_RESTORE_MESSAGES,
  normalizeWithdrawalReason,
  toWithdrawalState,
} from "./catalog-release-fields";
import type { ReleaseWithdrawalState, RemovedRemixDraft } from "./catalog.types";
import { lockManagedRelease } from "./catalog-release-access";

/** Withdrawing, restoring and deleting a release, and what that does to its remixes. */
export class CatalogReleaseRemoval {
  constructor(
    private readonly clearCache: () => void,
    private readonly eventBus: EventBus,
    private readonly storageProvider: StorageProvider,
  ) {}

  private async deleteLegacyStemQualityRatings(
    tx: Prisma.TransactionClient,
    stemIds: string[],
  ) {
    if (stemIds.length === 0) {
      return;
    }

    const rows = await tx.$queryRaw<Array<{ exists: boolean }>>`
      SELECT to_regclass('"public"."StemQualityRating"') IS NOT NULL AS "exists"
    `;

    if (!rows[0]?.exists) {
      return;
    }

    await tx.$executeRaw`
      DELETE FROM "StemQualityRating"
      WHERE "stemId" IN (${Prisma.join(stemIds)})
    `;
  }

  /**
   * Withdraw a release from streaming (#1793).
   *
   * Withdrawal removes a licence to stream, not a purchase. The release row and
   * every reference to it survive: buyers keep downloading stems they bought
   * (that path authorizes against StemPurchase and never reads release status),
   * and libraries and playlists keep their entries, shown as unavailable.
   *
   * The pre-withdrawal status is recorded so restore puts the release back where
   * it was — restoring a published release to "ready" would silently unpublish it.
   */
  async withdrawRelease(
    releaseId: string,
    userId: string,
    input?: { reason?: string | null },
  ): Promise<ReleaseWithdrawalState> {
    const reason = normalizeWithdrawalReason(input?.reason);
    const result = await prisma.$transaction(async (tx) => {
      await lockManagedRelease(tx, releaseId, userId, "catalog_owner");
      const release = await tx.release.findUniqueOrThrow({
        where: { id: releaseId }, select: RELEASE_WITHDRAWAL_SELECT,
      });
      if (release.status === RELEASE_STATUS_WITHDRAWN) {
        return toWithdrawalState(release, { alreadyInState: true });
      }
      if (!(WITHDRAWABLE_RELEASE_STATUSES as readonly string[]).includes(release.status)) {
        throw new BadRequestException("Only a ready or published release can be withdrawn from streaming.");
      }
      const updated = await tx.release.update({
        where: { id: releaseId },
        data: {
          status: RELEASE_STATUS_WITHDRAWN,
          statusBeforeWithdrawal: release.status,
          withdrawnAt: new Date(),
          withdrawalReason: reason,
        },
        select: RELEASE_WITHDRAWAL_SELECT,
      });
      return toWithdrawalState(updated, { alreadyInState: false });
    });
    this.clearCache();
    // Published remixes built on this release leave discovery with it (#2601).
    await this.reconcileRemixSourceHolds({ releaseIds: [releaseId] });
    return result;
  }

  /**
   * Restore a withdrawn release (#1793).
   *
   * Every library and playlist reference lights back up automatically because
   * nothing was ever repointed or deleted — the status flip is the whole
   * mechanism. The release returns to the status it held before withdrawal.
   */
  async restoreRelease(
    releaseId: string,
    userId: string,
  ): Promise<ReleaseWithdrawalState> {
    const result = await prisma.$transaction(async (tx) => {
      await lockManagedRelease(tx, releaseId, userId, "catalog_owner");
      const release = await tx.release.findUniqueOrThrow({
        where: { id: releaseId }, select: RELEASE_WITHDRAWAL_SELECT,
      });
      if (release.status !== RELEASE_STATUS_WITHDRAWN) {
        throw new BadRequestException("Only a withdrawn release can be restored to streaming.");
      }
      // A published remix cannot come back while one of its sources still
      // blocks it (#2601), whether the platform or the owner withdrew it.
      const sourceHold = await currentSourceHoldReason(tx, releaseId);
      if (sourceHold) {
        throw new ConflictException({
          code: "release_source_hold",
          reason: sourceHold,
          message: SOURCE_HOLD_RESTORE_MESSAGES[sourceHold],
        });
      }
      // A row withdrawn before this field existed has no recorded origin;
      // "ready" is the conservative fallback, not a forced publication.
      const restoredTo = (WITHDRAWABLE_RELEASE_STATUSES as readonly string[]).includes(
        release.statusBeforeWithdrawal ?? "",
      ) ? (release.statusBeforeWithdrawal as string) : "ready";
      const updated = await tx.release.update({
        where: { id: releaseId },
        data: {
          status: restoredTo,
          statusBeforeWithdrawal: null,
          withdrawnAt: null,
          withdrawalReason: null,
          sourceHoldReason: null,
        },
        select: RELEASE_WITHDRAWAL_SELECT,
      });
      return toWithdrawalState(updated, { alreadyInState: false });
    });
    this.clearCache();
    // Remixes the platform held because of this withdrawal come back (#2601).
    await this.reconcileRemixSourceHolds({ releaseIds: [releaseId] });
    return result;
  }

  /**
   * Hold or restore the published remixes of sources whose state changed
   * (#2601). Announces each change and drops the catalogue caches.
   */
  async reconcileRemixSourceHolds(scope: RemixSourceHoldScope) {
    const changes = await reconcileAndAnnounceRemixSourceHolds(this.eventBus, scope);
    if (changes.length > 0) this.clearCache();
    return changes;
  }

  async deleteRelease(releaseId: string, userId: string) {
    // 1. Verify release exists and ownership
    const release = await prisma.release.findUnique({
      where: { id: releaseId },
      include: {
        artist: true,
        tracks: {
          include: { stems: { select: { id: true } } }
        }
      }
    });

    if (!release) {
      throw new NotFoundException("Release not found");
    }

    if (!(await hasReleaseManagementAccess(userId, releaseId, "catalog_owner"))) {
      throw new BadRequestException("Not authorized to delete this release");
    }

    // 2. Cascade delete: stems → tracks → release (no cascade in schema)
    const stemIds = release.tracks.flatMap(t => t.stems.map(s => s.id));
    const trackIds = release.tracks.map(t => t.id);
    await this.assertReleaseDeletable(trackIds, stemIds);
    const rightsUpgradeRequests = await prisma.releaseRightsUpgradeRequest.findMany({
      where: { releaseId },
      select: { id: true },
    });
    const rightsUpgradeRequestIds = rightsUpgradeRequests.map((request) => request.id);

    let detachedRemixes: { removed: RemovedRemixDraft[]; storageUris: string[] } = {
      removed: [],
      storageUris: [],
    };
    try {
      await prisma.$transaction(async (tx) => {
        await lockManagedRelease(tx, releaseId, userId, "catalog_owner");
        detachedRemixes = await this.detachUnpublishedRemixProjects(tx, trackIds, stemIds);
        // Rights-route review history is derived from this release (its
        // rightsUpgradeRequestId is a plain column, not a foreign key).
        await tx.rightsRouteReassessment.deleteMany({ where: { releaseId } });
        if (rightsUpgradeRequestIds.length > 0) {
          const evidenceBundles = await tx.rightsEvidenceBundle.findMany({
            where: { rightsUpgradeRequestId: { in: rightsUpgradeRequestIds } },
            select: { id: true },
          });
          const evidenceBundleIds = evidenceBundles.map((bundle) => bundle.id);

          if (evidenceBundleIds.length > 0) {
            await tx.rightsEvidence.deleteMany({ where: { bundleId: { in: evidenceBundleIds } } });
            await tx.rightsEvidenceBundle.deleteMany({ where: { id: { in: evidenceBundleIds } } });
          }

          await tx.releaseRightsUpgradeRequest.deleteMany({
            where: { id: { in: rightsUpgradeRequestIds } },
          });
        }

        if (stemIds.length > 0) {
          // Delete marketplace dependents before the stems themselves.
          await this.deleteLegacyStemQualityRatings(tx, stemIds);

          const listings = await tx.stemListing.findMany({
            where: { stemId: { in: stemIds } },
            select: { id: true },
          });
          const listingIds = listings.map((listing) => listing.id);

          if (listingIds.length > 0) {
            await tx.stemPurchase.deleteMany({ where: { listingId: { in: listingIds } } });
          }

          await tx.stemListing.deleteMany({ where: { stemId: { in: stemIds } } });
          await tx.stemNftMint.deleteMany({ where: { stemId: { in: stemIds } } });
          await tx.stemPricing.deleteMany({ where: { stemId: { in: stemIds } } });
          await tx.stem.deleteMany({ where: { id: { in: stemIds } } });
        }

        if (trackIds.length > 0) {
          const libraryTracks = await tx.libraryTrack.findMany({
            where: {
              source: "remote",
              OR: [
                { id: { in: trackIds } },
                { catalogTrackId: { in: trackIds } },
              ],
            },
            select: { id: true },
          });
          const libraryTrackIds = libraryTracks.map((track) => track.id);
          const deletedTrackReferences = [...new Set([...trackIds, ...libraryTrackIds])];

          if (libraryTrackIds.length > 0) {
            await tx.libraryTrack.deleteMany({
              where: { id: { in: libraryTrackIds } },
            });
          }

          const playlists = await tx.playlist.findMany({
            where: { trackIds: { hasSome: deletedTrackReferences } },
            select: { id: true, trackIds: true },
          });
          for (const playlist of playlists) {
            await tx.playlist.update({
              where: { id: playlist.id },
              data: {
                trackIds: playlist.trackIds.filter((id) => !deletedTrackReferences.includes(id)),
              },
            });
          }

          // AI DJ listening signals are behavioural data about these tracks.
          await tx.agentSignal.deleteMany({ where: { trackId: { in: trackIds } } });
          // Delete any dependent content-protection or licensing records first
          await tx.dmcaReport.deleteMany({ where: { trackId: { in: trackIds } } });
          await tx.audioFingerprint.deleteMany({ where: { trackId: { in: trackIds } } });
          await tx.license.deleteMany({ where: { trackId: { in: trackIds } } });
          await tx.track.deleteMany({ where: { id: { in: trackIds } } });
        }

        await tx.release.delete({ where: { id: releaseId } });
      });
    } catch (error) {
      // A dependent row created after assertReleaseDeletable ran (or a relation
      // it does not know about) must surface as a conflict, not a 500.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
        throw new ConflictException({
          code: "release_has_dependents",
          message: "Something else still depends on this release, so it can't be deleted yet.",
        });
      }
      throw error;
    }

    // The drafts are gone with the commit; their audio is best-effort.
    for (const uri of detachedRemixes.storageUris) {
      await this.storageProvider.delete(uri).catch((error: unknown) => {
        // Ids only: the URI and the provider error body stay out of logs.
        console.warn(
          `[Catalog] Draft audio delete failed after release ${releaseId} was deleted (error=${error instanceof Error ? error.name : "unknown"})`,
        );
      });
    }
    for (const draft of detachedRemixes.removed) {
      this.eventBus.publish({
        eventName: "remix.draft_source_removed",
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        ...draft,
      });
    }

    this.clearCache();
    console.log(`[Catalog] Deleted release ${releaseId} with ${trackIds.length} tracks and ${stemIds.length} stems`);
    return { success: true };
  }

  /** Remix projects that use these tracks or stems in any way. */
  private remixDependentsWhere(trackIds: string[], stemIds: string[]): Prisma.RemixProjectWhereInput {
    return {
      OR: [
        { sourceTrackId: { in: trackIds } },
        { secondarySourceTrackId: { in: trackIds } },
        ...(stemIds.length > 0 ? [{ stems: { some: { stemId: { in: stemIds } } } }] : []),
      ],
    };
  }

  /** The dependents that are public: published, or holding a published release. */
  private publishedRemixDependentsWhere(trackIds: string[], stemIds: string[]): Prisma.RemixProjectWhereInput {
    return {
      AND: [
        this.remixDependentsWhere(trackIds, stemIds),
        { OR: [{ status: "published" }, { publishedReleaseId: { not: null } }] },
      ],
    };
  }

  /**
   * Detach unpublished remix projects from a release that is being deleted
   * (#2600, ADR-LD-5 §5). Runs inside the delete transaction, before the
   * stems and tracks go.
   *
   * - A project whose leading source is one of these tracks is removed with
   *   its stem rows and part takes (cascade). Its stored audio is returned so
   *   the caller can delete it after the commit.
   * - A project that only borrowed stems, or used a track as its second
   *   source (mashup), is kept: it loses those stems and the second source.
   *
   * A project published since the pre-check makes the whole delete fail with
   * the same conflict, because the rows are locked and re-read here.
   */
  private async detachUnpublishedRemixProjects(
    tx: Prisma.TransactionClient,
    trackIds: string[],
    stemIds: string[],
  ): Promise<{ removed: RemovedRemixDraft[]; storageUris: string[] }> {
    if (trackIds.length === 0) return { removed: [], storageUris: [] };

    const dependents = await tx.remixProject.findMany({
      where: this.remixDependentsWhere(trackIds, stemIds),
      select: { id: true },
    });
    if (dependents.length === 0) return { removed: [], storageUris: [] };
    const dependentIds = dependents.map((project) => project.id);

    // Serialize with publish, autosave and generation claims on each project.
    await tx.$queryRaw`SELECT "id" FROM "RemixProject" WHERE "id" IN (${Prisma.join(dependentIds)}) FOR UPDATE`;
    const projects = await tx.remixProject.findMany({
      where: { id: { in: dependentIds } },
      select: {
        id: true,
        title: true,
        status: true,
        creatorUserId: true,
        sourceTrackId: true,
        secondarySourceTrackId: true,
        publishedReleaseId: true,
        generationMetadata: true,
        sourceTrack: { select: { title: true } },
        partTakes: { select: { storageUri: true } },
      },
    });
    if (projects.some((project) => project.status === "published" || project.publishedReleaseId)) {
      throw new ConflictException(RELEASE_HAS_PUBLISHED_REMIXES);
    }

    const removedTrackIds = new Set(trackIds);
    const removed: RemovedRemixDraft[] = [];
    const storageUris: string[] = [];
    const keptIds: string[] = [];
    for (const project of projects) {
      if (!removedTrackIds.has(project.sourceTrackId)) {
        keptIds.push(project.id);
        continue;
      }
      removed.push({
        remixProjectId: project.id,
        creatorId: project.creatorUserId,
        sourceTrackId: project.sourceTrackId,
        projectTitle: project.title,
        sourceTrackTitle: project.sourceTrack.title,
      });
      storageUris.push(...remixDraftStorageUris(project.generationMetadata));
      for (const take of project.partTakes) {
        if (take.storageUri) storageUris.push(take.storageUri);
      }
    }

    if (keptIds.length > 0) {
      if (stemIds.length > 0) {
        await tx.remixProjectStem.deleteMany({
          where: { remixProjectId: { in: keptIds }, stemId: { in: stemIds } },
        });
      }
      // The second source is going: the project becomes single-source again.
      await tx.remixProject.updateMany({
        where: { id: { in: keptIds }, secondarySourceTrackId: { in: trackIds } },
        data: { secondarySourceTrackId: null, mashup: Prisma.DbNull },
      });
    }
    if (removed.length > 0) {
      await tx.remixProject.deleteMany({
        where: { id: { in: removed.map((project) => project.remixProjectId) } },
      });
    }
    return { removed, storageUris };
  }

  /**
   * Refuse deletion when other people's work or sales depend on the release,
   * instead of letting the foreign key surface as a 500 mid-transaction.
   */
  private async assertReleaseDeletable(trackIds: string[], stemIds: string[]) {
    if (trackIds.length === 0) {
      return;
    }

    const drop = await prisma.punchlineDrop.findFirst({
      where: { trackId: { in: trackIds } },
      select: { id: true },
    });
    if (drop) {
      throw new ConflictException({
        code: "release_has_punchline_drops",
        message: "This release has Punchline drops. Remove them before deleting the release.",
      });
    }

    // Only a published derivative blocks deletion (ADR-LD-5 §5, #2600). A
    // draft only its creator can see never does: it goes with the release.
    const remix = await prisma.remixProject.findFirst({
      where: this.publishedRemixDependentsWhere(trackIds, stemIds),
      select: { id: true },
    });
    if (remix) {
      throw new ConflictException(RELEASE_HAS_PUBLISHED_REMIXES);
    }

    // x402 settlements are the payment ledger for sold stem downloads.
    const settlement = stemIds.length > 0
      ? await prisma.x402Settlement.findFirst({
        where: { stemId: { in: stemIds } },
        select: { id: true },
      })
      : null;
    if (settlement) {
      throw new ConflictException({
        code: "release_has_sales",
        message: "Stems from this release have been sold, so it can't be deleted.",
      });
    }
  }
}
