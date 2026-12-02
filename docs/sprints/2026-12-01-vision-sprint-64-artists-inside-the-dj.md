# Vision Sprint 64: Artists inside the DJ

**Status:** ✅ Closed 2026-12-02: all six items merged ([release notes](releases/milestone-63.md)).
**Milestone:** [63](https://github.com/akoita/resonate/milestone/63), due
2027-01-04.
**Goal:** Artists speak inside the AI DJ in their own words: a written note
per track, an intro recorded in their own voice, a view of what listeners
asked the DJ for, and an assistant that drafts notes for them to approve.

## Why this theme

- **The DJ talks, the artist doesn't.** Sprint 63 lets listeners talk to
  the DJ and get sourced answers. The artist behind the track has no way to
  add their own context.
- **Artists' own words, never a synthetic voice.** ADR-TE-8 allows notes and
  intros the artist wrote or recorded and bans synthetic hosts and cloned
  voices. This sprint builds the allowed half.
- **Listener requests are a signal for artists.** Steer and Ask the DJ now
  parse requests into fixed vocabularies. Counting them, without any
  listener text, tells artists what listeners look for and can't find.
- **Built and checked without outside help.** Every slice works on staging
  with seeded tracks; the owner can record intros on tracks they control.

## Approved scope and order

| Order | Tier | Axis | Issue | Outcome |
| --- | --- | --- | --- | --- |
| 1 | P0 | Artist value | [#2794](https://github.com/akoita/resonate/issues/2794) | A short note per track in the artist's words, shown in About this track, pick notes and Ask the DJ |
| 2 | P0 | Artist value | [#2795](https://github.com/akoita/resonate/issues/2795) | Record or upload a 5–20 s intro in your own voice, with an own-voice confirmation, checks, report and takedown |
| 3 | P0 | Usability | [#2796](https://github.com/akoita/resonate/issues/2796) | Intros play before their track in DJ sessions, with Skip intro, a listener setting and a frequency cap; never counted as a play |
| 4 | P1 | Artist value | [#2797](https://github.com/akoita/resonate/issues/2797) | What listeners asked the DJ for, in Scene Scout, from fixed vocabularies with a k-anonymity floor |
| 5 | P1 | Artist value | [#2798](https://github.com/akoita/resonate/issues/2798) | An assistant drafts notes and mood tags from stored data; the artist approves; works with the model off |
| 6 | P2 | Measurement | [#2799](https://github.com/akoita/resonate/issues/2799) | Notes and intros coverage, intro plays and skips on the quality dashboard |

**Dependencies.** #2796 plays the intros stored by #2795. #2798 drafts into
the note editor from #2794. #2799 counts what #2794, #2795 and #2796 record.
#2797 builds on Scene Scout unmet demand and the steer and Ask the DJ
parsers from Sprint 63.

## Rules for this sprint

- One PR per issue, based on `main`.
- No fee, split, price or payout change. No money moves and no generated
  audio (ADR-BM-6: vision-neutral listening quality).
- Artists record their own intros. No synthetic voice, no voice cloning, no
  text-to-speech of artist notes (ADR-TE-8). Each intro carries the artist's
  own-voice confirmation.
- An intro is never a play: it counts toward no plays, stats or payouts.
- Notes and intros can be reported and taken down like other catalog
  content; takedowns write an admin audit record.
- No listener text is stored or shown to artists. Listener request counts
  use fixed vocabularies and a minimum number of listeners per row.
- Model use in the assistant has an off switch, a daily limit and a rules
  fallback; staging cost stays within its monthly budget.

## Not in this sprint

- Artist-written answers to listener questions or chat with artists.
- Intros outside AI DJ sessions (albums, playlists, radio).
- Resonate actions for outside assistants (sign-in, play, save, follow).
- Anything that spends money through an agent.

## Exit criteria

- An artist can add a note and an intro to a track, and a listener hears the
  intro in a DJ session and can skip it or turn intros off.
- A taken-down note or intro disappears everywhere at once.
- Artists see listener request counts, and no row identifies a listener.
- The assistant drafts with the model switched off, and nothing publishes
  without the artist.
- Phone and laptop layouts checked; User Guide and feature pages updated.
