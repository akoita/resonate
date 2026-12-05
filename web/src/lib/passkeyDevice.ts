/**
 * What this browser remembers about the passkey it used last (#2875).
 *
 * Only public identifiers are kept: the passkey's credential id and the account
 * address it opened. With them, sign-in asks the device for that one passkey
 * instead of listing every passkey saved for the app.
 */

export const LAST_PASSKEY_KEY = "resonate.passkey.last";
const SKIP_HINT_KEY = "resonate.passkey.skipHintOnce";

/** Request header that carries the remembered credential id to the passkey proxy. */
export const PASSKEY_HINT_HEADER = "x-resonate-passkey-id";

/** A WebAuthn credential id in base64url, as browsers return it. */
const CREDENTIAL_ID_PATTERN = /^[A-Za-z0-9_-]{16,1024}$/;

export function isCredentialId(value: unknown): value is string {
  return typeof value === "string" && CREDENTIAL_ID_PATTERN.test(value);
}

type Stores = { local: Pick<Storage, "getItem" | "setItem" | "removeItem">; session: Pick<Storage, "getItem" | "setItem" | "removeItem"> };

function stores(): Stores | null {
  if (typeof window === "undefined") return null;
  try {
    return { local: window.localStorage, session: window.sessionStorage };
  } catch {
    return null;
  }
}

/** The credential id to ask for on the next sign-in, or null to let the person choose. */
export function passkeyHint(s: Stores | null = stores()): string | null {
  if (!s) return null;
  if (s.session.getItem(SKIP_HINT_KEY)) return null;
  try {
    const parsed = JSON.parse(s.local.getItem(LAST_PASSKEY_KEY) ?? "null") as { credentialId?: unknown } | null;
    return isCredentialId(parsed?.credentialId) ? parsed.credentialId : null;
  } catch {
    return null;
  }
}

/** A sign-in with this passkey worked: ask for it first next time. */
export function rememberPasskey(credentialId: unknown, address: string, s: Stores | null = stores()): void {
  if (!s || !isCredentialId(credentialId)) return;
  s.local.setItem(LAST_PASSKEY_KEY, JSON.stringify({ credentialId, address: address.toLowerCase() }));
  s.session.removeItem(SKIP_HINT_KEY);
}

/** The remembered passkey did not work: let the person choose on the next try. */
export function skipPasskeyHintOnce(s: Stores | null = stores()): void {
  s?.session.setItem(SKIP_HINT_KEY, "1");
}

/** Signing out: the next person on this browser chooses their own passkey. */
export function forgetPasskey(s: Stores | null = stores()): void {
  if (!s) return;
  s.local.removeItem(LAST_PASSKEY_KEY);
  s.session.removeItem(SKIP_HINT_KEY);
}

/**
 * The name the device shows for a new passkey. Each one carries when it was
 * made, so two passkeys for the app on one device can be told apart.
 */
export function newPasskeyName(now: Date = new Date(), locale?: string): string {
  const when = now.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  return `Resonate · ${when}`;
}

/**
 * Narrow sign-in options from the passkey server to one credential. Returns
 * the body unchanged when it is not sign-in options or the id is not valid.
 */
export function withPasskeyHint(optionsJson: string, credentialId: unknown): string {
  if (!isCredentialId(credentialId)) return optionsJson;
  try {
    const options = JSON.parse(optionsJson) as Record<string, unknown> | null;
    if (!options || typeof options !== "object" || typeof options.challenge !== "string") return optionsJson;
    return JSON.stringify({ ...options, allowCredentials: [{ id: credentialId, type: "public-key" }] });
  } catch {
    return optionsJson;
  }
}
