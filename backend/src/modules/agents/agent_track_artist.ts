import { discoveryArtistKey } from "../recommendations/discovery-policy";
import { resolveCreditedArtistName, resolveCreditedArtistNames } from "../shared/artist_attribution";

/** The diversity-cap key of a track the selector returned, by credited artist (#2092). */
export function selectorTrackArtistKey(track: any, performerCap = false): string {
  return discoveryArtistKey({
    id: track.id,
    artistId: track.release?.artistId ?? null,
    artist: track.artist ?? null,
    release: {
      artistDisplayName: resolveCreditedArtistName({
        trackArtist: track.artist ?? null,
        primaryArtist: track.release?.primaryArtist ?? null,
        accountDisplayName: track.release?.artist?.displayName ?? null,
      }),
      // Request-first: the cap keys on the performer, never the uploader account (#2316).
      ...(performerCap ? { creditedArtistName: creditedNameOf(track) || null } : {}),
    },
  });
}

/** The performer a selector track is credited to, or "" when it has no credit (#2316). */
export function creditedNameOf(track: any): string {
  return (
    resolveCreditedArtistNames({
      trackArtist: track.artist ?? null,
      primaryArtist: track.release?.primaryArtist ?? null,
    })[0] ?? ""
  );
}
