import { describe, expect, it, vi } from "vitest";
import type { LocalAccount } from "viem";
import { sha256, stringToBytes } from "viem";
import {
  GOOGLE_RETURN_CHANNEL,
  HostedWalletError,
  checkGoogleLoginUrl,
  readGoogleReturn,
  signInWithGoogle,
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

describe("Google sign-in through the hosted signer (#2876)", () => {
  const PROJECT = "00000000-0000-4000-8000-000000000000";
  const ORIGIN = "https://app.example.test";
  const KEY = "02ABCDEF";
  const nonce = sha256(stringToBytes("02abcdef")).slice(2);
  const LOGIN = `https://accounts.google.com/o/oauth2/v2/auth?client_id=x&nonce=${nonce}`;

  it("accepts only Google's page carrying this browser's key fingerprint", async () => {
    await expect(checkGoogleLoginUrl(LOGIN, `0x${KEY}`)).resolves.toBe(LOGIN);
    await expect(checkGoogleLoginUrl(LOGIN.replace("accounts.google.com", "accounts.evil.test"), KEY)).rejects.toThrow();
    await expect(checkGoogleLoginUrl(LOGIN.replace(nonce, "0".repeat(64)), KEY)).rejects.toThrow();
    await expect(checkGoogleLoginUrl("https://accounts.google.com/o/oauth2/v2/auth", KEY)).rejects.toThrow();
    await expect(checkGoogleLoginUrl("not a url", KEY)).rejects.toThrow();
  });

  it("reads this attempt's return page and nothing else", () => {
    const back = `${ORIGIN}/oauth-return.html?attempt=a-1&oauth_success=true`;
    expect(readGoogleReturn(`${back}&session_id=s-1`, ORIGIN, "a-1")).toEqual({ sessionId: "s-1" });
    expect(readGoogleReturn(`${ORIGIN}/oauth-return.html?attempt=a-1&error=access_denied`, ORIGIN, "a-1")).toEqual({ error: "access_denied" });
    expect(readGoogleReturn(back, ORIGIN, "a-1")).toEqual({ error: "missing_session" });
    expect(readGoogleReturn(`${back}&session_id=s-1`, ORIGIN, "another-tab")).toBeNull();
    expect(readGoogleReturn(`https://other.test/oauth-return.html?attempt=a-1&oauth_success=true&session_id=s-1`, ORIGIN, "a-1")).toBeNull();
    expect(readGoogleReturn(`${ORIGIN}/?attempt=a-1&oauth_success=true&session_id=s-1`, ORIGIN, "a-1")).toBeNull();
    expect(readGoogleReturn("about:blank", ORIGIN, "a-1")).toBeNull();
  });

  function popupThatReturns(after: string | null) {
    let href = "about:blank";
    const popup = {
      closed: false,
      close: vi.fn(() => {
        popup.closed = true;
      }),
      location: {
        get href() {
          return href;
        },
        set href(value: string) {
          href = value;
          if (after) setTimeout(() => (href = after), 30);
        },
      },
    };
    return popup;
  }

  function googleSdk() {
    return sdk({
      getPublicKey: vi.fn(async () => KEY),
      client: { getOAuthLoginUrl: vi.fn(async () => LOGIN) },
    });
  }

  it("opens Google, waits for the return page, then signs in with the session id", async () => {
    vi.stubEnv("NEXT_PUBLIC_ZERODEV_PROJECT_ID", PROJECT);
    const wallet = googleSdk();
    const popup = popupThatReturns(`${ORIGIN}/oauth-return.html?oauth_success=true&oauth_provider=google&attempt=a-1&session_id=sess-9`);
    const signer = await signInWithGoogle(popup as unknown as Window, { load: async () => wallet, origin: ORIGIN, timeoutMs: 2000, attempt: "a-1" });
    expect(signer).toBe(ACCOUNT);
    expect(wallet.client?.getOAuthLoginUrl).toHaveBeenCalledWith({
      provider: "google",
      projectId: PROJECT,
      publicKey: KEY,
      returnTo: `${ORIGIN}/oauth-return.html?oauth_success=true&oauth_provider=google&attempt=a-1`,
    });
    expect(wallet.auth).toHaveBeenCalledWith({ type: "oauth", provider: "google", sessionId: "sess-9" });
    expect(popup.close).toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it("hears the return page on the shared channel when the window can't be read", async () => {
    vi.stubEnv("NEXT_PUBLIC_ZERODEV_PROJECT_ID", PROJECT);
    const wallet = googleSdk();
    const popup = popupThatReturns(null);
    const run = signInWithGoogle(popup as unknown as Window, { load: async () => wallet, origin: ORIGIN, timeoutMs: 2000, attempt: "a-2" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const channel = new BroadcastChannel(GOOGLE_RETURN_CHANNEL);
    // Another tab's return is ignored; this attempt's is taken.
    channel.postMessage({ href: `${ORIGIN}/oauth-return.html?attempt=other&oauth_success=true&session_id=sess-x` });
    channel.postMessage({ href: `${ORIGIN}/oauth-return.html?attempt=a-2&oauth_success=true&session_id=sess-7` });
    channel.close();
    await expect(run).resolves.toBe(ACCOUNT);
    expect(wallet.auth).toHaveBeenCalledWith({ type: "oauth", provider: "google", sessionId: "sess-7" });
    vi.unstubAllEnvs();
  });

  it("ends the provider session again when cancelled after Google came back", async () => {
    vi.stubEnv("NEXT_PUBLIC_ZERODEV_PROJECT_ID", PROJECT);
    const abort = new AbortController();
    const wallet = sdk({
      getPublicKey: vi.fn(async () => KEY),
      client: { getOAuthLoginUrl: vi.fn(async () => LOGIN) },
      auth: vi.fn(async () => {
        abort.abort();
        return {};
      }),
    });
    const popup = popupThatReturns(`${ORIGIN}/oauth-return.html?attempt=a-4&oauth_success=true&session_id=sess-4`);
    const run = signInWithGoogle(popup as unknown as Window, { load: async () => wallet, origin: ORIGIN, attempt: "a-4", signal: abort.signal });
    expect(await codeOf(run)).toBe("cancelled");
    expect(wallet.logout).toHaveBeenCalled();
    expect(wallet.toAccount).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it("never opens a page that is not Google's own for this key", async () => {
    vi.stubEnv("NEXT_PUBLIC_ZERODEV_PROJECT_ID", PROJECT);
    const wallet = sdk({
      getPublicKey: vi.fn(async () => KEY),
      client: { getOAuthLoginUrl: vi.fn(async () => LOGIN.replace(nonce, "1".repeat(64))) },
    });
    const popup = popupThatReturns(null);
    expect(await codeOf(signInWithGoogle(popup as unknown as Window, { load: async () => wallet, origin: ORIGIN }))).toBe("unavailable");
    expect(popup.location.href).toBe("about:blank");
    expect(wallet.auth).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it("reports a blocked window, a refusal and a cancel", async () => {
    vi.stubEnv("NEXT_PUBLIC_ZERODEV_PROJECT_ID", PROJECT);
    expect(await codeOf(signInWithGoogle(null, { load: async () => googleSdk(), origin: ORIGIN }))).toBe("unavailable");

    const refused = popupThatReturns(`${ORIGIN}/oauth-return.html?attempt=a-3&error=access_denied`);
    expect(await codeOf(signInWithGoogle(refused as unknown as Window, { load: async () => googleSdk(), origin: ORIGIN, attempt: "a-3" }))).toBe("code_rejected");

    const abort = new AbortController();
    const waiting = popupThatReturns(null);
    const run = signInWithGoogle(waiting as unknown as Window, { load: async () => googleSdk(), origin: ORIGIN, signal: abort.signal });
    setTimeout(() => abort.abort(), 40);
    expect(await codeOf(run)).toBe("cancelled");
    expect(waiting.close).toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});
