import {
  aggregateDjRequestDemand,
  djRequestCombination,
  djRequestCombinationKey,
  djRequestTempoBand,
  DJ_REQUEST_MAX_ROWS,
} from "../modules/scene_scout/dj_request_demand";

describe("DJ request combinations (#2797)", () => {
  it("keeps only fixed vocabulary values", () => {
    expect(
      djRequestCombination({
        request: { genres: ["Afrobeats"], moods: ["Zen", "calm"], energy: "low", bpm: { min: 70, max: 90 } },
      }),
    ).toEqual({ genreFamily: expect.any(String), mood: "Zen", energy: "low", tempoBand: "slow", vocals: false });
  });

  it("never lets typed text through: unknown genres, moods and energies are dropped", () => {
    const typed = "play that song my ex loved, call me at 555-0100";
    const combination = djRequestCombination({
      request: { genres: [typed, "Ama Kofi"], moods: [typed, "<script>"], energy: typed as never, bpm: null },
    });
    expect(combination).toBeNull();
    const withEnergy = djRequestCombination({ request: { genres: [typed], moods: [typed] }, energy: "high" });
    expect(withEnergy).toEqual({ genreFamily: null, mood: null, energy: "high", tempoBand: null, vocals: false });
    expect(JSON.stringify(withEnergy)).not.toContain("555");
    expect(djRequestCombinationKey(withEnergy!)).toBe("genre=-|mood=-|energy=high|tempo=-|vocals=-");
  });

  it("records a vocals request on its own", () => {
    expect(djRequestCombination({ vocals: true })).toEqual({
      genreFamily: null, mood: null, energy: null, tempoBand: null, vocals: true,
    });
    expect(djRequestCombination({})).toBeNull();
  });

  it("bands tempo by its centre, open ranges included", () => {
    expect(djRequestTempoBand({ min: 80, max: 100 })).toBe("slow");
    expect(djRequestTempoBand({ min: 100, max: 120 })).toBe("mid");
    expect(djRequestTempoBand({ min: 120, max: null })).toBe("fast");
    expect(djRequestTempoBand({ min: null, max: 90 })).toBe("slow");
    expect(djRequestTempoBand({ min: null, max: null })).toBeNull();
    expect(djRequestTempoBand(null)).toBeNull();
  });
});

describe("aggregating DJ requests", () => {
  const combo = { genreFamily: "ambient-lofi", mood: "Zen", energy: "low" as const, tempoBand: "slow" as const, vocals: false };

  it("drops combinations below the listener floor and counts distinct listeners", () => {
    const rows = aggregateDjRequestDemand([
      { ...combo, userId: "a", nothingFits: true },
      { ...combo, userId: "a", nothingFits: false },
      { ...combo, userId: "b", nothingFits: true },
      { ...combo, userId: "c", nothingFits: false },
      { ...combo, energy: "high", userId: "a", nothingFits: true },
      { ...combo, energy: "high", userId: "b", nothingFits: true },
    ], 3);
    expect(rows).toEqual([{ ...combo, genreFamilyLabel: "Ambient / Lo-fi", listeners: 3, requests: 4, nothingFits: 2 }]);
    expect(JSON.stringify(rows)).not.toMatch(/"userId"|"a"|"b"/);
  });

  it("puts what nothing fits first and caps the list", () => {
    const many = Array.from({ length: DJ_REQUEST_MAX_ROWS + 5 }, (_, index) => index).flatMap((index) =>
      ["a", "b", "c"].map((userId) => ({ ...combo, mood: `m${index}`, userId, nothingFits: index === 7 })));
    const rows = aggregateDjRequestDemand(many, 3);
    expect(rows).toHaveLength(DJ_REQUEST_MAX_ROWS);
    expect(rows[0]).toMatchObject({ mood: "m7", nothingFits: 3 });
  });
});
