/**
 * The Resonate card shown inside an assistant that supports MCP Apps (#2809).
 *
 * One small HTML document, served as a `ui://` resource. It has no
 * third-party scripts and no network access of its own: images and audio come
 * only from the Resonate API origin (declared in the resource CSP), and every
 * action goes back through the host as an MCP tool call or an open-link request.
 *
 * It is also a small player: Play loads the tracks with `player.load` and plays
 * them inside the chat, with no Resonate app open, reporting plays with
 * `player.report`. Sound only ever starts from the listener's own click.
 *
 * It keeps the assistant informed: whenever the song or its state changes it
 * tells the host what is playing (`ui/update-model-context`), so "what is
 * this?" needs no search. While nothing plays in the card it shows, live, what
 * the listener's other Resonate player is playing (`player.state`, polled
 * only while the card is visible, for a few minutes). "More like this" and
 * "DJ session from this" hand the request to the assistant as the listener's
 * own message (`ui/message`); nothing is sent until they click.
 *
 * The card that is playing also takes the chat queue (`player.take_queue`):
 * tracks the assistant added with `player.queue` join "Up next" and play
 * after the current song, without a new card.
 * All catalog text is set with `textContent`, never parsed as HTML. There is
 * no price, payment or purchase action in it: "Support this artist" opens the
 * artist's page.
 *
 * Hosts without MCP Apps ignore the tool's `_meta.ui` and read the text
 * content, which stands on its own.
 */

import { createHash } from "crypto";

export const MCP_APP_MIME_TYPE = "text/html;profile=mcp-app";

/** What the card tool returns as `structuredContent`; the card renders it. */
export type McpCard = {
  summary: string;
  kind: "track" | "release" | "artist" | "playlist" | "resonance";
  title: string;
  /** "Single", an album title for a track, or a track count for a release or playlist. */
  subtitle: string | null;
  artist: { name: string; url: string | null } | null;
  artworkUrl: string | null;
  deeplink: string;
  /** Tracks Play sends to the listener's open Resonate, in order. */
  playTrackIds: string[];
  /** Opens Resonate on the device showing the card and starts playing there. */
  playHereUrl: string | null;
  /** The track Save adds to the library; null for a release or playlist. */
  saveTrackId: string | null;
  aiDisclosure: "NONE" | "PARTLY" | "ALL" | "UNDECLARED" | null;
  /** How the in-chat player loops, when the assistant asked for a loop. */
  loop?: McpCardLoop;
};

/** Repeat one track or the set, optionally looping only part of a single track. */
export type McpCardLoop = {
  repeat: "none" | "one" | "all";
  startSec: number | null;
  endSec: number | null;
};

/** The card's plain-text form, for hosts without MCP Apps. */
export function cardText(card: McpCard): string {
  const lines = [card.summary];
  if (card.artist?.url) lines.push(`Artist: ${card.artist.url}`);
  if (card.playTrackIds.length > 0) {
    // The card is the answer to "play it": an assistant that reads this text
    // must not hand the listener a link in its place.
    lines.push(
      "A Resonate player card for this is shown in the chat: the listener presses Play on it to listen here. "
      + "No link is needed, and playback.play is only for a device the listener names.",
    );
  }
  lines.push(`Open in Resonate: ${card.deeplink}`);
  if (card.playHereUrl) lines.push(`Only if this chat cannot show cards, a link that plays it in the browser: ${card.playHereUrl}`);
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
.player { margin-top: 10px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px; }
.now { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
.now small { font-weight: 400; color: var(--muted); }
.controls { display: flex; align-items: center; gap: 10px; margin-top: 6px; }
.controls button { font: inherit; font-weight: 700; width: 36px; height: 36px; border-radius: 50%; flex: none;
  border: 1px solid var(--line); background: transparent; color: inherit; cursor: pointer; }
.controls button.toggle { background: var(--accent); border-color: var(--accent); color: #fff; }
.controls button:disabled { opacity: .45; cursor: default; }
.controls button[aria-pressed="true"] { border-color: var(--accent); color: var(--accent); }
.segment { margin: 6px 0 0; font-size: 13px; color: var(--muted); display: flex; align-items: center; gap: 6px; }
.segment button { all: unset; cursor: pointer; padding: 0 6px; border-radius: 6px; color: var(--fg); }
.segment button:focus-visible { outline: 2px solid var(--accent); }
.seek { flex: 1; min-width: 0; accent-color: var(--accent); }
.time { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; flex: none; }
.queue { list-style: none; margin: 8px 0 0; padding: 0; max-height: 132px; overflow: auto; }
.queue li button { all: unset; display: block; width: 100%; box-sizing: border-box; padding: 4px 6px; border-radius: 6px;
  cursor: pointer; color: var(--muted); overflow-wrap: anywhere; }
.queue li button[aria-current="true"] { color: var(--fg); font-weight: 600; }
.queue li button:focus-visible { outline: 2px solid var(--accent); }
.more { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.elsewhere { margin: 10px 0 0; padding: 8px 12px; border: 1px dashed var(--line); border-radius: 12px;
  color: var(--muted); font-size: 13px; overflow-wrap: anywhere; }
.elsewhere strong { color: var(--fg); font-weight: 600; }
.ask { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
button.chip { font: inherit; font-size: 13px; border-radius: 999px; padding: 4px 12px; cursor: pointer;
  border: 1px solid var(--line); background: transparent; color: inherit; }
button.chip:disabled { opacity: .55; cursor: default; }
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
  // One retry: a server restart ends the host's session, and the next call opens a new one.
  function callServer(name, args) {
    var call = function () { return request("tools/call", { name: name, arguments: args }); };
    return call().catch(function () {
      return new Promise(function (resolve) { setTimeout(resolve, 800); }).then(call);
    });
  }
  var UNREACHABLE = "Resonate didn\u2019t answer. Press it again in a moment.";
  function notify(method, params) { send({ jsonrpc: "2.0", method: method, params: params || {} }); }
  function setStatus(text) { $("status").textContent = text || ""; }
  function isWebUrl(value) { return typeof value === "string" && /^https?:\\/\\//i.test(value); }
  function reportSize() {
    // The body's own height: the document's is never less than the frame's, so
    // a host that opens the frame tall would keep an empty area under the card.
    var el = document.documentElement;
    var height = Math.ceil(document.body.getBoundingClientRect().height) || el.scrollHeight;
    notify("ui/notifications/size-changed", { width: el.scrollWidth, height: height });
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
    $("remote").hidden = !canPlay;
    $("toggle-more").hidden = !canPlay && $("here").hidden;
    renderSave();
    $("support").hidden = !(next.artist && isWebUrl(next.artist.url));
    $("open").hidden = !isWebUrl(next.deeplink);
    if (next.loop && (next.loop.repeat === "none" || next.loop.repeat === "one" || next.loop.repeat === "all")) {
      loopMode = next.loop.repeat;
      var single = Array.isArray(next.playTrackIds) && next.playTrackIds.length === 1;
      segment = single && isFinite(next.loop.startSec) && isFinite(next.loop.endSec) && next.loop.endSec > next.loop.startSec
        ? { trackId: next.playTrackIds[0], start: next.loop.startSec, end: next.loop.endSec } : null;
    }
    renderLoop();
    $("card").hidden = false;
    setStatus("");
    renderElsewhere();
    reportSize();
    startWatching();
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
    callServer(name, args).then(function (result) {
      setStatus(resultText(result));
    }, function (error) {
      setStatus(UNREACHABLE);
    }).then(function () { button.disabled = false; reportSize(); });
  }

  // ---- In-chat player -------------------------------------------------
  var audio = $("audio");
  var queue = [];
  var index = -1;
  var instanceId = "";
  var playedThrough = false;
  var loopMode = "none";
  var segment = null;
  var LOOP_NEXT = { none: "all", all: "one", one: "none" };
  var LOOP_LABELS = { none: "Repeat is off", all: "Repeating all", one: "Repeating this track" };

  function segmentHere() { return !!segment && !!queue[index] && queue[index].trackId === segment.trackId; }
  function renderLoop() {
    var button = $("loop");
    button.textContent = loopMode === "one" ? "\u21bb1" : "\u21bb";
    button.setAttribute("aria-pressed", loopMode === "none" ? "false" : "true");
    button.setAttribute("aria-label", LOOP_LABELS[loopMode] + ". Change repeat");
    button.title = LOOP_LABELS[loopMode];
    $("segment").hidden = !segment;
    if (segment) $("segment-label").textContent = "Looping " + fmt(segment.start) + "\u2013" + fmt(segment.end);
  }

  function fmt(seconds) {
    if (!isFinite(seconds) || seconds < 0) return "0:00";
    var s = Math.floor(seconds);
    return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60);
  }
  function ms(seconds) { return isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : undefined; }
  function report(action) {
    var track = queue[index];
    if (!track) return;
    var args = { trackId: track.trackId, action: action, playbackInstanceId: instanceId };
    var position = ms(audio.currentTime);
    var duration = ms(audio.duration);
    if (position !== undefined) args.positionMs = position;
    if (duration !== undefined) args.durationMs = duration;
    request("tools/call", { name: "player_report", arguments: args }).catch(function () {});
  }
  function renderQueue() {
    var list = $("queue");
    while (list.firstChild) list.removeChild(list.firstChild);
    list.hidden = queue.length < 2;
    queue.forEach(function (track, i) {
      var item = document.createElement("li");
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = (i + 1) + ". " + track.title;
      button.setAttribute("aria-current", i === index ? "true" : "false");
      button.addEventListener("click", function () { skipTo(i); });
      item.appendChild(button);
      list.appendChild(item);
    });
  }
  function renderNow() {
    var track = queue[index];
    $("player").hidden = !track;
    if (!track) return;
    $("now-title").textContent = track.title;
    $("now-artist").textContent = track.artist ? " \u00b7 " + track.artist : "";
    $("next").disabled = index >= queue.length - 1;
    renderQueue();
    renderElsewhere();
    reportSize();
  }
  function startTrack(i) {
    var track = queue[i];
    if (!track || !isWebUrl(track.streamUrl)) return;
    index = i;
    instanceId = "card-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
    playedThrough = false;
    audio.src = track.streamUrl;
    if (segmentHere()) audio.currentTime = segment.start;
    renderNow();
    var started = audio.play();
    if (started && started.then) {
      started.then(function () { report("started"); if (!watchTimer) startWatching(); }, function () {
        setStatus("Press play to start the music.");
        updateToggle();
      });
    } else {
      report("started");
    }
  }
  function skipTo(i) {
    if (i === index) { togglePlay(); return; }
    if (queue[index] && !audio.ended && audio.currentTime > 0) report("skipped");
    startTrack(i);
  }
  function togglePlay() {
    if (!queue[index]) return;
    if (audio.paused) {
      var resumed = audio.play();
      if (audio.currentTime === 0 && resumed && resumed.then) resumed.then(function () { report("started"); }, function () {});
    } else {
      audio.pause();
    }
  }
  function updateToggle() {
    var playing = !audio.paused && !audio.ended;
    $("toggle").textContent = playing ? "\u275a\u275a" : "\u25b6";
    $("toggle").setAttribute("aria-label", playing ? "Pause" : "Play");
    $("play").textContent = playing ? "Pause" : "Play";
    shareContext();
  }

  // ---- Keeping the assistant informed ----------------------------------
  var remote = null;
  var watchTimer = 0;
  var watchUntil = 0;
  var lastContext = "";
  var WATCH_EVERY_MS = 15000;
  var WATCH_FOR_MS = 10 * 60 * 1000;
  var QUEUE_EVERY_MS = 8000;

  function playingInCard() { return !!queue[index] && !audio.paused && !audio.ended; }
  // The song the listener hears now: the card's own, else their other player's.
  function current() {
    var track = queue[index];
    if (track) {
      return { trackId: track.trackId, title: track.title, artist: track.artist || null,
        state: playingInCard() ? "playing" : "paused", where: "in this chat",
        position: index + 1, of: queue.length };
    }
    if (remote) {
      return { trackId: remote.trackId, title: remote.title, artist: remote.artist || null,
        state: remote.state, where: "on " + remote.deviceLabel };
    }
    return null;
  }
  function describe(now) {
    return "\u201c" + now.title + "\u201d" + (now.artist ? " by " + now.artist : "") + " (Resonate track " + now.trackId + ")";
  }
  function shareContext() {
    var now = current();
    var text = now
      ? "Resonate is " + (now.state === "playing" ? "playing " : "paused on ") + describe(now) + " " + now.where +
        (now.of > 1 ? ", track " + now.position + " of " + now.of : "") +
        (now.where === "in this chat" && segmentHere() ? ", looping " + fmt(segment.start) + " to " + fmt(segment.end)
          : now.where === "in this chat" && loopMode !== "none" ? ", " + LOOP_LABELS[loopMode].toLowerCase() : "") + "."
      : "Nothing is playing on Resonate right now.";
    if (text === lastContext) return;
    lastContext = text;
    request("ui/update-model-context", {
      content: [{ type: "text", text: text }],
      structuredContent: { nowPlaying: now },
    }).catch(function () {});
  }
  // Save keeps the song playing in the card; before anything plays, the card's own track.
  function saveTarget() {
    if (queue[index]) return queue[index].trackId;
    return card && typeof card.saveTrackId === "string" ? card.saveTrackId : null;
  }
  function renderSave() {
    var save = $("save");
    save.hidden = !saveTarget();
    if (!save.disabled) save.textContent = queue.length > 1 && queue[index] ? "Save this song" : "Save";
  }
  function renderElsewhere() {
    renderSave();
    var box = $("elsewhere");
    var show = !!remote && !queue[index];
    box.hidden = !show;
    if (show) {
      $("elsewhere-where").textContent = (remote.state === "playing" ? "Playing on " : "Paused on ") + remote.deviceLabel;
      $("elsewhere-what").textContent = remote.title + (remote.artist ? " \u00b7 " + remote.artist : "");
    }
    $("ask").hidden = !current();
  }
  // Queued tracks join the end of this card's queue, without duplicates of what is still to come.
  function appendQueued(tracks) {
    var added = 0;
    (Array.isArray(tracks) ? tracks : []).forEach(function (t) {
      if (t && typeof t.title === "string" && isWebUrl(t.streamUrl)) { queue.push(t); added++; }
    });
    if (added > 0) { renderNow(); setStatus(added === 1 ? "Added to Up next." : added + " tracks added to Up next."); lastContext = ""; shareContext(); }
    return added;
  }
  function takeQueue() {
    return callServer("player_take_queue", {}).then(function (result) {
      return result && !result.isError && result.structuredContent ? appendQueued(result.structuredContent.tracks) : 0;
    }, function () { return 0; });
  }
  function watch() {
    watchTimer = 0;
    // While this card plays, it keeps checking for queued tracks.
    if (playingInCard()) {
      watchUntil = Math.max(watchUntil, Date.now() + WATCH_FOR_MS);
      takeQueue().then(function () { watchTimer = setTimeout(watch, QUEUE_EVERY_MS); });
      return;
    }
    if (Date.now() > watchUntil) return;
    if (document.visibilityState === "hidden") return;
    callServer("player_state", {}).then(function (result) {
      // Without the playback permission, or on any error, the card stops asking.
      if (!result || result.isError) { watchUntil = 0; return; }
      var now = result.structuredContent && result.structuredContent.nowPlaying;
      remote = now && typeof now.title === "string" && typeof now.deviceLabel === "string" ? now : null;
      renderElsewhere();
      shareContext();
      reportSize();
      watchTimer = setTimeout(watch, WATCH_EVERY_MS);
    }, function () { watchUntil = 0; });
  }
  // Watch the listener's other players for a while after the card appears.
  function startWatching() {
    watchUntil = Date.now() + WATCH_FOR_MS;
    if (!watchTimer) watch();
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && Date.now() <= watchUntil && !watchTimer) watch();
  });

  // Hand a request to the assistant as the listener's own message.
  function ask(button, text) {
    button.disabled = true;
    var asText = { role: "user", content: { type: "text", text: text } };
    var asBlocks = { role: "user", content: [{ type: "text", text: text }] };
    request("ui/message", asText).catch(function () { return request("ui/message", asBlocks); }).then(function () {
      setStatus("");
    }, function () {
      setStatus("Ask: " + text);
    }).then(function () { button.disabled = false; reportSize(); });
  }
  function loadAndPlay() {
    if (!card) return;
    if (queue.length > 0) { if (index < 0) { startTrack(0); } else { togglePlay(); } return; }
    var button = $("play");
    button.disabled = true;
    setStatus("Loading\u2026");
    callServer("player_load", { trackIds: card.playTrackIds }).then(function (result) {
      var tracks = result && result.structuredContent && result.structuredContent.tracks;
      if (!result || result.isError || !Array.isArray(tracks) || tracks.length === 0) {
        setStatus(resultText(result) + " You can still use Play here.");
        $("more").hidden = false;
        return;
      }
      queue = tracks.filter(function (t) { return t && typeof t.title === "string" && isWebUrl(t.streamUrl); });
      setStatus("");
      startTrack(0);
    }, function (error) {
      setStatus(UNREACHABLE);
    }).then(function () { button.disabled = false; reportSize(); });
  }

  audio.addEventListener("play", updateToggle);
  audio.addEventListener("pause", updateToggle);
  audio.addEventListener("loadedmetadata", function () {
    if (segmentHere() && (audio.currentTime < segment.start || audio.currentTime >= segment.end)) audio.currentTime = segment.start;
  });
  audio.addEventListener("timeupdate", function () {
    if (segmentHere() && audio.currentTime >= segment.end) { audio.currentTime = segment.start; return; }
    var duration = audio.duration;
    $("time").textContent = fmt(audio.currentTime) + " / " + fmt(duration);
    if (isFinite(duration) && duration > 0) {
      $("seek").value = String(Math.round((audio.currentTime / duration) * 1000));
      if (!playedThrough && audio.currentTime / duration >= 0.9) { playedThrough = true; report("played_through"); }
    }
  });
  audio.addEventListener("ended", function () {
    report("completed");
    updateToggle();
    if (segmentHere() || loopMode === "one") { startTrack(index); }
    else if (index < queue.length - 1) { startTrack(index + 1); }
    else {
      var last = index;
      takeQueue().then(function (added) {
        if (added > 0) { startTrack(last + 1); } else if (loopMode === "all") { startTrack(0); }
      });
    }
  });
  $("loop").addEventListener("click", function () {
    loopMode = LOOP_NEXT[loopMode] || "none";
    renderLoop();
    lastContext = "";
    shareContext();
  });
  $("segment-clear").addEventListener("click", function () {
    segment = null;
    renderLoop();
    lastContext = "";
    shareContext();
    reportSize();
  });
  audio.addEventListener("error", function () {
    if (!queue[index]) return;
    setStatus("This track can't play here. Try Play here to open it in Resonate.");
    $("more").hidden = false;
    reportSize();
  });
  $("seek").addEventListener("input", function () {
    if (isFinite(audio.duration) && audio.duration > 0) audio.currentTime = (Number($("seek").value) / 1000) * audio.duration;
  });
  $("toggle").addEventListener("click", togglePlay);
  $("ask-more").addEventListener("click", function () {
    var now = current();
    if (now) ask($("ask-more"), "Find me more music like " + describe(now) + " on Resonate.");
  });
  $("ask-dj").addEventListener("click", function () {
    var now = current();
    if (now) ask($("ask-dj"), "Start a Resonate DJ session seeded with " + describe(now) + ".");
  });
  $("next").addEventListener("click", function () { if (index < queue.length - 1) skipTo(index + 1); });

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
  $("play").addEventListener("click", loadAndPlay);
  $("remote").addEventListener("click", function () {
    if (card) callTool($("remote"), "playback_play", { trackIds: card.playTrackIds }, "Asking your Resonate to play\\u2026");
  });
  $("toggle-more").addEventListener("click", function () {
    var more = $("more");
    more.hidden = !more.hidden;
    $("toggle-more").setAttribute("aria-expanded", more.hidden ? "false" : "true");
    reportSize();
  });
  $("save").addEventListener("click", function () {
    var trackId = saveTarget();
    if (trackId) callTool($("save"), "library_save_track", { trackId: trackId }, "Saving\\u2026");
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
      <button class="action primary" id="play" type="button" hidden>Play</button>
      <button class="action" id="save" type="button" hidden>Save</button>
      <button class="action" id="support" type="button" hidden>Support this artist</button>
      <button class="action" id="toggle-more" type="button" aria-expanded="false" aria-controls="more" hidden>More ways to listen</button>
    </div>
    <div class="more" id="more" hidden>
      <button class="action" id="here" type="button" hidden>Play here</button>
      <button class="action" id="remote" type="button" hidden>Play on my open Resonate</button>
      <button class="action" id="open" type="button" hidden>Open in Resonate</button>
    </div>
    <section class="player" id="player" aria-label="Player" hidden>
      <p class="now"><span id="now-title"></span><small id="now-artist"></small></p>
      <div class="controls">
        <button class="toggle" id="toggle" type="button" aria-label="Play">\u25b6</button>
        <button id="next" type="button" aria-label="Next track">\u23ed</button>
        <button id="loop" type="button" aria-pressed="false" aria-label="Repeat is off. Change repeat">\u21bb</button>
        <input class="seek" id="seek" type="range" min="0" max="1000" value="0" aria-label="Position in track">
        <span class="time" id="time">0:00 / 0:00</span>
      </div>
      <p class="segment" id="segment" hidden><span id="segment-label"></span>
        <button id="segment-clear" type="button" aria-label="Stop looping this part">\u00d7</button></p>
      <ol class="queue" id="queue" aria-label="Up next" hidden></ol>
      <audio id="audio" preload="none"></audio>
    </section>
    <p class="elsewhere" id="elsewhere" hidden><span id="elsewhere-where"></span>: <strong id="elsewhere-what"></strong></p>
    <div class="ask" id="ask" hidden>
      <button class="chip" id="ask-more" type="button">More like this</button>
      <button class="chip" id="ask-dj" type="button">DJ session from this</button>
    </div>
    <p class="status" id="status" role="status" aria-live="polite"></p>
  </div>
</main>
<script>${CARD_SCRIPT}</script>
</body>
</html>`;
}

/**
 * The card's resource address carries a hash of its HTML. Assistants cache a
 * `ui://` resource by its address, so a changed card gets a new address and
 * is fetched again instead of an old copy being shown (Claude kept showing
 * the pre-player card after the in-chat player shipped).
 */
export const MCP_CARD_RESOURCE_URI = `ui://resonate/card-${createHash("sha256").update(cardHtml()).digest("hex").slice(0, 12)}.html`;

/** Every address the card has had or will have: the same path with another hash. */
export const MCP_CARD_RESOURCE_TEMPLATE = "ui://resonate/card-{version}.html";
