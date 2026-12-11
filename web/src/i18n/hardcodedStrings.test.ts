import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Ratchet for the i18n migration (#838). Files listed here have moved their
 * user-visible text to src/i18n/messages; this test keeps new English from
 * creeping back in as JSX text or as a literal label attribute. Add a file
 * once it is migrated. The list may only grow.
 */
const MIGRATED_FILES = [
  "src/components/layout/Sidebar.tsx",
  "src/components/layout/Topbar.tsx",
];

const LABEL_ATTRIBUTES = ["aria-label", "title", "placeholder", "alt", "ariaLabel", "label"];

/** Lines that hold user-visible English outside a message call. */
export function hardcodedText(source: string): string[] {
  const findings: string[] = [];
  const lines = source.split("\n");
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*") || trimmed.startsWith("{/*")) return;
    const where = `${index + 1}: ${trimmed}`;
    // A literal label attribute: aria-label="Open menu", title="Help".
    for (const attribute of LABEL_ATTRIBUTES) {
      if (new RegExp(`(^|\\s)${attribute}=["'][^"']*[A-Za-z]{2}`).test(line)) findings.push(where);
    }
    // Text between tags: <span>Signed in</span>, or a line of bare JSX text.
    if (/>\s*[A-Za-z][^<>{}]*[A-Za-z]\s*</.test(line) && !/=>\s*[A-Za-z]/.test(line)) findings.push(where);
    if (/^[A-Z][a-z]+( [A-Za-z]+)*[.!?]?$/.test(trimmed)) findings.push(where);
    // Template-literal prose inside a label attribute.
    if (/(aria-label|title)=\{`[^`]*[A-Za-z]{3,} [A-Za-z]/.test(line)) findings.push(where);
  });
  return [...new Set(findings)];
}

describe("hardcoded user-visible text (#838)", () => {
  it.each(MIGRATED_FILES)("%s takes its text from the message catalog", (file) => {
    const source = readFileSync(path.resolve(__dirname, "../..", file), "utf8");
    expect(hardcodedText(source)).toEqual([]);
  });

  it("flags the patterns it is meant to catch", () => {
    expect(hardcodedText('<button aria-label="Open menu">')).toHaveLength(1);
    expect(hardcodedText("<span>Signed in</span>")).toHaveLength(1);
    expect(hardcodedText("          Signed in")).toHaveLength(1);
    expect(hardcodedText('<span>{t("signedIn")}</span>')).toEqual([]);
    expect(hardcodedText('<svg viewBox="0 0 24 24" fill="none">')).toEqual([]);
  });
});
