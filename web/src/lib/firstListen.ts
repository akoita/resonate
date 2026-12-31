import type { Release, Track } from "./api";
import { isFullyAiGenerated } from "./fullyAiNotForSale";

/** Songs in the set the Home hero starts (#3026): about half an hour. */
export const FIRST_LISTEN_SIZE = 10;

function canStart(release: Release, track: Track): boolean {
  if (release.withdrawnAt) return false;
  if (track.processingStatus && track.processingStatus !== "complete") return false;
  return !isFullyAiGenerated(track.aiDisclosure ?? release.aiDisclosure);
}

function artistKey(release: Release, track: Track): string {
  return (track.artist || release.primaryArtist || release.artist?.displayName || release.artistId).trim().toLowerCase();
}

/**
 * A short set from the public catalog, one song per release. Each returned
 * release carries only its chosen track, so the shared playback mapper turns
 * the set into a queue.
 *
 * The list is the one the server already limits to what this visitor may see.
 * Songs that can't stream and fully AI-generated ones are left out. A new
 * artist comes before a second song by one already in the set, and the start
 * moves by one release a day, so the same visitor doesn't always hear the same
 * first song. Same day and same catalog: same set, so the covers on screen are
 * the songs that play.
 */
export function firstListenSet(releases: readonly Release[], day: number, size = FIRST_LISTEN_SIZE): Release[] {
  const candidates = releases.flatMap((release) => {
    const track = (release.tracks ?? []).find((item) => canStart(release, item));
    return track ? [{ ...release, tracks: [track] }] : [];
  });
  if (candidates.length === 0) return [];
  const start = ((Math.floor(day) % candidates.length) + candidates.length) % candidates.length;
  const rotated = [...candidates.slice(start), ...candidates.slice(0, start)];
  const heard = new Set<string>();
  const fresh: Release[] = [];
  const repeats: Release[] = [];
  for (const release of rotated) {
    const key = artistKey(release, release.tracks[0]);
    (heard.has(key) ? repeats : fresh).push(release);
    heard.add(key);
  }
  return [...fresh, ...repeats].slice(0, size);
}

export function dayNumber(now: number): number {
  return Math.floor(now / 86_400_000);
}
