# Demo script: Resonate inside your assistant

**Status:** `implemented` (Sprint 65, [#2812](https://github.com/akoita/resonate/issues/2812)).

**Who it is for:** anyone showing Resonate to artists, partners or funders. It
takes about five minutes and uses free actions only: nothing is bought, paid or
signed.

**Before you start**

- A Resonate environment with assistant sign-in on (`ASSISTANT_OAUTH_ISSUER` is
  `https`; see [environment variables](../deployment/environment.md)). The
  environment address and how to reach it are in the deployment repository's
  runbook, not here.
- An AI assistant that can add a remote MCP server with OAuth (Claude on any plan, ChatGPT on Business, Enterprise, Edu or Pro; steps in the `/help` article Try Resonate in Claude or ChatGPT). One that supports
  MCP Apps shows the Resonate card; any other shows the same thing as text.
- A listener account with a few saved tracks, signed in to Resonate in a browser
  tab you can show on screen.
- An admin account for the last step.

## 1. Connect (about 1 minute)

1. In the assistant, add the Resonate MCP server at `<api origin>/mcp`.
2. Ask: "What playlists do I have on Resonate?" The assistant opens the Resonate
   consent page.
3. Point at the page: it names the assistant, where it returns to, and each
   permission in plain words. Say: "There is no permission to buy or pay. It
   does not exist." Allow.

What it shows: the listener decides, in Resonate, what an assistant may do.

## 2. Discover (about 1 minute)

1. Ask: "Find me something calm and acoustic on Resonate."
2. Ask: "Show me the first one." The assistant shows the Resonate card: artwork,
   title, artist, the artist's own AI disclosure, and Play, Save, Support this
   artist and Open in Resonate.
3. Ask: "What do you know about my taste?" The assistant reads the short taste
   summary: a few genres and moods, never a listening history.

What it shows: discovery happens where the listener already is, and the artist
stays visible and credited.

## 3. Act (about 2 minutes)

1. Press **Save** on the card, or ask "Save it to my library."
2. Ask: "Follow this artist" and "Make a playlist called Sunday morning with it."
3. Press **Play on my Resonate**. Switch to the Resonate tab: it asks you to
   confirm the play. Confirm, and it plays.

Say: "An assistant can ask to play music, but the listener confirms on their
own device. Only confirmed plays can ever count towards an artist payout."

## 4. Stay in control (about 1 minute)

1. In Resonate, open Settings → Connected assistants. Show the permissions, the
   last use, "Preview what it sees" and the **Share my taste summary** switch.
   Turn the switch off, ask the assistant about your taste again: it no longer
   can. Turn it back on.
2. Open the public rules page (`/agent-rules`): the rules every assistant
   follows, the same ones the server sends to assistants.

## 5. The numbers (optional, admin only)

Open the AI DJ quality dashboard (`/analytics/agent-quality`) as an admin and
scroll to **Resonate inside assistants**: connected assistants, tool calls by
tool, plays asked for and how many were confirmed, saves and follows, and plays
held from payouts. Counts only: no listener, track or assistant name.

## If something goes wrong

- The assistant says no Resonate is open: open a Resonate tab, sign in, and keep
  it in front for a few seconds so it registers as a player.
- The consent page does not open: check that the assistant supports OAuth for
  remote MCP servers.
- The card shows as text: the assistant does not support MCP Apps. The flow
  works the same.

## Related

- [Assistant sign-in](assistant-sign-in.md)
- [MCP server](../architecture/mcp_server.md)
- [Sprint 65 plan](../sprints/2026-12-02-vision-sprint-65-resonate-inside-your-assistant.md)
