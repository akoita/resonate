import { SUPPORTED_PROTOCOL_VERSIONS } from "@modelcontextprotocol/sdk/types.js";

export const MCP_SERVER_INFO = {
  name: "resonate-mcp",
  version: "0.1.0",
};

/**
 * MCP revision advertised on `GET /mcp`, `/.well-known/mcp.json`, and in the
 * ERC-8004 agent registration file.
 *
 * Deliberately pinned to an explicit literal instead of the SDK's
 * `LATEST_PROTOCOL_VERSION`: bumping the advertised revision is a protocol
 * change (published to agents and on-chain identity records), not a dependency
 * bump. Raising it requires `@modelcontextprotocol/sdk` to actually support the
 * target revision plus the accompanying transport/behaviour work.
 *
 * See https://github.com/akoita/resonate/issues/1536.
 */
export const MCP_PROTOCOL_VERSION = "2025-11-25";

// Guard against pinning a revision the installed SDK cannot speak. Both values
// are module constants, so this either always passes or always fails — it can
// never surprise us at runtime in production without failing in CI first.
if (!SUPPORTED_PROTOCOL_VERSIONS.includes(MCP_PROTOCOL_VERSION)) {
  throw new Error(
    `MCP_PROTOCOL_VERSION ${MCP_PROTOCOL_VERSION} is not in the installed SDK's SUPPORTED_PROTOCOL_VERSIONS (${SUPPORTED_PROTOCOL_VERSIONS.join(", ")}). See issue #1536 before changing the pinned revision.`,
  );
}

/**
 * Two MCP endpoints (#2821). `/mcp` is the listener endpoint an assistant
 * connects to: free tools only, so it never moves money (ADR-TE-9) and can be
 * listed in assistant directories. `/mcp/pro` is the producer endpoint that
 * quotes and sells stem licences over x402 (ADR-TE-3, ADR-TE-7).
 */
export type McpSurface = "listener" | "pro";

export const MCP_ENDPOINT_PATHS: Readonly<Record<McpSurface, string>> = {
  listener: "/mcp",
  pro: "/mcp/pro",
};

/** Tools on the listener endpoint `/mcp`. None quotes, buys, pays or downloads paid files. */
export const MCP_TOOL_NAMES = [
  "catalog.search",
  "track.about",
  "artist.about",
  "catalog.card",
  "library.playlists",
  "playlist.card",
  "library.save_track",
  "artist.follow",
  "playlist.create",
  "playlist.add_tracks",
  "playback.play",
  "playback.devices",
  "player.load",
  "player.report",
  "player.state",
  "player.queue",
  "player.take_queue",
  "taste.summary",
  "resonance.year",
  "listening.stats",
  "focus.start",
  "focus.status",
  "focus.end",
] as const;

/** Tools on the producer endpoint `/mcp/pro`. */
export const MCP_PRO_TOOL_NAMES = [
  "catalog.search",
  "stem.quote",
  "stem.download",
] as const;

/** Tool names that take or prepare a payment; never on the listener endpoint. */
export const MCP_PAID_TOOL_NAMES = ["stem.quote", "stem.download"] as const;

export const MCP_CAPABILITY_SCHEMA_VERSION =
  "resonate-mcp-capabilities/v1";

/**
 * Tiers the producer endpoint sells. Business use (adverts, films, branded
 * content) is a request to the artist and is never quoted here (#3133).
 */
export const MCP_LICENSE_TIERS = [
  "personal",
  "remix",
] as const;

const MCP_ALL_TOOL_DETAILS = [
  {
    name: "catalog.search",
    version: "1.0.0",
    authMode: "none",
    payment: "free",
    summary:
      "Search public Resonate releases by title, artist, genre, mood, track title, or how the music should feel.",
    nextActions: ["open_release", "inspect_storefront_stems"],
  },
  {
    name: "stem.quote",
    version: "1.0.0",
    // Listed for producers licensing stems, not listeners (ADR-TE-3).
    audience: "producers",
    authMode: "none",
    payment: "free",
    summary:
      "For producers: return a USDC quote, license tier, expiration, and x402 payment challenge for a stem.",
    nextActions: ["satisfy_x402_challenge", "call_stem.download"],
  },
  {
    name: "stem.download",
    version: "1.0.0",
    // Listed for producers licensing stems, not listeners (ADR-TE-3).
    audience: "producers",
    authMode: "x402-tool-proof",
    payment: "x402",
    summary:
      "For producers: validate an x402 proof and return the purchased stem resource plus receipt metadata.",
    nextActions: ["store_receipt", "retry_idempotently_on_network_failure"],
  },
  {
    name: "track.about",
    version: "1.0.0",
    authMode: "none",
    payment: "free",
    summary:
      "Sourced facts about a public track (credits, release, measured tempo/key/energy, AI-use declaration, the artist's note).",
    nextActions: ["open_release", "call_library.save_track"],
  },
  {
    name: "artist.about",
    version: "1.0.0",
    authMode: "none",
    payment: "free",
    summary:
      "A credited artist's public profile, releases and most listened tracks (by artist id from catalog.search, or by exact name).",
    nextActions: ["open_artist_page", "call_catalog.card", "call_artist.follow"],
  },
  {
    name: "catalog.card",
    version: "1.0.0",
    authMode: "none",
    payment: "free",
    summary:
      "Show a public track or release as an MCP Apps card (Play, Save, Support this artist link); plain text with links elsewhere.",
    nextActions: ["call_playback.play", "call_library.save_track", "open_artist_page"],
  },
  {
    name: "library.playlists",
    version: "1.0.0",
    authMode: "oauth",
    scope: "library:read",
    payment: "free",
    summary:
      "List the signed-in listener's own playlists. Needs assistant sign-in with the library:read scope.",
    nextActions: ["call_playlist.card", "call_playback.play", "call_playlist.add_tracks"],
  },
  {
    name: "playlist.card",
    version: "1.0.0",
    authMode: "oauth",
    scope: "library:read",
    payment: "free",
    summary:
      "Show one of the listener's playlists as an MCP Apps card that plays it in the chat, and list its public tracks with ids and credited artists.",
    nextActions: ["call_playback.play", "call_focus.start"],
  },
  {
    name: "library.save_track",
    version: "1.0.0",
    authMode: "oauth",
    scope: "library:write",
    payment: "free",
    summary: "Save a public track to the signed-in listener's library.",
    nextActions: ["call_playback.play"],
  },
  {
    name: "artist.follow",
    version: "1.0.0",
    authMode: "oauth",
    scope: "library:write",
    payment: "free",
    summary: "Follow an artist for the signed-in listener.",
    nextActions: ["call_catalog.search"],
  },
  {
    name: "playlist.create",
    version: "1.0.0",
    authMode: "oauth",
    scope: "library:write",
    payment: "free",
    summary: "Create a private playlist for the signed-in listener, optionally with public tracks.",
    nextActions: ["call_playlist.add_tracks", "call_playback.play"],
  },
  {
    name: "playlist.add_tracks",
    version: "1.0.0",
    authMode: "oauth",
    scope: "library:write",
    payment: "free",
    summary: "Add public tracks to one of the signed-in listener's playlists.",
    nextActions: ["call_playback.play"],
  },
  {
    name: "playback.play",
    version: "1.0.0",
    authMode: "oauth",
    scope: "playback",
    payment: "free",
    summary:
      "Ask the listener's open Resonate player to play public tracks, a release or one of their playlists (a playlist also needs library:read); the listener confirms on that device first.",
    nextActions: ["wait_for_listener_confirmation"],
  },
  {
    name: "playback.devices",
    version: "1.0.0",
    authMode: "oauth",
    scope: "playback",
    payment: "free",
    summary:
      "List the listener's open Resonate players (a label such as \"Chrome on Windows\" and whether it is playing), so the listener can choose where playback.play sends music.",
    nextActions: ["call_playback.play"],
  },
  {
    name: "player.load",
    version: "1.0.0",
    authMode: "oauth",
    scope: "playback",
    payment: "free",
    summary:
      "For the Resonate card's in-chat player: the public tracks of a release, a playlist or given tracks, with their stream addresses, so music plays inside the chat without a Resonate app open.",
    nextActions: ["call_player.report"],
  },
  {
    name: "player.report",
    version: "1.0.0",
    authMode: "oauth",
    scope: "playback",
    payment: "free",
    summary:
      "For the Resonate card's in-chat player: record that the listener started, skipped or finished a track, as the web player does, so their stats and the artist's plays count.",
    nextActions: [],
  },
  {
    name: "player.state",
    version: "1.0.0",
    authMode: "oauth",
    scope: "playback",
    payment: "free",
    summary:
      "For the Resonate card: what the listener's open Resonate player (a phone or the web app) is playing now, so the card can show it live.",
    nextActions: [],
  },
  {
    name: "player.queue",
    version: "1.0.0",
    authMode: "oauth",
    scope: "playback",
    payment: "free",
    summary:
      "Add tracks, a release or a playlist to the chat queue: the Resonate card playing in the chat plays them after the current song.",
    nextActions: [],
  },
  {
    name: "player.take_queue",
    version: "1.0.0",
    authMode: "oauth",
    scope: "playback",
    payment: "free",
    summary: "For the Resonate card that is playing: take the queued tracks, with their stream addresses, to play next.",
    nextActions: ["call_player.report"],
  },
  {
    name: "taste.summary",
    version: "1.0.0",
    authMode: "oauth",
    scope: "taste:read",
    payment: "free",
    summary:
      "A short taste summary (top genres and moods, energy, recent discoveries count); never history, tracks or other listeners.",
    nextActions: ["call_catalog.search"],
  },
  {
    name: "resonance.year",
    version: "1.0.0",
    authMode: "oauth",
    scope: "listening:read",
    payment: "free",
    summary:
      "The listener's Resonance (year in review) as a card that plays their top songs in the chat and links to /resonance: minutes, top artists, tracks, genres, moods, discoveries.",
    nextActions: ["call_playback.play", "open_resonance"],
  },
  {
    name: "listening.stats",
    version: "1.0.0",
    authMode: "oauth",
    scope: "listening:read",
    payment: "free",
    summary: "The listener's own listening stats for the last 7, 30, 90 or 365 days: minutes, top artists, tracks, genres and moods.",
    nextActions: ["call_resonance.year", "call_playback.play"],
  },
  {
    name: "focus.start",
    version: "1.0.0",
    authMode: "oauth",
    scope: "playback",
    payment: "free",
    summary:
      "Build a focus set of public tracks for a length, energy and vocals choice, and ask the listener's open Resonate to play it after they confirm.",
    nextActions: ["wait_for_listener_confirmation", "call_focus.status"],
  },
  {
    name: "focus.status",
    version: "1.0.0",
    authMode: "oauth",
    scope: "playback",
    payment: "free",
    summary: "The listener's current focus session: whether they confirmed it, time left and the artists in the set.",
    nextActions: ["call_focus.end"],
  },
  {
    name: "focus.end",
    version: "1.0.0",
    authMode: "oauth",
    scope: "playback",
    payment: "free",
    summary:
      "End the focus session and list the artists heard; can save the set as a private playlist when the listener allowed library changes.",
    nextActions: ["call_artist.follow"],
  },
] as const;

export const MCP_TOOL_DETAILS = MCP_ALL_TOOL_DETAILS.filter((detail) =>
  (MCP_TOOL_NAMES as readonly string[]).includes(detail.name),
);

export const MCP_PRO_TOOL_DETAILS = MCP_ALL_TOOL_DETAILS.filter((detail) =>
  (MCP_PRO_TOOL_NAMES as readonly string[]).includes(detail.name),
);

export const MCP_ALL_ERROR_DETAILS = [
  {
    code: "PAYMENT_REQUIRED",
    recovery:
      "Call stem.quote, satisfy the returned x402 challenge, then retry stem.download with paymentProof.",
  },
  {
    code: "QUOTE_FAILED",
    recovery:
      "Check stemId, licenseType, and x402 availability before retrying quote.",
  },
  {
    code: "DOWNLOAD_FAILED",
    recovery:
      "Retry with backoff if transient; include the stem ID and receipt ID when reporting persistent failures.",
  },
  {
    code: "X402_DISABLED",
    recovery:
      "Do not attempt paid download on this origin; use discovery-only flows or wait for an enabled validation origin.",
  },
  {
    code: "RESOURCE_NOT_FOUND",
    recovery: "Re-run discovery or use a fresh storefront/stem ID.",
  },
  {
    code: "RESOURCE_UNAVAILABLE",
    recovery:
      "The stem exists but is not downloadable through this rail; choose another public storefront item.",
  },
  {
    code: "LICENSE_UNAVAILABLE",
    recovery:
      "Choose one of the advertised license tiers. Business use (adverts, films, branded content) is by request to the artist and is not sold by this endpoint.",
  },
  {
    code: "CHALLENGE_EXPIRED",
    recovery: "Request a fresh stem.quote before paying.",
  },
  {
    code: "PAYMENT_PROOF_INVALID",
    recovery:
      "Recreate the x402 proof against the current payment requirements.",
  },
  {
    code: "FACILITATOR_FAILED",
    recovery:
      "Retry later or surface facilitator/network failure to the human user.",
  },
  {
    code: "SETTLEMENT_FAILED",
    recovery:
      "Do not serve the stem; inspect settlement status and retry only if idempotency permits.",
  },
  {
    code: "SIGN_IN_REQUIRED",
    recovery:
      "Ask the listener to connect this assistant to Resonate (OAuth sign-in) with the scope the tool names, then retry.",
  },
  {
    code: "INVALID_REQUEST",
    recovery: "Fix the input the message names (ids, name length, track count) and retry.",
  },
  {
    code: "NOT_ALLOWED",
    recovery:
      "Resonate refused this action for this listener (for example a closed account, or an artist they manage); tell the listener instead of retrying.",
  },
  {
    code: "NO_ACTIVE_DEVICE",
    recovery:
      "Ask the listener to open Resonate and sign in on the device they want to listen on, then retry playback.play.",
  },
  {
    code: "INTERNAL_ERROR",
    recovery:
      "Retry with backoff and include request or receipt identifiers in operator reports.",
  },
] as const;

/** Error codes only the producer endpoint returns (payment and stem delivery). */
const MCP_PRO_ONLY_ERROR_CODES: ReadonlySet<string> = new Set([
  "PAYMENT_REQUIRED",
  "QUOTE_FAILED",
  "DOWNLOAD_FAILED",
  "X402_DISABLED",
  "RESOURCE_UNAVAILABLE",
  "LICENSE_UNAVAILABLE",
  "CHALLENGE_EXPIRED",
  "PAYMENT_PROOF_INVALID",
  "FACILITATOR_FAILED",
  "SETTLEMENT_FAILED",
]);

/** Errors the listener endpoint `/mcp` can return. */
export const MCP_ERROR_DETAILS = MCP_ALL_ERROR_DETAILS.filter(
  (detail) => !MCP_PRO_ONLY_ERROR_CODES.has(detail.code),
);

/** Errors the producer endpoint `/mcp/pro` can return. */
export const MCP_PRO_ERROR_DETAILS = MCP_ALL_ERROR_DETAILS.filter(
  (detail) =>
    MCP_PRO_ONLY_ERROR_CODES.has(detail.code) ||
    ["RESOURCE_NOT_FOUND", "INVALID_REQUEST", "INTERNAL_ERROR"].includes(detail.code),
);

/**
 * Recommended agent flow on the listener endpoint, published identically on
 * `GET /mcp` and `/.well-known/mcp.json`. Keep the two surfaces consuming this
 * constant so they cannot drift.
 */
export const MCP_RECOMMENDED_AGENT_FLOW = [
  "catalog.search",
  "track.about, artist.about or catalog.card",
  "ask the listener to connect this assistant (OAuth) for library or playback tools",
  "library.save_track, artist.follow, playlist.create or playback.play (the listener confirms playback on their Resonate)",
] as const;

/** Recommended flow on the producer endpoint `/mcp/pro` (stem licences over x402). */
export const MCP_PRO_RECOMMENDED_AGENT_FLOW = [
  "catalog.search",
  "GET /api/storefront/stems or GET /api/storefront/stems/{stemId}",
  "stem.quote or GET /api/stems/{stemId}/x402/info",
  "satisfy x402 challenge",
  "stem.download or GET /api/stems/{stemId}/x402 with proof",
  "store receipt and retry idempotently on transient failures",
] as const;

export const MCP_AGENT_UX_NOTE =
  "The listener endpoint /mcp has free tools only. Producers license stems on /mcp/pro (x402).";

export const MCP_PRO_AGENT_UX_NOTE =
  "PaymentRouterService is a trusted backend boundary; external agents use storefront, MCP, x402, and OpenAPI surfaces.";

export type McpErrorCode = (typeof MCP_ALL_ERROR_DETAILS)[number]["code"];

export const MCP_ERROR_RECOVERY: Record<McpErrorCode, string> =
  Object.fromEntries(
    MCP_ALL_ERROR_DETAILS.map((detail) => [detail.code, detail.recovery]),
  ) as Record<McpErrorCode, string>;

/** The published model vocabulary (#2851), readable without sign-in. */
export const MODEL_VOCABULARY_RESOURCE_URI = "resonate://vocabulary";
