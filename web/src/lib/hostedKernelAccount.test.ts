import { describe, expect, it } from "vitest";
import {
  SIGN_IN_METHOD_KEY,
  emailSignInEnabled,
  googleSignInEnabled,
  parseEmailSignerTarget,
  rememberEmailSignerTarget,
  rememberSignInMethod,
  rememberedEmailSignerTarget,
  signedInWithEmail,
} from "./hostedKernelAccount";

function memory() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

describe("email sign-in account helpers (#2876)", () => {
  it("remembers which kind of key signed in", () => {
    const s = memory();
    expect(signedInWithEmail(s)).toBe(false);
    rememberSignInMethod("email", s);
    expect(s.getItem(SIGN_IN_METHOD_KEY)).toBe("email");
    expect(signedInWithEmail(s)).toBe(true);
    rememberSignInMethod("passkey", s);
    expect(signedInWithEmail(s)).toBe(false);
    expect(signedInWithEmail(null)).toBe(false);
  });

  it("follows the deployment: on where the hosted wallet is configured, unless switched off", () => {
    expect(emailSignInEnabled(undefined, memory(), "", false)).toBe(false);
    expect(emailSignInEnabled(undefined, memory(), "", true)).toBe(true);
    expect(emailSignInEnabled("false", memory(), "", true)).toBe(false);
    expect(emailSignInEnabled("true", memory(), "", false)).toBe(true);
    expect(emailSignInEnabled("1", memory(), "", false)).toBe(false);
  });

  it("lets a browser opt in or out, and remembers it", () => {
    const s = memory();
    expect(emailSignInEnabled(undefined, s, "?preview=email-sign-in", false)).toBe(true);
    expect(emailSignInEnabled(undefined, s, "", false)).toBe(true);
    expect(emailSignInEnabled("true", s, "?preview=off", true)).toBe(false);
    expect(emailSignInEnabled("true", s, "", true)).toBe(false);
    expect(emailSignInEnabled(undefined, memory(), "?preview=something-else", false)).toBe(false);
  });
});

describe("email signer target (#2877)", () => {
  const target = {
    accountAddress: "0xAbCd000000000000000000000000000000000001",
    passkey: { pubX: "a".repeat(64), pubY: "b".repeat(64), idHash: `0x${"c".repeat(64)}` },
  };

  it("accepts a well-formed target and normalises the address", () => {
    expect(parseEmailSignerTarget({ ...target, chainId: 84532 })).toEqual({
      accountAddress: target.accountAddress.toLowerCase(),
      passkey: target.passkey,
    });
  });

  it("refuses anything malformed", () => {
    expect(parseEmailSignerTarget(null)).toBeNull();
    expect(parseEmailSignerTarget({ ...target, accountAddress: "0x12" })).toBeNull();
    expect(parseEmailSignerTarget({ ...target, passkey: { ...target.passkey, pubX: "zz" } })).toBeNull();
    expect(parseEmailSignerTarget({ accountAddress: target.accountAddress })).toBeNull();
  });

  it("is remembered for the email session and forgotten with it", () => {
    const data = new Map<string, string>();
    const store = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    };
    rememberSignInMethod("email", store);
    rememberEmailSignerTarget(parseEmailSignerTarget(target), store);
    expect(rememberedEmailSignerTarget(store)?.accountAddress).toBe(target.accountAddress.toLowerCase());
    rememberSignInMethod("passkey", store);
    expect(rememberedEmailSignerTarget(store)).toBeNull();
  });
});

describe("googleSignInEnabled (#2876)", () => {
  it("stays off unless the deployment or this browser turns it on, and needs the hosted wallet", () => {
    expect(googleSignInEnabled(undefined, memory(), "", true)).toBe(false);
    expect(googleSignInEnabled("true", memory(), "", true)).toBe(true);
    expect(googleSignInEnabled("true", memory(), "", false)).toBe(false);
    const s = memory();
    expect(googleSignInEnabled(undefined, s, "?preview=google-sign-in", true)).toBe(true);
    expect(googleSignInEnabled(undefined, s, "", true)).toBe(true);
    expect(googleSignInEnabled("true", s, "?preview=google-off", true)).toBe(false);
    expect(googleSignInEnabled("true", s, "", true)).toBe(false);
  });
});
