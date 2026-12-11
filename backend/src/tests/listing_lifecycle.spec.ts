import {
  deriveListingLifecycleStatus,
  indexedListingStatus,
  isPubliclyPurchasableListing,
  REFUSED_LISTING_STATUS,
} from "../modules/contracts/listing-lifecycle";

describe("listing lifecycle", () => {
  // Keep the clock injected so these date-based expectations are not tied to
  // the day the test suite runs.
  const now = new Date("2026-05-29T10:00:00.000Z");

  it("derives active, expiring, and expired lifecycle states from status and expiry", () => {
    expect(deriveListingLifecycleStatus({
      status: "active",
      amount: 1n,
      expiresAt: new Date("2026-06-02T10:00:00.000Z"),
    }, now)).toBe("active");

    expect(deriveListingLifecycleStatus({
      status: "active",
      amount: 1n,
      expiresAt: new Date("2026-05-30T09:00:00.000Z"),
    }, now)).toBe("expiring_soon");

    expect(deriveListingLifecycleStatus({
      status: "active",
      amount: 1n,
      expiresAt: new Date("2026-05-29T09:00:00.000Z"),
    }, now)).toBe("expired");
  });

  it("keeps terminal sold and cancelled states ahead of derived expiry", () => {
    expect(deriveListingLifecycleStatus({
      status: "sold",
      amount: 0n,
      expiresAt: new Date("2026-06-02T10:00:00.000Z"),
    }, now)).toBe("sold");

    expect(deriveListingLifecycleStatus({
      status: "cancelled",
      amount: 1n,
      expiresAt: new Date("2026-06-02T10:00:00.000Z"),
    }, now)).toBe("cancelled");
  });

  it("requires active status, positive amount, and future expiry for public purchase", () => {
    expect(isPubliclyPurchasableListing({
      status: "active",
      amount: 1n,
      expiresAt: new Date("2026-06-02T10:00:00.000Z"),
    }, now)).toBe(true);

    expect(isPubliclyPurchasableListing({
      status: "expired",
      amount: 1n,
      expiresAt: new Date("2026-06-02T10:00:00.000Z"),
    }, now)).toBe(false);
  });
});

describe("refused listings for fully AI-generated tracks (ADR-BM-5 amendment)", () => {
  const now = new Date("2026-05-29T10:00:00.000Z");
  const expiresAt = new Date("2026-06-02T10:00:00.000Z");

  it("indexes listings of fully AI-generated tracks as refused, and others as active", () => {
    expect(indexedListingStatus("ALL")).toBe(REFUSED_LISTING_STATUS);
    expect(indexedListingStatus(" all ")).toBe(REFUSED_LISTING_STATUS);
    expect(indexedListingStatus("PARTLY")).toBe("active");
    expect(indexedListingStatus("NONE")).toBe("active");
    expect(indexedListingStatus("UNDECLARED")).toBe("active");
    expect(indexedListingStatus(undefined)).toBe("active");
  });

  it("never treats a refused listing as live or purchasable", () => {
    const refused = { status: REFUSED_LISTING_STATUS, amount: 1n, expiresAt };
    expect(deriveListingLifecycleStatus(refused, now)).toBe("cancelled");
    expect(isPubliclyPurchasableListing(refused, now)).toBe(false);
  });
});
