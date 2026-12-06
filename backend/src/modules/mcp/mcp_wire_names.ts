import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { MCP_TOOL_NAMES } from "./mcp.constants";
import { MCP_TOOL_SCOPES } from "./mcp_tool_scopes";

/**
 * Tool names as assistants see them (#2903).
 *
 * Resonate names its tools `area.action` (`catalog.search`). Model providers
 * only accept tool names made of letters, digits, `_` and `-`, so some hosts
 * rename dotted tools and others refuse to list them at all. The listener
 * endpoint therefore lists each tool as `area_action` (`catalog_search`) and
 * accepts both spellings in `tools/call`. Inside the server, scopes, metrics
 * and the code keep the dotted name.
 *
 * Each listed tool also says how it signs in (`securitySchemes`): public
 * tools work with or without a listener, the others need the listener's
 * OAuth consent for one scope. Hosts that support per-tool sign-in use it to
 * show "Connect" at the right moment.
 */

const LISTENER_TOOLS = MCP_TOOL_NAMES as readonly string[];

/** `catalog.search` → `catalog_search`. */
export function wireToolName(name: string): string {
  return name.replace(/\./g, "_");
}

const INTERNAL_BY_WIRE = new Map(LISTENER_TOOLS.map((name) => [wireToolName(name), name]));

/** Either spelling of a listener tool → its dotted name; anything else unchanged. */
export function internalToolName(name: string): string {
  return INTERNAL_BY_WIRE.get(name) ?? name;
}

// Longest first, so `playlist.add_tracks` wins over any shorter prefix.
const DOTTED_NAME_PATTERN = new RegExp(
  `(?<![\\w.])(${[...LISTENER_TOOLS]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|")})(?![\\w])`,
  "g",
);

/** Rewrites tool names mentioned in text (descriptions, instructions) to the listed spelling. */
export function wireText(text: string): string {
  return text.replace(DOTTED_NAME_PATTERN, (name) => wireToolName(name));
}

export type SecurityScheme = { type: "noauth" } | { type: "oauth2"; scopes: string[] };

/** How a listener tool signs in: public tools take both, scoped tools need OAuth. */
export function securitySchemesFor(name: string): SecurityScheme[] {
  const scope = MCP_TOOL_SCOPES[internalToolName(name)];
  return scope ? [{ type: "oauth2", scopes: [scope] }] : [{ type: "noauth" }, { type: "oauth2", scopes: [] }];
}

type JsonRpcMessage = { method?: unknown; params?: { name?: unknown } };

/**
 * Turns the listed spelling in `tools/call` requests back into the dotted
 * name, in place, before scopes are checked. Accepts one message or a batch.
 */
export function normalizeToolCallNames(body: unknown): void {
  const messages: JsonRpcMessage[] = Array.isArray(body)
    ? body
    : body && typeof body === "object"
      ? [body as JsonRpcMessage]
      : [];
  for (const message of messages) {
    if (message?.method !== "tools/call" || !message.params || typeof message.params.name !== "string") continue;
    message.params.name = internalToolName(message.params.name);
  }
}

/** A JSON schema whose descriptions name tools the way the list does. */
function wireSchema(schema: unknown): unknown {
  return JSON.parse(wireText(JSON.stringify(schema)));
}

type ListedTool = { name: string; description?: string; [key: string]: unknown };

/** The `tools/list` result as assistants should see it. */
export function toWireToolList<T extends { tools: ListedTool[] }>(result: T): T {
  return {
    ...result,
    tools: result.tools.map((tool) => ({
      ...tool,
      name: wireToolName(tool.name),
      ...(typeof tool.description === "string" ? { description: wireText(tool.description) } : {}),
      ...(tool.inputSchema ? { inputSchema: wireSchema(tool.inputSchema) } : {}),
      ...(tool.outputSchema ? { outputSchema: wireSchema(tool.outputSchema) } : {}),
      securitySchemes: securitySchemesFor(tool.name),
    })),
  };
}

type RequestHandler = (request: unknown, extra: unknown) => Promise<unknown>;

/**
 * Lists the server's tools under their listed spelling. Call after every tool
 * is registered. The SDK keeps its handlers in a private map; if that ever
 * changes this throws, so the tests catch it rather than assistants.
 */
export function installWireToolNames(server: McpServer): void {
  const handlers = (server.server as unknown as { _requestHandlers?: Map<string, RequestHandler> })._requestHandlers;
  const original = handlers?.get("tools/list");
  if (!original) throw new Error("MCP SDK changed: no tools/list handler to wrap");
  server.server.setRequestHandler(ListToolsRequestSchema, async (request, extra) =>
    toWireToolList((await original(request, extra)) as { tools: ListedTool[] }) as never,
  );
}
