import { describe, expect, it } from "vitest";
import type { LocalTrack } from "../shared/player/track";
import { replaceQueueTracks } from "./queueSwaps";

/** #3180: the queue gives a swapped file's place to the artist's version. */
const track = (id: string, source: "local" | "remote" = "local"): LocalTrack => ({
    id, title: id, artist: null, albumArtist: null, album: null, year: null, genre: null, duration: null,
    createdAt: "2026-01-01T00:00:00Z", source,
});
const ids = (queue: LocalTrack[]) => queue.map((item) => item.id);

describe("the queue after a swap", () => {
    const queue = [track("local_a"), track("trk_x", "remote"), track("local_b"), track("local_c")];
    const versions = new Map([["local_a", track("trk_a", "remote")], ["local_c", track("trk_c", "remote")]]);

    it("puts the artist's version at the file's own place", () => {
        const result = replaceQueueTracks(queue, 1, versions);
        expect(ids(result.queue)).toEqual(["trk_a", "trk_x", "local_b", "trk_c"]);
        expect(result).toMatchObject({ currentIndex: 1, changed: true });
        expect(result.queue[0]!.source).toBe("remote");
    });

    it("leaves the song that is playing as it is", () => {
        const result = replaceQueueTracks(queue, 0, versions);
        expect(ids(result.queue)).toEqual(["local_a", "trk_x", "local_b", "trk_c"]);
        expect(result.currentIndex).toBe(0);
    });

    it("does not queue a release twice, and keeps the playing song current", () => {
        const twice = [track("local_a"), track("trk_a", "remote"), track("local_b")];
        const result = replaceQueueTracks(twice, 2, versions);
        expect(ids(result.queue)).toEqual(["trk_a", "local_b"]);
        expect(result.currentIndex).toBe(1);
        // Two files of the same song: one line is left.
        const both = new Map([["local_a", track("trk_a", "remote")], ["local_b", track("trk_a", "remote")]]);
        expect(ids(replaceQueueTracks(twice, -1, both).queue)).toEqual(["trk_a"]);
    });

    it("changes nothing when no queued file was swapped, or nothing is queued", () => {
        const result = replaceQueueTracks(queue, 1, new Map([["local_z", track("trk_z", "remote")]]));
        expect(result).toMatchObject({ changed: false, currentIndex: 1 });
        expect(ids(result.queue)).toEqual(ids(queue));
        expect(replaceQueueTracks([], -1, versions)).toEqual({ queue: [], currentIndex: -1, changed: false });
    });
});
