import {
  answerAskDj,
  isAskDjAnswerGrounded,
  routeAskDjByRules,
  ASK_DJ_TOPICS,
  sanitizeAskDjRoute,
  ASK_DJ_TEXT_MAX_LENGTH,
} from "../modules/agents/ask_dj";
import type { TrackAbout } from "../modules/catalog/track_about";
import { ASK_DJ_ROUTING_CASES } from "./ask_dj_golden/cases";

function about(overrides: Partial<TrackAbout> = {}): TrackAbout {
  return {
    trackId: "trk-1",
    title: { value: "Night Swim", source: "release" },
    artists: {
      value: [
        { name: "Ama", artistId: "art-1", role: "primary" },
        { name: "Lina", artistId: null, role: "featured" },
      ],
      source: "credits",
    },
    release: { value: { id: "rel-1", title: "Tides" }, source: "release" },
    year: { value: 2024, source: "release" },
    label: { value: "Blue Room", source: "release" },
    genre: { value: "Afrobeat", source: "release" },
    tempoBpm: { value: 118, source: "measurement" },
    key: { value: "A minor", source: "measurement" },
    energy: { value: "medium", source: "measurement" },
    aiDisclosure: { value: "NONE", source: "artist_declaration" },
    artistNote: { value: { artistId: "art-1", name: "Ama", text: "Warm late-night music." }, source: "artist_profile" },
    trackNote: { value: null, source: "artist_note" },
    intro: { value: null, source: "artist_intro" },
    pick: { value: { reasons: ["Matches your Afrobeat mix."], curatedBy: "rules" }, source: "pick_note" },
    show: { value: null, source: "shows" },
    ...overrides,
  };
}

const unknown = (): TrackAbout =>
  about({
    artists: { value: null, source: "credits" },
    release: { value: null, source: "release" },
    year: { value: null, source: "release" },
    label: { value: null, source: "release" },
    genre: { value: null, source: "release" },
    tempoBpm: { value: null, source: "measurement" },
    key: { value: null, source: "measurement" },
    energy: { value: null, source: "measurement" },
    aiDisclosure: { value: null, source: "artist_declaration" },
    artistNote: { value: null, source: "artist_profile" },
    pick: { value: null, source: "pick_note" },
  });

describe("Ask the DJ rules routing (#2773, model off)", () => {
  it.each(ASK_DJ_ROUTING_CASES.map((c) => [c.text, c] as const))("routes %j", (_text, golden) => {
    const route = routeAskDjByRules(golden.text, { sessionLive: golden.sessionLive, hasCurrentTrack: true });
    expect(route.intent).toBe(golden.intent);
    if (golden.topics) {
      if (golden.topics.length === 0) expect(route.topics).toEqual([]);
      for (const topic of golden.topics) expect(route.topics).toContain(topic);
    }
  });

  it("reads at most the bounded sentence", () => {
    const long = `${"la ".repeat(ASK_DJ_TEXT_MAX_LENGTH)} who is this?`;
    expect(routeAskDjByRules(long, { sessionLive: false, hasCurrentTrack: true }).intent).toBe("start");
  });
});

describe("Ask the DJ answers (#2773)", () => {
  it("answers from grounded facts, each line naming its source", () => {
    const lines = answerAskDj(["who", "tempo", "key"], about());
    expect(lines).toEqual([
      { text: "It's by Ama, featuring Lina.", source: "credits" },
      { text: "It runs at about 118 BPM, measured from the full mix.", source: "measurement" },
      { text: "It's in A minor, measured from the full mix.", source: "measurement" },
    ]);
  });

  it.each(["who", "release", "year", "genre", "label", "tempo", "key", "energy", "ai", "why"] as const)(
    "says %s is not known when the fact is unknown (golden)",
    (topic) => {
      const [line] = answerAskDj([topic], unknown());
      expect(line.text).toMatch(/not known/);
      expect(line.source).not.toBeNull();
    },
  );

  it("an About answer never describes the artist beyond their own words", () => {
    const lines = answerAskDj(["about"], about());
    expect(lines.map((line) => line.source)).toEqual(["credits", "release", "release", "measurement", "artist_profile"]);
    expect(lines[4].text).toBe('In Ama\'s own words: "Warm late-night music."');
    const bare = answerAskDj(["about"], unknown());
    expect(bare.map((line) => line.text).join(" ")).toMatch(/not known yet/);
    expect(bare.some((line) => line.source === "artist_profile")).toBe(false);
  });

  it("says who picked it, and never calls a rule-based pick an AI pick", () => {
    expect(answerAskDj(["why"], about())[0].text).toBe("The DJ's rules picked it because: Matches your Afrobeat mix.");
    const ai = about({ pick: { value: { reasons: ["Close to what you saved."], curatedBy: "llm" }, source: "pick_note" } });
    expect(answerAskDj(["why"], ai)[0].text).toMatch(/^The AI DJ picked it/);
  });

  it("answers an About question and then the other facts asked for", () => {
    const lines = answerAskDj(["label", "about"], about());
    expect(lines[0].source).toBe("credits");
    expect(lines[lines.length - 1]).toEqual({ text: "It's released on Blue Room.", source: "release" });
  });

  it("cites the year's own source and no source for an empty measurement", () => {
    const yearOnly = answerAskDj(["about"], unknown());
    expect(yearOnly.find((line) => /not known yet/.test(line.text) && /tempo/.test(line.text))?.source).toBeNull();
    const withYear = answerAskDj(["about"], { ...unknown(), year: { value: 2020, source: "release" } });
    expect(withYear).toContainEqual({ text: "It's released in 2020.", source: "release" });
  });

  it("declines questions the facts cannot answer, and says when nothing is playing", () => {
    expect(answerAskDj([], about())[0]).toEqual({ text: expect.stringMatching(/I can only answer/), source: null });
    expect(answerAskDj(["who"], null)[0].text).toMatch(/Nothing from the catalog is playing/);
  });

  it("states the AI declaration as the artist's", () => {
    expect(answerAskDj(["ai"], about())[0]).toEqual({ text: "The artist declared that no AI was used.", source: "artist_declaration" });
  });
});

describe("Ask the DJ grounding check (#2776)", () => {
  it("holds for every answer the templates can give", () => {
    for (const facts of [about(), unknown(), null]) {
      for (const topic of ASK_DJ_TOPICS) expect(isAskDjAnswerGrounded(answerAskDj([topic], facts), facts)).toBe(true);
      expect(isAskDjAnswerGrounded(answerAskDj([...ASK_DJ_TOPICS], facts), facts)).toBe(true);
      expect(isAskDjAnswerGrounded(answerAskDj([], facts), facts)).toBe(true);
    }
  });

  it("fails a fact stated without a source, or with a source that holds nothing", () => {
    expect(isAskDjAnswerGrounded([{ text: "It's by Ama.", source: null }], about())).toBe(false);
    expect(isAskDjAnswerGrounded([{ text: "It's by Ama.", source: "credits" }, { text: "Made in 1999.", source: null }], about())).toBe(false);
    // A tempo stated while nothing was measured: the source exists but holds no value.
    expect(isAskDjAnswerGrounded([{ text: "It runs at about 120 BPM.", source: "measurement" }], unknown())).toBe(false);
    expect(isAskDjAnswerGrounded([{ text: "It runs at about 118 BPM.", source: "measurement" }], about())).toBe(true);
  });
});

describe("sanitizeAskDjRoute", () => {
  it("keeps only known intents and topics", () => {
    expect(sanitizeAskDjRoute({ intent: "ask", topics: ["who", "gossip", "who", "key", "tempo", "year"] })).toEqual({
      intent: "ask",
      topics: ["who", "key", "tempo"],
    });
    expect(sanitizeAskDjRoute({ intent: "steer", topics: ["who"] })).toEqual({ intent: "steer", topics: [] });
    expect(sanitizeAskDjRoute({ intent: "buy", topics: [] })).toBeNull();
    expect(sanitizeAskDjRoute("ask")).toBeNull();
  });
});

describe("the artist's track note in answers (#2794)", () => {
  it("quotes the note, labelled as the artist's, before their profile text", () => {
    const facts = about({ trackNote: { value: { name: "Ama", text: "Recorded in one take." }, source: "artist_note" } });
    const lines = answerAskDj(["about"], facts);
    const noteIndex = lines.findIndex((line) => line.source === "artist_note");
    const profileIndex = lines.findIndex((line) => line.source === "artist_profile");
    expect(lines[noteIndex]).toEqual({ text: 'Ama on this track: "Recorded in one take."', source: "artist_note" });
    expect(noteIndex).toBeLessThan(profileIndex);
    expect(isAskDjAnswerGrounded(lines, facts)).toBe(true);
  });

  it("says nothing about a note when there is none", () => {
    expect(answerAskDj(["about"], about()).some((line) => line.source === "artist_note")).toBe(false);
  });
});
