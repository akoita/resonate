---
name: writing-resonate-user-guide
description: >-
  House style for the in-app User Guide (`/help`): useful, concise, structured,
  illustrated. Use whenever you add or edit an article in
  `web/src/lib/help/content.ts`, including the one-line updates a feature PR
  makes. Do NOT use for developer docs under `docs/`, UI microcopy, marketing
  copy, or legal text.
license: MIT
allowed-tools: Read Grep Glob Bash
metadata:
  author: akoita
  project: resonate
  version: "1.0.0"
---

# Writing the Resonate User Guide

The guide answers "how do I…?" for someone in the middle of using Resonate.
They scan; they do not read. Every rule below serves that reader.

The content model, screenshot passes and tests are in
[`docs/features/user_manual.md`](../../../docs/features/user_manual.md). This
skill is only about how the words and blocks are shaped.

## The four rules

1. **Useful.** Every sentence answers a question a reader could ask. Cut
   history ("since the starters were renamed"), internal reasoning, repeated
   caveats and anything the screen already says.
2. **Concise.** One idea per sentence, one topic per paragraph. Prefer the
   short word. Say a fact once, in the section where a reader would look for
   it, and link to it from elsewhere ("see *Only what you asked for*").
3. **Structured.** Pick the block that matches the content's shape (table
   below), not a paragraph by default. A heading a reader can scan beats a
   sentence they must parse.
4. **Illustrated.** When a screen exists, show it. One annotated screenshot
   saves a paragraph of "on the left… below that…".

## Pick the block by the shape of the content

| Content | Block |
| --- | --- |
| What it is and why it matters (2–3 sentences) | `paragraph` |
| Do this, then this | `steps` |
| Several independent facts or options | `list` |
| Buttons, controls, terms and what each does | `definitions` |
| The same few attributes across several things (status → meaning, option → effect) | `table` |
| A long section that needs scannable parts | `subheading` + blocks, or split into sections |
| A privacy promise, a limit, a warning | `callout` (one per idea) |
| A screen | `figure` |

## Hard limits (enforced by `web/src/lib/help/style.test.ts`)

| Unit | Limit |
| --- | --- |
| Paragraph or callout | 60 words |
| List item or step | 45 words |
| Definition or table cell | 60 words |
| Section body | 400 words |

When text does not fit, **restructure, do not trim to the limit**: split the
step into sub-steps, move control names into `definitions`, move a long aside
into its own section. The test's legacy allowlist may only shrink.

## Writing rules

- **Lead with the action or the answer.** "Tap Not this to remove a
  track", not "If a track isn't right for you, there is a button…".
- **Name controls exactly as the UI does**, without quotes or bold markup
  (blocks render as plain text). Use → for paths: Settings → AI DJ.
- **Second person, present tense, active voice.** "Your DJ adds more picks",
  not "More picks will be added".
- **Facts belong in the article that owns the feature.** Another article gets
  one sentence and a pointer ("See *AI DJ & Sonic Radar*").
- **Edge cases go last**, grouped under a heading such as *Limits* or *If
  something goes wrong*, not woven into the main flow.
- **Privacy and money promises stay exact.** Shorten the wording, never the
  guarantee (what is kept, who sees it, for how long, what is never bought).
- **Honest status.** Say "not available yet" plainly; keep `status` accurate.
- **Artist-first.** Lead with what the feature does for listeners and
  artists. Mention AI generation last, and never as the selling point.
- **No filler.** Delete "simply", "just", "easily", "note that", "please",
  "in order to", "it's worth mentioning", and any sentence that restates the
  heading.

## When a feature PR changes the guide

Most guide bloat comes from appending one more sentence to the nearest
paragraph. Instead:

1. Find the section that owns the behaviour (search `content.ts` for the
   control's label).
2. Put the new fact in the block that matches its shape: a new list item, a
   new definition, a new table row, a new subsection.
3. If the section now passes 400 words, split it.
4. Remove whatever the change made false or redundant.
5. Run `cd web && npx vitest run src/lib/help` and look at the rendered page
   (`/help/<slug>`) once on a phone width.

## Before and after

Before (a step, 120 words):

> When a session is live, three buttons steer the set. Skip moves on to the
> next pick. Not this tells your DJ the track was wrong for you, takes it out
> of the queue, and asks the DJ for a replacement; it will not offer that track
> again in the same session. More like this asks the DJ for tracks close in
> sound…

After (a `definitions` block under a "Steer the set" heading):

| Control | What it does |
| --- | --- |
| Skip | Plays the next pick. |
| Not this | Removes the track and asks for a replacement. It won't come back this session. |
| More like this | Replaces the unplayed picks with tracks close in sound. |
