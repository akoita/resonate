import { describe, expect, it } from "vitest";
import { coverFitsAsIs, resizedCover } from "./releaseCover";

describe("release cover (#3032)", () => {
  it("sends a cover the server accepts exactly as chosen", () => {
    expect(coverFitsAsIs("image/jpeg", 2_000_000, 3000, 3000)).toBe(true);
    expect(coverFitsAsIs("image/png", 9 * 1024 * 1024, 3000, 3000)).toBe(false);
    expect(coverFitsAsIs("image/jpeg", 2_000_000, 5000, 5000)).toBe(false);
    // The type some music files give their embedded cover; redrawn as a real JPEG.
    expect(coverFitsAsIs("image/jpg", 1000, 600, 600)).toBe(false);
  });

  it("shrinks a cover that is too large and never enlarges one", () => {
    expect(resizedCover(6000, 6000)).toEqual({ width: 3000, height: 3000 });
    expect(resizedCover(6000, 3000)).toEqual({ width: 3000, height: 1500 });
    expect(resizedCover(600, 600)).toEqual({ width: 600, height: 600 });
  });
});
