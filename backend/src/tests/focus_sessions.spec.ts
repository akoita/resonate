/**
 * The focus set builder (#2824): picks respect the vocals and energy choices,
 * put tracks like the seed first, spread artists, and stop at the asked length.
 */
import { FOCUS_TRACKS_MAX, pickFocusSet, type FocusCandidate } from "../modules/mcp/focus_sessions.service";

function track(id: string, overrides: Partial<FocusCandidate> = {}): FocusCandidate {
  return {
    id,
    title: `Track ${id}`,
    artistName: `Artist ${id}`,
    artistId: `artist_${id}`,
    durationSeconds: 300,
    energyBand: "low",
    vocal: "instrumental",
    families: [],
    ...overrides,
  };
}

const fixed = () => 0.5;

describe("focus set builder (#2824)", () => {
  it("keeps only instrumental tracks when vocals are off, and only the asked energy", () => {
    const picks = pickFocusSet(
      [
        track("a"),
        track("b", { vocal: "vocal" }),
        track("c", { vocal: null }),
        track("d", { energyBand: "high" }),
        track("e", { energyBand: null }),
      ],
      { minutes: 60, energy: "low", vocals: false },
      fixed,
    );
    expect(picks.map((p) => p.trackId)).toEqual(["a"]);
    expect(picks[0].reason).toBe("Instrumental, low energy.");
  });

  it("allows any vocals and energy when not asked", () => {
    const picks = pickFocusSet(
      [track("a"), track("b", { vocal: "vocal", energyBand: "high" }), track("c", { vocal: null, energyBand: null })],
      { minutes: 60, vocals: true },
      fixed,
    );
    expect(picks.map((p) => p.trackId).sort()).toEqual(["a", "b", "c"]);
    expect(picks[0].reason).toBe("Public track from the Resonate catalog.");
  });

  it("puts tracks that share the seed's families first and says so", () => {
    const picks = pickFocusSet(
      [track("plain"), track("one", { families: ["ambient"] }), track("two", { families: ["Ambient", "drone"] })],
      { minutes: 60, vocals: true, seedFamilies: ["ambient", "drone"] },
      fixed,
    );
    expect(picks.map((p) => p.trackId)).toEqual(["two", "one", "plain"]);
    expect(picks[0].reason).toBe("Shares Ambient and drone with your seed track.");
  });

  it("stops once the asked length is filled, counting unmeasured tracks as 3.5 minutes", () => {
    const candidates = Array.from({ length: 10 }, (_, i) => track(`t${i}`, { durationSeconds: i % 2 ? null : 300 }));
    const picks = pickFocusSet(candidates, { minutes: 15, vocals: true }, fixed);
    // 300 + 210 + 300 = 810 s >= 900? no; + 210 = 1020 s >= 900.
    expect(picks).toHaveLength(4);
  });

  it("plays at most two tracks per artist, never back to back, and at most the play cap", () => {
    const sameArtist = Array.from({ length: 5 }, (_, i) => track(`s${i}`, { artistId: "solo", artistName: "Solo" }));
    const others = Array.from({ length: 40 }, (_, i) => track(`o${i}`));
    const picks = pickFocusSet([...sameArtist, ...others], { minutes: 180, vocals: true }, fixed);
    expect(picks.length).toBe(FOCUS_TRACKS_MAX);
    const solo = picks.map((p, i) => (p.artist === "Solo" ? i : -1)).filter((i) => i >= 0);
    expect(solo).toHaveLength(2);
    expect(solo[1] - solo[0]).toBeGreaterThan(1);
  });

  it("returns nothing when no track matches", () => {
    expect(pickFocusSet([track("v", { vocal: "vocal" })], { minutes: 30, vocals: false }, fixed)).toEqual([]);
  });
});
