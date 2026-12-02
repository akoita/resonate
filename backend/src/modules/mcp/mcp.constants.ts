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

export const MCP_TOOL_NAMES = [
  "catalog.search",
  "stem.quote",
  "stem.download",
  "track.about",
  "catalog.card",
  "library.playlists",
  "library.save_track",
  "artist.follow",
  "playlist.create",
  "playlist.add_tracks",
  "playback.play",
  "taste.summary",
] as const;

export const MCP_CAPABILITY_SCHEMA_VERSION =
  "resonate-mcp-capabilities/v1";

export const MCP_LICENSE_TIERS = [
  "personal",
  "remix",
  "commercial",
] as const;

export const MCP_TOOL_DETAILS = [
  {
    name: "catalog.search",
    version: "1.0.0",
    authMode: "none",
    payment: "free",
    summary:
      "Search public Resonate releases by title, artist, genre, or track title.",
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
    nextActions: ["call_playlist.add_tracks"],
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
      "Ask the listener's open Resonate player to play public tracks; the listener confirms on that device first.",
    nextActions: ["wait_for_listener_confirmation"],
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
] as const;

export const MCP_ERROR_DETAILS = [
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
    recovery: "Choose one of the advertised license tiers.",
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

/**
 * Recommended agent flow, published identically on `GET /mcp` and
 * `/.well-known/mcp.json`. Keep the two surfaces consuming this constant so
 * they cannot drift.
 */
export const MCP_RECOMMENDED_AGENT_FLOW = [
  "catalog.search",
  "GET /api/storefront/stems or GET /api/storefront/stems/{stemId}",
  "stem.quote or GET /api/stems/{stemId}/x402/info",
  "satisfy x402 challenge",
  "stem.download or GET /api/stems/{stemId}/x402 with proof",
  "store receipt and retry idempotently on transient failures",
] as const;

export const MCP_AGENT_UX_NOTE =
  "PaymentRouterService is a trusted backend boundary; external agents use storefront, MCP, x402, and OpenAPI surfaces.";

export type McpErrorCode = (typeof MCP_ERROR_DETAILS)[number]["code"];

export const MCP_ERROR_RECOVERY: Record<McpErrorCode, string> =
  Object.fromEntries(
    MCP_ERROR_DETAILS.map((detail) => [detail.code, detail.recovery]),
  ) as Record<McpErrorCode, string>;
