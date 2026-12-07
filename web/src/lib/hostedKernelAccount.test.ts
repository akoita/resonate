import { describe, expect, it } from "vitest";
import { SIGN_IN_METHOD_KEY, emailSignInEnabled, rememberSignInMethod, signedInWithEmail } from "./hostedKernelAccount";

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
