import {
  isExcludedBySteer,
  parseSessionSteer,
  resolveSessionSteer,
  sanitizeSessionSteer,
  sessionSteerLabel,
  steerCandidateFilter,
  steerExclusionsOf,
  STEER_UNMEASURED_SLOWER_MAX_BPM,
  type SessionSteer,
} from "../modules/agents/agent_session_steer";
import { applySessionSteer } from "../modules/sessions/sessions.service";
import { applyDiscoveryPolicy } from "../modules/recommendations/discovery-policy";
import {
  DiscoveryRankingService,
  type RankedDiscoveryCandidate,
} from "../modules/recommendations/discovery-ranking.service";
import type { AgentAudioFeatures } from "../modules/agents/agent_audio_feature.service";
import { genreExcludedBy, isKnownGenreTerm } from "../modules/recommendations/genre_families";

describe("live-session steer (#2772)", () => {
  describe("parseSessionSteer", () => {
    it.each([
      ["a bit slower", ["tempo_down"]],
      ["faster please", ["tempo_up"]],
      ["calmer", ["energy_down"]],
      ["less energy", ["energy_down"]],
      ["more energy", ["energy_up"]],
      ["slower, calmer", ["tempo_down", "energy_down"]],
      ["slow it down and more chill", ["tempo_down", "energy_down"]],
      ["more like this", ["more_like_track"]],
      ["more like this artist", ["more_like_artist"]],
      ["no more of this artist", ["drop_artist"]],
      ["no more drill", ["drop_genre"]],
      ["no hip-hop", ["drop_genre"]],
      ["stop playing Nadia Okoro", ["drop_artist"]],
    ])("reads %p", (text, kinds) => {
      expect(parseSessionSteer(text).changes.map((change) => change.kind)).toEqual(kinds);
    });

    it("names the genre or artist a drop is about", () => {
      expect(parseSessionSteer("no more drill tracks").changes).toEqual([{ kind: "drop_genre", genre: "drill" }]);
      expect(parseSessionSteer("no more of this artist").changes).toEqual([{ kind: "drop_artist", name: null }]);
      expect(parseSessionSteer("skip Nadia Okoro please").changes).toEqual([{ kind: "drop_artist", name: "nadia okoro" }]);
    });

    it("says honestly that vocals cannot be steered yet", () => {
      const parse = parseSessionSteer("less vocals, slower");
      expect(parse.unsupported).toEqual(["vocals"]);
      expect(parse.changes).toEqual([{ kind: "tempo_down" }]);
      expect(parseSessionSteer("no vocals").changes).toEqual([]);
    });

    it("keeps what it did not read apart, and never throws", () => {
      expect(parseSessionSteer("purple elephants").unparsed).toEqual(["purple elephants"]);
      expect(parseSessionSteer(undefined)).toEqual({ changes: [], unsupported: [], unparsed: [] });
      expect(parseSessionSteer("x".repeat(5000)).changes).toEqual([]);
    });
  });

  describe("resolveSessionSteer", () => {
    const current = {
      trackId: "t-now",
      energyBand: "high",
      measuredTempoBpm: 124,
      artistName: "Nadia Okoro",
      artistKeys: ["name:nadia okoro"],
    };

    it("moves energy and tempo one step from the track playing now", () => {
      const calmer = resolveSessionSteer(parseSessionSteer("slower, calmer"), { current });
      expect(calmer.steer).toMatchObject({ energy: "medium", tempoBpm: { min: null, max: 118 } });
      expect(calmer.label).toBe("Slower, calmer");
      const livelier = resolveSessionSteer(parseSessionSteer("faster, more energy"), {
        current: { ...current, energyBand: "low" },
      });
      expect(livelier.steer).toMatchObject({ energy: "medium", tempoBpm: { min: 130, max: null } });
    });

    it("says so when the playing track's tempo is not measured", () => {
      const result = resolveSessionSteer(parseSessionSteer("slower"), {
        current: { ...current, measuredTempoBpm: undefined },
      });
      expect(result.steer?.tempoBpm).toEqual({ min: null, max: STEER_UNMEASURED_SLOWER_MAX_BPM });
      expect(result.notes.join(" ")).toMatch(/isn't measured/);
    });

    it("follows or drops the artist playing now", () => {
      expect(resolveSessionSteer(parseSessionSteer("more like this artist"), { current }).steer).toMatchObject({
        likeArtists: ["Nadia Okoro"],
      });
      const dropped = resolveSessionSteer(parseSessionSteer("no more of this artist"), { current });
      expect(dropped.steer).toMatchObject({
        excludeArtistKeys: ["name:nadia okoro"],
        excludeArtistNames: ["Nadia Okoro"],
      });
      expect(dropped.label).toBe("No Nadia Okoro");
    });

    it("finds a named artist among the session's artists, and says when it cannot", () => {
      const sessionArtists = [{ name: "Kofi Amarteifio", keys: ["name:kofi amarteifio", "id:a-2"] }];
      const found = resolveSessionSteer(parseSessionSteer("no more kofi amarteifio"), { current, sessionArtists });
      expect(found.steer?.excludeArtistKeys).toEqual(["name:kofi amarteifio", "id:a-2"]);
      const missing = resolveSessionSteer(parseSessionSteer("no more Somebody Else"), { current, sessionArtists });
      expect(missing.steer).toBeNull();
      expect(missing.notes[0]).toMatch(/couldn't find/);
    });

    it("adds to the steer in force; a newer direction replaces the older one", () => {
      const first = resolveSessionSteer(parseSessionSteer("slower, no more drill"), { current });
      const second = resolveSessionSteer(parseSessionSteer("faster"), { current, previous: first.steer });
      expect(second.steer?.kinds).toEqual(expect.arrayContaining(["drop_genre", "tempo_up"]));
      expect(second.steer?.kinds).not.toContain("tempo_down");
      expect(second.steer?.excludeGenres).toEqual(["drill"]);
      expect(second.label).toBe("Faster, no drill");
    });

    it("keeps the previous steer when nothing new applies", () => {
      const first = resolveSessionSteer(parseSessionSteer("slower"), { current });
      const again = resolveSessionSteer(parseSessionSteer("more like this"), { previous: first.steer });
      expect(again.steer).toBe(first.steer);
      expect(again.notes[0]).toMatch(/no track to follow/);
    });
  });

  describe("sanitizeSessionSteer", () => {
    it("keeps valid values and drops the rest", () => {
      expect(
        sanitizeSessionSteer({
          kinds: ["tempo_down", "bogus", "drop_genre", "drop_artist"],
          tempoBpm: { min: null, max: 5 },
          energy: "loud",
          excludeGenres: ["Drill", 42],
          excludeArtistKeys: ["name:x", "track:t-1", "anything"],
          excludeArtistNames: ["X"],
          text: "slower please",
        }),
      ).toEqual({
        kinds: ["tempo_down", "drop_genre", "drop_artist"],
        tempoBpm: { min: null, max: 40 },
        excludeGenres: ["drill"],
        excludeArtistKeys: ["name:x"],
        excludeArtistNames: ["X"],
      });
    });

    it("refuses empty or malformed steers", () => {
      expect(sanitizeSessionSteer(undefined)).toBeUndefined();
      expect(sanitizeSessionSteer("slower")).toBeUndefined();
      expect(sanitizeSessionSteer({ kinds: ["energy_up"] })).toBeUndefined();
      expect(sanitizeSessionSteer({ kinds: ["tempo_up"], tempoBpm: { min: 150, max: 100 } })).toBeUndefined();
    });

    it("never carries the listener's sentence", () => {
      const steer = resolveSessionSteer(parseSessionSteer("slower, no more drill"), {
        current: { trackId: "t", measuredTempoBpm: 120 },
      }).steer;
      expect(JSON.stringify(steer)).not.toMatch(/slower|no more/);
    });
  });

  describe("exclusions", () => {
    it("drops a named genre narrowly and a named family broadly", () => {
      expect(isKnownGenreTerm("drill")).toBe(true);
      expect(isKnownGenreTerm("nadia okoro")).toBe(false);
      expect(genreExcludedBy("UK Drill", [], "drill")).toBe(true);
      expect(genreExcludedBy("French Rap", [], "drill")).toBe(false);
      expect(genreExcludedBy("French Rap", [], "hip hop")).toBe(true);
      expect(genreExcludedBy("Bambara", ["hip-hop"], "hip-hop")).toBe(true);
    });

    it("matches artists by key", () => {
      const exclusions = { genres: [], artistKeys: ["name:nadia okoro"] };
      expect(isExcludedBySteer({ artistKey: "name:nadia okoro" }, exclusions)).toBe(true);
      expect(isExcludedBySteer({ artistKey: "name:someone" }, exclusions)).toBe(false);
      expect(steerExclusionsOf({ kinds: ["tempo_up"], tempoBpm: { min: 1, max: null } })).toBeUndefined();
    });

    it("leaves steered-out candidates out of the policy stage", () => {
      const ranked = [
        candidate("a", "Nadia Okoro", "Afrobeats"),
        candidate("b", "Kofi", "UK Drill"),
        candidate("c", "Hana", "Afrobeats"),
      ];
      const steer: SessionSteer = {
        kinds: ["drop_genre", "drop_artist"],
        excludeGenres: ["drill"],
        excludeArtistKeys: ["name:nadia okoro"],
      };
      const result = applyDiscoveryPolicy(ranked, {
        limit: 3,
        excludeCandidate: steerCandidateFilter(steerExclusionsOf(steer)),
      });
      expect(result.items.map((item) => item.id)).toEqual(["c"]);
    });
  });

  describe("each steer moves Up next the expected way (measured features)", () => {
    const ranking = new DiscoveryRankingService();
    const tracks = [
      { id: "slow-calm", bpm: 84, band: "low" as const },
      { id: "mid", bpm: 112, band: "medium" as const },
      { id: "fast-loud", bpm: 140, band: "high" as const },
    ];
    const features = new Map(tracks.map((track) => [track.id, measured(track.bpm, track.band)]));
    const candidates = tracks.map((track) => candidate(track.id, `Artist ${track.id}`, "House"));
    const rankWith = async (steer: SessionSteer | undefined, base: { energy?: "low" | "medium" | "high" } = {}) => {
      const applied = applySessionSteer(steer, base);
      const ranked = await ranking.rank(candidates, {
        originalQueries: [],
        expandedQueries: [],
        audioFeaturesByTrack: features,
        energy: applied.energy,
        tempoBpm: applied.tempoBpm,
      });
      return ranked.map((entry) => entry.id);
    };
    const now = { trackId: "t-now", energyBand: "medium", measuredTempoBpm: 112 };

    it("slower puts slower measured tracks first", async () => {
      const steer = resolveSessionSteer(parseSessionSteer("slower"), { current: now }).steer!;
      expect((await rankWith(steer))[0]).toBe("slow-calm");
    });

    it("faster puts faster measured tracks first", async () => {
      const steer = resolveSessionSteer(parseSessionSteer("faster"), { current: now }).steer!;
      expect((await rankWith(steer))[0]).toBe("fast-loud");
    });

    it("calmer and more energy move by energy band, over the session's own energy", async () => {
      const calmer = resolveSessionSteer(parseSessionSteer("calmer"), { current: now }).steer!;
      expect((await rankWith(calmer, { energy: "high" }))[0]).toBe("slow-calm");
      const livelier = resolveSessionSteer(parseSessionSteer("more energy"), { current: now }).steer!;
      expect((await rankWith(livelier, { energy: "low" }))[0]).toBe("fast-loud");
    });

    it("without a steer, nothing changes", () => {
      expect(applySessionSteer(undefined, { energy: "low", artists: ["A"] })).toEqual({
        energy: "low",
        artists: ["A"],
        tempoBpm: undefined,
        request: undefined,
      });
      expect(sessionSteerLabel(undefined)).toBe("");
    });

    it("replaces the described request's energy and tempo, and adds followed artists", () => {
      const steer: SessionSteer = {
        kinds: ["energy_down", "tempo_down", "more_like_artist"],
        energy: "low",
        tempoBpm: { min: null, max: 100 },
        likeArtists: ["Nadia Okoro"],
      };
      const applied = applySessionSteer(steer, {
        energy: "high",
        request: { genres: ["house"], moods: [], energy: "high", bpm: { min: 120, max: 130 } },
        artists: ["Kofi"],
      });
      expect(applied.request).toEqual({ genres: ["house"], moods: [], energy: "low", bpm: { min: null, max: 100 } });
      expect(applied.artists).toEqual(["Nadia Okoro", "Kofi"]);
    });
  });
});

function candidate(id: string, artist: string, genre: string): RankedDiscoveryCandidate {
  return {
    id,
    artist,
    artistId: `artist-${id}`,
    aiDisclosureLevel: "NONE",
    release: { genre, artistDisplayName: artist },
    score: 0,
    signals: [],
    explanation: [],
    reasonCode: "taste_match",
    recentlyPlayed: false,
  } as RankedDiscoveryCandidate;
}

function measured(tempoBpm: number, energyBand: "low" | "medium" | "high"): AgentAudioFeatures {
  return {
    confidence: 0.8,
    tempoBpm,
    energyBand,
    energy: energyBand === "low" ? 0.2 : energyBand === "medium" ? 0.5 : 0.8,
    featureSources: { tempo: "measured", key: "unavailable", energy: "measured" },
  } as AgentAudioFeatures;
}
