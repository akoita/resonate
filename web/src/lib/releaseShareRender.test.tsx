// @vitest-environment node
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isReleaseShareable } from "./releaseShare";
import { fitFontSize, isDrawable } from "./releaseShareImage";
import { accentOf, renderReleaseImage } from "./releaseShareRender";

const release = (over: object = {}) => ({
  id: "rel-1",
  title: "Glass Rivers",
  primaryArtist: "Lune Mercier",
  status: "ready",
  rightsRoute: "STANDARD_ESCROW",
  artworkMimeType: "image/png",
  artworkRevision: 1,
  tracks: [{ id: "t-1", contentStatus: "clean" }],
  ...over,
});

const realFetch = globalThis.fetch;

/** A backend with this release, a red cover and a measured song. */
async function backend(body: object | null) {
  const cover = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#c02020" } }).png().toBuffer();
  const seen: string[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    // next/og loads its own parts with fetch.
    if (!url.includes("/catalog/")) return realFetch(input, init);
    seen.push(url);
    if (url.endsWith("/artwork")) return new Response(new Uint8Array(cover));
    if (url.endsWith("/loudness")) return Response.json({ hz: 20, parts: { original: btoa("abcdefgh") } });
    return body ? Response.json(body) : new Response(null, { status: 404 });
  });
  return seen;
}

afterEach(() => vi.unstubAllGlobals());

describe("release share image (#3033)", () => {
  it.each([
    ["wide", 1200, 630],
    ["square", 1080, 1080],
    ["story", 1080, 1920],
  ] as const)("draws %s at its size", async (format, width, height) => {
    await backend(release());
    const image = await renderReleaseImage("rel-1", format);
    expect(await sharp(Buffer.from(image!)).metadata()).toMatchObject({ format: "png", width, height });
  });

  it("draws nothing once a release is withdrawn, even one it drew before", async () => {
    await backend(release({ id: "rel-2" }));
    expect(await renderReleaseImage("rel-2", "square")).not.toBeNull();
    const seen = await backend(release({ id: "rel-2", status: "withdrawn" }));
    expect(await renderReleaseImage("rel-2", "square")).toBeNull();
    expect(seen.some((url) => url.endsWith("/artwork"))).toBe(false);
    await backend(null);
    expect(await renderReleaseImage("rel-2", "square")).toBeNull();
  });

  it("is drawn once per cover, and again when the cover changes", async () => {
    let seen = await backend(release({ id: "rel-3" }));
    await renderReleaseImage("rel-3", "square");
    await renderReleaseImage("rel-3", "square");
    expect(seen.filter((url) => url.endsWith("/artwork"))).toHaveLength(1);
    seen = await backend(release({ id: "rel-3", artworkRevision: 2 }));
    await renderReleaseImage("rel-3", "square");
    expect(seen.filter((url) => url.endsWith("/artwork"))).toHaveLength(1);
  });

  it("only shows music people can play", () => {
    const can = (over: object) => isReleaseShareable(release(over) as never);
    expect(can({})).toBe(true);
    expect(can({ status: "processing" })).toBe(false);
    expect(can({ rightsRoute: "QUARANTINED_REVIEW" })).toBe(false);
    expect(can({ rightsRoute: "BLOCKED" })).toBe(false);
    expect(can({ tracks: [] })).toBe(false);
    expect(can({ tracks: [{ id: "t", contentStatus: "quarantined" }] })).toBe(false);
  });

  it("takes the cover's own colour, light enough to read, and invents none for a grey cover", () => {
    const fill = (rgb: number[]) => Uint8Array.from(Array.from({ length: 300 }, () => rgb).flat());
    const [r, g, b] = accentOf(fill([192, 32, 32])).match(/\w\w/g)!.map((hex) => parseInt(hex, 16));
    expect(r).toBeGreaterThan(g + 40);
    expect(Math.abs(g - b)).toBeLessThan(3);
    expect(accentOf(fill([90, 90, 90]))).toBe("#DAD7E6");
  });

  it("leaves out names it can't set properly, and shrinks long ones", () => {
    expect(isDrawable("夜の高速道路")).toBe(true);
    expect(isDrawable("Ночной поезд")).toBe(true);
    expect(isDrawable("ليل المدينة")).toBe(false);
    expect(fitFontSize("The Unreasonable Persistence of Summer Rain", 500, 3, 84, 30)).toBeLessThan(fitFontSize("Glass", 500, 3, 84, 30));
  });
});
