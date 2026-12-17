/**
 * "Continue with Claude" client (#3004): the authorization request Resonate
 * sends to Claude, and the checks on the ID token Claude returns.
 */
import { generateKeyPairSync, KeyObject } from "crypto";
import { SignJWT } from "jose";
import {
  CLAUDE_CALLBACK_PATH,
  CLAUDE_OIDC,
  ClaudeSignInClient,
  ClaudeSignInError,
  loadClaudeSignInConfig,
} from "../modules/assistant_auth/claude_sign_in";

const CONFIG = {
  enabled: true as const,
  clientId: "client-123",
  clientSecret: "secret-456",
  redirectUri: `https://api.example.test${CLAUDE_CALLBACK_PATH}`,
};

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });

async function idToken(claims: Record<string, unknown>, key: KeyObject = privateKey) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "ES256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(key);
}

function clientReturning(token: string | null, status = 200) {
  const fetch = jest.fn(async () =>
    new Response(JSON.stringify(token ? { id_token: token, access_token: "a" } : { error: "invalid_grant" }), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );
  const client = new ClaudeSignInClient(CONFIG, { keys: async () => publicKey, fetch });
  return { client, fetch };
}

const base = { iss: CLAUDE_OIDC.issuer, aud: CONFIG.clientId, sub: "pairwise-sub-1", nonce: "n-1" };

describe("loadClaudeSignInConfig", () => {
  it("is off without a client id and secret", () => {
    expect(loadClaudeSignInConfig("https://api.example.test", {}).enabled).toBe(false);
    expect(loadClaudeSignInConfig("https://api.example.test", { CLAUDE_SIGN_IN_CLIENT_ID: "x" }).enabled).toBe(false);
  });

  it("builds the redirect URI on the API origin", () => {
    const config = loadClaudeSignInConfig("https://api.example.test", {
      CLAUDE_SIGN_IN_CLIENT_ID: "id",
      CLAUDE_SIGN_IN_CLIENT_SECRET: "secret",
    });
    expect(config).toEqual({
      enabled: true,
      clientId: "id",
      clientSecret: "secret",
      redirectUri: "https://api.example.test/assistant-auth/claude/callback",
    });
  });

  it("stays off on a deployed environment without https", () => {
    const config = loadClaudeSignInConfig("http://api.example.test", {
      CLAUDE_SIGN_IN_CLIENT_ID: "id",
      CLAUDE_SIGN_IN_CLIENT_SECRET: "secret",
      RESONATE_ENVIRONMENT_ID: "staging",
    });
    expect(config.enabled).toBe(false);
  });
});

describe("ClaudeSignInClient.start", () => {
  it("asks Claude for identity only, with fresh state, nonce and S256 PKCE", () => {
    const { client } = clientReturning(null);
    const first = client.start();
    const second = client.start();
    const url = new URL(first.url);
    expect(`${url.origin}${url.pathname}`).toBe(CLAUDE_OIDC.authorizationEndpoint);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      response_type: "code",
      client_id: CONFIG.clientId,
      redirect_uri: CONFIG.redirectUri,
      scope: "openid email profile",
      state: first.state,
      nonce: first.nonce,
      code_challenge_method: "S256",
    });
    expect(url.searchParams.get("scope")).not.toContain("offline_access");
    expect(url.searchParams.get("code_challenge")).not.toBe(first.codeVerifier);
    expect(second.state).not.toBe(first.state);
    expect(second.nonce).not.toBe(first.nonce);
  });
});

describe("ClaudeSignInClient.finish", () => {
  it("exchanges the code with the client secret in the body and returns the verified identity", async () => {
    const { client, fetch } = clientReturning(
      await idToken({ ...base, email: "Ada@Example.test ", email_verified: true, name: "Ada Lovelace" }),
    );
    await expect(client.finish({ code: "c", codeVerifier: "v", nonce: "n-1" })).resolves.toEqual({
      sub: "pairwise-sub-1",
      email: "Ada@Example.test",
      name: "Ada Lovelace",
    });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(CLAUDE_OIDC.tokenEndpoint);
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
    expect(Object.fromEntries(new URLSearchParams(String(init.body)))).toEqual({
      grant_type: "authorization_code",
      code: "c",
      redirect_uri: CONFIG.redirectUri,
      code_verifier: "v",
      client_id: CONFIG.clientId,
      client_secret: CONFIG.clientSecret,
    });
  });

  it("drops an email Claude did not mark verified", async () => {
    const { client } = clientReturning(await idToken({ ...base, email: "ada@example.test" }));
    await expect(client.finish({ code: "c", codeVerifier: "v", nonce: "n-1" })).resolves.toMatchObject({ email: null });
  });

  it.each([
    ["a wrong nonce", { ...base, nonce: "other" }],
    ["a wrong audience", { ...base, aud: "someone-else" }],
    ["a wrong issuer", { ...base, iss: "https://evil.example.test" }],
    ["no subject", { iss: base.iss, aud: base.aud, nonce: base.nonce }],
  ])("refuses an ID token with %s", async (_label, claims) => {
    const { client } = clientReturning(await idToken(claims));
    await expect(client.finish({ code: "c", codeVerifier: "v", nonce: "n-1" })).rejects.toBeInstanceOf(
      ClaudeSignInError,
    );
  });

  it("refuses an ID token signed by another key", async () => {
    const other = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
    const { client } = clientReturning(await idToken(base, other));
    await expect(client.finish({ code: "c", codeVerifier: "v", nonce: "n-1" })).rejects.toBeInstanceOf(
      ClaudeSignInError,
    );
  });

  it("refuses a failed token exchange", async () => {
    const { client } = clientReturning(null, 400);
    await expect(client.finish({ code: "c", codeVerifier: "v", nonce: "n-1" })).rejects.toThrow("invalid_grant");
  });
});
