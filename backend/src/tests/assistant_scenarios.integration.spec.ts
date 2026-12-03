/**
 * Assistant scenarios through the real MCP endpoint and the real catalog
 * (#2850). A release uploaded by one account ("Bouba …") and credited to
 * another artist ("Booba …"): every public answer must name the credited
 * artist, read well as text, and never show what a listener cannot open.
 * The full list of scenarios is in modules/mcp/assistant_scenarios.ts.
 */
import request from "supertest";
import { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { prisma } from "../db/prisma";
import { McpController } from "../modules/mcp/mcp.controller";
import { McpService } from "../modules/mcp/mcp.service";
import { McpStemService } from "../modules/mcp/mcp-stem.service";
import { McpListenerToolsService } from "../modules/mcp/mcp-listener-tools.service";
import { MCP_PROTOCOL_VERSION } from "../modules/mcp/mcp.constants";
import { CatalogService } from "../modules/catalog/catalog.service";
import { EventBus } from "../modules/shared/event_bus";
import { LocalStorageProvider } from "../modules/storage/local_storage_provider";
import { EncryptionService } from "../modules/encryption/encryption.service";
import { AesEncryptionProvider } from "../modules/encryption/providers/aes_encryption_provider";
import { UploadRightsRoutingService } from "../modules/rights/upload-rights-routing.service";
import { createControllerTestApp } from "./e2e-helpers";

const TEST_PREFIX = `assistant_scen_${Date.now()}_`;
// A token no other suite uses, so catalog search results are ours.
const TOKEN = `sc${Date.now().toString(36)}`;
const UPLOADER = `Bouba ${TOKEN}`;
const CREDITED = `Booba ${TOKEN}`;
const ACCOUNT_ID = `${TEST_PREFIX}account`;
const CREDITED_ID = `${TEST_PREFIX}credited`;
const RELEASE_ID = `${TEST_PREFIX}release`;
const TRACK_ID = `${TEST_PREFIX}track`;
const DRAFT_RELEASE_ID = `${TEST_PREFIX}draft`;
const DRAFT_TRACK_ID = `${TEST_PREFIX}drafttrack`;
const RESTRICTED_RELEASE_ID = `${TEST_PREFIX}restricted`;
const RESTRICTED_TRACK_ID = `${TEST_PREFIX}restrictedtrack`;

type ToolResult = { content?: Array<{ type: string; text?: string }>; structuredContent?: any; isError?: boolean };

describe("assistant scenarios (integration, #2850)", () => {
  let app: INestApplication;
  let sessionId: string;
  const envBefore = { ...process.env };

  beforeAll(async () => {
    delete process.env.RESONATE_ENVIRONMENT_ID;
    process.env.PUBLIC_API_URL = "http://localhost:3000";
    process.env.FRONTEND_URL = "http://localhost:3001";

    await prisma.artist.create({ data: { id: ACCOUNT_ID, displayName: UPLOADER } });
    await prisma.artist.create({ data: { id: CREDITED_ID, displayName: CREDITED } });
    await prisma.release.create({
      data: {
        id: RELEASE_ID,
        artistId: ACCOUNT_ID,
        title: `Ultra ${TOKEN}`,
        status: "published",
        genre: "Rap",
        artistCredits: {
          create: [{ artistId: CREDITED_ID, role: "main", displayName: CREDITED, identityStatus: "selected" }],
        },
        tracks: { create: [{ id: TRACK_ID, title: `Night ${TOKEN}`, position: 1 }] },
      },
    });
    await prisma.release.create({
      data: {
        id: DRAFT_RELEASE_ID,
        artistId: ACCOUNT_ID,
        title: `Hidden ${TOKEN} Unreleased`,
        status: "processing",
        tracks: { create: [{ id: DRAFT_TRACK_ID, title: `Draft ${TOKEN}`, position: 1 }] },
      },
    });
    // Published, but held back from the public catalog by its rights route.
    await prisma.release.create({
      data: {
        id: RESTRICTED_RELEASE_ID,
        artistId: ACCOUNT_ID,
        title: `Hidden ${TOKEN} Restricted`,
        status: "published",
        rightsRoute: "BLOCKED",
        tracks: { create: [{ id: RESTRICTED_TRACK_ID, title: `Held ${TOKEN}`, position: 1 }] },
      },
    });
    // A public release found by the same words, so an empty answer cannot pass.
    await prisma.release.update({ where: { id: RELEASE_ID }, data: { title: `Hidden ${TOKEN} Ultra` } });

    const config = new ConfigService({
      ENCRYPTION_SECRET: process.env.ENCRYPTION_SECRET || "test-encryption-secret-for-integration",
    });
    const catalog = new CatalogService(
      new EventBus(),
      new EncryptionService(new AesEncryptionProvider(config) as any, config) as any,
      new LocalStorageProvider(),
      new UploadRightsRoutingService(),
    );
    app = await createControllerTestApp(
      [McpController],
      [
        McpService,
        McpListenerToolsService,
        { provide: CatalogService, useValue: catalog },
        { provide: McpStemService, useValue: { quote: jest.fn(), download: jest.fn() } },
      ],
    );

    const init = await request(app.getHttpServer())
      .post("/mcp")
      .set("Accept", "application/json, text/event-stream")
      .set("Content-Type", "application/json")
      .send({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: "scenario-assistant", version: "1.0.0" },
        },
      })
      .expect(200);
    sessionId = init.headers["mcp-session-id"];
  });

  afterAll(async () => {
    await app?.close();
    // Public call counts are shared daily aggregates (no listener data); other
    // suites own their cleanup, so this suite leaves them alone.
    await prisma.releaseArtistCredit.deleteMany({ where: { releaseId: { in: [RELEASE_ID, DRAFT_RELEASE_ID, RESTRICTED_RELEASE_ID] } } });
    await prisma.track.deleteMany({ where: { id: { in: [TRACK_ID, DRAFT_TRACK_ID, RESTRICTED_TRACK_ID] } } });
    await prisma.release.deleteMany({ where: { id: { in: [RELEASE_ID, DRAFT_RELEASE_ID, RESTRICTED_RELEASE_ID] } } });
    await prisma.artist.deleteMany({ where: { id: { in: [ACCOUNT_ID, CREDITED_ID] } } });
    process.env = envBefore;
  });

  async function call(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    const res = await request(app.getHttpServer())
      .post("/mcp")
      .set("Accept", "application/json, text/event-stream")
      .set("Content-Type", "application/json")
      .set("mcp-session-id", sessionId)
      .set("mcp-protocol-version", MCP_PROTOCOL_VERSION)
      .send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } })
      .expect(200);
    // Streamable HTTP may answer as JSON or as one server-sent event.
    let body = typeof res.body === "object" && res.body && ("result" in res.body || "error" in res.body) ? res.body : null;
    if (!body) {
      const data = String(res.text).split("\n").find((line) => line.startsWith("data:"));
      if (!data) throw new Error(`${name}: no JSON-RPC answer in ${res.text}`);
      body = JSON.parse(data.slice(5));
    }
    if (body.error) throw new Error(`${name}: JSON-RPC error ${JSON.stringify(body.error)}`);
    return body.result as ToolResult;
  }

  const ok = (result: ToolResult) => {
    if (result.isError) throw new Error(`tool error: ${JSON.stringify(result.content)}`);
    return result;
  };

  const text = (result: ToolResult) =>
    (result.content ?? []).map((part) => part.text ?? "").join("\n");

  it("finds a release by its credited artist and names that artist", async () => {
    const result = ok(await call("catalog.search", { query: CREDITED }));
    const items = result.structuredContent.items as Array<{ id: string; artist: string }>;
    expect(items.map((item) => item.id)).toContain(RELEASE_ID);
    expect(items.find((item) => item.id === RELEASE_ID)?.artist).toBe(CREDITED);
    expect(JSON.stringify(result)).not.toContain(UPLOADER);
  });

  it("says who made a track with the credited artist, not the uploading account", async () => {
    const result = ok(await call("track.about", { trackId: TRACK_ID }));
    const names = (result.structuredContent.about.artists.value as Array<{ name: string }>).map((artist) => artist.name);
    expect(names).toEqual([CREDITED]);
    expect(JSON.stringify(result)).not.toContain(UPLOADER);
  });

  it("never returns a release a listener cannot open", async () => {
    const result = ok(await call("catalog.search", { query: `Hidden ${TOKEN}` }));
    const ids = (result.structuredContent.items as Array<{ id: string }>).map((item) => item.id);
    expect(ids).toContain(RELEASE_ID);
    expect(ids).not.toContain(DRAFT_RELEASE_ID);
    expect(ids).not.toContain(RESTRICTED_RELEASE_ID);

    for (const trackId of [DRAFT_TRACK_ID, RESTRICTED_TRACK_ID]) {
      const about = await call("track.about", { trackId });
      expect(about.isError).toBe(true);
      expect(JSON.stringify(about)).not.toMatch(/Draft|Held/);
    }
  });

  it("answers every public request with readable text", async () => {
    const answers = [
      await call("catalog.search", { query: CREDITED }),
      await call("track.about", { trackId: TRACK_ID }),
      await call("catalog.card", { releaseId: RELEASE_ID }),
    ];
    for (const answer of answers) {
      expect(answer.isError).not.toBe(true);
      expect(text(answer).trim().length).toBeGreaterThan(20);
    }
  });
});
