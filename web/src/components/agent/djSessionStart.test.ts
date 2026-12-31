import { describe, expect, it } from "vitest";
import { emptyRequest } from "../../lib/agentSessionRequest";
import { planSessionStart, starterRowOf, type SessionSetup } from "./djSessionStart";
import { SESSION_PRESETS } from "./sessionPresetData";
import { testTranslator } from "../../i18n/testTranslator";

const t = testTranslator("Dj");

function setup(overrides: Partial<SessionSetup> = {}): SessionSetup {
    return {
        preset: null,
        request: null,
        sentence: null,
        artists: [],
        seed: null,
        myMix: null,
        rightNowActive: false,
        starter: null,
        energyAdjusted: false,
        tempoAdjusted: false,
        explicit: false,
        fillSimilar: false,
        newArtists: false,
        discovery: "mixed",
        unparsedCount: 0,
        ignored: [],
        ...overrides,
    };
}

describe("planSessionStart", () => {
    it("starts a plain session with no filters and says the DJ is picking", () => {
        const plan = planSessionStart(setup(), t);
        expect(plan.startedFrom).toBe("plain");
        expect(plan.analytics.source).toBe("agent_session_prompt");
        expect(plan.analytics.payload.optionalFilters).toEqual([]);
        expect(plan.toast.message).toBe("Your DJ is picking tracks and will start playing shortly.");
    });

    it("starts from a starter with its row, and names it in the toast", () => {
        const preset = SESSION_PRESETS[0];
        const plan = planSessionStart(
            setup({ preset, starter: { row: starterRowOf(preset), id: preset.intent, edited: true } }), t);
        expect(plan.startedFrom).toBe("preset");
        expect(plan.analytics.source).toBe("agent_session_intent_panel");
        expect(plan.analytics.payload).toMatchObject({ intent: preset.intent, starterId: preset.intent, starterEdited: true });
        expect(plan.toast.message).toBe(`${preset.name} is now guiding the queue.`);
    });

    it("lets My Mix stand for the session and sends only a changed Discovery with it", () => {
        const myMix = { lanes: [] } as unknown as NonNullable<SessionSetup["myMix"]>;
        const plan = planSessionStart(
            setup({ myMix, discovery: "new", newArtists: true, energyAdjusted: true, request: { ...emptyRequest(), energy: "high" } }), t);
        expect(plan.startedFrom).toBe("my_mix");
        expect(plan.preferences).toMatchObject({ myMix: { lanes: [] }, discovery: "new" });
        expect(plan.analytics.payload).toMatchObject({ starterRow: "for_you", starterId: "my_mix" });
        // Filters that My Mix replaces are not counted.
        expect(plan.analytics.payload.optionalFilters).toEqual(["discovery"]);
        expect(plan.toast.message).toBe("My Mix is now guiding the queue.");
    });

    it("counts the optional filters in use, never their values", () => {
        const plan = planSessionStart(
            setup({
                request: { ...emptyRequest(), genres: ["House"], energy: "high", bpm: { min: 118, max: 126 } },
                energyAdjusted: true,
                tempoAdjusted: true,
                explicit: true,
                fillSimilar: true,
                newArtists: true,
                discovery: "familiar",
                sentence: "deep house",
            }), t);
        expect(plan.startedFrom).toBe("prompt");
        expect(plan.analytics.payload.optionalFilters).toEqual([
            "energy",
            "explicit",
            "fill_similar",
            "new_artists",
            "tempo",
            "discovery",
        ]);
        expect(JSON.stringify(plan.analytics.payload)).not.toContain("deep house");
    });

    it("starts from Right now when nothing else steers the session", () => {
        const plan = planSessionStart(setup({ rightNowActive: true }), t);
        expect(plan.startedFrom).toBe("right_now");
        expect(plan.analytics.payload).toMatchObject({ starterRow: "for_you", starterId: "right_now" });
    });
});
