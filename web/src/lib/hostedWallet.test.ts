import { describe, expect, it, vi } from "vitest";
import type { LocalAccount } from "viem";
import {
  HostedWalletError,
  normalizeEmailCode,
  normalizeSignInEmail,
  restoreHostedSigner,
  sendEmailCode,
  signInEmailProof,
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

describe("handing the server one provider read (#2876)", () => {
  const PROJECT = "00000000-0000-4000-8000-000000000000";
  const session = { token: "session.jwt.value", organizationId: "org-1" };

  function hostAnd(read: (host: { fetch: typeof fetch }) => Promise<unknown>) {
    const sent: string[] = [];
    const original = vi.fn(async (request: RequestInfo | URL) => {
      sent.push(String(request));
      return new Response("{}");
    }) as unknown as typeof fetch;
    const host = { fetch: original };
    const wallet = sdk({
      getSession: vi.fn(async () => session),
      client: { getAuthenticators: vi.fn(async () => read(host)) },
    });
    return { host, original, wallet, sent };
  }

  it("keeps the three header values of the read and puts fetch back", async () => {
    vi.stubEnv("NEXT_PUBLIC_ZERODEV_PROJECT_ID", PROJECT);
    const { host, original, wallet, sent } = hostAnd(async (h) => {
      await h.fetch("https://example.test/other", { headers: { authorization: "Bearer other", "x-stamp": "no", "x-timestamp": "1" } });
      return h.fetch(`https://kms.example.test/api/v1/${PROJECT}/authenticators`, {
        headers: { Authorization: "Bearer session.jwt.value", "X-Stamp": "stamp-value", "X-Timestamp": "1796000000000" },
      });
    });
    await expect(signInEmailProof(async () => wallet, host)).resolves.toEqual({
      authorization: "Bearer session.jwt.value",
      stamp: "stamp-value",
      timestamp: "1796000000000",
    });
    expect(wallet.client?.getAuthenticators).toHaveBeenCalledWith({ projectId: PROJECT, token: session.token, subOrganizationId: "org-1" });
    expect(sent).toHaveLength(2);
    expect(host.fetch).toBe(original);
    vi.unstubAllEnvs();
  });

  it("returns null, and restores fetch, when there is no session or the read fails", async () => {
    vi.stubEnv("NEXT_PUBLIC_ZERODEV_PROJECT_ID", PROJECT);
    const none = hostAnd(async () => ({}));
    (none.wallet.getSession as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    await expect(signInEmailProof(async () => none.wallet, none.host)).resolves.toBeNull();
    expect(none.wallet.client?.getAuthenticators).not.toHaveBeenCalled();

    const failing = hostAnd(async () => {
      throw new Error("offline");
    });
    await expect(signInEmailProof(async () => failing.wallet, failing.host)).resolves.toBeNull();
    expect(failing.host.fetch).toBe(failing.original);
    vi.unstubAllEnvs();
  });
});
