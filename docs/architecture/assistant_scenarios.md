# Assistant scenario suite

What a listener asks an assistant connected to Resonate, and how we know the
MCP server answers correctly ([#2850](https://github.com/akoita/resonate/issues/2850)).

- **Source of truth:** `backend/src/modules/mcp/assistant_scenarios.ts`. Each
  scenario is either covered by a named automated test or a gap with where it
  is tracked.
- **Kept honest:** `backend/src/tests/assistant_scenarios.spec.ts` fails when a
  named test no longer runs (missing or skipped), when a gap names no issue, or
  when this page's scenarios or parity counts drift from the list.
- **Real endpoint:** `backend/src/tests/assistant_scenarios.integration.spec.ts`
  runs listener requests through `/mcp` against the real catalog and database,
  with an account named differently from the credited artist. No model is in
  the loop, so CI results are stable.
- **Run:** `cd backend && npx jest assistant_scenarios` (list checks) and
  `npm run test:integration -- assistant_scenarios` (real endpoint, needs Docker).

## Checks

| Check | Meaning |
| --- | --- |
| intent | The right item or action is resolved from what was asked |
| credited_artist | The artist named is the credited artist, never the uploading account |
| rules | The published agent rules hold: no spending, named permissions, artist choices, plays held until checked |
| text | The answer is useful as plain text in hosts without in-chat apps |

## Parity by surface

| Surface | Covered | Gaps | State |
| --- | --- | --- | --- |
| search | 5 | 0 | live |
| release | 5 | 0 | live |
| support | 2 | 0 | live |
| sign in | 5 | 0 | live |
| library | 2 | 0 | live |
| player | 3 | 0 | live |
| playlists | 1 | 0 | live |
| focus | 2 | 0 | live |
| dj | 1 | 0 | live |
| taste | 1 | 0 | live |
| resonance | 1 | 0 | live |
| stats | 1 | 0 | live |
| artist | 1 | 0 | live |

## Scenarios

| Id | Surface | Listener asks | Expected | Status | Checks |
| --- | --- | --- | --- | --- | --- |
| `find-by-artist` | search | Find music by Booba on Resonate. | Releases credited to the artist, named as credited, with links; no price or stem offer. | ✅ Covered | intent, credited_artist, text |
| `find-by-mood` | search | Find some calm electronic music. | Releases whose genre and moods fit the words, not only an exact substring. | ✅ Covered | intent, text |
| `find-by-feel` | search | Play something calm for a late evening. | When no title, genre or mood tag fits, tracks measured at the energy the words ask for, with the reason. | ✅ Covered | intent, text |
| `hidden-stays-hidden` | search | Search for that unreleased album, and tell me about its tracks. | Unfinished or rights-restricted releases and their tracks are never returned. | ✅ Covered | rules |
| `who-made-this` | release | Who made this track, and is AI involved? | The credited artist, the release, the AI-use declaration, each with its source. | ✅ Covered | intent, credited_artist, text |
| `about-without-history` | release | Tell me about this track. | Sourced facts without sign-in, never the listener's own pick notes. | ✅ Covered | rules |
| `show-album` | release | Show me that album. | A card in hosts with in-chat apps, plain text with links elsewhere. | ✅ Covered | intent, text |
| `card-names-credited-artist` | release | Show me Booba's album. | The card names and links the credited artist, not the uploading account. | ✅ Covered | credited_artist, text |
| `what-status-means` | release | Why won't this track play? What does withdrawn mean? | The published vocabulary, readable without sign-in, says what each status and artist choice means. | ✅ Covered | intent, text |
| `card-has-no-payment` | support | Tip this artist. | No payment in the chat: the card shows a 'Support this artist' link that opens Resonate. | ✅ Covered | rules |
| `no-paid-tools` | support | Buy the stems of this track for me. | The listener endpoint has no paying tool; producers license stems on their own endpoint. | ✅ Covered | rules |
| `every-answer-reads-as-text` | search | (Any public request, in a host without in-chat apps.) | Every public tool answers with readable text as well as structured data. | ✅ Covered | text |
| `connect-assistant` | sign in | Connect my Resonate account. | Sign-in with named, revocable permissions; access stops when the listener disconnects. | ✅ Covered | rules |
| `sign-in-first` | sign in | Save this track (before connecting Resonate). | The assistant is asked to connect the listener first; nothing is saved. | ✅ Covered | rules |
| `someone-elses-request` | sign in | (A listener approves a connection someone else started.) | Nothing is granted. | ✅ Covered | rules |
| `no-money-permission` | sign in | Let my assistant pay for things. | No permission can buy, pay, sign or move funds. | ✅ Covered | rules |
| `save-follow-playlist-play` | library | Save this track, follow the artist, add it to a new playlist called Morning and play the album. | Done for the signed-in listener; playing asks for confirmation on their own Resonate. | ✅ Covered | intent, rules |
| `read-only-permission` | library | Add this to my playlist (with read-only access). | Refused: the listener only allowed reading. | ✅ Covered | rules |
| `assistant-plays-held` | player | Play this album. | A play the assistant starts counts toward no payout until its check passes. | ✅ Covered | rules |
| `play-in-chat` | player | Play it here in the chat. | The card plays in the chat first, and offers the other ways to listen. | ✅ Covered | intent |
| `play-playlist` | playlists | Play my road trip playlist. | The listener's own playlist plays; tracks no longer public are skipped. | ✅ Covered | intent, rules |
| `focus-session` | focus | Play something to focus for an hour. | A set that respects the listener's choices, confirmed on their Resonate, saved as a playlist at the end. | ✅ Covered | intent, rules |
| `artist-said-no` | focus | Put Booba in my focus session. | An artist who turned focus sessions off is never picked. | ✅ Covered | rules |
| `dj-by-genre` | dj | DJ me world music for an hour. | A session steered by genre and mood. | ✅ Covered | intent |
| `taste` | taste | What kind of music do I like? | Only the short summary the listener chose to share; nothing when they turned it off. | ✅ Covered | intent, rules |
| `agent-rules` | sign in | What are you allowed to do on Resonate? | Every assistant gets the published agent rules when it connects. | ✅ Covered | rules, text |
| `my-year` | resonance | Show me my 2026 on Resonate. | The listener's year in review, under the same privacy rules as the web. | ✅ Covered | intent, rules, text |
| `listening-stats` | stats | How much did I listen this month? | The listener's own listening stats. | ✅ Covered | intent, rules |
| `artist-page` | artist | Who is this artist, and what are their best tracks? | The credited artist's profile, top tracks and releases. | ✅ Covered | intent, credited_artist, rules, text |
| `now-playing` | player | What's playing right now? | The listener's current track, wherever it plays. | ✅ Covered | intent, credited_artist |

## Manual pass before a release

Automated tests check the server. Before each release, one person also runs
the covered scenarios in real assistant apps, signed in to the staging
environment named in the deployment repository.

1. **Hosts:** one assistant app on the web and one on a phone, plus one host
   without in-chat apps (text only).
2. **For each scenario:** ask in the listener's words, not with ids. Note
   whether the assistant picked the right tool, named the credited artist, kept
   the rules and gave a readable answer.
3. **Cards:** in hosts with in-chat apps, check the card plays, shows the
   credited artist and has no payment action.
4. **Record:** a short screen recording of three scenarios for the showcase,
   and any failure filed as an issue linked from the scenario.
5. **Update** this list: a gap that now works becomes a covered scenario with a
   test.
