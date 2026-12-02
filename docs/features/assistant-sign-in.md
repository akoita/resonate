# Assistant sign-in

**Status:** `in-progress` (sign-in, consent, Connected assistants and one
listener tool shipped in [#2807](https://github.com/akoita/resonate/issues/2807);
more listener tools follow in [#2808](https://github.com/akoita/resonate/issues/2808)).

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
| `catalog:read` | Browse the catalog | (#2808) |
| `library:read` | See your library | `library.playlists` |
| `library:write` | Edit your library | (#2808) |
| `playback` | Play on your devices | (#2808) |
| `taste:read` | Read your taste summary | (#2810) |

## Entry points

- Web: `/connect/assistant?uid=…` (consent), Settings → Connected assistants
  (`/settings?section=assistants`).
- API: `/oauth/*` (authorization server), `/.well-known/oauth-protected-resource/mcp`,
  `/.well-known/oauth-authorization-server/oauth`,
  `GET /assistant-auth/consent/:uid[/finish]` (browser-bound entry and finish),
  `GET|POST /assistant-auth/interactions/:uid[/allow|/cancel]`,
  `GET /assistant-auth/connections`, `DELETE /assistant-auth/connections/:id`.
- MCP: `library.playlists` (needs `library:read`).
- Code: `backend/src/modules/assistant_auth/`, `backend/src/modules/mcp/mcp_tool_scopes.ts`,
  `web/src/components/assistants/`, `web/src/components/settings/ConnectedAssistantsPanel.tsx`.
- Help: `/help` article `connected-assistants`.

## How to test

- `backend/src/tests/assistant_oauth.integration.spec.ts` runs the whole flow
  against the real authorization server and database: registration, PKCE,
  consent, token, scoped call, a forwarded consent link that grants nothing, `403` without the scope, refresh rotation and
  reuse detection, Disconnect then `401`, Cancel then `access_denied`, audit.
- `assistant_scopes.spec.ts` pins the scope list; `assistant_oauth_config.spec.ts`
  covers configuration; `assistantConsent.test.ts` covers the consent page's
  redirect check.
- By hand: run the backend and web locally, point an MCP client that supports
  OAuth at `http://localhost:3000/mcp`, call `library.playlists`, and follow
  the browser prompt.

## Related

- [MCP server: assistant sign-in](../architecture/mcp_server.md#assistant-sign-in)
- [Environment variables](../deployment/environment.md) (`ASSISTANT_OAUTH_*`)
- [Sprint 65 plan](../sprints/2026-12-02-vision-sprint-65-resonate-inside-your-assistant.md)
