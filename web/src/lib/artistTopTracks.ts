import type { LocalTrack } from "./localLibrary";

/**
 * The tracks an artist page opens with (#3029). Tracks that listeners are
 * playing now come first, in trending order; the rest keep the release order,
 * newest first. `popular` says whether any listening data backs the order, so
 * the page never calls a plain list "popular".
 */
export function artistTopTracks(
  tracks: LocalTrack[],
  trendingTrackIds: readonly string[],
  limit = 5,
): { tracks: LocalTrack[]; popular: boolean } {
  const rank = new Map(trendingTrackIds.map((id, index) => [id, index]));
  const position = (track: LocalTrack) => rank.get(track.catalogTrackId ?? track.id) ?? Number.POSITIVE_INFINITY;
  const ranked = tracks.filter((track) => Number.isFinite(position(track))).sort((a, b) => position(a) - position(b));
  const rest = tracks.filter((track) => !Number.isFinite(position(track)));
  return { tracks: [...ranked, ...rest].slice(0, limit), popular: ranked.length > 0 };
}
