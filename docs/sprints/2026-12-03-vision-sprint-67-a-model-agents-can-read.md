# Vision Sprint 67: A model agents can read

**Status:** ✅ Closed 2026-12-03. Notes: [milestone-66](releases/milestone-66.md).
**Milestone:** [66](https://github.com/akoita/resonate/milestone/66), due
2026-12-17.
**Goal:** Any assistant a listener connects reads one clear answer to "who
made this", and a scenario suite checks on every PR that the MCP server serves
real listener requests correctly.

## Why this theme

- **Assistants build their own views.** A listener's assistant can show
  Resonate its own way, but only as well as the data allows. Ambiguous data
  (two names for one artist) leaks into every view an assistant builds.
- **Model before screens.** Fixing the model once stops each new feature from
  reopening the same gap in every surface. Screens follow in later sprints.
- **Gaps are found by hand today.** A scenario suite makes "works in an
  assistant" a check that runs on every PR.

## Approved scope and order

| Order | Tier | Axis | Issue | Outcome |
| --- | --- | --- | --- | --- |
| 1 | P0 | Trust | [#2849](https://github.com/akoita/resonate/issues/2849) | Every surface names the credited artist through the shared resolver; a guard test blocks new direct reads of the uploading account |
| 2 | P0 | Quality | [#2850](https://github.com/akoita/resonate/issues/2850) | Scenario suite of listener requests against the MCP endpoint in CI, a manual checklist and a parity table |
| 3 | P2 | Reach | [#2851](https://github.com/akoita/resonate/issues/2851) | Published meanings for model values and a public vocabulary readable by assistants (stretch) |

**Dependencies.** #2850 includes a credited-artist scenario that relies on
#2849. Assistant tool changes already in review (credited artist in assistant
output, playlists, steerable sessions) land first; this sprint does not edit
the MCP tool files they touch.

## Rules for this sprint

- One PR per issue, based on `main`.
- Credits are the source of truth for the artist shown. The uploading account
  is shown only where a screen means the account (admin, ownership).
- Scenario tests call the real MCP endpoint; no model in the loop in CI.
- No fee, split, price or payout change (ADR-BM-6: vision-neutral
  infrastructure).

## Not in this sprint

- Schema changes to credits, playlists, listening history or sessions (next
  sprints).
- New assistant tools or in-chat screens.

## Exit criteria

- A track whose uploading account is named differently from its credited
  artist shows the credited artist in search, playlists, the play prompt,
  stores, stems and Resonance.
- The guard test and the scenario suite run in CI and pass.
