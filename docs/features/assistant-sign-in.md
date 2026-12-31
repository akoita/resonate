# Assistant sign-in

**Status:** `implemented` for free actions (sign-in, consent and Connected assistants shipped in
[#2807](https://github.com/akoita/resonate/issues/2807); listener tools for About
this track, save, follow, playlists and play shipped in
[#2808](https://github.com/akoita/resonate/issues/2808); the Resonate card for
MCP Apps hosts shipped in [#2809](https://github.com/akoita/resonate/issues/2809);
the taste summary shipped in [#2810](https://github.com/akoita/resonate/issues/2810);
published agent rules shipped in [#2811](https://github.com/akoita/resonate/issues/2811); the
payout hold on assistant-started plays and the admin numbers shipped in
[#2812](https://github.com/akoita/resonate/issues/2812)). Paid actions are out of
scope by decision (ADR-TE-9).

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
The assistant endpoint `/mcp` has no paid tool at all: producers license stems
on a separate endpoint, `/mcp/pro` ([#2821](https://github.com/akoita/resonate/issues/2821)).

## Permissions (scopes)

| Scope | Shown as | Used by |
| --- | --- | --- |
| (none) | | `catalog.search` (plain words such as "calm electronic" match genre and moods when the phrase itself finds nothing; each release names its credited `artistId`), `track.about` (public, never the listener's DJ pick note), `artist.about` (public artist page: profile text, releases, most listened tracks), `catalog.card` (public card; its Play and Save need the scopes below) |
| `catalog:read` | Browse the catalog | reserved; the catalog tools are public |
| `library:read` | See your library | `library.playlists`, `playlist.card` (a playlist as a card that plays in the chat, with its track ids); also needed to play or seed from a playlist |
| `library:write` | Edit your library | `library.save_track`, `artist.follow`, `playlist.create`, `playlist.add_tracks` |
| `playback` | Play on your devices | `playback.play` with track ids, a release id or a playlist id and an optional player (the listener confirms on their open Resonate player, in a prompt naming the assistant and the track), `playback.play` also takes `repeat` and a loop over part of one track, `playback.devices`, `player.load`, `player.report`, `player.state` and `player.take_queue` (the card's in-chat player, app-only), `player.queue` (the chat queue the playing card plays next), `focus.start`, `focus.status`, `focus.end` |
| `listening:read` | See your listening stats | `resonance.year` (Resonance, the year in review, as a card that plays the listener's top songs in the chat and opens `/resonance`), `listening.stats` (7, 30, 90 or 365 days); same services and privacy rules as the web pages (a taste reset or switched-off memory applies) |
| `taste:read` | Read your taste summary | `taste.summary` (switchable per assistant in Settings) |

## Entry points

- Web: `/connect/assistant?uid=…` (consent), Settings → Connected assistants
  (`/settings?section=assistants`, which also shows the server's MCP address
  with Copy; the User Guide has setup steps for Claude, Claude Code and Codex), `/agent-rules` (public rules page, linked
  from Connected assistants and the User Guide).
- Published rules (#2811): `agentRules` in `/.well-known/mcp.json` and
  `GET /mcp`, and the MCP initialize `instructions`; `agent_rules.spec.ts`
  keeps them, the page and the ADRs in step.
- API: `/oauth/*` (authorization server), `/.well-known/oauth-protected-resource/mcp`,
  `/.well-known/oauth-authorization-server/oauth`,
  `GET /assistant-auth/consent/:uid[/finish]` (browser-bound entry and finish),
  `GET|POST /assistant-auth/interactions/:uid[/allow|/cancel]`,
  `GET /assistant-auth/connections`, `DELETE /assistant-auth/connections/:id`,
  `GET /assistant-auth/taste-preview`, `PATCH /assistant-auth/connections/:id/taste`,
  `GET /assistant-focus/current`, `POST /assistant-focus/:id/stop` (focus banner).
- Credited artist: every assistant surface (tool output, cards, the in-chat
  player, the play prompt on the web player, focus artists) names the
  release's credited artist and links its single credited profile, else the
  catalog credit page; never the account that uploaded the release
  (`mcp_artist_credit.spec.ts` lists the surfaces).
- Focus sessions (#2824): `focus.start` builds a set of public, playable tracks
  for a length (10 to 180 minutes), an optional genre or genre family (the
  same matcher as AI DJ sessions, on the release genre or measured families),
  an optional mood (tracks the artist tagged with it come first), an optional
  energy band and vocals choice (no vocals keeps only tracks measured
  instrumental) and an optional seed track, release or playlist whose
  descriptor families come first; at most two tracks per artist,
  never back to back, at most 25 tracks, each with a reason. It plays through
  the same path as `playback.play` (one confirmation, `AssistantPlayCheck`).
  `focus.status` and `focus.end` report waiting, playing, declined or ended,
  minutes left and the artists in the set; `focus.end` can save the set as a
  private playlist with `library:write`. The web player shows a banner above
  the bar with the time left and Stop (`FocusSessionBanner`). Sessions are
  `AssistantFocusSession` rows (track ids and choices, never the listener's
  words).
- Artist choices (#2826): focus sets skip artists who turned off "Allow my
  music in assistant focus sessions", and `track.about` returns the artist's
  choices for agents (`artistChoices`).
- Refused calls (#2824): a scoped call without sign-in or without the scope is
  counted as `refused` per day, tool and assistant, shown on the admin
  assistant numbers next to calls and errors.
- Taste summary (#2810): `taste.summary` returns top genres and moods (3 each,
  short labels only), an energy band and the count of discoveries the listener
  came back to this week, plus one plain sentence. Never tracks, artists,
  playlists, timestamps, written notes or other listeners. Empty when the
  listener turned off "AI DJ playback trains taste". Settings → Connected
  assistants shows "Share my taste summary" per assistant (off removes
  `taste:read` from that assistant's next call, which then gets `403`, without
  disconnecting it), when it was last read, and "Preview what it sees", built by
  the same code (`GET /assistant-auth/taste-preview`). Each read is audited
  (`taste_read`) and switches are audited (`taste_sharing_on|off`).
- MCP: `track.about`, `catalog.card` (public; MCP Apps card at
  `ui://resonate/card-<hash>.html`, renamed whenever the card changes so hosts never show a cached old card), `library.playlists` (`library:read`),
  `library.save_track`, `artist.follow`, `playlist.create`,
  `playlist.add_tracks` (`library:write`), `playback.play`, `focus.start`,
  `focus.status`, `focus.end` (`playback`), `taste.summary` (`taste:read`).
  Tool calls are counted per day, tool and assistant (`AssistantToolCallCount`)
  without listener content, and never sent to external tracing.
- Assistant plays and payouts (#2812, ADR-TE-9.4): `playback.play` records an
  `AssistantPlayCheck` (pending). It passes only when the listener confirms the
  play on their own Resonate; declining or any other outcome fails it. The web
  player tags the events of the tracks it started with `initiator:
  external_agent`, `agentOriginated` and `playbackCommandId` (in memory, six
  hours). `PlayPayoutTotalsService` (`backend/src/modules/analytics/play_payout_totals.ts`)
  is the one place a payout total of plays is computed: an assistant play
  counts only once its check passed. Resonate pays no per-play payouts yet, so
  this policy is in place before the first one.
- Admin numbers (#2812): the AI DJ quality dashboard (`/analytics/agent-quality`,
  admin only) has a "Resonate inside assistants" section: connected assistants,
  listeners with one, tool calls by tool, plays asked for and their checks,
  saves, follows, playlists, and plays held from payouts. Counts only.
- Connected assistants admin page (#2863): `/admin/assistants` (admins and
  operators) lists each registered assistant with the listeners who allow it
  now, ended connections, the permissions granted (with listener counts), tool
  calls, errors and refusals per tool over 7, 30 or 90 days, and last use.
  Counts only, no listener ids. Admins can choose Revoke for everyone: after a
  passkey step-up, every live connection of that assistant loses its tokens and
  is marked revoked (same path as a listener's Disconnect, audited per
  listener in `AssistantAuditEvent` and once in the admin audit log as
  `assistant_client.revoked`). Listeners can connect it again; blocking a
  client from registering again is not built (open registration would let it
  re-register under a new id). Assistants are not accounts, so the users
  directory's Role filter "Agent wallet" (agent allowlist) never lists them.
- Demo: [assistant demo script](assistant-demo-script.md).
- Directory review (#2822): [Use Resonate from an assistant](../architecture/mcp_directory_review.md)
  (setup, permissions, privacy, test cases); `mcp_tool_rules.spec.ts` and
  `directory_review_cases.spec.ts`.
- Code: `backend/src/modules/assistant_auth/`, `backend/src/modules/mcp/mcp_tool_scopes.ts`,
  `backend/src/modules/mcp/mcp-listener-tools.service.ts`, `backend/src/modules/mcp/mcp-card.ts`,
  `web/src/components/assistants/`, `web/src/components/settings/ConnectedAssistantsPanel.tsx`.
- Help: `/help` articles `connected-assistants` and `try-in-claude-or-chatgpt`.

## Working in ChatGPT (#2903)

ChatGPT adds Resonate as a custom MCP server (Plugins → Add → Add custom MCP
server, OAuth). Plan limits are ChatGPT's: Business, Enterprise and Edu
workspaces get every tool; Pro allows read-only tools; Free, Go and Plus
cannot add a server yet. The server meets ChatGPT's requirements this way:

- Tool names: `/mcp` lists each tool as `area_action` (`catalog_search`),
  because model providers refuse dots in tool names. `tools/call` accepts both
  spellings; scopes, metrics and code keep the dotted name
  (`backend/src/modules/mcp/mcp_wire_names.ts`). Descriptions, schemas and the
  initialize instructions name tools the listed way. The card calls the listed
  names. `/mcp/pro` is unchanged.
- Each listed tool carries `securitySchemes`: `noauth` plus `oauth2` for
  public tools, `oauth2` with its one scope for the others.
- Sign-in: ChatGPT registers by DCR (its redirect is
  `https://chatgpt.com/connector_platform_oauth_redirect`), may request only
  the advertised OpenID scopes, and may send the server address with a
  trailing slash as `resource`. A sign-in request that names no listener scope
  is completed with the free scopes (the consent page already lists them all),
  and `…/mcp/` is read as `…/mcp`. The authorization response carries `iss`
  (RFC 9207), which ChatGPT checks.
- Not done: Client ID Metadata Documents (ChatGPT prefers them where offered;
  oidc-provider support is still experimental). DCR works meanwhile.
- Help: `/help` article `try-in-claude-or-chatgpt`.

## Continue with Claude (#3004)

**Status:** `partial`. The connector side is built; the sign-in button on the
Resonate sign-in page and the Settings entry are still to come
([#3004](https://github.com/akoita/resonate/issues/3004)).

Claude can offer "Continue with Claude" when someone adds a connector. It adds
`idp_hint=claude` to the authorization request, and Resonate signs the person in
with their Claude account (OpenID Connect, code flow with PKCE; Anthropic is the
OpenID provider). Docs: [Let people sign up from your connector](https://platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-from-your-connector).

1. The first stop on the API origin sees `idp_hint=claude` and sends the browser
   to Claude, once per request, with fresh state, nonce and PKCE values. Only
   `openid email profile` is asked for, never `offline_access`.
2. Claude returns to `/assistant-auth/claude/callback`. Resonate checks `state`
   and `iss` there, then moves to the request's own path, where the request
   cookie proves it is the same browser, exchanges the code and validates the
   ID token (signature, issuer, audience, expiry, nonce).
3. The account is matched by the Claude `sub` (a linked account signs in with
   Claude alone), then by a verified Claude email that is a confirmed contact
   email (the person signs in to that account to link it). Otherwise the
   person signs up the normal way; wallet keys stay with the audited provider
   and the invitation rule still applies.
4. The permission screen always shows. Allow links the Claude account
   (`ClaudeIdentity`: the pairwise `sub` only, no email or name). The existing
   cookie plus one-time secret binding guards the last step.

If Claude sign-in is cancelled or fails, the page offers the normal sign-in or
Cancel. Settings: `CLAUDE_SIGN_IN_CLIENT_ID`, `CLAUDE_SIGN_IN_CLIENT_SECRET`
([environment](../deployment/environment.md)). Tests: `claude_sign_in.spec.ts`,
`claude_sign_in.integration.spec.ts`, `assistantConsent.test.ts`.

Claude shows the dialog only for a verified directory listing whose OAuth app
is published and reviewed; a custom connector never sees it. To try it with a
custom connector, add `&idp_hint=claude` to the authorization URL by hand (the
Claude account must be a test user of the OAuth app).

## How to test

- `backend/src/tests/assistant_oauth.integration.spec.ts` runs the whole flow
  against the real authorization server and database: registration, PKCE,
  consent, token, scoped call, a forwarded consent link that grants nothing, `403` without the scope, refresh rotation and
  reuse detection with its 30-second window in which simultaneous refreshes share one replacement token (#3170), Disconnect then `401`, Cancel then `access_denied`, audit.
  It also drives every listener tool: save, follow, create a playlist, add
  tracks (a non-public track or someone else's playlist changes nothing),
  `playback.play` with no player (`NO_ACTIVE_DEVICE`) and with one (confirmation
  required, agent markers set), `403` for a write tool on a read-only token, and
  the per-tool counts. A ChatGPT-shaped client (confidential DCR, OpenID-only
  scope, slash-ended resource) signs in and calls `library_playlists`.
  `mcp_wire_names.spec.ts` and `mcp.controller.http.spec.ts` cover the listed
  names, both spellings and `securitySchemes`.
- The same spec reads the card resource (MIME type, CSP) and checks track and
  release cards; `mcp_card.spec.ts` checks the card loads no external code,
  parses no catalog text as HTML, has no payment action, calls only
  `playback.play` and `library.save_track`, and reads well as text.
- The same spec reads `taste.summary` (no track id, artist or date leaks
  through), matches it against the Settings preview, checks "last read" and the
  audit, switches sharing off (`403`, still connected) and on again, and checks
  the empty summary when taste memory is off. `assistant_taste_summary.spec.ts`
  covers the label filter; `ConnectedAssistantsPanel.test.tsx` the preview.
- `assistant_play_checks.integration.spec.ts` checks that an assistant play is
  held out of payout totals until its check passes (and that a check is settled
  once, by its own listener), and that the dashboard section returns counts
  only. The OAuth spec checks that `playback.play` records a pending check that
  passes on confirmation. Web: `assistantPlayAttribution.test.ts`,
  `playbackAnalytics.test.ts`, `AgentQualityDashboard.test.tsx`.
- `assistant_scopes.spec.ts` pins the scope list; `assistant_oauth_config.spec.ts`
  covers configuration; `assistantConsent.test.ts` covers the consent page's
  redirect check.
- By hand: run the backend and web locally, point an MCP client that supports
  OAuth at `http://localhost:3000/mcp`, call `library.playlists`, and follow
  the browser prompt. Keep a Resonate tab open and signed in, then ask the
  assistant to play a track: the tab asks you to confirm.

## Scenario suite

Listener requests, in their own words, with the test that proves each one
([#2850](https://github.com/akoita/resonate/issues/2850)). The list, the parity
table by surface and the manual pass before a release are in
[assistant_scenarios.md](../architecture/assistant_scenarios.md). Requests that
don't work yet are listed as gaps with where they are tracked.

- Run: `cd backend && npx jest assistant_scenarios` for the list checks, and
  `npm run test:integration -- assistant_scenarios` for the real endpoint
  (needs Docker).

## Vocabulary

Assistants can read what each status and artist choice means, and what each
entity is, from the MCP resource `resonate://vocabulary`, without sign-in, on
`/mcp` and `/mcp/pro`. The connect instructions point to it. The full list is in
[model_vocabulary.md](../architecture/model_vocabulary.md)
([#2851](https://github.com/akoita/resonate/issues/2851)).

## Related

- [MCP server: assistant sign-in](../architecture/mcp_server.md#assistant-sign-in)
- [Environment variables](../deployment/environment.md) (`ASSISTANT_OAUTH_*`)
- [Sprint 65 plan](../sprints/2026-12-02-vision-sprint-65-resonate-inside-your-assistant.md)
