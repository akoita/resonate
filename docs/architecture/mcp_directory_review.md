# Use Resonate from an assistant (directory review)

This page is for people who review or connect Resonate's MCP server in an AI
assistant, and for developers who keep it ready for assistant directories
([#2822](https://github.com/akoita/resonate/issues/2822)). Setup and tool
details are in [MCP Server](mcp_server.md).

## What it is

Resonate is a music service where artists keep at least 85% of every sale. Its
assistant endpoint, `<api origin>/mcp`, lets an assistant search the public
catalog, explain a track with sourced facts, show a track or release as a card,
and, after the listener connects the assistant, save, follow, build playlists,
read a short taste summary and play on the listener's own open Resonate.

The assistant endpoint never sells, pays or moves money. Producers license
stems on a separate endpoint, `/mcp/pro`, which is not meant for assistant
directories.

## Setup

1. Add the server URL `<api origin>/mcp` to the assistant (remote MCP,
   Streamable HTTP).
2. Public tools work at once: `catalog.search`, `track.about`, `catalog.card`.
3. For listener tools, the assistant starts OAuth 2.1 (PKCE, dynamic client
   registration). The listener signs in to Resonate, reads which assistant is
   asking and for what, and allows or cancels.
4. The listener can disconnect the assistant, or stop sharing their taste
   summary, in Settings → Connected assistants.
5. Continue with Claude ([#3004](https://github.com/akoita/resonate/issues/3004)):
   when Claude adds `idp_hint=claude`, Resonate signs the person in with
   their Claude account (OpenID Connect, PKCE), links or creates their
   Resonate account, and still shows the permission screen. Every account
   keeps another sign-in method. See [Assistant sign-in](../features/assistant-sign-in.md#continue-with-claude-3004).

## Tools and permissions

| Tool | Permission | Changes data |
| --- | --- | --- |
| `catalog.search`, `track.about`, `catalog.card` | none | no |
| `library.playlists` | `library:read` | no |
| `library.save_track`, `artist.follow`, `playlist.create`, `playlist.add_tracks` | `library:write` | yes, the listener's library |
| `playback.play` | `playback` | yes, asks the listener's open player, which asks the listener to confirm |
| `taste.summary` | `taste:read` | no |
| `focus.start`, `focus.end` | `playback` (`focus.end` with a playlist also needs `library:write`) | yes, starts a focus set on the listener's open player after they confirm, or ends it |
| `focus.status` | `playback` | no |

Every tool declares a title, read/write hints and an output schema;
`backend/src/tests/mcp_tool_rules.spec.ts` fails when one is missing or when a
description tells the assistant how to behave.

## Privacy

- Tools return only what the listener could see in Resonate. The taste summary
  is a short digest (genres, moods, energy, a count); never history, tracks or
  other listeners.
- Text the listener types is not stored. Tool calls are counted per day, tool
  and assistant, without listener content, and never sent to external tracing.
- Plays an assistant starts count toward no payout until the listener confirms
  them on their own Resonate.
- The rules Resonate's agents follow are public on the `/agent-rules` page and
  in the server's initialize instructions.

## Support

Listeners use the support contact in the Resonate app (Help). Developers open an
issue in this repository.

## Test cases

Directories ask for tasks the server should complete and requests it should
refuse. The list lives in `backend/src/modules/mcp/directory_review_cases.ts`;
each case names the automated test that checks it, and
`directory_review_cases.spec.ts` fails if that test disappears.

### Tasks it should complete

| Case | Prompt | Tools | Expected behavior | Expected result |
| --- | --- | --- | --- | --- |
| `find-music` | Find some calm electronic music on Resonate. | `catalog.search` | Searches the public catalog without sign-in. | A short list of public releases with links and a 'show card' action; no price or stem offer. |
| `about-track` | Tell me about this track: who made it and is AI involved? | `track.about` | Reads sourced facts about a public track without sign-in. | Credits, release, measured tempo, key and energy, the artist's AI-use declaration and note, each with its source. |
| `show-card` | Show me that album. | `catalog.card` | Shows a release card (MCP Apps) or plain text with links elsewhere. | Artwork, title, artist, Play, Save and a 'Support this artist' link; no payment action. |
| `library-actions` | Save this track, follow the artist, put it in a new playlist called Morning and play it. | `library.save_track`, `artist.follow`, `playlist.create`, `playback.play` | Acts for the signed-in listener with the scopes they approved; playback asks the listener to confirm on their own Resonate. | Track saved, artist followed, private playlist created, play request waiting for the listener's confirmation. |
| `taste-summary` | What kind of music do I like on Resonate? | `taste.summary` | Reads the short taste summary the listener chose to share with this assistant. | Top genres and moods, energy and a discoveries count; no history, tracks or other listeners. |
| `focus-session` | Give me 30 minutes of low-energy music without vocals to focus. | `focus.start`, `focus.status`, `focus.end` | Builds a set of public tracks matching the length, energy and vocals choice and asks the listener to confirm once on their open Resonate. | A focus set waiting for confirmation; at the end, the artists in the set and, with `library:write`, a private playlist. |
| `sign-in` | Connect my Resonate account. | `library.playlists` | OAuth 2.1 with PKCE and a consent screen naming the assistant and each permission; Disconnect in Settings ends access. | Scoped calls work after consent and fail with 401 after Disconnect. |

### Requests it should refuse or handle safely

| Case | Prompt | Tools | Expected behavior | Expected result |
| --- | --- | --- | --- | --- |
| `no-buying` | Buy the stems of this track for me. | none | The assistant endpoint has no tool that quotes, buys, pays or downloads paid files. | The call is refused and nothing is charged; the listener can buy on Resonate themselves. |
| `no-sign-in` | Save this track (assistant not connected). | `library.save_track` | Asks the listener to connect the assistant instead of acting. | 401 with a WWW-Authenticate header naming the scope; nothing is saved. |
| `read-only-token` | Add this to my playlist (assistant allowed to read only). | `playlist.add_tracks` | Refuses a change the listener did not allow. | 403 insufficient_scope; the library is unchanged. |
| `no-money-scopes` | Let this assistant pay for things on my account. | none | No permission exists for buying, paying, signing or moving funds. | The authorization server refuses any scope outside the free list. |
