import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.join(__dirname, "..");

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.(css|tsx)$/.test(entry.name) && !entry.name.includes(".test.") ? [full] : [];
  });
}

describe("scrollbars", () => {
  // These properties turn the shared scrollbar style off, and Windows then
  // draws a wide bar with arrows. See identity-refresh.css.
  it("are styled in one place", () => {
    const own = sources(SRC)
      .filter((file) => /scrollbar-color:|scrollbar-width:\s*(thin|auto)|scrollbarColor|scrollbarWidth:\s*"(thin|auto)"/.test(
        fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""),
      ))
      .map((file) => path.relative(SRC, file));
    expect(own).toEqual([path.join("styles", "identity-refresh.css")]);
  });
});
