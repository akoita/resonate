/**
 * What this browser remembers about the passkey it used last (#2875).
 *
 * Only public values are kept: the passkey's credential id, its public key and
 * the account address it opened. With them, sign-in asks the device for that
 * one passkey instead of listing every passkey saved for the app, and asks once.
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

/** The public half of a passkey, as the account kit uses it. Holds nothing secret. */
export type PasskeyPublicKey = {
  pubX: bigint;
  pubY: bigint;
  authenticatorId: string;
  authenticatorIdHash: `0x${string}`;
  rpID: string;
};

const HEX_32_BYTES = /^0x[0-9a-f]{64}$/;

function publicPart(key: unknown): { pubX: string; pubY: string; idHash: string } | null {
  const k = key as Partial<PasskeyPublicKey> | null | undefined;
  if (typeof k?.pubX !== "bigint" || typeof k?.pubY !== "bigint" || typeof k?.authenticatorIdHash !== "string") return null;
  const part = {
    pubX: `0x${k.pubX.toString(16).padStart(64, "0")}`,
    pubY: `0x${k.pubY.toString(16).padStart(64, "0")}`,
    idHash: k.authenticatorIdHash.toLowerCase(),
  };
  return HEX_32_BYTES.test(part.pubX) && HEX_32_BYTES.test(part.pubY) && HEX_32_BYTES.test(part.idHash) ? part : null;
}

/**
 * A sign-in with this passkey worked: ask for it first next time. When the
 * passkey's public key is given it is kept too, so the next sign-in or wallet
 * action needs one unlock (the signature) instead of two (find the passkey,
 * then sign).
 */
export function rememberPasskey(credentialId: unknown, address: string, s: Stores | null = stores(), key?: unknown): void {
  if (!s || !isCredentialId(credentialId)) return;
  const part = publicPart(key);
  s.local.setItem(LAST_PASSKEY_KEY, JSON.stringify({ credentialId, address: address.toLowerCase(), ...(part ?? {}) }));
  s.session.removeItem(SKIP_HINT_KEY);
}

/**
 * The remembered passkey's public key, ready for the account kit, or null when
 * this browser does not have it (first sign-in here, or the last try failed).
 * With `forAddress`, only the passkey that opened that account is returned.
 * The key is public and only chooses which passkey the device is asked for:
 * the server still checks every signature against the account itself.
 */
export function rememberedPasskeyKey(forAddress?: string | null, s: Stores | null = stores()): PasskeyPublicKey | null {
  if (!s || s.session.getItem(SKIP_HINT_KEY)) return null;
  try {
    const parsed = JSON.parse(s.local.getItem(LAST_PASSKEY_KEY) ?? "null") as Record<string, unknown> | null;
    if (!parsed || !isCredentialId(parsed.credentialId)) return null;
    if (forAddress && parsed.address !== forAddress.toLowerCase()) return null;
    const { pubX, pubY, idHash } = parsed;
    if (typeof pubX !== "string" || typeof pubY !== "string" || typeof idHash !== "string") return null;
    if (!HEX_32_BYTES.test(pubX) || !HEX_32_BYTES.test(pubY) || !HEX_32_BYTES.test(idHash)) return null;
    return {
      pubX: BigInt(pubX),
      pubY: BigInt(pubY),
      authenticatorId: parsed.credentialId,
      authenticatorIdHash: idHash as `0x${string}`,
      rpID: "",
    };
  } catch {
    return null;
  }
}

/** The remembered passkey did not work: let the person choose on the next try. */
export function skipPasskeyHintOnce(s: Stores | null = stores()): void {
  s?.session.setItem(SKIP_HINT_KEY, "1");
}

/**
 * Request headers for a passkey sign-in or signature prompt: they ask the
 * device for the remembered passkey, or nothing when there is none.
 */
export function passkeyHintHeaders(s: Stores | null = stores()): Record<string, string> {
  const hint = passkeyHint(s);
  return hint ? { [PASSKEY_HINT_HEADER]: hint } : {};
}

/**
 * Drops the remembered passkey. Not called on sign-out: the id is public and
 * the same person usually signs back in; closing the prompt once is the way to
 * choose another passkey.
 */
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
