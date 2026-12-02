/**
 * The taste summary an assistant may read (#2810): labels and one count only.
 */
import { describeTasteSummary, safeTasteLabels } from "../modules/assistant_auth/assistant_taste.service";

describe("assistant taste summary", () => {
  it("keeps short labels and drops ids, urls, timestamps and sentences", () => {
    expect(
      safeTasteLabels([
        "House",
        "3f2c1b9e-1111-4a4a-9999-123456789abc",
        "track_1733140800000",
        "https://example.test/x",
        "2026-12-02T10:00:00Z",
        "deep_techno",
        "a very long sentence that someone typed into a note about their taste",
        "house",
        "ambient",
        "jazz",
      ]),
    ).toEqual(["house", "deep techno", "ambient"]);
    expect(safeTasteLabels(undefined)).toEqual([]);
    expect(safeTasteLabels([42, null, { a: 1 }])).toEqual([]);
  });

  it("reads as one plain sentence", () => {
    expect(
      describeTasteSummary({ genres: ["house"], moods: [], energy: "high", recentDiscoveries: 1, tasteMemory: "on" }),
    ).toBe("This listener mostly listens to house and leans towards high-energy music. They came back to 1 new discovery this week.");
    expect(describeTasteSummary({ genres: [], moods: [], energy: null, recentDiscoveries: 0, tasteMemory: "on" })).toBe(
      "Resonate has not learned this listener's taste yet.",
    );
    expect(describeTasteSummary({ genres: [], moods: [], energy: null, recentDiscoveries: 0, tasteMemory: "off" })).toMatch(
      /turned taste memory off/,
    );
  });
});
