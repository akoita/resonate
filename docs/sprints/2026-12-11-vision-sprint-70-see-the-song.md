# Vision Sprint 70: See the song

**Status:** ✅ Closed 2026-12-12. Started 2026-12-11, planned from the
owner's standing direction to build work that needs no outside actors.
**Milestone:** [69](https://github.com/akoita/resonate/milestone/69), due
2026-12-25.
**Goal:** In the Remix Studio you can see what the song is made of and what
you changed, and you never lose a change.

Group "See the song" of the
[studio experience plan](../roadmap/2026-11-remix-studio-experience.md)
(epic #2590). It runs next to Vision Sprint 69 "Remix is play" (A1–A4, B2,
B5, C1), which works in the same studio code.

## Why this theme

- **The Create panel reads like a form.** One long scroll of sliders hides the
  best moves below the fold.
- **The arrangement is hard to read.** Every section is the same purple block,
  so the chorus and the drop are invisible.
- **Mistakes are expensive.** Only "Describe it" can be undone, one step back.
- **Comparing ideas is clumsy.** There is no way to keep a mix and return to it.

## Scope and order

| Order | Tier | Item | Issue | Outcome |
| --- | --- | --- | --- | --- |
| 1 | P0 | B1 | [#2940](https://github.com/akoita/resonate/issues/2940) | Create panel in four cards (Vibe, Feel, Space & tone, Shape & beat), one open, summaries on the closed ones |
| 2 | P0 | B3 | [#2941](https://github.com/akoita/resonate/issues/2941) | Sections named and coloured (intro, verse, chorus, drop, bridge, outro), bolder waveforms, thin ruler |
| 3 | P0 | B4 | [#2942](https://github.com/akoita/resonate/issues/2942) | Undo and redo for every edit, shortcuts, a history drawer with named steps |
| 4 | P1 | B6 | [#2943](https://github.com/akoita/resonate/issues/2943) | Snapshots A to D, switched while playing |

**Dependencies.** B6 recalls through the B4 history, so B4 lands first. B3
has no structure detector to read from yet: it starts with an on-device
loudness heuristic labelled as a guess, and the artist's cue names win.

## Exit criteria

- Each slice is merged with focused tests, the User Guide updated and its
  screenshots refreshed.
- The studio's existing tests stay green; no saved-project or render change.
- The milestone's release exists (`docs/sprints/releases/milestone-69.md`,
  "Close A Milestone" in `docs/operations/release_process.md`).

## Not in this sprint

- A server-side structure detector (follow-up if the heuristic is not enough).
- Snapshots synced across devices; they stay on the device.
- Everything in Sprint 69 "Remix is play".

## Revenue line

Vision-neutral quality (ADR-BM-6). No fee, split, price or payout change;
artists keep at least 85% (ADR-BM-4).

## Outcome

Closed 2026-12-12. All four items shipped in one pull request,
[#2955](https://github.com/akoita/resonate/pull/2955):

- **B1 [#2940](https://github.com/akoita/resonate/issues/2940):** the Create
  panel is four cards (Vibe, Feel, Space & tone, Shape & beat), one open at a
  time, with a summary on each closed card.
- **B3 [#2941](https://github.com/akoita/resonate/issues/2941):** sections are
  named and coloured from an on-device loudness guess, labelled as a guess;
  the artist's cue names win. Bolder waveforms and a thin ruler.
- **B4 [#2942](https://github.com/akoita/resonate/issues/2942):** undo and
  redo for every edit, with keyboard shortcuts and a History drawer of named
  steps. History lasts for the session.
- **B6 [#2943](https://github.com/akoita/resonate/issues/2943):** snapshots
  A to D, switched while playing, kept on the device.

The User Guide studio articles and their screenshots were refreshed in the
same pull request. No saved-project or render change.

**Carry-over.** None from this milestone. Epic #2590 stays open for the
"Remix is play" items in Vision Sprint 69 (milestone 68). A server-side
structure detector stays a follow-up, to file only if the loudness guess is
not enough.

**Next milestone.** Not yet selected.

**Release.** Notes in
[`releases/milestone-69.md`](releases/milestone-69.md); the changelog-only
release is `milestone-69-vision-sprint-70-see-the-song`.
