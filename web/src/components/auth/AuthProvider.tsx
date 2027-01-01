"use client";

import { markSignupEmailPrompt } from "../../lib/signupEmailPrompt";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { LocalAccount } from "viem";
import { rememberSignIn } from "../../lib/rememberedAccount";
import { fetchNonce, fetchWallet, lookupEmailSigner, lookupPasskeySigner, saveSignInEmailAsContact, verifySignature, type WalletRecord } from "../../lib/api";
import { clearEmbeddedAccount } from "../../lib/embedded_wallet";
import { syncPlaylists } from "../../lib/playlistStore";
import { useZeroDev } from "./ZeroDevProviderClient";
import { whenPageSettled } from "../../lib/pageSettle";
import { loadPublicClient, loadWalletTools } from "../../lib/walletOnDemand";
import { welcomeMoneyMessage } from "../../lib/walletPlainWords";
import { markFundingAnnouncementSeen } from "../../lib/fundingAnnouncement";
import { getPasskeyRpId, getPasskeyServerUrl } from "../../lib/passkeyConfig";
import {
  ADDRESS_KEY,
  AUTH_INVALIDATED_EVENT,
  clearStoredAuthSession,
  SA_ADDRESS_KEY,
  TOKEN_KEY,
} from "../../lib/authSession";
import { isStaffRole } from "../../lib/staffPages";
import { closeStaffSession, openStaffSession } from "../../lib/staffSession";
import { recordProductAnalytics } from "../../lib/productAnalytics";
import type { WebAuthnMode } from "@zerodev/passkey-validator";
import { useToast } from "../ui/Toast";
import { INVITE_STATUS_MESSAGES, isInviteStatus } from "../../lib/invitationCopy";
import { signVerifiableMessage, type SigningAccount } from "@/lib/verifiableSignature";
import { PasskeyAccountLookupError, buildPasskeyKernelAccount, parseAddedPasskeyTarget, rememberAddedPasskeyTarget } from "../../lib/addedPasskey";
import {
  EMAIL_SESSION_EXPIRED_MESSAGE,
  OPEN_SIGN_IN_EVENT,
  emailSignInEnabled,
  buildHostedKernelAccount,
  parseEmailSignerTarget,
  rememberEmailSignerTarget,
  type EmailSignerTarget,
  rememberSignInMethod,
  restoreHostedKernelAccount,
  signedInWithEmail,
} from "../../lib/hostedKernelAccount";
import {
  cancelledError,
  sendEmailCode,
  signInWithGoogle,
  signInEmailProof,
  signOutHostedWallet,
  verifyEmailCode,
  type EmailCodeChallenge,
} from "../../lib/hostedWallet";
import {
  PASSKEY_HINT_HEADER,
  newPasskeyName,
  passkeyHint,
  rememberPasskey,
  rememberedPasskeyKey,
  skipPasskeyHintOnce,
} from "../../lib/passkeyDevice";
import { ConfirmationClosedError, OtherAccountError, signedInAccount } from "../../lib/signedInAccount";
import ConfirmAccountDialog from "./ConfirmAccountDialog";

/** #2876: how an email sign-in attempt ended. `errorCode` starts with `invite_` when a new account needs an invitation code. */
export type EmailSignInResult =
  | { ok: true }
  | { ok: false; message: string; errorCode?: string };

type AuthState = {
  status: "idle" | "loading" | "authenticated" | "error";
  /**
   * `false` until the stored-session restore on mount has run, `true` after
   * that whatever the result. Lets a page tell "not restored yet" from
   * "signed out" (#2254).
   */
  sessionChecked: boolean;
  address: string | null;
  token: string | null;
  role: string | null;
  userId: string | null;
  wallet: WalletRecord | null;
  error?: string;
  /** #2662: set when sign-up was refused for want of a usable invitation code. */
  errorCode?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  kernelAccount: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  webAuthnKey: any;
  /** All Smart Account addresses this user has ever authenticated with */
  knownAddresses: string[];
  /** The actual on-chain Smart Account address (may differ from auth address) */
  smartAccountAddress: string | null;
  connect: () => Promise<void>;
  /** #2876: send a sign-in code to an email address. Throws `HostedWalletError`. */
  emailSendCode: (email: string) => Promise<EmailCodeChallenge>;
  /** #2876: check the code, then sign in or create the account. Throws `HostedWalletError` on a bad code. */
  emailVerify: (challenge: EmailCodeChallenge, code: string, inviteCode?: string) => Promise<EmailSignInResult>;
  /** #2876: retry the last verified email or Google sign-in with an invitation code. */
  emailFinish: (inviteCode?: string) => Promise<EmailSignInResult>;
  /**
   * #2876: sign in or create the account with Google, in a window the caller
   * opened during the click (`openGoogleWindow`). Throws `HostedWalletError`.
   */
  googleSignIn: (popup: Window | null, options?: { inviteCode?: string; signal?: AbortSignal }) => Promise<EmailSignInResult>;
  // Returns the freshly-built kernel account and the webAuthnKey for callers
  // that need to operate on a different chain (e.g. x402 builds a parallel
  // Base Sepolia account from the same passkey). The return is null on error.
  // While email sign-in is on it only opens the sign-in window and returns null:
  // a signed-in person's action needs `openAccount` instead.
  login: () => Promise<LoginResult | null>;
  /**
   * The signed-in person's own account, ready to sign: from memory, from the
   * email session, or from their passkey. Never opens the sign-in window for
   * someone who is signed in; for anyone else it does, and returns null.
   *
   * `quiet` is for work done in the background, which must never put a window
   * in front of the person: it returns null where it would have opened the
   * sign-in window or asked to confirm an email address again. A passkey can
   * still ask the device, because nothing signs without it.
   */
  openAccount: (options?: { quiet?: boolean }) => Promise<LoginResult | null>;
  /** Sign in with a passkey, whatever this browser remembers. Opens the device's passkey prompt. */
  loginWithPasskey: () => Promise<LoginResult | null>;
  /** Create an account. In invitation mode a new account needs `inviteCode` (#2662). */
  signup: (inviteCode?: string) => Promise<void>;
  connectPrivy: () => Promise<void>;
  connectEmbedded: () => Promise<void>;
  disconnect: () => void;
  refreshWallet: () => Promise<void>;
  signMessage: (message: string) => Promise<string>;
};

/**
 * What a fresh sign-in returns to its caller. `token`, `userId` and
 * `smartAccountAddress` are returned too because React state updates do not
 * flush until the next render, and a checkout continues in the same handler.
 */
export type LoginResult = {
  account: unknown;
  webAuthnKey: unknown;
  token?: string | null;
  userId?: string | null;
  smartAccountAddress?: string | null;
};

const AuthContext = createContext<AuthState | null>(null);

const KNOWN_ADDRESSES_KEY = "resonate.knownAddresses";
const ETH_ADDRESS_PATTERN = /^0x[a-fA-F0-9]{40}$/;

/** Read the accumulated set of all Smart Account addresses this Passkey has ever used */
function getKnownAddresses(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const stored = localStorage.getItem(KNOWN_ADDRESSES_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch { return []; }
}

/** Add a new address to the accumulated set */
function addKnownAddress(addr: string) {
  const set = new Set(getKnownAddresses().map((a: string) => a.toLowerCase()));
  set.add(addr.toLowerCase());
  localStorage.setItem(KNOWN_ADDRESSES_KEY, JSON.stringify(Array.from(set)));
}

function getRecoverableSmartAccountAddress() {
  if (typeof window === "undefined") return null;

  const storedSmartAccount = localStorage.getItem(SA_ADDRESS_KEY);
  if (storedSmartAccount && ETH_ADDRESS_PATTERN.test(storedSmartAccount)) {
    return storedSmartAccount.toLowerCase();
  }

  const storedAuthAddress = localStorage.getItem(ADDRESS_KEY);
  if (storedAuthAddress && ETH_ADDRESS_PATTERN.test(storedAuthAddress)) {
    return storedAuthAddress.toLowerCase();
  }

  const knownAddresses = getKnownAddresses().filter((addr) => ETH_ADDRESS_PATTERN.test(addr));
  return knownAddresses.length === 1 ? knownAddresses[0].toLowerCase() : null;
}

/** What the stored-session restore found: the persisted session, or `null` when there is none. */
export function readStoredSession(
  storage: Pick<Storage, "getItem">,
): { token: string; address: string; smartAccountAddress: string | null } | null {
  const token = storage.getItem(TOKEN_KEY);
  const address = storage.getItem(ADDRESS_KEY);
  if (!token || !address) return null;
  return { token, address, smartAccountAddress: storage.getItem(SA_ADDRESS_KEY) };
}

function shortAddress(addr: string) {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

/** Decode role and userId from a JWT without validation */
function decodeAuthClaims(jwt: string | null) {
  if (!jwt) return { role: null, userId: null };
  try {
    const payload = jwt.split(".")[1];
    if (!payload) return { role: null, userId: null };
    const decoded = JSON.parse(atob(payload));
    return {
      role: typeof decoded.role === "string" ? decoded.role : null,
      userId: typeof decoded.sub === "string" ? decoded.sub : null,
    };
  } catch {
    return { role: null, userId: null };
  }
}

function isExistingPasskeyRegistrationError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes("previously registered") ||
    message.includes("already registered with the relying party")
  );
}

function getErrorName(error: unknown) {
  return error instanceof Error ? error.name : "";
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** Sign-in asked for the passkey this browser used last, and it was not used. */
export class RememberedPasskeyError extends Error {
  constructor(cause: unknown) {
    super(getErrorMessage(cause));
    this.name = "RememberedPasskeyError";
  }
}

export function formatPasskeyAuthError(error: unknown): string {
  if (error instanceof RememberedPasskeyError) {
    return "We asked for the passkey this browser used last time and it wasn't used. Select Sign in again to choose from all your passkeys.";
  }
  if (isExistingPasskeyRegistrationError(error)) {
    return "This device already has a passkey for this account. Select Sign in to use it.";
  }
  const name = getErrorName(error);
  const message = getErrorMessage(error);
  const normalized = `${name} ${message}`.toLowerCase();

  if (
    normalized.includes("notallowederror") ||
    normalized.includes("timed out or was not allowed")
  ) {
    return "The passkey prompt was closed or timed out, so nothing was created or signed in. If you already have a Resonate passkey, use Sign in; otherwise select Create account again and confirm with your face, fingerprint or PIN.";
  }

  return message;
}

/** How long sign-in may wait for the notice address to be saved. */
const KEEP_SIGN_IN_EMAIL_TIMEOUT_MS = 6000;

export const EMAIL_HAS_ACCOUNT_MESSAGE =
  "This email address already has a Resonate account. Sign in the way you created it: with a code sent to that address, with Google, or with your passkey.";

function withinTimeout<T>(work: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([work.catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
}

async function keepSignInEmailForNotices(accessToken: string): Promise<void> {
  const work = (async () => {
    const proof = await signInEmailProof();
    if (proof) await saveSignInEmailAsContact(accessToken, proof);
  })().catch(() => undefined);
  await Promise.race([work, new Promise<void>((resolve) => setTimeout(resolve, KEEP_SIGN_IN_EMAIL_TIMEOUT_MS))]);
}

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const { addToast } = useToast();
  // Memoized wrapper for use in dependency arrays
  const resolveAuth = useCallback((jwt: string | null) => decodeAuthClaims(jwt), []);

  const [status, setStatus] = useState<AuthState["status"]>("idle");
  const [sessionChecked, setSessionChecked] = useState(false);
  const [address, setAddress] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [smartAccountAddress, setSmartAccountAddress] = useState<string | null>(null);
  const [knownAddresses, setKnownAddresses] = useState<string[]>([]);
  const [wallet, setWallet] = useState<WalletRecord | null>(null);
  const [error, setError] = useState<string | undefined>(undefined);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const { projectId, chainId } = useZeroDev();

  // Keep track of the active account in memory if possible (for mock mode especially)
  const [activeAccount, setActiveAccount] = useState<unknown>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [storedWebAuthnKey, setStoredWebAuthnKey] = useState<any>(null);

  const clearAuthState = useCallback((nextStatus: AuthState["status"] = "idle") => {
    setToken(null);
    setAddress(null);
    setSmartAccountAddress(null);
    setKnownAddresses([]);
    setRole(null);
    setUserId(null);
    setWallet(null);
    setStatus(nextStatus);
    setActiveAccount(null);
    setStoredWebAuthnKey(null);
  }, []);

  useEffect(() => {
    const stored = readStoredSession(localStorage);

    setKnownAddresses(getKnownAddresses());

    if (!stored) {
      clearAuthState("idle");
      setSessionChecked(true);
      return;
    }

    const { role: storedRole, userId: storedUserId } = resolveAuth(stored.token);
    setToken(stored.token);
    setAddress(stored.address);
    setSmartAccountAddress(stored.smartAccountAddress);
    setRole(storedRole);
    setUserId(storedUserId);
    setStatus("authenticated");
    setSessionChecked(true);
  }, [clearAuthState, resolveAuth]);

  // #2876: after a reload, bring back the account of an email session so
  // wallet actions never fall back to a passkey prompt. No prompt is shown.
  useEffect(() => {
    if (status !== "authenticated" || activeAccount || !signedInWithEmail()) return;
    let cancelled = false;
    // After the page has settled: the wallet code is large, and an action that
    // needs the account sooner restores it itself.
    void whenPageSettled()
      .then(() => (cancelled ? null : loadPublicClient()))
      .then((publicClient) => publicClient && restoreHostedKernelAccount(publicClient, chainId))
      .then((account) => {
        if (!cancelled && account) setActiveAccount(account);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [status, activeAccount, chainId]);

  useEffect(() => {
    const handleInvalidated = () => {
      clearEmbeddedAccount();
      clearAuthState("error");
      setError("Your session expired. Please sign in again.");
    };

    window.addEventListener(AUTH_INVALIDATED_EVENT, handleInvalidated);
    return () => {
      window.removeEventListener(AUTH_INVALIDATED_EVENT, handleInvalidated);
    };
  }, [clearAuthState]);

  // Staff pages are checked on the web server, which cannot read this browser's
  // stored session: hand it over for admins and operators, take it back after.
  const staffToken = isStaffRole(role) ? token : null;
  useEffect(() => {
    if (!sessionChecked) return;
    if (staffToken) void openStaffSession(staffToken);
    else void closeStaffSession();
  }, [sessionChecked, staffToken]);

  const refreshWallet = useCallback(async () => {
    if (!token || !address) return;
    try {
      const data = await fetchWallet(address, token);
      setWallet(data);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [address, token]);

  useEffect(() => {
    if (status === "authenticated") {
      refreshWallet();
      void syncPlaylists();
    }
  }, [status, refreshWallet]);



  const getOrConnectAccount = useCallback(async (mode: WebAuthnMode) => {
    // If we have an active account in memory, check if it matches the stored address
    // (Simple check: if we have one, use it. In mock mode this is vital.)
    if (activeAccount) return activeAccount;

    // #2876: a signed-in email account is rebuilt from the provider session
    // this browser still holds, never from a passkey prompt.
    if (signedInWithEmail() && localStorage.getItem(TOKEN_KEY)) {
      const restored = await restoreHostedKernelAccount(await loadPublicClient(), chainId);
      if (!restored) throw new Error(EMAIL_SESSION_EXPIRED_MESSAGE);
      setActiveAccount(restored);
      return { account: restored, webAuthnKey: undefined };
    }

    // All of it before the first device prompt: a download between two prompts
    // could outlast the click that allows them, or fail with the passkey made.
    const [passkey, publicClient] = await Promise.all([
      import("@zerodev/passkey-validator"),
      loadPublicClient(),
      loadWalletTools(),
      import("@zerodev/sdk"),
    ]);
    const { toWebAuthnKey } = passkey;

    // Always use real passkeys (either self-hosted or ZeroDev)
    // This ensures local dev validates the same auth path as production.

    // Path 2 & 3: Real Passkeys (either self-hosted or ZeroDev)
    const passkeyServerUrl = getPasskeyServerUrl(projectId);

    if (!projectId) {
      console.log("[Auth] Using self-hosted Passkey server (no ZeroDev Project ID)");
    }

    const hint = passkeyHint();
    // #2875: when this browser already knows the passkey's public key, finding
    // the passkey needs no prompt; the only unlock left is the signature.
    const knownKey = mode === passkey.WebAuthnMode.Login ? rememberedPasskeyKey() : null;

    const buildAccount = async (webAuthnMode: WebAuthnMode) => {
      const webAuthnKey = webAuthnMode === passkey.WebAuthnMode.Login && knownKey ? knownKey : await toWebAuthnKey({
        // #2875: a new passkey carries when it was made, so the device never
        // lists two identical entries; sign-in asks for the passkey used last.
        passkeyName: newPasskeyName(),
        passkeyServerUrl,
        mode: webAuthnMode,
        rpID: getPasskeyRpId(),
        ...(webAuthnMode === passkey.WebAuthnMode.Login && hint
          ? { passkeyServerHeaders: { [PASSKEY_HINT_HEADER]: hint } }
          : {}),
      });

      // #2877: a passkey that was added to an email account opens that
      // account, as its second key. The lookup grants nothing: the server
      // still proves the signature against the account. A failed lookup stops
      // the sign-in, so the passkey is never taken for a brand-new account.
      const target =
        webAuthnMode === passkey.WebAuthnMode.Login
          ? parseAddedPasskeyTarget(
              await lookupPasskeySigner({
                pubKeyX: webAuthnKey.pubX.toString(16).padStart(64, "0"),
                pubKeyY: webAuthnKey.pubY.toString(16).padStart(64, "0"),
              }).catch(() => {
                throw new PasskeyAccountLookupError();
              }),
            )
          : null;
      const account = await buildPasskeyKernelAccount(publicClient, chainId, webAuthnKey, target);
      rememberAddedPasskeyTarget(webAuthnKey, target);

      return { account, webAuthnKey };
    };

    let result;
    try {
      result = await buildAccount(mode);
    } catch (error) {
      // #2875: never fall back to another passkey on our own. A failed
      // "Create account" says so; a failed remembered passkey lets the person
      // choose from all their passkeys on the next try.
      // The passkey itself was fine: keep it remembered for the retry.
      if (error instanceof PasskeyAccountLookupError) throw error;
      if (mode === passkey.WebAuthnMode.Login && hint) {
        skipPasskeyHintOnce();
        throw new RememberedPasskeyError(error);
      }
      throw error;
    }

    if (
      mode === passkey.WebAuthnMode.Register &&
      (result.account as Record<string, unknown>).address === "0x0000000000000000000000000000000000000000"
    ) {
      console.warn("[Auth] Register-mode passkey derivation returned zero address; retrying with login-mode credential lookup.");
      result = await buildAccount(passkey.WebAuthnMode.Login);
    }

    setActiveAccount(result.account);
    setStoredWebAuthnKey(result.webAuthnKey);
    return result;

  }, [projectId, chainId, activeAccount]);


  const authenticate = useCallback(async (
    mode: WebAuthnMode,
    inviteCode?: string,
    preset?: { account: unknown },
    // Create account on a browser that already holds an account re-opens that
    // account; only then must the passkey match the saved one.
    recoveringSavedAccount = false,
  ) => {
    console.log("[Auth] Starting authentication...", { mode, chainId, projectId });
    setStatus("loading");
    setError(undefined);
    setErrorCode(undefined);
    let signed = false;
    let failureCode: string | undefined;
    try {
      // #2876: an email sign-in arrives with its account already built.
      const connectResult = preset ?? (await getOrConnectAccount(mode));
      // getOrConnectAccount returns { account, webAuthnKey } for real passkeys, or just the account for mock
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const parsed = connectResult as Record<string, any>;
      const account = parsed.account ?? connectResult;
      const webAuthnKey = parsed.webAuthnKey;
      if (webAuthnKey) setStoredWebAuthnKey(webAuthnKey);
      const saAddress = (account as Record<string, unknown>).address as string;

      console.log("[Auth] SA Address:", saAddress);
      if (!saAddress || saAddress === "0x0000000000000000000000000000000000000000") {
        throw new Error("Calculated Smart Account address is zero.");
      }

      // A plain sign-in opens whichever account the chosen passkey belongs
      // to: on a shared or test device the person may pick another one, and
      // the server still proves the signature. The saved-account check only
      // guards the Create account path that re-opens a saved account.
      const recoverableAddress = recoveringSavedAccount ? getRecoverableSmartAccountAddress() : null;
      if (recoverableAddress && saAddress.toLowerCase() !== recoverableAddress) {
        throw new Error(
          `That passkey belongs to another account (${shortAddress(saAddress)}). This browser already has an account (${shortAddress(recoverableAddress)}): choose Sign in to open either one.`,
        );
      }

      const { nonce } = await fetchNonce(saAddress);
      const message = `Resonate Sign-In\nAddress: ${saAddress}\nNonce: ${nonce}\nIssued At: ${new Date().toISOString()}`;

      // Sign
      const signature = await signVerifiableMessage(account as SigningAccount, message);
      signed = true;

      // #2876: an email or Google sign-in tells the server which address it
      // belongs to, so a new account is refused when that address has one.
      const signInProof = preset ? await withinTimeout(signInEmailProof(), KEEP_SIGN_IN_EMAIL_TIMEOUT_MS) : null;

      // Send P-256 public key alongside signature so the backend can persist it
      // for future cross-device off-chain verification
      const result = await verifySignature({
        address: saAddress,
        message,
        signature,
        authMode: mode === "register" ? "register" : "login",
        chainId,
        pubKeyX: webAuthnKey?.pubX?.toString(16)?.padStart(64, "0"),
        pubKeyY: webAuthnKey?.pubY?.toString(16)?.padStart(64, "0"),
        ...(inviteCode?.trim() ? { inviteCode: inviteCode.trim() } : {}),
        ...(signInProof ? { signInEmailProof: signInProof } : {}),
      });

      if (!("accessToken" in result)) {
        if (isInviteStatus(result.status)) {
          failureCode = result.status;
          if (!preset) setErrorCode(result.status);
          throw new Error(INVITE_STATUS_MESSAGES[result.status]);
        }
        if (result.status === "email_has_account") {
          failureCode = result.status;
          throw new Error(EMAIL_HAS_ACCOUNT_MESSAGE);
        }
        throw new Error(result.status);
      }

      const authAddress = result.address ?? saAddress;
      rememberPasskey(webAuthnKey?.authenticatorId, saAddress, undefined, webAuthnKey);
      rememberSignInMethod(preset ? "email" : "passkey");
      if (!preset) rememberSignIn({ kind: "passkey" });
      localStorage.setItem(TOKEN_KEY, result.accessToken);
      localStorage.setItem(ADDRESS_KEY, authAddress.toLowerCase());
      // Store the actual SA address (used for on-chain transactions) separately
      localStorage.setItem(SA_ADDRESS_KEY, saAddress.toLowerCase());

      // #2876: an account opened with an emailed code uses that address for
      // its notices. Done before the session shows, so the page never invites
      // the person to add an address they have just proved. A failure costs
      // nothing: the invitation simply stays.
      if (preset) await keepSignInEmailForNotices(result.accessToken);

      const { role: r, userId: u } = resolveAuth(result.accessToken);
      setToken(result.accessToken);
      setAddress(authAddress.toLowerCase());
      setSmartAccountAddress(saAddress.toLowerCase());
      setRole(r);
      setUserId(u);
      setStatus("authenticated");

      // Accumulate the SA address (the on-chain identity) for marketplace filtering
      addKnownAddress(saAddress);
      setKnownAddresses(getKnownAddresses());

      void recordProductAnalytics(result.accessToken, "wallet.connected", {
        source: "auth",
        payload: {
          authMode: mode === "register" ? "register" : "login",
          chainId,
          hasSignupFaucet: Boolean(result.signupFaucet),
          walletProvider: preset ? "zerodev_email" : "zerodev_passkey",
        },
      });

      if (result.signupFaucet?.status === "sent") {
        const { amountEth, amountUsdc, chainId: fundedChainId } = result.signupFaucet;
        void recordProductAnalytics(result.accessToken, "wallet.faucet_requested", {
          source: "auth",
          payload: {
            surface: "signup_faucet",
            status: "sent",
            chainId: fundedChainId,
            amountEth,
            amountUsdc,
          },
        });
        markFundingAnnouncementSeen(saAddress, fundedChainId);
        addToast({
          type: "success",
          visual: "funding",
          title: "Welcome! We added test money to your wallet",
          message: welcomeMoneyMessage({ amountUsdc, amountEth }),
          duration: 9000,
        });
      }

      // Return the account, webAuthnKey and session so callers can use them
      // immediately (React state updates won't flush until next render).
      return {
        account,
        webAuthnKey,
        token: result.accessToken,
        userId: u,
        smartAccountAddress: saAddress.toLowerCase(),
      };

    } catch (err) {
      // #2875: the passkey this browser remembered did not sign (closed prompt,
      // or the passkey is gone from the device). Let the person choose from all
      // their passkeys on the next try instead of asking for the same one again.
      if (!preset && !signed) {
        if (mode !== "register" && rememberedPasskeyKey() && !(err instanceof PasskeyAccountLookupError)) skipPasskeyHintOnce();
        // Never keep the account of a failed try: the next Sign in must ask
        // the device again instead of repeating the same failure silently.
        setActiveAccount(null);
      }
      const message = formatPasskeyAuthError(err);
      console.warn("[Auth] Authentication failed:", message);
      // The email window shows its own message next to the field that fixes
      // it; repeating it on the top bar and the page said it three times.
      if (preset) {
        setStatus("idle");
      } else {
        setError(message);
        setStatus("error");
      }
      return { account: null, webAuthnKey: null, error: message, errorCode: failureCode };
    }
  }, [getOrConnectAccount, chainId, projectId, resolveAuth, addToast]);

  // #2876: sign in or sign up with a code sent by email. The server decides
  // whether the address already has an account; a new one may need an
  // invitation code, which `emailFinish` supplies without a second email.
  const pendingEmailAccount = useRef<unknown>(null);
  const pendingEmailTarget = useRef<EmailSignerTarget | null>(null);
  const pendingEmailAddress = useRef<string | null>(null);

  // A closed passkey prompt leaves its message on the page. Once the person
  // turns to the sign-in window or to email, that message is about a try they
  // have left behind, so it goes.
  const clearSignInError = useCallback(() => {
    setError(undefined);
    setErrorCode(undefined);
    setStatus((current) => (current === "error" ? "idle" : current));
  }, []);

  const emailSendCode = useCallback((email: string) => {
    clearSignInError();
    return sendEmailCode(email);
  }, [clearSignInError]);

  const emailFinish = useCallback(async (inviteCode?: string): Promise<EmailSignInResult> => {
    const account = pendingEmailAccount.current;
    if (!account) return { ok: false, message: "Please start again with your email address." };
    const { WebAuthnMode } = await import("@zerodev/passkey-validator");
    const outcome = await authenticate(WebAuthnMode.Login, inviteCode, { account });
    if (outcome.account) {
      rememberEmailSignerTarget(pendingEmailTarget.current);
      if (pendingEmailAddress.current) rememberSignIn({ kind: "email", email: pendingEmailAddress.current });
      else rememberSignIn({ kind: "google" });
      pendingEmailTarget.current = null;
      pendingEmailAccount.current = null;
      setActiveAccount(account);
      return { ok: true };
    }
    const failed = outcome as { error?: string; errorCode?: string };
    return { ok: false, message: failed.error ?? "Sign-in failed. Please try again.", errorCode: failed.errorCode };
  }, [authenticate]);

  const emailVerify = useCallback(async (challenge: EmailCodeChallenge, code: string, inviteCode?: string): Promise<EmailSignInResult> => {
    const signer = await verifyEmailCode(challenge, code);
    pendingEmailAddress.current = challenge.email;
    // #2877: an email added to a passkey account opens that account; any
    // other address opens (or creates) the account it is the main key of.
    const target = parseEmailSignerTarget(await lookupEmailSigner(signer.address));
    pendingEmailTarget.current = target;
    pendingEmailAccount.current = await buildHostedKernelAccount(await loadPublicClient(), chainId, signer, target);
    return emailFinish(inviteCode);
  }, [chainId, emailFinish]);

  // #2876: Google proves the person to the provider instead of an emailed
  // code; from the signer on, it is the same account path as email.
  const googleSignIn = useCallback(async (popup: Window | null, options: { inviteCode?: string; signal?: AbortSignal } = {}): Promise<EmailSignInResult> => {
    clearSignInError();
    const signer = await signInWithGoogle(popup, { signal: options.signal });
    const target = parseEmailSignerTarget(await lookupEmailSigner(signer.address));
    const account = await buildHostedKernelAccount(await loadPublicClient(), chainId, signer, target);
    // Cancelled while the account was being prepared: sign in to nothing.
    if (options.signal?.aborted) {
      void signOutHostedWallet();
      throw cancelledError();
    }
    pendingEmailAddress.current = null;
    pendingEmailTarget.current = target;
    pendingEmailAccount.current = account;
    return emailFinish(options.inviteCode);
  }, [chainId, emailFinish, clearSignInError]);

  const signMessage = useCallback(async (message: string) => {
    // Default to Login mode for signing (as we assume user is registered)
    const { WebAuthnMode } = await import("@zerodev/passkey-validator");
    const connectResult = await getOrConnectAccount(WebAuthnMode.Login);
    // getOrConnectAccount returns { account, webAuthnKey } for real passkeys, or just the account for mock
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const parsed = connectResult as Record<string, any>;
    const account = parsed.account ?? connectResult;
    return signVerifiableMessage(account as SigningAccount, message);
  }, [getOrConnectAccount]);

  const loginWithPasskey = useCallback(async () => {
    const { WebAuthnMode } = await import("@zerodev/passkey-validator");
    return authenticate(WebAuthnMode.Login);
  }, [authenticate]);

  // #2876: the device's passkey list never opens on its own. A browser that
  // has not signed in with a passkey before is shown the sign-in window
  // (email first, passkey on request); one that has goes straight to its
  // remembered passkey.
  const login = useCallback(async () => {
    // The window always comes first: it offers the account this browser
    // remembers and, next to it, every other way in. Jumping straight to the
    // remembered passkey left a second person on the same browser no way in.
    if (emailSignInEnabled()) {
      clearSignInError();
      window.dispatchEvent(new Event(OPEN_SIGN_IN_EVENT));
      return null;
    }
    return loginWithPasskey();
  }, [loginWithPasskey, clearSignInError]);

  // Someone signed in with email or Google proves it again in a window over the
  // page. `endConfirmation` ends the wait of the action that asked.
  const [confirming, setConfirming] = useState(false);
  const confirmation = useRef<{ promise: Promise<unknown>; resolve: (account: unknown) => void; reject: (error: Error) => void } | null>(null);
  const endConfirmation = useCallback((account?: unknown) => {
    const waiting = confirmation.current;
    confirmation.current = null;
    setConfirming(false);
    if (account) waiting?.resolve(account);
    else waiting?.reject(new ConfirmationClosedError());
  }, []);
  const askToConfirm = useCallback((): Promise<unknown> => {
    if (!confirmation.current) {
      let resolve!: (account: unknown) => void;
      let reject!: (error: Error) => void;
      const promise = new Promise<unknown>((yes, no) => { resolve = yes; reject = no; });
      confirmation.current = { promise, resolve, reject };
      setConfirming(true);
    }
    return confirmation.current.promise;
  }, []);
  const confirmProved = useCallback(async (signer: LocalAccount) => {
    let account: unknown;
    try {
      // The account this signer opens, not the one remembered on this browser:
      // that one has the signed-in address whoever just proved their email.
      const target = parseEmailSignerTarget(await lookupEmailSigner(signer.address));
      account = await buildHostedKernelAccount(await loadPublicClient(), chainId, signer, target);
      signedInAccount(account, smartAccountAddress);
    } catch (error) {
      // Never leave this browser able to sign for an account it is not signed in to.
      await signOutHostedWallet();
      throw error;
    }
    endConfirmation(account);
  }, [chainId, smartAccountAddress, endConfirmation]);
  // Signed out meanwhile, in this tab or by the server: nothing left to confirm.
  useEffect(() => {
    if (confirming && status !== "authenticated") endConfirmation();
  }, [confirming, status, endConfirmation]);

  const openAccount = useCallback(async ({ quiet = false }: { quiet?: boolean } = {}): Promise<LoginResult | null> => {
    if (status !== "authenticated" || !token) return quiet ? null : login();
    const session = { token, userId, smartAccountAddress };
    try {
      if (signedInWithEmail()) {
        // Not the account in memory: its provider session may have ended since.
        const held = (await restoreHostedKernelAccount(await loadPublicClient(), chainId)) as { address: string } | null;
        const isMine = held && (!smartAccountAddress || held.address.toLowerCase() === smartAccountAddress.toLowerCase());
        if (!isMine && quiet) return null;
        const opened = signedInAccount(isMine ? held : await askToConfirm(), smartAccountAddress);
        setActiveAccount(opened.account);
        return { ...opened, ...session };
      }
      const { WebAuthnMode } = await import("@zerodev/passkey-validator");
      const connected = await getOrConnectAccount(WebAuthnMode.Login);
      return { ...signedInAccount(connected, smartAccountAddress, storedWebAuthnKey), ...session };
    } catch (error) {
      if (error instanceof OtherAccountError) {
        // Never keep another account for the next action, and let the person
        // pick from all their passkeys when they try again.
        setActiveAccount(null);
        setStoredWebAuthnKey(null);
        skipPasskeyHintOnce();
      }
      throw error;
    }
  }, [status, token, userId, smartAccountAddress, storedWebAuthnKey, chainId, getOrConnectAccount, askToConfirm, login]);

  const signup = useCallback(async (inviteCode?: string) => {
    const { WebAuthnMode } = await import("@zerodev/passkey-validator");
    if (getRecoverableSmartAccountAddress()) {
      await authenticate(WebAuthnMode.Login, inviteCode, undefined, true);
      return;
    }
    await authenticate(WebAuthnMode.Register, inviteCode);
    // #2665: a new account is offered an email address once.
    markSignupEmailPrompt();
  }, [authenticate]);

  const connectPrivy = useCallback(async () => {
    await login();
  }, [login]);

  const connect = useCallback(async () => {
    await login();
  }, [login]);

  const connectEmbedded = useCallback(async () => {
    await login();
  }, [login]);

  const disconnect = useCallback(() => {
    clearStoredAuthSession();
    clearEmbeddedAccount();
    // #2876: end the provider session too, so the next person cannot sign with it.
    if (signedInWithEmail()) void signOutHostedWallet();
    rememberSignInMethod("passkey");
    pendingEmailAccount.current = null;
    setActiveAccount(null);
    clearAuthState();
    setError(undefined);
    setErrorCode(undefined);
  }, [clearAuthState]);

  const value = useMemo<AuthState>(
    () => ({
      status,
      sessionChecked,
      address,
      token,
      role,
      userId,
      wallet,
      error,
      errorCode,
      kernelAccount: activeAccount,
      webAuthnKey: storedWebAuthnKey,
      knownAddresses,
      smartAccountAddress,
      connect,
      login,
      openAccount,
      loginWithPasskey,
      signup,
      connectPrivy,
      connectEmbedded,
      disconnect,
      refreshWallet,
      signMessage,
      emailSendCode,
      emailVerify,
      emailFinish,
      googleSignIn,
    }),
    [loginWithPasskey, emailSendCode, emailVerify, emailFinish, googleSignIn, status, sessionChecked, address, token, role, userId, wallet, error, errorCode, activeAccount, storedWebAuthnKey, knownAddresses, smartAccountAddress, connect, login, openAccount, signup, connectPrivy, connectEmbedded, disconnect, refreshWallet, signMessage]
  );


  return (
    <AuthContext.Provider value={value}>
      {children}
      {confirming ? <ConfirmAccountDialog onProved={confirmProved} onClose={() => endConfirmation()} /> : null}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider.");
  return ctx;
}
