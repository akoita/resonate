import type { AssistantScope } from "../assistant_auth/assistant_scopes";

/**
 * Which MCP tools act for a signed-in listener, and the scope each needs
 * (#2807). Tools not listed here are public and need no sign-in.
 */
export const MCP_TOOL_SCOPES: Readonly<Record<string, AssistantScope>> = {
  "library.playlists": "library:read",
};

type JsonRpcMessage = { method?: unknown; params?: { name?: unknown } };

/** The scoped tool calls in a JSON-RPC body (one message or a batch). */
export function scopedToolCalls(body: unknown): Array<{ tool: string; scope: AssistantScope }> {
  const messages: JsonRpcMessage[] = Array.isArray(body) ? body : body && typeof body === "object" ? [body as JsonRpcMessage] : [];
  const calls: Array<{ tool: string; scope: AssistantScope }> = [];
  for (const message of messages) {
    if (message?.method !== "tools/call") continue;
    const tool = typeof message.params?.name === "string" ? message.params.name : "";
    const scope = MCP_TOOL_SCOPES[tool];
    if (scope) calls.push({ tool, scope });
  }
  return calls;
}
