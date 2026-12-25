/** What may be shown of a release outside Resonate (#3033): link previews and share images. */
import type { Release } from "./api";
import type { ReleaseImageFormat } from "./releaseShareImage";
import { canonicalPath, safeText } from "./seo";

const PUBLIC_ROUTES = new Set(["LIMITED_MONITORING", "STANDARD_ESCROW", "TRUSTED_FAST_PATH"]);
const isPublicRoute = (route?: string | null) => !route || PUBLIC_ROUTES.has(route);

/** Out, not withdrawn, not held for review, and with at least one track people can play. */
export function isReleaseShareable(release: Pick<Release, "status" | "rightsRoute" | "tracks">): boolean {
  return (
    ["ready", "published"].includes(release.status) &&
    isPublicRoute(release.rightsRoute) &&
    Boolean(release.tracks?.some((track) => (track.contentStatus ?? "clean") === "clean" && isPublicRoute(track.rightsRoute)))
  );
}

export function releaseShareNames(release: Pick<Release, "title" | "primaryArtist" | "artist">): { title: string; artist: string } {
  return {
    title: safeText(release.title, "Release", 120),
    artist: safeText(release.primaryArtist || release.artist?.displayName, "Resonate artist", 80),
  };
}

/** The share image's address. The revision makes chat apps fetch a changed cover again. */
export function releaseImagePath(release: Pick<Release, "id" | "artworkRevision">, format: ReleaseImageFormat): string {
  return `${canonicalPath("release", release.id)}/share-image/${format}?v=${release.artworkRevision ?? 0}`;
}
