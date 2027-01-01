import { BadRequestException } from "@nestjs/common";
import { Prisma, type Artist } from "@prisma/client";
import { normalizeCreditName } from "../shared/artist_attribution";
import { isUnclaimedPublicArtistProfile, splitFeaturedArtists } from "./catalog-release-fields";
import type { ReleaseArtistCreditInput } from "./catalog.types";

// The artists a release credits, and their public profiles.

export async function syncReleaseArtistCredits(
  tx: Prisma.TransactionClient,
  input: {
    releaseId: string;
    managerArtistId: string;
    primaryArtist?: string | null;
    featuredArtists?: string[] | string | null;
    artistCredits?: ReleaseArtistCreditInput[] | null;
  },
) {
  const managerArtist = await tx.artist.findUnique({
    where: { id: input.managerArtistId },
    select: { id: true, displayName: true, uploadsFor: true },
  });
  if (!managerArtist) {
    throw new BadRequestException("Release manager artist profile was not found");
  }

  const explicitCredits = (input.artistCredits || [])
    .map((credit, index) => ({
      role: normalizeCreditName(credit.role || "featured").toLowerCase() || "featured",
      displayName: normalizeCreditName(credit.displayName),
      artistId: credit.artistId?.trim() || null,
      sortOrder: credit.sortOrder ?? index,
    }))
    .filter((credit) => credit.displayName || credit.artistId);

  const primaryDisplayName = normalizeCreditName(input.primaryArtist) || managerArtist.displayName;
  const fallbackCredits: ReleaseArtistCreditInput[] = [
    {
      role: "main",
      displayName: primaryDisplayName,
      sortOrder: 0,
    },
    ...splitFeaturedArtists(input.featuredArtists).map((displayName, index) => ({
      role: "featured",
      displayName,
      sortOrder: index + 1,
    })),
  ];
  const credits = explicitCredits.length > 0 ? explicitCredits : fallbackCredits;

  await tx.releaseArtistCredit.deleteMany({ where: { releaseId: input.releaseId } });
  for (const credit of credits) {
    let artist: Artist | null;
    let identityStatus: "selected" | "created" | "inferred" | "ambiguous";
    if (credit.artistId) {
      artist = await tx.artist.findUnique({ where: { id: credit.artistId } });
      identityStatus = "selected";
      if (artist && (artist.profileType !== "public_artist" || artist.userId !== null)) {
        throw new BadRequestException("Release credits must select a public artist profile");
      }
    } else {
      const resolution = await findOrCreatePublicArtistProfile(
        tx,
        credit.displayName || managerArtist.displayName,
        managerArtist.uploadsFor === "own" ? managerArtist.id : null,
      );
      artist = resolution.artist;
      identityStatus = resolution.identityStatus;
    }
    if (!artist) {
      throw new BadRequestException("Release artist credit must reference an existing artist profile");
    }
    const displayName = normalizeCreditName(credit.displayName) || artist.displayName;
    await tx.releaseArtistCredit.create({
      data: {
        releaseId: input.releaseId,
        artistId: artist.id,
        role: credit.role,
        displayName,
        identityStatus,
        sortOrder: credit.sortOrder ?? 0,
      },
    });
  }
}

export async function findOrCreatePublicArtistProfile(
  tx: Prisma.TransactionClient,
  displayName: string,
  /** The uploader's account profile when it is the artist: its name is no sign of a second artist. */
  ownAccountArtistId: string | null,
) {
  const normalizedDisplayName = normalizeCreditName(displayName);
  if (!normalizedDisplayName) {
    throw new BadRequestException("Release artist credit name is required");
  }

  const matches = await tx.artist.findMany({
    where: {
      displayName: { equals: normalizedDisplayName, mode: "insensitive" },
      ...(ownAccountArtistId ? { id: { not: ownAccountArtistId } } : {}),
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  if (matches.length === 1 && matches[0].profileType === "public_artist" && matches[0].userId === null) {
    return { artist: matches[0], identityStatus: "inferred" as const };
  }

  // Same-name profiles that the catalog created from a credit name alone and
  // nobody has claimed carry no evidence of being different people, so they
  // are one artist: reuse the oldest instead of minting another duplicate
  // (which made every later credit ambiguous and dropped the artist from
  // identity-keyed rankings). A manager account, a claimed profile, or two
  // different reference identifiers under the name is such evidence, and the
  // credit stays ambiguous for operator review; it still reuses the oldest
  // unclaimed profile so the set of duplicates stops growing.
  const unclaimed = matches.filter(isUnclaimedPublicArtistProfile);
  if (unclaimed.length > 0) {
    const referenceIds = new Set(
      unclaimed.map((match) => match.musicbrainzArtistId).filter(Boolean),
    );
    const sameArtist = unclaimed.length === matches.length && referenceIds.size <= 1;
    return {
      artist: unclaimed[0],
      identityStatus: sameArtist ? "inferred" as const : "ambiguous" as const,
    };
  }

  const artist = await tx.artist.create({
    data: {
      displayName: normalizedDisplayName,
      profileType: "public_artist",
      claimStatus: "unclaimed",
    },
  });
  return {
    artist,
    identityStatus: matches.length > 0 ? "ambiguous" as const : "created" as const,
  };
}
