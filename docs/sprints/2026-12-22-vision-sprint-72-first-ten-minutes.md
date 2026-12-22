# Vision Sprint 72: First ten minutes

**Status:** ✅ All ten items shipped 2026-12-22, the day it started. The changelog
release closes the milestone.
**Milestone:** [71](https://github.com/akoita/resonate/milestone/71), no due
date.
**Goal:** Someone who opens Resonate for the first time hears music, or
publishes a release, within ten minutes and without help.

## Why this theme

- **Music starts too late.** The first play button on Home sits below the fold.
- **Small defects cost trust.** Cut-off buttons, unreadable inputs and wrong
  labels are what a first visitor remembers.
- **Setup asks too much at once.** Artist setup, upload and the AI DJ all show
  every choice before the first result.
- **Testers have no easy way to say what went wrong.**

## Scope and order

| Order | Tier | Issue | Outcome |
| --- | --- | --- | --- |
| 1 | P0 | [#3030](https://github.com/akoita/resonate/issues/3030) | The defects a first visitor meets are fixed |
| 2 | P0 | [#3027](https://github.com/akoita/resonate/issues/3027) | A consent question people understand, that doesn't block the page |
| 3 | P0 | [#3026](https://github.com/akoita/resonate/issues/3026) | One tap on Home starts music |
| 4 | P0 | [#3028](https://github.com/akoita/resonate/issues/3028) | The AI DJ starts in one tap |
| 5 | P0 | [#3031](https://github.com/akoita/resonate/issues/3031) | Artist setup asks only what it needs |
| 6 | P0 | [#3032](https://github.com/akoita/resonate/issues/3032) | A lighter upload |
| 7 | P0 | [#3029](https://github.com/akoita/resonate/issues/3029) | A release page that puts listening first |
| 8 | P0 | [#3034](https://github.com/akoita/resonate/issues/3034) | "Tell us" feedback from any page |
| 9 | P1 | [#3033](https://github.com/akoita/resonate/issues/3033) | A moment when a release goes live, with an image to share |
| 10 | P1 | [#3035](https://github.com/akoita/resonate/issues/3035) | A now-playing screen drawn from the song's own stems |

## Exit criteria

- Each issue is merged with focused tests, in English and French, and checked
  at phone and laptop sizes.
- A new listener and a new artist can each finish their first task in a local
  walk-through without hitting a dead end.
- The milestone's release exists (`docs/sprints/releases/milestone-71.md`,
  "Close A Milestone" in `docs/operations/release_process.md`).

## Outcome

All ten items shipped, with no carried-over issue. Left to try on real devices:
the passkey step at the end of an upload, and hearing one part alone on an
iPhone. See the [release notes](releases/milestone-71.md). The next milestone is
not selected yet.

## Not in this sprint

- New product areas. Every item improves a feature that already exists.

## Revenue line

Vision-neutral quality (ADR-BM-6). No fee, split, price or payout change;
artists keep at least 85% (ADR-BM-4).
