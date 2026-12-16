/**
 * The account this browser signed in to last (#2876), so the sign-in window
 * can offer it first without forcing it. Only public hints are kept: which
 * method was used, the account address of the passkey, the email address
 * typed (none for Google). None of them can sign in; the passkey still needs
 * the device unlock, email a fresh code and Google its own sign-in.
 */
import { LAST_PASSKEY_KEY } from "./passkeyDevice";

export const LAST_SIGN_IN_KEY = "resonate.signIn.last";

type KeyValue = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type RememberedAccount =
  | { kind: "passkey"; address: string; label: string }
  | { kind: "email"; email: string; label: string }
  | { kind: "google"; label: string };

function storage(): KeyValue | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/** `k•••@example.org`: enough to recognise, not enough to read over a shoulder. */
export function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  return `${name.slice(0, 1)}•••@${domain}`;
}

export function shortAccount(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** Called after a successful sign-in. */
export function rememberSignIn(entry: { kind: "passkey" } | { kind: "google" } | { kind: "email"; email: string }, s: KeyValue | null = storage()): void {
  if (!s) return;
  if (entry.kind === "google") {
    s.setItem(LAST_SIGN_IN_KEY, JSON.stringify({ kind: "google" }));
    return;
  }
  if (entry.kind === "email") {
    const email = entry.email.trim();
    if (!EMAIL.test(email)) return;
    s.setItem(LAST_SIGN_IN_KEY, JSON.stringify({ kind: "email", email }));
  } else {
    s.setItem(LAST_SIGN_IN_KEY, JSON.stringify({ kind: "passkey" }));
  }
}

/** The account to offer first, or null when this browser remembers none. */
export function rememberedAccount(s: KeyValue | null = storage()): RememberedAccount | null {
  if (!s) return null;
  try {
    const last = JSON.parse(s.getItem(LAST_SIGN_IN_KEY) ?? "null") as { kind?: string; email?: unknown } | null;
    if (last?.kind === "email" && typeof last.email === "string" && EMAIL.test(last.email)) {
      return { kind: "email", email: last.email, label: maskEmail(last.email) };
    }
    if (last?.kind === "google") return { kind: "google", label: "Google" };
    // A passkey remembered before this record existed still counts.
    const passkey = JSON.parse(s.getItem(LAST_PASSKEY_KEY) ?? "null") as { address?: unknown } | null;
    if (typeof passkey?.address === "string" && ADDRESS.test(passkey.address)) {
      return { kind: "passkey", address: passkey.address, label: shortAccount(passkey.address) };
    }
  } catch {
    // Unreadable hints are no hints.
  }
  return null;
}

/** For a shared computer: this browser no longer offers the last account. */
export function forgetRememberedAccount(s: KeyValue | null = storage()): void {
  s?.removeItem(LAST_SIGN_IN_KEY);
  s?.removeItem(LAST_PASSKEY_KEY);
}
