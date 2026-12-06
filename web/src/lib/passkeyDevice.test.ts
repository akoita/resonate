import { describe, expect, it } from "vitest";
import {
  LAST_PASSKEY_KEY,
  PASSKEY_HINT_HEADER,
  forgetPasskey,
  passkeyHintHeaders,
  isCredentialId,
  newPasskeyName,
  passkeyHint,
  rememberPasskey,
  rememberedPasskeyKey,
  skipPasskeyHintOnce,
  withPasskeyHint,
} from "./passkeyDevice";

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}
const ID = "AbCdEfGhIjKlMnOpQrStUv_-0123456789";

describe("passkey remembered on this device (#2875)", () => {
  it("asks for the passkey that last signed in", () => {
    const s = { local: memory(), session: memory() };
    expect(passkeyHint(s)).toBeNull();
    rememberPasskey(ID, "0xABC", s);
    expect(passkeyHint(s)).toBe(ID);
    expect(JSON.parse(s.local.getItem(LAST_PASSKEY_KEY)!)).toEqual({ credentialId: ID, address: "0xabc" });
  });

  it("lets the person choose once after the remembered passkey failed, then asks again after a success", () => {
    const s = { local: memory(), session: memory() };
    rememberPasskey(ID, "0xabc", s);
    skipPasskeyHintOnce(s);
    expect(passkeyHint(s)).toBeNull();
    rememberPasskey(ID, "0xabc", s);
    expect(passkeyHint(s)).toBe(ID);
  });

  it("builds prompt headers from the remembered passkey, and none without one", () => {
    const s = { local: memory(), session: memory() };
    expect(passkeyHintHeaders(s)).toEqual({});
    rememberPasskey(ID, "0xabc", s);
    expect(passkeyHintHeaders(s)).toEqual({ [PASSKEY_HINT_HEADER]: ID });
    skipPasskeyHintOnce(s);
    expect(passkeyHintHeaders(s)).toEqual({});
  });

  it("forgets on request and ignores stored junk", () => {
    const s = { local: memory(), session: memory() };
    rememberPasskey(ID, "0xabc", s);
    forgetPasskey(s);
    expect(passkeyHint(s)).toBeNull();
    s.local.setItem(LAST_PASSKEY_KEY, "{not json");
    expect(passkeyHint(s)).toBeNull();
    s.local.setItem(LAST_PASSKEY_KEY, JSON.stringify({ credentialId: "<script>" }));
    expect(passkeyHint(s)).toBeNull();
    rememberPasskey("bad id!", "0xabc", s);
    expect(passkeyHint(s)).toBeNull();
  });

  it("accepts only base64url credential ids", () => {
    expect(isCredentialId(ID)).toBe(true);
    expect(isCredentialId("short")).toBe(false);
    expect(isCredentialId("has spaces in the middle of it")).toBe(false);
    expect(isCredentialId(42)).toBe(false);
  });

  it("names each new passkey with when it was made", () => {
    const a = newPasskeyName(new Date("2026-12-05T19:58:00Z"), "en-GB");
    const b = newPasskeyName(new Date("2026-12-06T08:03:00Z"), "en-GB");
    expect(a.startsWith("Resonate · ")).toBe(true);
    expect(a).toContain("2026");
    expect(a).not.toBe(b);
  });

  it("narrows sign-in options to one credential and leaves anything else alone", () => {
    const options = JSON.stringify({ challenge: "abc", rpId: "example.org", allowCredentials: [] });
    expect(JSON.parse(withPasskeyHint(options, ID))).toEqual({
      challenge: "abc",
      rpId: "example.org",
      allowCredentials: [{ id: ID, type: "public-key" }],
    });
    expect(withPasskeyHint(options, "bad id!")).toBe(options);
    expect(withPasskeyHint('{"error":"nope"}', ID)).toBe('{"error":"nope"}');
    expect(withPasskeyHint("not json", ID)).toBe("not json");
  });
});

describe("one unlock with the remembered public key (#2875)", () => {
  const key = {
    pubX: BigInt("0x" + "1".repeat(64)),
    pubY: BigInt(7),
    authenticatorId: ID,
    authenticatorIdHash: ("0x" + "AB".repeat(32)) as `0x${string}`,
    rpID: "",
  };

  it("keeps the public key with the passkey and gives it back for the account kit", () => {
    const s = { local: memory(), session: memory() };
    rememberPasskey(ID, "0xABC", s, key);
    expect(rememberedPasskeyKey(undefined, s)).toEqual({
      ...key,
      authenticatorIdHash: "0x" + "ab".repeat(32),
    });
    expect(passkeyHint(s)).toBe(ID);
  });

  it("only answers for the account the passkey opened", () => {
    const s = { local: memory(), session: memory() };
    rememberPasskey(ID, "0xABC", s, key);
    expect(rememberedPasskeyKey("0xAbC", s)).not.toBeNull();
    expect(rememberedPasskeyKey("0xdef", s)).toBeNull();
  });

  it("has no key after a sign-in that did not supply one, and none while the person is choosing again", () => {
    const s = { local: memory(), session: memory() };
    rememberPasskey(ID, "0xabc", s);
    expect(rememberedPasskeyKey(undefined, s)).toBeNull();
    rememberPasskey(ID, "0xabc", s, key);
    skipPasskeyHintOnce(s);
    expect(rememberedPasskeyKey(undefined, s)).toBeNull();
  });

  it("ignores a stored key that is not well formed", () => {
    const s = { local: memory(), session: memory() };
    rememberPasskey(ID, "0xabc", s, { ...key, pubX: "12" });
    expect(rememberedPasskeyKey(undefined, s)).toBeNull();
    s.local.setItem(LAST_PASSKEY_KEY, JSON.stringify({ credentialId: ID, address: "0xabc", pubX: "0x12", pubY: "zz", idHash: 4 }));
    expect(rememberedPasskeyKey(undefined, s)).toBeNull();
    expect(passkeyHint(s)).toBe(ID);
  });
});
