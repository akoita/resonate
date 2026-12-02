# Vision Sprint 66: Resonate as a plugin

**Status:** ✅ Closed 2026-12-02 ([milestone-65 notes](releases/milestone-65.md)).
**Milestone:** [65](https://github.com/akoita/resonate/milestone/65), due
2027-02-14.
**Goal:** A listener installs Resonate in Claude or Codex in one step, from a
plugin that carries the server, a skill and the agent rules; the server passes
the checks assistant directories apply; paying producer tools live on their
own endpoint; and people who work with an assistant can start a focus session
that plays on their own Resonate.

## Why this theme

- **Sprint 65 built the core.** A remote MCP server with sign-in, listener
  tools, a card for MCP Apps hosts and published rules. What is missing is the
  packaging assistants now expect: a plugin with skills that teach the
  assistant to use the tools well.
- **One folder, every host.** Claude (chat, Cowork, Claude Code) and Codex
  load the same Agent Skills format. A plugin with two manifests that point at
  one server reaches all of them.
- **Directory rules match our rules.** Directories do not list servers that
  move money, and they ask for accurate tool hints, clear errors and test
  cases. Moving paying tools to their own endpoint and meeting those checks now
  keeps a later listing a paperwork step.
- **A use that starts where people work.** Focus sessions bring the DJ into
  the tools developers already use all day, with the listener in control.

## Approved scope and order

| Order | Tier | Axis | Issue | Outcome |
| --- | --- | --- | --- | --- |
| 1 | P0 | Trust | [#2821](https://github.com/akoita/resonate/issues/2821) | Paying producer tools move to `/mcp/pro`; `/mcp` serves free tools only |
| 2 | P0 | Trust | [#2822](https://github.com/akoita/resonate/issues/2822) | Every tool has a title, accurate hints, an output schema and clear errors; a rules spec and an eval set; a public docs page |
| 3 | P0 | Reach | [#2823](https://github.com/akoita/resonate/issues/2823) | Plugin repository with Claude and Codex manifests, a `resonate-listening` skill and a marketplace file |
| 4 | P1 | Listener value | [#2824](https://github.com/akoita/resonate/issues/2824) | Focus sessions: start, status and end from an assistant; plays on the listener's Resonate after one confirmation |
| 5 | P1 | Artist value | [#2826](https://github.com/akoita/resonate/issues/2826) | Artist choices for agents: focus sessions, licensing search, AI use, with safe defaults |
| 6 | P2 | Listener value | [#2825](https://github.com/akoita/resonate/issues/2825) | Optional focus hooks and a `resonate-focus` skill for coding assistants |

**Dependencies.** #2822 builds on the split in #2821. #2823 points at the
cleaned `/mcp`. #2825 needs #2824 and #2823. #2824 reads the artist choice from
#2826 when it lands first; otherwise #2826 adds the filter.

## Rules for this sprint

- One PR per issue, based on `main`.
- Free actions only on `/mcp` and in the plugin (ADR-TE-1, ADR-TE-9). A test
  pins the tool list of each endpoint.
- Skills and tool descriptions say what a tool does; they never tell the
  assistant to call other tools the listener did not ask for, and they hold no
  secrets.
- Focus sessions follow the assistant play check: plays count toward no payout
  until the listener confirms on their own Resonate. No generated filler
  (ADR-TE-4). Hooks never start a session.
- Artist defaults: focus sessions on, licensing search "ask", AI use and
  training "never".
- `security-ai` and `security-review` on #2821 and #2824 before merge; no open
  High or Critical finding.
- No fee, split, price or payout rate change (ADR-BM-6: vision-neutral
  infrastructure).

## Not in this sprint

- Submitting to any assistant directory or registry (needs production, a
  verified publisher identity and the owner).
- Any purchase or licence payment through an assistant.
- Artist tools for assistants, licensing search and the consent lookup (next
  sprints).

## Exit criteria

- `/mcp` lists no paying tool; `/mcp/pro` keeps the stem quote and download
  behavior.
- The rules spec covers every tool; the eval set passes locally and in CI.
- The plugin installs from its marketplace in Claude Code and Codex and lists
  the Resonate tools.
- From an MCP client, a listener starts a focus session, confirms it on their
  Resonate, ends it and saves the set as a playlist.
- An artist who turned focus sessions off never appears in one.
- Phone and laptop layouts checked; User Guide and feature pages updated.
