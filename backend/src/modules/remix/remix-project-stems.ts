import { prisma } from "../../db/prisma";
import { RemixEligibilityService } from "./remix-eligibility.service";
import { isFullMixStemType } from "./remix-project-access";

// The source track's stems a remix project may use.

/** The `type:"master"` stem of the release a remix project published. */
export async function resolveMasterStemId(
  publishedReleaseId: string,
): Promise<string | null> {
  const masterStem = await prisma.stem.findFirst({
    where: { type: "master", track: { releaseId: publishedReleaseId } },
    select: { id: true },
  });
  return masterStem?.id ?? null;
}

/**
 * Sibling stems of the source track that satisfy the strict per-stem rule
 * (licensed + not minted non-remixable) and are not full mixdowns. Used by
 * creation hydration (#1312) so a stem-scoped entry still opens a full
 * session. Best-effort: any failure returns [] rather than blocking the
 * already-validated explicit selection.
 */
export async function resolveEligibleSiblingStemIds(
  eligibilityService: RemixEligibilityService,
  userId: string,
  trackId: string,
  excludeStemIds: string[],
): Promise<string[]> {
  try {
    // Track-default eligibility enumerates every stem of the track with its
    // per-stem {licensed, remixable} state in one evaluation.
    const trackEligibility = await eligibilityService.checkEligibility({
      userId,
      trackId,
    });
    if (!trackEligibility.allowed) return [];
    const excluded = new Set(excludeStemIds);
    const stems = await prisma.stem.findMany({
      where: { trackId, isCurrent: true },
      select: { id: true, type: true },
    });
    const typeById = new Map(stems.map((stem) => [stem.id, stem.type]));
    return trackEligibility.stems
      .filter(
        (stem) =>
          !excluded.has(stem.stemId) &&
          stem.licensed &&
          stem.remixable !== false &&
          !isFullMixStemType(typeById.get(stem.stemId)),
      )
      .map((stem) => stem.stemId);
  } catch {
    return [];
  }
}

/**
 * Source-track stems NOT in the project, with the state the studio needs to
 * render the "Also on this track" panel: addable (licensed + remixable),
 * license-required (routes to /stem/[tokenId] for the remix-tier purchase),
 * or honestly blocked. Advisory only — a failing lookup returns [] instead
 * of breaking the studio read.
 */
export async function resolveAvailableStems(
  eligibilityService: RemixEligibilityService,
  userId: string,
  project: {
    sourceTrackId: string;
    secondarySourceTrackId?: string | null;
    stems: Array<{ stemId: string }>;
  },
) {
  // Mashups (#2558): the second source's stems are offered too, each
  // tagged with its track and checked against that track's own rights.
  const trackIds = [
    project.sourceTrackId,
    ...(project.secondarySourceTrackId
      ? [project.secondarySourceTrackId]
      : []),
  ];
  const lists = await Promise.all(
    trackIds.map((trackId) =>
      resolveAvailableTrackStems(eligibilityService, userId, trackId, project.stems),
    ),
  );
  return lists.flat();
}

export async function resolveAvailableTrackStems(
  eligibilityService: RemixEligibilityService,
  userId: string,
  sourceTrackId: string,
  projectStems: Array<{ stemId: string }>,
) {
  const project = { sourceTrackId, stems: projectStems };
  try {
    const trackEligibility = await eligibilityService.checkEligibility({
      userId,
      trackId: project.sourceTrackId,
    });
    const eligibleByStem = new Map(
      trackEligibility.stems.map((stem) => [stem.stemId, stem]),
    );
    const inProject = new Set(project.stems.map((stem) => stem.stemId));
    const stems = await prisma.stem.findMany({
      where: { trackId: project.sourceTrackId, isCurrent: true },
      select: {
        id: true,
        type: true,
        title: true,
        nftMint: { select: { tokenId: true, remixable: true } },
      },
      orderBy: { id: "asc" },
    });
    return stems
      .filter(
        (stem) => !inProject.has(stem.id) && !isFullMixStemType(stem.type),
      )
      .map((stem) => {
        const eligibility = eligibleByStem.get(stem.id);
        const remixable =
          eligibility?.remixable ?? stem.nftMint?.remixable ?? null;
        const licensed = eligibility?.licensed ?? false;
        return {
          stemId: stem.id,
          sourceTrackId,
          type: stem.type,
          title: stem.title,
          // BigInt → string so the studio can link to /stem/[tokenId].
          tokenId: stem.nftMint ? stem.nftMint.tokenId.toString() : null,
          remixable,
          licensed,
          addable:
            trackEligibility.allowed && licensed && remixable !== false,
        };
      });
  } catch {
    return [];
  }
}
