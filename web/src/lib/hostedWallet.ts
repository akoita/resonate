/**
 * Email and Google sign-in through a provider-hosted signer (#2876).
 *
 * The provider holds the key in its own secure hardware and signs for a person
 * who proved their email with a one-time code. This module never sees the key:
 * it starts the code, checks it, and hands back a signer the rest of the app
 * uses like any other. The wallet kit is loaded on demand, so pages that never
 * sign in with email do not pay for it.
 */
import type { LocalAccount } from "viem";
import { getPasskeyRpId, getZeroDevProjectId } from "./passkeyConfig";
import { loadWalletTools } from "./walletOnDemand";

/** The part of the wallet kit this module uses; injectable for tests. */
export type HostedWalletSdk = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  auth: (params: any) => Promise<any>;
  getSession: () => Promise<{ expiry?: number | string; token?: string; organizationId?: string } | undefined>;
  getPublicKey?: () => Promise<string | null>;
  client?: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    getAuthenticators?: (params: any) => Promise<unknown>;
    getOAuthLoginUrl?: (params: { provider: "google"; projectId: string; publicKey: string; returnTo: string }) => Promise<string>;
  };
  toAccount: () => Promise<LocalAccount>;
  logout: (options?: { force?: boolean }) => Promise<boolean>;
};

export type HostedWalletLoader = () => Promise<HostedWalletSdk>;

/** What `sendEmailCode` returns and `verifyEmailCode` needs back, unchanged. */
export type EmailCodeChallenge = {
  email: string;
  otpId: string;
  otpEncryptionTargetBundle: string;
};

export type HostedWalletErrorCode =
  | "not_configured"
  | "invalid_email"
  | "invalid_code"
  | "code_rejected"
  | "cancelled"
  | "unavailable";

export class HostedWalletError extends Error {
  constructor(
    readonly code: HostedWalletErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "HostedWalletError";
  }
}

export const EMAIL_CODE_LENGTH = 6;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;

export function normalizeSignInEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  return email.length <= MAX_EMAIL_LENGTH && EMAIL_PATTERN.test(email) ? email : null;
}

/** Digits only, so a pasted "123 456" or "123-456" works. */
export function normalizeEmailCode(value: string): string | null {
  const code = value.replace(/[\s-]/g, "");
  return new RegExp(`^\\d{${EMAIL_CODE_LENGTH}}$`).test(code) ? code : null;
}

let cached: Promise<HostedWalletSdk> | null = null;

/** Loads the wallet kit once per page. Throws `not_configured` without a project id. */
export const loadHostedWallet: HostedWalletLoader = () => {
  if (!cached) {
    cached = (async () => {
      const projectId = getZeroDevProjectId();
      if (!projectId) {
        throw new HostedWalletError("not_configured", "Email sign-in is not available here.");
      }
      const { createZeroDevWallet } = await import("@zerodev/wallet-core");
      const rpId = getPasskeyRpId();
      return createZeroDevWallet({ projectId, ...(rpId ? { rpId } : {}) }) as Promise<HostedWalletSdk>;
    })();
    // A failed load must not poison later tries.
    cached.catch(() => {
      cached = null;
    });
  }
  return cached;
};

function statusOf(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

/** Emails a one-time code. Nothing is created until the code is confirmed. */
export async function sendEmailCode(rawEmail: string, load: HostedWalletLoader = loadHostedWallet): Promise<EmailCodeChallenge> {
  const email = normalizeSignInEmail(rawEmail);
  if (!email) throw new HostedWalletError("invalid_email", "Enter a valid email address.");
  const sdk = await load();
  try {
    const sent = await sdk.auth({ type: "otp", mode: "sendOtp", email, contact: { type: "email", contact: email } });
    if (typeof sent?.otpId !== "string" || typeof sent?.otpEncryptionTargetBundle !== "string") {
      throw new Error("unexpected answer to the code request");
    }
    return { email, otpId: sent.otpId, otpEncryptionTargetBundle: sent.otpEncryptionTargetBundle };
  } catch (error) {
    if (error instanceof HostedWalletError) throw error;
    throw new HostedWalletError("unavailable", "We couldn't send the code. Please try again in a moment.", { cause: error });
  }
}

/** Confirms the code and returns the signer for that email. */
export async function verifyEmailCode(
  challenge: EmailCodeChallenge,
  rawCode: string,
  load: HostedWalletLoader = loadHostedWallet,
): Promise<LocalAccount> {
  const otpCode = normalizeEmailCode(rawCode);
  if (!otpCode) throw new HostedWalletError("invalid_code", `Enter the ${EMAIL_CODE_LENGTH}-digit code from the email.`);
  const sdk = await load();
  try {
    await sdk.auth({
      type: "otp",
      mode: "verifyOtp",
      otpId: challenge.otpId,
      otpCode,
      otpEncryptionTargetBundle: challenge.otpEncryptionTargetBundle,
    });
  } catch (error) {
    const status = statusOf(error);
    if (status !== undefined && status >= 400 && status < 500 && status !== 429) {
      throw new HostedWalletError("code_rejected", "That code didn't work. Check it, or ask for a new one.", { cause: error });
    }
    throw new HostedWalletError("unavailable", "We couldn't check the code. Please try again in a moment.", { cause: error });
  }
  return sdk.toAccount();
}

/** One read request this browser authorised with its provider session. */
export type SignInEmailProof = { authorization: string; stamp: string; timestamp: string };

type FetchHost = { fetch: typeof fetch };

/**
 * Lets our server ask the provider which address this sign-in belongs to.
 *
 * The browser makes the provider's own "who am I" read and keeps the three
 * header values that authorise it. They allow that one read for a short time
 * and nothing else: they cannot sign or move anything. Returns null when
 * there is no session or the read was not seen; the caller then does nothing.
 */
export async function signInEmailProof(
  load: HostedWalletLoader = loadHostedWallet,
  host: FetchHost = globalThis as unknown as FetchHost,
): Promise<SignInEmailProof | null> {
  let restore: (() => void) | undefined;
  try {
    const projectId = getZeroDevProjectId();
    const sdk = await load();
    const session = await sdk.getSession();
    const read = sdk.client?.getAuthenticators;
    if (!projectId || !session?.token || !session.organizationId || !read) return null;

    let proof: SignInEmailProof | null = null;
    const original = host.fetch;
    const watching: typeof fetch = (request, init) => {
      try {
        const url = typeof request === "string" ? request : request instanceof URL ? request.href : request.url;
        if (new URL(url).pathname.endsWith(`/${projectId}/authenticators`)) {
          const headers = new Headers(init?.headers ?? (typeof request === "object" && "headers" in request ? request.headers : undefined));
          const authorization = headers.get("authorization");
          const stamp = headers.get("x-stamp");
          const timestamp = headers.get("x-timestamp");
          if (authorization && stamp && timestamp) proof = { authorization, stamp, timestamp };
        }
      } catch {
        // Not a request we can read; it goes out untouched.
      }
      return original.call(host, request, init);
    };
    host.fetch = watching;
    restore = () => {
      // Another wrapper may have been installed meanwhile; only undo our own.
      if (host.fetch === watching) host.fetch = original;
    };
    await read({ projectId, token: session.token, subOrganizationId: session.organizationId });
    return proof;
  } catch {
    return null;
  } finally {
    restore?.();
  }
}

/** The signer of a session this browser still holds, or null. Never prompts. */
export async function restoreHostedSigner(load: HostedWalletLoader = loadHostedWallet): Promise<LocalAccount | null> {
  try {
    const sdk = await load();
    if (!(await sdk.getSession())) return null;
    return await sdk.toAccount();
  } catch {
    return null;
  }
}

/**
 * Ends the provider session. Local sign-out must still work when the provider
 * is unreachable, so a failed remote revocation falls back to a forced local
 * clean-up; the remote key then lapses at its own expiry.
 */
export async function signOutHostedWallet(load: HostedWalletLoader = loadHostedWallet): Promise<void> {
  try {
    const sdk = await load();
    if (!(await sdk.getSession())) return;
    if (!(await sdk.logout())) await sdk.logout({ force: true });
  } catch {
    // Nothing to end, or the kit is not configured.
  }
}

/** Where the Google window lands after sign-in; a static page that loads nothing. */
export const GOOGLE_RETURN_PATH = "/oauth-return.html";
const GOOGLE_HOST = "accounts.google.com";
const GOOGLE_WINDOW_TIMEOUT_MS = 5 * 60 * 1000;
const GOOGLE_POLL_MS = 250;
/** Ties a return to the attempt that asked for it: two tabs may sign in at once. */
const ATTEMPT_PARAM = "attempt";

/**
 * Opens an empty window for Google sign-in. Call it straight from the click:
 * browsers only allow a new window during the click itself, and the address
 * of Google's page is known a moment later.
 */
export function openGoogleWindow(host: Pick<Window, "open" | "screenX" | "screenY" | "innerWidth" | "innerHeight"> = window): Window | null {
  const width = 500;
  const height = 620;
  const left = Math.round(host.screenX + (host.innerWidth - width) / 2);
  const top = Math.round(host.screenY + (host.innerHeight - height) / 2);
  const popup = host.open("about:blank", "_blank", `popup,width=${width},height=${height},left=${left},top=${top}`);
  // The window never needs this page; Google's pages get no handle on it.
  if (popup) popup.opener = null;
  return popup;
}

/**
 * Accepts the provider's Google address only when it is Google's own page and
 * carries the fingerprint of this browser's new session key. The provider is
 * not trusted to choose which key Google signs in: a page for another key
 * would hand that key the account.
 */
export async function checkGoogleLoginUrl(loginUrl: string, publicKey: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(loginUrl);
  } catch {
    throw new Error("not a valid address");
  }
  if (parsed.protocol !== "https:" || parsed.host !== GOOGLE_HOST) throw new Error("not Google's sign-in page");
  const nonce = parsed.searchParams.get("nonce");
  const { sha256, stringToBytes } = await loadWalletTools();
  const expected = sha256(stringToBytes(publicKey.replace(/^0x/, "").toLowerCase())).replace(/^0x/, "");
  if (!nonce || nonce.toLowerCase() !== expected) throw new Error("sign-in page is not for this browser");
  return parsed.href;
}

/**
 * What the Google window says when it comes back to our page, or null while
 * it is elsewhere or the return belongs to another tab's attempt.
 */
export function readGoogleReturn(href: string, origin: string, attempt: string): { sessionId: string } | { error: string } | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.origin !== origin || url.pathname !== GOOGLE_RETURN_PATH) return null;
  if (url.searchParams.get(ATTEMPT_PARAM) !== attempt) return null;
  const error = url.searchParams.get("error");
  if (error) return { error };
  const sessionId = url.searchParams.get("session_id");
  if (url.searchParams.get("oauth_success") === "true" && sessionId) return { sessionId };
  return { error: "missing_session" };
}

export function cancelledError(): HostedWalletError {
  return new HostedWalletError("cancelled", "Google sign-in was cancelled.");
}

/** The return page announces itself here; see public/oauth-return.js. */
export const GOOGLE_RETURN_CHANNEL = "resonate-google-sign-in";

type ReturnWatch = { popup: Window; origin: string; attempt: string; timeoutMs: number; signal?: AbortSignal };

/**
 * Waits for the Google window to come back to our return page. The page
 * reports on a same-site channel; reading the window's address is a second
 * route for browsers that keep the handle. A closed window is not taken as a
 * refusal: some browsers lose sight of a window that visited Google's pages,
 * so the person cancels in our own window instead.
 */
function waitForGoogleReturn({ popup, origin, attempt, timeoutMs, signal }: ReturnWatch): Promise<string> {
  return new Promise((resolve, reject) => {
    let channel: BroadcastChannel | null = null;
    let settled = false;
    const finish = (outcome: () => void) => {
      if (settled) return;
      settled = true;
      clearInterval(timer);
      clearTimeout(deadline);
      channel?.close();
      signal?.removeEventListener("abort", onAbort);
      try {
        popup.close();
      } catch {
        // Already closed.
      }
      outcome();
    };
    const take = (answer: ReturnType<typeof readGoogleReturn>) => {
      if (!answer) return;
      if ("sessionId" in answer) finish(() => resolve(answer.sessionId));
      else finish(() => reject(new HostedWalletError("code_rejected", "Google sign-in didn't finish. Please try again.")));
    };
    const onAbort = () => finish(() => reject(cancelledError()));
    if (signal?.aborted) return onAbort();
    signal?.addEventListener("abort", onAbort);
    try {
      channel = new BroadcastChannel(GOOGLE_RETURN_CHANNEL);
      channel.onmessage = (event: MessageEvent) => {
        const href = (event.data as { href?: unknown } | null)?.href;
        if (typeof href === "string") take(readGoogleReturn(href, origin, attempt));
      };
    } catch {
      channel = null;
    }
    const timer = setInterval(() => {
      try {
        // Reading the address throws while the window is on Google's pages.
        take(readGoogleReturn(popup.location.href, origin, attempt));
      } catch {
        // Not back yet.
      }
    }, GOOGLE_POLL_MS);
    const deadline = setTimeout(
      () => finish(() => reject(new HostedWalletError("cancelled", "Google sign-in took too long. Please try again."))),
      timeoutMs,
    );
  });
}

/**
 * Signs in with Google in the window `openGoogleWindow` opened, and returns
 * the signer for that Google account. Like the email code, Google proves who
 * the person is to the provider; the key stays with the provider.
 */
export async function signInWithGoogle(
  popup: Window | null,
  options: { signal?: AbortSignal; load?: HostedWalletLoader; origin?: string; timeoutMs?: number; attempt?: string } = {},
): Promise<LocalAccount> {
  const {
    signal,
    load = loadHostedWallet,
    origin = window.location.origin,
    timeoutMs = GOOGLE_WINDOW_TIMEOUT_MS,
    attempt = crypto.randomUUID(),
  } = options;
  if (!popup) {
    throw new HostedWalletError("unavailable", "Your browser blocked the Google window. Allow pop-ups for this site and try again.");
  }
  try {
    const projectId = getZeroDevProjectId();
    const sdk = await load();
    if (!projectId || !sdk.getPublicKey || !sdk.client?.getOAuthLoginUrl) {
      throw new HostedWalletError("not_configured", "Google sign-in is not available here.");
    }
    const publicKey = await sdk.getPublicKey();
    if (!publicKey) throw new Error("no session key");
    const returnTo = new URL(GOOGLE_RETURN_PATH, origin);
    returnTo.searchParams.set("oauth_success", "true");
    returnTo.searchParams.set("oauth_provider", "google");
    returnTo.searchParams.set(ATTEMPT_PARAM, attempt);
    const loginUrl = await sdk.client.getOAuthLoginUrl({ provider: "google", projectId, publicKey, returnTo: returnTo.href });
    popup.location.href = await checkGoogleLoginUrl(loginUrl, publicKey);
    const sessionId = await waitForGoogleReturn({ popup, origin, attempt, timeoutMs, signal });
    if (signal?.aborted) throw cancelledError();
    await sdk.auth({ type: "oauth", provider: "google", sessionId });
    if (signal?.aborted) {
      // Cancelled while the provider was finishing: end that session again.
      await signOutHostedWallet(load);
      throw cancelledError();
    }
    return await sdk.toAccount();
  } catch (error) {
    try {
      popup.close();
    } catch {
      // Already closed.
    }
    if (error instanceof HostedWalletError) throw error;
    throw new HostedWalletError("unavailable", "We couldn't sign you in with Google. Please try again in a moment.", { cause: error });
  }
}
