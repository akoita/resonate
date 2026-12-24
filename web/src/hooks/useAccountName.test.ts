import { describe, expect, it, vi } from "vitest";
import { getArtistMe, getMyCommunityProfile } from "../lib/api";
import { accountNameFor, chosenProfileName, refreshAccountName } from "./useAccountName";

vi.mock("../lib/api", () => ({ getArtistMe: vi.fn(), getMyCommunityProfile: vi.fn() }));

describe("chosenProfileName (#3030)", () => {
  it("keeps a name the person chose", () => {
    expect(chosenProfileName("  Aya Lune ")).toBe("Aya Lune");
    expect(chosenProfileName("0xNova")).toBe("0xNova");
  });

  it("never names a person by an address or by the default name", () => {
    expect(chosenProfileName("0x742d...ea2c")).toBeNull();
    expect(chosenProfileName("0x742d…EA2C")).toBeNull();
    expect(chosenProfileName("0x742d35cc6634c0532925a3b844bc9e7595f1ea2c")).toBeNull();
    expect(chosenProfileName("Community member")).toBeNull();
    expect(chosenProfileName(" ")).toBeNull();
    expect(chosenProfileName(null)).toBeNull();
  });
});

describe("accountNameFor", () => {
  it("asks once per session, and again after the person chose an artist name", async () => {
    vi.mocked(getArtistMe).mockResolvedValue(null);
    vi.mocked(getMyCommunityProfile).mockRejectedValue(new Error("none"));
    expect(await accountNameFor("token")).toBeNull();
    expect(await accountNameFor("token")).toBeNull();
    expect(getArtistMe).toHaveBeenCalledOnce();

    vi.mocked(getArtistMe).mockResolvedValue({ displayName: "Aya Lune" } as Awaited<ReturnType<typeof getArtistMe>>);
    refreshAccountName();
    expect(await accountNameFor("token")).toBe("Aya Lune");
  });
});
