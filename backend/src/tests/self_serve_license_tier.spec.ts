import {
  assertSelfServeLicenseTier,
  bestStandardLicenseTier,
  isSelfServeLicenseTier,
  LICENSE_BY_REQUEST_CODE,
  LicenseByRequestError,
  plainLicenseTerms,
  SELF_SERVE_LICENSE_TIERS,
} from "../modules/contracts/stem_license_tier";
import { isListableLicenseTier } from "../modules/contracts/listing-lifecycle";
import { PolicyGuardService } from "../modules/agents/policy_guard.service";
import {
  assertListableLicenseTier,
  parseNotifyListingTiers,
} from "../modules/contracts/metadata.controller";
import { MCP_LICENSE_TIERS } from "../modules/mcp/mcp.constants";
import { STEM_SALE_TIERS } from "../modules/pricing/stem-sale-split";

/**
 * Business use is a request to the artist, never a sale (ADR-LD-12 §5, #3133).
 * These are the seams that used to sell the Commercial tier.
 */
describe("self-serve license tiers (#3133)", () => {
  it("sells personal and remix only", () => {
    expect([...SELF_SERVE_LICENSE_TIERS]).toEqual(["personal", "remix"]);
    expect(isSelfServeLicenseTier("personal")).toBe(true);
    expect(isSelfServeLicenseTier(" Remix ")).toBe(true);
    expect(isSelfServeLicenseTier("commercial")).toBe(false);
    expect(isSelfServeLicenseTier("sync")).toBe(false);
    expect(isSelfServeLicenseTier(null)).toBe(false);
  });

  it("refuses to quote or sell the Commercial tier, with a stable code", () => {
    expect(() => assertSelfServeLicenseTier("remix")).not.toThrow();
    let error: unknown;
    try {
      assertSelfServeLicenseTier("commercial");
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(LicenseByRequestError);
    expect((error as LicenseByRequestError).code).toBe(LICENSE_BY_REQUEST_CODE);
    expect((error as LicenseByRequestError).message).toMatch(/Ask the artist/);
  });

  it("keeps a Commercial licence already bought as the holder's best tier, with its terms", () => {
    expect(bestStandardLicenseTier(["personal", "commercial"])).toBe("commercial");
    expect(plainLicenseTerms("commercial")).toMatch(/monetized content/);
  });

  it("advertises no Commercial tier to agents and shows no split for it", () => {
    expect([...MCP_LICENSE_TIERS]).toEqual(["personal", "remix"]);
    expect([...STEM_SALE_TIERS]).toEqual(["personal", "remix"]);
  });

  it("never lets an agent buy business use, whatever the session allows", () => {
    const guard = new PolicyGuardService();
    const base = {
      sessionId: "s",
      userId: "u",
      rail: "x402" as const,
      priceUsd: 1,
      budgetRemainingUsd: 100,
    };
    expect(guard.evaluate({ ...base, licenseType: "commercial" })).toEqual({
      allowed: false,
      reason: "license_not_allowed",
      remainingUsd: 100,
    });
    expect(
      guard.evaluate({
        ...base,
        licenseType: "commercial",
        allowedLicenseTypes: ["personal", "remix", "commercial"],
      }).allowed,
    ).toBe(false);
    expect(guard.evaluate({ ...base, licenseType: "remix" }).allowed).toBe(true);
  });

  it("indexes a Commercial listing as refused and leaves other tiers alone", () => {
    expect(isListableLicenseTier("commercial")).toBe(false);
    expect(isListableLicenseTier("personal")).toBe(true);
    expect(isListableLicenseTier("remix")).toBe(true);
    // Unknown or missing tiers are normalised elsewhere; this check only
    // refuses the standard tier that is by request.
    expect(isListableLicenseTier(undefined)).toBe(true);
  });

  it("refuses a listing intent that names the Commercial tier", () => {
    const tier = (licenseType: string, ordinal: number) => ({
      licenseType,
      pricePerUnit: "1",
      amount: "1",
      ordinal,
    });
    expect(() => assertListableLicenseTier("remix", "licenseType")).not.toThrow();
    for (const attempt of [
      () => assertListableLicenseTier("commercial", "licenseType"),
      () => parseNotifyListingTiers([tier("commercial", 0)]),
      () => parseNotifyListingTiers([tier("personal", 0), tier("remix", 1), tier("commercial", 2)]),
    ]) {
      let error: any;
      try {
        attempt();
      } catch (caught) {
        error = caught;
      }
      expect(error?.getStatus?.()).toBe(400);
      expect(error?.getResponse?.()).toEqual(
        expect.objectContaining({ code: LICENSE_BY_REQUEST_CODE }),
      );
    }
    expect(parseNotifyListingTiers([tier("personal", 0), tier("remix", 1)])).toHaveLength(2);
  });
});
