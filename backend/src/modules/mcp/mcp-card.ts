/**
 * The Resonate card shown inside an assistant that supports MCP Apps (#2809).
 *
 * One small HTML document, served as a `ui://` resource. It has no
 * third-party scripts and no network access of its own: images come only from
 * the Resonate API origin (declared in the resource CSP), and every action
 * goes back through the host as an MCP tool call or an open-link request.
 * All catalog text is set with `textContent`, never parsed as HTML. There is
 * no price, payment or purchase action in it: "Support this artist" opens the
 * artist's page.
 *
 * Hosts without MCP Apps ignore the tool's `_meta.ui` and read the text
 * content, which stands on its own.
 */

export const MCP_CARD_RESOURCE_URI = "ui://resonate/card.html";
export const MCP_APP_MIME_TYPE = "text/html;profile=mcp-app";

/** What the card tool returns as `structuredContent`; the card renders it. */
export type McpCard = {
  summary: string;
  kind: "track" | "release";
  title: string;
  /** "Single", an album title for a track, or a track count for a release. */
  subtitle: string | null;
  artist: { name: string; url: string | null } | null;
  artworkUrl: string | null;
  deeplink: string;
  /** Tracks Play sends to the listener's open Resonate, in order. */
  playTrackIds: string[];
  /** Opens Resonate on the device showing the card and starts playing there. */
  playHereUrl: string | null;
  /** The track Save adds to the library; null for a release. */
  saveTrackId: string | null;
  aiDisclosure: "NONE" | "PARTLY" | "ALL" | "UNDECLARED" | null;
};

/** The card's plain-text form, for hosts without MCP Apps. */
export function cardText(card: McpCard): string {
  const lines = [card.summary];
  if (card.artist?.url) lines.push(`Artist: ${card.artist.url}`);
  if (card.playHereUrl) lines.push(`Play here: ${card.playHereUrl}`);
  lines.push(`Open in Resonate: ${card.deeplink}`);
  if (card.playTrackIds.length > 0) {
    lines.push("Ask me to play it on your open Resonate, or to save it to your library.");
  }
  return lines.join("\n");
}

const CARD_STYLE = `
:root { color-scheme: light dark; --bg: light-dark(#ffffff, #12121c); --fg: light-dark(#14141f, #f2f2f7);
  --muted: light-dark(#5c5c70, #a8a8bd); --accent: #7c5cff; --line: light-dark(#e4e4ee, #2a2a3a); }
* { box-sizing: border-box; }
html, body { margin: 0; background: var(--bg); color: var(--fg);
  font: 15px/1.4 "Be Vietnam Pro", system-ui, -apple-system, "Segoe UI", sans-serif; }
.card { display: flex; gap: 14px; padding: 14px; align-items: flex-start; }
.art { width: 88px; height: 88px; border-radius: 10px; flex: none; object-fit: cover;
  background: linear-gradient(135deg, #7c5cff, #ff6b4a); }
.body { min-width: 0; flex: 1; }
.title { font-weight: 700; font-size: 16px; margin: 0; overflow-wrap: anywhere; }
.meta { color: var(--muted); margin: 2px 0 0; overflow-wrap: anywhere; }
.artist { color: inherit; text-decoration: underline; text-underline-offset: 2px; cursor: pointer;
  background: none; border: 0; padding: 0; font: inherit; }
.ai { color: var(--muted); font-size: 12px; margin: 4px 0 0; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
button.action { font: inherit; font-weight: 600; border-radius: 999px; padding: 6px 14px; cursor: pointer;
  border: 1px solid var(--line); background: transparent; color: inherit; }
button.action.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
button.action:disabled { opacity: .55; cursor: default; }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.status { color: var(--muted); font-size: 13px; margin: 8px 0 0; min-height: 1.2em; }
[hidden] { display: none !important; }
`;

// Plain ES2017, no imports. Talks JSON-RPC 2.0 to the host over postMessage.
const CARD_SCRIPT = `
(function () {
  "use strict";
  var nextId = 1;
  var pending = {};
  var card = null;
  var $ = function (id) { return document.getElementById(id); };

  function send(message) { window.parent.postMessage(message, "*"); }
  function request(method, params) {
    var id = nextId++;
    send({ jsonrpc: "2.0", id: id, method: method, params: params || {} });
    return new Promise(function (resolve, reject) { pending[id] = { resolve: resolve, reject: reject }; });
  }
  function notify(method, params) { send({ jsonrpc: "2.0", method: method, params: params || {} }); }
  function setStatus(text) { $("status").textContent = text || ""; }
  function isWebUrl(value) { return typeof value === "string" && /^https?:\\/\\//i.test(value); }
  function reportSize() {
    var el = document.documentElement;
    notify("ui/notifications/size-changed", { width: el.scrollWidth, height: el.scrollHeight });
  }

  var AI_LABELS = { NONE: "No AI used, says the artist", PARTLY: "Made partly with AI, says the artist",
    ALL: "Made with AI, says the artist" };

  function render(next) {
    if (!next || typeof next.title !== "string") return;
    card = next;
    $("title").textContent = next.title;
    $("subtitle").textContent = typeof next.subtitle === "string" ? next.subtitle : "";
    $("sep").hidden = !(next.artist && next.subtitle);
    var artist = $("artist");
    if (next.artist && typeof next.artist.name === "string") {
      artist.textContent = next.artist.name;
      artist.hidden = false;
      artist.disabled = !isWebUrl(next.artist.url);
    } else {
      artist.hidden = true;
    }
    var art = $("art");
    if (isWebUrl(next.artworkUrl)) { art.src = next.artworkUrl; } else { art.removeAttribute("src"); }
    art.alt = "";
    $("ai").textContent = AI_LABELS[next.aiDisclosure] || "";
    var canPlay = Array.isArray(next.playTrackIds) && next.playTrackIds.length > 0;
    $("here").hidden = !isWebUrl(next.playHereUrl);
    $("play").hidden = !canPlay;
    $("play").className = $("here").hidden ? "action primary" : "action";
    $("save").hidden = typeof next.saveTrackId !== "string";
    $("support").hidden = !(next.artist && isWebUrl(next.artist.url));
    $("open").hidden = !isWebUrl(next.deeplink);
    $("card").hidden = false;
    setStatus("");
    reportSize();
  }

  function resultText(result) {
    var sc = result && result.structuredContent;
    if (sc && typeof sc.summary === "string") return sc.summary;
    if (sc && typeof sc.message === "string") return sc.message;
    return result && result.isError ? "That did not work." : "Done.";
  }

  function callTool(button, name, args, busyText) {
    button.disabled = true;
    setStatus(busyText);
    request("tools/call", { name: name, arguments: args }).then(function (result) {
      setStatus(resultText(result));
    }, function (error) {
      setStatus(error && error.message ? "Could not reach Resonate: " + error.message : "Could not reach Resonate.");
    }).then(function () { button.disabled = false; reportSize(); });
  }

  function openLink(url) {
    if (!isWebUrl(url)) return;
    request("ui/open-link", { url: url }).catch(function () { setStatus("Open " + url); });
  }

  $("art").addEventListener("error", function () { $("art").removeAttribute("src"); });
  $("here").addEventListener("click", function () {
    if (card && isWebUrl(card.playHereUrl)) {
      openLink(card.playHereUrl);
      setStatus("Opening Resonate here. It starts playing when the page loads.");
    }
  });
  $("play").addEventListener("click", function () {
    if (card) callTool($("play"), "playback.play", { trackIds: card.playTrackIds }, "Asking your Resonate to play\\u2026");
  });
  $("save").addEventListener("click", function () {
    if (card) callTool($("save"), "library.save_track", { trackId: card.saveTrackId }, "Saving\\u2026");
  });
  $("support").addEventListener("click", function () { if (card && card.artist) openLink(card.artist.url); });
  $("artist").addEventListener("click", function () { if (card && card.artist) openLink(card.artist.url); });
  $("open").addEventListener("click", function () { if (card) openLink(card.deeplink); });

  window.addEventListener("message", function (event) {
    if (event.source !== window.parent) return;
    var message = event.data;
    if (!message || message.jsonrpc !== "2.0") return;
    if (message.id !== undefined && pending[message.id] && !message.method) {
      var handlers = pending[message.id];
      delete pending[message.id];
      if (message.error) { handlers.reject(message.error); } else { handlers.resolve(message.result); }
      return;
    }
    if (message.method === "ui/notifications/tool-result") {
      render(message.params && message.params.structuredContent);
    } else if (message.method === "ui/notifications/host-context-changed" || message.method === "ui/notifications/tool-input") {
      // Nothing to do: the card follows the host's colour scheme through CSS.
    } else if (message.id !== undefined && message.method) {
      // Requests this card does not handle (for example a teardown) are acknowledged.
      send({ jsonrpc: "2.0", id: message.id, result: {} });
    }
  });

  request("ui/initialize", {
    protocolVersion: "2026-01-26",
    appInfo: { name: "resonate-card", version: "1.0.0" },
    appCapabilities: { availableDisplayModes: ["inline"] },
  }).then(function () {
    notify("ui/notifications/initialized");
    reportSize();
  }, function () { setStatus(""); });
})();
`;

/** The card document. Static: data arrives only through the tool result. */
export function cardHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Resonate</title>
<style>${CARD_STYLE}</style>
</head>
<body>
<main class="card" id="card" hidden>
  <img class="art" id="art" alt="" width="88" height="88">
  <div class="body">
    <p class="title" id="title"></p>
    <p class="meta"><button class="artist" id="artist" type="button" hidden></button><span id="sep" aria-hidden="true"> · </span><span id="subtitle"></span></p>
    <p class="ai" id="ai"></p>
    <div class="actions">
      <button class="action primary" id="here" type="button" hidden>Play here</button>
      <button class="action" id="play" type="button" hidden>Play on my open Resonate</button>
      <button class="action" id="save" type="button" hidden>Save</button>
      <button class="action" id="support" type="button" hidden>Support this artist</button>
      <button class="action" id="open" type="button" hidden>Open in Resonate</button>
    </div>
    <p class="status" id="status" role="status" aria-live="polite"></p>
  </div>
</main>
<script>${CARD_SCRIPT}</script>
</body>
</html>`;
}
