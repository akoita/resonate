import { generateKeyPairSync, randomBytes } from "crypto";

/**
 * Settings for assistant sign-in (#2807). Read once at start-up.
 *
 * - `ASSISTANT_OAUTH_ISSUER`: the authorization server's issuer URL, where the
 *   OAuth endpoints are mounted (`<public API>/oauth`).
 * - `ASSISTANT_OAUTH_RESOURCE`: the protected resource tokens are minted for,
 *   the public MCP endpoint (`<public API>/mcp`).
 * - `ASSISTANT_OAUTH_CONSENT_URL`: the web app's consent page.
 * - `ASSISTANT_OAUTH_SIGNING_JWKS` (secret): a JSON Web Key Set holding the
 *   private ES256 key that signs access tokens.
 * - `ASSISTANT_OAUTH_COOKIE_KEYS` (secret): comma-separated keys that sign the
 *   sign-in flow's cookies; the first signs, all verify.
 * - `ASSISTANT_OAUTH_ENABLED`: `false` turns assistant sign-in off.
 *
 * Locally (no `RESONATE_ENVIRONMENT_ID`) missing keys are generated at start-up,
 * so tokens last until the process restarts. A deployed environment without
 * keys keeps assistant sign-in off and says why, rather than signing with a key
 * that every instance would generate differently.
 */
export type AssistantOAuthConfig = {
  enabled: boolean;
  disabledReason?: string;
  issuer: string;
  resource: string;
  consentUrl: string;
  /** Public metadata URL for the MCP resource (RFC 9728). */
  resourceMetadataUrl: string;
  signingJwks: { keys: Array<Record<string, unknown>> };
  cookieKeys: string[];
  /** True when keys were generated in this process (local development only). */
  ephemeralKeys: boolean;
};

type Env = Record<string, string | undefined>;

function trimmed(env: Env, key: string): string {
  return (env[key] ?? "").trim();
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function parseJwks(raw: string): { keys: Array<Record<string, unknown>> } {
  const parsed = JSON.parse(raw) as { keys?: unknown };
  if (!parsed || !Array.isArray(parsed.keys) || parsed.keys.length === 0) {
    throw new Error("ASSISTANT_OAUTH_SIGNING_JWKS must be a JSON Web Key Set with at least one key");
  }
  for (const key of parsed.keys as Array<Record<string, unknown>>) {
    if (key.kty !== "EC" || key.crv !== "P-256" || typeof key.d !== "string") {
      throw new Error("ASSISTANT_OAUTH_SIGNING_JWKS keys must be private P-256 (ES256) keys");
    }
  }
  return parsed as { keys: Array<Record<string, unknown>> };
}

export function generateSigningJwks(): { keys: Array<Record<string, unknown>> } {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = privateKey.export({ format: "jwk" }) as Record<string, unknown>;
  return { keys: [{ ...jwk, alg: "ES256", use: "sig", kid: randomBytes(8).toString("hex") }] };
}

export function loadAssistantOAuthConfig(env: Env = process.env): AssistantOAuthConfig {
  const apiOrigin = stripTrailingSlash(
    trimmed(env, "PUBLIC_API_URL") || `http://localhost:${trimmed(env, "PORT") || "3000"}`,
  );
  const issuer = stripTrailingSlash(trimmed(env, "ASSISTANT_OAUTH_ISSUER") || `${apiOrigin}/oauth`);
  const resource = stripTrailingSlash(trimmed(env, "ASSISTANT_OAUTH_RESOURCE") || `${new URL(issuer).origin}/mcp`);
  const consentUrl =
    trimmed(env, "ASSISTANT_OAUTH_CONSENT_URL") ||
    `${stripTrailingSlash(trimmed(env, "FRONTEND_URL") || "http://localhost:3001")}/connect/assistant`;
  const resourceUrl = new URL(resource);
  const resourceMetadataUrl = `${resourceUrl.origin}/.well-known/oauth-protected-resource${resourceUrl.pathname === "/" ? "" : resourceUrl.pathname}`;

  const base = { issuer, resource, consentUrl, resourceMetadataUrl };
  const off = (disabledReason: string): AssistantOAuthConfig => ({
    ...base,
    enabled: false,
    disabledReason,
    signingJwks: { keys: [] },
    cookieKeys: [],
    ephemeralKeys: false,
  });

  if (trimmed(env, "ASSISTANT_OAUTH_ENABLED").toLowerCase() === "false") {
    return off("ASSISTANT_OAUTH_ENABLED is false");
  }

  const deployed = Boolean(trimmed(env, "RESONATE_ENVIRONMENT_ID"));
  const rawJwks = trimmed(env, "ASSISTANT_OAUTH_SIGNING_JWKS");
  const rawCookieKeys = trimmed(env, "ASSISTANT_OAUTH_COOKIE_KEYS");
  if (deployed && (!rawJwks || !rawCookieKeys)) {
    return off("ASSISTANT_OAUTH_SIGNING_JWKS or ASSISTANT_OAUTH_COOKIE_KEYS is not set");
  }
  if (deployed && !issuer.startsWith("https://")) {
    return off("ASSISTANT_OAUTH_ISSUER must be an https URL in a deployed environment");
  }

  const cookieKeys = rawCookieKeys
    ? rawCookieKeys.split(",").map((key) => key.trim()).filter(Boolean)
    : [randomBytes(32).toString("base64url")];
  if (cookieKeys.some((key) => key.length < 32)) {
    return off("ASSISTANT_OAUTH_COOKIE_KEYS entries must be at least 32 characters");
  }

  return {
    ...base,
    enabled: true,
    signingJwks: rawJwks ? parseJwks(rawJwks) : generateSigningJwks(),
    cookieKeys,
    ephemeralKeys: !rawJwks || !rawCookieKeys,
  };
}
