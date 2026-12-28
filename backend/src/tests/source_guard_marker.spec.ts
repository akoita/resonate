// @source-guard: reads source files from disk, so CI runs it on every backend change
// (.github/scripts/select-backend-tests.sh).
/**
 * Guard: a spec that walks the source tree carries the `@source-guard` marker.
 *
 * Pull request checks run only the specs Jest relates to the changed files
 * through imports. A spec that reads sources from disk imports none of them,
 * so it is selected only when it carries the marker. Without it, a change that
 * breaks the guard merges green.
 */
import { readdirSync, readFileSync } from "fs";
import { join } from "path";

const MARKER = /^\/\/ @source-guard\b/m;
const WALKS_SOURCES = /readdirSync\(/;
const NAMES_SOURCES = /modules/i;
/** Specs that list a directory of fixtures or outputs, not of sources. */
const NOT_SOURCES = new Set(["show_campaign_fixtures.spec.ts", "encryption-render-decrypt.spec.ts"]);

describe("source guard marker", () => {
  it("is on every unit spec that walks the source tree", () => {
    const unmarked = readdirSync(__dirname)
      .filter((name) => name.endsWith(".spec.ts") && !name.endsWith(".integration.spec.ts"))
      .filter((name) => !NOT_SOURCES.has(name))
      .filter((name) => {
        const text = readFileSync(join(__dirname, name), "utf8");
        return WALKS_SOURCES.test(text) && NAMES_SOURCES.test(text) && !MARKER.test(text);
      });
    expect(unmarked).toEqual([]);
  });
});
