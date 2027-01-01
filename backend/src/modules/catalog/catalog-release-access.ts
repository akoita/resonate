import { ForbiddenException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { hasReleaseManagementAccess } from "../management/management-access";
import { SOURCE_STEM_TYPES } from "./catalog-release-fields";

export function releaseHasOnlySourceAudio(
  release: { tracks?: Array<{ stems?: Array<{ type?: string | null }> }> },
) {
  const stems = release.tracks?.flatMap((track) => track.stems ?? []) ?? [];
  return stems.length > 0 && stems.every((stem) =>
    SOURCE_STEM_TYPES.has(String(stem.type || "").toLowerCase()),
  );
}

export async function lockManagedRelease(
  tx: Prisma.TransactionClient,
  releaseId: string,
  userId: string,
  action: "catalog_owner" | "catalog_metadata" | "catalog_media" | "track_metadata",
) {
  await tx.$queryRaw`SELECT "id" FROM "Release" WHERE "id" = ${releaseId} FOR UPDATE`;
  if (!(await hasReleaseManagementAccess(userId, releaseId, action, tx))) {
    throw new ForbiddenException("Not authorized to manage this release");
  }
}
