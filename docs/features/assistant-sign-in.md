# Assistant sign-in

**Status:** `in-progress` (sign-in, consent and Connected assistants shipped in
[#2807](https://github.com/akoita/resonate/issues/2807); listener tools for About
this track, save, follow, playlists and play shipped in
[#2808](https://github.com/akoita/resonate/issues/2808); the Resonate card for
MCP Apps hosts shipped in [#2809](https://github.com/akoita/resonate/issues/2809);
the taste summary ([#2810](https://github.com/akoita/resonate/issues/2810)) follows).

**Who it is for:** listeners who use an AI assistant, and developers of MCP
clients.

**Decision:** ADR-TE-9 in [taste engine decisions](../strategy/taste-engine-decisions.md):
outside assistants act only with the listener's permission, and for free.

## What it does

An AI assistant that speaks the Model Context Protocol asks to connect. The
listener sees a Resonate page naming the assistant, where it returns to, and
what it wants to do in plain words, then allows or cancels. An allowed
assistant can call the listener tools its permissions cover until the listener
disconnects it in Settings.

No permission can buy, pay, sign, hold keys or move funds. They do not exist.

## Permissions (scopes)

| Scope | Shown as | Used by |
| --- | --- | --- |
| (none) | | `catalog.search`, `track.about` (public, never the listener's DJ pick note), `catalog.card` (public card; its Play and Save need the scopes below) |
| `catalog:read` | Browse the catalog | reserved; the catalog tools are public |
| `library:read` | See your library | `library.playlists` |
| `library:write` | Edit your library | `library.save_track`, `artist.follow`, `playlist.create`, `playlist.add_tracks` |
| `playback` | Play on your devices | `playback.play` (the listener confirms on their open Resonate player) |
| `taste:read` | Read your taste summary | (#2810) |

## Entry points

- Web: `/connect/assistant?uid=…` (consent), Settings → Connected assistants
  (`/settings?section=assistants`).
- API: `/oauth/*` (authorization server), `/.well-known/oauth-protected-resource/mcp`,
  `/.well-known/oauth-authorization-server/oauth`,
  `GET /assistant-auth/consent/:uid[/finish]` (browser-bound entry and finish),
  `GET|POST /assistant-auth/interactions/:uid[/allow|/cancel]`,
  `GET /assistant-auth/connections`, `DELETE /assistant-auth/connections/:id`.
- MCP: `track.about`, `catalog.card` (public; MCP Apps card at
  `ui://resonate/card.html`), `library.playlists` (`library:read`),
  `library.save_track`, `artist.follow`, `playlist.create`,
  `playlist.add_tracks` (`library:write`), `playback.play` (`playback`).
  Tool calls are counted per day, tool and assistant (`AssistantToolCallCount`)
  without listener content, and never sent to external tracing.
- Code: `backend/src/modules/assistant_auth/`, `backend/src/modules/mcp/mcp_tool_scopes.ts`,
  `backend/src/modules/mcp/mcp-listener-tools.service.ts`, `backend/src/modules/mcp/mcp-card.ts`,
  `web/src/components/assistants/`, `web/src/components/settings/ConnectedAssistantsPanel.tsx`.
- Help: `/help` article `connected-assistants`.

## How to test

- `backend/src/tests/assistant_oauth.integration.spec.ts` runs the whole flow
  against the real authorization server and database: registration, PKCE,
  consent, token, scoped call, a forwarded consent link that grants nothing, `403` without the scope, refresh rotation and
  reuse detection, Disconnect then `401`, Cancel then `access_denied`, audit.
  It also drives every listener tool: save, follow, create a playlist, add
  tracks (a non-public track or someone else's playlist changes nothing),
  `playback.play` with no player (`NO_ACTIVE_DEVICE`) and with one (confirmation
  required, agent markers set), `403` for a write tool on a read-only token, and
  the per-tool counts.
- The same spec reads the card resource (MIME type, CSP) and checks track and
  release cards; `mcp_card.spec.ts` checks the card loads no external code,
  parses no catalog text as HTML, has no payment action, calls only
  `playback.play` and `library.save_track`, and reads well as text.
- `assistant_scopes.spec.ts` pins the scope list; `assistant_oauth_config.spec.ts`
  covers configuration; `assistantConsent.test.ts` covers the consent page's
  redirect check.
- By hand: run the backend and web locally, point an MCP client that supports
  OAuth at `http://localhost:3000/mcp`, call `library.playlists`, and follow
  the browser prompt. Keep a Resonate tab open and signed in, then ask the
  assistant to play a track: the tab asks you to confirm.

## Related

- [MCP server: assistant sign-in](../architecture/mcp_server.md#assistant-sign-in)
- [Environment variables](../deployment/environment.md) (`ASSISTANT_OAUTH_*`)
- [Sprint 65 plan](../sprints/2026-12-02-vision-sprint-65-resonate-inside-your-assistant.md)
