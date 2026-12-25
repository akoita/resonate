import { Injectable, Logger, Optional } from "@nestjs/common";
import { prisma } from "../../db/prisma";
import { UploadRightsRoutingService } from "../rights/upload-rights-routing.service";
import { EventBus } from "../shared/event_bus";
import { reconcileAndAnnounceRemixSourceHolds } from "../catalog/remix-source-hold";
import {
  durationWindow,
  findSameRecording,
  parseRawFingerprint,
} from "./fingerprint-similarity";

/** Most stored fingerprints compared by similarity for one upload. */
export const SIMILARITY_CANDIDATE_LIMIT = 300;

export interface AudioMatch {
  trackId: string;
  artistId: string;
  artistName: string;
  /** Removed after an upheld rights notice: a block reference (stay-down). */
  removed: boolean;
  bitErrorRate: number;
}

/**
 * What a set of audio matches means for an upload (#3010): a match with a
 * work removed after an upheld notice blocks it, whoever uploads it; a match
 * with another artist's track holds it for review; matches with the
 * uploader's own tracks only warn.
 */
export function decideOnMatches(
  matches: AudioMatch[],
  uploaderArtistId: string,
): { quarantine: false } | { quarantine: true; stayDown: boolean; reason: string } {
  if (matches.some((match) => match.removed)) {
    return {
      quarantine: true,
      stayDown: true,
      reason: "This audio matches a work that was removed after a rights complaint.",
    };
  }
  const foreign = matches.filter((match) => match.artistId !== uploaderArtistId);
  if (foreign.length === 0) return { quarantine: false };
  const names = [...new Set(foreign.map((match) => match.artistName))];
  return {
    quarantine: true,
    stayDown: false,
    reason: `Duplicate content detected. This audio matches existing track(s) uploaded by: ${names.join(", ")}`,
  };
}

@Injectable()
export class FingerprintService {
  private readonly logger = new Logger(FingerprintService.name);

  constructor(
    private readonly uploadRightsRoutingService: UploadRightsRoutingService,
    @Optional()
    private readonly eventBus?: EventBus,
  ) {}

  /**
   * Register a fingerprint for a track and check for duplicates.
   * Returns { quarantined, reason } indicating whether the track should be blocked.
   */
  async registerFingerprint(input: {
    trackId: string;
    releaseId: string;
    fingerprint: string;
    fingerprintHash: string;
    duration: number;
    audioRevision?: string;
  }): Promise<{ quarantined: boolean; reason?: string; duplicate?: boolean; sameWallet?: boolean }> {
    const { trackId, releaseId, fingerprint, fingerprintHash, duration, audioRevision } = input;

    if (audioRevision) {
      return this.registerReplacementFingerprint({ ...input, audioRevision });
    } else {
      const current = await prisma.track.findUnique({
        where: { id: trackId, releaseId },
        select: { activeAudioRevision: true, pendingAudioRevision: true },
      });
      if (current?.activeAudioRevision || current?.pendingAudioRevision) {
        return { quarantined: true, reason: "A newer audio revision is active" };
      }
    }

    // Store the fingerprint
    await prisma.audioFingerprint.upsert({
      where: { trackId },
      // A new fingerprint has not been checked against the catalog yet (#3011).
      update: { fingerprint, fingerprintHash, duration, matchCheckedAt: null },
      create: {
        trackId,
        fingerprint,
        fingerprintHash,
        duration,
        source: "upload",
      },
    });

    this.logger.log(`Fingerprint stored for track ${trackId} (hash=${fingerprintHash.slice(0, 16)}...)`);

    const matches = await this.findMatchingTracks({ fingerprint, fingerprintHash, duration, excludeTrackId: trackId });
    const markChecked = () =>
      prisma.audioFingerprint.update({ where: { trackId }, data: { matchCheckedAt: new Date() } });
    if (matches.length === 0) {
      await markChecked();
      // #3011: the check passed; a release that waited for it may go public.
      await this.uploadRightsRoutingService.releaseAfterAudioCheck(releaseId);
      return { quarantined: false };
    }

    const currentTrack = await prisma.track.findUnique({
      where: { id: trackId },
      select: { release: { select: { artistId: true } } },
    });
    if (!currentTrack) {
      return { quarantined: false };
    }

    const decision = decideOnMatches(matches, currentTrack.release.artistId);
    if (!decision.quarantine) {
      this.logger.warn(`Same-artist duplicate detected for track ${trackId}`);
      await markChecked();
      await this.uploadRightsRoutingService.releaseAfterAudioCheck(releaseId);
      return { quarantined: false, duplicate: true, sameWallet: true };
    }

    this.logger.warn(
      `${decision.stayDown ? "Removed-work" : "Cross-artist"} audio match for track ${trackId}: ` +
        matches.map((match) => match.trackId).join(", "),
    );

    await prisma.track.update({
      where: { id: trackId },
      data: { contentStatus: "quarantined" },
    });
    await markChecked();
    await this.uploadRightsRoutingService.syncTrackRightsFromContentStatus(trackId);
    // Published remixes built on a held track are held with it (#2601).
    await reconcileAndAnnounceRemixSourceHolds(this.eventBus, { trackIds: [trackId] });

    return {
      quarantined: true,
      duplicate: true,
      sameWallet: false,
      reason: decision.reason,
    };
  }

  /**
   * Tracks whose audio matches (#3010): the same fingerprint hash, or a
   * fingerprint of the same recording found by similarity among tracks of a
   * close duration. Includes tracks removed after an upheld notice, which
   * stay as references so the work stays down.
   */
  async findMatchingTracks(input: {
    fingerprint: string;
    fingerprintHash: string;
    duration: number;
    excludeTrackId: string;
  }, client: Pick<typeof prisma, "audioFingerprint"> = prisma): Promise<AudioMatch[]> {
    const select = {
      trackId: true,
      fingerprint: true,
      fingerprintHash: true,
      track: {
        select: {
          contentStatus: true,
          release: { select: { artistId: true, artist: { select: { displayName: true } } } },
        },
      },
    } as const;
    const window = durationWindow(input.duration);
    const nearbyWhere = {
      trackId: { not: input.excludeTrackId },
      fingerprintHash: { not: input.fingerprintHash },
      duration: { gte: window.min, lte: window.max },
    };
    const [exact, nearby, removedNearby] = await Promise.all([
      client.audioFingerprint.findMany({
        where: { fingerprintHash: input.fingerprintHash, trackId: { not: input.excludeTrackId } },
        select,
      }),
      input.duration > 0
        ? client.audioFingerprint.findMany({
            where: nearbyWhere,
            select,
            orderBy: { createdAt: "desc" },
            take: SIMILARITY_CANDIDATE_LIMIT,
          })
        : Promise.resolve([]),
      // Removed works are always compared, however old, so they stay down.
      input.duration > 0
        ? client.audioFingerprint.findMany({
            where: { ...nearbyWhere, track: { contentStatus: "dmca_removed" } },
            select,
          })
        : Promise.resolve([]),
    ]);

    const toMatch = (row: (typeof exact)[number], bitErrorRate: number): AudioMatch => ({
      trackId: row.trackId,
      artistId: row.track.release.artistId,
      artistName: row.track.release.artist.displayName,
      removed: row.track.contentStatus === "dmca_removed",
      bitErrorRate,
    });

    const matches = exact.map((row) => toMatch(row, 0));
    const probe = parseRawFingerprint(input.fingerprint);
    const seen = new Set<string>();
    let compared = 0;
    for (const row of [...removedNearby, ...nearby]) {
      if (seen.has(row.trackId)) continue;
      seen.add(row.trackId);
      const comparison = findSameRecording(probe, parseRawFingerprint(row.fingerprint));
      if (comparison) matches.push(toMatch(row, comparison.bitErrorRate));
      // Let other requests run between batches of comparisons.
      compared += 1;
      if (compared % 25 === 0) await new Promise<void>((resolve) => setImmediate(resolve));
    }
    return matches;
  }

  private async registerReplacementFingerprint(input: {
    trackId: string;
    releaseId: string;
    fingerprint: string;
    fingerprintHash: string;
    duration: number;
    audioRevision: string;
  }): Promise<{ quarantined: boolean; reason?: string; duplicate?: boolean; sameWallet?: boolean }> {
    const { trackId, releaseId, fingerprint, fingerprintHash, duration, audioRevision } = input;
    // The similarity search reads only stored fingerprints and is the slow
    // part, so it runs before the transaction instead of holding it open.
    const activeMatches = await this.findMatchingTracks({
      fingerprint,
      fingerprintHash,
      duration,
      excludeTrackId: trackId,
    });
    return prisma.$transaction(async (tx) => {
      // Serialize callbacks for one hash so two pending replacements cannot
      // both pass duplicate detection before either fingerprint is staged.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(1792, hashtext(${fingerprintHash}))::text AS locked`;
      const current = await tx.track.findUnique({
        where: { id: trackId, releaseId },
        select: {
          pendingAudioRevision: true,
          release: { select: { status: true, artistId: true } },
        },
      });
      if (!current || current.pendingAudioRevision !== audioRevision || current.release.status !== "ready") {
        return { quarantined: true, reason: "This audio replacement is no longer active" };
      }

      // Exact-hash matches are read again under the lock; similarity matches
      // (#3010, removed works included) come from the search above.
      const [exactMatches, pendingDuplicates] = await Promise.all([
        tx.audioFingerprint.findMany({
          where: { fingerprintHash, trackId: { not: trackId } },
          select: {
            trackId: true,
            track: {
              select: {
                contentStatus: true,
                release: { select: { artistId: true, artist: { select: { displayName: true } } } },
              },
            },
          },
        }),
        tx.track.findMany({
          where: {
            id: { not: trackId },
            pendingAudioRevision: { not: null },
            pendingAudioFingerprintHash: fingerprintHash,
          },
          select: {
            id: true,
            release: { select: { artistId: true, artist: { select: { displayName: true } } } },
          },
        }),
      ]);
      const knownTrackIds = new Set(activeMatches.map((match) => match.trackId));
      const matches: AudioMatch[] = [
        ...activeMatches,
        ...exactMatches
          .filter((row) => !knownTrackIds.has(row.trackId))
          .map((row) => ({
            trackId: row.trackId,
            artistId: row.track.release.artistId,
            artistName: row.track.release.artist.displayName,
            removed: row.track.contentStatus === "dmca_removed",
            bitErrorRate: 0,
          })),
        ...pendingDuplicates.map((row) => ({
          trackId: row.id,
          artistId: row.release.artistId,
          artistName: row.release.artist.displayName,
          removed: false,
          bitErrorRate: 0,
        })),
      ];

      const decision = decideOnMatches(matches, current.release.artistId);
      if (decision.quarantine) {
        this.logger.warn(`Pending audio match for track ${trackId} (stayDown=${decision.stayDown})`);
        return {
          quarantined: true,
          duplicate: true,
          sameWallet: false,
          reason: decision.reason,
        };
      }

      const staged = await tx.track.updateMany({
        where: { id: trackId, releaseId, pendingAudioRevision: audioRevision, release: { status: "ready" } },
        data: {
          pendingAudioFingerprint: fingerprint,
          pendingAudioFingerprintHash: fingerprintHash,
          pendingAudioFingerprintDuration: duration,
        },
      });
      if (staged.count !== 1) {
        return { quarantined: true, reason: "This audio replacement is no longer active" };
      }
      this.logger.log(`Fingerprint staged for audio revision ${audioRevision} on track ${trackId}`);
      return matches.length > 0
        ? { quarantined: false, duplicate: true, sameWallet: true }
        : { quarantined: false };
    });
  }

  /**
   * Get the fingerprint for a track.
   */
  async getFingerprint(trackId: string) {
    return prisma.audioFingerprint.findUnique({
      where: { trackId },
    });
  }
}
