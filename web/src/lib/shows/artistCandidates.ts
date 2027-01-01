import type { Release } from "../api";

export type CatalogArtistCandidate = {
  optionId: string;
  artistId: string | null;
  name: string;
  releaseCount: number;
  latestReleaseTitle: string;
  artworkUrl?: string | null;
};

export function normalizedArtistCredit(value?: string | null) {
  return (value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function mainReleaseCredits(release: Pick<Release, "artistCredits">) {
  return (release.artistCredits || [])
    .filter((credit) => ["main", "primary"].includes(credit.role.toLowerCase()))
    .sort((left, right) => left.sortOrder - right.sortOrder || left.displayName.localeCompare(right.displayName));
}

function releaseArtistCreditName(release: Pick<Release, "primaryArtist" | "artist" | "artistCredits">) {
  const mainCredits = mainReleaseCredits(release).map((credit) => credit.displayName.trim()).filter(Boolean);
  if (mainCredits.length > 0) return mainCredits.join(", ");
  return release.primaryArtist?.trim() || release.artist?.displayName?.trim() || "Unknown Artist";
}

export function releaseCreditProfileId(release: Pick<Release, "primaryArtist" | "artist" | "artistCredits">) {
  const mainCredit = mainReleaseCredits(release)[0];
  if (mainCredit?.artistId) return mainCredit.artistId;

  const profileId = release.artist?.id || null;
  if (!profileId) return null;

  const primaryArtist = normalizedArtistCredit(release.primaryArtist);
  const profileName = normalizedArtistCredit(release.artist?.displayName);
  return !primaryArtist || primaryArtist === profileName ? profileId : null;
}

export function catalogArtistOptionId(candidate: Pick<CatalogArtistCandidate, "artistId" | "name">) {
  if (candidate.artistId) return `profile:${candidate.artistId}`;
  return `credit:${normalizedArtistCredit(candidate.name)}`;
}

export function buildCatalogArtistCandidates(releases: Release[]): CatalogArtistCandidate[] {
  const byArtist = new Map<string, CatalogArtistCandidate>();

  for (const release of releases) {
    const mainCredits = mainReleaseCredits(release);
    const credits = mainCredits.length > 0
      ? mainCredits.map((credit) => ({
          name: credit.displayName.trim(),
          artistId: credit.artistId || credit.artist?.id || null,
        }))
      : [{
          name: releaseArtistCreditName(release),
          artistId: releaseCreditProfileId(release),
        }];

    for (const credit of credits) {
      const name = credit.name || "Unknown Artist";
      const artistId = credit.artistId;
      const optionId = catalogArtistOptionId({ artistId, name });
      const existing = byArtist.get(optionId);

      if (existing) {
        existing.releaseCount += 1;
        if (!existing.artworkUrl && release.artworkUrl) existing.artworkUrl = release.artworkUrl;
        continue;
      }

      byArtist.set(optionId, {
        optionId,
        artistId,
        name,
        releaseCount: 1,
        latestReleaseTitle: release.title,
        artworkUrl: release.artworkUrl,
      });
    }
  }

  return Array.from(byArtist.values()).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Return the selectable canonical artist options credited to a release.
 * Ambiguous credits cannot ground a source release. The legacy release-owner
 * path remains valid when it matches the release's primary-artist metadata.
 */
export function sourceReleaseArtistOptionIds(
  release: Release | undefined,
  candidates: CatalogArtistCandidate[],
): string[] {
  if (!release || release.withdrawnAt || !["ready", "published"].includes(release.status)) return [];

  const mainCredits = mainReleaseCredits(release);
  const acceptedIds = new Set<string>();
  if (mainCredits.length === 0) {
    for (const candidate of buildCatalogArtistCandidates([release])) {
      acceptedIds.add(candidate.optionId);
    }
  } else {
    for (const credit of mainCredits) {
      if (credit.identityStatus === "ambiguous") continue;
      acceptedIds.add(catalogArtistOptionId({
        artistId: credit.artistId || credit.artist?.id || null,
        name: credit.displayName,
      }));
    }

    const primaryArtist = normalizedArtistCredit(release.primaryArtist);
    const releaseArtistName = normalizedArtistCredit(release.artist?.displayName);
    const releaseArtistId = release.artist?.id || release.artistId || null;
    if (releaseArtistId && (!primaryArtist || primaryArtist === releaseArtistName)) {
      acceptedIds.add(`profile:${releaseArtistId}`);
    }
  }

  return candidates.filter((candidate) => acceptedIds.has(candidate.optionId)).map((candidate) => candidate.optionId);
}

export function sourceReleaseIdForArtistChoice(
  sourceReleaseId: string | null | undefined,
  associatedArtistOptionIds: string[],
  selectedArtistOptionId: string,
): string | null {
  return sourceReleaseId && associatedArtistOptionIds.includes(selectedArtistOptionId)
    ? sourceReleaseId
    : null;
}
