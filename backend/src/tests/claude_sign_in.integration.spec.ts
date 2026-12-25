/**
 * "Continue with Claude" on the assistant sign-in (#3004), end to end against
 * the real OAuth server and database. Claude itself is replaced by a client
 * whose token endpoint is faked; the ID token is really signed and verified.
 */
import { createHash, generateKeyPairSync, randomBytes } from "crypto";
import request from "supertest";
import { type INestApplication } from "@nestjs/common";
import { SignJWT } from "jose";
import { prisma } from "../db/prisma";
import {
  AssistantAuthController,
  AssistantResourceMetadataController,
} from "../modules/assistant_auth/assistant_auth.controller";
import { AssistantOAuthService } from "../modules/assistant_auth/assistant_oauth.service";
import { AssistantTasteService } from "../modules/assistant_auth/assistant_taste.service";
import { CLAUDE_OIDC, ClaudeSignInClient } from "../modules/assistant_auth/claude_sign_in";
import { authToken, createControllerTestApp } from "./e2e-helpers";

const TEST_PREFIX = `claude_sign_in_${Date.now()}_`;
const USER_ID = `${TEST_PREFIX}listener`;
const OTHER_ID = `${TEST_PREFIX}other`;
const OWNER_ID = `${TEST_PREFIX}owner`;
const REDIRECT_URI = "http://127.0.0.1:43111/callback";
const RESOURCE = "http://localhost:3000/mcp";
const CLAUDE_CLIENT_ID = "resonate-claude-app";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });

function pathOf(url: string): string {
  const parsed = new URL(url, "http://localhost:3000");
  return `${parsed.pathname}${parsed.search}`;
}

describe("Continue with Claude (integration)", () => {
  let app: INestApplication;
  let service: AssistantOAuthService;
  const envBefore = { ...process.env };
  const clientIds: string[] = [];
  /** What the fake Claude puts in the next ID token. */
  let nextClaims: Record<string, unknown> = {};
  /** The nonce of the last request sent to Claude. */
  let lastNonce = "";

  beforeAll(async () => {
    delete process.env.RESONATE_ENVIRONMENT_ID;
    process.env.PUBLIC_API_URL = "http://localhost:3000";
    process.env.FRONTEND_URL = "http://localhost:3001";
    for (const id of [USER_ID, OTHER_ID, OWNER_ID]) {
      await prisma.user.create({ data: { id, email: `${id}@test.resonate` } });
    }
    await prisma.contactEmail.create({
      data: {
        userId: OWNER_ID,
        address: `${TEST_PREFIX}owner@example.test`,
        addressNormalized: `${TEST_PREFIX}owner@example.test`,
        status: "confirmed",
        confirmedAt: new Date(),
      },
    });
    app = await createControllerTestApp(
      [AssistantAuthController, AssistantResourceMetadataController],
      [AssistantOAuthService, { provide: AssistantTasteService, useValue: {} }],
    );
    service = app.get(AssistantOAuthService);
    const fakeFetch = async () => {
      const token = await new SignJWT({ iss: CLAUDE_OIDC.issuer, aud: CLAUDE_CLIENT_ID, nonce: lastNonce, ...nextClaims })
        .setProtectedHeader({ alg: "ES256" })
        .setIssuedAt()
        .setExpirationTime("10m")
        .sign(privateKey);
      return new Response(JSON.stringify({ id_token: token }), { status: 200 });
    };
    service.setClaudeClientForTests(
      new ClaudeSignInClient(
        {
          enabled: true,
          clientId: CLAUDE_CLIENT_ID,
          clientSecret: "test-secret",
          redirectUri: "http://localhost:3000/assistant-auth/claude/callback",
        },
        { keys: async () => publicKey, fetch: fakeFetch },
      ),
    );
  });

  afterAll(async () => {
    await app?.close();
    const users = [USER_ID, OTHER_ID, OWNER_ID];
    const connections = await prisma.assistantConnection.findMany({ where: { userId: { in: users } } });
    await prisma.assistantOAuthRecord.deleteMany({
      where: {
        OR: [
          { grantId: { in: connections.map((c) => c.grantId) } },
          { kind: "Grant", id: { in: connections.map((c) => c.grantId) } },
          { kind: "Client", id: { in: clientIds } },
          { accountId: { in: users } },
        ],
      },
    });
    for (const clientId of clientIds) {
      await prisma.assistantOAuthRecord.deleteMany({
        where: { kind: "RegistrationAccessToken", payload: { path: ["clientId"], equals: clientId } },
      });
    }
    await prisma.assistantAuditEvent.deleteMany({ where: { clientId: { in: clientIds } } });
    await prisma.assistantConnection.deleteMany({ where: { userId: { in: users } } });
    await prisma.claudeIdentity.deleteMany({ where: { userId: { in: users } } });
    await prisma.contactEmail.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    process.env = envBefore;
  });

  async function registerClient(): Promise<string> {
    const res = await request(app.getHttpServer())
      .post("/oauth/reg")
      .send({
        client_name: "Claude",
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

  /** Starts an assistant sign-in in a browser and follows it to the first stop on the API origin. */
  async function startRequest(clientId: string, idpHint: string | null) {
    const agent = request.agent(app.getHttpServer());
    const verifier = randomBytes(32).toString("base64url");
    const authorize = await agent
      .get("/oauth/auth")
      .query({
        client_id: clientId,
        response_type: "code",
        redirect_uri: REDIRECT_URI,
        scope: "catalog:read",
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256",
        resource: RESOURCE,
        state: "assistant-state",
        ...(idpHint ? { idp_hint: idpHint } : {}),
      })
      .expect(303);
    const entryPath = pathOf(authorize.headers.location);
    const entry = await agent.get(entryPath).expect(303);
    return { agent, entryPath, next: new URL(entry.headers.location) };
  }

  /** Goes to Claude, comes back, and returns the consent page URL the browser lands on. */
  async function continueWithClaude(claims: Record<string, unknown>) {
    const clientId = await registerClient();
    const { agent, entryPath, next } = await startRequest(clientId, "claude");
    expect(`${next.origin}${next.pathname}`).toBe(CLAUDE_OIDC.authorizationEndpoint);
    lastNonce = next.searchParams.get("nonce")!;
    const state = next.searchParams.get("state")!;
    nextClaims = claims;
    // Claude returns the browser to the registered redirect URI.
    const back = await agent
      .get("/assistant-auth/claude/callback")
      .query({ code: "claude-code", state, iss: CLAUDE_OIDC.issuer })
      .expect(303);
    const landed = await agent.get(pathOf(back.headers.location)).expect(303);
    const consent = new URL(landed.headers.location);
    return { agent, clientId, entryPath, state, consent, uid: consent.searchParams.get("uid")!, ticket: consent.searchParams.get("claude") };
  }

  async function finish(agent: ReturnType<typeof request.agent>, redirectTo: string) {
    const finished = await agent.get(pathOf(redirectTo)).expect(303);
    const resumed = await agent.get(pathOf(finished.headers.location)).expect(303);
    const callback = new URL(resumed.headers.location);
    expect(`${callback.origin}${callback.pathname}`).toBe(REDIRECT_URI);
    expect(callback.searchParams.get("code")).toBeTruthy();
  }

  it("ignores idp_hint when the request does not name Claude", async () => {
    const clientId = await registerClient();
    const { next } = await startRequest(clientId, "google");
    expect(`${next.origin}${next.pathname}`).toBe("http://localhost:3001/connect/assistant");
  });

  it("signs a new person up: they sign in to Resonate and their Claude account is linked", async () => {
    const sub = `${TEST_PREFIX}sub-new`;
    const { agent, uid, ticket, consent } = await continueWithClaude({ sub, email: "new@example.test", email_verified: true, name: "New Person" });
    expect(ticket).toBeTruthy();

    const described = await request(app.getHttpServer())
      .get(`/assistant-auth/interactions/${uid}/claude`)
      .query({ ticket })
      .expect(200);
    expect(described.body.claude).toEqual({ match: "new", email: "new@example.test", name: "New Person" });
    expect(described.body.client.name).toBe("Claude");

    // Without a Resonate sign-in, a new person cannot allow with the ticket alone.
    await request(app.getHttpServer()).post(`/assistant-auth/interactions/${uid}/claude/allow`).send({ ticket }).expect(409);

    const allowed = await request(app.getHttpServer())
      .post(`/assistant-auth/interactions/${uid}/allow`)
      .set("Authorization", `Bearer ${authToken(USER_ID)}`)
      .send({ claudeTicket: consent.searchParams.get("claude") })
      .expect(201);
    await finish(agent, allowed.body.redirectTo);

    const linked = await prisma.claudeIdentity.findUnique({ where: { subject: sub } });
    expect(linked?.userId).toBe(USER_ID);
  });

  it("signs a linked person in with Claude alone, then shows the permission screen", async () => {
    const sub = `${TEST_PREFIX}sub-new`; // linked to USER_ID by the previous test
    const { agent, uid, ticket } = await continueWithClaude({ sub });
    const described = await request(app.getHttpServer())
      .get(`/assistant-auth/interactions/${uid}/claude`)
      .query({ ticket })
      .expect(200);
    expect(described.body.claude.match).toBe("linked");

    const allowed = await request(app.getHttpServer())
      .post(`/assistant-auth/interactions/${uid}/claude/allow`)
      .send({ ticket })
      .expect(201);
    await finish(agent, allowed.body.redirectTo);
    const connections = await prisma.assistantConnection.count({ where: { userId: USER_ID, revokedAt: null } });
    expect(connections).toBeGreaterThan(0);
    const identity = await prisma.claudeIdentity.findUnique({ where: { subject: sub } });
    expect(identity?.lastSignInAt).toBeTruthy();
  });

  it("links by email only to the account that owns the email", async () => {
    const sub = `${TEST_PREFIX}sub-owner`;
    const claims = { sub, email: `${TEST_PREFIX}OWNER@example.test`, email_verified: true };

    // Signed in to another account: the connection is made, but the Claude account is not linked.
    const first = await continueWithClaude(claims);
    const described = await request(app.getHttpServer())
      .get(`/assistant-auth/interactions/${first.uid}/claude`)
      .query({ ticket: first.ticket })
      .expect(200);
    expect(described.body.claude.match).toBe("email");
    const wrong = await request(app.getHttpServer())
      .post(`/assistant-auth/interactions/${first.uid}/allow`)
      .set("Authorization", `Bearer ${authToken(OTHER_ID)}`)
      .send({ claudeTicket: first.ticket })
      .expect(201);
    await finish(first.agent, wrong.body.redirectTo);
    expect(await prisma.claudeIdentity.findUnique({ where: { subject: sub } })).toBeNull();

    // Signed in to the owner: linked.
    const second = await continueWithClaude(claims);
    const right = await request(app.getHttpServer())
      .post(`/assistant-auth/interactions/${second.uid}/allow`)
      .set("Authorization", `Bearer ${authToken(OWNER_ID)}`)
      .send({ claudeTicket: second.ticket })
      .expect(201);
    await finish(second.agent, right.body.redirectTo);
    expect((await prisma.claudeIdentity.findUnique({ where: { subject: sub } }))?.userId).toBe(OWNER_ID);
  });

  it("goes to Claude only once per request", async () => {
    const { agent, entryPath } = await continueWithClaude({ sub: `${TEST_PREFIX}sub-once` });
    const again = await agent.get(entryPath).expect(303);
    expect(new URL(again.headers.location).origin).toBe("http://localhost:3001");
  });

  it("refuses a wrong issuer, a replayed callback and another browser", async () => {
    const clientId = await registerClient();
    const { agent, next } = await startRequest(clientId, "claude");
    lastNonce = next.searchParams.get("nonce")!;
    const state = next.searchParams.get("state")!;
    nextClaims = { sub: `${TEST_PREFIX}sub-csrf` };

    await agent.get("/assistant-auth/claude/callback").query({ code: "c", state, iss: "https://evil.example.test" }).expect(400);
    await agent.get("/assistant-auth/claude/callback").query({ code: "c", state }).expect(400);
    // Claude's return in a browser that did not leave for Claude from this request (a sign-in link sent to a victim).
    await request(app.getHttpServer())
      .get("/assistant-auth/claude/callback")
      .query({ code: "victim-code", state, iss: CLAUDE_OIDC.issuer })
      .expect(400);
    await agent.get("/assistant-auth/claude/callback").query({ code: "c", state: "x".repeat(40), iss: CLAUDE_OIDC.issuer }).expect(400);

    const back = await agent.get("/assistant-auth/claude/callback").query({ code: "c", state, iss: CLAUDE_OIDC.issuer }).expect(303);
    // Replay of the same callback.
    await agent.get("/assistant-auth/claude/callback").query({ code: "c2", state, iss: CLAUDE_OIDC.issuer }).expect(400);
    // A browser without the request's cookie (for example a victim sent the link) gets nothing.
    await request(app.getHttpServer()).get(pathOf(back.headers.location)).expect(400);
    expect(await prisma.claudeIdentity.findUnique({ where: { subject: `${TEST_PREFIX}sub-csrf` } })).toBeNull();
  });

  it("falls back to the normal page when the ID token does not check out or the person cancels", async () => {
    const bad = await continueWithClaude({ sub: `${TEST_PREFIX}sub-bad`, nonce: "not-the-nonce" });
    expect(bad.consent.searchParams.get("claude_error")).toBe("failed");
    expect(bad.ticket).toBeNull();

    const clientId = await registerClient();
    const { agent, next } = await startRequest(clientId, "claude");
    const back = await agent
      .get("/assistant-auth/claude/callback")
      .query({ error: "access_denied", state: next.searchParams.get("state"), iss: CLAUDE_OIDC.issuer })
      .expect(303);
    const landed = await agent.get(pathOf(back.headers.location)).expect(303);
    expect(new URL(landed.headers.location).searchParams.get("claude_error")).toBe("cancelled");

    // A cancel without `iss` still returns to the normal page.
    const third = await startRequest(await registerClient(), "claude");
    const noIss = await third.agent
      .get("/assistant-auth/claude/callback")
      .query({ error: "access_denied", state: third.next.searchParams.get("state") })
      .expect(303);
    const thirdLanded = await third.agent.get(pathOf(noIss.headers.location)).expect(303);
    expect(new URL(thirdLanded.headers.location).searchParams.get("claude_error")).toBe("cancelled");
  });

  it("refuses Allow with Claude once the linked account is suspended", async () => {
    const sub = `${TEST_PREFIX}sub-new`; // linked to USER_ID
    const { uid, ticket } = await continueWithClaude({ sub });
    await prisma.user.update({ where: { id: USER_ID }, data: { accountStatus: "suspended" } });
    try {
      await request(app.getHttpServer()).post(`/assistant-auth/interactions/${uid}/claude/allow`).send({ ticket }).expect(409);
    } finally {
      await prisma.user.update({ where: { id: USER_ID }, data: { accountStatus: "active" } });
    }
  });

  it("refuses a wrong ticket", async () => {
    const { uid } = await continueWithClaude({ sub: `${TEST_PREFIX}sub-ticket` });
    await request(app.getHttpServer())
      .get(`/assistant-auth/interactions/${uid}/claude`)
      .query({ ticket: "y".repeat(43) })
      .expect(404);
  });
});
