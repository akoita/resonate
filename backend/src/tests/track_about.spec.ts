import { shapeTrackAbout, TRACK_ABOUT_NOTE_MAX_LENGTH, type TrackAboutInput } from "../modules/catalog/track_about";

function input(overrides: Partial<TrackAboutInput> = {}, release: Partial<TrackAboutInput["release"]> = {}): TrackAboutInput {
  return {
    id: "trk-1",
    title: "Night Swim",
    trackArtist: null,
    aiDisclosureLevel: "NONE",
    release: {
      id: "rel-1",
      title: "Tides",
      artistId: "art-1",
      primaryArtist: "Ama",
      featuredArtists: null,
      genre: "Afrobeat",
      label: "Blue Room",
      releaseDate: new Date("2024-05-03T00:00:00Z"),
      artistDisplayName: "Ama",
      artistSummary: "Ama makes warm late-night music in Lagos.",
      credits: [],
      ...release,
    },
    originalStemAudioFeatures: {
      schemaVersion: "stem-audio-features/v1",
      extractor: { name: "librosa", version: "0.10" },
      tempoBpm: 118.4,
      tempoConfidence: 0.8,
      key: { tonic: "A", mode: "minor", confidence: 0.4 },
      energyRms: 0.15,
      onsetDensity: 4,
    },
    pickNote: null,
    liveShow: null,
    ...overrides,
  };
}

describe("shapeTrackAbout (#2771)", () => {
  it("names a source for every fact", () => {
    const about = shapeTrackAbout(input());
    for (const [field, fact] of Object.entries(about)) {
      if (field === "trackId") continue;
      expect(fact).toEqual(expect.objectContaining({ source: expect.any(String) }));
      expect(fact).toHaveProperty("value");
    }
  });

  it("shapes release facts and links the primary artist to the profile", () => {
    const about = shapeTrackAbout(input());
    expect(about.title).toEqual({ value: "Night Swim", source: "release" });
    expect(about.year).toEqual({ value: 2024, source: "release" });
    expect(about.label.value).toBe("Blue Room");
    expect(about.genre.value).toBe("Afrobeat");
    expect(about.artists.value).toEqual([{ name: "Ama", artistId: "art-1", role: "primary" }]);
    expect(about.artistNote.value).toEqual({ artistId: "art-1", name: "Ama", text: "Ama makes warm late-night music in Lagos." });
    expect(about.aiDisclosure).toEqual({ value: "NONE", source: "artist_declaration" });
  });

  it("reads tempo, key and energy from the measurement only", () => {
    const about = shapeTrackAbout(input());
    expect(about.tempoBpm).toEqual({ value: 118, source: "measurement" });
    expect(about.key).toEqual({ value: "A minor", source: "measurement" });
    expect(about.energy).toEqual({ value: "medium", source: "measurement" });
  });

  it("returns null for facts that are not known, never a guess", () => {
    const about = shapeTrackAbout(
      input(
        { originalStemAudioFeatures: null, aiDisclosureLevel: "SOMETHING" },
        { genre: "  ", label: null, releaseDate: null, artistSummary: null },
      ),
    );
    expect(about.tempoBpm).toEqual({ value: null, source: "measurement" });
    expect(about.key.value).toBeNull();
    expect(about.energy.value).toBeNull();
    expect(about.genre.value).toBeNull();
    expect(about.label.value).toBeNull();
    expect(about.year.value).toBeNull();
    expect(about.aiDisclosure.value).toBeNull();
    expect(about.artistNote.value).toBeNull();
    expect(about.pick.value).toBeNull();
    expect(about.show.value).toBeNull();
  });

  it("prefers release credits, keeps featured artists and their own profiles", () => {
    const about = shapeTrackAbout(
      input({}, {
        credits: [
          { role: "primary", displayName: "Ama", artistId: "art-1", artistSummary: "From the credit." },
          { role: "featured", displayName: "Kojo", artistId: "art-2" },
        ],
        featuredArtists: "kojo, Lina",
      }),
    );
    expect(about.artists.value).toEqual([
      { name: "Ama", artistId: "art-1", role: "primary" },
      { name: "Kojo", artistId: "art-2", role: "featured" },
      { name: "Lina", artistId: null, role: "featured" },
    ]);
    expect(about.artistNote.value?.text).toBe("From the credit.");
  });

  it("does not attach a profile note to an unlinked per-track artist", () => {
    const about = shapeTrackAbout(input({ trackArtist: "Someone Else" }));
    expect(about.artists.value).toEqual([{ name: "Someone Else", artistId: null, role: "primary" }]);
    expect(about.artistNote.value).toBeNull();
  });

  it("never links or quotes the profile of an ambiguous credit", () => {
    const about = shapeTrackAbout(
      input({}, {
        artistId: "manager-1",
        artistDisplayName: "Label Team",
        credits: [{ role: "primary", displayName: "Ama", artistId: "art-9", identityStatus: "ambiguous", artistSummary: "Someone else." }],
      }),
    );
    expect(about.artists.value).toEqual([{ name: "Ama", artistId: null, role: "primary" }]);
    expect(about.artistNote.value).toBeNull();
  });

  it("splits a per-track artist list and links names the credits resolved", () => {
    const about = shapeTrackAbout(
      input({ trackArtist: "Ama, Kojo" }, {
        credits: [
          { role: "primary", displayName: "Ama", artistId: "art-1", identityStatus: "selected" },
          { role: "primary", displayName: "Kojo", artistId: "art-2", identityStatus: "ambiguous" },
        ],
      }),
    );
    expect(about.artists.value).toEqual([
      { name: "Ama", artistId: "art-1", role: "primary" },
      { name: "Kojo", artistId: null, role: "primary" },
    ]);
  });

  it("does not cut an emoji in half when bounding the note", () => {
    const summary = `${"x".repeat(TRACK_ABOUT_NOTE_MAX_LENGTH - 2)}🎶🎶🎶`;
    const text = shapeTrackAbout(input({}, { artistSummary: summary })).artistNote.value!.text;
    expect(Array.from(text)).toHaveLength(TRACK_ABOUT_NOTE_MAX_LENGTH);
    expect(text).not.toMatch(/\uFFFD/);
    expect(text.endsWith("🎶…")).toBe(true);
  });

  it("bounds the artist note", () => {
    const about = shapeTrackAbout(input({}, { artistSummary: "x".repeat(1000) }));
    expect(Array.from(about.artistNote.value!.text)).toHaveLength(TRACK_ABOUT_NOTE_MAX_LENGTH);
    expect(about.artistNote.value?.text.endsWith("…")).toBe(true);
  });

  it("keeps at most two pick reasons and the curator", () => {
    const about = shapeTrackAbout(
      input({ pickNote: { explanation: [" Matches your Afrobeat mix. ", "", "Matches your Afrobeat mix.", "Similar energy.", "Third."], curatedBy: "llm" } }),
    );
    expect(about.pick).toEqual({
      value: { reasons: ["Matches your Afrobeat mix.", "Similar energy."], curatedBy: "llm" },
      source: "pick_note",
    });
    const rules = shapeTrackAbout(input({ pickNote: { explanation: ["Because."], curatedBy: "other" } }));
    expect(rules.pick.value?.curatedBy).toBe("rules");
  });

  it("passes a live show through with its source", () => {
    const show = { id: "show-1", slug: "ama-lagos", title: "Ama live", city: "Lagos", country: "NG" };
    expect(shapeTrackAbout(input({ liveShow: show })).show).toEqual({ value: show, source: "shows" });
  });
});

describe("the artist's track note (#2794)", () => {
  it("is absent without a note", () => {
    expect(shapeTrackAbout(input()).trackNote).toEqual({ value: null, source: "artist_note" });
  });

  it("is credited to the release's own artist and labelled as the artist's note", () => {
    const about = shapeTrackAbout(input({ trackNote: "  Recorded in one take.  " }));
    expect(about.trackNote).toEqual({ value: { name: "Ama", text: "Recorded in one take." }, source: "artist_note" });
  });

  it("falls back to the first credited artist", () => {
    const about = shapeTrackAbout(input({ trackNote: "Hi" }, { artistDisplayName: null, primaryArtist: "Kofi" }));
    expect(about.trackNote.value?.name).toBe("Kofi");
  });
});

describe("the credited artist, not the uploading account (#2849)", () => {
  const uploadedByAccount = { artistDisplayName: "Bouba", primaryArtist: "Booba" };

  it("puts the artist's note under the credited artist", () => {
    const about = shapeTrackAbout(input({ trackNote: "Recorded in one take." }, uploadedByAccount));
    expect(about.trackNote.value?.name).toBe("Booba");
  });

  it("names the credited artist on the recorded intro", () => {
    const about = shapeTrackAbout(input({ introDurationMs: 9000 }, uploadedByAccount));
    expect(about.intro.value?.name).toBe("Booba");
  });

  it("keeps a credited name with a comma whole", () => {
    const about = shapeTrackAbout(input({ trackArtist: "Tyler, The Creator", trackNote: "Hi" }, uploadedByAccount));
    expect(about.trackNote.value?.name).toBe("Tyler, The Creator");
  });

  it("uses the account label only when nothing is credited", () => {
    const about = shapeTrackAbout(
      input({ introDurationMs: 9000 }, { artistDisplayName: "Bouba", primaryArtist: null }),
    );
    expect(about.intro.value?.name).toBe("Bouba");
  });
});
