/**
 * Assistant sign-in end to end (#2807): an MCP client registers itself, the
 * listener allows it on the consent step, the client swaps the code for tokens
 * with PKCE, calls a scoped tool, refreshes, and loses access the moment the
 * listener disconnects it. Runs the real OAuth server (oidc-provider) against
 * the real database.
 */
import { createHash, randomBytes } from "crypto";
import request from "supertest";
import { INestApplication } from "@nestjs/common";
import { prisma } from "../db/prisma";
import { McpController } from "../modules/mcp/mcp.controller";
import { McpService } from "../modules/mcp/mcp.service";
import { McpStemService } from "../modules/mcp/mcp-stem.service";
import { CatalogService } from "../modules/catalog/catalog.service";
import {
  AssistantAuthController,
  AssistantResourceMetadataController,
} from "../modules/assistant_auth/assistant_auth.controller";
import { AssistantOAuthService } from "../modules/assistant_auth/assistant_oauth.service";
import { MCP_PROTOCOL_VERSION } from "../modules/mcp/mcp.constants";
import { authToken, createControllerTestApp } from "./e2e-helpers";

const TEST_PREFIX = `assistant_oauth_${Date.now()}_`;
const USER_ID = `${TEST_PREFIX}listener`;
const REDIRECT_URI = "http://127.0.0.1:43110/callback";
const RESOURCE = "http://localhost:3000/mcp";

function pkcePair() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

function pathOf(url: string): string {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
}

describe("assistant sign-in (integration)", () => {
  let app: INestApplication;
  const envBefore = { ...process.env };
  const clientIds: string[] = [];

  beforeAll(async () => {
    delete process.env.RESONATE_ENVIRONMENT_ID;
    process.env.PUBLIC_API_URL = "http://localhost:3000";
    process.env.FRONTEND_URL = "http://localhost:3001";
    await prisma.user.create({ data: { id: USER_ID, email: `${TEST_PREFIX}@test.resonate` } });
    await prisma.playlist.create({
      data: { userId: USER_ID, name: `${TEST_PREFIX}Morning`, trackIds: ["t1", "t2"] },
    });
    app = await createControllerTestApp(
      [McpController, AssistantAuthController, AssistantResourceMetadataController],
      [
        McpService,
        AssistantOAuthService,
        { provide: CatalogService, useValue: { searchMcpCatalog: jest.fn() } },
        { provide: McpStemService, useValue: { quote: jest.fn(), download: jest.fn() } },
      ],
    );
  });

  afterAll(async () => {
    await app?.close();
    const connections = await prisma.assistantConnection.findMany({ where: { userId: USER_ID } });
    await prisma.assistantOAuthRecord.deleteMany({
      where: {
        OR: [
          { grantId: { in: connections.map((c) => c.grantId) } },
          { kind: "Grant", id: { in: connections.map((c) => c.grantId) } },
          { kind: "Client", id: { in: clientIds } },
          { accountId: USER_ID },
        ],
      },
    });
    for (const clientId of clientIds) {
      await prisma.assistantOAuthRecord.deleteMany({
        where: { kind: "RegistrationAccessToken", payload: { path: ["clientId"], equals: clientId } },
      });
    }
    await prisma.assistantAuditEvent.deleteMany({ where: { userId: USER_ID } });
    await prisma.assistantAuditEvent.deleteMany({ where: { clientId: { in: clientIds } } });
    await prisma.assistantConnection.deleteMany({ where: { userId: USER_ID } });
    await prisma.playlist.deleteMany({ where: { userId: USER_ID } });
    await prisma.user.deleteMany({ where: { id: USER_ID } });
    process.env = envBefore;
  });

  async function registerClient(name: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post("/oauth/reg")
      .send({
        client_name: name,
        application_type: "native",
        redirect_uris: [REDIRECT_URI],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      })
      .expect(201);
    clientIds.push(res.body.client_id);
    return res.body.client_id;
  }

  /** Runs the browser part of the flow and returns tokens for the given scopes. */
  async function signIn(clientId: string, scope: string) {
    const agent = request.agent(app.getHttpServer());
    const { verifier, challenge } = pkcePair();
    const state = randomBytes(8).toString("hex");

    const authorize = await agent
      .get("/oauth/auth")
      .query({
        client_id: clientId,
        response_type: "code",
        redirect_uri: REDIRECT_URI,
        scope,
        code_challenge: challenge,
        code_challenge_method: "S256",
        resource: RESOURCE,
        state,
      })
      .expect(303);
    // The request starts on the API origin, which checks this browser holds its cookie.
    const entry = await agent.get(pathOf(new URL(authorize.headers.location, "http://localhost:3000").toString())).expect(303);
    const consent = new URL(entry.headers.location);
    expect(`${consent.origin}${consent.pathname}`).toBe("http://localhost:3001/connect/assistant");
    const uid = consent.searchParams.get("uid")!;

    const details = await request(app.getHttpServer())
      .get(`/assistant-auth/interactions/${uid}`)
      .set("Authorization", `Bearer ${authToken(USER_ID)}`)
      .expect(200);

    const allowed = await request(app.getHttpServer())
      .post(`/assistant-auth/interactions/${uid}/allow`)
      .set("Authorization", `Bearer ${authToken(USER_ID)}`)
      .expect(201);

    const finished = await agent.get(pathOf(allowed.body.redirectTo)).expect(303);
    const resumed = await agent.get(pathOf(new URL(finished.headers.location, "http://localhost:3000").toString())).expect(303);
    const callback = new URL(resumed.headers.location);
    expect(`${callback.origin}${callback.pathname}`).toBe(REDIRECT_URI);
    expect(callback.searchParams.get("state")).toBe(state);
    const code = callback.searchParams.get("code")!;

    const token = await request(app.getHttpServer())
      .post("/oauth/token")
      .type("form")
      .send({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
        client_id: clientId,
        code_verifier: verifier,
        resource: RESOURCE,
      })
      .expect(200);
    return { details: details.body, token: token.body as Record<string, string> };
  }

  async function mcpSession(accessToken?: string): Promise<string> {
    const req = request(app.getHttpServer())
      .post("/mcp")
      .set("Accept", "application/json, text/event-stream")
      .set("Content-Type", "application/json");
    if (accessToken) req.set("Authorization", `Bearer ${accessToken}`);
    const res = await req
      .send({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: "test-assistant", version: "1.0.0" },
        },
      })
      .expect(200);
    return res.headers["mcp-session-id"];
  }

  function callTool(sessionId: string, name: string, accessToken?: string) {
    const req = request(app.getHttpServer())
      .post("/mcp")
      .set("Accept", "application/json, text/event-stream")
      .set("Content-Type", "application/json")
      .set("mcp-session-id", sessionId)
      .set("mcp-protocol-version", MCP_PROTOCOL_VERSION);
    if (accessToken) req.set("Authorization", `Bearer ${accessToken}`);
    return req.send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: {} } });
  }

  it("publishes protected resource and authorization server metadata", async () => {
    const resource = await request(app.getHttpServer())
      .get("/.well-known/oauth-protected-resource/mcp")
      .expect(200);
    expect(resource.body).toMatchObject({
      resource: RESOURCE,
      authorization_servers: ["http://localhost:3000/oauth"],
      scopes_supported: ["catalog:read", "library:read", "library:write", "playback", "taste:read"],
    });

    const metadata = await request(app.getHttpServer())
      .get("/.well-known/oauth-authorization-server/oauth")
      .expect(200);
    expect(metadata.body.issuer).toBe("http://localhost:3000/oauth");
    expect(metadata.body.code_challenge_methods_supported).toEqual(["S256"]);
    expect(metadata.body.registration_endpoint).toMatch(/\/oauth\/reg$/);
  });

  it("asks for sign-in when a scoped tool is called without a token", async () => {
    const sessionId = await mcpSession();
    const res = await callTool(sessionId, "library.playlists").expect(401);
    expect(res.headers["www-authenticate"]).toContain(
      'resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/mcp"',
    );
  });

  it("signs in with PKCE, calls a scoped tool, refreshes, and stops at disconnect", async () => {
    const clientId = await registerClient("Test Assistant");
    const { details, token } = await signIn(clientId, "library:read offline_access");

    expect(details.client).toMatchObject({ name: "Test Assistant", redirectHost: "127.0.0.1:43110", verified: false });
    expect(details.scopes.map((s: { scope: string }) => s.scope)).toEqual(["library:read"]);
    expect(token.token_type).toBe("Bearer");
    expect(token.refresh_token).toBeTruthy();
    expect(token.access_token.split(".")).toHaveLength(3);

    const sessionId = await mcpSession(token.access_token);
    const call = await callTool(sessionId, "library.playlists", token.access_token).expect(200);
    expect(call.body.result.structuredContent.items).toEqual([
      expect.objectContaining({ name: `${TEST_PREFIX}Morning`, trackCount: 2 }),
    ]);

    // Refresh tokens rotate: the new one works, the old one is spent.
    const refreshed = await request(app.getHttpServer())
      .post("/oauth/token")
      .type("form")
      .send({ grant_type: "refresh_token", refresh_token: token.refresh_token, client_id: clientId, resource: RESOURCE })
      .expect(200);
    expect(refreshed.body.refresh_token).not.toBe(token.refresh_token);
    await request(app.getHttpServer())
      .post("/oauth/token")
      .type("form")
      .send({ grant_type: "refresh_token", refresh_token: token.refresh_token, client_id: clientId, resource: RESOURCE })
      .expect(400);

    // Reusing a spent refresh token is treated as theft: oidc-provider revokes
    // the whole grant, so the connection is gone and its tokens stop working.
    const listed = await request(app.getHttpServer())
      .get("/assistant-auth/connections")
      .set("Authorization", `Bearer ${authToken(USER_ID)}`)
      .expect(200);
    expect(listed.body.connections.find((c: { clientName: string }) => c.clientName === "Test Assistant")).toBeUndefined();
    await callTool(sessionId, "library.playlists", refreshed.body.access_token).expect(401);

    // Connect again, then Disconnect from Settings.
    const again = await signIn(clientId, "library:read");
    const relisted = await request(app.getHttpServer())
      .get("/assistant-auth/connections")
      .set("Authorization", `Bearer ${authToken(USER_ID)}`)
      .expect(200);
    const live = relisted.body.connections.filter((c: { clientName: string }) => c.clientName === "Test Assistant");
    expect(live).toHaveLength(1);

    const againSession = await mcpSession(again.token.access_token);
    await callTool(againSession, "library.playlists", again.token.access_token).expect(200);

    await request(app.getHttpServer())
      .delete(`/assistant-auth/connections/${live[0].id}`)
      .set("Authorization", `Bearer ${authToken(USER_ID)}`)
      .expect(200);
    await callTool(againSession, "library.playlists", again.token.access_token).expect(401);

    const actions = (
      await prisma.assistantAuditEvent.findMany({ where: { userId: USER_ID, clientId }, orderBy: { createdAt: "asc" } })
    ).map((event) => event.action);
    expect(actions).toEqual(expect.arrayContaining(["granted", "token_issued", "token_refreshed", "revoked"]));
  });

  it("answers 403 when the token lacks the tool's scope", async () => {
    const clientId = await registerClient("Narrow Assistant");
    const { token } = await signIn(clientId, "catalog:read");
    const sessionId = await mcpSession(token.access_token);
    const res = await callTool(sessionId, "library.playlists", token.access_token).expect(403);
    expect(res.headers["www-authenticate"]).toContain('error="insufficient_scope"');
    expect(res.headers["www-authenticate"]).toContain('scope="library:read"');
  });

  it("stops a suspended account's assistant before its token expires", async () => {
    const clientId = await registerClient("Paused Assistant");
    const { token } = await signIn(clientId, "library:read");
    const sessionId = await mcpSession(token.access_token);
    await callTool(sessionId, "library.playlists", token.access_token).expect(200);
    await prisma.user.update({ where: { id: USER_ID }, data: { accountStatus: "suspended" } });
    try {
      await callTool(sessionId, "library.playlists", token.access_token).expect(401);
    } finally {
      await prisma.user.update({ where: { id: USER_ID }, data: { accountStatus: "active" } });
    }
  });

  it("refuses scopes that are not on the free list", async () => {
    const clientId = await registerClient("Greedy Assistant");
    const { details, token } = await signIn(clientId, "library:read payments:write wallet:sign");
    expect(details.scopes.map((s: { scope: string }) => s.scope)).toEqual(["library:read"]);
    expect(token.scope ?? "").not.toMatch(/payments|wallet/);
  });

  it("sends the assistant away with access_denied when the listener cancels", async () => {
    const clientId = await registerClient("Declined Assistant");
    const agent = request.agent(app.getHttpServer());
    const { challenge } = pkcePair();
    const authorize = await agent
      .get("/oauth/auth")
      .query({
        client_id: clientId,
        response_type: "code",
        redirect_uri: REDIRECT_URI,
        scope: "library:read",
        code_challenge: challenge,
        code_challenge_method: "S256",
        resource: RESOURCE,
      })
      .expect(303);
    const entry = await agent.get(pathOf(new URL(authorize.headers.location, "http://localhost:3000").toString())).expect(303);
    const uid = new URL(entry.headers.location).searchParams.get("uid")!;
    const cancelled = await request(app.getHttpServer())
      .post(`/assistant-auth/interactions/${uid}/cancel`)
      .set("Authorization", `Bearer ${authToken(USER_ID)}`)
      .expect(201);
    const resumed = await agent.get(pathOf(cancelled.body.redirectTo)).expect(303);
    expect(new URL(resumed.headers.location).searchParams.get("error")).toBe("access_denied");
    expect(await prisma.assistantConnection.count({ where: { clientId } })).toBe(0);
  });

  it("grants nothing when a listener approves a request someone else started", async () => {
    const clientId = await registerClient("Hijack Assistant");
    const attacker = request.agent(app.getHttpServer());
    const { challenge } = pkcePair();
    const authorize = await attacker
      .get("/oauth/auth")
      .query({
        client_id: clientId,
        response_type: "code",
        redirect_uri: REDIRECT_URI,
        scope: "library:read",
        code_challenge: challenge,
        code_challenge_method: "S256",
        resource: RESOURCE,
      })
      .expect(303);
    const entryPath = pathOf(new URL(authorize.headers.location, "http://localhost:3000").toString());
    const uid = entryPath.split("/").pop()!;

    // The victim, signed in, approves the forwarded request in their own browser.
    const allowed = await request(app.getHttpServer())
      .post(`/assistant-auth/interactions/${uid}/allow`)
      .set("Authorization", `Bearer ${authToken(USER_ID)}`)
      .expect(201);

    // The victim's browser lacks the request's cookie: finishing fails.
    const victim = request.agent(app.getHttpServer());
    await victim.get(pathOf(allowed.body.redirectTo)).expect(400);

    // The attacker's browser has the cookie but not the secret: no code either.
    await attacker.get(`/assistant-auth/consent/${uid}/finish?s=${"x".repeat(43)}`).expect(400);
    const resumed = await attacker.get(`/oauth/auth/${uid}`);
    expect(resumed.headers.location ?? "").not.toContain("code=");
    expect(await prisma.assistantConnection.count({ where: { clientId } })).toBe(0);
  });

  it("refuses a code exchange without the PKCE verifier", async () => {
    const clientId = await registerClient("No PKCE Assistant");
    const res = await request(app.getHttpServer())
      .get("/oauth/auth")
      .query({ client_id: clientId, response_type: "code", redirect_uri: REDIRECT_URI, scope: "library:read" });
    // Without a code_challenge the request never reaches consent.
    expect(res.status).toBe(303);
    expect(new URL(res.headers.location).searchParams.get("error")).toBe("invalid_request");
  });

  it("rejects a forged token", async () => {
    const sessionId = await mcpSession();
    const res = await callTool(sessionId, "library.playlists", "eyJhbGciOiJFUzI1NiJ9.e30.c2ln").expect(401);
    expect(res.headers["www-authenticate"]).toContain('error="invalid_token"');
  });

  it("is reachable only for a signed-in listener on the consent step", async () => {
    await request(app.getHttpServer()).get("/assistant-auth/interactions/abc").expect(401);
    await request(app.getHttpServer()).get("/assistant-auth/connections").expect(401);
    const service = app.get(AssistantOAuthService);
    expect(service.enabled).toBe(true);
  });
});
