import { describe, expect, it } from "vitest";
import {
  audioFileProblem,
  buildReleaseUpload,
  emptyReleaseDraft,
  hashTrackFiles,
  publishProblem,
  readableUploadError,
  releaseMetadataUri,
  suggestedReleaseType,
  suggestTrackTitle,
  uploadGaps,
  type UploadTrack,
} from "./releaseUpload";

function track(id: string, over: Partial<UploadTrack["metadata"]> = {}): UploadTrack {
  return {
    id,
    name: `${id}.mp3`,
    status: "ready",
    file: new File([id], `${id}.mp3`, { type: "audio/mpeg" }),
    metadata: {
      title: `Track ${id}`,
      artist: "",
      isrc: "",
      explicit: false,
      featuredArtists: "",
      aiDisclosure: { level: "none", facets: [] },
      ...over,
    },
  };
}

const draft = { ...emptyReleaseDraft("Aya Lune", new Date("2026-12-22T10:00:00Z")), releaseTitle: "Night Drive" };

describe("release upload (#3032)", () => {
  it("sends the same request as before the page was rearranged", () => {
    const cover = new Blob(["c"], { type: "image/jpeg" });
    const body = buildReleaseUpload(
      "artist-1",
      { ...draft, genre: "Electronic", moods: ["Chill"], artworkBlob: cover },
      [track("a", { featuredArtists: "Bo, Cy", isrc: "USRC17607839", explicit: true }), track("b", { artist: "Other" })],
      { id: "credit-1", displayName: "aya lune " },
    );
    expect(body.get("artistId")).toBe("artist-1");
    expect(JSON.parse(String(body.get("metadata")))).toEqual({
      type: "single",
      title: "Night Drive",
      primaryArtist: "Aya Lune",
      artistCredits: [{ role: "main", displayName: "Aya Lune", artistId: "credit-1" }],
      genre: "Electronic",
      moods: ["Chill"],
      releaseDate: "2026-12-22",
      remixPrice: "5",
      tracks: [
        { title: "Track a", artist: "Aya Lune", isrc: "USRC17607839", explicit: true, featuredArtists: ["Bo", "Cy"], aiDisclosure: { level: "none", facets: [] } },
        { title: "Track b", artist: "Other", explicit: false, featuredArtists: [], aiDisclosure: { level: "none", facets: [] } },
      ],
    });
    expect(body.getAll("files").map((file) => (file as File).name)).toEqual(["a.mp3", "b.mp3"]);
    expect((body.get("artwork") as File).name).toBe("artwork.png");
  });

  it("falls back to the first track's own cover, and never links a different artist's profile", () => {
    const first = { ...track("a"), artworkBlob: new Blob(["x"], { type: "image/png" }) };
    const body = buildReleaseUpload("artist-1", draft, [first], { id: "credit-1", displayName: "Someone else" });
    expect(body.get("artwork")).not.toBeNull();
    expect(JSON.parse(String(body.get("metadata"))).artistCredits).toEqual([{ role: "main", displayName: "Aya Lune" }]);
  });

  it("asks a tagged file with a credit for the AI declaration only", () => {
    expect(uploadGaps(draft, [track("a", { aiDisclosure: { level: "undeclared", facets: [] } })])).toEqual([
      { field: "aiDisclosure", trackId: "a" },
    ]);
    expect(uploadGaps(draft, [track("a", { aiDisclosure: { level: "partly", facets: [] } })])).toEqual([
      { field: "aiFacets", trackId: "a" },
    ]);
    expect(uploadGaps(draft, [track("a")])).toEqual([]);
    expect(uploadGaps(emptyReleaseDraft(), []).map((gap) => gap.field)).toEqual(["tracks", "releaseTitle", "primaryArtist"]);
  });

  it("names why a file cannot be used", () => {
    expect(audioFileProblem({ name: "a.MP3", type: "", size: 1 })).toBeNull();
    expect(audioFileProblem({ name: "take.aif", type: "", size: 1 })).toBeNull();
    expect(audioFileProblem({ name: "a.pdf", type: "application/pdf", size: 1 })).toBe("unsupported");
    expect(audioFileProblem({ name: "a.wav", type: "audio/wav", size: 201 * 1024 * 1024 })).toBe("tooBig");
  });

  it("offers the usual release type for the number of tracks", () => {
    expect([1, 2, 6, 7].map(suggestedReleaseType)).toEqual(["single", "ep", "ep", "album"]);
  });

  it("keeps the protection record's address and fingerprint", async () => {
    expect(releaseMetadataUri("  Nuit d'Été, Vol. 2 ")).toBe("resonate://release/nuit-d-t-vol-2");
    // SHA-256 of "abc", split over two files.
    expect(await hashTrackFiles([new File(["a"], "1.mp3"), new File(["bc"], "2.mp3")])).toBe(
      "0xba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("explains a failed publish in plain words", () => {
    expect(publishProblem("API 413: Content Too Large")).toBe("tooLarge");
    expect(publishProblem("Failed to fetch")).toBe("network");
    expect(publishProblem("Your smart account needs 1 ETH on Base Sepolia to deposit the Content Protection stake.")).toBe("funding");
    expect(publishProblem("API 400: Artwork must be an image")).toBe("other");
    expect(readableUploadError("API 400: Artwork must be an image")).toBe("Artwork must be an image");
  });
});

describe("suggestTrackTitle", () => {
  it("drops an audio file ending", () => {
    expect(suggestTrackTitle("First Snow.mp3")).toBe("First Snow");
    expect(suggestTrackTitle("First Snow.FLAC")).toBe("First Snow");
  });

  it("keeps a dot that is part of the title", () => {
    expect(suggestTrackTitle("Mr. Blue")).toBe("Mr. Blue");
    expect(suggestTrackTitle("Vol.2")).toBe("Vol.2");
  });

  it("drops the release's artist when it leads the title", () => {
    expect(suggestTrackTitle("HoliznaCC0 - Fire Place", "HoliznaCC0")).toBe("Fire Place");
    expect(suggestTrackTitle("HoliznaCC0 - First Snow.mp3", "HoliznaCC0")).toBe("First Snow");
    expect(suggestTrackTitle("holiznacc0 – Snow Drift", "HoliznaCC0")).toBe("Snow Drift");
    expect(suggestTrackTitle("HoliznaCC0_-_Winter Blues", " HoliznaCC0 ")).toBe("Winter Blues");
  });

  it("leaves another artist's name, and a title that only starts like the artist", () => {
    expect(suggestTrackTitle("Someone Else - Fire Place", "HoliznaCC0")).toBe("Someone Else - Fire Place");
    expect(suggestTrackTitle("Air-Conditioned", "Air")).toBe("Air-Conditioned");
    expect(suggestTrackTitle("Airborne", "Air")).toBe("Airborne");
    expect(suggestTrackTitle("Fire Place")).toBe("Fire Place");
  });

  it("never suggests an empty title", () => {
    expect(suggestTrackTitle(".mp3")).toBe(".mp3");
    expect(suggestTrackTitle("HoliznaCC0 - ", "HoliznaCC0")).toBe("HoliznaCC0 -");
  });
});
