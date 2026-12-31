import { describe, expect, it } from "vitest";
import { DJ_SET_SUMMARY_MAX_LENGTH, describeDjSetRequest } from "./agentDjRequestSummary";
import { testTranslator } from "../i18n/testTranslator";

const t = testTranslator("Dj");

describe("describeDjSetRequest (#2312)", () => {
    it("names the seed first", () => {
        expect(
            describeDjSetRequest({
                seed: { kind: "playlist", id: "p1", label: "Late Night Drive" },
                request: { genres: ["house"], moods: [], energy: null, bpm: null },
            }, t),
        ).toBe("From Late Night Drive");
    });

    it("joins the request's genres, moods, energy and tempo", () => {
        expect(
            describeDjSetRequest({
                request: { genres: ["world", "afrobeats"], moods: ["chill"], energy: "high", bpm: { min: 100, max: 120 } },
            }, t),
        ).toBe("World · Afrobeats · Chill mood · High energy · 100–120 BPM");
    });

    it("falls back to the session's genres, mood and energy, deduped and capped", () => {
        expect(
            describeDjSetRequest({ genres: ["jazz", "Jazz", "soul", "funk", "blues"], mood: "warm", energy: "low" }, t),
        ).toBe("Jazz · Soul · Funk · Warm mood · Low energy");
    });

    it("uses the session intent, then a generic line", () => {
        expect(describeDjSetRequest({ sessionIntentName: "Deep focus" }, t)).toBe("Deep focus");
        expect(describeDjSetRequest({}, t)).toBe(t("filter.live"));
        expect(describeDjSetRequest(null, t)).toBe(t("filter.live"));
    });

    it("never reads the typed sentence", () => {
        const text = describeDjSetRequest({ requestText: "something for my private road trip", genres: ["rock"] }, t);
        expect(text).toBe("Rock");
        expect(describeDjSetRequest({ requestText: "only a sentence" }, t)).toBe(t("filter.live"));
    });

    it("caps the length", () => {
        const text = describeDjSetRequest({ seed: { kind: "track", id: "t", label: "x".repeat(200) } }, t);
        expect(text.length).toBeLessThanOrEqual(DJ_SET_SUMMARY_MAX_LENGTH);
        expect(text.endsWith("…")).toBe(true);
    });
});
