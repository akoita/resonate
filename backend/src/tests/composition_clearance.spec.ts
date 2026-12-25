/**
 * Song clearance before reuse rights are sold (#3009): the pure policy, the
 * deployment switch and the reuse declaration in the composition rules.
 */
import {
  compositionClearanceRequired,
  compositionRefusalBody,
  evaluateCompositionClearance,
} from "../modules/composition/composition-clearance.policy";
import { normalizeCompositionInput, CompositionValidationError } from "../modules/composition/composition";

describe("composition clearance policy (#3009)", () => {
  it("refuses a track with no composition details", () => {
    expect(evaluateCompositionClearance(null)).toMatchObject({ cleared: false, code: "composition_details_required" });
  });

  it("refuses covers and recordings with samples, even when reuse is declared", () => {
    expect(evaluateCompositionClearance({ writers: [{ name: "A" }], coverOrSamples: true, reuseAuthorized: true })).toMatchObject({
      cleared: false,
      code: "composition_cover_or_samples",
    });
  });

  it("refuses when the song's owners have not all agreed", () => {
    expect(evaluateCompositionClearance({ writers: [{ name: "A" }], coverOrSamples: false, reuseAuthorized: false })).toMatchObject({
      cleared: false,
      code: "composition_reuse_not_authorized",
    });
  });

  it("clears an original song whose owners agreed to reuse", () => {
    expect(evaluateCompositionClearance({ writers: [{ name: "A" }], coverOrSamples: false, reuseAuthorized: true })).toEqual({ cleared: true });
  });

  it("refuses a composition that names no writer, even with the reuse box ticked", () => {
    expect(evaluateCompositionClearance({ writers: [], coverOrSamples: false, reuseAuthorized: true })).toMatchObject({
      cleared: false,
      code: "composition_details_required",
    });
  });

  it("builds a stable refusal body with a plain message and a fix", () => {
    const result = evaluateCompositionClearance(null);
    if (result.cleared) throw new Error("expected a refusal");
    expect(compositionRefusalBody(result)).toEqual({
      code: "composition_not_cleared",
      reason: "composition_details_required",
      message: expect.any(String),
      resolution: expect.any(String),
    });
  });

  it("is off unless a deployment requires it, and always on with real money", () => {
    expect(compositionClearanceRequired({})).toBe(false);
    expect(compositionClearanceRequired({ COMPOSITION_CLEARANCE_MODE: "off" })).toBe(false);
    expect(compositionClearanceRequired({ COMPOSITION_CLEARANCE_MODE: " Required " })).toBe(true);
    expect(compositionClearanceRequired({ BILLING_LIVE_MODE: "true", COMPOSITION_CLEARANCE_MODE: "off" })).toBe(true);
  });
});

describe("reuse declaration in composition details (#3009)", () => {
  const writers = [{ name: "Ada", role: "composer" }];

  it("keeps the declaration on an original song", () => {
    expect(normalizeCompositionInput({ writers, selfPublished: true, reuseAuthorized: true })).toMatchObject({
      reuseAuthorized: true,
    });
  });

  it("drops the declaration on a cover or a recording with samples", () => {
    expect(
      normalizeCompositionInput({ writers, coverOrSamples: true, coverNote: "Cover", reuseAuthorized: true }),
    ).toMatchObject({ reuseAuthorized: false, coverOrSamples: true });
  });

  it("treats anything but true as not declared", () => {
    expect(normalizeCompositionInput({ writers, reuseAuthorized: "yes" })).toMatchObject({ reuseAuthorized: false });
  });

  it("refuses a declaration that names no writer", () => {
    expect(() => normalizeCompositionInput({ reuseAuthorized: true })).toThrow(CompositionValidationError);
  });
});
