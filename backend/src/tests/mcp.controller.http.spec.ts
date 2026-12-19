import request from "supertest";
import { type INestApplication } from "@nestjs/common";
import { McpController } from "../modules/mcp/mcp.controller";
import { McpService } from "../modules/mcp/mcp.service";
import { CatalogService } from "../modules/catalog/catalog.service";
import {
  McpStemService,
  McpToolError,
} from "../modules/mcp/mcp-stem.service";
import {
  MCP_PAID_TOOL_NAMES,
  MCP_PROTOCOL_VERSION,
  MCP_TOOL_NAMES,
  MODEL_VOCABULARY_RESOURCE_URI,
} from "../modules/mcp/mcp.constants";
import { createControllerTestApp } from "./e2e-helpers";

const mockCatalogService = {
  searchMcpCatalog: jest.fn(),
};
const mockStemService = {
  quote: jest.fn(),
  download: jest.fn(),
};

describe("McpController (HTTP)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createControllerTestApp(McpController, [
      McpService,
      { provide: CatalogService, useValue: mockCatalogService },
      { provide: McpStemService, useValue: mockStemService },
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await app.get(McpService).onModuleDestroy();
    (app.get(McpService) as any).maxSessions = 100;
    jest.clearAllMocks();
    mockCatalogService.searchMcpCatalog.mockResolvedValue({
      items: [
        {
          id: "rel_1",
          title: "The Horizon Is Home",
          artist: "Resonate Artist",
          artistId: null,
          genre: "electronic",
          moods: ["late night"],
          releaseDate: "2026-04-22T00:00:00.000Z",
          artworkUrl: "http://localhost:3000/catalog/releases/rel_1/artwork",
          trackCount: 4,
          licensable: true,
          deeplink: "http://localhost:3001/release/rel_1",
          tracks: [{ id: "trk_1", title: "Opening", artist: "Test Artist" }],
        },
      ],
    });
    mockStemService.quote.mockResolvedValue({
      summary: "Quote 5 USDC for remix license on Hook Vocals.",
      stemId: "stem_1",
      licenseType: "remix",
      priceUsdc: "5",
      expiresAt: "2026-04-24T00:05:00.000Z",
      availableActions: [
        {
          action: "download_after_payment",
          tool: "stem.download",
          requiresPayment: true,
          description: "Call stem.download after payment.",
        },
      ],
      rights: {
        licenseType: "remix",
        stemId: "stem_1",
        artist: "Koita",
        trackTitle: "Midnight Run",
        releaseTitle: "Neon Heat",
        usage: "Remix-oriented use.",
        terms: "Use the stem in a remix, mashup or new composition and publish it.",
        attribution: "Retain receipt context.",
        constraints: ["Payment verification is required."],
      },
      policy: {
        paymentRequired: true,
        proofRequiredForDownload: true,
        quoteExpiresAt: "2026-04-24T00:05:00.000Z",
        retry: "Request a fresh quote after expiration.",
        publicRouter: false,
      },
      docs: {
        mcp: "docs/architecture/mcp_server.md",
        x402: "docs/architecture/x402_payments.md",
        externalAgentContract:
          "docs/architecture/external_agent_application_contract.md",
      },
      paymentChallenge: {
        scheme: "x402",
        facilitatorUrl: "https://x402.org/facilitator",
        paymentRequirements: {
          scheme: "exact",
          network: "eip155:84532",
          amount: "5000000",
        },
      },
      stem: {
        title: "Hook Vocals",
        type: "vocals",
        trackTitle: "Midnight Run",
        artist: "Koita",
        releaseTitle: "Neon Heat",
        mimeType: "audio/mpeg",
        source: {
          source: "official",
          label: "Official",
          description: "Lossless audio uploaded by the artist, aligned with the published mix.",
          separationModel: null,
          lossless: true,
        },
      },
    });
    mockStemService.download.mockResolvedValue({
      ok: false,
      structuredContent: {
        code: "PAYMENT_REQUIRED",
        message: "Missing paymentProof.",
      },
      content: [
        {
          type: "text",
          text: JSON.stringify({ code: "PAYMENT_REQUIRED" }),
        },
      ],
    });
  });

  it("GET /mcp returns a curl-friendly capability object", async () => {
    const res = await request(app.getHttpServer()).get("/mcp").expect(200);

    expect(res.body).toEqual(expect.objectContaining({
      schemaVersion: "resonate-mcp-capabilities/v1",
      protocolVersion: MCP_PROTOCOL_VERSION,
      serverInfo: {
        name: "resonate-mcp",
        version: "0.1.0",
      },
      surface: "listener",
      tools: ["catalog.search", "track.about", "artist.about", "catalog.card", "library.playlists", "playlist.card", "library.save_track", "artist.follow", "playlist.create", "playlist.add_tracks", "playback.play", "playback.devices", "player.load", "player.report", "player.state", "player.queue", "player.take_queue", "taste.summary", "resonance.year", "listening.stats", "focus.start", "focus.status", "focus.end"],
      toolDetails: expect.arrayContaining([
        expect.objectContaining({
          name: "catalog.search",
          version: "1.0.0",
          payment: "free",
        }),
      ]),
      licenseTiers: ["personal", "remix", "commercial"],
      payment: { enabled: false, producerEndpoint: "/mcp/pro" },
      endpoints: expect.objectContaining({
        mcp: "/mcp",
        producerMcp: "/mcp/pro",
      }),
      agentUx: expect.objectContaining({
        publicRouter: false,
      }),
    }));
    // The listener endpoint never advertises a paying tool or payment error (#2821).
    expect(res.body.toolDetails.every((detail: { payment: string }) => detail.payment === "free")).toBe(true);
    expect(res.body.toolDetails.map((detail: { name: string }) => detail.name)).toEqual(res.body.tools);
    expect(res.body.errors.map((error: { code: string }) => error.code)).not.toContain("PAYMENT_REQUIRED");
    for (const paid of MCP_PAID_TOOL_NAMES) expect(MCP_TOOL_NAMES as readonly string[]).not.toContain(paid);
    expect(JSON.stringify(res.body.agentUx)).not.toContain("stem.");

    // Pinned deliberately: raising the advertised MCP revision is a protocol
    // change (published to agents and to on-chain identity records), not a side
    // effect of an SDK bump. See issue #1536.
    expect(MCP_PROTOCOL_VERSION).toBe("2025-11-25");
  });

  it("GET /mcp/pro returns the producer capability object with the x402 rail", async () => {
    const res = await request(app.getHttpServer()).get("/mcp/pro").expect(200);

    expect(res.body).toEqual(expect.objectContaining({
      surface: "pro",
      audience: "producers",
      tools: ["catalog.search", "stem.quote", "stem.download"],
      toolDetails: expect.arrayContaining([
        expect.objectContaining({ name: "stem.quote", payment: "free" }),
        expect.objectContaining({ name: "stem.download", payment: "x402" }),
      ]),
      payment: expect.objectContaining({
        protocol: "x402",
        enabled: false,
        retryHeaders: ["PAYMENT-SIGNATURE", "X-PAYMENT"],
      }),
      endpoints: expect.objectContaining({
        mcp: "/mcp/pro",
        listenerMcp: "/mcp",
        storefront: "/api/storefront/stems",
        x402Info: "/api/stems/{stemId}/x402/info",
      }),
      errors: expect.arrayContaining([
        expect.objectContaining({
          code: "PAYMENT_REQUIRED",
          recovery: expect.stringContaining("stem.quote"),
        }),
      ]),
    }));
  });

  it("keeps paying tools off the listener endpoint and sessions on their own endpoint", async () => {
    const init = await request(app.getHttpServer())
      .post("/mcp")
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        id: 40,
        method: "initialize",
        params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "jest", version: "0.0.1" } },
      })
      .expect(200);
    const sessionId = init.headers["mcp-session-id"];
    expect(init.body.result.instructions).toContain("no paid tools");
    await request(app.getHttpServer())
      .post("/mcp")
      .set("mcp-session-id", sessionId)
      .set("Accept", "application/json, text/event-stream")
      .send({ jsonrpc: "2.0", method: "notifications/initialized" })
      .expect(202);

    const tools = await request(app.getHttpServer())
      .post("/mcp")
      .set("mcp-session-id", sessionId)
      .set("Accept", "application/json, text/event-stream")
      .send({ jsonrpc: "2.0", id: 41, method: "tools/list" })
      .expect(200);
    const names = tools.body.result.tools.map((tool: { name: string }) => tool.name);
    expect(names).toContain("catalog_search");
    expect(names).not.toContain("stem_quote");
    expect(names).not.toContain("stem_download");

    const quote = await request(app.getHttpServer())
      .post("/mcp")
      .set("mcp-session-id", sessionId)
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        id: 42,
        method: "tools/call",
        params: { name: "stem.quote", arguments: { stemId: "stem_1" } },
      })
      .expect(200);
    expect(quote.body.error ?? quote.body.result?.isError).toBeTruthy();
    expect(mockStemService.quote).not.toHaveBeenCalled();

    // A listener session id is unknown on the producer endpoint: the call is
    // answered on its own, with the producer endpoint's tools only (#1536).
    const proTools = await request(app.getHttpServer())
      .post("/mcp/pro")
      .set("mcp-session-id", sessionId)
      .set("Accept", "application/json, text/event-stream")
      .send({ jsonrpc: "2.0", id: 43, method: "tools/list" })
      .expect(200);
    const proNames = proTools.body.result.tools.map((tool: { name: string }) => tool.name);
    expect(proNames).toContain("stem.quote");
    expect(proNames).not.toContain("track_about");
    expect(proTools.headers["mcp-session-id"]).toBeUndefined();
  });

  it("answers a call with no session, or a session another instance holds, on its own (#1536)", async () => {
    const send = (sessionId?: string) => {
      const req = request(app.getHttpServer()).post("/mcp").set("Accept", "application/json, text/event-stream");
      return (sessionId ? req.set("mcp-session-id", sessionId) : req).send({
        jsonrpc: "2.0",
        id: 80,
        method: "tools/call",
        params: { name: "catalog_search", arguments: { query: "horizon" } },
      });
    };
    for (const sessionId of [undefined, "made-on-another-instance"]) {
      const res = await send(sessionId).expect(200);
      expect(res.body.result.structuredContent.items[0]).toMatchObject({ id: "rel_1" });
      expect(res.headers["mcp-session-id"]).toBeUndefined();
    }
  });

  it("lists listener tools under names every assistant accepts and answers both spellings (ChatGPT)", async () => {
    const send = (body: unknown, sessionId?: string) => {
      const req = request(app.getHttpServer()).post("/mcp").set("Accept", "application/json, text/event-stream");
      return (sessionId ? req.set("mcp-session-id", sessionId) : req).send(body as object);
    };
    const init = await send({
      jsonrpc: "2.0",
      id: 60,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "openai-mcp", version: "1.0.0" } },
    }).expect(200);
    const sessionId = init.headers["mcp-session-id"];
    // The instructions name tools the way the list does.
    expect(init.body.result.instructions).toContain("catalog_search");
    expect(init.body.result.instructions).not.toMatch(/\bcatalog\.search\b/);
    await send({ jsonrpc: "2.0", method: "notifications/initialized" }, sessionId).expect(202);

    const list = await send({ jsonrpc: "2.0", id: 61, method: "tools/list" }, sessionId).expect(200);
    const tools = list.body.result.tools as Array<{ name: string; description: string; securitySchemes: unknown }>;
    expect(tools.map((tool) => tool.name).sort()).toEqual(
      (MCP_TOOL_NAMES as readonly string[])
        .filter((name) => tools.some((tool) => tool.name === name.replace(/\./g, "_")))
        .map((name) => name.replace(/\./g, "_"))
        .sort(),
    );
    for (const tool of tools) {
      expect(tool.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
      expect(tool.description).not.toMatch(/\b(catalog|track)\.(search|about|card)\b/);
    }
    const search = tools.find((tool) => tool.name === "catalog_search")!;
    expect(search.securitySchemes).toEqual([{ type: "noauth" }, { type: "oauth2", scopes: [] }]);

    for (const [id, name] of [[62, "catalog_search"], [63, "catalog.search"]] as const) {
      const call = await send(
        { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: { query: "horizon", limit: 1 } } },
        sessionId,
      ).expect(200);
      expect(call.body.result.isError).toBeFalsy();
      expect(call.body.result.structuredContent.items[0].id).toBe("rel_1");
    }
  });

  it("serves the model vocabulary without sign-in on both endpoints (#2851)", async () => {
    for (const path of ["/mcp", "/mcp/pro"]) {
      const init = await request(app.getHttpServer())
        .post(path)
        .set("Accept", "application/json, text/event-stream")
        .send({
          jsonrpc: "2.0",
          id: 50,
          method: "initialize",
          params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "jest", version: "0.0.1" } },
        })
        .expect(200);
      const sessionId = init.headers["mcp-session-id"];
      await request(app.getHttpServer())
        .post(path)
        .set("mcp-session-id", sessionId)
        .set("Accept", "application/json, text/event-stream")
        .send({ jsonrpc: "2.0", method: "notifications/initialized" })
        .expect(202);

      const list = await request(app.getHttpServer())
        .post(path)
        .set("mcp-session-id", sessionId)
        .set("Accept", "application/json, text/event-stream")
        .send({ jsonrpc: "2.0", id: 51, method: "resources/list" })
        .expect(200);
      expect(list.body.result.resources.map((resource: { uri: string }) => resource.uri)).toContain(MODEL_VOCABULARY_RESOURCE_URI);

      const read = await request(app.getHttpServer())
        .post(path)
        .set("mcp-session-id", sessionId)
        .set("Accept", "application/json, text/event-stream")
        .send({ jsonrpc: "2.0", id: 52, method: "resources/read", params: { uri: MODEL_VOCABULARY_RESOURCE_URI } })
        .expect(200);
      const vocabulary = JSON.parse(read.body.result.contents[0].text);
      const status = vocabulary.fields.find((field: { field: string }) => field.field === "release.status");
      expect(status.values.map((value: { value: string }) => value.value)).toContain("published");
      expect(vocabulary.entities.find((entity: { table: string }) => entity.table === "Session").name).toBe("budget session");
    }
  });

  it("serves catalog.search through Streamable HTTP MCP", async () => {
    const init = await request(app.getHttpServer())
      .post("/mcp")
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: {
            name: "jest",
            version: "0.0.1",
          },
        },
      })
      .expect(200);

    const sessionId = init.headers["mcp-session-id"];
    expect(sessionId).toEqual(expect.any(String));
    expect(init.body.result.serverInfo).toEqual({
      name: "resonate-mcp",
      version: "0.1.0",
    });

    await request(app.getHttpServer())
      .post("/mcp")
      .set("mcp-session-id", sessionId)
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        method: "notifications/initialized",
      })
      .expect(202);

    const tools = await request(app.getHttpServer())
      .post("/mcp")
      .set("mcp-session-id", sessionId)
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
      })
      .expect(200);

    expect(tools.body.result.tools).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "catalog_search",
          annotations: expect.objectContaining({ readOnlyHint: true }),
        }),
      ]),
    );

    const call = await request(app.getHttpServer())
      .post("/mcp")
      .set("mcp-session-id", sessionId)
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "catalog.search",
          arguments: {
            query: "horizon",
            limit: 5,
          },
        },
      })
      .expect(200);

    expect(mockCatalogService.searchMcpCatalog).toHaveBeenCalledWith(
      "horizon",
      5,
    );

    // An oversized search phrase is refused by the tool's input schema.
    mockCatalogService.searchMcpCatalog.mockClear();
    const oversized = await request(app.getHttpServer())
      .post("/mcp")
      .set("mcp-session-id", sessionId)
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "catalog.search", arguments: { query: "x".repeat(201) } },
      })
      .expect(200);
    expect(oversized.body.error ?? oversized.body.result?.isError).toBeTruthy();
    expect(mockCatalogService.searchMcpCatalog).not.toHaveBeenCalled();
    expect(call.body.result.structuredContent.items[0]).toEqual(
      expect.objectContaining({
        id: "rel_1",
        licensable: true,
        deeplink: "http://localhost:3001/release/rel_1",
        availableActions: expect.arrayContaining([
          expect.objectContaining({ action: "show_card", tool: "catalog.card" }),
        ]),
      }),
    );
    expect(call.body.result.structuredContent).toEqual(
      expect.objectContaining({
        summary: expect.stringContaining("Found 1 public release"),
        availableActions: expect.arrayContaining([
          expect.objectContaining({ action: "show_card" }),
        ]),
      }),
    );
    // The listener endpoint never points at paid stems (#2821).
    expect(JSON.stringify(call.body.result.structuredContent)).not.toContain("storefront");
  });

  it("serves stem.quote and recoverable stem.download payment errors", async () => {
    const init = await request(app.getHttpServer())
      .post("/mcp/pro")
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        id: 20,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: {
            name: "jest",
            version: "0.0.1",
          },
        },
      })
      .expect(200);

    const sessionId = init.headers["mcp-session-id"];
    await request(app.getHttpServer())
      .post("/mcp/pro")
      .set("mcp-session-id", sessionId)
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        method: "notifications/initialized",
      })
      .expect(202);

    const quote = await request(app.getHttpServer())
      .post("/mcp/pro")
      .set("mcp-session-id", sessionId)
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        id: 21,
        method: "tools/call",
        params: {
          name: "stem.quote",
          arguments: {
            stemId: "stem_1",
            licenseType: "remix",
          },
        },
      })
      .expect(200);

    expect(mockStemService.quote).toHaveBeenCalledWith("stem_1", "remix");
    expect(quote.body.result.structuredContent).toEqual(
      expect.objectContaining({
        stemId: "stem_1",
        licenseType: "remix",
        priceUsdc: "5",
        summary: expect.stringContaining("Quote 5 USDC"),
        availableActions: expect.arrayContaining([
          expect.objectContaining({ action: "download_after_payment" }),
        ]),
        rights: expect.objectContaining({
          licenseType: "remix",
          stemId: "stem_1",
        }),
        policy: expect.objectContaining({
          paymentRequired: true,
          proofRequiredForDownload: true,
        }),
        paymentChallenge: expect.objectContaining({ scheme: "x402" }),
      }),
    );

    const download = await request(app.getHttpServer())
      .post("/mcp/pro")
      .set("mcp-session-id", sessionId)
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        id: 22,
        method: "tools/call",
        params: {
          name: "stem.download",
          arguments: {
            stemId: "stem_1",
            licenseType: "remix",
          },
        },
      })
      .expect(200);

    expect(mockStemService.download).toHaveBeenCalledWith(
      "stem_1",
      "remix",
      undefined,
    );
    expect(download.body.result.isError).toBe(true);
    expect(download.body.result.structuredContent).toEqual(
      expect.objectContaining({
        code: "PAYMENT_REQUIRED",
      }),
    );
  });

  it("maps MCP tool failures to stable error responses", async () => {
    mockStemService.quote.mockRejectedValueOnce(
      new McpToolError("RESOURCE_NOT_FOUND", "Stem missing", {
        stemId: "missing_stem",
      }),
    );

    const init = await request(app.getHttpServer())
      .post("/mcp/pro")
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        id: 30,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: {
            name: "jest",
            version: "0.0.1",
          },
        },
      })
      .expect(200);

    const sessionId = init.headers["mcp-session-id"];
    await request(app.getHttpServer())
      .post("/mcp/pro")
      .set("mcp-session-id", sessionId)
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        method: "notifications/initialized",
      })
      .expect(202);

    const call = await request(app.getHttpServer())
      .post("/mcp/pro")
      .set("mcp-session-id", sessionId)
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        id: 31,
        method: "tools/call",
        params: {
          name: "stem.quote",
          arguments: {
            stemId: "missing_stem",
            licenseType: "personal",
          },
        },
      })
      .expect(200);

    expect(call.body.result).toEqual(
      expect.objectContaining({
        isError: true,
        structuredContent: expect.objectContaining({
          code: "RESOURCE_NOT_FOUND",
          message: "Stem missing",
          recovery: expect.stringContaining("Re-run discovery"),
          context: { stemId: "missing_stem" },
        }),
      }),
    );
  });

  it("bounds retained MCP sessions", async () => {
    (app.get(McpService) as any).maxSessions = 1;

    const initialize = async (id: number) =>
      request(app.getHttpServer())
        .post("/mcp")
        .set("Accept", "application/json, text/event-stream")
        .send({
          jsonrpc: "2.0",
          id,
          method: "initialize",
          params: {
            protocolVersion: "2025-11-25",
            capabilities: {},
            clientInfo: {
              name: "jest",
              version: "0.0.1",
            },
          },
        })
        .expect(200);

    const first = await initialize(10);
    const second = await initialize(11);

    expect(first.headers["mcp-session-id"]).toEqual(expect.any(String));
    expect(second.headers["mcp-session-id"]).toEqual(expect.any(String));
    expect(second.headers["mcp-session-id"]).not.toBe(
      first.headers["mcp-session-id"],
    );

    // The evicted session's calls are still answered, one by one (#1536).
    const evicted = await request(app.getHttpServer())
      .post("/mcp")
      .set("mcp-session-id", first.headers["mcp-session-id"])
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        id: 12,
        method: "tools/list",
      })
      .expect(200);
    expect(evicted.body.result.tools.length).toBeGreaterThan(0);
    expect(evicted.headers["mcp-session-id"]).toBeUndefined();
  });
});
