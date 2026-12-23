import { describe, expect, it } from "vitest";
import { OtherAccountError, passkeyPromptClosed, signedInAccount } from "./signedInAccount";

const mine = "0x742d35cc6634c0532925a3b844bc9e7595f1ea2c";
const other = "0x1111111111111111111111111111111111111111";

describe("signedInAccount", () => {
  it("returns an email account, which has no passkey key", () => {
    const account = { address: mine.toUpperCase().replace("0X", "0x") };
    expect(signedInAccount({ account, webAuthnKey: undefined }, mine)).toEqual({ account, webAuthnKey: null });
  });

  it("returns the account already in memory, with the key known from sign-in", () => {
    const account = { address: mine };
    const key = { pubX: 1n };
    expect(signedInAccount(account, mine, key)).toEqual({ account, webAuthnKey: key });
  });

  it("refuses a passkey of another account", () => {
    expect(() => signedInAccount({ account: { address: other }, webAuthnKey: {} }, mine)).toThrow(OtherAccountError);
  });

  it("refuses an answer without an account", () => {
    expect(() => signedInAccount(null, mine)).toThrow("sign in again");
  });
});

describe("passkeyPromptClosed", () => {
  it("knows a closed prompt, also inside a transaction error", () => {
    expect(passkeyPromptClosed(new DOMException("x", "NotAllowedError"))).toBe(true);
    expect(passkeyPromptClosed(new Error("The operation either timed out or was not allowed."))).toBe(true);
    expect(passkeyPromptClosed(new Error("AA21 didn't pay prefund"))).toBe(false);
  });
});
