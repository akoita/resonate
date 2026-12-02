import {
  monthlyActivity,
  aggregateArtistPlays,
  defaultRecapYear,
  distinctNames,
  hideSmallCount,
  pickSoundtrackStems,
  recapYearBounds,
  recapYears,
  withShares,
} from "../modules/listening_stats/year_recap.aggregate";

describe("year recap rules", () => {
  it("opens last year's recap during January and this year's otherwise", () => {
    expect(defaultRecapYear(new Date("2027-01-20T10:00:00Z"))).toBe(2026);
    expect(defaultRecapYear(new Date("2026-02-01T00:00:00Z"))).toBe(2026);
    expect(defaultRecapYear(new Date("2026-12-02T18:00:00Z"))).toBe(2026);
  });

  it("offers every year from the first one, newest first", () => {
    expect(recapYears(new Date("2026-12-02T00:00:00Z"))).toEqual([2026, 2025]);
  });

  it("ends a running year now and a finished year at its last instant", () => {
    const now = new Date("2026-12-02T18:00:00Z");
    expect(recapYearBounds(2026, now)).toEqual({ from: new Date("2026-01-01T00:00:00Z"), to: now });
    expect(recapYearBounds(2025, now)).toEqual({
      from: new Date("2025-01-01T00:00:00Z"),
      to: new Date("2026-01-01T00:00:00Z"),
    });
  });

  it("gives each top artist their share of the listened minutes", () => {
    const artist = {
      artistId: "a",
      name: "A",
      plays: 3,
      minutes: 30,
      tracks: 1,
      releaseId: "r",
      artworkUrl: null,
      hasUploadedArtwork: false,
      artworkRevision: 0,
    };
    expect(withShares([artist], 120)[0].share).toBe(0.25);
    expect(withShares([artist], 0)[0].share).toBe(0);
  });

  it("lists distinct names in first-seen order", () => {
    expect(distinctNames(["Nia", " nia ", null, "", "Kofi", "Ada", "Zed"])).toEqual(["Nia", "Kofi", "Ada"]);
  });

  it("layers one stem of each kind, rhythm first and vocals last", () => {
    const stems = pickSoundtrackStems([
      { id: "v", type: "Vocals" },
      { id: "o", type: "original" },
      { id: "d", type: "drums" },
      { id: "d2", type: "drums" },
      { id: "b", type: "bass" },
      { id: "x", type: "other" },
      { id: "p", type: "piano" },
    ]);
    expect(stems.map((stem) => stem.id)).toEqual(["d", "b", "x", "p"]);
    expect(pickSoundtrackStems([{ id: "o", type: "original" }])).toEqual([]);
  });

  it("counts an artist's plays and listeners without naming anyone", () => {
    const tracks = new Map([
      ["t1", { trackId: "t1", title: "One", releaseId: "r", releaseTitle: "R", artworkUrl: null, hasUploadedArtwork: false, artworkRevision: 0 }],
      ["t2", { trackId: "t2", title: "Two", releaseId: "r", releaseTitle: "R", artworkUrl: null, hasUploadedArtwork: false, artworkRevision: 0 }],
    ]);
    const result = aggregateArtistPlays(
      [
        { trackId: "t1", userId: "u1", action: "complete", metadata: { localHourBucket: "night", outcome: { completionRatio: 1, durationMs: 120_000 } } },
        { trackId: "t1", userId: "u2", action: "replay", metadata: {} },
        { trackId: "t2", userId: "u1", action: "complete", metadata: { localHourBucket: "morning" } },
        { trackId: "t2", userId: "u3", action: "save", metadata: {} },
        { trackId: "gone", userId: "u4", action: "complete", metadata: {} },
      ],
      tracks,
    );
    expect(result.plays).toBe(4);
    // Fewer than five listeners: counts and moments are held back.
    expect(result.listeners).toBeNull();
    expect(result.minutes).toBe(4);
    expect(result.playedThroughRate).toBe(0.25);
    expect(result.moments).toEqual({ morning: 0, afternoon: 0, evening: 0, night: 0 });
    expect(result.topTracks.map((track) => [track.trackId, track.plays, track.listeners])).toEqual([
      ["t1", 2, null],
      ["t2", 1, null],
    ]);
    expect(JSON.stringify(result)).not.toContain("u1");
  });

  it("shows listener counts and moments once five or more listeners played", () => {
    const tracks = new Map([
      ["t1", { trackId: "t1", title: "One", releaseId: "r", releaseTitle: "R", artworkUrl: null, hasUploadedArtwork: false, artworkRevision: 0 }],
    ]);
    const rows = ["u1", "u2", "u3", "u4", "u5", "u6"].map((userId) => ({
      trackId: "t1",
      userId,
      action: "complete",
      metadata: { localHourBucket: "evening" },
    }));
    const result = aggregateArtistPlays(rows, tracks);
    expect(result.listeners).toBe(6);
    expect(result.topTracks[0].listeners).toBe(6);
    expect(result.moments.evening).toBe(6);
    expect(hideSmallCount(4)).toBeNull();
    expect(hideSmallCount(5)).toBe(5);
  });
});

describe("public recap", () => {
  const slot = (iso: string) => Math.floor(Date.parse(iso) / (15 * 60_000));

  it("folds activity into one mid-month slot per month", () => {
    const folded = monthlyActivity([
      [slot("2026-03-02T08:00:00Z"), 1, 60],
      [slot("2026-03-28T22:45:00Z"), 2, 120],
      [slot("2026-07-04T10:00:00Z"), 1, 30],
    ]);
    expect(folded).toEqual([
      [slot("2026-03-15T12:00:00Z"), 3, 180],
      [slot("2026-07-15T12:00:00Z"), 1, 30],
    ]);
  });
});
