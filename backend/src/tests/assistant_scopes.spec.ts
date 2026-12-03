/**
 * Assistant sign-in scopes are free actions only (#2807, ADR-TE-9). This list
 * is pinned: adding a scope is a reviewed change, and nothing that buys, pays,
 * signs or holds keys can ever be one.
 */
import {
  ASSISTANT_SCOPES,
  ASSISTANT_SCOPE_DETAILS,
  describeAssistantScopes,
  parseAssistantScopes,
} from "../modules/assistant_auth/assistant_scopes";
import { MCP_TOOL_SCOPES } from "../modules/mcp/mcp_tool_scopes";

describe("assistant scopes", () => {
  it("is exactly the pinned free-action list", () => {
    expect([...ASSISTANT_SCOPES]).toEqual([
      "catalog:read",
      "library:read",
      "library:write",
      "playback",
      "taste:read",
      "listening:read",
    ]);
  });

  it("has no scope for purchases, payments, wallets or keys", () => {
    const forbidden = /buy|purchas|pay|wallet|fund|sign|key|spend|checkout|credit|license|licen|stem|mint|transfer|withdraw/i;
    for (const scope of ASSISTANT_SCOPES) {
      expect(scope).not.toMatch(forbidden);
      expect(ASSISTANT_SCOPE_DETAILS[scope].label).not.toMatch(/buy|pay|wallet|spend/i);
    }
  });

  it("gives every scope a plain-language label and description", () => {
    for (const scope of ASSISTANT_SCOPES) {
      expect(ASSISTANT_SCOPE_DETAILS[scope].label.length).toBeGreaterThan(5);
      expect(ASSISTANT_SCOPE_DETAILS[scope].description.length).toBeGreaterThan(20);
    }
  });

  it("drops unknown scopes and keeps the canonical order", () => {
    expect(parseAssistantScopes("taste:read payments:write library:read library:read offline_access")).toEqual([
      "library:read",
      "taste:read",
    ]);
    expect(parseAssistantScopes(undefined)).toEqual([]);
    expect(describeAssistantScopes(["playback", "nope"]).map((s) => s.scope)).toEqual(["playback"]);
  });

  it("maps every scoped MCP tool to a listed scope", () => {
    for (const scope of Object.values(MCP_TOOL_SCOPES)) {
      expect(ASSISTANT_SCOPES).toContain(scope);
    }
  });
});
