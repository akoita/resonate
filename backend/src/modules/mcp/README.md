# Resonate MCP Module

This module exposes Resonate through the Model Context Protocol (MCP).

Current surface:

- Endpoints (#2821): `POST /mcp` for listeners and their assistants (free
  tools only), `POST /mcp/pro` for producers (stem quotes and paid downloads).
  A session id belongs to the endpoint that opened it.
- Curl-friendly capability checks: `GET /mcp`, `GET /mcp/pro`
- Discovery metadata: `GET /.well-known/mcp.json`
- Protocol revision: `2025-11-25`, pinned as an explicit literal in
  `mcp.constants.ts` (`MCP_PROTOCOL_VERSION`) and reused by
  `/.well-known/mcp.json` and the ERC-8004 agent registration file. Raising it
  is a protocol change, not an SDK bump — see
  [issue #1536](https://github.com/akoita/resonate/issues/1536).
- Tools:
  - `catalog.search(query, limit)`: public
  - `track.about(trackId)`: public; sourced facts and the artist's note (#2808)
  - `artist.about(artistId | name)`: public; the credited artist's profile text, public releases and most listened tracks (30 days, Trending's minimum audience, no counts; newest release otherwise) (#2853)
  - `catalog.card(trackId | releaseId | artistId)`: public; an MCP Apps card (#2809; artist cards #2853),
    `_meta.ui.resourceUri = ui://resonate/card-<hash>.html` (the hash of the card HTML, so hosts refetch a changed card). The card
    (`mcp-card.ts`) is one static HTML document with no third-party scripts;
    its CSP allows images from the API origin only; catalog text is set with
    `textContent`; Play and Save call `playback.play` and `library.save_track`
    through the host, and "Support this artist" opens the artist page. No price
    or payment action. Hosts without MCP Apps read the text content (summary
    plus links).
  - `stem.quote(stemId, licenseType)`: `/mcp/pro` only, for producers (ADR-TE-3)
  - `stem.download(stemId, licenseType, paymentProof)`: `/mcp/pro` only
  - `library.playlists()`: needs assistant sign-in with `library:read` (#2807)
  - `library.save_track(trackId)`, `artist.follow(artistId)`,
    `playlist.create(name, trackIds?)`, `playlist.add_tracks(playlistId, trackIds)`:
    need `library:write` (#2808)
  - `taste.summary()`: needs `taste:read` (#2810); labels and one count only,
    built by `AssistantTasteService` (also behind the Settings preview). The
    listener's per-assistant switch removes `taste:read` in `checkBearer`.
  - `playback.play(trackIds)`: needs `playback`; goes through playback intents,
    so it needs an open Resonate player, the listener confirms there, and the
    command carries `initiator: external_agent`, `agentOriginated: true`.
    With no player open it answers `NO_ACTIVE_DEVICE` and plays nothing.
  - `focus.start`, `focus.status`, `focus.end` (#2824): need `playback`.
    `FocusSessionsService` builds the set from `TrackDescriptor` (energy band,
    instrumental, seed families) over public tracks, starts it through
    `playback.play`'s path (one confirmation, `AssistantPlayCheck`) and keeps
    `AssistantFocusSession` rows. The web player banner reads and stops it
    through `GET /assistant-focus/current` and `POST /assistant-focus/:id/stop`.
- Listener tools live in `mcp-listener-tools.service.ts`. They call the same
  services as the web routes (library, follows, playlists, playback intents),
  return a plain `summary` line, and accept only publicly playable catalog
  tracks. They are never sent to external tracing; each call is counted per
  day, tool and assistant in `AssistantToolCallCount`, with no listener, track
  or text. `catalog.search` traces only the length of its query.
- Auth: no user JWT required for the public tools. Listener tools need an
  assistant access token (OAuth 2.1 with PKCE, see
  `docs/architecture/mcp_server.md#assistant-sign-in`); their scopes are in
  `mcp_tool_scopes.ts` and checked before the request reaches the tool.
- Payment: x402 quote-pay-confirm for `stem.download`, on `/mcp/pro` only

`catalog.search` returns public release cards with stable fields:

```json
{
  "id": "rel_123",
  "title": "The Horizon Is Home",
  "artist": "Resonate Artist",
  "genre": "electronic",
  "releaseDate": "2026-04-22T00:00:00.000Z",
  "artworkUrl": "http://localhost:3000/catalog/releases/rel_123/artwork",
  "trackCount": 4,
  "licensable": true,
  "deeplink": "http://localhost:3001/release/rel_123",
  "availableActions": [
    {
      "action": "inspect_storefront_stems",
      "href": "/api/storefront/stems?q=The%20Horizon%20Is%20Home"
    }
  ]
}
```

`stem.quote` is free. It returns `summary`, `availableActions`, `rights`,
`policy`, `{ priceUsdc, expiresAt, paymentChallenge }`, and stem context, where
`paymentChallenge` contains the facilitator URL and x402 payment requirements.
`stem.download` validates a `paymentProof`; when proof is missing it returns an
MCP tool error with `code: "PAYMENT_REQUIRED"` and the same quote challenge.
Invalid proofs, facilitator failures, settlement failures, missing stems, and
unavailable resources return stable MCP tool error codes with recovery hints.
With a valid proof, it returns `receiptVerification`, a full receipt, resource
metadata, and an embedded MCP resource for the purchased stem.

Quick route check:

```bash
curl http://localhost:3000/mcp
curl http://localhost:3000/.well-known/mcp.json
```

Initialize handshake:

```bash
curl -s http://localhost:3000/mcp \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"curl","version":"0.0.1"}}}'
```

Verify with MCP Inspector:

```bash
npx @modelcontextprotocol/inspector http://localhost:3000/mcp
```

Verify with Codex as an MCP client:

```bash
codex mcp add resonate-local --url http://localhost:3000/mcp
codex mcp list
```

Equivalent `~/.codex/config.toml` entry:

```toml
[mcp_servers.resonate-local]
url = "http://localhost:3000/mcp"
```

Claude Desktop, Cursor, and the TypeScript smoke client are documented in
`docs/architecture/mcp_server.md`.
