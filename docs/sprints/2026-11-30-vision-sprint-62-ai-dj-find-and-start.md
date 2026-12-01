# Vision Sprint 62: An AI DJ you can find and start fast

**Status:** ✅ Closed on 2026-12-01 (all eight items merged). #2754 stays in
the backlog. Release notes: [milestone-61](releases/milestone-61.md).
**Milestone:** [61](https://github.com/akoita/resonate/milestone/61), due
2026-12-14.
**Goal:** The AI DJ, the lead listening feature, is one click away from
anywhere, reads well on any screen, asks for little before the first track,
and plays that first track within seconds.

## Why this theme

- **Hard to find.** The AI DJ lived as section 10 of Home, below Drops; the
  only ways in were the Home hero button or scrolling.
- **Hard to read.** Inside Home it took the full page width: very long lines,
  the Start button far from the sentence box, small low-contrast text.
- **Too much before the first track.** Four starter rows, the Adjust row,
  Discovery, explicit and about eight help lines show at once.
- **Slow and fragile first picks.** The first batch is chosen after the start
  request returns, and the page polls Session History to find it.
- **Nothing here needs anyone outside the team.** Every slice can be built
  and checked with seeded data.

## Approved scope and order

| Order | Tier | Axis | Issue | Outcome |
| --- | --- | --- | --- | --- |
| 1 | P0 | Usability | [#2746](https://github.com/akoita/resonate/issues/2746) | An AI DJ page with a sidebar entry right after Catalog; Home keeps a short card; old links lead there; a player-bar mark on DJ picks |
| 2 | P0 | Usability | [#2747](https://github.com/akoita/resonate/issues/2747) | Two columns on wide screens with a sticky Now & Up Next; Start next to the sentence; Enter starts |
| 3 | P0 | Usability | [#2748](https://github.com/akoita/resonate/issues/2748) | One starter row by default, a starter starts the session, the rest under Fine-tune, AA contrast |
| 4 | P1 | Known issue | [#2749](https://github.com/akoita/resonate/issues/2749) | A first track within seconds of Start; the rest delivered over the live events; no history polling |
| 5 | P1 | Usability | [#2750](https://github.com/akoita/resonate/issues/2750) | Resume when idle, a visible "picking" state, artist-first pick notes with Follow |
| 6 | P2 | Usability | [#2751](https://github.com/akoita/resonate/issues/2751) | History with art, Play again, Save as playlist and real durations |
| 7 | P2 | Tech debt | [#2752](https://github.com/akoita/resonate/issues/2752) | One state flow for the panel, one request for its data |
| 8 | P2 | Measurement | [#2753](https://github.com/akoita/resonate/issues/2753) | Time to first track, early skips and Not this taps on the quality dashboard |

**Dependencies.** #2747 and #2748 build on the page from #2746. #2750 reads
the starting state #2749 adds. #2752 is easier after #2747–#2748 settle.

## Rules for this sprint

- One PR per issue, based on `main`; `/ship` where it is available.
- No fee, split, price or payout change. No money moves (ADR-BM-6:
  vision-neutral listening quality).
- No listener text is stored or logged, as today.

## Not in this sprint

- Keeping one production selection path ([#2754](https://github.com/akoita/resonate/issues/2754)):
  large, and it needs the golden evaluation as its gate.

## Exit criteria

- The AI DJ is reachable from the sidebar on every page, and old links land on
  it.
- At 1366, 1920 and 3000 px wide and at phone width the page is readable with
  no horizontal scroll, and Start sits next to the sentence.
- A first-time listener can start a session with one tap.
- With the model runtime slow or failing, the first track still plays within
  a few seconds.

## Outcome

All eight items shipped:
- #2746 (PR #2755), #2747 (#2758), #2748 (#2760) and #2749 (#2763).
- #2750 (#2764) and #2751 (#2765).
- #2752 in three slices (#2766, #2768, #2769) and #2753 (#2767).

The AI DJ now has its own page and sidebar entry, and a starter starts a session in one tap. The first picks come with the start reply, so the first track no longer waits for the model. The panel loads its data with one request and runs its state through two tested reducers. Its size went from 1,749 to 1,186 lines.

Each change is covered by unit and HTTP tests, and by the existing end-to-end specs for the AI DJ.
