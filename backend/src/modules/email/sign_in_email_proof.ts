/**
 * Which email address a sign-in belongs to, asked of the wallet provider
 * itself (#2876).
 *
 * The provider checks the emailed code, not this server, so the browser's word
 * for the address proves nothing. Instead the browser hands over one read
 * request it has already authorised with its provider session (a session
 * token and a short-lived signature over a timestamp), and this server sends
 * that request to the provider and reads the address from the answer.
 *
 * The project is always this deployment's own (`ZERODEV_PROJECT_ID`, or the
 * id that ends `PASSKEY_SERVER_URL`): a
 * request for any other project would be answered by whoever owns it.
 * Nothing here logs the token, the signature or the address.
 */
const PROVIDER_BASE = "https://kms.zerodev.app/api/v1";
/** How old the browser's timestamp may be. The request is made right after sign-in. */
export const PROOF_MAX_AGE_MS = 2 * 60 * 1000;
const PROJECT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type SignInEmailProof = {
  /** `Authorization` header value: `Bearer <provider session token>`. */
  authorization: string;
  /** `X-Stamp` header value. */
  stamp: string;
  /** `X-Timestamp` header value: unix milliseconds, as a string. */
  timestamp: string;
};

export type SignInEmailProofConfig = { projectId: string; origin: string } | null;

/** This deployment's provider project and app origin, or null when not set up. */
export function signInEmailProofConfig(env: NodeJS.ProcessEnv = process.env): SignInEmailProofConfig {
  // Older deployments name the project only at the end of the passkey service URL.
  const projectId =
    (env.ZERODEV_PROJECT_ID ?? "").trim() ||
    ((env.PASSKEY_SERVER_URL ?? "").trim().replace(/\/+$/, "").split("/").pop() ?? "");
  const origin = (env.FRONTEND_URL ?? "").split(",")[0].trim().replace(/\/+$/, "");
  if (!PROJECT_ID.test(projectId) || !/^https?:\/\//.test(origin)) return null;
  return { projectId, origin };
}

export type SignInEmailOutcome =
  | { ok: true; email: string }
  | { ok: false; reason: "malformed" | "stale" | "refused" | "no_email" | "unreachable" };

type Fetch = (url: string, init: { headers: Record<string, string>; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

export async function emailOfSignIn(
  config: { projectId: string; origin: string },
  proof: SignInEmailProof,
  deps: { fetch?: Fetch; now?: () => number; timeoutMs?: number } = {},
): Promise<SignInEmailOutcome> {
  const { authorization, stamp, timestamp } = proof;
  if (
    typeof authorization !== "string" || !/^Bearer [A-Za-z0-9._-]{20,4096}$/.test(authorization) ||
    typeof stamp !== "string" || stamp.length < 16 || stamp.length > 8192 || /[\r\n]/.test(stamp) ||
    typeof timestamp !== "string" || !/^\d{10,16}$/.test(timestamp)
  ) {
    return { ok: false, reason: "malformed" };
  }
  const now = (deps.now ?? Date.now)();
  if (Math.abs(now - Number(timestamp)) > PROOF_MAX_AGE_MS) return { ok: false, reason: "stale" };

  const doFetch = deps.fetch ?? (fetch as unknown as Fetch);
  let body: unknown;
  try {
    const response = await doFetch(`${PROVIDER_BASE}/${config.projectId}/authenticators`, {
      headers: {
        authorization,
        "x-stamp": stamp,
        "x-timestamp": timestamp,
        "content-type": "application/json",
        origin: config.origin,
      },
      signal: AbortSignal.timeout(deps.timeoutMs ?? 8000),
    });
    if (!response.ok) return { ok: false, reason: response.status >= 500 ? "unreachable" : "refused" };
    body = await response.json();
  } catch {
    return { ok: false, reason: "unreachable" };
  }

  const contacts = (body as { emailContacts?: unknown } | null)?.emailContacts;
  const emails = Array.isArray(contacts)
    ? contacts.map((contact) => (contact as { email?: unknown } | null)?.email).filter((email): email is string => typeof email === "string")
    : [];
  // One address per provider account is what sign-in creates; with several, none is "the" address.
  if (emails.length !== 1) return { ok: false, reason: "no_email" };
  const email = emails[0].trim();
  if (email.length > 254 || !EMAIL.test(email)) return { ok: false, reason: "no_email" };
  return { ok: true, email };
}
