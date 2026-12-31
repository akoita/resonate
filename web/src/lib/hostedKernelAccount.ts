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
  if (method === "email") {
    s.setItem(SIGN_IN_METHOD_KEY, "email");
  } else {
    s.removeItem(SIGN_IN_METHOD_KEY);
    s.removeItem("resonate.emailAccount");
  }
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

const GOOGLE_PREVIEW_KEY = "resonate.preview.googleSignIn";

/**
 * Google sign-in (#2876) shows only where the deployment sets
 * `NEXT_PUBLIC_GOOGLE_SIGN_IN=true`, or in a browser that opened any page with
 * `?preview=google-sign-in` (`?preview=google-off` hides it again). It needs
 * the hosted wallet configured and the return page allowed in the provider
 * project, so it stays off by default until that is done.
 */
export function googleSignInEnabled(
  env: string | undefined = process.env.NEXT_PUBLIC_GOOGLE_SIGN_IN,
  s: KeyValue | null = storage(),
  search: string = typeof window === "undefined" ? "" : window.location.search,
  configured: boolean = Boolean(getZeroDevProjectId()),
): boolean {
  if (!configured) return false;
  const preview = new URLSearchParams(search).get("preview");
  if (preview === "google-sign-in") s?.setItem(GOOGLE_PREVIEW_KEY, "1");
  if (preview === "google-off") s?.setItem(GOOGLE_PREVIEW_KEY, "0");
  const choice = s?.getItem(GOOGLE_PREVIEW_KEY);
  if (choice === "1") return true;
  if (choice === "0") return false;
  return env === "true";
}

/** Asks the sign-in window to open; the top bar listens for it. */
export const OPEN_SIGN_IN_EVENT = "resonate:open-sign-in";

/** Asks for the same thing as the top bar's Create account button, which listens for it. */
export const OPEN_CREATE_ACCOUNT_EVENT = "resonate:open-create-account";

/** Starts account creation from anywhere in the page. */
export function requestCreateAccount(): void {
  window.dispatchEvent(new Event(OPEN_CREATE_ACCOUNT_EVENT));
}

/**
 * #2877: a passkey account the email sign-in was added to. The email signer is
 * a second key of that account, so the account is rebuilt at its own address
 * with the passkey's public key as its main key. Nothing here is secret.
 */
export type EmailSignerTarget = {
  accountAddress: string;
  passkey: { pubX: string; pubY: string; idHash: string };
};

const EMAIL_TARGET_KEY = "resonate.emailAccount";
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const COORDINATE = /^[0-9a-f]{64}$/;
const HASH = /^0x[0-9a-f]{64}$/;

export function parseEmailSignerTarget(value: unknown): EmailSignerTarget | null {
  const target = value as Partial<EmailSignerTarget> | null;
  const passkey = target?.passkey;
  if (!target || typeof target.accountAddress !== "string" || !ADDRESS.test(target.accountAddress)) return null;
  if (!passkey || typeof passkey.pubX !== "string" || typeof passkey.pubY !== "string" || typeof passkey.idHash !== "string") return null;
  if (!COORDINATE.test(passkey.pubX) || !COORDINATE.test(passkey.pubY) || !HASH.test(passkey.idHash)) return null;
  return {
    accountAddress: target.accountAddress.toLowerCase(),
    passkey: { pubX: passkey.pubX, pubY: passkey.pubY, idHash: passkey.idHash },
  };
}

/** Remembers (or forgets, with null) which account this browser's email session opens. */
export function rememberEmailSignerTarget(target: EmailSignerTarget | null, s: KeyValue | null = storage()): void {
  if (!s) return;
  if (target) s.setItem(EMAIL_TARGET_KEY, JSON.stringify(target));
  else s.removeItem(EMAIL_TARGET_KEY);
}

export function rememberedEmailSignerTarget(s: KeyValue | null = storage()): EmailSignerTarget | null {
  try {
    return parseEmailSignerTarget(JSON.parse(s?.getItem(EMAIL_TARGET_KEY) ?? "null"));
  } catch {
    return null;
  }
}

/** The validator that lets `signer` act for a Kernel account. */
export async function hostedSignerValidator(publicClient: PublicClient, chainId: number, signer: LocalAccount) {
  const { signerToEcdsaValidator } = await import("@zerodev/ecdsa-validator");
  const accountConfig = getKernelAccountConfig(chainId);
  return signerToEcdsaValidator(publicClient, {
    signer,
    entryPoint: accountConfig.entryPoint,
    kernelVersion: accountConfig.kernelVersion,
  });
}

/**
 * Builds the Kernel account `signer` signs for: its own account, where it is
 * the main key, or with `target` the passkey account it was added to.
 */
export async function buildHostedKernelAccount(
  publicClient: PublicClient,
  chainId: number,
  signer: LocalAccount,
  target?: EmailSignerTarget | null,
) {
  const { createKernelAccount } = await import("@zerodev/sdk");
  const accountConfig = getKernelAccountConfig(chainId);
  const validator = await hostedSignerValidator(publicClient, chainId, signer);
  if (!target) return createKernelAccount(publicClient, { plugins: { sudo: validator }, ...accountConfig });

  const { toPasskeyValidator, PasskeyValidatorContractVersion } = await import("@zerodev/passkey-validator");
  const passkeyValidator = await toPasskeyValidator(publicClient, {
    // The passkey never signs here: its public key only describes the account.
    webAuthnKey: {
      pubX: BigInt(`0x${target.passkey.pubX}`),
      pubY: BigInt(`0x${target.passkey.pubY}`),
      authenticatorId: "",
      authenticatorIdHash: target.passkey.idHash as `0x${string}`,
      rpID: "",
    },
    entryPoint: accountConfig.entryPoint,
    kernelVersion: accountConfig.kernelVersion,
    validatorContractVersion: PasskeyValidatorContractVersion.V0_0_1_UNPATCHED,
  });
  return createKernelAccount(publicClient, {
    plugins: { sudo: passkeyValidator, regular: validator },
    ...accountConfig,
    address: target.accountAddress as `0x${string}`,
  });
}

/**
 * After a page reload: the account of the email session this browser still
 * holds, or null when the session is gone and the person must sign in again.
 * Never shows a prompt.
 */
export async function restoreHostedKernelAccount(publicClient: PublicClient, chainId: number, load?: HostedWalletLoader) {
  const signer = await restoreHostedSigner(load);
  return signer ? buildHostedKernelAccount(publicClient, chainId, signer, rememberedEmailSignerTarget()) : null;
}

export const EMAIL_SESSION_EXPIRED_MESSAGE = "Your email sign-in has expired. Please sign in again.";

/** Quick checkout signs with a passkey account's own key today; accounts created with email use the standard checkout. */
export const EMAIL_QUICK_CHECKOUT_MESSAGE =
  "Quick checkout is not available yet for accounts created with email. Please use the standard checkout.";
