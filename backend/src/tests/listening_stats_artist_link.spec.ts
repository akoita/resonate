import { toTrackInfo } from "../modules/listening_stats/listening_stats.service";

/**
 * An artist's name in Your listening and Resonance links to that artist's own
 * profile, never to the account that uploaded the release (`release.artistId`).
 */
function row(overrides: {
  trackArtist?: string | null;
  primaryArtist?: string | null;
  credits?: Array<{ role: string; displayName: string; artistId: string; identityStatus: string }>;
}) {
  return {
    id: "track_1",
    title: "Run",
    artist: overrides.trackArtist ?? null,
    contentStatus: "ready",
    rightsRoute: null,
    release: {
      id: "release_1",
      title: "Echoes",
      status: "published",
      rightsRoute: null,
      withdrawnAt: null,
      withdrawalReason: null,
      artistId: "uploader_account",
      primaryArtist: overrides.primaryArtist ?? null,
      genre: null,
      moods: [],
      artworkUrl: null,
      artworkMimeType: null,
      artworkRevision: 0,
      artist: { displayName: "Beker" },
      artistCredits: overrides.credits ?? [],
    },
  } as unknown as Parameters<typeof toTrackInfo>[0];
}

describe("listening stats artist links", () => {
  it("links the credited artist's own profile", () => {
    const info = toTrackInfo(
      row({ credits: [{ role: "main", displayName: "Leona Lewis", artistId: "leona", identityStatus: "resolved" }] }),
    );
    expect(info.artistName).toBe("Leona Lewis");
    expect(info.artistId).toBe("leona");
  });

  it("never links the uploader's account when the credit is free text", () => {
    const info = toTrackInfo(row({ primaryArtist: "Leona Lewis" }));
    expect(info.artistName).toBe("Leona Lewis");
    expect(info.artistId).toBeNull();
    expect(info.artistKey).toBe("name:leona lewis");
  });

  it("drops the link when the track names someone else, or the credit is ambiguous", () => {
    const credits = [{ role: "main", displayName: "Leona Lewis", artistId: "leona", identityStatus: "resolved" }];
    expect(toTrackInfo(row({ trackArtist: "Someone Else", credits })).artistId).toBeNull();
    expect(
      toTrackInfo(row({ credits: [{ ...credits[0], identityStatus: "ambiguous" }] })).artistId,
    ).toBeNull();
  });
});
