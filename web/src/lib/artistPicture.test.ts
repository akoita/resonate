import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ARTIST_PICTURE_MAX_SOURCE_BYTES,
  ArtistPictureError,
  artistInitials,
  centredSquare,
  prepareArtistPicture,
} from "./artistPicture";

describe("artist picture (#3031)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("takes the centred square and never enlarges a small picture", () => {
    expect(centredSquare(4000, 3000)).toEqual({ x: 500, y: 0, side: 3000, size: 1024 });
    expect(centredSquare(300, 500)).toEqual({ x: 0, y: 100, side: 300, size: 300 });
  });

  it("says which problem a picture has", async () => {
    const huge = { size: ARTIST_PICTURE_MAX_SOURCE_BYTES + 1 } as File;
    await expect(prepareArtistPicture(huge)).rejects.toMatchObject({ problem: "tooBig" });
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("decode")));
    await expect(prepareArtistPicture({ size: 10 } as File)).rejects.toBeInstanceOf(ArtistPictureError);
  });

  it("makes initials from any script", () => {
    expect(artistInitials("  aya lune trio ")).toBe("AL");
    expect(artistInitials("🎧 dj")).toBe("🎧D");
    expect(artistInitials(" ")).toBe("");
  });
});
