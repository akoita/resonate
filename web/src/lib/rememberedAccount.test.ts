import { describe, expect, it } from "vitest";
import { LAST_PASSKEY_KEY } from "./passkeyDevice";
import { forgetRememberedAccount, maskEmail, rememberSignIn, rememberedAccount, shortAccount } from "./rememberedAccount";

function store(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

const ADDRESS = "0x1234567890abcdef1234567890abcdef12345678";
const passkey = JSON.stringify({ credentialId: "abc", address: ADDRESS });

describe("rememberedAccount", () => {
  it("is empty in a browser that never signed in", () => {
    expect(rememberedAccount(store())).toBeNull();
  });

  it("offers the email used last, masked", () => {
    const s = store({ [LAST_PASSKEY_KEY]: passkey });
    rememberSignIn({ kind: "email", email: " kira@example.org " }, s);
    expect(rememberedAccount(s)).toEqual({ kind: "email", email: "kira@example.org", label: "k•••@example.org" });
  });

  it("offers the passkey account when the passkey was used last, or is all the browser knows", () => {
    const s = store({ [LAST_PASSKEY_KEY]: passkey });
    expect(rememberedAccount(s)).toEqual({ kind: "passkey", address: ADDRESS, label: "0x1234…5678" });
    rememberSignIn({ kind: "email", email: "kira@example.org" }, s);
    rememberSignIn({ kind: "passkey" }, s);
    expect(rememberedAccount(s)?.kind).toBe("passkey");
  });

  it("ignores a malformed record and a bad address", () => {
    const s = store({ "resonate.signIn.last": "{oops" });
    expect(rememberedAccount(s)).toBeNull();
    rememberSignIn({ kind: "email", email: "not an email" }, s);
    expect(rememberedAccount(store({ [LAST_PASSKEY_KEY]: JSON.stringify({ address: "0x12" }) }))).toBeNull();
  });

  it("forgets everything on request", () => {
    const s = store({ [LAST_PASSKEY_KEY]: passkey });
    rememberSignIn({ kind: "email", email: "kira@example.org" }, s);
    forgetRememberedAccount(s);
    expect(rememberedAccount(s)).toBeNull();
  });

  it("masks and shortens", () => {
    expect(maskEmail("kira@example.org")).toBe("k•••@example.org");
    expect(shortAccount(ADDRESS)).toBe("0x1234…5678");
  });
});

describe("rememberedAccount with Google (#2876)", () => {
  it("offers Google when Google was used last, and keeps no address for it", () => {
    const s = store({ [LAST_PASSKEY_KEY]: passkey });
    rememberSignIn({ kind: "google" }, s);
    expect(rememberedAccount(s)).toEqual({ kind: "google", label: "Google" });
    expect(s.getItem("resonate.signIn.last")).toBe(JSON.stringify({ kind: "google" }));
  });
});
