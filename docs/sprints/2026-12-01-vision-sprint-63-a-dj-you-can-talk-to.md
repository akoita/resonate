# Vision Sprint 63: A DJ you can talk to

**Status:** ✅ Closed 2026-12-01: all eight items merged ([release notes](releases/milestone-62.md)).
**Milestone:** [62](https://github.com/akoita/resonate/milestone/62), due
2026-12-21.
**Goal:** A listener can talk to the AI DJ in their own words: steer the
session that is playing, ask about what they hear and get answers from
Resonate's own data, and see the rules the DJ follows.

## Why this theme

- **Steering is all or nothing.** A live session changes only through Update
  session, which re-plans from the filters. Listeners say what they want
  relative to now: "slower", "fewer vocals", "more like this artist".
- **No answers about the music.** Pick notes give one line. Listeners can't
  ask who is playing, what the release is or why the DJ chose it.
- **Talking to a music app is now expected.** Our answer must respect the
  artists it talks about: facts from our data with their sources, and
  artists' own words rather than a synthetic voice
  ([ADR-TE-8](../strategy/taste-engine-decisions.md#adr-te-8--the-dj-speaks-with-artists-own-words-never-a-synthetic-voice)).
- **Too many selection paths.** Every new feature has to be tested on each of
  them until one path remains.
- **Nothing here needs anyone outside the team.** Every slice can be built and
  checked on staging with seeded data.

## Approved scope and order

| Order | Tier | Axis | Issue | Outcome |
| --- | --- | --- | --- | --- |
| 1 | P0 | Tech debt | [#2754](https://github.com/akoita/resonate/issues/2754) | One production selection path, gated by the golden evaluation; the LangGraph and remote runtime adapters retired |
| 2 | P0 | Usability | [#2772](https://github.com/akoita/resonate/issues/2772) | Steer a live session in a sentence, shown as a removable chip, with undo |
| 3 | P0 | Usability | [#2771](https://github.com/akoita/resonate/issues/2771) | About this track: credits, release, measured features, pick reason and next actions, each with its source |
| 4 | P1 | Usability | [#2773](https://github.com/akoita/resonate/issues/2773) | Ask the DJ: one box to start, steer, ask and build a playlist, with a rules fallback and a daily limit |
| 5 | P1 | Trust | [#2775](https://github.com/akoita/resonate/issues/2775) | How your DJ picks: the rules shown to listeners |
| 6 | P2 | Measurement | [#2776](https://github.com/akoita/resonate/issues/2776) | Steer success, Ask the DJ use and grounding on the quality dashboard |
| 7 | P2 | Usability | [#2774](https://github.com/akoita/resonate/issues/2774) | Optional voice input through the browser's own speech recognition |
| 8 | P2 | Measurement | [#2777](https://github.com/akoita/resonate/issues/2777) | The share of the catalog with no genre family, to decide on audio retrieval |

**Dependencies.** #2754 first, so the new features are built on one path.
#2773 uses the steer from #2772 and the grounded facts from #2771. #2774
needs #2773. #2776 counts events from #2772 and #2773.

## Rules for this sprint

- One PR per issue, based on `main`.
- No fee, split, price or payout change. No money moves and no generated
  audio (ADR-BM-6: vision-neutral listening quality).
- No listener text is stored or logged, as today. A taste change is saved
  only when the listener confirms it (ADR-TE-5).
- The DJ states facts only from Resonate's own data, with sources, and says
  when it does not know (ADR-TE-8).
- Model use has an off switch, a per-listener daily limit and a rules
  fallback; staging cost stays within its monthly budget.

## Not in this sprint

- Artist-written notes and artist-recorded intros (needs invited artists).
- Listener requests shown to artists in Scene Scout.
- Resonate actions for outside assistants (sign-in, play, save, follow).
- Anything that spends money through an agent.

## Exit criteria

- A listener can steer a live session in one sentence and undo it.
- About this track shows only sourced facts, and "not known yet" otherwise.
- Ask the DJ works with the model switched off.
- The golden evaluation recall does not drop with one selection path.
- Phone and laptop layouts checked; User Guide and feature pages updated.
