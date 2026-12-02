import { generateSigningJwks, loadAssistantOAuthConfig } from "../modules/assistant_auth/assistant_oauth.config";

describe("assistant sign-in configuration", () => {
  const jwks = JSON.stringify(generateSigningJwks());
  const cookieKeys = "a".repeat(32) + "," + "b".repeat(40);

  it("derives local defaults and generates keys when none are set", () => {
    const config = loadAssistantOAuthConfig({});
    expect(config).toMatchObject({
      enabled: true,
      ephemeralKeys: true,
      issuer: "http://localhost:3000/oauth",
      resource: "http://localhost:3000/mcp",
      consentUrl: "http://localhost:3001/connect/assistant",
      resourceMetadataUrl: "http://localhost:3000/.well-known/oauth-protected-resource/mcp",
    });
    expect(config.signingJwks.keys[0]).toMatchObject({ kty: "EC", crv: "P-256", alg: "ES256" });
  });

  it("stays off in a deployed environment without keys", () => {
    const config = loadAssistantOAuthConfig({
      RESONATE_ENVIRONMENT_ID: "staging",
      PUBLIC_API_URL: "https://api.example.test",
    });
    expect(config.enabled).toBe(false);
    expect(config.disabledReason).toMatch(/ASSISTANT_OAUTH_SIGNING_JWKS/);
  });

  it("stays off in a deployed environment on plain http", () => {
    const config = loadAssistantOAuthConfig({
      RESONATE_ENVIRONMENT_ID: "staging",
      PUBLIC_API_URL: "http://api.example.test",
      ASSISTANT_OAUTH_SIGNING_JWKS: jwks,
      ASSISTANT_OAUTH_COOKIE_KEYS: cookieKeys,
    });
    expect(config.enabled).toBe(false);
  });

  it("uses the configured keys and URLs", () => {
    const config = loadAssistantOAuthConfig({
      RESONATE_ENVIRONMENT_ID: "staging",
      ASSISTANT_OAUTH_ISSUER: "https://api.example.test/oauth/",
      ASSISTANT_OAUTH_CONSENT_URL: "https://app.example.test/connect/assistant",
      ASSISTANT_OAUTH_SIGNING_JWKS: jwks,
      ASSISTANT_OAUTH_COOKIE_KEYS: cookieKeys,
    });
    expect(config).toMatchObject({
      enabled: true,
      ephemeralKeys: false,
      issuer: "https://api.example.test/oauth",
      resource: "https://api.example.test/mcp",
      consentUrl: "https://app.example.test/connect/assistant",
    });
    expect(config.cookieKeys).toHaveLength(2);
  });

  it("refuses short cookie keys and public-only signing keys", () => {
    expect(
      loadAssistantOAuthConfig({ ASSISTANT_OAUTH_COOKIE_KEYS: "short", ASSISTANT_OAUTH_SIGNING_JWKS: jwks }).enabled,
    ).toBe(false);
    const { d: _d, ...publicKey } = JSON.parse(jwks).keys[0];
    expect(() =>
      loadAssistantOAuthConfig({ ASSISTANT_OAUTH_SIGNING_JWKS: JSON.stringify({ keys: [publicKey] }) }),
    ).toThrow(/private P-256/);
  });

  it("can be turned off", () => {
    expect(loadAssistantOAuthConfig({ ASSISTANT_OAUTH_ENABLED: "false" }).enabled).toBe(false);
  });
});
