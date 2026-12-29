import { describe, expect, it } from "vitest";
import type { CatalogMatch } from "../shared/api/types";
import {
    initialSelection,
    newMatches,
    pairsToSwap,
    proofOf,
    reviewOf,
    tickedOf,
    toggleAll,
    toggleOne,
    withoutFiles,
} from "./catalogSwapReview";

/** #3180: what the listener reviews before their files give way to the artists' versions. */
function match(trackId: string, over: Partial<CatalogMatch> = {}): CatalogMatch {
    return {
        trackId, catalogTrackId: `t_${trackId}`, releaseId: "lp", title: `Song ${trackId}`, artist: "Zoé",
        releaseTitle: "Night LP", position: null, duration: 200, artworkPath: null,
        own: { title: `Song ${trackId}`, artist: "Zoé", album: null, duration: 200 },
        confidence: "sure", reason: "names", namesDiffer: false, inLibrary: false, ...over,
    };
}

describe("the review", () => {
    const matches = [
        match("single", { releaseId: "s", releaseTitle: "A single" }),
        match("b", { position: 2 }),
        match("doubt", { confidence: "check" }),
        match("a", { position: 1, confidence: "likely" }),
        match("c", { position: null }),
    ];
    const review = reviewOf(matches);

    it("groups by release, the largest first, in the release's order", () => {
        expect(review.groups.map((group) => [group.releaseTitle, group.matches.map((m) => m.trackId)]))
            .toEqual([["Night LP", ["a", "b", "c"]], ["A single", ["single"]]]);
    });

    it("keeps doubts apart, even from their own release", () => {
        expect(review.doubts.map((m) => m.trackId)).toEqual(["doubt"]);
    });

    it("ticks what nobody would doubt, and never a doubt", () => {
        expect([...initialSelection(review)].sort()).toEqual(["a", "b", "c", "single"]);
    });

    it("shows a file once", () => {
        expect(reviewOf([match("a"), match("a", { catalogTrackId: "other" })]).groups[0]!.matches).toHaveLength(1);
    });

    it("sends exactly the ticked lines, doubts included once the listener ticks them", () => {
        const selected = toggleOne(matches[2]!, toggleOne(matches[1]!, initialSelection(review)));
        expect(pairsToSwap(review, selected)).toEqual([
            { trackId: "a", catalogTrackId: "t_a" },
            { trackId: "c", catalogTrackId: "t_c" },
            { trackId: "single", catalogTrackId: "t_single" },
            { trackId: "doubt", catalogTrackId: "t_doubt" },
        ]);
        expect(pairsToSwap(review, new Set())).toEqual([]);
    });

    it("never sends a ticked line that is no longer shown", () => {
        const selected = initialSelection(review);
        expect(pairsToSwap(reviewOf(withoutFiles(matches, new Set(["a", "single"]))), selected).map((pair) => pair.trackId))
            .toEqual(["b", "c"]);
    });
});

describe("ticking", () => {
    const album = [match("a"), match("b")];

    it("says all, some or none", () => {
        expect(tickedOf(album, new Set(["a", "b", "elsewhere"]))).toBe("all");
        expect(tickedOf(album, new Set(["a"]))).toBe("some");
        expect(tickedOf(album, new Set(["elsewhere"]))).toBe("none");
    });

    it("ticks a whole release, unticks it when it was whole, and leaves other lines alone", () => {
        expect([...toggleAll(album, new Set(["a", "x"]))].sort()).toEqual(["a", "b", "x"]);
        expect([...toggleAll(album, new Set(["a", "b", "x"]))]).toEqual(["x"]);
        expect([...toggleOne(album[0]!, new Set(["a"]))]).toEqual([]);
    });
});

describe("what the listener is told about a line", () => {
    it("names the proof only when the names would not convince", () => {
        expect(proofOf(match("a"))).toBeNull();
        expect(proofOf(match("a", { namesDiffer: true }))).toBe("renamed");
        expect(proofOf(match("a", { reason: "sound", namesDiffer: true }))).toBe("sound");
        expect(proofOf(match("a", { reason: "code", namesDiffer: true }))).toBe("code");
        expect(proofOf(match("a", { reason: "sound" }))).toBeNull();
    });
});

describe("Not now", () => {
    it("hides the files it was said for, and no other", () => {
        expect(newMatches([match("a"), match("b")], new Set(["a"])).map((m) => m.trackId)).toEqual(["b"]);
        // Two files of the same song are two lines.
        expect(newMatches([match("a"), match("b", { catalogTrackId: "t_a" })], new Set())).toHaveLength(2);
    });
});
