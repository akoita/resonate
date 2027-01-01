import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import {
  compareRouteSeverity,
  getUploadRightsActions,
  type UploadRightsRoute,
} from "../rights/upload-rights-policy";
import { currentCatalogScope } from "../../db/catalog_scope";
import { PLEDGE_OPEN_ARTIST_AUTHORITY_STATUSES } from "./catalog-release-fields";

// Who may see or stream a release, from its rights route and status.

/** Whether the signed-in caller chose to see fully AI-generated music while browsing; never for a visitor. */
export async function viewerShowsAiGeneratedMusic(): Promise<boolean> {
  const viewerUserId = currentCatalogScope()?.viewerUserId;
  if (!viewerUserId) return false;
  const settings = await prisma.listenerTasteMemorySettings.findUnique({
    where: { userId: viewerUserId },
    select: { showAiGeneratedMusic: true },
  });
  return settings?.showAiGeneratedMusic ?? false;
}

export function parseRightsRoute(value?: string | null): UploadRightsRoute | null {
  if (!value) {
    return null;
  }

  return value as UploadRightsRoute;
}

/**
 * "Support a show" means a fan can pledge right now: an active campaign with
 * artist authority and escrow linkage. Campaigns follow resolved public
 * credits; legacy releases without credits can still use their manager
 * profile, and an ambiguous credit cannot make a campaign appear to belong to
 * an unverified artist identity. Null when no artist qualifies.
 */
export function pledgeOpenCampaignWhere(
  credits: Array<{ artistId: string | null; identityStatus: string }>,
  releaseArtistId: string | null,
): Prisma.ShowCampaignWhereInput | null {
  const artistIds = Array.from(
    new Set(
      [
        ...credits.filter((credit) => credit.identityStatus !== "ambiguous").map((credit) => credit.artistId),
        ...(credits.length === 0 ? [releaseArtistId] : []),
      ].filter((artistId): artistId is string => Boolean(artistId)),
    ),
  );
  if (artistIds.length === 0) return null;
  return {
    artistId: { in: artistIds },
    status: "active",
    artistAuthorityStatus: { in: PLEDGE_OPEN_ARTIST_AUTHORITY_STATUSES },
    contractAddress: { not: null },
    contractCampaignId: { not: null },
  };
}

export function getMostRestrictiveRoute(...routes: Array<string | null | undefined>): UploadRightsRoute | null {
  let strictestRoute: UploadRightsRoute | null = null;

  for (const rawRoute of routes) {
    const route = parseRightsRoute(rawRoute);
    if (!route) {
      continue;
    }
    if (!strictestRoute || compareRouteSeverity(route, strictestRoute) > 0) {
      strictestRoute = route;
    }
  }

  return strictestRoute;
}

export function isPubliclyVisible(route?: string | null): boolean {
  const parsedRoute = parseRightsRoute(route);
  if (!parsedRoute) {
    return true;
  }

  return getUploadRightsActions(parsedRoute).publicVisible;
}

export function isStreamingAllowed(route?: string | null): boolean {
  const parsedRoute = parseRightsRoute(route);
  if (!parsedRoute) {
    return true;
  }

  return getUploadRightsActions(parsedRoute).streamingAllowed;
}
