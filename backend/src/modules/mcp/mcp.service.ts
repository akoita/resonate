import { installWireToolNames, normalizeToolCallNames, wireText } from "./mcp_wire_names";
import { MODEL_VOCABULARY } from "../shared/model_vocabulary";
import { Injectable, Logger, type OnModuleDestroy, Optional } from "@nestjs/common";
import { randomUUID } from "crypto";
import type { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { prisma } from "../../db/prisma";
import { CatalogService } from "../catalog/catalog.service";
import { AgentObservabilityService } from "../agents/agent_observability.service";
import { PaymentsService } from "../payments/payments.service";
import { X402Config } from "../x402/x402.config";
import {
  buildMcpAgentUx,
  buildMcpPaymentCapabilities,
} from "./mcp.capabilities";
import {
  MCP_CAPABILITY_SCHEMA_VERSION,
  MCP_ENDPOINT_PATHS,
  MCP_ERROR_DETAILS,
  MCP_ERROR_RECOVERY,
  MCP_LICENSE_TIERS,
  MCP_PRO_ERROR_DETAILS,
  MCP_PRO_TOOL_DETAILS,
  MCP_PRO_TOOL_NAMES,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_INFO,
  MCP_TOOL_DETAILS,
  MCP_TOOL_NAMES,
  MODEL_VOCABULARY_RESOURCE_URI,
  type McpSurface,
} from "./mcp.constants";
import { McpStemService, McpToolError } from "./mcp-stem.service";
import { AssistantOAuthService } from "../assistant_auth/assistant_oauth.service";
import { scopedToolCalls } from "./mcp_tool_scopes";
import { McpListenerToolsService } from "./mcp-listener-tools.service";
import { agentRulesInstructions, buildAgentRules } from "./agent_rules";
import { runInCatalogScope } from "../../db/catalog_scope";
import { CatalogAccessService } from "../catalog_access/catalog_access.service";

const licenseTypeSchema = z.enum(MCP_LICENSE_TIERS);
/**
 * Input stays a plain string so a tier that is not sold (business use, #3133)
 * gets the LICENSE_UNAVAILABLE refusal with its reason, not a schema error.
 */
const licenseTypeInputSchema = z
  .string()
  .max(32)
  .describe(
    "License tier: personal or remix. Business use (adverts, films, branded content) is by request to the artist and is not sold here.",
  );
const stemSourceSchema = z.object({
  source: z.enum(["separated", "official"]),
  label: z.string(),
  description: z.string(),
  separationModel: z.string().nullable(),
  lossless: z.boolean(),
});
const availableActionSchema = z.object({
  action: z.string(),
  description: z.string(),
  tool: z.string().optional(),
  method: z.string().optional(),
  href: z.string().optional(),
  requiresPayment: z.boolean().optional(),
});
const docsLinksSchema = z.object({
  mcp: z.string(),
  x402: z.string().optional(),
  externalAgentContract: z.string(),
  storefront: z.string().optional(),
});

type McpSession = {
  /** The endpoint that opened the session; a session id never crosses endpoints (#2821). */
  surface: McpSurface;
  server: McpServer;
  transport: StreamableHTTPServerTransport;
  createdAt: number;
  lastSeenAt: number;
};

/** Input bounds for the public MCP tools: a search phrase, an id, a payment proof. */
const MCP_QUERY_MAX_LENGTH = 200;
const MCP_ID_MAX_LENGTH = 100;
const MCP_PAYMENT_PROOF_MAX_LENGTH = 16_384;

@Injectable()
export class McpService implements OnModuleDestroy {
  private readonly logger = new Logger(McpService.name);
  private readonly sessions = new Map<string, McpSession>();
  private readonly maxSessions = 100;
  private readonly sessionTtlMs = 5 * 60 * 1000;

  constructor(
    private readonly catalogService: CatalogService,
    private readonly stemService: McpStemService,
    @Optional()
    private readonly x402Config?: X402Config,
    @Optional()
    private readonly paymentsService?: PaymentsService,
    @Optional()
    private readonly observability?: AgentObservabilityService,
    @Optional()
    private readonly assistantAuth?: AssistantOAuthService,
    @Optional()
    private readonly listenerTools?: McpListenerToolsService,
    @Optional()
    private readonly catalogAccess?: CatalogAccessService,
  ) {}

  async onModuleDestroy() {
    await Promise.all(
      [...this.sessions.keys()].map((sessionId) =>
        this.disposeSession(sessionId),
      ),
    );
  }

  /**
   * `GET /mcp` (listener endpoint, free tools only) or `GET /mcp/pro`
   * (producer endpoint, stem licences over x402) (#2821).
   */
  getCapabilities(surface: McpSurface = "listener") {
    const common = {
      schemaVersion: MCP_CAPABILITY_SCHEMA_VERSION,
      protocolVersion: MCP_PROTOCOL_VERSION,
      serverInfo: MCP_SERVER_INFO,
      surface,
      licenseTiers: [...MCP_LICENSE_TIERS],
      agentRules: buildAgentRules(),
    };
    if (surface === "pro") {
      const payment = buildMcpPaymentCapabilities(
        this.x402Config,
        this.x402Config
          ? this.paymentsService?.getPaymentAssets(this.x402Config.chainId).assets
          : undefined,
      );
      return {
        ...common,
        audience: "producers",
        tools: [...MCP_PRO_TOOL_NAMES],
        toolDetails: [...MCP_PRO_TOOL_DETAILS],
        payment,
        endpoints: {
          mcp: MCP_ENDPOINT_PATHS.pro,
          listenerMcp: MCP_ENDPOINT_PATHS.listener,
          wellKnown: "/.well-known/mcp.json",
          openapi: "/openapi.json",
          storefront: "/api/storefront/stems",
          x402Info: "/api/stems/{stemId}/x402/info",
          x402Download: "/api/stems/{stemId}/x402",
        },
        docs: {
          mcp: "docs/architecture/mcp_server.md",
          x402: "docs/architecture/x402_payments.md",
          externalAgentUx:
            "docs/strategy/external_agent_application_ux_implementation_plan.md",
          registry: "docs/architecture/x402_registry_registration.md",
        },
        errors: [...MCP_PRO_ERROR_DETAILS],
        agentUx: buildMcpAgentUx("pro"),
      };
    }
    return {
      ...common,
      audience: "listeners",
      tools: [...MCP_TOOL_NAMES],
      toolDetails: [...MCP_TOOL_DETAILS],
      // The listener endpoint never takes payment (ADR-TE-9); producers use /mcp/pro.
      payment: { enabled: false, producerEndpoint: MCP_ENDPOINT_PATHS.pro },
      endpoints: {
        mcp: MCP_ENDPOINT_PATHS.listener,
        producerMcp: MCP_ENDPOINT_PATHS.pro,
        wellKnown: "/.well-known/mcp.json",
        openapi: "/openapi.json",
      },
      docs: {
        mcp: "docs/architecture/mcp_server.md",
        externalAgentUx:
          "docs/strategy/external_agent_application_ux_implementation_plan.md",
      },
      errors: [...MCP_ERROR_DETAILS],
      agentUx: buildMcpAgentUx("listener"),
    };
  }

  /**
   * Assistant sign-in (#2807): checks the bearer token, refuses scoped tool
   * calls the token does not allow, and hands the listener to the tools as the
   * request's `auth`. Returns false when it has already answered.
   */
  private async authorizeRequest(req: Request, res: Response): Promise<boolean> {
    const check = this.assistantAuth
      ? await this.assistantAuth.checkBearer(req.headers.authorization)
      : ({ status: "none" } as const);
    if (check.status === "invalid") {
      if (this.assistantAuth) {
        res.setHeader("WWW-Authenticate", this.assistantAuth.wwwAuthenticate({ error: "invalid_token" }));
      }
      res.status(401).json(this.jsonRpcError(`Unauthorized: ${check.reason}`, null));
      return false;
    }
    if (check.status === "rate_limited") {
      res.setHeader("Retry-After", String(check.retryAfterSeconds));
      res.status(429).json(this.jsonRpcError("Too many requests from this assistant; try again shortly.", null));
      return false;
    }

    for (const call of scopedToolCalls(req.body)) {
      if (check.status !== "ok") {
        await countRefusedCall(call.tool, null);
        if (this.assistantAuth?.enabled) {
          res.setHeader("WWW-Authenticate", this.assistantAuth.wwwAuthenticate({ scope: call.scope }));
        }
        res.status(401).json(this.jsonRpcError(`Unauthorized: ${call.tool} needs the listener to sign in (scope ${call.scope}).`, null));
        return false;
      }
      if (!check.principal.scopes.includes(call.scope)) {
        await countRefusedCall(call.tool, check.principal.clientId);
        res.setHeader(
          "WWW-Authenticate",
          this.assistantAuth!.wwwAuthenticate({ error: "insufficient_scope", scope: call.scope }),
        );
        res.status(403).json(this.jsonRpcError(`Forbidden: ${call.tool} needs the ${call.scope} scope.`, null));
        return false;
      }
    }

    if (check.status === "ok") {
      const { principal } = check;
      (req as Request & { auth?: unknown }).auth = {
        token: principal.token,
        clientId: principal.clientId,
        scopes: principal.scopes,
        expiresAt: principal.expiresAt,
        extra: { userId: principal.userId, connectionId: principal.connectionId },
      };
    }
    return true;
  }

  async handlePost(req: Request, res: Response, surface: McpSurface = "listener") {
    const sessionId = this.getSessionId(req);
    const now = Date.now();
    await this.pruneExpiredSessions(now);

    try {
      // Assistant sign-in guards the listener endpoint only; the producer
      // endpoint has no listener tools and pays per call with x402.
      // Hosts list our tools as `catalog_search`; scopes and tools use `catalog.search`.
      if (surface === "listener") normalizeToolCallNames(req.body);
      if (surface === "listener" && !(await this.authorizeRequest(req, res))) {
        return;
      }

      // #2836: an assistant signed in for a listener sees what that listener
      // sees. The bearer here is an assistant token, not a session token, so
      // the global interceptor scoped this request as signed out.
      const assistantUserId = (req as Request & { auth?: { extra?: { userId?: unknown } } }).auth?.extra?.userId;
      if (typeof assistantUserId === "string" && assistantUserId && this.catalogAccess) {
        const scope = await this.catalogAccess.scopeFor(assistantUserId, null);
        await runInCatalogScope(scope, () => this.dispatchPost(req, res, surface, sessionId, now));
        return;
      }
      await this.dispatchPost(req, res, surface, sessionId, now);
    } catch (error) {
      this.logger.error(
        `MCP POST failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      if (!res.headersSent) {
        res.status(500).json(this.jsonRpcError("Internal server error on Resonate's side; retry with backoff.", null));
      }
    }
  }

  private async dispatchPost(
    req: Request,
    res: Response,
    surface: McpSurface,
    sessionId: string | undefined,
    now: number,
  ): Promise<void> {
    if (sessionId) {
      const session = this.sessions.get(sessionId);
      if (session && session.surface === surface) {
        session.lastSeenAt = now;
        await session.transport.handleRequest(req, res, req.body);
        return;
      }
    }

    // A session this instance does not hold (another backend instance made
    // it, it expired, or it belongs to the other endpoint), or a call with no
    // session at all: answer this one request on its own (#1536). Sessions
    // carry no listener state (sign-in is checked on every request), so the
    // answer is the same, and the assistant does not have to start over when
    // the platform routes it to another instance.
    if (!isInitializeRequest(req.body)) {
      await this.handleStatelessRequest(req, res, surface);
      return;
    }

    await this.enforceSessionLimit();
    const server = this.createServer(surface);
    const transport = new StreamableHTTPServerTransport({
      enableJsonResponse: true,
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (initializedSessionId) => {
        const initializedAt = Date.now();
        this.sessions.set(initializedSessionId, {
          surface,
          server,
          transport,
          createdAt: initializedAt,
          lastSeenAt: initializedAt,
        });
      },
      onsessionclosed: (closedSessionId) => {
        void this.disposeSession(closedSessionId);
      },
    });

    transport.onclose = () => {
      const initializedSessionId = transport.sessionId;
      if (initializedSessionId) {
        void this.disposeSession(initializedSessionId);
      }
    };

    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }

  /** One request, answered by a server made for it and closed after it (#1536). */
  private async handleStatelessRequest(req: Request, res: Response, surface: McpSurface): Promise<void> {
    const server = this.createServer(surface);
    const transport = new StreamableHTTPServerTransport({
      enableJsonResponse: true,
      sessionIdGenerator: undefined,
    });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }

  async handleSessionRequest(req: Request, res: Response, surface: McpSurface = "listener") {
    const sessionId = this.getSessionId(req);
    await this.pruneExpiredSessions(Date.now());
    if (!sessionId) {
      res.status(400).send("Missing mcp-session-id header: send an initialize request first and reuse the session id it returns.");
      return;
    }

    const session = this.sessions.get(sessionId);
    if (!session || session.surface !== surface) {
      res.status(404).send("Unknown or expired MCP session for this endpoint: send a new initialize request.");
      return;
    }

    session.lastSeenAt = Date.now();
    await session.transport.handleRequest(req, res);
  }

  private createServer(surface: McpSurface) {
    const server = new McpServer(MCP_SERVER_INFO, {
      capabilities: {
        tools: {},
      },
      // The published agent rules (#2811), in every initialize response.
      instructions:
        surface === "listener"
          ? wireText(agentRulesInstructions(undefined, surface))
          : agentRulesInstructions(undefined, surface),
    });

    server.registerTool(
      "catalog.search",
      {
        title: "Search Catalog",
        description:
          "Search public Resonate releases by title, artist, genre, mood or track title, in the listener's own words. When nothing matches, a word for the feel (calm, upbeat, for the gym) is answered with tracks measured at that energy, and each result says so. Each release lists its public tracks with their ids. To play a result, call catalog.card with its release or track id: it plays in the chat.",
        inputSchema: {
          query: z
            .string()
            .max(MCP_QUERY_MAX_LENGTH)
            .describe("Search text for releases, artists, genres, or tracks."),
          limit: z
            .number()
            .int()
            .min(1)
            .max(25)
            .optional()
            .describe("Maximum number of releases to return. Defaults to 10."),
        },
        outputSchema: {
          summary: z.string(),
          availableActions: z.array(availableActionSchema),
          docs: docsLinksSchema,
          items: z.array(
            z.object({
              id: z.string(),
              title: z.string(),
              artist: z.string(),
              artistId: z
                .string()
                .nullable()
                .describe("The credited artist's profile id: pass it to artist.about. Null when no single profile stands behind the name."),
              genre: z.string().nullable(),
              moods: z.array(z.string()),
              releaseDate: z.string().nullable(),
              artworkUrl: z.string().nullable(),
              trackCount: z.number().int(),
              licensable: z.boolean(),
              deeplink: z.string(),
              tracks: z
                .array(z.object({ id: z.string(), title: z.string(), artist: z.string() }))
                .describe("Public tracks in release order: pass a track id to playback.play, catalog.card or focus.start."),
              reason: z
                .string()
                .optional()
                .describe("Set when the release was picked for how it feels (the artist's mood tag or measured energy), not by its title or genre: say this to the listener."),
              availableActions: z.array(availableActionSchema),
            }),
          ),
        },
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async ({ query, limit }) => {
        // The search text is typed by a person: trace its length, never its words (#2808).
        return this.traceMcpTool("catalog.search", { queryLength: query.length, limit }, async () => {
          const result = await this.catalogService.searchMcpCatalog(
            query,
            limit ?? 10,
          );
          const enhancedResult = this.enhanceCatalogSearchResult(result, surface);

          return {
            structuredContent: enhancedResult,
            content: [
              {
                type: "text",
                text: JSON.stringify(enhancedResult, null, 2),
              },
            ],
          };
        });
      },
    );

    // What model values mean (#2851): public, on both endpoints.
    server.registerResource(
      "resonate-vocabulary",
      MODEL_VOCABULARY_RESOURCE_URI,
      {
        title: "Resonate vocabulary",
        description:
          "What Resonate's entities are and what each status and artist choice means, in plain words. No sign-in needed.",
        mimeType: "application/json",
      },
      async (uri) => ({
        contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(MODEL_VOCABULARY, null, 2) }],
      }),
    );

    if (surface === "pro") {
      this.registerStemTools(server);
      return server;
    }

    if (this.listenerTools) {
      this.listenerTools.registerPublicTools(server);
      this.listenerTools.registerCard(server);
      if (this.assistantAuth?.enabled) {
        this.listenerTools.registerSignedInTools(server);
      }
    }
    installWireToolNames(server);

    return server;
  }

  /** Producer tools (#2821): only on `/mcp/pro`, never on the listener endpoint. */
  private registerStemTools(server: McpServer) {
    server.registerTool(
      "stem.quote",
      {
        title: "Quote Stem License",
        description:
          "For producers licensing stems (not needed to listen): return a USDC quote and x402 payment challenge for a stem license.",
        inputSchema: {
          stemId: z.string().max(MCP_ID_MAX_LENGTH).describe("Resonate stem ID to quote."),
          licenseType: licenseTypeInputSchema.optional(),
        },
        outputSchema: {
          summary: z.string(),
          stemId: z.string(),
          licenseType: licenseTypeSchema,
          priceUsdc: z.string(),
          expiresAt: z.string(),
          availableActions: z.array(availableActionSchema),
          rights: z.object({
            licenseType: licenseTypeSchema,
            stemId: z.string(),
            artist: z.string().nullable(),
            trackTitle: z.string().nullable(),
            releaseTitle: z.string().nullable(),
            usage: z.string(),
            terms: z.string().nullable(),
            attribution: z.string(),
            constraints: z.array(z.string()),
          }),
          policy: z.object({
            paymentRequired: z.boolean(),
            proofRequiredForDownload: z.boolean(),
            quoteExpiresAt: z.string(),
            retry: z.string(),
            publicRouter: z.boolean(),
          }),
          docs: docsLinksSchema,
          paymentChallenge: z.object({
            scheme: z.literal("x402"),
            facilitatorUrl: z.string(),
            paymentRequirements: z.record(z.string(), z.unknown()),
          }),
          stem: z.object({
            title: z.string().nullable(),
            type: z.string(),
            trackTitle: z.string().nullable(),
            artist: z.string().nullable(),
            releaseTitle: z.string().nullable(),
            mimeType: z.string(),
            source: stemSourceSchema.nullable(),
          }),
        },
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        },
      },
      async ({ stemId, licenseType }) => {
        return this.traceMcpTool("stem.quote", { stemId, licenseType }, async () => {
          try {
            const result = await this.stemService.quote(
              stemId,
              licenseType ?? "personal",
            );
            return {
              structuredContent: result,
              content: [
                {
                  type: "text",
                  text: JSON.stringify(result, null, 2),
                },
              ],
            };
          } catch (error) {
            if (error instanceof McpToolError) {
              return this.toolError(
                error.code,
                error.message,
                error.context,
              );
            }
            return this.toolError(
              "QUOTE_FAILED",
              error instanceof Error ? error.message : String(error),
            );
          }
        });
      },
    );

    server.registerTool(
      "stem.download",
      {
        title: "Download Paid Stem",
        description:
          "For producers licensing stems (not needed to listen): validate an x402 payment proof and return the purchased stem as an MCP resource.",
        inputSchema: {
          stemId: z.string().max(MCP_ID_MAX_LENGTH).describe("Resonate stem ID to download."),
          licenseType: licenseTypeInputSchema.optional(),
          paymentProof: z
            .string()
            .max(MCP_PAYMENT_PROOF_MAX_LENGTH)
            .optional()
            .describe(
              "x402 PAYMENT-SIGNATURE or legacy X-PAYMENT proof returned by the payment client.",
            ),
        },
        outputSchema: {
          summary: z.string(),
          stemId: z.string(),
          licenseType: licenseTypeSchema,
          receiptId: z.string(),
          availableActions: z.array(availableActionSchema),
          receiptVerification: z.object({
            receiptId: z.string(),
            encodedReceiptPresent: z.boolean(),
            paymentProofSha256: z.string().nullable(),
            settlementStatus: z.string(),
            licenseKey: licenseTypeSchema,
            paymentAsset: z.record(z.string(), z.unknown()),
            resource: z.object({
              uri: z.string(),
              mimeType: z.string(),
              bytes: z.number().int(),
            }),
            checklist: z.array(z.string()),
          }),
          docs: docsLinksSchema,
          receipt: z.record(z.string(), z.unknown()),
          resource: z.object({
            uri: z.string(),
            name: z.string(),
            mimeType: z.string(),
            bytes: z.number().int(),
          }),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: true,
        },
      },
      async ({ stemId, licenseType, paymentProof }) => {
        return this.traceMcpTool("stem.download", { stemId, licenseType, paymentProof }, async () => {
          try {
            const result = await this.stemService.download(
              stemId,
              licenseType ?? "personal",
              paymentProof,
            );
            return {
              structuredContent: result.structuredContent,
              content: result.content as any,
              isError: !result.ok,
            };
          } catch (error) {
            if (error instanceof McpToolError) {
              return this.toolError(
                error.code,
                error.message,
                error.context,
              );
            }
            return this.toolError(
              "DOWNLOAD_FAILED",
              error instanceof Error ? error.message : String(error),
            );
          }
        });
      },
    );
  }

  private enhanceCatalogSearchResult(
    result: {
      items: Array<{
        id: string;
        title: string;
        artist: string;
        licensable: boolean;
        deeplink: string;
        [key: string]: unknown;
      }>;
      matchedBy?: string;
    },
    surface: McpSurface,
  ) {
    const count = `${result.items.length} public release${result.items.length === 1 ? "" : "s"}`;
    const summary = result.matchedBy?.startsWith("measured_energy:")
      ? `No title or genre matched, so these are ${count} that fit ${result.matchedBy.split(":")[1]} energy: tagged that way by the artist, or with tracks measured at that level. Each says which in its reason; tell the listener.`
      : result.items.length === 0
        ? "Found 0 public releases matching the catalog query. Try a genre, an artist or one word for the feel (calm, upbeat)."
        : `Found ${count} matching the catalog query.`;
    if (surface === "listener") {
      // The listener endpoint points at listening actions only, never at paid
      // stems (#2821).
      return {
        // A request to play something ends on the card, not on this list.
        summary: result.items.length === 0
          ? summary
          : `${summary} To play one, call catalog.card with its release id: it plays in the chat.`,
        availableActions: [
          {
            action: "open_release",
            description: "Open a release deeplink to inspect the listener-facing page.",
          },
          {
            action: "show_card",
            description: "Play a release in the chat: show it as a player card. The default when the listener asks to play something.",
            tool: "catalog.card",
          },
        ],
        docs: {
          mcp: "docs/architecture/mcp_server.md",
          externalAgentContract: "docs/architecture/external_agent_application_contract.md",
        },
        items: result.items.map((item) => ({
          ...item,
          availableActions: [
            {
              action: "open_release",
              description: "Open this release in the Resonate web app.",
              href: item.deeplink,
            },
            {
              action: "show_card",
              description: "Show this release as a card with Play and Save (catalog.card with releaseId).",
              tool: "catalog.card",
            },
          ],
        })),
      };
    }
    return {
      summary,
      availableActions: [
        {
          action: "open_release",
          description:
            "Open a release deeplink to inspect the listener-facing page.",
        },
        {
          action: "inspect_storefront_stems",
          description:
            "Use the storefront stem APIs to find purchasable stem IDs, license tiers, quote URLs, and purchase URLs.",
          method: "GET",
          href: "/api/storefront/stems",
        },
      ],
      docs: {
        mcp: "docs/architecture/mcp_server.md",
        externalAgentContract:
          "docs/architecture/external_agent_application_contract.md",
        storefront: "docs/architecture/x402_payments.md",
      },
      items: result.items.map((item) => ({
        ...item,
        availableActions: [
          {
            action: "open_release",
            description:
              "Open this release in the Resonate web app for human review.",
            href: item.deeplink,
          },
          ...(item.licensable
            ? [
                {
                  action: "inspect_storefront_stems",
                  description:
                    "Query storefront stems to choose a concrete stem before calling stem.quote.",
                  method: "GET",
                  href: `/api/storefront/stems?q=${encodeURIComponent(item.title)}`,
                },
              ]
            : [
                {
                  action: "continue_catalog_search",
                  description:
                    "This release is not currently marked licensable; search or inspect other releases before payment planning.",
                },
              ]),
        ],
      })),
    };
  }

  private toolError(
    code: keyof typeof MCP_ERROR_RECOVERY,
    message: string,
    context?: Record<string, unknown>,
  ) {
    const structuredContent = {
      code,
      message,
      recovery: MCP_ERROR_RECOVERY[code],
      ...(context ? { context } : {}),
    };
    return {
      structuredContent,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(structuredContent, null, 2),
        },
      ],
      isError: true,
    };
  }

  private async traceMcpTool<T>(
    toolName: string,
    input: Record<string, unknown>,
    run: () => Promise<T>,
  ): Promise<T> {
    const startedAt = new Date();
    try {
      const output = await run();
      await this.observability?.traceToolCall({
        toolName,
        input,
        output,
        startedAt,
        endedAt: new Date(),
      });
      return output;
    } catch (error) {
      await this.observability?.traceToolCall({
        toolName,
        input,
        error,
        startedAt,
        endedAt: new Date(),
      });
      throw error;
    }
  }

  private getSessionId(req: Request): string | undefined {
    const header = req.headers["mcp-session-id"];
    if (Array.isArray(header)) {
      return header[0];
    }
    return header;
  }

  private async pruneExpiredSessions(now: number) {
    const expiredSessionIds = [...this.sessions.entries()]
      .filter(([, session]) => now - session.lastSeenAt > this.sessionTtlMs)
      .map(([sessionId]) => sessionId);

    await Promise.all(
      expiredSessionIds.map((sessionId) => this.disposeSession(sessionId)),
    );
  }

  private async enforceSessionLimit() {
    if (this.sessions.size < this.maxSessions) {
      return;
    }

    const [oldestSessionId] = [...this.sessions.entries()].sort(
      ([, a], [, b]) => a.lastSeenAt - b.lastSeenAt,
    )[0];
    await this.disposeSession(oldestSessionId);
  }

  private async disposeSession(sessionId: string) {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return;
    }
    this.sessions.delete(sessionId);
    await session.transport.close().catch(() => undefined);
    await session.server.close().catch(() => undefined);
  }

  private jsonRpcError(message: string, id: string | number | null) {
    return {
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message,
      },
      id,
    };
  }
}

/**
 * Counts a scoped call refused before it ran (#2824): no sign-in, or a scope
 * the listener did not allow. Per day, tool and assistant; never the listener.
 */
async function countRefusedCall(tool: string, clientId: string | null) {
  const day = new Date();
  day.setUTCHours(0, 0, 0, 0);
  const client = (clientId ?? "public").slice(0, 200);
  await prisma.assistantToolCallCount
    .upsert({
      where: { day_clientId_tool: { day, clientId: client, tool } },
      create: { day, clientId: client, tool, refused: 1 },
      update: { refused: { increment: 1 } },
    })
    .catch(() => undefined);
}
