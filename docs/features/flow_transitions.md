---
title: "Flow: transitions between tracks"
status: partial
issues: [3124]
owner: "@akoita"
---

# Flow: transitions between tracks

## Status

`partial`. The first three slices are built: an automatic blend in the web
player, tempo, key and energy on the owner's playlists with one-tap ordering,
and a plain reason on every transition. What is not built is listed under
[Not built yet](#not-built-yet).

Revenue line (ADR-BM-6): vision-neutral listener experience. No money, payouts,
prices or fees are involved. Nothing is generated: a blend is the two original
recordings playing together for a few seconds, unchanged.

## Goal

Before this, the player waited for a track to end and then started the next
one. Tempo, key, energy, set ordering and a transition preview existed only in
[Crate Digger](crate_digger.md). Flow brings them to ordinary listening:
playlists, the queue, AI DJ sessions and shuffle.

Three rules shape it:

1. **The listener picks a feel, not a curve.** Off, Gentle, Long or By parts.
2. **Every transition says why.** The queue shows what will happen after the
   playing track and the measured facts behind it.
3. **A blend never shortens a play.** See [Plays](#plays).

## What the listener sees

- **The seam.** Under the playing track, in the Session dock and the full
  player's queue, one line says how it hands over: "Blends into the next track
  over 8 beats · 2 BPM faster · same key", or why it does not ("Same album:
  plays as the artist sequenced it"). Selecting it opens the choices.
- **Between tracks: Off, Gentle, Long, By parts.** Kept on the device
  (`resonate.player.flow.v1`). Gentle is the default.
- **Playlists.** The owner's playlist shows each track's measured BPM, Camelot
  key and energy (Calm, Medium, Intense) once at least one track has a
  measurement. **Order for flow** reorders the playlist and offers an undo.

## How a blend is decided

`web/src/lib/flow/flowPlan.ts` (`planFlow`) is pure and decides from the mode,
the two tracks and their measured facts.

| Mode | Overlap |
| --- | --- |
| Off | None. The next track starts when the current one ends. |
| Gentle | 4 to 7 seconds: a whole number of beats of the outgoing track when its tempo is known, otherwise 5 seconds. |
| Long | 8 to 13 seconds when the tempos fit (same, within 8%, or one about twice the other) and the keys do not clash. 2 to 3.5 seconds when the tempos are far apart. Gentle otherwise. |

| By parts | The same lengths as Long. When the outgoing track has separated parts and the blend lasts at least 4 seconds, it is a [handover by parts](#handover-by-parts). |

No blend, with the reason shown, when:

- the next track is on the same album (a release, or for device files the same
  album and album artist);
- the current track repeats, or a passage of it loops;
- the stem mixer is playing the track's parts;
- an artist intro will play before the next track;
- either track is shorter than 45 seconds;
- the device cannot set an audio element's volume (iPhones and iPads);
- nothing follows.

With shuffle the next track is chosen at the last moment, so the blend uses the
Gentle length and shows no facts about the pair.

The blend is an equal-power crossfade. Tempo and key choose its length only.
The tracks are not time-stretched, re-pitched or aligned beat to beat.

## Handover by parts

In the By parts mode, when the outgoing track has separated parts (stems), the
last seconds of it are played from those parts instead of its full mix:

- its **drums and bass** fade out over the first 40% of the blend, so two
  rhythm sections and two bass lines never play against each other;
- its **voice and every other part** fade out over the whole blend, to the
  track's last second;
- the **incoming track** (its full mix) reaches full level 60% of the way in.

Every part is the artist's own recording, unchanged; nothing is generated. It
takes at least one part that carries the beat (drums or bass) and one that
does not, at most six parts, none of them locked. Otherwise, or when one part
is late, the handover is the plain blend. The seam says which it will be
("Hands over part by part over 16 beats · beat and bass leave first, voice
carries over", or "no separated parts for this track").

Only the outgoing track is split. Bringing the incoming track in part by part
(its drums first) is not built: it needs the two tracks aligned beat to beat.

## Plays

The overlap is capped at 8% of the outgoing track, so it always starts after
the 90% mark at which a play counts as heard through, and after the 30 seconds
a counted play needs. The outgoing track is still heard to its last second.
The handover is not recorded as a skip.

## How the player does it

The player keeps its single audio element. `web/src/lib/flow/usePlayerFlow.ts`
adds a second one for the last seconds of the outgoing track:

1. About 25 seconds before the end, the next track's audio starts loading.
2. Five seconds before the blend, the second element ("the tail",
   `flowTail.ts`) loads the same audio, muted, and nudges its speed until it is
   within 60 ms of the player.
3. At the handover the tail becomes audible in place of the player's element
   and fades out to the track's end, while the player's element moves to the
   next track and fades in.

For a handover by parts, one more element per part lines up in the same way
(`FlowPartsTail`), beside the full-mix tail, which stays the fallback. The parts'
audio is asked for about 25 seconds before the end, because the server may
have to prepare a part on first use.

If the tail cannot load, start or line up in time, there is no blend for that
play and the track ends as it always did. Pausing, seeking, skipping, picking
another track or turning the stem mixer on ends a blend at once.

## Facts and ordering

`POST /catalog/tracks/flow` with `{ "trackIds": [...] }` (1 to 200 ids)
returns:

- `tracks`: `{ trackId, tempoBpm, camelot, energy }` for the requested tracks
  that are public and playable. Only full-mix measured values
  ([Audio features](audio_features.md)); anything not measured is null.
- `order`: every requested id once, ordered as a set path by the same rules a
  crate uses (`orderCrateAsSetPath`): compatible keys, small tempo steps, a
  gentle energy build. Ids with nothing measured keep their relative order.

The route is public and follows catalog visibility rules. It ranks and
recommends nothing: it only rearranges the ids it was given.

## Not built yet

- **Stem handovers on the incoming side.** Bringing the next track's drums in
  first, or holding its bass back until the outgoing one has left. This needs
  a sample-accurate engine and beat alignment; today only the outgoing track
  hands over by parts.
- **Beat-matched blends.** Aligning the two tracks beat to beat.
- **A transition editor**, and saving a transition with a playlist.
- **Artist choices**: whether a track may be blended, and their own mix points.
- **Pinned tracks** when ordering, and the cells and ordering on public
  playlist pages.
- **Phones.** iPhones and iPads do not blend (see above); the mobile app is
  untouched.
- **A section map** (intro, verse, outro) to choose better moments.

## Tests

- `backend/src/tests/track_flow.spec.ts`, and the route in
  `catalog.controller.http.spec.ts`.
- `web/src/lib/flow/*.test.ts` (plan, tail, facts) and
  `web/src/components/library/usePlaylistFlow.test.ts`.
- The blend was run in Chromium with real audio: handover, skip, pause and Off
  during a blend. It has not been listened to by a person on music yet.
- A handover by parts was run in Chromium with test tones (four parts lining
  up, drums and bass out first, the fallback on a track without parts). It
  has not been listened to on music.
