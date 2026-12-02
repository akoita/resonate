import type { HelpArticle } from "./types";

/**
 * The User Guide house style (`.agents/skills/writing-resonate-user-guide`):
 * no walls of text. Long blocks are restructured into steps, lists,
 * definitions, tables or subsections, not trimmed to fit.
 */
export const HELP_STYLE_LIMITS = {
  /** A paragraph or a callout. */
  paragraph: 60,
  /** One list item or step. */
  item: 45,
  /** One definition or table cell. Shared rule copy (How your DJ picks) runs a little longer. */
  definition: 70,
  /** Everything a section says. */
  section: 400,
} as const;

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Every block that breaks a limit, as `section: what (n words)`. */
export function styleViolations(article: HelpArticle): string[] {
  const found: string[] = [];
  for (const section of article.sections) {
    let total = 0;
    const check = (text: string, limit: number, what: string) => {
      const n = words(text);
      total += n;
      if (n > limit) found.push(`${section.id}: ${what} (${n} words, limit ${limit})`);
    };
    for (const block of section.blocks) {
      switch (block.kind) {
        case "paragraph":
          check(block.text, HELP_STYLE_LIMITS.paragraph, "paragraph");
          break;
        case "callout":
          check(block.text, HELP_STYLE_LIMITS.paragraph, `callout "${block.title ?? block.tone}"`);
          break;
        case "steps":
        case "list":
          block.items.forEach((item, i) => check(item, HELP_STYLE_LIMITS.item, `${block.kind} item ${i + 1}`));
          break;
        case "definitions":
          block.items.forEach((item) => check(item.description, HELP_STYLE_LIMITS.definition, `definition "${item.term}"`));
          break;
        case "table":
          block.rows.forEach((row, r) =>
            row.forEach((cell, c) => check(cell, HELP_STYLE_LIMITS.definition, `table row ${r + 1} cell ${c + 1}`)),
          );
          break;
        default:
          break;
      }
    }
    if (total > HELP_STYLE_LIMITS.section) found.push(`${section.id}: section (${total} words, limit ${HELP_STYLE_LIMITS.section})`);
  }
  return found;
}

