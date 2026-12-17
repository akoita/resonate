---
title: "Counted plays"
status: implemented
owner: "@akoita"
issue: 3012
---

# Counted plays

Server-side play records for artist reporting and, later, listener payouts
([#3012](https://github.com/akoita/resonate/issues/3012)).

Revenue line: prepares ADR-BM-6 listener payouts (Listener Pro, a later phase)
and collecting-society reporting. No fee, split, price or payout changes;
ADR-BM-4 holds (no pool, nothing paid from these counts today).

## Why

The industry counts a stream after 30 seconds of listening, and a count that
feeds money or society reports has to be one the service can stand behind.
Until now a "completed play" was a browser report: the browser named the track,
the artist and how much was heard, with no minimum time, no repeat limit, and
only for listeners who allowed product analytics. That stays as analytics; the
count behind reporting is now separate.

## How it works

| Step | Route | What happens |
| --- | --- | --- |
| Start | `POST /plays/start { trackId, initiator?, playbackCommandId? }` (JWT) | Only for a publicly playable catalog track (`classifyTrackAvailability`); otherwise `{ playToken: null, reason: "not_countable" }`. The server stores a `PlayRecord` with a random token, the listener, and the track's release and **artist from the catalog**, and the required seconds: 30, or the whole track when shorter (from the current stems' duration). |
| Finish | `POST /plays/finish { playToken, listenedSeconds }` (JWT) | Counts when at least the required seconds passed **on the server's clock** since the token was issued (2 s slack), the listener says they heard them, the token is under a day old, and fewer than `PLAY_COUNT_DAILY_REPEAT_CAP` (default 10) plays of this track by this listener counted in the last 24 hours. Otherwise it records `too_short`, `expired` or `repeat_cap`. Finishing twice changes nothing; another listener's token is a 404. Finishes of one listener and track are serialised, so the cap holds under concurrency. |

- Suspended and closed accounts cannot reach these routes (the account status
  interceptor refuses mutating routes), so their plays are never counted, as
  #2167 already required.
- Plays an outside assistant started carry `initiator: external_agent` and the
  command id; they count toward payout totals only after their
  `AssistantPlayCheck` passed (#2812, unchanged rule, now applied to play
  records in `PlayPayoutTotalsService`).
- The web player starts a counted play with each new playback instance of a
  catalog track and finishes it once the listener reaches the required seconds
  (`web/src/lib/countedPlay.ts`). Local files are never counted. Playback never
  waits on these calls.
- The operator usage report (`/admin/usage-report`) gains `plays_counted` from
  play records; `plays_started` and `plays_completed` stay analytics.

## Privacy

Counted plays are recorded under the terms of service to report usage to
artists and rights holders, not as product analytics, and do not depend on that
consent. A record holds only the listener, the track, its release and artist,
times, whether it counted, and the assistant marker. No surface, ranking, place
or session data. In a data download the rows are exported with the token
redacted; on erasure they are retained and the listener id cascades to the
rotated pseudonymous id. The privacy policy wording is a legal-review item.

## Limits

- The server measures time between start and finish; it does not meter audio
  bytes per token, because the browser's audio element cannot carry the token.
  A script can still hold a token for 30 seconds; the daily cap per listener
  and track, sign-in, and account suspension bound what it can do.
- Payout use waits for Listener Pro; nothing is paid from these counts yet.

## Tests

`play_counting.spec.ts` (policy), `plays.controller.http.spec.ts`,
`plays.integration.spec.ts`, `assistant_play_checks.integration.spec.ts`,
web `countedPlay.test.ts`.
