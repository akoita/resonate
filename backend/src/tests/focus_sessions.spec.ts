/**
 * The focus set builder (#2824): picks respect the vocals and energy choices,
 * put tracks like the seed first, spread artists, and stop at the asked length.
 */
import { FOCUS_TRACKS_MAX, pickFocusSet, withoutHidden, type FocusCandidate } from "../modules/mcp/focus_sessions.service";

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

  it("keeps only the asked genre, by release genre or measured family, and says so", () => {
    const picks = pickFocusSet(
      [
        track("mali", { genre: "Afro-Mandingue" }),
        track("tagged", { genre: "Bambara", families: ["world"] }),
        track("rap", { genre: "French Rap" }),
        track("none"),
      ],
      { minutes: 60, vocals: true, genre: "world" },
      fixed,
    );
    expect(picks.map((p) => p.trackId)).toContain("tagged");
    expect(picks.map((p) => p.trackId)).not.toContain("rap");
    expect(picks.map((p) => p.trackId)).not.toContain("none");
    expect(picks.find((p) => p.trackId === "tagged")!.reason).toBe("Bambara (asked for world).");
  });

  it("puts tracks the artist tagged with the asked mood first", () => {
    const picks = pickFocusSet(
      [track("plain"), track("calm", { moods: ["Calm", "Warm"] })],
      { minutes: 60, vocals: true, mood: "calm" },
      fixed,
    );
    expect(picks.map((p) => p.trackId)).toEqual(["calm", "plain"]);
    expect(picks[0].reason).toBe("Tagged calm by the artist.");
  });

  it("names the seed kind in the reason", () => {
    const picks = pickFocusSet(
      [track("one", { families: ["ambient"] })],
      { minutes: 60, vocals: true, seedFamilies: ["ambient"], seedLabel: "your seed album" },
      fixed,
    );
    expect(picks[0].reason).toBe("Shares ambient with your seed album.");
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

describe("a focus set follows what the listener hid from their DJ", () => {
  const hidden = (entries: Array<["genre" | "mood" | "artist", string]>) => {
    const map = new Map<"genre" | "mood" | "artist", Set<string>>();
    for (const [type, value] of entries) map.set(type, (map.get(type) ?? new Set()).add(value));
    return map as Parameters<typeof withoutHidden>[1];
  };

  const tracks = [
    track("jazz", { genre: "Jazz" }),
    track("sad", { genre: "Pop", moods: ["Melancholic"] }),
    track("named", { genre: "Pop", artistName: "Hidden Artist" }),
    track("byId", { genre: "Pop", artistId: "artist_hidden" }),
    track("kept", { genre: "Pop", moods: ["Calm"] }),
  ];

  it("returns every track when nothing is hidden", () => {
    expect(withoutHidden(tracks, hidden([]))).toHaveLength(tracks.length);
  });

  it("drops a hidden genre, mood and artist (by name or id)", () => {
    const kept = withoutHidden(
      tracks,
      hidden([["genre", "jazz"], ["mood", "melancholic"], ["artist", "hidden artist"], ["artist", "artist_hidden"]]),
    );
    expect(kept.map((t) => t.id)).toEqual(["kept"]);
  });

  it("lets a genre or mood asked for now win over an older hide of it", () => {
    const rules = hidden([["genre", "jazz"], ["mood", "melancholic"]]);
    expect(withoutHidden(tracks, rules, { genre: "jazz" }).map((t) => t.id)).toContain("jazz");
    expect(withoutHidden(tracks, rules, { mood: "Melancholic" }).map((t) => t.id)).toContain("sad");
    expect(withoutHidden(tracks, rules, { genre: "jazz" }).map((t) => t.id)).not.toContain("sad");
  });
});

describe("hides, read as the DJ reads them", () => {
  const hide = (type: "genre" | "artist", value: string) =>
    new Map([[type, new Set([value])]]) as Parameters<typeof withoutHidden>[1];

  it("a genre asked for under another name still wins over the hide", () => {
    const tracks = [track("a", { genre: "Hip-Hop", families: ["hip-hop"] })];
    expect(withoutHidden(tracks, hide("genre", "hip-hop"), { genre: "rap" })).toHaveLength(1);
    expect(withoutHidden(tracks, hide("genre", "hip-hop"), { genre: "jazz" })).toHaveLength(0);
  });

  it("drops a hidden artist credited beside another, or hidden as the release account", () => {
    const joint = track("a", { artistName: "Fabolous, Jadakiss", artistId: null, artistKeys: ["Fabolous", "Jadakiss"] });
    const account = track("b", { artistKeys: ["Label Account", "acct_1"] });
    expect(withoutHidden([joint], hide("artist", "fabolous"))).toHaveLength(0);
    expect(withoutHidden([account], hide("artist", "acct_1"))).toHaveLength(0);
  });
});
