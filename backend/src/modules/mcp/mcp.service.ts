import { Injectable, Logger, OnModuleDestroy, Optional } from "@nestjs/common";
import { randomUUID } from "crypto";
import type { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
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
  MCP_ERROR_DETAILS,
  MCP_ERROR_RECOVERY,
  MCP_LICENSE_TIERS,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_INFO,
  MCP_TOOL_DETAILS,
  MCP_TOOL_NAMES,
} from "./mcp.constants";
import { McpStemService, McpToolError } from "./mcp-stem.service";
import { AssistantOAuthService } from "../assistant_auth/assistant_oauth.service";
import { prisma } from "../../db/prisma";
import { MCP_TOOL_SCOPES, scopedToolCalls } from "./mcp_tool_scopes";

const licenseTypeSchema = z.enum(["personal", "remix", "commercial"]);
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
  ) {}

  async onModuleDestroy() {
    await Promise.all(
      [...this.sessions.keys()].map((sessionId) =>
        this.disposeSession(sessionId),
      ),
    );
  }

  getCapabilities() {
    const payment = buildMcpPaymentCapabilities(
      this.x402Config,
      this.x402Config
        ? this.paymentsService?.getPaymentAssets(this.x402Config.chainId).assets
        : undefined,
    );
    return {
      schemaVersion: MCP_CAPABILITY_SCHEMA_VERSION,
      protocolVersion: MCP_PROTOCOL_VERSION,
      serverInfo: MCP_SERVER_INFO,
      tools: [...MCP_TOOL_NAMES],
      toolDetails: [...MCP_TOOL_DETAILS],
      licenseTiers: [...MCP_LICENSE_TIERS],
      payment,
      endpoints: {
        mcp: "/mcp",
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
      errors: [...MCP_ERROR_DETAILS],
      agentUx: buildMcpAgentUx(),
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
        if (this.assistantAuth?.enabled) {
          res.setHeader("WWW-Authenticate", this.assistantAuth.wwwAuthenticate({ scope: call.scope }));
        }
        res.status(401).json(this.jsonRpcError(`Unauthorized: ${call.tool} needs the listener to sign in (scope ${call.scope}).`, null));
        return false;
      }
      if (!check.principal.scopes.includes(call.scope)) {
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

  async handlePost(req: Request, res: Response) {
    const sessionId = this.getSessionId(req);
    const now = Date.now();
    await this.pruneExpiredSessions(now);

    try {
      if (!(await this.authorizeRequest(req, res))) {
        return;
      }

      if (sessionId) {
        const session = this.sessions.get(sessionId);
        if (!session) {
          res.status(404).json(this.jsonRpcError("Unknown MCP session", null));
          return;
        }

        session.lastSeenAt = now;
        await session.transport.handleRequest(req, res, req.body);
        return;
      }

      if (!isInitializeRequest(req.body)) {
        res
          .status(400)
          .json(this.jsonRpcError("Bad Request: initialize required", null));
        return;
      }

      await this.enforceSessionLimit();
      const server = this.createServer();
      const transport = new StreamableHTTPServerTransport({
        enableJsonResponse: true,
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (initializedSessionId) => {
          const initializedAt = Date.now();
          this.sessions.set(initializedSessionId, {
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
    } catch (error) {
      this.logger.error(
        `MCP POST failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      if (!res.headersSent) {
        res.status(500).json(this.jsonRpcError("Internal server error", null));
      }
    }
  }

  async handleSessionRequest(req: Request, res: Response) {
    const sessionId = this.getSessionId(req);
    await this.pruneExpiredSessions(Date.now());
    if (!sessionId) {
      res.status(400).send("Missing MCP session ID");
      return;
    }

    const session = this.sessions.get(sessionId);
    if (!session) {
      res.status(404).send("Unknown MCP session");
      return;
    }

    session.lastSeenAt = Date.now();
    await session.transport.handleRequest(req, res);
  }

  private createServer() {
    const server = new McpServer(MCP_SERVER_INFO, {
      capabilities: {
        tools: {},
      },
    });

    server.registerTool(
      "catalog.search",
      {
        title: "Search Catalog",
        description:
          "Search public Resonate releases by title, artist, genre, or track title.",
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
              genre: z.string().nullable(),
              moods: z.array(z.string()),
              releaseDate: z.string().nullable(),
              artworkUrl: z.string().nullable(),
              trackCount: z.number().int(),
              licensable: z.boolean(),
              deeplink: z.string(),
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
        return this.traceMcpTool("catalog.search", { query, limit }, async () => {
          const result = await this.catalogService.searchMcpCatalog(
            query,
            limit ?? 10,
          );
          const enhancedResult = this.enhanceCatalogSearchResult(result);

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

    server.registerTool(
      "stem.quote",
      {
        title: "Quote Stem License",
        description:
          "Return a USDC quote and x402 payment challenge for a stem license.",
        inputSchema: {
          stemId: z.string().max(MCP_ID_MAX_LENGTH).describe("Resonate stem ID to quote."),
          licenseType: licenseTypeSchema
            .optional()
            .describe("License tier to quote. Defaults to personal."),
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
          "Validate an x402 payment proof and return the purchased stem as an MCP resource.",
        inputSchema: {
          stemId: z.string().max(MCP_ID_MAX_LENGTH).describe("Resonate stem ID to download."),
          licenseType: licenseTypeSchema
            .optional()
            .describe("License tier being purchased. Defaults to personal."),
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

    if (this.assistantAuth?.enabled) {
      this.registerListenerTools(server);
    }

    return server;
  }

  /** The listener of a signed-in call, or null when the call lacks the scope. */
  private listenerFor(
    extra: { authInfo?: { scopes?: string[]; extra?: Record<string, unknown> } },
    tool: string,
  ): string | null {
    const scope = MCP_TOOL_SCOPES[tool];
    const userId = extra.authInfo?.extra?.userId;
    if (!scope || typeof userId !== "string" || !extra.authInfo?.scopes?.includes(scope)) {
      return null;
    }
    return userId;
  }

  /** Tools that act for a signed-in listener (#2807); each needs its scope. */
  private registerListenerTools(server: McpServer) {
    server.registerTool(
      "library.playlists",
      {
        title: "List My Playlists",
        description:
          "List the signed-in listener's own playlists with their track counts. Needs assistant sign-in with the library:read scope.",
        inputSchema: {},
        outputSchema: {
          summary: z.string(),
          items: z.array(
            z.object({
              id: z.string(),
              name: z.string(),
              trackCount: z.number().int(),
              visibility: z.string(),
              updatedAt: z.string(),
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
      async (_args, extra) => {
        return this.traceMcpTool("library.playlists", {}, async () => {
          const userId = this.listenerFor(extra, "library.playlists");
          if (!userId) {
            return this.toolError(
              "SIGN_IN_REQUIRED",
              "library.playlists needs the listener to sign in with the library:read scope.",
            );
          }
          const playlists = await prisma.playlist.findMany({
            where: { userId },
            orderBy: { updatedAt: "desc" },
            take: 50,
            select: { id: true, name: true, trackIds: true, visibility: true, updatedAt: true },
          });
          const items = playlists.map((playlist) => ({
            id: playlist.id,
            name: playlist.name,
            trackCount: playlist.trackIds.length,
            visibility: playlist.visibility,
            updatedAt: playlist.updatedAt.toISOString(),
          }));
          const result = {
            summary:
              items.length === 0
                ? "You have no playlists yet."
                : `You have ${items.length} playlist${items.length === 1 ? "" : "s"}.`,
            items,
          };
          return {
            structuredContent: result,
            content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
          };
        });
      },
    );
  }

  private enhanceCatalogSearchResult(result: {
    items: Array<{
      id: string;
      title: string;
      artist: string;
      licensable: boolean;
      deeplink: string;
      [key: string]: unknown;
    }>;
  }) {
    return {
      summary: `Found ${result.items.length} public release${result.items.length === 1 ? "" : "s"} matching the catalog query.`,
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
