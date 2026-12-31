# MCP Server

Resonate exposes two Model Context Protocol endpoints (#2821):

- **`/mcp`, for listeners and their assistants.** Free tools only: catalog
  search, track facts, the card, and listener tools behind assistant sign-in,
  an OAuth 2.1 flow with free-action scopes only (see
  [Assistant sign-in](#assistant-sign-in)). It never quotes, sells or moves
  money, so it can be listed in assistant directories.
- **`/mcp/pro`, for producers licensing stems.** `catalog.search`,
  `stem.quote` and `stem.download`, with x402 inside the tool protocol for paid
  downloads. No user JWT or OAuth.

A session id belongs to the endpoint and the backend instance that opened it.
A call that carries a session this instance does not hold (another instance
made it, it expired or was evicted, or it belongs to the other endpoint), or
no session at all, is answered on its own by a server made for that one
request, with no `mcp-session-id` in the answer (#1536). Sessions hold no
listener state (sign-in is checked on every request), so the answer is the
same, and an assistant routed to another instance does not have to start over.
`initialize` still opens a session.

**Listed names (#2903).** This page names tools `area.action`. `/mcp` lists
them as `area_action` (`catalog_search`), the form every model provider
accepts, with a `securitySchemes` entry each, and `tools/call` accepts both
spellings. `/mcp/pro` lists the dotted names. See
[Working in ChatGPT](../features/assistant-sign-in.md#working-in-chatgpt-2903).

Setup, permissions, privacy and the test cases for assistant directories are
in [Use Resonate from an assistant](mcp_directory_review.md) (#2822). Every
tool on both endpoints has a title, all four hints, an output schema and a
description that says what it does; `mcp_tool_rules.spec.ts` enforces this.

## Endpoints

| Route | Purpose |
| --- | --- |
| `POST /mcp` | Listener MCP endpoint (Streamable HTTP), free tools only |
| `GET /mcp` | Curl-friendly capability check for the listener endpoint |
| `POST /mcp/pro` | Producer MCP endpoint (Streamable HTTP): stem quotes and paid downloads |
| `GET /mcp/pro` | Curl-friendly capability check for the producer endpoint, with the x402 rail |
| `GET /.well-known/mcp.json` | Client discovery metadata convention |
| `GET /.well-known/oauth-protected-resource/mcp` | RFC 9728 protected resource metadata (assistant sign-in) |
| `GET /.well-known/oauth-authorization-server/oauth` | RFC 8414 authorization server metadata |
| `/oauth/*` | Authorization server: `auth`, `token`, `reg` (dynamic client registration), `token/revocation`, `jwks` |

`/.well-known/mcp.json` is ecosystem compatibility metadata, not a core MCP
spec requirement. The authoritative live capability source is still the MCP
`initialize` response and subsequent `tools/list` call.

`GET /mcp` and `/.well-known/mcp.json` also expose Resonate-specific
capability metadata for external agents:

- capability schema version;
- tool details and versions;
- supported license tiers;
- on `GET /mcp/pro` and under `producer` in `/.well-known/mcp.json`: the
  producer endpoint, its tools, and the x402 payment asset, network,
  facilitator, and retry headers (the listener endpoint reports
  `payment: { enabled: false }`);
- stable error codes with recovery hints;
- links to OpenAPI, x402, registry, and external-agent contract docs.

## Tools

| Tool | Payment | Purpose |
| --- | --- | --- |
| `catalog.search(query, limit)` | Free | Search public release cards; each lists its public `tracks` (id, title, credited artist) so an assistant can play or seed one. When no title, genre or mood tag fits and the words ask for a feel ("something calm for a late evening", "for the gym"), it answers with releases the artist tagged with a mood that says the same (Chill, Zen, Late Night for calm; Hype, Club for high energy), then tracks measured at that energy, each with a `reason` |
| `track.about(trackId)` | Free | Sourced facts about a public track, including the artist's note |
| `artist.about(artistId \| name)` | Free | A credited artist's profile text, public releases and most listened tracks over 30 days (only tracks above Trending's minimum audience are ranked, counts are never shown; otherwise the newest release) |
| `catalog.card(trackId \| releaseId \| artistId)` | Free | A track, release or artist card (an artist card plays their most listened tracks) for MCP Apps hosts (Play, Save, Support this artist link); text with links elsewhere. It is the answer to a request to play something when no device is named: the descriptions of `playback.play` and `focus.start`, the search summary and the card's text all point here, so an assistant does not hand over a link or send music to another device instead |
| `stem.quote(stemId, licenseType)` | Free | `/mcp/pro` only. For producers: a USDC quote and x402 challenge |
| `stem.download(stemId, licenseType, paymentProof)` | x402 | `/mcp/pro` only. For producers: validate proof and return the purchased stem resource |
| `library.playlists()` | Free, `library:read` | The signed-in listener's own playlists |
| `playlist.card(playlistId)` | Free, `library:read` | One of the listener's playlists as an MCP Apps card (kind `playlist`) that plays it in the chat, plus its public `tracks` (id, title, credited artist), `unavailableCount`, `localCount` and `skipped` (title and reason). Entries stored as the listener's library rows (`LibraryTrack.id` or `clientKey`, as the web app saves them) resolve to their catalog track; a file only on the device is named, not played |
| `library.save_track(trackId)` | Free, `library:write` | Save a public track to the listener's library |
| `artist.follow(artistId)` | Free, `library:write` | Follow an artist |
| `playlist.create(name, trackIds?)` | Free, `library:write` | Create a private playlist |
| `playlist.add_tracks(playlistId, trackIds)` | Free, `library:write` | Add public tracks to the listener's playlist |
| `playback.play(trackIds \| releaseId \| playlistId, deviceId?, repeat?, loopStartSec?, loopEndSec?)` | Free, `playback` (a playlist also needs `library:read`) | Ask the listener's open Resonate player to play tracks, a whole release, or the public tracks of one of their playlists, in order; the listener confirms there, in a prompt that names the assistant and the first track. `repeat` (`none`, `one`, `all`) sets the player's repeat; `loopStartSec`/`loopEndSec` loop part of a single track (the player applies it once the track's length is known) |
| `player.load(releaseId \| trackIds \| playlistId)` | Free, `playback` (a playlist also needs `library:read`) | For the card's in-chat player: the public tracks, in order, with the same public stream address the web player uses |
| `player.report(trackId, action, positionMs?, durationMs?)` | Free, `playback` | For the card's in-chat player: `started`, `skipped`, `played_through` or `completed`, recorded like the web player's plays (consent-gated, `source: assistant_card`, `initiator: listener`) |
| `player.state()` | Free, `playback`, app-only | For the card: what the listener's open Resonate player (web or phone) plays now, from its heartbeat (catalog tracks only, never a local file), with the credited artist |
| `player.queue(trackIds \| releaseId \| playlistId)` | Free, `playback` | Add tracks to the chat queue (up to 50, kept a few hours in memory like the open-player list): the card that is playing in the chat plays them after the current song, under "Up next" |
| `player.take_queue()` | Free, `playback`, app-only | For the card that is playing: take the queued tracks with their stream addresses; the queue is empty afterwards |
| `playback.devices()` | Free, `playback` | List the listener's open Resonate players (label such as "Chrome on Windows", state, `deviceId`) so the listener can choose where `playback.play` sends music |
| `taste.summary()` | Free, `taste:read` | A short taste digest (top genres and moods, energy, discoveries count); the listener can switch it off per assistant |
| `resonance.year(year?)` | Free, `listening:read` | The listener's Resonance (year in review) as an MCP Apps card (kind `resonance`) that plays their top songs in the chat and links to `/resonance`, with minutes, top artists (share, credited link), top tracks, genres, moods, first play, early discoveries and the saved Resonance playlist |
| `listening.stats(days)` | Free, `listening:read` | The listener's own stats for 7, 30, 90 or 365 days, as on Your listening |
| `focus.start(minutes, genre?, mood?, energy?, vocals?, seedTrackId? \| seedReleaseId? \| seedPlaylistId?)` | Free, `playback` (a playlist seed also needs `library:read`) | Builds a focus or DJ set of public tracks (only the asked genre or genre family, by release genre or measured family; tracks the artist tagged with the mood first; measured energy and vocals; seed families first, at most two per artist, each pick with a reason) and asks the open player to play it after the listener confirms; replaces a running session |
| `focus.status()` | Free, `playback` | The latest focus session: waiting, playing, declined or ended, minutes left, artists in the set |
| `focus.end(playlistName?)` | Free, `playback` (+ `library:write` to save) | Ends the session, lists the artists in the set, optionally saves it as a private playlist |

Listener tools (#2808) call the same services as the web app, accept only
publicly playable catalog tracks, and answer with a plain `summary` line the
assistant can read back. Errors use stable codes (`SIGN_IN_REQUIRED`,
`RESOURCE_NOT_FOUND`, `RESOURCE_UNAVAILABLE`, `INVALID_REQUEST`, `NOT_ALLOWED`,
`NO_ACTIVE_DEVICE`). Every artist name and link in these tools, the card and
the in-chat player is the release's credited artist (`mcp/mcp_artist_credit.ts`,
over `shared/artist_attribution.ts`), never the account that uploaded it: a
single credited identity links to its profile, otherwise the name links to its
catalog credit page. `playback.play` goes through playback intents: with no
open Resonate player it answers `NO_ACTIVE_DEVICE` and plays nothing;
otherwise the web player asks the listener to confirm, and the command carries
the agent markers (`initiator: external_agent`, `agentOriginated: true`).
Each assistant play also records an `AssistantPlayCheck`, pending until the
listener confirms on their device (passed) or declines (failed). The web player
puts the markers and the `playbackCommandId` on the playback events of the
tracks it started, and `PlayPayoutTotalsService` counts an assistant play
toward payouts only once its check passed (#2812, ADR-TE-9.4).
Listener tool calls are never sent to external tracing; each is counted per
day, tool and assistant (`AssistantToolCallCount`) without listener content.
The stem tools are listed for producers licensing stems (ADR-TE-3), not for
listening.

### Published agent rules

The rules Resonate's agent tools follow (#2811, ADR-TE-9.3) live in
`backend/src/modules/mcp/agent_rules.ts` and are published three ways: as
`agentRules` in `/.well-known/mcp.json` and `GET /mcp`, and as the
`instructions` of every MCP initialize response. The public page
`/agent-rules` in the web app shows the same list (`web/src/lib/agentRules.ts`).
`agent_rules.spec.ts` fails if the server list, the page list and the wording
of ADR-TE-1, ADR-TE-2, ADR-TE-8 and ADR-TE-9 drift apart.

### Model vocabulary

`resonate://vocabulary` (#2851) is a public JSON resource on `/mcp` and
`/mcp/pro`: each entity's public name and meaning, and each status, rights
route, visibility and artist agent choice with a one-line meaning. The source
is `backend/src/modules/shared/model_vocabulary.ts`; the contributor copy and
its checks are in [model_vocabulary.md](model_vocabulary.md).

### Resonate card (MCP Apps)

`catalog.card` (#2809) declares `_meta.ui.resourceUri: "ui://resonate/card-<hash>.html"` (a hash of the card HTML: hosts cache a `ui://` resource by address, so a changed card gets a new one; every earlier address still answers with the current card, so an assistant that listed the tools before a release keeps working)
(and the older flat `ui/resourceUri`). The resource is served as
`text/html;profile=mcp-app`: one static document with inline style and script
only, and a resource CSP that allows images from the API origin and nothing
else (no fetches, frames or remote scripts). The card speaks JSON-RPC to the
host over `postMessage`: `ui/initialize`, then it renders the
`ui/notifications/tool-result` structured content with `textContent`. Its
buttons go back through the host. Play loads the tracks with `player.load` and
plays them in the card itself (an `<audio>` element, stream from the API origin
declared in the resource CSP; sound only after the listener's click), reporting
plays with `player.report`. The player has repeat (off, all, one) and plays a
loop over part of a track when `catalog.card` was called with `repeat` or
`loopStartSec`/`loopEndSec` (the card's `loop` field). It keeps the assistant
informed with `ui/update-model-context` (what plays, where, and the loop)
whenever that changes; while nothing plays in the card it shows what the
listener's other Resonate player plays (`player.state`, every 15 s, only while
the card is visible, for ten minutes after it appears); while it plays it takes
the chat queue (`player.take_queue`, every 8 s and at the end of its own queue).
"More like this" and "DJ session from this" send the request to the chat as
the listener's message with `ui/message`, only on their click. Tool calls retry
once (a server restart ends the host's MCP session) and failures show a short
line, never the raw error. Under "More ways to listen", Play here opens the card's `playHereUrl`
(the release page with `?play=1`, plus `&track=` for a track) with
`ui/open-link`, so Resonate starts on the device showing the chat and the
listener's click is the go-ahead; Play on my open Resonate calls
`playback.play` (the listener still confirms on that player); Save calls
`library.save_track`; and "Support this artist" and "Open in Resonate" use
`ui/open-link`. There is no
price or payment action. A host without MCP Apps ignores the `_meta` and shows
the text content: a summary line, the artist link and the release link.

Tool responses include planner-friendly fields for external agents:

- `catalog.search` returns `summary` and release `availableActions`. On `/mcp`
  they point at listening (open the release, show its card); on `/mcp/pro`
  they add a storefront hint for finding concrete purchasable stem IDs before
  payment planning.
- `stem.quote` returns `summary`, `availableActions`, `rights`, `policy`,
  `docs`, `priceUsdc`, `expiresAt`, and the x402 `paymentChallenge`.
- successful `stem.download` returns `summary`, `availableActions`,
  `receiptVerification`, `docs`, the full receipt, and the embedded MCP
  resource metadata.

`stem.download` does not use HTTP-level 402 at `/mcp/pro`. Missing proofs return an
MCP tool error with `code: "PAYMENT_REQUIRED"` and the same challenge shape as
`stem.quote`. Invalid proofs, facilitator failures, settlement failures, missing
stems, and unavailable resources return stable MCP tool error codes with
machine-readable recovery hints.

Stable error codes and receipt expectations for external agents are documented
in [External Agent Application Contract](external_agent_application_contract.md).

## Assistant sign-in

Issue [#2807](https://github.com/akoita/resonate/issues/2807), ADR-TE-9. An MCP
client acts for a listener only with the listener's permission, scoped and
revocable, following the MCP authorization specification:

1. A call to a scoped tool without a token answers `401` with
   `WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource/mcp"`.
2. The client reads the protected resource metadata, then the authorization
   server metadata, and registers itself (`POST /oauth/reg`, public client, no
   secret).
3. It sends the listener's browser to `/oauth/auth` with PKCE (`S256` is
   required) and `resource=<MCP URL>`. The server sends the browser to
   `/assistant-auth/consent/:uid` on the API, which checks the browser holds
   the request's cookie, then to the web app's consent page
   (`/connect/assistant?uid=…`). There the listener, signed in with their
   normal Resonate session, sees the assistant's name, where it returns to,
   and each permission in plain words, then chooses Allow or Cancel.
   Allow returns a one-time finish URL; the grant is created only when the
   browser that started the request opens it, carrying both its cookie and
   the secret. A listener tricked into approving a request someone else
   started therefore grants nothing.
4. The client swaps the code at `/oauth/token` for a 15-minute ES256 JWT access
   token (audience: the MCP URL) and a refresh token that rotates on every use.
   Reusing a spent refresh token revokes the whole grant, except during the 30
   seconds after its first use (#3170): an assistant that refreshes from two
   requests at once presents the same token twice. One request spends the token
   and issues its replacement; a repeat inside the window receives that same
   replacement refresh token (recorded as `successorId` on the spent one), with
   an access token of its own, and is logged
   (`assistant_auth.refresh_reused_in_window`). No second chain of tokens
   starts. The first use fixes the window; repeats do not extend it. A copy of a
   refresh token replayed inside the window therefore shares the real client's
   chain: it gets up to one access token's lifetime, and the next use of the
   shared replacement by the other holder, outside a window, is reuse and
   revokes the grant as usual.
   Authorization codes stay single use.
5. Calls carry `Authorization: Bearer <token>`. A call lacking the tool's scope
   answers `403` with `error="insufficient_scope"`.

```mermaid
sequenceDiagram
  participant A as Assistant (MCP client)
  participant B as Listener's browser
  participant S as Resonate API (/oauth, /mcp)
  participant W as Resonate web (/connect/assistant)
  A->>S: tools/call library.playlists (no token)
  S-->>A: 401 + resource_metadata
  A->>S: GET metadata, POST /oauth/reg
  A->>B: open /oauth/auth (PKCE, resource)
  B->>S: GET /oauth/auth
  S-->>B: 303 to /assistant-auth/consent/:uid (cookie set)
  B->>S: GET /assistant-auth/consent/:uid (cookie checked)
  S-->>B: 303 to consent page
  B->>W: consent page (signed in)
  W->>S: POST /assistant-auth/interactions/:uid/allow
  S-->>W: one-time finish URL
  B->>S: GET finish URL (cookie + secret), grant created
  S-->>B: 303 to resume URL
  B->>S: GET resume URL
  S-->>B: 303 to assistant redirect with code
  A->>S: POST /oauth/token (code + verifier)
  S-->>A: access + refresh tokens
  A->>S: tools/call with Bearer token
```

The authorization server is [oidc-provider](https://github.com/panva/node-oidc-provider),
an OpenID Certified implementation, mounted under `/oauth` by
`backend/src/modules/assistant_auth/`. Resonate writes no token, PKCE or
registration logic of its own. Its storage is `AssistantOAuthRecord`.

Scopes are free actions only and pinned by `assistant_scopes.spec.ts`:
`catalog:read`, `library:read`, `library:write`, `playback`, `taste:read`.
No scope can buy, pay, sign, hold keys or move funds. A client that asks for an
unknown scope simply does not get it.

Each allowed assistant is an `AssistantConnection`. Settings → Connected
assistants lists them and **Disconnect** deletes every token of the grant; the
MCP endpoint checks the connection and the grant on every call, so the next
call answers `401`. Every grant, refusal, token issue, refresh and revocation
writes an `AssistantAuditEvent` (ids and scope names only). OAuth endpoints are
rate limited per address (registration more tightly), and calls with a token
per assistant and per listener.

Configuration is in [Environment Variables](../deployment/environment.md)
(`ASSISTANT_OAUTH_*`). A deployed environment without signing and cookie keys
keeps assistant sign-in off; locally, keys are generated at start-up.

## 30-second local check

Start the backend, then:

```bash
export RESONATE_MCP_URL="${RESONATE_MCP_URL:-http://localhost:3000/mcp}"

curl http://localhost:3000/.well-known/mcp.json
curl http://localhost:3000/mcp
npx @modelcontextprotocol/inspector "$RESONATE_MCP_URL"
```

## Codex

Codex supports Streamable HTTP MCP servers:

```bash
codex mcp add resonate-local --url http://localhost:3000/mcp
codex mcp list
```

Equivalent `~/.codex/config.toml` entry:

```toml
[mcp_servers.resonate-local]
url = "http://localhost:3000/mcp"
```

## Claude Desktop

For Claude Desktop builds that support HTTP MCP servers, add this to the
Claude Desktop config JSON and restart the app:

```json
{
  "mcpServers": {
    "resonate-local": {
      "type": "http",
      "url": "http://localhost:3000/mcp"
    }
  }
}
```

## Cursor

For Cursor builds that support HTTP MCP servers, add this to `.cursor/mcp.json`
or the equivalent user-level MCP config:

```json
{
  "mcpServers": {
    "resonate-local": {
      "type": "http",
      "url": "http://localhost:3000/mcp"
    }
  }
}
```

## Example client

The repo includes a small smoke client:

```bash
cd examples/mcp-client
npm install
RESONATE_MCP_URL=http://localhost:3000/mcp npm run smoke
```

It connects to `/mcp`, lists tools, and calls `catalog.search`. When
`RESONATE_MCP_STEM_ID` is set, it connects to `/mcp/pro` instead and also calls `stem.quote` and demonstrates the
missing-proof `PAYMENT_REQUIRED` recovery path. `RESONATE_MCP_PAYMENT_PROOF`
enables an explicit paid `stem.download` attempt and prints a receipt summary
without dumping proof-bearing fields or audio blobs.
