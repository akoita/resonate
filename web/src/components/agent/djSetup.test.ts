import { describe, expect, it } from "vitest";
import { emptyRequest, NEW_ARTISTS_CHIP_KEY, SEED_CHIP_KEY } from "../../lib/agentSessionRequest";
import type { AgentMyMixPreferences } from "../../lib/api";
import { initialSetup, PARSE_FAILED_MESSAGE, reduceSetup, type SetupAction, type SetupState } from "./djSetup";
import { SESSION_PRESETS } from "./sessionPresetData";

const focus = SESSION_PRESETS.find((preset) => preset.intent === "Focus")!;
const myMix = { context: { bucket: "evening" } } as unknown as AgentMyMixPreferences;
const seed = { kind: "track" as const, id: "t1", label: "Song" };

function run(actions: SetupAction[], from: SetupState = initialSetup()): SetupState {
    return actions.reduce(reduceSetup, from);
}

describe("reduceSetup", () => {
    it("starts empty, with a live set's stored Fill and Discovery", () => {
        expect(initialSetup()).toMatchObject({ text: "", request: null, fillSimilar: false, discovery: "mixed" });
        expect(initialSetup({ fillSimilar: true, discovery: "new" })).toMatchObject({ fillSimilar: true, discovery: "new" });
    });

    it("reads a typed sentence, then keeps the chips when a later read fails", () => {
        const typed = run([{ type: "text_changed", value: "deep house" }]);
        expect(typed).toMatchObject({ text: "deep house", isParsing: true });
        const parsed = run(
            [
                { type: "parsed", sentence: "deep house", request: { ...emptyRequest(), genres: ["House"] }, artists: [], unparsed: [], ignored: [] },
                { type: "parse_stopped" },
            ],
            typed,
        );
        expect(parsed).toMatchObject({ parsedSentence: "deep house", isParsing: false, request: { genres: ["House"] } });
        const failed = run([{ type: "parse_failed" }], parsed);
        expect(failed.parseError).toBe(PARSE_FAILED_MESSAGE);
        expect(failed.request).toEqual(parsed.request);
    });

    it("clears the filters when the sentence is emptied, so a live session drops them", () => {
        const state = run([{ type: "preset_selected", preset: focus }, { type: "text_changed", value: "  " }]);
        expect(state).toMatchObject({ request: emptyRequest(), activePreset: null, starter: null, isParsing: false });
    });

    it("marks a starter edited when its sentence or chips change, and lets typing replace My Mix", () => {
        const picked = run([{ type: "preset_selected", preset: focus }]);
        expect(picked.starter).toEqual({ row: "moments", id: "Focus", edited: false });
        expect(run([{ type: "text_changed", value: "Focus, low energy, piano" }], picked).starter?.edited).toBe(true);
        expect(run([{ type: "chip_removed", chipKey: "energy" }], picked)).toMatchObject({
            activePreset: null,
            starter: { edited: true },
            request: { energy: null },
        });
        const mix = run([{ type: "my_mix_selected", preferences: myMix }, { type: "text_changed", value: "jazz" }]);
        expect(mix.myMix).toBeNull();
    });

    it("keeps a Fine-tune Energy and Tempo when a starter is picked", () => {
        const state = run([
            { type: "energy_changed", band: "high" },
            { type: "tempo_changed", bpm: { min: 118, max: 126 } },
            { type: "preset_selected", preset: focus },
        ]);
        expect(state.request).toMatchObject({ energy: "high", bpm: { min: 118, max: 126 } });
        expect(state.activePreset).toBe(focus);
    });

    it("removes only the named artist, keeping the sentence, and the seed or New artists chip alone", () => {
        const withArtists: SetupState = {
            ...initialSetup(),
            parsedSentence: "like A and B",
            artists: ["A", "B"],
            request: emptyRequest(),
            seed,
            newArtistsOnly: true,
        };
        expect(run([{ type: "chip_removed", chipKey: "artist:A" }], withArtists)).toMatchObject({
            artists: ["B"],
            parsedSentence: "like A and B",
        });
        expect(run([{ type: "chip_removed", chipKey: SEED_CHIP_KEY }], withArtists)).toMatchObject({ seed: null, artists: ["A", "B"] });
        expect(run([{ type: "chip_removed", chipKey: NEW_ARTISTS_CHIP_KEY }], withArtists)).toMatchObject({ newArtistsOnly: false, seed });
    });

    it("starts over for Right now, More like and My Mix; My Mix keeps the seed", () => {
        const busy = run([{ type: "preset_selected", preset: focus }, { type: "seed_arrived", seed }]);
        expect(run([{ type: "right_now_selected" }], busy)).toMatchObject({
            rightNowSelected: true,
            seed: null,
            activePreset: null,
            text: "",
            starter: { id: "right_now" },
        });
        const other = { kind: "track" as const, id: "t2", label: "Other" };
        expect(run([{ type: "more_like_selected", seed: other }], busy)).toMatchObject({ seed: other, starter: { id: "more_like" } });
        expect(run([{ type: "my_mix_selected", preferences: myMix }], busy)).toMatchObject({ myMix, seed, starter: { id: "my_mix" } });
    });

    it("limits a New artists starter to new artists, under For you", () => {
        expect(run([{ type: "new_artists_selected", preset: focus }])).toMatchObject({
            newArtistsOnly: true,
            activePreset: focus,
            starter: { row: "for_you", id: "new_artists" },
        });
    });

    it("resumes a starter with its stored energy, ignoring Fine-tune, or a plain session's filters", () => {
        const tuned = run([{ type: "energy_changed", band: "high" }]);
        const plan = { sessionId: "s1", label: "Focus", preset: focus, request: { ...emptyRequest(), energy: "medium" as const } };
        expect(run([{ type: "resumed", plan }], tuned)).toMatchObject({ activePreset: focus, request: { energy: "medium" }, energyAdjusted: false });
        const plain = { sessionId: "s2", label: "House", preset: null, request: { ...emptyRequest(), genres: ["House"] } };
        expect(run([{ type: "resumed", plan: plain }], { ...tuned, myMix })).toMatchObject({
            activePreset: null,
            request: { genres: ["House"] },
            myMix: null,
        });
    });

    it("lets a seed replace My Mix and Right now", () => {
        const state = run([{ type: "my_mix_selected", preferences: myMix }, { type: "seed_arrived", seed }]);
        expect(state).toMatchObject({ seed, myMix: null, rightNowSelected: false });
    });
});
