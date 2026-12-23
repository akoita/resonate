import { describe, expect, it } from "vitest";
import { chosenProfileName } from "./useAccountName";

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
