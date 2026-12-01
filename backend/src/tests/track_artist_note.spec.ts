import {
  checkTrackArtistNote,
  ownerTrackArtistNoteView,
  TRACK_ARTIST_NOTE_MAX_LENGTH,
} from "../modules/catalog/track_artist_note";

describe("checkTrackArtistNote (#2794)", () => {
  it("keeps the artist's words and folds whitespace", () => {
    expect(checkTrackArtistNote("  Recorded in one take,\n\n at   night.  ")).toEqual({
      ok: true,
      text: "Recorded in one take, at night.",
    });
  });

  it("drops control and invisible formatting characters", () => {
    expect(checkTrackArtistNote("Hi‮there​\u0007!")).toEqual({ ok: true, text: "Hithere!" });
  });

  it("counts characters, not UTF-16 units", () => {
    const emoji = "🎶".repeat(TRACK_ARTIST_NOTE_MAX_LENGTH);
    expect(checkTrackArtistNote(emoji)).toEqual({ ok: true, text: emoji });
    expect(checkTrackArtistNote(`${emoji}x`).ok).toBe(false);
  });

  it.each([
    ["not text", 42],
    ["empty", "   "],
    ["only invisible characters", "​​"],
    ["too long", "x".repeat(TRACK_ARTIST_NOTE_MAX_LENGTH + 1)],
    ["a web link", "Listen at https://example.test/me"],
    ["a www link", "More on www.example.test"],
    ["a bare domain", "Find me on mysite.com"],
  ])("refuses a note that is %s", (_name, input) => {
    const result = checkTrackArtistNote(input);
    expect(result.ok).toBe(false);
  });

  it("allows ordinary punctuation that looks nothing like a link", () => {
    expect(checkTrackArtistNote("Feat. Mr. Kofi, e.g. the bass. 3.5 minutes of joy.").ok).toBe(true);
  });
});

describe("ownerTrackArtistNoteView", () => {
  it("shows only known statuses", () => {
    const updatedAt = new Date("2026-12-01T10:00:00Z");
    expect(ownerTrackArtistNoteView({ text: "Hi", status: "removed", updatedAt })).toEqual({
      text: "Hi",
      status: "removed",
      updatedAt: "2026-12-01T10:00:00.000Z",
    });
    expect(ownerTrackArtistNoteView({ text: "Hi", status: "weird", updatedAt }).status).toBe("active");
  });
});
