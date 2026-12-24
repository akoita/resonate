import { describe, expect, it } from "vitest";
import type { AgentSessionRequest } from "./api";
import {
  artistChips,
  seedChips,
  chipsFromRequest,
  coverageLine,
  emptyRequest,
  hasFilters,
  ignoredKeyLabels,
  NEW_ARTISTS_CHIP_KEY,
  newArtistsChips,
  removeArtistChip,
  readTempoDraft,
  removeChip,
  requestFilterKeys,
  requestFromPreset,
  setBpm,
  setEnergy,
  trackIdsAt,
  upcomingDjIndices,
} from "./agentSessionRequest";
import { testTranslator } from "../i18n/testTranslator";

const t = testTranslator("Dj");

const request: AgentSessionRequest = {
  genres: ["deep house", "house"],
  moods: ["warm"],
  energy: "medium",
  bpm: { min: 120, max: 125 },
};

describe("chipsFromRequest", () => {
  it("lists genre, mood, energy and tempo chips with stable keys", () => {
    expect(chipsFromRequest(request, t)).toEqual([
      { key: "genre:deep house", kind: "genre", label: "Deep house" },
      { key: "genre:house", kind: "genre", label: "House" },
      { key: "mood:warm", kind: "mood", label: "Warm mood" },
      { key: "energy", kind: "energy", label: "Medium energy" },
      { key: "bpm", kind: "bpm", label: "120–125 BPM" },
    ]);
  });

  it("words one-sided tempo ranges and skips an open range", () => {
    const only = (bpm: AgentSessionRequest["bpm"]) =>
      chipsFromRequest({ ...emptyRequest(), bpm }, t).map((chip) => chip.label);
    expect(only({ min: null, max: 125 })).toEqual(["under 125 BPM"]);
    expect(only({ min: 120, max: null })).toEqual(["over 120 BPM"]);
    expect(only({ min: null, max: null })).toEqual([]);
  });

  it("returns no chips for a missing request", () => {
    expect(chipsFromRequest(null, t)).toEqual([]);
    expect(chipsFromRequest(undefined, t)).toEqual([]);
  });
});

describe("removeChip and setEnergy", () => {
  it("removes one genre, one mood, the energy, or the tempo", () => {
    expect(removeChip(request, "genre:house").genres).toEqual(["deep house"]);
    expect(removeChip(request, "mood:warm").moods).toEqual([]);
    expect(removeChip(request, "energy").energy).toBeNull();
    expect(removeChip(request, "bpm").bpm).toBeNull();
  });

  it("leaves the request unchanged for an unknown key and never mutates", () => {
    expect(removeChip(request, "nope")).toBe(request);
    removeChip(request, "genre:house");
    expect(request.genres).toEqual(["deep house", "house"]);
  });

  it("replaces or clears the energy band", () => {
    expect(setEnergy(request, "high").energy).toBe("high");
    expect(setEnergy(request, null).energy).toBeNull();
  });
});

describe("requestFromPreset", () => {
  it("turns a preset into the filters it already stands for", () => {
    expect(
      requestFromPreset({
        searchVibes: ["Bass", "Club", "Trap"],
        preferences: { mood: "Hype", energy: "high" },
      }),
    ).toEqual({ genres: ["Bass", "Club", "Trap"], moods: ["Hype"], energy: "high", bpm: null });
  });

  it("uses the starter's own request when it has one, as a copy", () => {
    const own = { genres: [], moods: ["Club"], energy: "high" as const, bpm: { min: 121, max: 127 } };
    const result = requestFromPreset({ searchVibes: [], preferences: { mood: "Club" }, request: own });
    expect(result).toEqual(own);
    result.moods.push("Warm");
    result.bpm!.min = 100;
    expect(own).toEqual({ genres: [], moods: ["Club"], energy: "high", bpm: { min: 121, max: 127 } });
  });

  it("omits a mood and energy the preset does not set", () => {
    expect(requestFromPreset({ searchVibes: ["Jazz"], preferences: {} })).toEqual({
      genres: ["Jazz"],
      moods: [],
      energy: null,
      bpm: null,
    });
  });

  it("copies the genres instead of sharing the preset's array", () => {
    const vibes = ["Jazz"];
    const result = requestFromPreset({ searchVibes: vibes, preferences: {} });
    result.genres.push("Soul");
    expect(vibes).toEqual(["Jazz"]);
  });
});

describe("hasFilters and requestFilterKeys", () => {
  it("is false for a missing or empty request", () => {
    expect(hasFilters(null)).toBe(false);
    expect(hasFilters(emptyRequest())).toBe(false);
    expect(hasFilters({ ...emptyRequest(), bpm: { min: null, max: null } })).toBe(false);
  });

  it("is true when any filter is set", () => {
    expect(hasFilters({ ...emptyRequest(), genres: ["house"] })).toBe(true);
    expect(hasFilters({ ...emptyRequest(), energy: "low" })).toBe(true);
    expect(hasFilters({ ...emptyRequest(), bpm: { min: 90, max: null } })).toBe(true);
  });

  it("lists only the kinds of filter in use, never values", () => {
    expect(requestFilterKeys(request)).toEqual(["genres", "moods", "energy", "bpm"]);
    expect(requestFilterKeys({ ...emptyRequest(), energy: "high" })).toEqual(["energy"]);
    expect(requestFilterKeys(null)).toEqual([]);
  });
});

describe("ignoredKeyLabels", () => {
  it("names the filters a listening session does not use, once each", () => {
    expect(
      ignoredKeyLabels(["keys", "requiredStems", "licenseType", "maxTotalUsd", "maxPerItemUsd", "verifiedHumanOnly"], t),
    ).toEqual(["key", "stems", "license", "price", "verified human only"]);
  });
});

describe("coverageLine", () => {
  it("says every pick matched when there are no gaps", () => {
    expect(coverageLine({ picks: 5, gaps: [] }, request, t)).toEqual({
      kind: "full",
      text: "All picks matched your request",
    });
  });

  it("explains partial gaps using the request's own wording", () => {
    expect(
      coverageLine(
        {
          picks: 5,
          gaps: [
            { filter: "bpm", matched: 1 },
            { filter: "genres", matched: 0 },
          ],
        },
        request, t),
    ).toEqual({
      kind: "partial",
      text: "Only 1 of 5 picks matched 120–125 BPM · None of the 5 picks matched deep house, house",
    });
  });

  it("is honest when nothing matched any filter", () => {
    const genreOnly: AgentSessionRequest = { genres: ["World"], moods: [], energy: null, bpm: null };
    expect(coverageLine({ picks: 5, gaps: [{ filter: "genres", matched: 0 }] }, genreOnly, t)).toEqual({
      kind: "none",
      text: "Nothing in the catalog matched World yet \u2014 playing the closest picks",
    });
  });

  describe("request-first notes (#2316)", () => {
    it("says how many tracks match when the catalog could not fill the set", () => {
      expect(coverageLine({ picks: 8, gaps: [], shortfallReason: "catalog_short" }, request, t)).toEqual({
        kind: "full",
        text: "8 new tracks match your request",
      });
      expect(coverageLine({ picks: 1, gaps: [], shortfallReason: "catalog_short" }, request, t)).toEqual({
        kind: "full",
        text: "1 new track matches your request",
      });
    });

    it("keeps the filter gaps and adds the short set after them", () => {
      expect(
        coverageLine({ picks: 5, gaps: [{ filter: "bpm", matched: 1 }], shortfallReason: "catalog_short" }, request, t)?.text,
      ).toBe("Only 1 of 5 picks matched 120–125 BPM \u00B7 5 new tracks match your request");
    });

    it("names the artist the DJ let repeat because nothing else matched", () => {
      expect(
        coverageLine({ picks: 8, gaps: [], capRelaxed: { artists: 1, top: { artist: "Fabolous", tracks: 3 } } }, request, t)?.text,
      ).toBe("All picks matched your request \u00B7 3 from Fabolous: the catalog has few matches");
      expect(coverageLine({ picks: 8, gaps: [], capRelaxed: { artists: 2 } }, request, t)?.text).toBe(
        "All picks matched your request \u00B7 Some artists repeat: the catalog has few matches",
      );
    });

    it("puts the short set, the cap note and what was held back on one line, in that order", () => {
      expect(
        coverageLine(
          {
            picks: 8,
            gaps: [],
            shortfallReason: "catalog_short",
            capRelaxed: { artists: 1, top: { artist: "Fabolous", tracks: 3 } },
            heldBack: { variety: 0, explicit: 1 },
          },
          request, t)?.text,
      ).toBe("8 new tracks match your request \u00B7 3 from Fabolous: the catalog has few matches \u00B7 1 more held back: 1 explicit");
    });

    it("also speaks for a seeded session whose request has no filter chips, and stays silent otherwise", () => {
      const empty: AgentSessionRequest = { genres: [], moods: [], energy: null, bpm: null };
      expect(coverageLine({ picks: 4, gaps: [], shortfallReason: "catalog_short" }, empty, t)?.text).toBe(
        "4 new tracks match your request",
      );
      expect(coverageLine({ picks: 4, gaps: [] }, empty, t)).toBeNull();
    });
  });

  it("adds what was held back, by reason, to the same single line", () => {
    expect(coverageLine({ picks: 7, gaps: [], heldBack: { variety: 1, explicit: 1 } }, request, t)).toEqual({
      kind: "full",
      text: "All picks matched your request \u00B7 2 more held back: 1 for variety, 1 explicit",
    });
    expect(coverageLine({ picks: 5, gaps: [{ filter: "bpm", matched: 1 }], heldBack: { variety: 0, explicit: 3 } }, request, t)).toEqual({
      kind: "partial",
      text: "Only 1 of 5 picks matched 120–125 BPM \u00B7 3 more held back: 3 explicit",
    });
    const genreOnly: AgentSessionRequest = { genres: ["World"], moods: [], energy: null, bpm: null };
    expect(
      coverageLine({ picks: 5, gaps: [{ filter: "genres", matched: 0 }], heldBack: { variety: 2, explicit: 0 } }, genreOnly, t)?.text,
    ).toBe("Nothing in the catalog matched World yet \u2014 playing the closest picks \u00B7 2 more held back: 2 for variety");
    expect(coverageLine({ picks: 5, gaps: [], heldBack: { variety: 0, explicit: 0 } }, request, t)?.text).toBe(
      "All picks matched your request",
    );
    expect(coverageLine({ picks: 5, gaps: [], heldBack: { variety: 1, explicit: 0 } }, request, t)?.text).not.toContain("\n");
  });

  it("drops gaps for filters that were removed and handles no coverage", () => {
    const withoutBpm = removeChip(request, "bpm");
    expect(coverageLine({ picks: 5, gaps: [{ filter: "bpm", matched: 2 }] }, withoutBpm, t)).toEqual({
      kind: "full",
      text: "All picks matched your request",
    });
    expect(coverageLine(null, request, t)).toBeNull();
    expect(coverageLine({ picks: 0, gaps: [] }, request, t)).toBeNull();
    expect(coverageLine({ picks: 5, gaps: [] }, emptyRequest(), t)).toBeNull();
    expect(coverageLine({ picks: 5, gaps: [] }, null, t)).toBeNull();
  });
});

describe("upcomingDjIndices", () => {
  const queue = [
    { id: "a" },
    { id: "local-b", catalogTrackId: "b" },
    { id: "c" },
    { id: "mine" },
    { id: "d" },
  ];

  it("returns upcoming DJ-set entries highest first, by id or catalog id", () => {
    expect(upcomingDjIndices(queue, 0, ["a", "b", "c", "d"])).toEqual([4, 2, 1]);
  });

  it("never touches the current or earlier entries or the listener's own queue", () => {
    expect(upcomingDjIndices(queue, 2, ["a", "b", "c", "d"])).toEqual([4]);
    expect(upcomingDjIndices(queue, 4, ["a", "b", "c", "d"])).toEqual([]);
  });

  it("handles an empty queue, an empty set, and no current track", () => {
    expect(upcomingDjIndices([], 0, ["a"])).toEqual([]);
    expect(upcomingDjIndices(queue, 0, [])).toEqual([]);
    expect(upcomingDjIndices(queue, -1, ["a"])).toEqual([0]);
  });

  it("collects both ids of the entries it would remove", () => {
    expect(Array.from(trackIdsAt(queue, [1, 2]))).toEqual(["local-b", "b", "c"]);
  });
});

describe("artist chips (#2241)", () => {
  it("labels each artist and removes only the chosen one", () => {
    expect(artistChips(["Nadia Okoro", "Hana Mori"], t)).toEqual([
      { key: "artist:Nadia Okoro", kind: "artist", label: "Like: Nadia Okoro" },
      { key: "artist:Hana Mori", kind: "artist", label: "Like: Hana Mori" },
    ]);
    expect(removeArtistChip(["Nadia Okoro", "Hana Mori"], "artist:Hana Mori")).toEqual(["Nadia Okoro"]);
    expect(removeArtistChip(["Nadia Okoro"], "genre:Jazz")).toEqual(["Nadia Okoro"]);
    expect(artistChips(undefined, t)).toEqual([]);
  });
});

describe("seedChips (#2244)", () => {
  it("shows one From chip for a seed and nothing without one", () => {
    expect(seedChips({ label: "Late night" }, t)).toEqual([{ key: "seed", kind: "seed", label: "From: Late night" }]);
    expect(seedChips(null, t)).toEqual([]);
    expect(seedChips(undefined, t)).toEqual([]);
  });
});

describe("newArtistsChips (#2249)", () => {
  it("shows a removable chip only while the session is limited to new artists", () => {
    expect(newArtistsChips(true, t)).toEqual([{ key: NEW_ARTISTS_CHIP_KEY, kind: "new-artists", label: "New artists only" }]);
    expect(newArtistsChips(false, t)).toEqual([]);
    expect(newArtistsChips(undefined, t)).toEqual([]);
  });
});

describe("Tempo filter (#2327)", () => {
  it("sets and clears the request's own tempo, leaving every other filter alone", () => {
    const next = setBpm(request, { min: 90, max: 100 });
    expect(next).toEqual({ ...request, bpm: { min: 90, max: 100 } });
    expect(setBpm(next, null)).toEqual({ ...request, bpm: null });
    expect(chipsFromRequest(next, t).find((chip) => chip.kind === "bpm")?.label).toBe("90–100 BPM");
    // Removing the BPM chip clears only the tempo.
    expect(removeChip(next, "bpm")).toEqual({ ...request, bpm: null });
  });

  it("reads a range, an open range, or nothing", () => {
    expect(readTempoDraft("120", "128", t)).toEqual({ kind: "range", bpm: { min: 120, max: 128 } });
    expect(readTempoDraft(" 120 ", "", t)).toEqual({ kind: "range", bpm: { min: 120, max: null } });
    expect(readTempoDraft("", "100", t)).toEqual({ kind: "range", bpm: { min: null, max: 100 } });
    expect(readTempoDraft("", "  ", t)).toEqual({ kind: "clear" });
  });

  it("does not apply a half-typed or unsupported number", () => {
    for (const [min, max] of [["1", ""], ["12", "128"], ["", "300"], ["abc", ""], ["-5", ""], ["120", "1x"]]) {
      expect([min, max, readTempoDraft(min, max, t).kind]).toEqual([min, max, "invalid"]);
    }
    expect(readTempoDraft("130", "120", t)).toEqual({ kind: "invalid", message: "The lowest tempo is above the highest." });
    expect(readTempoDraft("40", "220", t).kind).toBe("range");
    expect(readTempoDraft("122.5", "", t).kind).toBe("range");
  });
});
