/**
 * Keeps the assistant scenario suite (#2850) honest: every covered scenario
 * names a test that exists, every gap says where it is tracked, and the
 * public parity table lists every scenario.
 */
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { ASSISTANT_SCENARIOS } from "../modules/mcp/assistant_scenarios";

const TESTS_DIR = __dirname;
const DOC = join(__dirname, "..", "..", "..", "docs", "architecture", "assistant_scenarios.md");

describe("assistant scenario suite (#2850)", () => {
  it("has unique ids and at least 20 covered scenarios", () => {
    const ids = ASSISTANT_SCENARIOS.map((scenario) => scenario.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ASSISTANT_SCENARIOS.filter((scenario) => scenario.status === "covered").length).toBeGreaterThanOrEqual(20);
  });

  it("names an existing test for every covered scenario", () => {
    const missing = ASSISTANT_SCENARIOS.flatMap((scenario) => {
      if (scenario.status !== "covered") return [];
      const path = join(TESTS_DIR, scenario.coveredBy.file);
      if (!existsSync(path)) return [`${scenario.id}: no file ${scenario.coveredBy.file}`];
      const source = readFileSync(path, "utf8");
      // A plain `it(` (not `xit(`, `it.skip(` or a comment), in a file with no skipped describe.
      const name = scenario.coveredBy.test.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const live = new RegExp(`^\\s*it\\(\\s*"${name}"`, "m").test(source);
      if (!live) return [`${scenario.id}: no running test "${scenario.coveredBy.test}" in ${scenario.coveredBy.file}`];
      return /describe\.skip\(|xdescribe\(/.test(source) ? [`${scenario.id}: ${scenario.coveredBy.file} skips a describe block`] : [];
    });
    expect(missing).toEqual([]);
  });

  it("claims at least one check per covered scenario and says where each gap is tracked", () => {
    for (const scenario of ASSISTANT_SCENARIOS) {
      if (scenario.status === "covered") expect(scenario.checks.length).toBeGreaterThan(0);
      else expect(scenario.trackedIn).toMatch(/^#\d+$/);
    }
  });

  it("covers the credited artist on at least one search and one track answer", () => {
    const credited = ASSISTANT_SCENARIOS.filter(
      (scenario) => scenario.status === "covered" && scenario.checks.includes("credited_artist"),
    );
    expect(credited.map((scenario) => scenario.surface)).toEqual(expect.arrayContaining(["search", "release"]));
  });

  it("keeps the parity counts in the public table in step with the list", () => {
    const doc = readFileSync(DOC, "utf8");
    const counts = new Map<string, { covered: number; gaps: number }>();
    for (const scenario of ASSISTANT_SCENARIOS) {
      const entry = counts.get(scenario.surface) ?? { covered: 0, gaps: 0 };
      if (scenario.status === "covered") entry.covered += 1;
      else entry.gaps += 1;
      counts.set(scenario.surface, entry);
    }
    for (const [surface, { covered, gaps }] of counts) {
      const state = gaps === 0 ? "live" : covered === 0 ? "missing" : "partial";
      expect(doc).toContain(`| ${surface.replace("_", " ")} | ${covered} | ${gaps} | ${state} |`);
    }
  });

  it("lists every scenario in the public parity table", () => {
    const doc = readFileSync(DOC, "utf8");
    const missing = ASSISTANT_SCENARIOS.filter((scenario) => !doc.includes(`\`${scenario.id}\``)).map((s) => s.id);
    expect(missing).toEqual([]);
  });
});
