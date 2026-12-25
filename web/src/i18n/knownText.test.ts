import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import knownFr from "./known/fr.json";
import { knownTextTranslator } from "./knownText";

describe("knownTextTranslator", () => {
  const say = knownTextTranslator({
    "Couldn't save.": "Échec.",
    "{count} tracks in queue": "{count} titres",
    "“{title}” · {count} tracks in queue": "« {title} » · {count} titres",
  });

  it("says a known sentence, whatever its apostrophes", () => {
    expect(say("Couldn't save.")).toBe("Échec.");
    expect(say("Couldn’t save.")).toBe("Échec.");
  });

  it("carries the changing parts over, and prefers the most specific sentence", () => {
    expect(say("3 tracks in queue")).toBe("3 titres");
    expect(say("“$& (live)” · 3 tracks in queue")).toBe("« $& (live) » · 3 titres");
  });

  it("leaves unknown and missing text alone", () => {
    expect(say("Something else.")).toBe("Something else.");
    expect(say(null)).toBeNull();
    expect(say(undefined)).toBeUndefined();
  });
});

describe("known sentences", () => {
  const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((found) => found[1]).sort();

  it("keep the same placeholders in the translation", () => {
    for (const [english, french] of Object.entries(knownFr)) {
      expect(placeholders(french), english).toEqual(placeholders(english));
    }
  });

  // A sentence reworded in the code would silently fall back to English.
  it("are still written somewhere in the web app or the backend", () => {
    const code = (function read(directory: string): string {
      return readdirSync(directory, { withFileTypes: true })
        .map((entry) => {
          const path = join(directory, entry.name);
          if (entry.isDirectory()) return entry.name === "node_modules" ? "" : read(path);
          return /\.tsx?$/.test(entry.name) && !/\.(test|spec)\./.test(entry.name) ? readFileSync(path, "utf8") : "";
        })
        .join("\n");
    });
    const root = join(__dirname, "../../..");
    const source = [join(root, "web/src"), join(root, "backend/src")]
      .map(code)
      .join("\n")
      .replace(/’/g, "'")
      .replace(/\\(["'`])/g, "$1");
    // The code may build a sentence from parts, so a few words in a row are enough.
    const lost = Object.keys(knownFr).filter((english) => {
      const words = english.replace(/’/g, "'").split(/\s+/);
      const literal = Math.max(...english.replace(/\{\w+\}\S*/g, "|").split("|").map((part) => part.trim().split(/\s+/).length));
      const run = Math.min(literal, words.length <= 2 ? 1 : words.length > 8 ? 4 : 2);
      return !words.some((_, start) => {
        const part = words.slice(start, start + run);
        return part.length === run && !part.some((word) => /[{}]/.test(word)) && source.includes(part.join(" ").replace(/\.$/, ""));
      });
    });
    expect(lost).toEqual([]);
    // Reads the whole web and backend source once, which takes a few seconds.
  }, 30_000);
});
