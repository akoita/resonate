import { normalizeRegistrationScope } from "../modules/assistant_auth/assistant_oauth.service";

describe("normalizeRegistrationScope", () => {
  const reg = (body: Record<string, unknown>) => ({ method: "POST", path: "/reg", body });

  it("drops listener resource scopes an MCP client copies into its registration", () => {
    const req = reg({ client_name: "Claude", scope: "library:read library:write playback taste:read" });
    normalizeRegistrationScope(req);
    expect(req.body).not.toHaveProperty("scope");
    expect(req.body.client_name).toBe("Claude");
  });

  it("keeps the OpenID scopes the server issues", () => {
    const req = reg({ scope: "openid playback offline_access openid" });
    normalizeRegistrationScope(req);
    expect(req.body.scope).toBe("openid offline_access");
  });

  it("leaves other requests and bodies without a scope alone", () => {
    const token = { method: "POST", path: "/token", body: { scope: "playback" } };
    normalizeRegistrationScope(token);
    expect(token.body.scope).toBe("playback");
    const noScope = reg({ client_name: "Codex" });
    normalizeRegistrationScope(noScope);
    expect(noScope.body).toEqual({ client_name: "Codex" });
  });
});
