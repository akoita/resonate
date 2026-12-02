# Vision Sprint 65: Resonate inside your assistant

**Status:** ✅ Closed 2026-12-02: all six items merged ([release notes](releases/milestone-64.md)). Deployment wiring: [resonate-iac#355](https://github.com/akoita/resonate-iac/issues/355).
**Milestone:** [64](https://github.com/akoita/resonate/milestone/64), due
2027-01-25.
**Goal:** A listener connects Resonate to the AI assistant they already use,
with a sign-in they can see and revoke, and from the chat searches, plays on
their Resonate, saves, follows, builds playlists and asks about a track. Free
actions only. The same flow is the staging demo for funders.

## Why this theme

- **Listeners already talk to assistants.** Sprints 63 and 64 made the DJ
  conversational and put artists' own words in it. The next step is to meet
  listeners in the assistant they already open, without asking them to switch
  apps.
- **Today's MCP server sells stems to anonymous agents.** ADR-TE-3 says stems
  are a professional asset, not the headline. Listener actions need the
  listener's permission, which the server cannot ask for yet.
- **Rules are the difference.** An assistant connected to Resonate should
  find the same public rules the DJ follows: no paid placement, explainable
  picks, no spending without an approved quote, listener text not stored
  (ADR-TE-9).
- **Built and checked without outside help.** Every slice runs against a
  local backend with an MCP inspector and on staging with the owner's account.

## Approved scope and order

| Order | Tier | Axis | Issue | Outcome |
| --- | --- | --- | --- | --- |
| 1 | P0 | Trust | [#2807](https://github.com/akoita/resonate/issues/2807) | Sign in to Resonate from an assistant with OAuth 2.1 (PKCE, scoped, short-lived tokens), a consent screen, and Settings → Connected assistants to revoke |
| 2 | P0 | Listener value | [#2808](https://github.com/akoita/resonate/issues/2808) | Assistant tools for About this track, save, follow, playlists and play on my Resonate (through playback intents) |
| 3 | P1 | Artist value | [#2809](https://github.com/akoita/resonate/issues/2809) | A Resonate card in the chat: artwork, Play, Save, artist link and "Support this artist" link, no payment |
| 4 | P1 | Listener value | [#2810](https://github.com/akoita/resonate/issues/2810) | Taste passport: a readable taste summary the listener lends to an assistant and switches off in one tap |
| 5 | P1 | Trust | [#2811](https://github.com/akoita/resonate/issues/2811) | The rules Resonate's agent tools follow, in the MCP discovery file, the server instructions and a public page |
| 6 | P2 | Measurement | [#2812](https://github.com/akoita/resonate/issues/2812) | Assistant-started plays held out of payouts until checked; assistant numbers on the quality dashboard; demo script |

**Dependencies.** Every listener tool (#2808, #2809, #2810) needs the
sign-in and scopes from #2807. #2812 counts what #2808 records. #2811 is
independent and can ship any time. The deployment half of #2807 (signing key
secret, issuer URL) is
[resonate-iac#355](https://github.com/akoita/resonate-iac/issues/355).

## Rules for this sprint

- One PR per issue, based on `main`.
- Free actions only. No scope, tool or card can buy, pay, sign, hold keys or
  move funds (ADR-TE-1, ADR-TE-9). A test pins the scope list.
- The authorization server is built on a maintained, standards-certified
  OAuth library. Resonate does not hand-write token issuance or signing.
- Every grant and revocation is audited; tokens are short-lived and
  revocable from Settings.
- Assistant-started plays carry the agent-intent flag and count toward no
  payout until checked.
- Listener content (typed text, listening history) never leaves Resonate
  through a tool; the taste summary is a short, previewable digest.
- `security-ai` and `security-review` run on #2807 and #2808 before merge;
  no open High or Critical finding.
- No fee, split, price or payout rate change (ADR-BM-6: vision-neutral
  infrastructure).

## Not in this sprint

- Any purchase, tip or payment through an assistant (Phase 4, after funding,
  an external audit and the wallet decision).
- Agent-to-agent protocols, on-chain agent identity work (ADR-TE-6).
- Listing Resonate in assistant directories or app stores (needs the owner
  and production).
- Voice assistants and smart speakers.

## Exit criteria

- From an MCP client, a listener signs in, saves a track, follows its artist,
  builds a playlist and starts playback on their open Resonate tab, then
  disconnects the assistant in Settings and the next call fails.
- The card renders in an MCP Apps host and degrades to text elsewhere.
- The taste summary preview in Settings matches what the assistant receives.
- The published rules match ADR-TE-1, ADR-TE-2, ADR-TE-8 and ADR-TE-9.
- Assistant-started plays are excluded from payout totals until checked.
- Phone and laptop layouts of the consent screen and Connected assistants
  checked; User Guide and feature pages updated.
