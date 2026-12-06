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

  it("is off by default, on for the deployment, or on for a browser that opted in", () => {
    const s = memory();
    expect(emailSignInEnabled(undefined, s, "")).toBe(false);
    expect(emailSignInEnabled("true", s, "")).toBe(true);
    expect(emailSignInEnabled("1", s, "")).toBe(false);
    expect(emailSignInEnabled(undefined, s, "?preview=email-sign-in")).toBe(true);
    expect(emailSignInEnabled(undefined, s, "")).toBe(true);
    expect(emailSignInEnabled(undefined, s, "?preview=off")).toBe(false);
    expect(emailSignInEnabled(undefined, s, "?preview=something-else")).toBe(false);
  });
});
