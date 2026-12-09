/**
 * Email sign-in through a provider-hosted signer (#2876).
 *
 * The provider holds the key in its own secure hardware and signs for a person
 * who proved their email with a one-time code. This module never sees the key:
 * it starts the code, checks it, and hands back a signer the rest of the app
 * uses like any other. The wallet kit is loaded on demand, so pages that never
 * sign in with email do not pay for it.
 */
import type { LocalAccount } from "viem";
import { getPasskeyRpId, getZeroDevProjectId } from "./passkeyConfig";

/** The part of the wallet kit this module uses; injectable for tests. */
export type HostedWalletSdk = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  auth: (params: any) => Promise<any>;
  getSession: () => Promise<{ expiry?: number | string; token?: string; organizationId?: string } | undefined>;
  client?: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    getAuthenticators?: (params: any) => Promise<unknown>;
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
