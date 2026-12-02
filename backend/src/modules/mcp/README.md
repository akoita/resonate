# Resonate MCP Module

This module exposes Resonate through the Model Context Protocol (MCP).

Current surface:

- Endpoint: `POST /mcp`
- Curl-friendly capability check: `GET /mcp`
- Discovery metadata: `GET /.well-known/mcp.json`
- Protocol revision: `2025-11-25`, pinned as an explicit literal in
  `mcp.constants.ts` (`MCP_PROTOCOL_VERSION`) and reused by
  `/.well-known/mcp.json` and the ERC-8004 agent registration file. Raising it
  is a protocol change, not an SDK bump — see
  [issue #1536](https://github.com/akoita/resonate/issues/1536).
- Tools:
  - `catalog.search(query, limit)`
  - `stem.quote(stemId, licenseType)`
  - `stem.download(stemId, licenseType, paymentProof)`
  - `library.playlists()`: needs assistant sign-in with `library:read` (#2807)
- Auth: no user JWT required for the public tools. Listener tools need an
  assistant access token (OAuth 2.1 with PKCE, see
  `docs/architecture/mcp_server.md#assistant-sign-in`); their scopes are in
  `mcp_tool_scopes.ts` and checked before the request reaches the tool.
- Payment: x402 quote-pay-confirm for `stem.download`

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
