import { getTrack, getTrackIntroAudioUrl } from "./api";
import { catalogTrackToLocal, type LocalTrack } from "./localLibrary";

/**
 * Resolve the AI DJ's picked track ids into a playable queue.
 *
 * Ids are de-duplicated (first occurrence wins, order preserved), looked up in
 * the catalog in parallel, and mapped to remote `LocalTrack`s. A track that
 * fails to load, or that has no stream URL, is skipped so one bad pick never
 * blocks the rest of the set.
 *
 * A track whose artist recorded an intro (#2795) carries it as `djIntro`, so
 * the player can play it just before the track (#2796). Only DJ queues do.
 */
export async function resolveDjQueue(
    trackIds: string[],
    token?: string | null,
): Promise<LocalTrack[]> {
    const uniqueIds = Array.from(new Set(trackIds.filter(Boolean)));
    const resolved = await Promise.all(
        uniqueIds.map(async (trackId) => {
            try {
                const catalogTrack = await getTrack(trackId, token);
                if (!catalogTrack) return null;
                const local = catalogTrackToLocal(catalogTrack);
                const introMs = catalogTrack.introDurationMs;
                return typeof introMs === "number" && introMs > 0
                    ? { ...local, djIntro: { url: getTrackIntroAudioUrl(catalogTrack.id), durationMs: introMs } }
                    : local;
            } catch {
                return null;
            }
        }),
    );
    return resolved.filter((track): track is LocalTrack => Boolean(track?.remoteUrl));
}
