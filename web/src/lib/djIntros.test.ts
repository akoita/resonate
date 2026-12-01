import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    decideDjIntro,
    djIntroLabel,
    EMPTY_DJ_INTRO_PLAN,
    loadDjIntroPlan,
    readDjIntrosEnabled,
    saveDjIntroPlan,
    writeDjIntrosEnabled,
    type DjIntroPlan,
} from "./djIntros";

const intro = { url: "/catalog/tracks/x/intro/audio", durationMs: 8000 };
const track = (id: string, withIntro = true) => ({ id, catalogTrackId: id, djIntro: withIntro ? intro : undefined });

function run(ids: Array<[string, boolean]>, enabled = true) {
    let plan: DjIntroPlan = EMPTY_DJ_INTRO_PLAN;
    const played: string[] = [];
    for (const [id, withIntro] of ids) {
        const decision = decideDjIntro(plan, track(id, withIntro), enabled);
        plan = decision.plan;
        if (decision.play) played.push(id);
    }
    return { played, plan };
}

describe("decideDjIntro (#2796)", () => {
    it("plays the first intro, then waits at least two tracks before the next", () => {
        const { played } = run([["a", true], ["b", true], ["c", true], ["d", true], ["e", true]]);
        expect(played).toEqual(["a", "d"]);
    });

    it("counts tracks without an intro toward the gap", () => {
        const { played } = run([["a", true], ["b", false], ["c", false], ["d", true]]);
        expect(played).toEqual(["a", "d"]);
    });

    it("never plays the same intro twice in a session", () => {
        const { played } = run([["a", true], ["b", false], ["c", false], ["a", true], ["d", true]]);
        expect(played).toEqual(["a", "d"]);
    });

    it("plays nothing when the listener turned intros off, or the track has none", () => {
        expect(run([["a", true], ["b", true]], false).played).toEqual([]);
        expect(run([["a", false]]).played).toEqual([]);
    });
});

describe("intro label", () => {
    it("names the artist, with a plain fallback", () => {
        expect(djIntroLabel({ artist: "Ama", albumArtist: null })).toBe("Intro by Ama");
        expect(djIntroLabel({ artist: " ", albumArtist: "Kofi" })).toBe("Intro by Kofi");
        expect(djIntroLabel({ artist: null, albumArtist: null })).toBe("Artist intro");
    });
});

describe("stored setting and session plan", () => {
    const memoryStorage = () => {
        const items = new Map<string, string>();
        return {
            getItem: (key: string) => items.get(key) ?? null,
            setItem: (key: string, value: string) => void items.set(key, value),
        };
    };
    beforeEach(() => {
        vi.stubGlobal("window", { localStorage: memoryStorage(), sessionStorage: memoryStorage() });
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("falls back to on, and to an empty plan, when storage is unavailable", () => {
        vi.stubGlobal("window", {});
        expect(readDjIntrosEnabled()).toBe(true);
        expect(loadDjIntroPlan()).toEqual(EMPTY_DJ_INTRO_PLAN);
        expect(() => saveDjIntroPlan(EMPTY_DJ_INTRO_PLAN)).not.toThrow();
    });

    it("is on by default and remembers off", () => {
        expect(readDjIntrosEnabled()).toBe(true);
        writeDjIntrosEnabled(false);
        expect(readDjIntrosEnabled()).toBe(false);
        writeDjIntrosEnabled(true);
        expect(readDjIntrosEnabled()).toBe(true);
    });

    it("keeps the intros heard in this tab, and ignores junk", () => {
        saveDjIntroPlan({ played: ["a"], tracksSinceIntro: Number.POSITIVE_INFINITY });
        const plan = loadDjIntroPlan();
        expect(plan.played).toEqual(["a"]);
        expect(decideDjIntro(plan, track("b"), true).play).toBe(true);
        window.sessionStorage.setItem("resonate.dj.introsPlayed", "{nope");
        expect(loadDjIntroPlan()).toEqual(EMPTY_DJ_INTRO_PLAN);
    });
});
