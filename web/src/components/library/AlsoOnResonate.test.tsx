import { describe, expect, it, vi } from "vitest";

vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({ token: null }) }));
vi.mock("../../lib/localLibrary", () => ({ getTrack: vi.fn(), saveTrackMetadataAuthenticated: vi.fn() }));

import { newMatches } from "./AlsoOnResonate";

/** #3081: the line in the Library comes back only for songs not declined yet. */
describe("songs also on Resonate", () => {
    const match = (trackId: string, catalogTrackId: string) => ({
        trackId, catalogTrackId, releaseId: "r", title: "Song", artist: "A", releaseTitle: "Album",
    });

    it("names a release once, even for two copies of the song", () => {
        expect(newMatches([match("a", "t1"), match("b", "t1"), match("c", "t2")], new Set()).map((m) => m.trackId)).toEqual(["a", "c"]);
    });

    it("leaves out what the listener said Not now to", () => {
        expect(newMatches([match("a", "t1"), match("c", "t2")], new Set(["t1"])).map((m) => m.trackId)).toEqual(["c"]);
    });
});
