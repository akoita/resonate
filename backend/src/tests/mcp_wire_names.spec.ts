/**
 * Tool names assistants accept (ChatGPT among them): listed as `area_action`,
 * called by either spelling, each tool saying how it signs in.
 */
import { MCP_TOOL_NAMES } from "../modules/mcp/mcp.constants";
import { MCP_TOOL_SCOPES } from "../modules/mcp/mcp_tool_scopes";
import {
  internalToolName,
  normalizeToolCallNames,
  securitySchemesFor,
  toWireToolList,
  wireText,
  wireToolName,
} from "../modules/mcp/mcp_wire_names";
import { normalizeAuthorizationScope, normalizeResourceIndicator } from "../modules/assistant_auth/assistant_oauth.service";

describe("MCP wire tool names", () => {
  it("gives every listener tool a name model providers accept, with no collisions", () => {
    const wire = (MCP_TOOL_NAMES as readonly string[]).map(wireToolName);
    for (const name of wire) expect(name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
    expect(new Set(wire).size).toBe(wire.length);
  });

  it("maps both spellings back to the dotted name and leaves unknown names alone", () => {
    expect(internalToolName("catalog_search")).toBe("catalog.search");
    expect(internalToolName("playlist_add_tracks")).toBe("playlist.add_tracks");
    expect(internalToolName("catalog.search")).toBe("catalog.search");
    expect(internalToolName("stem_quote")).toBe("stem_quote");
  });

  it("rewrites tool calls in place, in single messages and batches", () => {
    const single = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "library_save_track", arguments: {} } };
    normalizeToolCallNames(single);
    expect(single.params.name).toBe("library.save_track");

    const batch = [
      { method: "tools/call", params: { name: "player_take_queue" } },
      { method: "tools/list", params: { name: "player_take_queue" } },
    ];
    normalizeToolCallNames(batch);
    expect(batch[0].params.name).toBe("player.take_queue");
    expect(batch[1].params.name).toBe("player_take_queue");
    expect(() => normalizeToolCallNames(undefined)).not.toThrow();
  });

  it("rewrites tool names mentioned in text, not other dotted words", () => {
    expect(wireText("Call catalog.search, then playlist.add_tracks or playback.play.")).toBe(
      "Call catalog_search, then playlist_add_tracks or playback_play.",
    );
    expect(wireText("See resonate://vocabulary and release.status and x.catalog.search")).toBe(
      "See resonate://vocabulary and release.status and x.catalog.search",
    );
  });

  it("says how each tool signs in", () => {
    expect(securitySchemesFor("catalog_search")).toEqual([{ type: "noauth" }, { type: "oauth2", scopes: [] }]);
    for (const [tool, scope] of Object.entries(MCP_TOOL_SCOPES)) {
      expect(securitySchemesFor(wireToolName(tool))).toEqual([{ type: "oauth2", scopes: [scope] }]);
    }
  });

  it("decorates a tools/list result", () => {
    const listed = toWireToolList({
      tools: [
        {
          name: "playback.play",
          description: "Ask first with playback.devices.",
          inputSchema: { type: "object", properties: { a: { type: "string", description: "From catalog.search." } } },
        },
      ],
    });
    expect(listed.tools[0]).toEqual({
      name: "playback_play",
      description: "Ask first with playback_devices.",
      inputSchema: { type: "object", properties: { a: { type: "string", description: "From catalog_search." } } },
      securitySchemes: [{ type: "oauth2", scopes: ["playback"] }],
    });
  });
});

describe("normalizeResourceIndicator", () => {
  const resource = "https://api.example.test/mcp";

  it("reads a trailing-slash spelling of the resource as the resource, in the query and the body", () => {
    const req = { url: "/auth?client_id=c&resource=https%3A%2F%2Fapi.example.test%2Fmcp%2F&state=s", body: { resource: `${resource}/` } };
    normalizeResourceIndicator(req, resource);
    expect(new URLSearchParams(req.url.split("?")[1]).get("resource")).toBe(resource);
    expect(new URLSearchParams(req.url.split("?")[1]).get("state")).toBe("s");
    expect(req.body.resource).toBe(resource);
  });

  it("leaves the canonical value and any other target untouched", () => {
    const url = "/auth?resource=https%3A%2F%2Fapi.example.test%2Fmcp&x=1";
    const same = { url, body: { resource } };
    normalizeResourceIndicator(same, resource);
    expect(same.url).toBe(url);
    const other = { url: "/auth?resource=https%3A%2F%2Fevil.test%2Fmcp%2F", body: { resource: ["https://evil.test/mcp/"] } };
    normalizeResourceIndicator(other, resource);
    expect(other.url).toBe("/auth?resource=https%3A%2F%2Fevil.test%2Fmcp%2F");
    expect(other.body.resource).toEqual(["https://evil.test/mcp/"]);
  });
});

describe("normalizeAuthorizationScope", () => {
  it("asks for the free listener scopes when a sign-in request names only OpenID scopes (ChatGPT)", () => {
    const req = { method: "GET", path: "/auth", url: "/auth?client_id=c&scope=openid+offline_access&state=s" };
    normalizeAuthorizationScope(req);
    const params = new URLSearchParams(req.url.split("?")[1]);
    expect(params.get("scope")!.split(" ")).toEqual(
      expect.arrayContaining(["openid", "offline_access", "catalog:read", "library:read", "playback"]),
    );
    expect(params.get("state")).toBe("s");

    const none = { method: "GET", path: "/auth", url: "/auth?client_id=c" };
    normalizeAuthorizationScope(none);
    expect(new URLSearchParams(none.url.split("?")[1]).get("scope")).toContain("library:write");
  });

  it("leaves a request that names a listener scope, other endpoints and request objects alone", () => {
    const named = { method: "GET", path: "/auth", url: "/auth?scope=library%3Aread+offline_access" };
    normalizeAuthorizationScope(named);
    expect(named.url).toBe("/auth?scope=library%3Aread+offline_access");
    const token = { method: "POST", path: "/token", body: { scope: "openid" } };
    normalizeAuthorizationScope(token);
    expect(token.body.scope).toBe("openid");
    const object = { method: "GET", path: "/auth", url: "/auth?request_uri=urn%3Ax" };
    normalizeAuthorizationScope(object);
    expect(object.url).toBe("/auth?request_uri=urn%3Ax");
  });
});
