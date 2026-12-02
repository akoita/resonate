import { describe, expect, it } from "vitest";
import { HELP_ARTICLES } from "./content";
import { styleViolations } from "./style";

/**
 * Articles written before the style existed, with how many blocks still break
 * a limit. Legacy debt: a count may only go down, and an article leaves the
 * list once it is clean. New articles are never added here.
 */
const LEGACY_VIOLATIONS: Record<string, number> = {
  "getting-started": 3,
  "legal-privacy-refunds": 1,
  "platform-notices": 5,
  "account-suspension": 1,
  "admin-users": 16,
  "smart-wallet": 3,
  "discover-music": 16,
  "playing-music": 23,
  "crate-digger": 7,
  "library-playlists": 8,
  "marketplace-buy": 4,
  "immediate-delivery-and-withdrawal": 4,
  "marketplace-sell": 4,
  "create-ai-music": 18,
  "remix-studio": 19,
  "upload-music": 8,
  "artist-profile": 9,
  "artist-analytics": 7,
  "withdraw-a-release": 1,
  "punchline-drops": 6,
  "shows-back": 5,
  "shows-run": 1,
  community: 2,
  "settings-privacy": 7,
  "product-analytics": 3,
  "delete-your-account": 1,
  "contact-support": 2,
  "connected-assistants": 3,
};

describe("help writing style", () => {
  it("keeps every article within the length limits, or within its legacy allowance", () => {
    for (const article of HELP_ARTICLES) {
      const found = styleViolations(article);
      const allowed = LEGACY_VIOLATIONS[article.slug] ?? 0;
      expect(found.length, `${article.slug} breaks the User Guide style:\n${found.join("\n")}`).toBeLessThanOrEqual(allowed);
    }
  });

  it("shrinks the legacy allowance as articles are rewritten", () => {
    for (const [slug, allowed] of Object.entries(LEGACY_VIOLATIONS)) {
      const article = HELP_ARTICLES.find((a) => a.slug === slug);
      expect(article, `${slug} is in LEGACY_VIOLATIONS but no longer exists`).toBeDefined();
      const actual = article ? styleViolations(article).length : 0;
      expect(actual, `${slug} now has ${actual} violations: lower its LEGACY_VIOLATIONS entry (remove it at 0)`).toBe(allowed);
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
