import { describe, expect, it, vi } from "vitest";
import type { LocalAccount } from "viem";
import {
  HostedWalletError,
  normalizeEmailCode,
  normalizeSignInEmail,
  restoreHostedSigner,
  sendEmailCode,
  signOutHostedWallet,
  verifyEmailCode,
  type HostedWalletSdk,
} from "./hostedWallet";

const ACCOUNT = { address: "0x00000000000000000000000000000000000000aa" } as unknown as LocalAccount;
const CHALLENGE = { email: "ada@example.com", otpId: "otp-1", otpEncryptionTargetBundle: "bundle" };

function sdk(overrides: Partial<HostedWalletSdk> = {}): HostedWalletSdk {
  return {
    auth: vi.fn(async () => ({ otpId: "otp-1", otpEncryptionTargetBundle: "bundle" })),
    getSession: vi.fn(async () => ({ expiry: Date.now() + 60_000 })),
    toAccount: vi.fn(async () => ACCOUNT),
    logout: vi.fn(async () => true),
    ...overrides,
  };
}

async function codeOf(run: Promise<unknown>) {
  try {
    await run;
  } catch (error) {
    return error instanceof HostedWalletError ? error.code : `other: ${String(error)}`;
  }
  return "no error";
}

describe("email sign-in through the hosted signer (#2876)", () => {
  it("normalizes addresses and codes", () => {
    expect(normalizeSignInEmail("  Ada@Example.com ")).toBe("ada@example.com");
    expect(normalizeSignInEmail("ada@example")).toBeNull();
    expect(normalizeSignInEmail(`${"a".repeat(250)}@example.com`)).toBeNull();
    expect(normalizeEmailCode("123 456")).toBe("123456");
    expect(normalizeEmailCode("123-456")).toBe("123456");
    expect(normalizeEmailCode("12345")).toBeNull();
    expect(normalizeEmailCode("12345a")).toBeNull();
  });

  it("asks the provider for a code and keeps what the check needs", async () => {
    const s = sdk();
    await expect(sendEmailCode(" Ada@Example.com", async () => s)).resolves.toEqual(CHALLENGE);
    expect(s.auth).toHaveBeenCalledWith({
      type: "otp",
      mode: "sendOtp",
      email: "ada@example.com",
      contact: { type: "email", contact: "ada@example.com" },
    });
  });

  it("refuses a bad address before any request, and reports a provider failure", async () => {
    const s = sdk();
    expect(await codeOf(sendEmailCode("nope", async () => s))).toBe("invalid_email");
    expect(s.auth).not.toHaveBeenCalled();
    const failing = sdk({ auth: vi.fn(async () => Promise.reject(new Error("down"))) });
    expect(await codeOf(sendEmailCode("ada@example.com", async () => failing))).toBe("unavailable");
    const odd = sdk({ auth: vi.fn(async () => ({})) });
    expect(await codeOf(sendEmailCode("ada@example.com", async () => odd))).toBe("unavailable");
  });

  it("checks the code and returns the signer", async () => {
    const s = sdk();
    await expect(verifyEmailCode(CHALLENGE, "123 456", async () => s)).resolves.toBe(ACCOUNT);
    expect(s.auth).toHaveBeenCalledWith({
      type: "otp",
      mode: "verifyOtp",
      otpId: "otp-1",
      otpCode: "123456",
      otpEncryptionTargetBundle: "bundle",
    });
  });

  it("tells a wrong code from an outage", async () => {
    const reject = (status?: number) =>
      sdk({ auth: vi.fn(async () => Promise.reject(Object.assign(new Error("x"), status ? { status } : {}))) });
    expect(await codeOf(verifyEmailCode(CHALLENGE, "1", async () => sdk()))).toBe("invalid_code");
    expect(await codeOf(verifyEmailCode(CHALLENGE, "123456", async () => reject(400)))).toBe("code_rejected");
    expect(await codeOf(verifyEmailCode(CHALLENGE, "123456", async () => reject(429)))).toBe("unavailable");
    expect(await codeOf(verifyEmailCode(CHALLENGE, "123456", async () => reject(503)))).toBe("unavailable");
    expect(await codeOf(verifyEmailCode(CHALLENGE, "123456", async () => reject()))).toBe("unavailable");
  });

  it("restores a signer only when a session exists, and never throws", async () => {
    await expect(restoreHostedSigner(async () => sdk())).resolves.toBe(ACCOUNT);
    await expect(restoreHostedSigner(async () => sdk({ getSession: vi.fn(async () => undefined) }))).resolves.toBeNull();
    await expect(restoreHostedSigner(async () => Promise.reject(new Error("not configured")))).resolves.toBeNull();
  });

  it("signs out, forcing the local clean-up when the provider cannot be reached", async () => {
    const clean = sdk();
    await signOutHostedWallet(async () => clean);
    expect(clean.logout).toHaveBeenCalledTimes(1);

    const offline = sdk({ logout: vi.fn(async (options?: { force?: boolean }) => Boolean(options?.force)) });
    await signOutHostedWallet(async () => offline);
    expect(offline.logout).toHaveBeenNthCalledWith(2, { force: true });

    const none = sdk({ getSession: vi.fn(async () => undefined) });
    await signOutHostedWallet(async () => none);
    expect(none.logout).not.toHaveBeenCalled();
  });
});
