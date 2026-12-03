import type { AssistantScope } from "../assistant_auth/assistant_scopes";

/**
 * Which MCP tools act for a signed-in listener, and the scope each needs
 * (#2807, #2808). Tools not listed here are public and need no sign-in.
 * No scope can buy, pay, sign or move funds (ADR-TE-1, ADR-TE-9).
 */
export const MCP_TOOL_SCOPES: Readonly<Record<string, AssistantScope>> = {
  "library.playlists": "library:read",
  "playlist.card": "library:read",
  "library.save_track": "library:write",
  "artist.follow": "library:write",
  "playlist.create": "library:write",
  "playlist.add_tracks": "library:write",
  "playback.play": "playback",
  "playback.devices": "playback",
  "player.load": "playback",
  "player.report": "playback",
  "player.state": "playback",
  "player.queue": "playback",
  "player.take_queue": "playback",
  "taste.summary": "taste:read",
  "resonance.year": "listening:read",
  "listening.stats": "listening:read",
  "focus.start": "playback",
  "focus.status": "playback",
  "focus.end": "playback",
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
