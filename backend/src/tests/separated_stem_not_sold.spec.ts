import {
  isSeparatedStem,
  isTierListableForStem,
  LICENSE_WITHOUT_FILE_REFUSAL,
  SEPARATED_STEM_NOT_SOLD_CODE,
  SEPARATED_STEM_NOT_SOLD_REFUSAL,
  SEPARATED_STEM_PERSONAL_LISTING_MESSAGE,
  SOLD_AS_FILE_STEM_WHERE,
} from "../modules/shared/stem-source";
import { listingRefusalCode } from "../modules/contracts/listing-lifecycle";

/**
 * A part separated from the mix by a model is not sold as a file (ADR-LD-11
 * §2, #3134). These are the rules every selling seam shares.
 */
describe("separated stems are not sold as files (#3134)", () => {
  const official = { type: "vocals", source: "official" };
  const separated = { type: "vocals", source: "separated" };
  // Rows written before sources were stored.
  const legacy = { type: "Drums", source: null };
  const mix = { type: "original", source: null };
  const master = { type: " Master ", source: null };

  it("knows a separated part from an official stem and a full mix", () => {
    expect(isSeparatedStem(separated)).toBe(true);
    expect(isSeparatedStem(legacy)).toBe(true);
    expect(isSeparatedStem({ type: "bass" })).toBe(true);
    expect(isSeparatedStem(official)).toBe(false);
    expect(isSeparatedStem(mix)).toBe(false);
    expect(isSeparatedStem(master)).toBe(false);
  });

  it("lists a separated part for remix only", () => {
    for (const stem of [separated, legacy]) {
      expect(isTierListableForStem(stem, "personal")).toBe(false);
      expect(isTierListableForStem(stem, " Personal ")).toBe(false);
      expect(isTierListableForStem(stem, "remix")).toBe(true);
    }
  });

  it("leaves an official stem, a full mix and an unlinked listing unchanged", () => {
    for (const stem of [official, mix, master, null, undefined]) {
      expect(isTierListableForStem(stem, "personal")).toBe(true);
      expect(isTierListableForStem(stem, "remix")).toBe(true);
    }
  });

  it("names one reason a listing is not offered, the tier first", () => {
    // Business use is by request whatever the stem (#3133).
    expect(listingRefusalCode({ licenseType: "commercial", stem: separated })).toBe(
      "license_by_request",
    );
    // Fully AI-generated music is never sold, under any tier.
    expect(
      listingRefusalCode({ licenseType: "remix", stem: official, trackAiDisclosureLevel: "ALL" }),
    ).toBe("fully_ai_not_paid");
    expect(listingRefusalCode({ licenseType: "personal", stem: separated })).toBe(
      SEPARATED_STEM_NOT_SOLD_CODE,
    );
    expect(listingRefusalCode({ licenseType: "personal", stem: legacy })).toBe(
      SEPARATED_STEM_NOT_SOLD_CODE,
    );

    expect(listingRefusalCode({ licenseType: "remix", stem: separated })).toBeNull();
    expect(listingRefusalCode({ licenseType: "personal", stem: official })).toBeNull();
    expect(listingRefusalCode({ licenseType: "personal", stem: mix })).toBeNull();
    expect(
      listingRefusalCode({ licenseType: "personal", stem: official, trackAiDisclosureLevel: "PARTLY" }),
    ).toBeNull();
    // A listing not linked to a stem yet is judged when the link is made.
    expect(listingRefusalCode({ licenseType: "personal" })).toBeNull();
  });

  it("sells as files only official stems and full-mix rows", () => {
    expect(SOLD_AS_FILE_STEM_WHERE).toEqual({
      OR: [{ source: "official" }, { source: null, type: { in: ["original", "master"] } }],
    });
  });

  it("answers in plain words, with stable codes", () => {
    expect(SEPARATED_STEM_NOT_SOLD_REFUSAL.code).toBe("separated_stem_not_sold");
    expect(SEPARATED_STEM_NOT_SOLD_REFUSAL.message).toMatch(/not sold as a file/);
    expect(SEPARATED_STEM_NOT_SOLD_REFUSAL.message).toMatch(/Official stems/);
    expect(SEPARATED_STEM_PERSONAL_LISTING_MESSAGE).toMatch(/Remix licence/);
    expect(LICENSE_WITHOUT_FILE_REFUSAL.code).toBe("license_without_file");
    expect(LICENSE_WITHOUT_FILE_REFUSAL.message).toMatch(/Remix Studio/);
  });
});
