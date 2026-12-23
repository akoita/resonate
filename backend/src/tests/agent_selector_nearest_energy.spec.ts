/**
 * A Moments starter asks for an energy and no genre. On a catalog of loud
 * masters nothing measures as low energy, so Focus, Late night, Chill and Warm
 * used to play nothing. They now play the calmest tracks there are, marked as
 * outside the request, and never the opposite energy.
 *
 * Docker-free: the real selector and ranking core over the in-memory tools.
 */
import { deterministicSelectorInput } from "../modules/agents/deterministic_recommendation.adapter";
import { HYBRID_RETRIEVAL_VARIANT } from "../modules/agents/agent_hybrid_retrieval";
import { DISCOVERY_EXPLANATION_VARIANTS } from "../modules/recommendations/discovery-explanations";
import {
  buildGoldenSelector,
  FixtureAudioFeatureService,
  goldenPolicyContext,
  InMemoryGoldenTools,
} from "./dj_retrieval_golden/harness";
import type { GoldenTrack } from "./dj_retrieval_golden/fixtures";

const loud = { energyRms: 0.28, onsetDensity: 6, tempoBpm: 110 };
const middle = { energyRms: 0.19, onsetDensity: 4.5, tempoBpm: 110 };
const calmest = { energyRms: 0.14, onsetDensity: 3, tempoBpm: 110 };
const low = { energyRms: 0.02, onsetDensity: 0.8, tempoBpm: 70 };

const LOUD_CATALOG: GoldenTrack[] = [
  { key: "loud_1", title: "Loud one", artist: "A", genre: "Rap", measured: loud },
  { key: "middle", title: "Middle", artist: "B", genre: "Pop", measured: middle },
  { key: "calmest", title: "Calmest", artist: "C", genre: "World", measured: calmest },
  { key: "unmeasured", title: "Unknown", artist: "D", genre: null },
];

async function select(
  catalog: GoldenTrack[],
  preferences: Record<string, unknown>,
  options: { recentTrackIds?: string[]; retrievalVariant?: string; fallback?: boolean; limit?: number } = {},
) {
  const tools = new InMemoryGoldenTools(catalog);
  const selector = buildGoldenSelector(tools, new FixtureAudioFeatureService(tools.tracksById), {
    policyContext: goldenPolicyContext(),
    recommendations: { getServedHistory: async () => [] },
  });
  return selector.select({
    ...deterministicSelectorInput({
      userId: "listener",
      recentTrackIds: options.recentTrackIds ?? [],
      preferences: { allowExplicit: false, licenseType: "personal", ...preferences },
      limit: options.limit ?? 12,
    } as Parameters<typeof deterministicSelectorInput>[0]),
    ...(options.retrievalVariant ? { retrievalVariant: options.retrievalVariant } : {}),
    ...(options.fallback === undefined ? {} : { fallback: options.fallback }),
  });
}

const starter = (mood: string, energy: "low" | "medium" | "high", extra = {}) => ({
  mood,
  energy,
  sessionIntent: mood,
  request: { genres: [], moods: [mood], energy, bpm: null, ...extra },
});

describe.each([[undefined], [HYBRID_RETRIEVAL_VARIANT]])("nearest energy, variant %s", (retrievalVariant) => {
  it.each(["Focus", "Late Night", "Chill", "Warm"])("%s plays the calmest tracks first when none is low energy", async (mood) => {
    const result = await select(LOUD_CATALOG, starter(mood, "low"), { retrievalVariant });

    expect(result.selected.map((track) => track.id)).toEqual(["calmest", "middle"]);
    expect(result.fallback).toBe("nearest_energy");
    // Still marked, and still reported as a gap in the catalog (ADR-TE-4).
    expect(result.selected.map((track) => track.requestTier)).toEqual(["C", "C"]);
    expect(result.shortfallReason).toBe("catalog_short");
    expect(result.selected[0].agentRecommendation?.explanation[0]).toBe(DISCOVERY_EXPLANATION_VARIANTS.nearest_low_energy);
  });

  it("plays only real matches while there are some, then the nearest once they are used up", async () => {
    const catalog = [...LOUD_CATALOG, { key: "quiet", title: "Quiet", artist: "E", genre: "Ambient", measured: low }];

    const first = await select(catalog, starter("Focus", "low"), { retrievalVariant });
    expect(first.selected.map((track) => track.id)).toEqual(["quiet"]);
    expect(first.fallback).toBeUndefined();

    const next = await select(catalog, starter("Focus", "low"), { retrievalVariant, recentTrackIds: ["quiet"] });
    expect(next.selected.map((track) => track.id)).toEqual(["calmest", "middle"]);
  });

  it("still reports the gap when stand-ins fill the whole batch", async () => {
    const result = await select(LOUD_CATALOG, starter("Focus", "low"), { retrievalVariant, limit: 2 });
    expect(result.selected).toHaveLength(2);
    expect(result.shortfallReason).toBe("catalog_short");
  });

  it("never stands in for a requested tempo", async () => {
    const result = await select(LOUD_CATALOG, starter("Focus", "low", { bpm: { min: 60, max: 80 } }), { retrievalVariant });
    expect(result.selected).toEqual([]);
  });

  it("never stands in for a genre the catalog does not have", async () => {
    const result = await select(LOUD_CATALOG, {
      sessionGenres: ["Country"],
      genres: ["Country"],
      energy: "low",
      request: { genres: ["Country"], moods: [], energy: "low", bpm: null },
    }, { retrievalVariant });
    expect(result.selected).toEqual([]);
    expect(result.reason).toBe("no_matching_taste_candidates");
  });
});
