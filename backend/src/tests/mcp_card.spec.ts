/**
 * The MCP Apps card (#2809): a static, self-contained document with no
 * third-party code, no HTML parsing of catalog text and no payment action.
 */
import { cardHtml, cardText, MCP_APP_MIME_TYPE, MCP_CARD_RESOURCE_URI, type McpCard } from "../modules/mcp/mcp-card";

const CARD: McpCard = {
  summary: "First Light by Night Signals, from Northern Lights.",
  kind: "track",
  title: "First Light",
  subtitle: "Northern Lights",
  artist: { name: "Night Signals", url: "http://localhost:3001/artist/a1" },
  artworkUrl: "http://localhost:3000/catalog/releases/r1/artwork",
  deeplink: "http://localhost:3001/release/r1",
  playTrackIds: ["t1"],
  saveTrackId: "t1",
  aiDisclosure: "NONE",
};

describe("MCP card", () => {
  const html = cardHtml();

  it("is served as an MCP Apps resource", () => {
    expect(MCP_CARD_RESOURCE_URI.startsWith("ui://")).toBe(true);
    expect(MCP_APP_MIME_TYPE).toBe("text/html;profile=mcp-app");
    expect(html.startsWith("<!doctype html>")).toBe(true);
  });

  it("loads no external code and parses no catalog text as HTML", () => {
    expect(html).not.toMatch(/<script[^>]+src=/i);
    expect(html).not.toMatch(/<link[^>]+href=/i);
    expect(html).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
    expect(html).not.toMatch(/\son[a-z]+=/i);
    expect(html).toContain("textContent");
  });

  it("has no price, payment or purchase action", () => {
    expect(html).not.toMatch(/\b(buy|purchase|pay|price|usdc|tip|wallet|checkout)\b/i);
    expect(html).toContain("Support this artist");
  });

  it("calls only the free listener tools and opens links through the host", () => {
    const tools = Array.from(html.matchAll(/callTool\([^,]+,\s*"([a-z._]+)"/g)).map((m) => m[1]);
    expect(tools.sort()).toEqual(["library.save_track", "playback.play"]);
    expect(html).toContain('"ui/open-link"');
    expect(html).toContain('"ui/initialize"');
  });

  it("reads well as text without MCP Apps", () => {
    expect(cardText(CARD)).toBe(
      [
        "First Light by Night Signals, from Northern Lights.",
        "Artist: http://localhost:3001/artist/a1",
        "Open in Resonate: http://localhost:3001/release/r1",
        "Ask me to play it on your open Resonate, or to save it to your library.",
      ].join("\n"),
    );
  });
});
