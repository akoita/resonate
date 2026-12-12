# Vision Sprint 69: Remix is play

**Status:** ✅ Closed 2026-12-12. All seven slices shipped in PR #2951.
**Milestone:** [68](https://github.com/akoita/resonate/milestone/68).
**Epic:** [#2590](https://github.com/akoita/resonate/issues/2590), group "Remix is play".
**Plan:** [Remix Studio experience](../roadmap/2026-11-remix-studio-experience.md).
**Goal:** A newcomer opens the Remix Studio and plays with the song within
seconds, without reading a form of sliders.

Vision-neutral quality (ADR-BM-6). No fee, split, price or payout change.

## Why this theme

- **The studio reads like a form.** The best moves sit below a long scroll
  of sliders, and nothing invites play.
- **No first-ten-seconds moment.** The studio opens at rest, with no
  suggestion and no sound.
- **Comparing is clumsy.** Hearing the original means switching a tab.
- **Two preview behaviours.** "Describe it" asks for a preview and an apply;
  every other control is live.
- **Phones come second.** Most fans will arrive on a phone.

## Scope and order

| Order | Item | Issue | Outcome |
| --- | --- | --- | --- |
| 1 | A1 | [#2944](https://github.com/akoita/resonate/issues/2944) | Play view by default: big waveform, vibe cards that audition on touch, a suggested first vibe |
| 2 | A2 | [#2945](https://github.com/akoita/resonate/issues/2945) | Mood pad: Chill ↔ Hype, Dark ↔ Bright |
| 3 | A3 | [#2946](https://github.com/akoita/resonate/issues/2946) | Surprise me dice with a roll history |
| 4 | A4 | [#2947](https://github.com/akoita/resonate/issues/2947) | Hold to hear the original at the same position |
| 5 | B2 | [#2948](https://github.com/akoita/resonate/issues/2948) | Describe it applies live, with removable chips |
| 6 | B5 | [#2949](https://github.com/akoita/resonate/issues/2949) | Quieter header and stem rows |
| 7 | C1 | [#2950](https://github.com/akoita/resonate/issues/2950) | Phone layout of the Play view |

**Runs alongside** Vision Sprint 70 "See the song" (B1, B3, B4, B6), which
works in the same studio code. Each slice is a small PR, rebased often.

## Out of scope

- Undo history, snapshots, section colours and the grouped Create panel
  (Sprint 70).
- Stem toys, performance pads, guided first remix and moving share cards
  (later "Perform it" and "Take it out" groups).

## How we'll know it worked

- Time to first audible change after opening the studio, median under 3 s.
- Share of new studio sessions that try more than one vibe or roll the dice.
