/**
 * The directory review cases (#2822) stay real: each names a test that
 * exists, and the set meets the directories' minimum of five tasks to
 * complete and three to refuse.
 */
import fs from "fs";
import path from "path";
import { DIRECTORY_REVIEW_CASES } from "../modules/mcp/directory_review_cases";
import { MCP_TOOL_NAMES } from "../modules/mcp/mcp.constants";

describe("directory review cases (#2822)", () => {
  it("has at least five positive and three negative cases with unique ids", () => {
    const positive = DIRECTORY_REVIEW_CASES.filter((c) => c.kind === "positive");
    const negative = DIRECTORY_REVIEW_CASES.filter((c) => c.kind === "negative");
    expect(positive.length).toBeGreaterThanOrEqual(5);
    expect(negative.length).toBeGreaterThanOrEqual(3);
    const ids = DIRECTORY_REVIEW_CASES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("uses only tools of the listener endpoint", () => {
    for (const reviewCase of DIRECTORY_REVIEW_CASES) {
      for (const tool of reviewCase.tools) {
        expect({ id: reviewCase.id, tool, listed: (MCP_TOOL_NAMES as readonly string[]).includes(tool) }).toEqual({
          id: reviewCase.id,
          tool,
          listed: true,
        });
      }
    }
  });

  it("names a test that exists for every case", () => {
    for (const reviewCase of DIRECTORY_REVIEW_CASES) {
      const file = path.join(__dirname, reviewCase.coveredBy.file);
      const source = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
      const declared = source.includes(`it(${JSON.stringify(reviewCase.coveredBy.test)}`);
      expect({ id: reviewCase.id, declared }).toEqual({ id: reviewCase.id, declared: true });
    }
  });

  it("is published for reviewers with every case", () => {
    const doc = fs.readFileSync(path.join(__dirname, "../../../docs/architecture/mcp_directory_review.md"), "utf8");
    for (const reviewCase of DIRECTORY_REVIEW_CASES) {
      expect({ id: reviewCase.id, published: doc.includes(`\`${reviewCase.id}\``) }).toEqual({
        id: reviewCase.id,
        published: true,
      });
    }
  });
});
