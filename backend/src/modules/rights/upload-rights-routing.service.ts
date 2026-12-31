import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import {
  compareRouteSeverity,
  dedupeFlags,
  evaluateUploadRightsDecision,
  getUploadRightsActions,
  normalizeSourceType,
  parseTrustedSourceTypes,
  publicStreamingRequiresCheck,
  type UploadRightsActionProfile,
  type UploadRightsDecision,
  type UploadRightsFlag,
  type UploadRightsRoute,
} from "./upload-rights-policy";
import { releaseHeldOfficialStems } from "./held-official-stems";
import { TrustedSourceService } from "./trusted-source.service";

@Injectable()
export class UploadRightsRoutingService {
  constructor(
    private readonly trustedSourceService: TrustedSourceService = new TrustedSourceService(),
  ) {}

  private getTrustedSourceTypes() {
    return parseTrustedSourceTypes(process.env.TRUSTED_UPLOAD_SOURCES);
  }

  async evaluateAndPersistInitialDecision(input: {
    releaseId: string;
    artistId: string;
    title?: string | null;
    primaryArtist?: string | null;
    sourceType?: string | null;
  }, options: { audioCheckPending?: boolean } = {}): Promise<UploadRightsDecision> {
    const uploaderTier = await this.getUploaderTier(input.artistId);
    const metadataConflict = await this.findMetadataConflict({
      releaseId: input.releaseId,
      artistId: input.artistId,
      title: input.title,
      primaryArtist: input.primaryArtist,
    });
    const trustedSourceContext =
      await this.trustedSourceService.getActiveTrustedSourceContext(input.artistId);
    const effectiveSourceType =
      trustedSourceContext?.sourceType || input.sourceType || "direct_upload";
    const trustedSourceTypes = trustedSourceContext
      ? dedupeStrings(this.getTrustedSourceTypes(), [trustedSourceContext.sourceType])
      : this.getTrustedSourceTypes();

    const decision = evaluateUploadRightsDecision({
      sourceType: effectiveSourceType,
      trustedSourceTypes,
      uploaderTier,
      hasMetadataConflict: !!metadataConflict,
      hasQuarantinedContent: false,
      hasDmcaContent: false,
      // #3011: nothing has been checked yet at upload time.
      audioCheckPending: options.audioCheckPending ?? publicStreamingRequiresCheck(),
    });

    const flags = metadataConflict
      ? dedupeFlags(decision.flags, [
          "MAJOR_CATALOG_RISK",
          "NEEDS_HUMAN_REVIEW",
          "DISPUTE_ELIGIBLE",
        ])
      : decision.flags;

    const finalDecision: UploadRightsDecision = {
      ...decision,
      flags,
      reason: metadataConflict
        ? `Upload metadata conflicts with existing release ${metadataConflict.id}. ${decision.reason}`
        : trustedSourceContext && decision.route === "TRUSTED_FAST_PATH"
          ? trustedSourceContext.reason
        : decision.reason,
    };

    await this.persistReleaseDecision(input.releaseId, finalDecision);
    if (finalDecision.flags.includes("AWAITING_AUDIO_CHECK")) {
      // The checks may already have finished before this decision was saved.
      const released = await this.decideAfterAudioCheck(input.releaseId);
      if (released) return released;
    }
    return finalDecision;
  }

  /**
   * #3011: once every track of a release waiting for its audio check has had
   * its fingerprint checked against the catalog and none is held, decide its
   * route again without the wait.
   * Does nothing for a release that is not waiting (a reviewer may already
   * have decided it). Returns the new route, or null when nothing changed.
   */
  async releaseAfterAudioCheck(releaseId: string): Promise<UploadRightsRoute | null> {
    return (await this.decideAfterAudioCheck(releaseId))?.route ?? null;
  }

  private async decideAfterAudioCheck(releaseId: string): Promise<UploadRightsDecision | null> {
    const release = await prisma.release.findUnique({
      where: { id: releaseId },
      select: {
        id: true,
        artistId: true,
        title: true,
        primaryArtist: true,
        rightsRoute: true,
        rightsFlags: true,
        rightsSourceType: true,
        tracks: { select: { contentStatus: true, fingerprint: { select: { matchCheckedAt: true } } } },
      },
    });
    if (!release || release.rightsRoute !== "QUARANTINED_REVIEW") return null;
    if (!this.parseFlags(release.rightsFlags).includes("AWAITING_AUDIO_CHECK")) return null;
    if (release.tracks.length === 0) return null;
    const allChecked = release.tracks.every(
      (track) => track.fingerprint?.matchCheckedAt != null && track.contentStatus === "clean",
    );
    if (!allChecked) return null;

    const decision = await this.evaluateAndPersistInitialDecision(
      {
        releaseId: release.id,
        artistId: release.artistId,
        title: release.title,
        primaryArtist: release.primaryArtist,
        sourceType: release.rightsSourceType,
      },
      { audioCheckPending: false },
    );
    return decision;
  }

  async syncTrackRightsFromContentStatus(trackId: string) {
    const track = await prisma.track.findUnique({
      where: { id: trackId },
      include: {
        release: {
          select: {
            id: true,
            artistId: true,
            rightsRoute: true,
            rightsFlags: true,
            rightsReason: true,
            rightsPolicyVersion: true,
            rightsSourceType: true,
          },
        },
      },
    });

    if (!track) {
      throw new NotFoundException(`Track ${trackId} not found`);
    }

    const uploaderTier = await this.getUploaderTier(track.release.artistId);
    const trustedSourceContext =
      await this.trustedSourceService.getActiveTrustedSourceContext(track.release.artistId);
    const effectiveSourceType =
      trustedSourceContext?.sourceType || track.release.rightsSourceType || "direct_upload";
    const trustedSourceTypes = trustedSourceContext
      ? dedupeStrings(this.getTrustedSourceTypes(), [trustedSourceContext.sourceType])
      : this.getTrustedSourceTypes();
    const decision = evaluateUploadRightsDecision({
      sourceType: effectiveSourceType,
      trustedSourceTypes,
      uploaderTier,
      hasMetadataConflict: false,
      hasQuarantinedContent: track.contentStatus === "quarantined",
      hasDmcaContent: track.contentStatus === "dmca_removed",
    });

    await prisma.track.update({
      where: { id: trackId },
      data: this.serializeTrackDecision(decision),
    });

    const mergedReleaseRoute = this.pickStricterRoute(
      this.parseRoute(track.release.rightsRoute),
      decision.route,
    );
    const mergedReleaseFlags = dedupeFlags(
      this.parseFlags(track.release.rightsFlags),
      decision.flags,
    );

    await prisma.release.update({
      where: { id: track.release.id },
      data: {
        rightsRoute: mergedReleaseRoute,
        rightsFlags: mergedReleaseFlags as Prisma.InputJsonValue,
        rightsReason:
          mergedReleaseRoute === decision.route
            ? decision.reason
            : track.release.rightsReason,
        rightsPolicyVersion:
          track.release.rightsPolicyVersion || decision.policyVersion,
        rightsEvaluatedAt: new Date(),
      },
    });

    return decision;
  }

  async assertMarketplaceAllowedForStem(stemId: string) {
    const stem = await prisma.stem.findUnique({
      where: { id: stemId },
      include: {
        track: {
          include: {
            release: {
              select: {
                id: true,
                title: true,
                rightsRoute: true,
              },
            },
          },
        },
      },
    });

    if (!stem) {
      throw new NotFoundException(`Stem ${stemId} not found`);
    }

    const route = this.getMostRestrictiveRoute(
      stem.track.rightsRoute,
      stem.track.release.rightsRoute,
    );

    if (!route) {
      return;
    }

    const actions = getUploadRightsActions(route);
    if (!actions.marketplaceAllowed) {
      throw new ForbiddenException(
        `Marketplace minting is disabled while this release is routed as ${route}.`,
      );
    }
  }

  /**
   * Resolve the effective publication action profile for a set of rights
   * routes (typically a track route + its release route), reusing the same
   * most-restrictive-route selection and route→action mapping that gates
   * marketplace minting. Returns `{ route: null, actions: null }` when no route
   * has been evaluated yet, matching `assertMarketplaceAllowedForStem`'s
   * "no route ⇒ don't block" posture. Consumers that need a specific action
   * (e.g. Punchline eligibility checking `marketplaceAllowed`) read it off the
   * returned profile without re-implementing the rights policy (#480).
   */
  getPublicationActionsForRoutes(
    ...routes: Array<string | null | undefined>
  ): {
    route: UploadRightsRoute | null;
    actions: UploadRightsActionProfile | null;
  } {
    const route = this.getMostRestrictiveRoute(...routes);
    return {
      route,
      actions: route ? getUploadRightsActions(route) : null,
    };
  }

  private async persistReleaseDecision(
    releaseId: string,
    decision: UploadRightsDecision,
  ) {
    const serialized = this.serializeReleaseDecision(decision);

    // One step under the release lock: an upload of official parts, which
    // takes the same lock, sees the release and its tracks before the decision
    // or after it, never in between.
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Release" WHERE "id" = ${releaseId} FOR UPDATE`;
      await tx.release.update({
        where: { id: releaseId },
        data: serialized,
      });
      await tx.track.updateMany({
        where: { releaseId },
        data: {
          rightsRoute: decision.route,
          rightsFlags: decision.flags as Prisma.InputJsonValue,
          rightsReason: decision.reason,
          rightsPolicyVersion: decision.policyVersion,
          rightsEvaluatedAt: new Date(),
        },
      });
    });
    // The artist's own parts that waited for the audio check go on the release
    // as soon as its route takes stems; nothing happens while it does not.
    await releaseHeldOfficialStems(releaseId).catch((error) => {
      console.error(`[Rights] Held official stems of release ${releaseId} could not be released:`, error);
    });
  }

  private serializeReleaseDecision(decision: UploadRightsDecision) {
    return {
      rightsRoute: decision.route,
      rightsFlags: decision.flags as Prisma.InputJsonValue,
      rightsReason: decision.reason,
      rightsPolicyVersion: decision.policyVersion,
      rightsSourceType: decision.sourceType,
      rightsEvaluatedAt: new Date(),
    };
  }

  private serializeTrackDecision(decision: UploadRightsDecision) {
    return {
      rightsRoute: decision.route,
      rightsFlags: decision.flags as Prisma.InputJsonValue,
      rightsReason: decision.reason,
      rightsPolicyVersion: decision.policyVersion,
      rightsEvaluatedAt: new Date(),
    };
  }

  private async getUploaderTier(artistId: string): Promise<string> {
    const trust = await prisma.creatorTrust.findUnique({
      where: { artistId },
      select: { tier: true },
    });

    return (trust?.tier || "new").toLowerCase();
  }

  private async findMetadataConflict(input: {
    releaseId: string;
    artistId: string;
    title?: string | null;
    primaryArtist?: string | null;
  }) {
    const title = input.title?.trim();
    if (!title) {
      return null;
    }

    return prisma.release.findFirst({
      where: {
        id: { not: input.releaseId },
        artistId: { not: input.artistId },
        status: { in: ["ready", "published"] },
        title: { equals: title, mode: "insensitive" },
        ...(input.primaryArtist?.trim()
          ? {
              primaryArtist: {
                equals: input.primaryArtist.trim(),
                mode: "insensitive" as const,
              },
            }
          : {}),
      },
      select: {
        id: true,
        artistId: true,
        title: true,
        primaryArtist: true,
      },
    });
  }

  private parseRoute(value?: string | null): UploadRightsRoute | null {
    if (!value) {
      return null;
    }

    return value as UploadRightsRoute;
  }

  private pickStricterRoute(
    currentRoute: UploadRightsRoute | null,
    nextRoute: UploadRightsRoute,
  ): UploadRightsRoute {
    if (!currentRoute) {
      return nextRoute;
    }

    return compareRouteSeverity(nextRoute, currentRoute) >= 0
      ? nextRoute
      : currentRoute;
  }

  private getMostRestrictiveRoute(
    ...routes: Array<string | null | undefined>
  ): UploadRightsRoute | null {
    let strictestRoute: UploadRightsRoute | null = null;

    for (const rawRoute of routes) {
      const route = this.parseRoute(rawRoute);
      if (!route) {
        continue;
      }
      if (!strictestRoute || compareRouteSeverity(route, strictestRoute) > 0) {
        strictestRoute = route;
      }
    }

    return strictestRoute;
  }

  private parseFlags(value: Prisma.JsonValue | null): UploadRightsFlag[] {
    if (!Array.isArray(value)) {
      return [];
    }

    return value.filter((entry): entry is UploadRightsFlag => typeof entry === "string") as UploadRightsFlag[];
  }
}

function dedupeStrings(...sets: Array<ReadonlyArray<string> | null | undefined>) {
  const values = new Set<string>();
  for (const set of sets) {
    for (const value of set || []) {
      values.add(value);
    }
  }
  return Array.from(values);
}
