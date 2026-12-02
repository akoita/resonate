/**
 * Canonical credited-artist name resolution (#1492).
 *
 * TWO DISTINCT CONCEPTS — do not conflate them:
 *
 *   1. The ARTIST-MANAGER ACCOUNT (`Artist` row) that uploaded/owns a release.
 *      Its `displayName` is the account label (e.g. "Bouba", "proof") — often a
 *      manager, label, or uploader handle, NOT the name fans should see credited.
 *
 *   2. The CREDITED ARTIST — the real artist a track/release is BY. It lives in
 *      main-role `ReleaseArtistCredit` rows, then the free-text `primaryArtist`,
 *      and (as a scalar override) on the track itself (`Track.artist`).
 *
 * Public/discovery surfaces must display and rank concept #2, never falling back
 * to concept #1's account label unless nothing better exists. Surfaces kept
 * regressing into showing the uploader account's `Artist.displayName` where the
 * credited release artist belongs — so the resolution rule lives HERE, once, and
 * every serializer routes through it instead of re-inlining `a || b || c`.
 *
 * Resolution order (first non-empty wins):
 *   trackArtist → joined main-role credits → primaryArtist → accountDisplayName
 *   → null.
 *
 * The frontend counterpart is `getArtistName` in web/src/lib/catalogDisplay.ts;
 * keep the display rules in step. Identity-based rankings use the resolved
 * `ReleaseArtistCredit.artistId` separately from this display-name helper.
 */

/** Main credit roles that name the artist a release is BY (not features/guests). */
export const MAIN_ARTIST_CREDIT_ROLES = new Set(["main", "primary"]);

/** Trim + collapse internal whitespace; empty/nullish → "". */
export function normalizeCreditName(value?: string | null): string {
  return (value || "").trim().replace(/\s+/g, " ");
}

export interface ResolveCreditedArtistInput {
  /** `Track.artist` scalar override, when a serializer has the track in hand. */
  trackArtist?: string | null;
  /** `ReleaseArtistCredit` rows; only main-role ones name the credited artist. */
  credits?: Array<{ role: string; displayName: string }> | null;
  /** Release free-text `primaryArtist`. */
  primaryArtist?: string | null;
  /** The uploader/manager account label — last resort ONLY. */
  accountDisplayName?: string | null;
}

/**
 * Resolve the credited artist name to display/rank for a track or release.
 * Returns `null` when nothing credits an artist — callers apply their own
 * "Unknown Artist" fallback so this stays composable.
 */
export function resolveCreditedArtistName(
  input: ResolveCreditedArtistInput,
): string | null {
  const trackArtist = normalizeCreditName(input.trackArtist);
  if (trackArtist) return trackArtist;

  const mainCredits = (input.credits || [])
    .filter((credit) => MAIN_ARTIST_CREDIT_ROLES.has(credit.role.toLowerCase()))
    .map((credit) => normalizeCreditName(credit.displayName))
    .filter(Boolean);
  if (mainCredits.length) return mainCredits.join(", ");

  const primaryArtist = normalizeCreditName(input.primaryArtist);
  if (primaryArtist) return primaryArtist;

  const accountDisplayName = normalizeCreditName(input.accountDisplayName);
  if (accountDisplayName) return accountDisplayName;

  return null;
}

/**
 * Resolve every credited artist NAME for a track/release, for surfaces where the
 * uploader/manager account label must never appear (e.g. community cohorts that
 * are keyed and titled by artist). Order: track artist override → each main-role
 * credit (deduped case-insensitively) → `primaryArtist` → `[]`. There is NO
 * account-label fallback: an uncredited track yields no names.
 */
export function resolveCreditedArtistNames(
  input: Omit<ResolveCreditedArtistInput, "accountDisplayName">,
): string[] {
  const trackArtist = normalizeCreditName(input.trackArtist);
  if (trackArtist) return [trackArtist];

  const seen = new Set<string>();
  const mainCredits: string[] = [];
  for (const credit of input.credits || []) {
    if (!MAIN_ARTIST_CREDIT_ROLES.has(credit.role.toLowerCase())) continue;
    const name = normalizeCreditName(credit.displayName);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    mainCredits.push(name);
  }
  if (mainCredits.length) return mainCredits;

  const primaryArtist = normalizeCreditName(input.primaryArtist);
  if (primaryArtist) return [primaryArtist];

  return [];
}

/** Identity attribution follows the public track credit; manager IDs are never a fallback. */
export function resolveCreditedArtistIds(input: Omit<ResolveCreditedArtistInput, "credits"> & {
  credits: Array<{ artistId: string; role: string; displayName: string; identityStatus: string }>;
}): string[] {
  const main = input.credits.filter((credit) => MAIN_ARTIST_CREDIT_ROLES.has(credit.role.toLowerCase()));
  const trackArtist = input.trackArtist?.trim().toLowerCase();
  const mainNames = main.map((credit) => credit.displayName.trim().toLowerCase()).join(", ");
  const matchesMain = Boolean(trackArtist && main.length && (
    trackArtist === mainNames || trackArtist === input.primaryArtist?.trim().toLowerCase()
  ));
  const displayName = resolveCreditedArtistName(input)?.trim().toLowerCase();
  const matching = trackArtist
    ? matchesMain ? main : input.credits.filter((credit) => credit.displayName.trim().toLowerCase() === trackArtist)
    : main.length ? main : input.credits.filter((credit) => credit.displayName.trim().toLowerCase() === displayName);
  return [...new Set(matching.filter((credit) => credit.identityStatus !== "ambiguous").map((credit) => credit.artistId))];
}

/**
 * The one artist profile a displayed credit may link to, or null.
 *
 * A link from an artist's name must open THAT artist: the single credited
 * identity behind the name shown (`resolveCreditedArtistIds`). It is never the
 * release's `artistId`, which is the uploading or managing account; linking
 * that sends listeners to the uploader's empty profile (#1419, and again in
 * Resonance). With no single credited identity, callers link the name to the
 * catalog credit page instead, or show no link.
 */
export function resolveCreditedArtistId(
  input: Parameters<typeof resolveCreditedArtistIds>[0],
): string | null {
  const ids = resolveCreditedArtistIds(input);
  return ids.length === 1 ? ids[0] : null;
}
