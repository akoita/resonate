import { acceptModelNote, draftTrackNoteByRules, suggestMoods, type TrackNoteAssistFacts } from "../modules/catalog/track_note_assist";
import { TrackNoteAssistant, trackNoteAssistStrategy, type TrackNoteModelClient } from "../modules/catalog/track_note_assistant";
import { ModelCallGuard } from "../modules/agents/agent_session_parser_guard";

const facts: TrackNoteAssistFacts = {
  title: "Night Swim",
  releaseTitle: "Tides",
  year: 2026,
  genre: "Ambient",
  label: "Quiet House",
  featuring: ["Kofi"],
  tempoBpm: 82,
  key: "A minor",
  energy: "low",
  families: ["ambient-lofi"],
  vocal: null,
  releaseMoods: ["Zen"],
};

const bare: TrackNoteAssistFacts = {
  title: "Untitled 4", releaseTitle: null, year: null, genre: null, label: null, featuring: [],
  tempoBpm: null, key: null, energy: null, families: [], vocal: null, releaseMoods: [],
};

describe("rules draft (#2798)", () => {
  it("writes plain sentences from stored facts only", () => {
    const draft = draftTrackNoteByRules(facts);
    expect(draft.note).toBe(
      "Night Swim, from Tides (2026): a low-energy Ambient / Lo-fi track in A minor, around 82 BPM. Featuring Kofi. Released on Quiet House.",
    );
    expect(draft).toMatchObject({ thin: false, draftedBy: "rules" });
    expect(draft.basis).toEqual(expect.arrayContaining(["release", "measurement", "descriptor", "credits"]));
    // Every number in the draft is a stored fact.
    expect(draft.note.match(/\d+/g)).toEqual(["2026", "82"]);
  });

  it("says when there is little to go on instead of padding", () => {
    const draft = draftTrackNoteByRules(bare);
    expect(draft).toMatchObject({ note: "Untitled 4.", thin: true, moods: [] });
  });

  it("suggests only catalog mood tags the release does not have yet", () => {
    expect(suggestMoods(facts)).toEqual(["Focus", "Late Night"]);
    expect(suggestMoods({ ...facts, energy: "high", families: ["electronic"], releaseMoods: [] })).toEqual(["Hype", "Club"]);
    expect(suggestMoods(bare)).toEqual([]);
  });

  it("stays within the note limit", () => {
    const long = draftTrackNoteByRules({ ...facts, featuring: Array.from({ length: 3 }, (_, i) => "N".repeat(90) + i) });
    expect([...long.note].length).toBeLessThanOrEqual(280);
  });
});

describe("checking a model draft", () => {
  it("accepts a rewrite of the same facts and rejects invented numbers or links", () => {
    expect(acceptModelNote("A slow, low-energy ambient piece from Tides, around 82 BPM, with Kofi.", facts)).toBeTruthy();
    expect(acceptModelNote("Recorded in 1999 in Lagos.", facts)).toBeNull();
    expect(acceptModelNote("Streamed 10000 times.", facts)).toBeNull();
    expect(acceptModelNote("Listen at tides.com", facts)).toBeNull();
    expect(acceptModelNote(42, facts)).toBeNull();
  });
});

describe("TrackNoteAssistant", () => {
  const client = (reply: string) => {
    const draft = jest.fn<ReturnType<TrackNoteModelClient["draft"]>, Parameters<TrackNoteModelClient["draft"]>>(async () => reply);
    return { draft, createClient: () => ({ draft }) };
  };
  const modelEnv = { ARTIST_NOTE_ASSIST_STRATEGY: "model", GOOGLE_AI_API_KEY: "test-key" } as NodeJS.ProcessEnv;

  it("is off unless switched on, and works without a model", async () => {
    expect(trackNoteAssistStrategy({} as NodeJS.ProcessEnv)).toBe("rules");
    const fake = client(JSON.stringify({ note: "Anything." }));
    const assistant = new TrackNoteAssistant({ env: {} as NodeJS.ProcessEnv, createClient: fake.createClient });
    expect(await assistant.draft(facts, "u1")).toMatchObject({ draftedBy: "rules" });
    const noKey = new TrackNoteAssistant({ env: { ARTIST_NOTE_ASSIST_STRATEGY: "model" } as NodeJS.ProcessEnv, createClient: fake.createClient });
    expect(await noKey.draft(facts, "u1")).toMatchObject({ draftedBy: "rules" });
    expect(fake.draft).not.toHaveBeenCalled();
  });

  it("uses a checked model draft and keeps the rules' mood tags", async () => {
    const fake = client(JSON.stringify({ note: "A low-energy ambient piece from Tides, around 82 BPM, with Kofi." }));
    const assistant = new TrackNoteAssistant({ env: modelEnv, createClient: fake.createClient, logger: { warn: jest.fn() } });
    const draft = await assistant.draft(facts, "u1");
    expect(draft).toMatchObject({ draftedBy: "model", note: "A low-energy ambient piece from Tides, around 82 BPM, with Kofi.", moods: ["Focus", "Late Night"] });
    expect(fake.draft.mock.calls[0][0].prompt).not.toContain("releaseMoods");
  });

  it("falls back to rules when the model invents a fact, and skips the model when there is little to go on", async () => {
    const fake = client(JSON.stringify({ note: "Recorded live in 1999." }));
    const assistant = new TrackNoteAssistant({ env: modelEnv, createClient: fake.createClient, logger: { warn: jest.fn() } });
    expect(await assistant.draft(facts, "u1")).toMatchObject({ draftedBy: "rules" });
    fake.draft.mockClear();
    expect(await assistant.draft(bare, "u1")).toMatchObject({ draftedBy: "rules", thin: true });
    expect(fake.draft).not.toHaveBeenCalled();
  });

  it("stops calling the model once the daily limit is reached", async () => {
    const fake = client(JSON.stringify({ note: "A low-energy piece from Tides." }));
    const guard = new ModelCallGuard<string>({ userDaily: 1, userBurst: 10, globalDaily: 100 });
    const assistant = new TrackNoteAssistant({ env: modelEnv, createClient: fake.createClient, guard, logger: { warn: jest.fn() } });
    expect(await assistant.draft(facts, "u1")).toMatchObject({ draftedBy: "model" });
    expect(await assistant.draft({ ...facts, title: "Second" }, "u1")).toMatchObject({ draftedBy: "rules" });
    expect(fake.draft).toHaveBeenCalledTimes(1);
  });
});
