---
title: "Your other devices follow"
status: implemented
owner: "@akoita"
---

# Your other devices follow

**Status:** `implemented` for the Library and playlists on the web and in the
desktop app.

What a signed-in person changes on one device shows on their other open
devices by itself. Nobody has to reload a page, or leave a view and come back.
The desktop app has no reload key, so this is the only way it stays current.

## Who it's for

- **Listeners** who use Resonate on more than one device, or who let an
  assistant act for them while the app is open.
- **Developers** adding a list of something a person keeps.

## What follows

| Area | Changes that are announced | Surfaces that read again |
| --- | --- | --- |
| `library` | A track saved or removed; a file of their own sent, ready, refused or taken offline; a cover or an artist picture changed | Library (all tabs), *Save to library* buttons, *Also on Resonate*, artist pictures |
| `playlists` | A playlist made, renamed, moved, edited, made public or private, removed; a folder made, renamed, removed; someone else's playlist kept or dropped | Library › Playlists, an open playlist, the playlist panel, the Playlists count |

A track added to a playlist is also kept in the library, so that change
announces both areas.

## How it works

1. The service that made the change publishes `account.changed`
   (`userId`, `area`) on the in-process event bus. Playlist changes reuse the
   `playlist.*` events they already publish.
2. `EventsGateway` sends `account.changed` with `{ area }` to the room
   `user:<userId>`. A socket joins that room only when its sign-in token
   verifies. The message carries no title and no id: it only says where to
   look. The Redis adapter delivers it whichever instance holds the socket,
   and the background worker announces through it too.
3. The web shell (`AccountLiveUpdates`) keeps one signed-in connection. It
   groups changes that arrive together into one refresh per area, then fires
   the announcements each surface already listens to
   (`libraryTracksEvents`, `savedPlaylistsEvents`, `accountChanges`).

A message can be missed (sleeping computer, lost network). The same refresh
also runs when the connection comes back, and when the app is looked at again
after 30 seconds or more in the background.

The device that made the change hears it too and reads once more. That keeps
two tabs of the same browser in step.

## Adding an area or a surface

- A new list of something a person keeps: publish `accountChanged(userId, area)`
  after the write, and subscribe with `subscribeAccountChangedElsewhere(area, …)`.
  Refresh quietly: keep what is on screen while reading.
- Never put content in the message. Other open devices read it from the API,
  which applies the usual permission checks.

## Code

| Piece | Where |
| --- | --- |
| Event and helper | `AccountChangedEvent`, `accountChanged` in `backend/src/events/event_types.ts` |
| Delivery | `backend/src/modules/shared/events.gateway.ts` |
| Publishers | `library.service.ts`, `personal_upload.service.ts`, `library_artist_picture.service.ts`, `playlist.service.ts` |
| Connection | `web/src/lib/accountLiveUpdates.ts`, `web/src/components/layout/AccountLiveUpdates.tsx` |
| Announcement to surfaces | `web/src/lib/accountChanges.ts` |

## Tests

- `backend/src/modules/shared/events.gateway.spec.ts` (only the person's room,
  only the area)
- `backend/src/tests/library.integration.spec.ts`,
  `personal_upload.integration.spec.ts`, `playlist.integration.spec.ts`
- `web/src/lib/accountLiveUpdates.test.ts`

To try it: sign in to the same account in two browsers, open the Library in
both, and in one of them choose *Play on all my devices* on a song, or make a
playlist. The other one follows within a few seconds.

## Not covered yet

- The mobile app.
- The play queue, follows, crates and settings: they are read when their page
  opens.

## Business model

Vision-neutral quality work (ADR-BM-6): no money, payout or licensing path is
touched.

## Related

- [Your own music on every device](personal_uploads.md)
- [Desktop app](../architecture/desktop_app.md)
