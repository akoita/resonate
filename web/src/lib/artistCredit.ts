import type { ArtistProfile } from "./api";

/**
 * The profile name an upload may fill in as the release's artist when the file
 * names nobody (#1492): only when the account said it uploads its own music, or the profile is not an
 * account (`manager`) profile. Otherwise the name may be a label's, not the
 * artist's, so the field starts from the file.
 */
export function suggestedCredit(
  profile: Pick<ArtistProfile, "displayName" | "profileType" | "uploadsFor"> | null | undefined,
): string {
  if (!profile || profile.uploadsFor === "managed") return "";
  const isArtist = profile.uploadsFor === "own"
    || Boolean(profile.profileType && profile.profileType !== "manager");
  return isArtist ? profile.displayName : "";
}
