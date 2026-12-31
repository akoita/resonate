import { getPublicPlaylistAPI, getRelease } from "../../lib/api";
import { resolveCardQueueTracks } from "../../lib/cardQueue";
import { catalogArtistPlaybackTracks } from "../../lib/catalogArtistPlayback";
import type { JumpBackInPlay } from "../../lib/jumpBackIn";
import type { LocalTrack } from "../../lib/localLibrary";
import { publicPlaylistTrackToLocal } from "../../lib/publicPlaylistTracks";
import { queueableTracks } from "../library/trackAvailability";

/** The queue behind a "Jump back in" item, starting where the listener left off. */
export async function resolveJumpBackInPlay(play: JumpBackInPlay, token: string | null): Promise<{
  tracks: LocalTrack[];
  startIndex: number;
  options?: { playlistId: string; publicPlaylist: boolean };
}> {
  const startAt = (tracks: LocalTrack[], trackId?: string) =>
    Math.max(0, trackId ? tracks.findIndex((track) => track.id === trackId) : 0);
  if (play.kind === "release") {
    const tracks = catalogArtistPlaybackTracks([await getRelease(play.releaseId)]);
    return { tracks, startIndex: startAt(tracks, play.resumeTrackId) };
  }
  if (play.kind === "playlist") {
    const playlist = await getPublicPlaylistAPI(play.playlistId, token ?? undefined);
    const tracks = queueableTracks(playlist?.tracks ?? []).map(publicPlaylistTrackToLocal);
    return {
      tracks,
      startIndex: startAt(tracks, play.resumeTrackId),
      options: { playlistId: play.playlistId, publicPlaylist: !play.isOwner },
    };
  }
  const tracks = await resolveCardQueueTracks({
    kind: "artistRef",
    title: play.name,
    artistId: play.artistId,
    name: play.name,
  });
  return { tracks, startIndex: 0 };
}
