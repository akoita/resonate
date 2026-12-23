import type { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";

/**
 * A release needs an `Artist` row, so a listener who makes music with AI gets
 * one of this type (#3000). It only holds their generated tracks: the account
 * stays a listener, with no artist tools, until its owner sets up an artist
 * profile, which turns the same row into a "manager" profile.
 */
export const CREATOR_PROFILE_TYPE = "creator";

/** Profiles that make their account an artist. */
export const ARTIST_ACCOUNT_WHERE = {
  profileType: { not: CREATOR_PROFILE_TYPE },
} satisfies Prisma.ArtistWhereInput;

/** The profile that holds what this account generates: its own, or a new creator one. */
export async function resolveGenerationProfile(userId: string) {
  return prisma.artist.upsert({
    where: { userId },
    update: {},
    create: { userId, displayName: "AI Creator", profileType: CREATOR_PROFILE_TYPE },
  });
}
