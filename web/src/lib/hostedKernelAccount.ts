/**
 * The smart account of a person who signs in with email (#2876): the same
 * Kernel account as everyone else, with the provider-hosted signer as its main
 * key instead of a passkey.
 */
import type { LocalAccount, PublicClient } from "viem";
import { getKernelAccountConfig } from "./accountAbstraction";
import { restoreHostedSigner, type HostedWalletLoader } from "./hostedWallet";
import { getZeroDevProjectId } from "./passkeyConfig";

/** Which kind of key this browser last signed in with. Absent means passkey. */
export const SIGN_IN_METHOD_KEY = "resonate.signInMethod";
const PREVIEW_KEY = "resonate.preview.emailSignIn";

type KeyValue = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function storage(): KeyValue | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function signedInWithEmail(s: KeyValue | null = storage()): boolean {
  return s?.getItem(SIGN_IN_METHOD_KEY) === "email";
}

export function rememberSignInMethod(method: "email" | "passkey", s: KeyValue | null = storage()): void {
  if (!s) return;
  if (method === "email") s.setItem(SIGN_IN_METHOD_KEY, "email");
  else s.removeItem(SIGN_IN_METHOD_KEY);
}

/**
 * Email-first sign-in is on wherever the hosted wallet is configured, unless
 * the deployment sets `NEXT_PUBLIC_EMAIL_SIGN_IN=false` (`true` forces it on).
 * A browser can override either way by opening any page with
 * `?preview=email-sign-in` or `?preview=off`.
 */
export function emailSignInEnabled(
  env: string | undefined = process.env.NEXT_PUBLIC_EMAIL_SIGN_IN,
  s: KeyValue | null = storage(),
  search: string = typeof window === "undefined" ? "" : window.location.search,
  configured: boolean = Boolean(getZeroDevProjectId()),
): boolean {
  const preview = new URLSearchParams(search).get("preview");
  if (preview === "email-sign-in") s?.setItem(PREVIEW_KEY, "1");
  if (preview === "off") s?.setItem(PREVIEW_KEY, "0");
  const choice = s?.getItem(PREVIEW_KEY);
  if (choice === "1") return true;
  if (choice === "0") return false;
  if (env === "true") return true;
  if (env === "false") return false;
  return configured;
}

/** Asks the sign-in window to open; the top bar listens for it. */
export const OPEN_SIGN_IN_EVENT = "resonate:open-sign-in";

/** Builds the Kernel account that `signer` controls as its main key. */
export async function buildHostedKernelAccount(publicClient: PublicClient, chainId: number, signer: LocalAccount) {
  const [{ createKernelAccount }, { signerToEcdsaValidator }] = await Promise.all([
    import("@zerodev/sdk"),
    import("@zerodev/ecdsa-validator"),
  ]);
  const accountConfig = getKernelAccountConfig(chainId);
  const validator = await signerToEcdsaValidator(publicClient, {
    signer,
    entryPoint: accountConfig.entryPoint,
    kernelVersion: accountConfig.kernelVersion,
  });
  return createKernelAccount(publicClient, { plugins: { sudo: validator }, ...accountConfig });
}

/**
 * After a page reload: the account of the email session this browser still
 * holds, or null when the session is gone and the person must sign in again.
 * Never shows a prompt.
 */
export async function restoreHostedKernelAccount(publicClient: PublicClient, chainId: number, load?: HostedWalletLoader) {
  const signer = await restoreHostedSigner(load);
  return signer ? buildHostedKernelAccount(publicClient, chainId, signer) : null;
}

export const EMAIL_SESSION_EXPIRED_MESSAGE = "Your email sign-in has expired. Please sign in again.";

/** Quick checkout signs with a passkey today; email accounts use the standard checkout. */
export const EMAIL_QUICK_CHECKOUT_MESSAGE =
  "Quick checkout is not available yet when you sign in with email. Please use the standard checkout.";
