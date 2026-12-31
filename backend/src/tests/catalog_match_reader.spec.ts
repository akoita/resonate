import { ModelCallGuard } from "../modules/agents/agent_session_parser_guard";
import {
  CATALOG_MATCH_MAX_PAIRS,
  CatalogMatchReader,
  checkCatalogMatchAnswer,
  libraryMatchStrategy,
  type DoubtfulPair,
  type MatchVerdict,
} from "../modules/library/catalog_match_reader";

/** #3180: the optional model reading of doubtful "Also on Resonate" pairs. */
const pair = (title: string): DoubtfulPair => ({
  own: { title, artist: "Zoe", album: null, file: `${title}.mp3` },
  released: { title, artist: "Zoé", album: "LP" },
});
const ON = { LIBRARY_MATCH_STRATEGY: "model-assisted", GOOGLE_AI_API_KEY: "key" } as NodeJS.ProcessEnv;

function reader(env: NodeJS.ProcessEnv, answer: (prompt: string) => Promise<string> | string, deps: { guard?: ModelCallGuard<MatchVerdict> } = {}) {
  const prompts: string[] = [];
  const warnings: string[] = [];
  const made = new CatalogMatchReader({
    env,
    ...deps,
    logger: { warn: (message: string) => void warnings.push(message) },
    createClient: () => ({
      generateJson: async ({ prompt }) => {
        prompts.push(prompt);
        return answer(prompt);
      },
    }),
  });
  return { made, prompts, warnings };
}
const all = (verdict: MatchVerdict) => (prompt: string) =>
  JSON.stringify({ verdicts: (JSON.parse(prompt).pairs as Array<{ pair: number }>).map((entry) => ({ pair: entry.pair, verdict })) });

describe("the strategy", () => {
  it("is on only when asked for by name", () => {
    expect(libraryMatchStrategy({} as NodeJS.ProcessEnv)).toBe("deterministic");
    expect(libraryMatchStrategy({ LIBRARY_MATCH_STRATEGY: "yes" } as NodeJS.ProcessEnv)).toBe("deterministic");
    expect(libraryMatchStrategy({ LIBRARY_MATCH_STRATEGY: " Model_Assisted " } as NodeJS.ProcessEnv)).toBe("model-assisted");
  });
});

describe("checking the answer", () => {
  it("keeps one known verdict per pair asked, and nothing else", () => {
    expect(checkCatalogMatchAnswer(JSON.stringify({ verdicts: [
      { pair: 2, verdict: "different" }, { pair: 1, verdict: "same" }, { pair: 3, verdict: "maybe" },
      { pair: 0, verdict: "same" }, { pair: 5, verdict: "same" }, { pair: 1.5, verdict: "same" }, null,
    ] }), 4)).toEqual(["same", "different", "unsure", "unsure"]);
  });

  it("trusts neither of two answers for one pair", () => {
    expect(checkCatalogMatchAnswer(JSON.stringify({ verdicts: [{ pair: 1, verdict: "same" }, { pair: 1, verdict: "different" }] }), 1))
      .toEqual(["unsure"]);
  });

  it("refuses what is not the shape asked for", () => {
    expect(() => checkCatalogMatchAnswer("same", 1)).toThrow("malformed_json");
    expect(() => checkCatalogMatchAnswer("{}", 1)).toThrow("invalid_shape");
    expect(() => checkCatalogMatchAnswer("null", 1)).toThrow("invalid_shape");
  });
});

describe("reading doubtful pairs", () => {
  it("sends nothing unless the flag and a key are both set", async () => {
    for (const env of [{}, { LIBRARY_MATCH_STRATEGY: "model-assisted" }, { GOOGLE_AI_API_KEY: "key" }]) {
      const { made, prompts } = reader(env as NodeJS.ProcessEnv, all("same"));
      expect(await made.read("u", [pair("a")])).toEqual(["unsure"]);
      expect(prompts).toEqual([]);
    }
  });

  it("says once that the key is missing", async () => {
    const { made, warnings } = reader({ LIBRARY_MATCH_STRATEGY: "model-assisted" } as NodeJS.ProcessEnv, all("same"));
    await made.read("u", [pair("a")]);
    await made.read("u", [pair("a")]);
    expect(warnings).toEqual(["Library match model reading is off: missing_api_key"]);
  });

  it("asks once for all pairs, with the names only, and remembers each answer", async () => {
    const { made, prompts } = reader(ON, all("same"));
    expect(await made.read("listener-1", [pair("a"), pair("b")])).toEqual(["same", "same"]);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).not.toContain("listener-1");
    expect(JSON.parse(prompts[0]!).pairs[0]).toEqual({
      pair: 1,
      file: { title: "a", artist: "Zoe", album: "", name: "a.mp3" },
      release: { title: "a", artist: "Zoé", album: "LP" },
    });
    // Only the new pair is asked about.
    expect(await made.read("listener-1", [pair("b"), pair("c")])).toEqual(["same", "same"]);
    expect(JSON.parse(prompts[1]!).pairs).toHaveLength(1);
    expect(await made.read("listener-1", [pair("a"), pair("b"), pair("c")])).toEqual(["same", "same", "same"]);
    expect(prompts).toHaveLength(2);
  });

  it("cuts long names and asks about a bounded number of pairs", async () => {
    const { made, prompts } = reader(ON, all("different"));
    const many = Array.from({ length: CATALOG_MATCH_MAX_PAIRS + 5 }, (_unused, index) => pair(`${index}${"x".repeat(300)}`));
    const verdicts = await made.read("u", many);
    expect(verdicts.filter((verdict) => verdict === "different")).toHaveLength(CATALOG_MATCH_MAX_PAIRS);
    expect(verdicts.slice(CATALOG_MATCH_MAX_PAIRS)).toEqual(Array(5).fill("unsure"));
    const sent = JSON.parse(prompts[0]!).pairs;
    expect(sent).toHaveLength(CATALOG_MATCH_MAX_PAIRS);
    expect(sent[0].file.title).toHaveLength(120);
  });

  it("leaves every pair unsure when the model fails, with a fixed reason and no names in the log", async () => {
    for (const [answer, reason] of [
      [() => "not json", "malformed_json"],
      [() => "{}", "invalid_shape"],
      [() => Promise.reject(new Error("quota for Secret Song exceeded")), "provider_error"],
    ] as const) {
      const { made, warnings } = reader(ON, answer);
      expect(await made.read("u", [pair("Secret Song")])).toEqual(["unsure"]);
      expect(warnings).toEqual([`Library match model reading failed; the matcher's result stands: ${reason}`]);
    }
  });

  it("gives up after the time allowed", async () => {
    const { made, warnings } = reader({ ...ON, LIBRARY_MATCH_TIMEOUT_MS: "1000" } as NodeJS.ProcessEnv, () => new Promise<string>(() => undefined));
    jest.useFakeTimers();
    const reading = made.read("u", [pair("a")]);
    await jest.advanceTimersByTimeAsync(1_001);
    expect(await reading).toEqual(["unsure"]);
    jest.useRealTimers();
    expect(warnings[0]).toContain("timeout");
  });

  it("stops asking once a listener's budget for the day is spent", async () => {
    const guard = new ModelCallGuard<MatchVerdict>({ userDaily: 2, userBurst: 10, globalDaily: 100 });
    const { made, prompts } = reader(ON, all("same"), { guard });
    expect(await made.read("u", [pair("a")])).toEqual(["same"]);
    expect(await made.read("u", [pair("b")])).toEqual(["same"]);
    expect(await made.read("u", [pair("c")])).toEqual(["unsure"]);
    // What was answered before is still known, and another listener has their own budget.
    expect(await made.read("u", [pair("a"), pair("c")])).toEqual(["same", "unsure"]);
    expect(await made.read("someone-else", [pair("c")])).toEqual(["same"]);
    expect(prompts).toHaveLength(3);
  });
});
