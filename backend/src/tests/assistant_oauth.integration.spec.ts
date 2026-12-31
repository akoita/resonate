/**
 * Assistant sign-in end to end (#2807): an MCP client registers itself, the
 * listener allows it on the consent step, the client swaps the code for tokens
 * with PKCE, calls a scoped tool, refreshes, and loses access the moment the
 * listener disconnects it. Runs the real OAuth server (oidc-provider) against
 * the real database.
 */
import { createHash, randomBytes } from "crypto";
import request from "supertest";
import { type INestApplication } from "@nestjs/common";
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
import { MCP_CARD_RESOURCE_URI } from "../modules/mcp/mcp-card";
import { REFRESH_REUSE_WINDOW_SECONDS } from "../modules/assistant_auth/assistant_oauth.adapter";
import { McpListenerToolsService } from "../modules/mcp/mcp-listener-tools.service";
import { FocusSessionsService } from "../modules/mcp/focus_sessions.service";
import { FocusSessionsController } from "../modules/mcp/focus_sessions.controller";
import { LibraryService } from "../modules/library/library.service";
import { PlaylistService } from "../modules/playlist/playlist.service";
import { ArtistFollowService } from "../modules/artist_follows/artist_follow.service";
import { PlaybackIntentsService } from "../modules/sessions/playback_intents.service";
import { EventBus } from "../modules/shared/event_bus";
import { AssistantTasteService } from "../modules/assistant_auth/assistant_taste.service";
import { TasteMemoryService } from "../modules/recommendations/taste_memory.service";
import { DiscoveryJournalService } from "../modules/discovery_journal/discovery_journal.service";
import { authToken, createControllerTestApp } from "./e2e-helpers";
import { AnalyticsConsentService } from "../modules/analytics/analytics_consent.service";
import { AnalyticsInstrumentationService } from "../modules/analytics/analytics_instrumentation.service";
import { ListeningStatsService } from "../modules/listening_stats/listening_stats.service";
import { YearRecapService } from "../modules/listening_stats/year_recap.service";

const TEST_PREFIX = `assistant_oauth_${Date.now()}_`;

/**
 * Retries an assertion until it passes. Confirming a play is handled off the
 * event bus after `confirmCommand` returns, so a fixed sleep races on a busy
 * runner; poll for the outcome instead.
 */
async function eventually<T>(assertion: () => Promise<T>, timeoutMs = 5_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await assertion();
    } catch (error) {
      if (Date.now() >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
}
// The in-chat player's plays go through the web player's analytics calls.
const playStats = {
  recordPlaybackLifecycle: jest.fn(async () => ({ status: "ok" })),
  recordPlaybackCompleted: jest.fn(async () => ({ status: "ok" })),
};
const USER_ID = `${TEST_PREFIX}listener`;
const REDIRECT_URI = "http://127.0.0.1:43110/callback";
const RESOURCE = "http://localhost:3000/mcp";
const ARTIST_ID = `${TEST_PREFIX}artist`;
const RELEASE_ID = `${TEST_PREFIX}release`;
const TRACK_ID = `${TEST_PREFIX}track`;
const SECOND_TRACK_ID = `${TEST_PREFIX}track2`;
const HIDDEN_RELEASE_ID = `${TEST_PREFIX}hidden_release`;
const HIDDEN_TRACK_ID = `${TEST_PREFIX}hidden_track`;
/** The credited artist of RELEASE_ID once a test credits it; ARTIST_ID is the uploading account. */
const CREDITED_ARTIST_ID = `${TEST_PREFIX}credited`;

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
    // A public release with two tracks, and one still processing (not playable).
    await prisma.artist.create({ data: { id: ARTIST_ID, displayName: "Night Signals" } });
    await prisma.release.create({ data: { id: RELEASE_ID, artistId: ARTIST_ID, title: "Northern Lights", status: "ready" } });
    await prisma.track.create({ data: { id: TRACK_ID, releaseId: RELEASE_ID, title: "First Light", position: 1 } });
    await prisma.track.create({ data: { id: SECOND_TRACK_ID, releaseId: RELEASE_ID, title: "Second Light", position: 2 } });
    await prisma.release.create({
      data: { id: HIDDEN_RELEASE_ID, artistId: ARTIST_ID, title: "Unfinished", status: "processing" },
    });
    await prisma.track.create({ data: { id: HIDDEN_TRACK_ID, releaseId: HIDDEN_RELEASE_ID, title: "Draft", position: 1 } });
    app = await createControllerTestApp(
      [McpController, AssistantAuthController, AssistantResourceMetadataController, FocusSessionsController],
      [
        McpService,
        AssistantOAuthService,
        McpListenerToolsService,
        FocusSessionsService,
        LibraryService,
        PlaylistService,
        ArtistFollowService,
        PlaybackIntentsService,
        EventBus,
        AssistantTasteService,
        ListeningStatsService,
        YearRecapService,
        {
          provide: TasteMemoryService,
          useValue: {
            // Labels mixed with things that must never reach an assistant.
            getTasteMemory: jest.fn(async () => ({
              summary: {
                favoredGenres: ["house", TRACK_ID, "deep_techno", "https://x.test", "ambient", "jazz"],
                favoredMoods: ["warm", "2024-11-02T10:00:00Z"],
                favoredArtists: ["Night Signals"],
                favoredEnergyBands: ["medium"],
              },
            })),
          },
        },
        {
          provide: DiscoveryJournalService,
          useValue: { getJournal: jest.fn(async () => ({ headline: { resonantDiscoveriesThisWeek: 2 } })) },
        },
        {
          provide: CatalogService,
          useValue: {
            searchMcpCatalog: jest.fn(),
            getTrackAbout: jest.fn(async (trackId: string, options?: unknown) =>
              trackId === TRACK_ID
                ? {
                    trackId,
                    options,
                    title: { value: "First Light", source: "release" },
                    artists: { value: [{ name: "Night Signals", artistId: ARTIST_ID, role: "primary" }], source: "credits" },
                    release: { value: { id: RELEASE_ID, title: "Northern Lights" }, source: "release" },
                    trackNote: { value: { name: "Night Signals", text: "Written at dawn." }, source: "artist_note" },
                  }
                : null),
            buildMcpReleaseDeeplink: (id: string) => `http://localhost:3001/release/${id}`,
            buildMcpArtistDeeplink: (id: string) => `http://localhost:3001/artist/${id}`,
            buildMcpArtistCreditDeeplink: (name: string) => `http://localhost:3001/catalog/artists/${encodeURIComponent(name)}`,
            buildMcpPlaylistDeeplink: (id: string) => `http://localhost:3001/playlist/${id}`,
            buildMcpResonanceDeeplink: (year: number) => `http://localhost:3001/resonance?year=${year}`,
            buildMcpStoredArtworkUrl: (release: { id: string; artworkMimeType: string | null }) =>
              release.artworkMimeType ? `http://localhost:3000/catalog/releases/${release.id}/artwork` : null,
            mcpApiOrigin: () => "http://localhost:3000",
          },
        },
        { provide: McpStemService, useValue: { quote: jest.fn(), download: jest.fn() } },
        { provide: AnalyticsConsentService, useValue: { isProductAnalyticsAllowed: jest.fn(async () => true) } },
        { provide: AnalyticsInstrumentationService, useValue: playStats },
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
    await prisma.listenerTasteMemorySettings.deleteMany({ where: { userId: USER_ID } });
    await prisma.agentSignal.deleteMany({ where: { userId: USER_ID } });
    await prisma.assistantAuditEvent.deleteMany({ where: { userId: USER_ID } });
    await prisma.assistantFocusSession.deleteMany({ where: { userId: USER_ID } });
    await prisma.assistantPlayCheck.deleteMany({ where: { userId: USER_ID } });
    await prisma.assistantAuditEvent.deleteMany({ where: { clientId: { in: clientIds } } });
    await prisma.assistantConnection.deleteMany({ where: { userId: USER_ID } });
    await prisma.playlist.deleteMany({ where: { userId: USER_ID } });
    await prisma.libraryTrack.deleteMany({ where: { userId: USER_ID } });
    await prisma.artistFollow.deleteMany({ where: { artistId: ARTIST_ID } });
    await prisma.assistantToolCallCount.deleteMany({
      where: { clientId: { in: [...clientIds, "public"] }, tool: { in: ["track.about", "catalog.card"] } },
    });
    await prisma.assistantToolCallCount.deleteMany({ where: { clientId: { in: clientIds } } });
    await prisma.track.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
    await prisma.release.deleteMany({ where: { id: { startsWith: TEST_PREFIX } } });
    await prisma.artist.deleteMany({ where: { id: { in: [ARTIST_ID, CREDITED_ARTIST_ID] } } });
    await prisma.user.deleteMany({ where: { id: { in: [USER_ID, OTHER_USER_ID] } } });
    process.env = envBefore;
  });

  const OTHER_USER_ID = `${TEST_PREFIX}other`;
  async function otherUser() {
    return prisma.user.upsert({
      where: { id: OTHER_USER_ID },
      create: { id: OTHER_USER_ID, email: `${TEST_PREFIX}other@test.resonate` },
      update: {},
    });
  }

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
    return { details: details.body, token: token.body as Record<string, string>, code, verifier };
  }

  /** Moves every spent refresh token of the test listener this many seconds into the past. */
  async function ageSpentRefreshTokens(seconds: number): Promise<void> {
    const spent = await prisma.assistantOAuthRecord.findMany({
      where: { kind: "RefreshToken", accountId: USER_ID, consumedAt: { not: null } },
      select: { id: true, consumedAt: true },
    });
    for (const row of spent) {
      await prisma.assistantOAuthRecord.update({
        where: { kind_id: { kind: "RefreshToken", id: row.id } },
        data: { consumedAt: new Date(row.consumedAt!.getTime() - seconds * 1000) },
      });
    }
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

  function callTool(sessionId: string, name: string, accessToken?: string, args: Record<string, unknown> = {}) {
    const req = request(app.getHttpServer())
      .post("/mcp")
      .set("Accept", "application/json, text/event-stream")
      .set("Content-Type", "application/json")
      .set("mcp-session-id", sessionId)
      .set("mcp-protocol-version", MCP_PROTOCOL_VERSION);
    if (accessToken) req.set("Authorization", `Bearer ${accessToken}`);
    return req.send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } });
  }

  it("publishes protected resource and authorization server metadata", async () => {
    const resource = await request(app.getHttpServer())
      .get("/.well-known/oauth-protected-resource/mcp")
      .expect(200);
    expect(resource.body).toMatchObject({
      resource: RESOURCE,
      authorization_servers: ["http://localhost:3000/oauth"],
      scopes_supported: ["catalog:read", "library:read", "library:write", "playback", "taste:read", "listening:read"],
    });

    const metadata = await request(app.getHttpServer())
      .get("/.well-known/oauth-authorization-server/oauth")
      .expect(200);
    expect(metadata.body.issuer).toBe("http://localhost:3000/oauth");
    expect(metadata.body.code_challenge_methods_supported).toEqual(["S256"]);
    expect(metadata.body.registration_endpoint).toMatch(/\/oauth\/reg$/);
  });

  it("registers a client that copies the resource scopes into its registration, as Claude does", async () => {
    const res = await request(app.getHttpServer())
      .post("/oauth/reg")
      .send({
        client_name: "Scope Copying Assistant",
        redirect_uris: [REDIRECT_URI],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        scope: "library:read library:write playback taste:read listening:read",
      })
      .expect(201);
    clientIds.push(res.body.client_id);
    expect(res.body.client_id).toEqual(expect.any(String));
  });

  it("asks for sign-in when a scoped tool is called without a token", async () => {
    const sessionId = await mcpSession();
    const res = await callTool(sessionId, "library.playlists").expect(401);
    expect(res.headers["www-authenticate"]).toContain(
      'resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/mcp"',
    );
    // The listed spelling is checked the same way.
    const listed = await callTool(sessionId, "library_playlists").expect(401);
    expect(listed.headers["www-authenticate"]).toContain('scope="library:read"');
  });

  it("signs in a ChatGPT-shaped client: confidential registration, OpenID scopes, slash-ended resource, iss on return", async () => {
    // ChatGPT registers once per connection with its fixed redirect, may ask
    // for a client secret, requests the advertised OpenID scopes, and may send
    // the address the person typed (with a trailing slash) as the resource.
    const CHATGPT_REDIRECT = "https://chatgpt.com/connector_platform_oauth_redirect";
    const reg = await request(app.getHttpServer())
      .post("/oauth/reg")
      .send({
        client_name: "ChatGPT",
        redirect_uris: [CHATGPT_REDIRECT],
        token_endpoint_auth_method: "client_secret_post",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        scope: "openid offline_access catalog:read library:read library:write playback taste:read listening:read",
      })
      .expect(201);
    clientIds.push(reg.body.client_id);
    expect(reg.body.client_secret).toEqual(expect.any(String));

    const agent = request.agent(app.getHttpServer());
    const { verifier, challenge } = pkcePair();
    const authorize = await agent
      .get("/oauth/auth")
      .query({
        client_id: reg.body.client_id,
        response_type: "code",
        redirect_uri: CHATGPT_REDIRECT,
        scope: "openid offline_access",
        code_challenge: challenge,
        code_challenge_method: "S256",
        resource: `${RESOURCE}/`,
        state: "chatgpt-state",
      })
      .expect(303);
    const entry = await agent.get(pathOf(new URL(authorize.headers.location, "http://localhost:3000").toString())).expect(303);
    const uid = new URL(entry.headers.location).searchParams.get("uid")!;
    const details = await request(app.getHttpServer())
      .get(`/assistant-auth/interactions/${uid}`)
      .set("Authorization", `Bearer ${authToken(USER_ID)}`)
      .expect(200);
    expect(details.body.client).toMatchObject({ name: "ChatGPT", redirectHost: "chatgpt.com" });
    // Naming no listener scope asks for the whole free set, listed in full.
    expect(details.body.scopes.map((s: { scope: string }) => s.scope)).toContain("library:read");

    const allowed = await request(app.getHttpServer())
      .post(`/assistant-auth/interactions/${uid}/allow`)
      .set("Authorization", `Bearer ${authToken(USER_ID)}`)
      .expect(201);
    const finished = await agent.get(pathOf(allowed.body.redirectTo)).expect(303);
    const resumed = await agent.get(pathOf(new URL(finished.headers.location, "http://localhost:3000").toString())).expect(303);
    const callback = new URL(resumed.headers.location);
    expect(`${callback.origin}${callback.pathname}`).toBe(CHATGPT_REDIRECT);
    // RFC 9207: ChatGPT rejects a response whose iss differs from the issuer.
    expect(callback.searchParams.get("iss")).toBe("http://localhost:3000/oauth");

    const token = await request(app.getHttpServer())
      .post("/oauth/token")
      .type("form")
      .send({
        grant_type: "authorization_code",
        code: callback.searchParams.get("code"),
        redirect_uri: CHATGPT_REDIRECT,
        client_id: reg.body.client_id,
        client_secret: reg.body.client_secret,
        code_verifier: verifier,
        resource: `${RESOURCE}/`,
      })
      .expect(200);
    expect(token.body.refresh_token).toBeTruthy();

    const sessionId = await mcpSession(token.body.access_token);
    const call = await callTool(sessionId, "library_playlists", token.body.access_token).expect(200);
    expect(call.body.result.isError).toBeFalsy();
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
    // Past the reuse window (#3170), presenting the spent token is refused.
    await ageSpentRefreshTokens(REFRESH_REUSE_WINDOW_SECONDS + 1);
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

  describe("refresh reuse window (#3170)", () => {
    const refresh = (clientId: string, refreshToken: string) =>
      request(app.getHttpServer())
        .post("/oauth/token")
        .type("form")
        .send({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId, resource: RESOURCE });
    const connected = async (clientName: string) => {
      const listed = await request(app.getHttpServer())
        .get("/assistant-auth/connections")
        .set("Authorization", `Bearer ${authToken(USER_ID)}`)
        .expect(200);
      return listed.body.connections.some((c: { clientName: string }) => c.clientName === clientName);
    };

    it("keeps the connection when an assistant refreshes from several requests at once", async () => {
      const clientId = await registerClient("Parallel Assistant");
      const { token } = await signIn(clientId, "library:read offline_access");
      const results = await Promise.all([1, 2, 3].map(() => refresh(clientId, token.refresh_token)));
      expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
      expect(await connected("Parallel Assistant")).toBe(true);
      // One chain, not three: every answer carries the same new refresh token,
      // whichever answer the assistant keeps.
      const successors = new Set(results.map((r) => r.body.refresh_token));
      expect(successors.size).toBe(1);
      expect(successors.has(token.refresh_token)).toBe(false);
      for (const result of results) {
        const sessionId = await mcpSession(result.body.access_token);
        await callTool(sessionId, "library.playlists", result.body.access_token).expect(200);
      }
      // One more, a moment later and still inside the window: the same successor again.
      const later = await refresh(clientId, token.refresh_token).expect(200);
      expect(successors.has(later.body.refresh_token)).toBe(true);
      // The grant holds one live refresh token.
      const live = await prisma.assistantOAuthRecord.count({
        where: { kind: "RefreshToken", accountId: USER_ID, consumedAt: null, payload: { path: ["clientId"], equals: clientId } },
      });
      expect(live).toBe(1);
      // The shared successor refreshes normally.
      await refresh(clientId, later.body.refresh_token).expect(200);
      expect(await connected("Parallel Assistant")).toBe(true);
    });

    it("still catches a copied token replayed inside the window, at the next refresh", async () => {
      const clientId = await registerClient("Copied Assistant");
      const { token } = await signIn(clientId, "library:read offline_access");
      // The assistant refreshes; a thief replays the same token seconds later.
      const assistant = await refresh(clientId, token.refresh_token).expect(200);
      const thief = await refresh(clientId, token.refresh_token).expect(200);
      // The thief gets no chain of its own: only the assistant's successor.
      expect(thief.body.refresh_token).toBe(assistant.body.refresh_token);
      // Later the assistant refreshes with that successor, as usual.
      const next = await refresh(clientId, assistant.body.refresh_token).expect(200);
      expect(next.body.refresh_token).not.toBe(assistant.body.refresh_token);
      // The thief uses its copy after the window: that is reuse, and it ends everything.
      await ageSpentRefreshTokens(REFRESH_REUSE_WINDOW_SECONDS + 1);
      await refresh(clientId, thief.body.refresh_token).expect(400);
      expect(await connected("Copied Assistant")).toBe(false);
      await refresh(clientId, next.body.refresh_token).expect(400);
      const sessionId = await mcpSession();
      await callTool(sessionId, "library.playlists", thief.body.access_token).expect(401);
    });

    it("ends the connection when the thief uses the shared token first", async () => {
      const clientId = await registerClient("Raced Assistant");
      const { token } = await signIn(clientId, "library:read offline_access");
      const assistant = await refresh(clientId, token.refresh_token).expect(200);
      const thief = await refresh(clientId, token.refresh_token).expect(200);
      await refresh(clientId, thief.body.refresh_token).expect(200);
      await ageSpentRefreshTokens(REFRESH_REUSE_WINDOW_SECONDS + 1);
      // The assistant's own next refresh is now the reuse, so the person is asked to connect again.
      await refresh(clientId, assistant.body.refresh_token).expect(400);
      expect(await connected("Raced Assistant")).toBe(false);
    });

    it("ends the connection when a spent refresh token comes back after the window", async () => {
      const clientId = await registerClient("Late Assistant");
      const { token } = await signIn(clientId, "library:read offline_access");
      const first = await refresh(clientId, token.refresh_token).expect(200);
      await ageSpentRefreshTokens(REFRESH_REUSE_WINDOW_SECONDS + 1);
      const late = await refresh(clientId, token.refresh_token).expect(400);
      expect(late.body.error).toBe("invalid_grant");
      expect(await connected("Late Assistant")).toBe(false);
      // The tokens the real client got from that refresh die with the grant.
      await refresh(clientId, first.body.refresh_token).expect(400);
      const sessionId = await mcpSession();
      await callTool(sessionId, "library.playlists", first.body.access_token).expect(401);
    });

    it("does not let repeated use move the window", async () => {
      const clientId = await registerClient("Replaying Assistant");
      const { token } = await signIn(clientId, "library:read offline_access");
      await refresh(clientId, token.refresh_token).expect(200);
      // 20 s after the first use: still accepted, and that use must not restart the clock.
      await ageSpentRefreshTokens(20);
      await refresh(clientId, token.refresh_token).expect(200);
      const spent = await prisma.assistantOAuthRecord.findMany({
        where: { kind: "RefreshToken", accountId: USER_ID, consumedAt: { not: null } },
        select: { consumedAt: true },
      });
      const oldest = Math.min(...spent.map((row) => row.consumedAt!.getTime()));
      expect(Date.now() - oldest).toBeGreaterThanOrEqual(20_000);
      // 20 s more: 40 s after the first use, so it is reuse again.
      await ageSpentRefreshTokens(20);
      await refresh(clientId, token.refresh_token).expect(400);
      expect(await connected("Replaying Assistant")).toBe(false);
    });

    it("leaves an authorization code single use", async () => {
      const clientId = await registerClient("Code Assistant");
      const { code, verifier } = await signIn(clientId, "library:read offline_access");
      const again = await request(app.getHttpServer())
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
        .expect(400);
      expect(again.body.error).toBe("invalid_grant");
      expect(await connected("Code Assistant")).toBe(false);
    });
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

  describe("listener tools (#2808)", () => {
    function result(res: { body: { result: { structuredContent: Record<string, any>; isError?: boolean } } }) {
      return res.body.result;
    }

    it("answers About this track without sign-in, and never with the listener's pick note", async () => {
      const sessionId = await mcpSession();
      const res = await callTool(sessionId, "track.about", undefined, { trackId: TRACK_ID }).expect(200);
      const out = result(res);
      expect(out.isError).toBeFalsy();
      expect(out.structuredContent.summary).toBe("First Light by Night Signals. The artist wrote a note about it.");
      expect(out.structuredContent.about.options).toBeUndefined();
      expect(out.structuredContent.deeplink).toBe(`http://localhost:3001/release/${RELEASE_ID}`);
      // The artist's own choices for agents, with their safe defaults (#2826).
      expect(out.structuredContent.artistChoices).toEqual({
        focusSessions: "allowed",
        licensing: "ask",
        aiUse: "never",
        source: "artist_settings",
      });

      const missing = await callTool(sessionId, "track.about", undefined, { trackId: "nope" }).expect(200);
      expect(result(missing)).toMatchObject({ isError: true, structuredContent: { code: "RESOURCE_NOT_FOUND" } });
    });

    it("saves, follows, builds a playlist and asks the open player to play, then counts calls without content", async () => {
      const clientId = await registerClient("Listener Assistant");
      const { token } = await signIn(clientId, "library:read library:write playback");
      const sessionId = await mcpSession(token.access_token);
      const call = (name: string, args: Record<string, unknown>) =>
        callTool(sessionId, name, token.access_token, args).expect(200).then(result);

      const saved = await call("library.save_track", { trackId: TRACK_ID });
      expect(saved.structuredContent.summary).toBe('Saved "First Light" by Night Signals to your library.');
      const row = await prisma.libraryTrack.findUnique({
        where: { userId_catalogTrackId: { userId: USER_ID, catalogTrackId: TRACK_ID } },
      });
      expect(row).toMatchObject({ source: "remote", title: "First Light", album: "Northern Lights" });
      expect(row?.remoteUrl).toBe(`/catalog/releases/${RELEASE_ID}/tracks/${TRACK_ID}/stream`);

      const followed = await call("artist.follow", { artistId: ARTIST_ID });
      expect(followed.structuredContent).toMatchObject({ following: true, summary: "You now follow Night Signals." });
      expect(await prisma.artistFollow.count({ where: { userId: USER_ID, artistId: ARTIST_ID } })).toBe(1);

      const created = await call("playlist.create", { name: "Dawn", trackIds: [TRACK_ID] });
      expect(created.structuredContent.summary).toBe('Created the playlist "Dawn" with 1 track.');
      const playlistId = created.structuredContent.playlist.id;

      const added = await call("playlist.add_tracks", { playlistId, trackIds: [TRACK_ID, SECOND_TRACK_ID] });
      expect(added.structuredContent.summary).toBe("Added 1 track to your playlist. 1 track was already in it.");
      expect((await prisma.playlist.findUnique({ where: { id: playlistId } }))?.trackIds).toEqual([TRACK_ID, SECOND_TRACK_ID]);

      // A track that is not public changes nothing.
      const refused = await call("playlist.add_tracks", { playlistId, trackIds: [HIDDEN_TRACK_ID] });
      expect(refused).toMatchObject({
        isError: true,
        structuredContent: { code: "RESOURCE_UNAVAILABLE", context: { unavailableTrackIds: [HIDDEN_TRACK_ID] } },
      });

      // Someone else's playlist reads as missing.
      const other = await prisma.playlist.create({ data: { userId: (await otherUser()).id, name: "Not yours", trackIds: [] } });
      const foreign = await call("playlist.add_tracks", { playlistId: other.id, trackIds: [TRACK_ID] });
      expect(foreign).toMatchObject({ isError: true, structuredContent: { code: "RESOURCE_NOT_FOUND" } });

      // No Resonate player open: nothing plays.
      const intents = app.get(PlaybackIntentsService);
      const idle = await call("playback.play", { trackIds: [TRACK_ID] });
      expect(idle).toMatchObject({ isError: true, structuredContent: { code: "NO_ACTIVE_DEVICE" } });
      expect(idle.structuredContent.message).toContain("No active device");

      // With the web player open, the listener is asked to confirm, and the play carries the agent markers.
      intents.registerDevice(USER_ID, { deviceId: "web-player-test", label: "Web player" });
      const play = await call("playback.play", { trackIds: [TRACK_ID, SECOND_TRACK_ID] });
      expect(play.structuredContent).toMatchObject({ outcome: "confirmation_required", requiresConfirmation: true, trackCount: 2 });
      const command = intents.status(USER_ID, play.structuredContent.commandId);
      expect(command).toMatchObject({ initiator: "external_agent", agentOriginated: true, trackIds: [TRACK_ID, SECOND_TRACK_ID] });
      // Held out of payouts until the listener confirms it on their device (#2812).
      expect(await prisma.assistantPlayCheck.findUnique({ where: { commandId: play.structuredContent.commandId } }))
        .toMatchObject({ userId: USER_ID, clientId, trackCount: 2, status: "pending" });
      await intents.confirmCommand(USER_ID, { commandId: play.structuredContent.commandId, outcome: "playing" });
      await eventually(async () => {
        expect(await prisma.assistantPlayCheck.findUnique({ where: { commandId: play.structuredContent.commandId } }))
          .toMatchObject({ status: "passed", reason: "listener_confirmed_on_device" });
      });

      // A whole release plays in release order, and the player names the assistant asking.
      const release = await call("playback.play", { releaseId: RELEASE_ID });
      expect(release.structuredContent).toMatchObject({ outcome: "confirmation_required", trackCount: 2 });
      expect(intents.status(USER_ID, release.structuredContent.commandId)).toMatchObject({
        trackIds: [TRACK_ID, SECOND_TRACK_ID],
        requesterName: "Listener Assistant",
      });
      const both = await call("playback.play", { releaseId: RELEASE_ID, trackIds: [TRACK_ID] });
      expect(both).toMatchObject({ isError: true, structuredContent: { code: "INVALID_REQUEST" } });

      // The listener can choose the player: the assistant lists them and names one.
      intents.registerDevice(USER_ID, { deviceId: "phone-test", label: "Safari on iPhone" });
      const devices = await call("playback.devices", {});
      expect(devices.structuredContent.devices.map((d: { deviceId: string; label: string }) => [d.deviceId, d.label]))
        .toEqual([["web-player-test", "Web player"], ["phone-test", "Safari on iPhone"]]);
      const onPhone = await call("playback.play", { trackIds: [TRACK_ID], deviceId: "phone-test" });
      expect(intents.status(USER_ID, onPhone.structuredContent.commandId)).toMatchObject({ deviceId: "phone-test" });
      const gone = await call("playback.play", { trackIds: [TRACK_ID], deviceId: "closed-tab" });
      expect(gone).toMatchObject({ isError: true, structuredContent: { code: "NO_ACTIVE_DEVICE" } });
      expect(gone.structuredContent.message).toContain("playback.devices");
      // Close it again: later tests expect only the web player this test opened.
      intents.registerDevice(USER_ID, { deviceId: "phone-test", label: "Safari on iPhone", active: false });

      // The in-chat player: the card loads the public tracks and plays them itself.
      const loaded = await call("player.load", { releaseId: RELEASE_ID });
      expect(loaded.structuredContent.tracks.map((t: { trackId: string }) => t.trackId)).toEqual([TRACK_ID, SECOND_TRACK_ID]);
      expect(loaded.structuredContent.tracks[0].streamUrl).toMatch(
        new RegExp(`/catalog/releases/${RELEASE_ID}/tracks/${TRACK_ID}/stream$`),
      );
      const hidden = await call("player.load", { trackIds: [HIDDEN_TRACK_ID] });
      expect(hidden).toMatchObject({ isError: true, structuredContent: { code: "RESOURCE_UNAVAILABLE" } });
      const reported = await call("player.report", { trackId: TRACK_ID, action: "started", positionMs: 0 });
      expect(reported.structuredContent).toMatchObject({ recorded: true });
      // Recorded as the web player records plays, tagged as the card and started by the listener.
      expect(playStats.recordPlaybackLifecycle).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "started",
          trackId: TRACK_ID,
          releaseId: RELEASE_ID,
          source: "assistant_card",
          initiator: "listener",
          agentOriginated: false,
          actorUserId: USER_ID,
        }),
      );

      const day = new Date();
      day.setUTCHours(0, 0, 0, 0);
      const counts = await prisma.assistantToolCallCount.findMany({ where: { clientId, day }, orderBy: { tool: "asc" } });
      expect(counts.map((c) => [c.tool, c.calls, c.errors])).toEqual([
        ["artist.follow", 1, 0],
        ["library.save_track", 1, 0],
        ["playback.devices", 1, 0],
        ["playback.play", 6, 3],
        ["player.load", 2, 1],
        ["player.report", 1, 0],
        ["playlist.add_tracks", 3, 2],
        ["playlist.create", 1, 0],
      ]);
      await prisma.playlist.delete({ where: { id: other.id } });
    });

    it("refuses a write tool when the token only reads the library", async () => {
      const clientId = await registerClient("Read Only Assistant");
      const { token } = await signIn(clientId, "library:read");
      const sessionId = await mcpSession(token.access_token);
      const res = await callTool(sessionId, "library.save_track", token.access_token, { trackId: TRACK_ID }).expect(403);
      expect(res.headers["www-authenticate"]).toContain('scope="library:write"');
      const play = await callTool(sessionId, "playback.play", token.access_token, { trackIds: [TRACK_ID] }).expect(403);
      expect(play.headers["www-authenticate"]).toContain('scope="playback"');
      // Refusals are counted per assistant, with no listener (#2824).
      const day = new Date();
      day.setUTCHours(0, 0, 0, 0);
      const counts = await prisma.assistantToolCallCount.findMany({ where: { clientId, day }, orderBy: { tool: "asc" } });
      expect(counts.map((c) => [c.tool, c.calls, c.refused])).toEqual([
        ["library.save_track", 0, 1],
        ["playback.play", 0, 1],
      ]);
    });
  });

  describe("Resonate card (#2809)", () => {
    function rpc(sessionId: string, method: string, params: Record<string, unknown>) {
      return request(app.getHttpServer())
        .post("/mcp")
        .set("Accept", "application/json, text/event-stream")
        .set("Content-Type", "application/json")
        .set("mcp-session-id", sessionId)
        .set("mcp-protocol-version", MCP_PROTOCOL_VERSION)
        .send({ jsonrpc: "2.0", id: 3, method, params })
        .expect(200);
    }

    it("links the card tool to its MCP Apps resource and serves the card with a strict CSP", async () => {
      const sessionId = await mcpSession();
      const tools = await rpc(sessionId, "tools/list", {});
      const card = tools.body.result.tools.find((tool: { name: string }) => tool.name === "catalog_card");
      expect(card._meta).toEqual({ ui: { resourceUri: MCP_CARD_RESOURCE_URI }, "ui/resourceUri": MCP_CARD_RESOURCE_URI });
      // The address changes with the card's content, so assistants never show a stale copy.
      expect(MCP_CARD_RESOURCE_URI).toMatch(/^ui:\/\/resonate\/card-[0-9a-f]{12}\.html$/);

      const read = await rpc(sessionId, "resources/read", { uri: MCP_CARD_RESOURCE_URI });
      const [content] = read.body.result.contents;
      expect(content.mimeType).toBe("text/html;profile=mcp-app");
      expect(content.text).toContain("Support this artist");
      expect(content._meta.ui.csp).toEqual({ resourceDomains: ["http://localhost:3000"] });

      // An assistant that listed the tools before a release asks for the
      // address it was given then: it gets today's card, not an error.
      const earlier = await rpc(sessionId, "resources/read", { uri: "ui://resonate/card-000000000000.html" });
      expect(earlier.body.error).toBeUndefined();
      expect(earlier.body.result.contents[0]).toMatchObject({
        uri: "ui://resonate/card-000000000000.html",
        mimeType: "text/html;profile=mcp-app",
      });
      expect(earlier.body.result.contents[0].text).toBe(content.text);
      expect(earlier.body.result.contents[0]._meta.ui.csp).toEqual({ resourceDomains: ["http://localhost:3000"] });
      // Only the current address is listed, and nothing else on the server answers by pattern.
      const listed = await rpc(sessionId, "resources/list", {});
      const cards = listed.body.result.resources.filter((r: { uri: string }) => r.uri.startsWith("ui://resonate/card-"));
      expect(cards.map((r: { uri: string }) => r.uri)).toEqual([MCP_CARD_RESOURCE_URI]);
      const other = await rpc(sessionId, "resources/read", { uri: "ui://resonate/other.html" });
      expect(other.body.error).toBeDefined();
    });

    it("returns a track card and a release card, with plain text for other hosts", async () => {
      await prisma.release.update({ where: { id: RELEASE_ID }, data: { artworkMimeType: "image/png" } });
      const sessionId = await mcpSession();
      const trackRes = await callTool(sessionId, "catalog.card", undefined, { trackId: TRACK_ID }).expect(200);
      const track = trackRes.body.result;
      expect(track.isError).toBeFalsy();
      expect(track.structuredContent).toMatchObject({
        kind: "track",
        title: "First Light",
        subtitle: "Northern Lights",
        // No credit on the release: the name links to its catalog page, never the uploading account's profile.
        artist: { name: "Night Signals", url: "http://localhost:3001/catalog/artists/Night%20Signals" },
        artworkUrl: `http://localhost:3000/catalog/releases/${RELEASE_ID}/artwork`,
        playTrackIds: [TRACK_ID],
        saveTrackId: TRACK_ID,
        aiDisclosure: "UNDECLARED",
      });
      expect(track.content[0].text).toContain(`Open in Resonate: http://localhost:3001/release/${RELEASE_ID}`);

      const releaseRes = await callTool(sessionId, "catalog.card", undefined, { releaseId: RELEASE_ID }).expect(200);
      expect(releaseRes.body.result.structuredContent).toMatchObject({
        kind: "release",
        subtitle: "2 tracks",
        playTrackIds: [TRACK_ID, SECOND_TRACK_ID],
        saveTrackId: null,
      });

      const hidden = await callTool(sessionId, "catalog.card", undefined, { trackId: HIDDEN_TRACK_ID }).expect(200);
      expect(hidden.body.result).toMatchObject({ isError: true, structuredContent: { code: "RESOURCE_NOT_FOUND" } });
      const both = await callTool(sessionId, "catalog.card", undefined, { trackId: TRACK_ID, releaseId: RELEASE_ID }).expect(200);
      expect(both.body.result).toMatchObject({ isError: true, structuredContent: { code: "INVALID_REQUEST" } });
    });
  });

  describe("credited artist and playlists in the assistant", () => {
    function result(res: { body: { result: { structuredContent: Record<string, any>; isError?: boolean; content: Array<{ text: string }> } } }) {
      return res.body.result;
    }

    beforeAll(async () => {
      // The uploading account is "Night Signals"; the release is BY "Booba".
      await prisma.artist.create({ data: { id: CREDITED_ARTIST_ID, displayName: "Booba" } });
      await prisma.releaseArtistCredit.create({
        data: { releaseId: RELEASE_ID, artistId: CREDITED_ARTIST_ID, role: "main", displayName: "Booba", identityStatus: "selected" },
      });
    });

    afterAll(async () => {
      await prisma.releaseArtistCredit.deleteMany({ where: { releaseId: RELEASE_ID } });
    });

    it("names and links the credited artist on cards, the in-chat player and tool output", async () => {
      const clientId = await registerClient("Credit Assistant");
      const { token } = await signIn(clientId, "library:read library:write playback");
      const sessionId = await mcpSession(token.access_token);
      const call = (name: string, args: Record<string, unknown>) =>
        callTool(sessionId, name, token.access_token, args).expect(200).then(result);
      const booba = { name: "Booba", url: `http://localhost:3001/artist/${CREDITED_ARTIST_ID}` };

      const trackCard = await call("catalog.card", { trackId: TRACK_ID });
      expect(trackCard.structuredContent).toMatchObject({ summary: "First Light by Booba, from Northern Lights.", artist: booba });
      const releaseCard = await call("catalog.card", { releaseId: RELEASE_ID });
      expect(releaseCard.structuredContent).toMatchObject({ artist: booba });
      expect(releaseCard.structuredContent.summary).toMatch(/^Northern Lights by Booba,/);

      const loaded = await call("player.load", { trackIds: [TRACK_ID] });
      expect(loaded.structuredContent.tracks[0]).toMatchObject({ artist: "Booba", artistId: CREDITED_ARTIST_ID });

      const saved = await call("library.save_track", { trackId: TRACK_ID });
      expect(saved.structuredContent.summary).toBe('Saved "First Light" by Booba to your library.');
      expect(saved.structuredContent.track.artist).toBe("Booba");
      expect(JSON.stringify([trackCard, releaseCard, loaded, saved])).not.toContain(`/artist/${ARTIST_ID}`);
    });

    it("plays playlist entries stored as library rows, and names what it cannot play", async () => {
      const clientId = await registerClient("Library Playlist Assistant");
      const { token } = await signIn(clientId, "library:read playback");
      const sessionId = await mcpSession(token.access_token);
      const call = (name: string, args: Record<string, unknown>) =>
        callTool(sessionId, name, token.access_token, args).expect(200).then(result);
      // The web app stores a track saved to the library by its library row; a device file by its client key.
      await prisma.libraryTrack.deleteMany({ where: { userId: USER_ID, catalogTrackId: SECOND_TRACK_ID } });
      const saved = await prisma.libraryTrack.create({
        data: { userId: USER_ID, source: "remote", title: "Second Light", catalogTrackId: SECOND_TRACK_ID },
      });
      const file = await prisma.libraryTrack.create({
        data: { userId: USER_ID, source: "local", title: "Demo on my laptop", clientKey: `local_${Date.now()}` },
      });
      const playlist = await prisma.playlist.create({
        data: { userId: USER_ID, name: "Mixed", trackIds: [saved.id, TRACK_ID, file.clientKey!, HIDDEN_TRACK_ID] },
      });
      try {
        const card = await call("playlist.card", { playlistId: playlist.id });
        expect(card.structuredContent).toMatchObject({
          playTrackIds: [SECOND_TRACK_ID, TRACK_ID],
          unavailableCount: 1,
          localCount: 1,
        });
        expect(card.structuredContent.skipped).toEqual([
          { title: "Draft", reason: "not_public" },
          { title: "Demo on my laptop", reason: "device_only" },
        ]);
        expect(card.content[0].text).toContain("Not in the chat: Demo on my laptop (a file only on your device");
        const loaded = await call("player.load", { playlistId: playlist.id });
        expect(loaded.structuredContent.tracks.map((t: { trackId: string }) => t.trackId)).toEqual([SECOND_TRACK_ID, TRACK_ID]);
      } finally {
        await prisma.playlist.delete({ where: { id: playlist.id } });
        await prisma.libraryTrack.deleteMany({ where: { id: { in: [saved.id, file.id] } } });
      }
    });

    it("loops, queues for the chat card and shows what another player plays", async () => {
      const clientId = await registerClient("Queue Assistant");
      const { token } = await signIn(clientId, "library:read playback");
      const sessionId = await mcpSession(token.access_token);
      const call = (name: string, args: Record<string, unknown>) =>
        callTool(sessionId, name, token.access_token, args).expect(200).then(result);

      // A card can carry a loop over part of one track, but not of a release.
      const looped = await call("catalog.card", { trackId: TRACK_ID, loopStartSec: 65, loopEndSec: 90 });
      expect(looped.structuredContent.loop).toEqual({ repeat: "one", startSec: 65, endSec: 90 });
      expect(looped.structuredContent.summary).toBe("First Light by Booba, from Northern Lights, looping 1:05 to 1:30.");
      const releaseLoop = await call("catalog.card", { releaseId: RELEASE_ID, loopStartSec: 1, loopEndSec: 2 });
      expect(releaseLoop).toMatchObject({ isError: true, structuredContent: { code: "INVALID_REQUEST" } });
      const repeatAll = await call("catalog.card", { releaseId: RELEASE_ID, repeat: "all" });
      expect(repeatAll.structuredContent.loop).toEqual({ repeat: "all", startSec: null, endSec: null });

      // The chat queue: added by the assistant, taken once by the playing card, in order.
      const hidden = await call("player.queue", { trackIds: [SECOND_TRACK_ID, HIDDEN_TRACK_ID] });
      expect(hidden).toMatchObject({ isError: true, structuredContent: { code: "RESOURCE_UNAVAILABLE" } });
      const queued = await call("player.queue", { trackIds: [SECOND_TRACK_ID, TRACK_ID] });
      expect(queued.structuredContent).toMatchObject({ queuedCount: 2 });
      expect(queued.structuredContent.added.map((t: { trackId: string; artist: string }) => [t.trackId, t.artist])).toEqual([
        [SECOND_TRACK_ID, "Booba"],
        [TRACK_ID, "Booba"],
      ]);
      const taken = await call("player.take_queue", {});
      expect(taken.structuredContent.tracks.map((t: { trackId: string }) => t.trackId)).toEqual([SECOND_TRACK_ID, TRACK_ID]);
      expect(taken.structuredContent.tracks[0].streamUrl).toMatch(/^http/);
      expect((await call("player.take_queue", {})).structuredContent.tracks).toEqual([]);

      // What the listener's other player plays, with the credited artist.
      expect((await call("player.state", {})).structuredContent.nowPlaying).toBeNull();
      const intents = app.get(PlaybackIntentsService);
      intents.registerDevice(USER_ID, { deviceId: "phone-now", label: "Safari on iPhone", state: "playing", currentTrackId: TRACK_ID });
      try {
        const state = await call("player.state", {});
        expect(state.structuredContent.nowPlaying).toMatchObject({
          deviceLabel: "Safari on iPhone",
          state: "playing",
          trackId: TRACK_ID,
          title: "First Light",
          artist: "Booba",
        });
        const play = await call("playback.play", { trackIds: [TRACK_ID], deviceId: "phone-now", repeat: "one", loopStartSec: 10, loopEndSec: 20.5 });
        expect(play.structuredContent.summary).toMatch(/looping 0:10 to 0:20\.$/);
        expect(intents.status(USER_ID, play.structuredContent.commandId)).toMatchObject({ repeat: "one", loopStartMs: 10_000, loopEndMs: 20_500 });
      } finally {
        intents.registerDevice(USER_ID, { deviceId: "phone-now", label: "Safari on iPhone", active: false });
      }
    });

    it("shows a playlist as a card, plays it and loads it into the in-chat player", async () => {
      const clientId = await registerClient("Playlist Assistant");
      const { token } = await signIn(clientId, "library:read playback");
      const sessionId = await mcpSession(token.access_token);
      const call = (name: string, args: Record<string, unknown>) =>
        callTool(sessionId, name, token.access_token, args).expect(200).then(result);
      const playlist = await prisma.playlist.create({
        data: { userId: USER_ID, name: "Hip-Hop", trackIds: [SECOND_TRACK_ID, HIDDEN_TRACK_ID, TRACK_ID] },
      });

      const card = await call("playlist.card", { playlistId: playlist.id });
      expect(card.isError).toBeFalsy();
      expect(card.structuredContent).toMatchObject({
        kind: "playlist",
        title: "Hip-Hop",
        subtitle: "2 tracks",
        playlistId: playlist.id,
        playTrackIds: [SECOND_TRACK_ID, TRACK_ID],
        unavailableCount: 1,
        deeplink: `http://localhost:3001/playlist/${playlist.id}`,
      });
      expect(card.structuredContent.tracks.map((t: { id: string; artist: string }) => [t.id, t.artist])).toEqual([
        [SECOND_TRACK_ID, "Booba"],
        [TRACK_ID, "Booba"],
      ]);
      expect(card.content[0].text).toContain(`Second Light by Booba (${SECOND_TRACK_ID})`);

      const loaded = await call("player.load", { playlistId: playlist.id });
      expect(loaded.structuredContent.tracks.map((t: { trackId: string }) => t.trackId)).toEqual([SECOND_TRACK_ID, TRACK_ID]);

      const intents = app.get(PlaybackIntentsService);
      intents.registerDevice(USER_ID, { deviceId: "web-player-playlist", label: "Web player" });
      try {
        const play = await call("playback.play", { playlistId: playlist.id, deviceId: "web-player-playlist" });
        expect(play.structuredContent).toMatchObject({ trackCount: 2 });
        expect(intents.status(USER_ID, play.structuredContent.commandId)).toMatchObject({ trackIds: [SECOND_TRACK_ID, TRACK_ID] });
      } finally {
        intents.registerDevice(USER_ID, { deviceId: "web-player-playlist", label: "Web player", active: false });
      }

      // Someone else's playlist reads as missing; two sources are refused.
      const other = await prisma.playlist.create({ data: { userId: (await otherUser()).id, name: "Not yours", trackIds: [TRACK_ID] } });
      expect(await call("playlist.card", { playlistId: other.id })).toMatchObject({ isError: true, structuredContent: { code: "RESOURCE_NOT_FOUND" } });
      expect(await call("player.load", { playlistId: other.id })).toMatchObject({ isError: true, structuredContent: { code: "RESOURCE_NOT_FOUND" } });
      expect(await call("player.load", { playlistId: playlist.id, releaseId: RELEASE_ID })).toMatchObject({
        isError: true,
        structuredContent: { code: "INVALID_REQUEST" },
      });
      await prisma.playlist.deleteMany({ where: { id: { in: [playlist.id, other.id] } } });
    });

    it("needs library:read before playing a listener's playlist", async () => {
      const clientId = await registerClient("Playback Only Assistant");
      const { token } = await signIn(clientId, "playback");
      const sessionId = await mcpSession(token.access_token);
      const playlist = await prisma.playlist.create({ data: { userId: USER_ID, name: "Private", trackIds: [TRACK_ID] } });
      const res = await callTool(sessionId, "player.load", token.access_token, { playlistId: playlist.id }).expect(200);
      expect(result(res)).toMatchObject({ isError: true, structuredContent: { code: "SIGN_IN_REQUIRED" } });
      await prisma.playlist.delete({ where: { id: playlist.id } });
    });
  });

  describe("Resonance and listening stats", () => {
    function result(res: { body: { result: { structuredContent: Record<string, any>; isError?: boolean; content: Array<{ text: string }> } } }) {
      return res.body.result;
    }

    afterAll(async () => {
      await prisma.agentSignal.deleteMany({ where: { userId: USER_ID } });
    });

    it("shows the listener's year as a card that plays their top songs, only with listening:read", async () => {
      const now = new Date();
      for (const trackId of [TRACK_ID, TRACK_ID, SECOND_TRACK_ID]) {
        await prisma.agentSignal.create({
          data: {
            userId: USER_ID,
            trackId,
            action: "complete",
            weight: 1,
            createdAt: new Date(now.getTime() - 60_000),
            metadata: { outcome: { durationMs: 180_000, completionRatio: 1, playedThrough: true } },
          },
        });
      }
      const year = now.getUTCFullYear();

      const clientId = await registerClient("Resonance Assistant");
      const { token } = await signIn(clientId, "listening:read playback");
      const sessionId = await mcpSession(token.access_token);
      const call = (name: string, args: Record<string, unknown>) =>
        callTool(sessionId, name, token.access_token, args).expect(200).then(result);

      const card = await call("resonance.year", { year });
      expect(card.isError).toBeFalsy();
      expect(card.structuredContent).toMatchObject({
        kind: "resonance",
        title: `Your ${year} Resonance`,
        year,
        deeplink: `http://localhost:3001/resonance?year=${year}`,
        listening: { plays: 3, tracks: 2 },
        playlist: null,
      });
      expect(card.structuredContent.playTrackIds[0]).toBe(TRACK_ID);
      expect(card.structuredContent.topTracks[0]).toMatchObject({ trackId: TRACK_ID, plays: 2, artist: "Night Signals" });
      expect(card.structuredContent.topArtists[0]).toMatchObject({ name: "Night Signals" });
      expect(card.content[0].text).toContain("Top tracks:");
      // The list says what it is ranked by, and shows that number (ABO-94).
      expect(card.content[0].text).toMatch(/Top artists \(ranked by plays\):\n1\. Night Signals · \d+ plays? · \d+ min/);

      const stats = await call("listening.stats", { days: 7 });
      expect(stats.structuredContent).toMatchObject({ days: 7, listening: { plays: 3 } });
      expect(stats.structuredContent.topTracks[0].trackId).toBe(TRACK_ID);

      // Without listening:read, neither is reachable.
      const other = await registerClient("Taste Only Assistant");
      const { token: tasteOnly } = await signIn(other, "taste:read");
      const otherSession = await mcpSession(tasteOnly.access_token);
      const refused = await callTool(otherSession, "resonance.year", tasteOnly.access_token, {}).expect(403);
      expect(refused.headers["www-authenticate"]).toContain('scope="listening:read"');
    });
  });

  describe("taste summary (#2810)", () => {
    it("shares a short summary, matches the Settings preview, records the read, and stops when switched off", async () => {
      const clientId = await registerClient("Taste Assistant");
      const { token } = await signIn(clientId, "taste:read");
      const sessionId = await mcpSession(token.access_token);

      const res = await callTool(sessionId, "taste.summary", token.access_token).expect(200);
      const summary = res.body.result.structuredContent;
      expect(summary).toEqual({
        schemaVersion: "assistant-taste-summary/v1",
        summary:
          "This listener mostly listens to house, deep techno and ambient, likes warm moods and leans towards medium-energy music. They came back to 2 new discoveries this week.",
        genres: ["house", "deep techno", "ambient"],
        moods: ["warm"],
        energy: "medium",
        recentDiscoveries: 2,
        tasteMemory: "on",
      });
      const text = JSON.stringify(res.body.result);
      expect(text).not.toContain(TRACK_ID);
      expect(text).not.toContain("Night Signals");
      expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/);

      const preview = await request(app.getHttpServer())
        .get("/assistant-auth/taste-preview")
        .set("Authorization", `Bearer ${authToken(USER_ID)}`)
        .expect(200);
      expect(preview.body).toEqual(summary);

      const listed = await request(app.getHttpServer())
        .get("/assistant-auth/connections")
        .set("Authorization", `Bearer ${authToken(USER_ID)}`)
        .expect(200);
      const connection = listed.body.connections.find((c: { clientName: string }) => c.clientName === "Taste Assistant");
      expect(connection.taste.sharing).toBe(true);
      expect(connection.taste.lastReadAt).toEqual(expect.any(String));
      expect(await prisma.assistantAuditEvent.count({ where: { clientId, action: "taste_read" } })).toBe(1);

      await request(app.getHttpServer())
        .patch(`/assistant-auth/connections/${connection.id}/taste`)
        .set("Authorization", `Bearer ${authToken(USER_ID)}`)
        .send({ enabled: "no" })
        .expect(400);
      await request(app.getHttpServer())
        .patch(`/assistant-auth/connections/${connection.id}/taste`)
        .set("Authorization", `Bearer ${authToken(USER_ID)}`)
        .send({ enabled: false })
        .expect(200);
      const off = await callTool(sessionId, "taste.summary", token.access_token).expect(403);
      expect(off.headers["www-authenticate"]).toContain('scope="taste:read"');
      // Still connected: switching taste off is not a disconnect.
      expect((await prisma.assistantConnection.findUnique({ where: { id: connection.id } }))?.revokedAt).toBeNull();

      await request(app.getHttpServer())
        .patch(`/assistant-auth/connections/${connection.id}/taste`)
        .set("Authorization", `Bearer ${authToken(USER_ID)}`)
        .send({ enabled: true })
        .expect(200);
      await callTool(sessionId, "taste.summary", token.access_token).expect(200);
    });

    it("is empty when the listener turned taste memory off", async () => {
      await prisma.listenerTasteMemorySettings.upsert({
        where: { userId: USER_ID },
        create: { userId: USER_ID, agentPlaybackTrainingEnabled: false },
        update: { agentPlaybackTrainingEnabled: false },
      });
      const preview = await request(app.getHttpServer())
        .get("/assistant-auth/taste-preview")
        .set("Authorization", `Bearer ${authToken(USER_ID)}`)
        .expect(200);
      expect(preview.body).toMatchObject({ tasteMemory: "off", genres: [], moods: [], energy: null, recentDiscoveries: 0 });
      await prisma.listenerTasteMemorySettings.delete({ where: { userId: USER_ID } });
    });
  });

  describe("focus sessions (#2824)", () => {
    const CALM_TRACK_ID = `${TEST_PREFIX}calm`;
    const FAMILY = `${TEST_PREFIX}family`;

    beforeAll(async () => {
      await prisma.track.create({ data: { id: CALM_TRACK_ID, releaseId: RELEASE_ID, title: "Calm Light", position: 3 } });
      const descriptor = { version: 1, source: "test", contentHash: TEST_PREFIX };
      await prisma.trackDescriptor.createMany({
        data: [
          { ...descriptor, trackId: TRACK_ID, energyBand: "low", vocal: "instrumental", families: [FAMILY] },
          { ...descriptor, trackId: SECOND_TRACK_ID, energyBand: "low", vocal: "vocal", families: [FAMILY] },
          { ...descriptor, trackId: CALM_TRACK_ID, energyBand: "high", vocal: "instrumental", families: [FAMILY] },
        ],
      });
    });

    afterAll(async () => {
      await prisma.trackDescriptor.deleteMany({ where: { trackId: { in: [TRACK_ID, SECOND_TRACK_ID, CALM_TRACK_ID] } } });
    });

    function result(res: { body: { result: { structuredContent: Record<string, any>; isError?: boolean } } }) {
      return res.body.result;
    }

    it("starts a set that respects the choices, waits for the listener, and ends with the artists and a playlist", async () => {
      const clientId = await registerClient("Focus Assistant");
      const { token } = await signIn(clientId, "library:write playback");
      const sessionId = await mcpSession(token.access_token);
      const call = (name: string, args: Record<string, unknown> = {}) =>
        callTool(sessionId, name, token.access_token, args).expect(200).then(result);
      const intents = app.get(PlaybackIntentsService);
      // Close the player an earlier test opened.
      intents.registerDevice(USER_ID, { deviceId: "web-player-test", label: "Web player", active: false });

      expect((await call("focus.status")).structuredContent).toEqual({ summary: "No focus session yet.", session: null });

      // No Resonate player open: nothing is recorded.
      const idle = await call("focus.start", { minutes: 30, energy: "low", vocals: false, seedTrackId: TRACK_ID });
      expect(idle).toMatchObject({ isError: true, structuredContent: { code: "NO_ACTIVE_DEVICE" } });
      expect(await prisma.assistantFocusSession.count({ where: { userId: USER_ID } })).toBe(0);

      intents.registerDevice(USER_ID, { deviceId: "web-player-focus", label: "Web player" });
      const started = await call("focus.start", { minutes: 30, energy: "low", vocals: false, seedTrackId: TRACK_ID });
      expect(started.isError).toBeFalsy();
      const picks: Array<{ trackId: string; reason: string }> = started.structuredContent.picks;
      // The seed's family comes first; vocals and other energies are left out.
      expect(picks[0]).toMatchObject({ trackId: TRACK_ID, reason: `Instrumental, low energy, shares ${FAMILY} with your seed track.` });
      const ids = picks.map((p) => p.trackId);
      expect(ids).not.toContain(SECOND_TRACK_ID);
      expect(ids).not.toContain(CALM_TRACK_ID);
      const descriptors = await prisma.trackDescriptor.findMany({ where: { trackId: { in: ids } } });
      expect(descriptors.every((d) => d.vocal === "instrumental" && d.energyBand === "low")).toBe(true);
      expect(started.structuredContent.session).toMatchObject({
        state: "waiting_for_listener",
        minutes: 30,
        energy: "low",
        vocals: false,
        trackCount: ids.length,
      });
      expect(started.structuredContent.session.trackIds).toBeUndefined();

      // One confirmation on the listener's player, held out of payouts until then.
      const row = await prisma.assistantFocusSession.findFirstOrThrow({ where: { userId: USER_ID, status: "active" } });
      expect(intents.status(USER_ID, row.commandId!)).toMatchObject({ initiator: "external_agent", trackIds: ids });
      expect(await prisma.assistantPlayCheck.findUnique({ where: { commandId: row.commandId! } })).toMatchObject({ status: "pending", clientId });
      await intents.confirmCommand(USER_ID, { commandId: row.commandId!, outcome: "playing" });
      const status = await eventually(async () => {
        const current = await call("focus.status");
        expect(current.structuredContent.session).toMatchObject({ state: "playing", minutesLeft: 30 });
        return current;
      });
      expect(status.structuredContent.session.artists).toEqual(
        expect.arrayContaining([
          { artistId: null, name: "Night Signals", trackCount: expect.any(Number), url: "http://localhost:3001/catalog/artists/Night%20Signals" },
        ]),
      );

      // The web banner reads the same session.
      const banner = await request(app.getHttpServer())
        .get("/assistant-focus/current")
        .set("Authorization", `Bearer ${authToken(USER_ID)}`)
        .expect(200);
      expect(banner.body.session).toMatchObject({ id: row.id, state: "playing" });

      const ended = await call("focus.end", { playlistName: "Deep work" });
      expect(ended.structuredContent.session).toMatchObject({ state: "ended", endReason: "ended_by_assistant", minutesLeft: 0 });
      expect(ended.structuredContent.summary).toContain("Night Signals");
      expect(ended.structuredContent.playlist).toMatchObject({ name: "Deep work", trackCount: ids.length });
      const playlist = await prisma.playlist.findUnique({ where: { id: ended.structuredContent.playlist.id } });
      expect(playlist).toMatchObject({ userId: USER_ID, trackIds: ids });
    });

    it("never picks an artist who turned focus sessions off", async () => {
      await prisma.artist.update({ where: { id: ARTIST_ID }, data: { assistantFocusUse: "disabled" } });
      try {
        const clientId = await registerClient("Focus Assistant Opt Out");
        const { token } = await signIn(clientId, "playback");
        const sessionId = await mcpSession(token.access_token);
        app.get(PlaybackIntentsService).registerDevice(USER_ID, { deviceId: "web-player-focus", label: "Web player" });
        const res = await callTool(sessionId, "focus.start", token.access_token, { minutes: 30, vocals: false, seedTrackId: TRACK_ID }).expect(200);
        const out = result(res);
        const ids: string[] = out.isError ? [] : out.structuredContent.picks.map((p: { trackId: string }) => p.trackId);
        expect(ids).not.toContain(TRACK_ID);
        expect(ids).not.toContain(CALM_TRACK_ID);
        const about = result(await callTool(sessionId, "track.about", undefined, { trackId: TRACK_ID }).expect(200));
        expect(about.structuredContent.artistChoices).toMatchObject({ focusSessions: "disabled" });
      } finally {
        await prisma.artist.update({ where: { id: ARTIST_ID }, data: { assistantFocusUse: "allowed" } });
      }
    });

    it("ends a declined session, lets the player stop one, and keeps other listeners out", async () => {
      const clientId = await registerClient("Focus Assistant Two");
      const { token } = await signIn(clientId, "playback");
      const sessionId = await mcpSession(token.access_token);
      const call = (name: string, args: Record<string, unknown> = {}) =>
        callTool(sessionId, name, token.access_token, args).expect(200).then(result);
      const intents = app.get(PlaybackIntentsService);
      intents.registerDevice(USER_ID, { deviceId: "web-player-focus", label: "Web player" });

      // Saving a playlist needs library:write; the session stays as it is.
      const first = await call("focus.start", { minutes: 15, vocals: false });
      expect(first.isError).toBeFalsy();
      const noScope = await call("focus.end", { playlistName: "Nope" });
      expect(noScope).toMatchObject({ isError: true, structuredContent: { code: "NOT_ALLOWED" } });

      // A declined confirmation starts nothing and ends the session.
      const declinedRow = await prisma.assistantFocusSession.findFirstOrThrow({ where: { userId: USER_ID, status: "active" } });
      await intents.confirmCommand(USER_ID, { commandId: declinedRow.commandId!, outcome: "blocked_by_policy", reason: "listener_declined" });
      await eventually(async () => {
        expect((await call("focus.status")).structuredContent.session).toMatchObject({ state: "declined", endReason: "declined" });
      });

      // A new session replaces nothing that is still running, and Stop on the player ends it.
      const second = await call("focus.start", { minutes: 15, vocals: false });
      const id = second.structuredContent.session.id;
      await request(app.getHttpServer())
        .post(`/assistant-focus/${id}/stop`)
        .set("Authorization", `Bearer ${authToken((await otherUser()).id)}`)
        .expect(404);
      const stopped = await request(app.getHttpServer())
        .post(`/assistant-focus/${id}/stop`)
        .set("Authorization", `Bearer ${authToken(USER_ID)}`)
        .expect(200);
      expect(stopped.body.session).toMatchObject({ id, state: "ended", endReason: "stopped_by_listener" });
      expect((await call("focus.status")).structuredContent.session).toMatchObject({ id, state: "ended" });
    });

    it("steers a set by genre and mood, seeded by an album or a playlist", async () => {
      const GENRE = `${TEST_PREFIX}zouk`;
      await prisma.release.update({ where: { id: RELEASE_ID }, data: { genre: GENRE, moods: ["Calm"] } });
      try {
        const clientId = await registerClient("Focus Genre Assistant");
        const { token } = await signIn(clientId, "library:read playback");
        const sessionId = await mcpSession(token.access_token);
        const call = (name: string, args: Record<string, unknown> = {}) =>
          callTool(sessionId, name, token.access_token, args).expect(200).then(result);
        app.get(PlaybackIntentsService).registerDevice(USER_ID, { deviceId: "web-player-focus", label: "Web player" });

        const byAlbum = await call("focus.start", { minutes: 30, genre: GENRE, mood: "calm", seedReleaseId: RELEASE_ID });
        expect(byAlbum.isError).toBeFalsy();
        const ids = byAlbum.structuredContent.picks.map((p: { trackId: string }) => p.trackId);
        expect(ids.length).toBeGreaterThan(0);
        expect(ids.every((id: string) => [TRACK_ID, SECOND_TRACK_ID, CALM_TRACK_ID].includes(id))).toBe(true);
        expect(byAlbum.structuredContent.picks[0].reason).toBe(
          `A${GENRE.slice(1)}, tagged calm by the artist, shares ${FAMILY} with your seed album.`,
        );

        const playlist = await prisma.playlist.create({ data: { userId: USER_ID, name: "Seed", trackIds: [TRACK_ID] } });
        const byPlaylist = await call("focus.start", { minutes: 15, genre: GENRE, seedPlaylistId: playlist.id });
        expect(byPlaylist.structuredContent.picks[0].reason).toContain("with your playlist");
        await prisma.playlist.delete({ where: { id: playlist.id } });

        const none = await call("focus.start", { minutes: 15, genre: `${TEST_PREFIX}none` });
        expect(none).toMatchObject({ isError: true, structuredContent: { code: "RESOURCE_UNAVAILABLE" } });
        const twoSeeds = await call("focus.start", { minutes: 15, seedTrackId: TRACK_ID, seedReleaseId: RELEASE_ID });
        expect(twoSeeds).toMatchObject({ isError: true, structuredContent: { code: "INVALID_REQUEST" } });
        const hiddenSeed = await call("focus.start", { minutes: 15, seedReleaseId: HIDDEN_RELEASE_ID });
        expect(hiddenSeed).toMatchObject({ isError: true, structuredContent: { code: "RESOURCE_UNAVAILABLE" } });
        await call("focus.end");
      } finally {
        await prisma.release.update({ where: { id: RELEASE_ID }, data: { genre: null, moods: [] } });
      }
    });
  });

  it("tells every assistant the published agent rules when it connects (#2811)", async () => {
    const res = await request(app.getHttpServer())
      .post("/mcp")
      .set("Accept", "application/json, text/event-stream")
      .set("Content-Type", "application/json")
      .send({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "rules-check", version: "1" } },
      })
      .expect(200);
    expect(res.body.result.instructions).toContain("No spending without a quote a person approved");
    expect(res.body.result.instructions).toContain("http://localhost:3001/agent-rules");
    const capabilities = await request(app.getHttpServer()).get("/mcp").expect(200);
    expect(capabilities.body.agentRules.rules.map((r: { id: string }) => r.id)).toContain("no-paid-placement");
  });
});
