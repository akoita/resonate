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
  playHereUrl: "http://localhost:3001/release/r1?play=1&track=t1",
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
    expect(tools.sort()).toEqual(["library_save_track", "playback_play"]);
    expect(html).toContain('"ui/open-link"');
    expect(html).toContain('"ui/initialize"');
  });

  it("saves the song playing in a release or playlist card, not only a single track's card", () => {
    expect(html).toContain("if (queue[index]) return queue[index].trackId;");
    expect(html).toContain("save.hidden = !saveTarget();");
    expect(html).toContain("Save this song");
    expect(html).not.toContain("trackId: card.saveTrackId");
  });

  it("plays in the chat first, and offers the other ways to listen", () => {
    expect(html.indexOf('id="play"')).toBeLessThan(html.indexOf('id="here"'));
    expect(html).toMatch(/openLink\(card\.playHereUrl\)/);
    // The in-chat player loads and reports through the host, and plays only after a click.
    expect(html).toContain('callServer("player_load"');
    expect(html).toContain('name: "player_report"');
    expect(html).toContain('<audio id="audio" preload="none">');
    expect(html).not.toMatch(/autoplay/i);
    expect(html).toContain('$("play").addEventListener("click", loadAndPlay)');
  });

  it("keeps the assistant informed of what is playing, and asks only on a click", () => {
    expect(html).toContain('"ui/update-model-context"');
    // Other players are watched through an app-only tool, for a bounded time and only while visible.
    expect(html).toContain('callServer("player_state"');
    expect(html).toMatch(/WATCH_FOR_MS = 10 \* 60 \* 1000/);
    expect(html).toContain('document.visibilityState === "hidden"');
    // Requests reach the chat as the listener's message only from their buttons.
    expect(Array.from(html.matchAll(/ask\(\$\("([a-z-]+)"\)/g)).map((m) => m[1]).sort()).toEqual(["ask-dj", "ask-more"]);
    expect(html).toContain('"ui/message"');
    expect(html).toContain(">More like this<");
    expect(html).toContain(">DJ session from this<");
  });

  it("loops a track, the set or part of a track, and plays the chat queue next", () => {
    expect(html).toContain('id="loop"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('id="segment-clear"');
    expect(html).toContain('callServer("player_take_queue"');
    // Raw server errors are never shown to the listener.
    expect(html).not.toContain('"Could not reach Resonate: " + error.message');
  });

  it("reads well as text without MCP Apps", () => {
    expect(cardText(CARD)).toBe(
      [
        "First Light by Night Signals, from Northern Lights.",
        "Artist: http://localhost:3001/artist/a1",
        "A Resonate player card for this is shown in the chat: the listener presses Play on it to listen here. "
          + "No link is needed, and playback.play is only for a device the listener names.",
        "Open in Resonate: http://localhost:3001/release/r1",
        "Only if this chat cannot show cards, a link that plays it in the browser: http://localhost:3001/release/r1?play=1&track=t1",
      ].join("\n"),
    );
  });
});

describe("playHereUrl", () => {
  // Imported lazily: the listener tools module pulls in Prisma.
  it("asks the release page to play, and names the track for a track card", async () => {
    const { playHereUrl } = await import("../modules/mcp/mcp-listener-tools.service");
    expect(playHereUrl("http://localhost:3001/release/r1")).toBe("http://localhost:3001/release/r1?play=1");
    expect(playHereUrl("http://localhost:3001/release/r1", "t 2")).toBe("http://localhost:3001/release/r1?play=1&track=t+2");
    expect(playHereUrl("not a url")).toBeNull();
  });
});
