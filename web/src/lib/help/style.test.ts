import { describe, expect, it } from "vitest";
import { HELP_ARTICLES } from "./content";
import { styleViolations } from "./style";

describe("help writing style", () => {
  it("keeps every article within the length limits", () => {
    for (const article of HELP_ARTICLES) {
      const found = styleViolations(article);
      expect(found, `${article.slug} breaks the User Guide style (restructure, don't trim):\n${found.join("\n")}`).toEqual([]);
    }
  });

  it("gives every table row one cell per column", () => {
    for (const article of HELP_ARTICLES) {
      for (const section of article.sections) {
        for (const block of section.blocks) {
          if (block.kind !== "table") continue;
          expect(block.columns.length, `${article.slug}#${section.id}`).toBeGreaterThan(1);
          for (const row of block.rows) expect(row.length, `${article.slug}#${section.id}`).toBe(block.columns.length);
        }
      }
    }
  });
});
