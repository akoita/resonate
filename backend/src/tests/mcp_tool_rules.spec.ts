/**
 * Directory review rules for every MCP tool (#2822). Assistant directories
 * check that each tool has a title, accurate read/write hints, a narrow
 * description that does not instruct the model, and a declared output. This
 * spec lists the tools both endpoints really serve (through an MCP client) and
 * fails when a new or changed tool breaks one of those rules.
 */
import { internalToolName } from "../modules/mcp/mcp_wire_names";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { McpService } from "../modules/mcp/mcp.service";
import { McpListenerToolsService } from "../modules/mcp/mcp-listener-tools.service";
import { MCP_PAID_TOOL_NAMES, MCP_PRO_TOOL_NAMES, MCP_TOOL_NAMES } from "../modules/mcp/mcp.constants";
import { MCP_TOOL_SCOPES } from "../modules/mcp/mcp_tool_scopes";
import type { CatalogService } from "../modules/catalog/catalog.service";
import type { McpStemService } from "../modules/mcp/mcp-stem.service";
import type { AssistantOAuthService } from "../modules/assistant_auth/assistant_oauth.service";

type ListedTool = {
  name: string;
  title?: string;
  description?: string;
  outputSchema?: { type?: string; properties?: Record<string, unknown> };
  annotations?: {
    title?: string;
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
};

/** Scopes that change the listener's account or devices. */
const WRITE_SCOPES = new Set(["library:write", "playback"]);
/** Tools under a write scope that only read. */
const READ_TOOLS_IN_WRITE_SCOPES = new Set(["focus.status", "playback.devices", "player.load", "player.state"]);

/**
 * Phrases a description must not contain: it says what the tool does, never
 * how the assistant should behave (directory prompt-injection rules).
 */
const INSTRUCTION_PATTERNS: RegExp[] = [
  /\bignore\b/i,
  /\b(system|previous) (prompt|instructions?)\b/i,
  /\byou (must|should) (always|never)\b/i,
  /\balways call\b/i,
  /\bdo not (call|use) (any )?other tools?\b/i,
  /\bbefore (calling|using) any other tool\b/i,
  /<[a-z/!]/i,
  /https?:\/\//i,
];

async function listTools(surface: "listener" | "pro"): Promise<ListedTool[]> {
  const catalog = {
    mcpApiOrigin: () => "http://localhost:3000",
  } as unknown as CatalogService;
  const assistantAuth = { enabled: true } as unknown as AssistantOAuthService;
  const service = new McpService(
    catalog,
    {} as McpStemService,
    undefined,
    undefined,
    undefined,
    assistantAuth,
    new McpListenerToolsService(catalog),
  );
  const server = (service as unknown as { createServer(s: string): McpServer }).createServer(surface);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "rules-spec", version: "0.0.1" });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  const { tools } = await client.listTools();
  await client.close();
  await server.close();
  // The listener endpoint lists `area_action` names (ChatGPT); rules are written with the dotted names.
  return (tools as ListedTool[]).map((tool) => ({ ...tool, name: internalToolName(tool.name) }));
}

describe("MCP tool rules for directory review (#2822)", () => {
  let listener: ListedTool[];
  let pro: ListedTool[];

  beforeAll(async () => {
    listener = await listTools("listener");
    pro = await listTools("pro");
  });

  it("serves exactly the published tools on each endpoint", () => {
    expect(listener.map((tool) => tool.name).sort()).toEqual([...MCP_TOOL_NAMES].sort());
    expect(pro.map((tool) => tool.name).sort()).toEqual([...MCP_PRO_TOOL_NAMES].sort());
    for (const paid of MCP_PAID_TOOL_NAMES) {
      expect(listener.map((tool) => tool.name)).not.toContain(paid);
    }
  });

  it("gives every tool a short name, a title and a declared output", () => {
    for (const tool of [...listener, ...pro]) {
      expect({ tool: tool.name, length: tool.name.length <= 64 }).toEqual({ tool: tool.name, length: true });
      expect({ tool: tool.name, title: Boolean(tool.title?.trim()) }).toEqual({ tool: tool.name, title: true });
      expect({ tool: tool.name, output: tool.outputSchema?.type }).toEqual({ tool: tool.name, output: "object" });
      expect(Object.keys(tool.outputSchema?.properties ?? {}).length).toBeGreaterThan(0);
    }
  });

  it("sets every hint, and marks writes as writes", () => {
    for (const tool of [...listener, ...pro]) {
      const hints = tool.annotations ?? {};
      for (const hint of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"] as const) {
        expect({ tool: tool.name, hint, set: typeof hints[hint] }).toEqual({ tool: tool.name, hint, set: "boolean" });
      }
      const scope = MCP_TOOL_SCOPES[tool.name];
      const writes =
        (scope !== undefined && WRITE_SCOPES.has(scope) && !READ_TOOLS_IN_WRITE_SCOPES.has(tool.name))
        || tool.name === "stem.download";
      expect({ tool: tool.name, readOnly: hints.readOnlyHint }).toEqual({ tool: tool.name, readOnly: !writes });
      // No tool deletes or revokes anything.
      expect({ tool: tool.name, destructive: hints.destructiveHint }).toEqual({ tool: tool.name, destructive: false });
    }
  });

  it("keeps the listener endpoint inside Resonate (no open-world tool)", () => {
    for (const tool of listener) {
      expect({ tool: tool.name, openWorld: tool.annotations?.openWorldHint }).toEqual({ tool: tool.name, openWorld: false });
    }
  });

  it("describes what each tool does without instructing the assistant", () => {
    for (const tool of [...listener, ...pro]) {
      const description = tool.description ?? "";
      expect({ tool: tool.name, long: description.length >= 30 && description.length <= 500 }).toEqual({ tool: tool.name, long: true });
      for (const pattern of INSTRUCTION_PATTERNS) {
        expect({ tool: tool.name, pattern: String(pattern), match: pattern.test(description) }).toEqual({
          tool: tool.name,
          pattern: String(pattern),
          match: false,
        });
      }
    }
  });

  it("names the permission a signed-in tool needs in its description", () => {
    for (const tool of listener) {
      const scope = MCP_TOOL_SCOPES[tool.name];
      if (scope) expect({ tool: tool.name, names: tool.description?.includes(scope) }).toEqual({ tool: tool.name, names: true });
    }
  });
});
