import { createHash, randomBytes } from "crypto";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

/**
 * "Continue with Claude" for the assistant sign-in (#3004).
 *
 * When Claude adds `idp_hint=claude` to an authorization request, Resonate's
 * authorization server signs the person in with their Claude account: an
 * OpenID Connect authorization code flow with PKCE, where Anthropic is the
 * OpenID provider. Resonate is a confidential client that authenticates with
 * a client secret. Only identity scopes are asked for, never `offline_access`.
 *
 * Docs: https://platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-from-your-connector
 *
 * Settings (both required, otherwise the feature is off and `idp_hint` is
 * ignored):
 * - `CLAUDE_SIGN_IN_CLIENT_ID`: the OAuth app's client ID (public).
 * - `CLAUDE_SIGN_IN_CLIENT_SECRET` (secret): the OAuth app's client secret.
 */
export const CLAUDE_OIDC = {
  issuer: "https://identity.anthropic.com/users",
  authorizationEndpoint: "https://auth.claude.com/oauth/authorize",
  tokenEndpoint: "https://auth.claude.com/v1/oauth/token",
  jwksUri: "https://identity.anthropic.com/users/jwks.json",
  scopes: ["openid", "email", "profile"],
  /** Asymmetric algorithms only; the provider never signs with HMAC or `none`. */
  algorithms: ["RS256", "RS384", "RS512", "ES256", "ES384", "ES512", "PS256", "PS384", "PS512"],
} as const;

/** Path on the API origin that Claude returns the browser to. Register `<API origin><this>` in the Console. */
export const CLAUDE_CALLBACK_PATH = "/assistant-auth/claude/callback";

export type ClaudeSignInConfig =
  | { enabled: false; disabledReason: string }
  | { enabled: true; clientId: string; clientSecret: string; redirectUri: string };

type Env = Record<string, string | undefined>;

export function loadClaudeSignInConfig(apiOrigin: string, env: Env = process.env): ClaudeSignInConfig {
  const clientId = (env.CLAUDE_SIGN_IN_CLIENT_ID ?? "").trim();
  const clientSecret = (env.CLAUDE_SIGN_IN_CLIENT_SECRET ?? "").trim();
  if (!clientId || !clientSecret) {
    return { enabled: false, disabledReason: "CLAUDE_SIGN_IN_CLIENT_ID or CLAUDE_SIGN_IN_CLIENT_SECRET is not set" };
  }
  const deployed = Boolean((env.RESONATE_ENVIRONMENT_ID ?? "").trim());
  if (deployed && !apiOrigin.startsWith("https://")) {
    return { enabled: false, disabledReason: "Claude sign-in needs an https API origin in a deployed environment" };
  }
  return { enabled: true, clientId, clientSecret, redirectUri: `${apiOrigin}${CLAUDE_CALLBACK_PATH}` };
}

/** Values Resonate keeps, keyed by `state`, between sending the browser to Claude and its return. */
export type ClaudeSignInStart = {
  state: string;
  nonce: string;
  codeVerifier: string;
  url: string;
};

/** The identity Claude vouched for. `email` is present only when Claude marked it verified. */
export type ClaudeIdentityClaims = {
  sub: string;
  email: string | null;
  name: string | null;
};

export class ClaudeSignInError extends Error {}

function base64url(bytes: Buffer): string {
  return bytes.toString("base64url");
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export class ClaudeSignInClient {
  private readonly keys: JWTVerifyGetKey;

  constructor(
    private readonly config: Extract<ClaudeSignInConfig, { enabled: true }>,
    options: { keys?: JWTVerifyGetKey; fetch?: FetchLike } = {},
  ) {
    this.keys = options.keys ?? createRemoteJWKSet(new URL(CLAUDE_OIDC.jwksUri));
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
  }

  private readonly fetchImpl: FetchLike;

  /** Fresh state, nonce and PKCE verifier; nothing is taken from the assistant's own request. */
  start(): ClaudeSignInStart {
    const state = base64url(randomBytes(32));
    const nonce = base64url(randomBytes(32));
    const codeVerifier = base64url(randomBytes(48));
    const codeChallenge = base64url(createHash("sha256").update(codeVerifier).digest());
    const url = new URL(CLAUDE_OIDC.authorizationEndpoint);
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: this.config.clientId,
      redirect_uri: this.config.redirectUri,
      scope: CLAUDE_OIDC.scopes.join(" "),
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    }).toString();
    return { state, nonce, codeVerifier, url: url.toString() };
  }

  /** Exchanges the code and validates the ID token: signature, issuer, audience, expiry and nonce. */
  async finish(input: { code: string; codeVerifier: string; nonce: string }): Promise<ClaudeIdentityClaims> {
    const response = await this.fetchImpl(CLAUDE_OIDC.tokenEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: input.code,
        redirect_uri: this.config.redirectUri,
        code_verifier: input.codeVerifier,
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
      }).toString(),
    });
    const body = (await response.json().catch(() => null)) as { id_token?: unknown; error?: unknown } | null;
    if (!response.ok || !body || typeof body.id_token !== "string") {
      const code = body && typeof body.error === "string" ? body.error : `status ${response.status}`;
      throw new ClaudeSignInError(`Claude did not return an ID token (${code})`);
    }

    const { payload } = await jwtVerify(body.id_token, this.keys, {
      issuer: CLAUDE_OIDC.issuer,
      audience: this.config.clientId,
      algorithms: [...CLAUDE_OIDC.algorithms],
      requiredClaims: ["sub", "iat", "exp"],
    }).catch((error: unknown) => {
      throw new ClaudeSignInError(`Claude's ID token is not valid: ${error instanceof Error ? error.message : error}`);
    });
    if (payload.nonce !== input.nonce) throw new ClaudeSignInError("Claude's ID token has the wrong nonce");
    const sub = payload.sub;
    if (typeof sub !== "string" || sub.length === 0 || sub.length > 255) {
      throw new ClaudeSignInError("Claude's ID token has no usable subject");
    }
    // `email_verified` is either true or absent; absent means unverified.
    const email =
      payload.email_verified === true && typeof payload.email === "string" && payload.email.includes("@")
        ? payload.email.trim()
        : null;
    const name = typeof payload.name === "string" && payload.name.trim() ? payload.name.trim().slice(0, 120) : null;
    return { sub, email, name };
  }
}
