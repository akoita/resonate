import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Quiet dark theme (#3048, #3057): soft dark greys, flat violet for what can be
 * pressed or is selected, Tomato for sound, and covers that carry the rest of
 * the colour. This keeps violet in its tokens, so it can't creep back as
 * decoration, and keeps text and labels readable.
 */
const SRC = path.join(__dirname, "..");

/** Where the violet tokens and the logo live, or where violet names a kind of song section. */
const ALLOWED = new Set([
  "app/icon.svg",
  "lib/brand.ts",
  "lib/remixSectionKinds.ts",
  "lib/releaseShareImage.tsx",
  "lib/resonanceStoryImage.tsx",
  "styles/tokens.css",
]);

const COLOUR = /#([0-9a-f]{8}|[0-9a-f]{6})\b|rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/gi;
const TAILWIND_VIOLET = /\b(?:text|bg|border|from|via|to|ring|fill|stroke|accent|outline)-(?:violet|purple|indigo|fuchsia)-\d+/g;

function isViolet([r, g, b]: number[]): boolean {
  const max = Math.max(r, g, b);
  const chroma = max - Math.min(r, g, b);
  // Greys with a slight cool cast are still greys.
  if (chroma <= 12) return false;
  const sector = max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
  return sector * 60 >= 240 && sector * 60 <= 300;
}

function rgb(hex: string): number[] {
  return [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
}

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.(css|svg|tsx?)$/.test(entry.name) && !entry.name.includes(".test.") ? [full] : [];
  });
}

function violets(text: string): string[] {
  const literals = [...text.matchAll(COLOUR)]
    .filter((match) => isViolet(match[1] ? rgb(match[1]) : match.slice(2, 5).map(Number)))
    .map(([literal]) => literal);
  return [...literals, ...(text.match(TAILWIND_VIOLET) ?? [])];
}

function token(name: string): string {
  const css = fs.readFileSync(path.join(__dirname, "tokens.css"), "utf8");
  const value = css.match(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6}|var\\((--[\\w-]+)\\))`));
  if (!value) throw new Error(`${name} is not a colour in tokens.css`);
  return value[2] ? token(value[2]) : value[1];
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex.slice(1)).map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(token(a)), luminance(token(b))].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

describe("quiet dark theme", () => {
  it("knows violet when it sees it", () => {
    expect(violets("#7C5CFF rgba(124, 92, 255, 0.2) bg-violet-500/20")).toHaveLength(3);
    expect(violets("#FF6B4A #F5F5F5 rgba(255, 255, 255, 0.1) #60A5FA")).toEqual([]);
  });

  it("has no violet outside the tokens", () => {
    const found = sources(SRC)
      .map((file) => [path.relative(SRC, file), violets(fs.readFileSync(file, "utf8"))] as const)
      .filter(([file, hits]) => hits.length > 0 && !ALLOWED.has(file))
      .map(([file, hits]) => `${file}: ${[...new Set(hits)].join(", ")}`);
    expect(found, "use the --r-* tokens in src/styles/tokens.css").toEqual([]);
  });

  it.each(["--r-canvas", "--r-surface-low", "--r-surface-mid", "--r-surface-high", "--r-surface-highest"])(
    "keeps text readable on %s",
    (surface) => {
      for (const text of ["--r-on-surface", "--r-on-surface-variant", "--r-on-surface-muted", "--r-primary-soft"]) {
        expect(contrast(text, surface), text).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it("keeps the violet button fill out of text, where it is too dim", () => {
    const dim = /(?:^|[^-\w])(?:color|fill)\s*:\s*["']?var\(--r-(?:primary|agent)\)/m;
    expect(sources(SRC).filter((file) => dim.test(fs.readFileSync(file, "utf8"))).map((file) => path.relative(SRC, file)), "use --r-primary-soft").toEqual([]);
  });

  it("keeps labels readable on the button fills", () => {
    expect(contrast("--r-on-primary", "--r-primary")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("--r-on-primary", "--r-primary-hover")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("--r-on-play", "--r-play")).toBeGreaterThanOrEqual(4.5);
  });
});
