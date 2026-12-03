# Model vocabulary

What Resonate's entities are, and what each status and artist choice means
(#2851). Assistants read the same content, without sign-in, from the MCP
resource `resonate://vocabulary` on both `/mcp` and `/mcp/pro`.

The source of truth is `backend/src/modules/shared/model_vocabulary.ts`. Each
meaning map is typed by the code's own list of values, so a new value without a
meaning does not compile. `backend/src/tests/model_vocabulary.spec.ts` checks
that every value the code writes or compares has a meaning, that every entity
names a real table, and that this page lists the same fields and values.
Unknown release statuses are refused where they are written (`PATCH
/catalog/releases/:id` answers `400`), and an edit can only move a release
between `draft`, `ready` and `published`: processing, failure, withdrawal and
duplicate merging are set by their own flows.

To add a value: add it to its list in the code (for example
`catalog/catalog_values.ts`), give it a meaning in `model_vocabulary.ts`, and
add its row here.

## Entities

Public names are what tools, docs and links use. They do not depend on table
names: the `Session` table, for example, is an agent's budget session, not a
listening session.

| Name | Table | Meaning |
| --- | --- | --- |
| artist | `Artist` | A music artist profile. The account that uploads or manages a release is not necessarily the artist credited on it. |
| release | `Release` | A single, EP or album: the unit an artist publishes. |
| track | `Track` | One recording on a release. |
| credit | `ReleaseArtistCredit` | An artist credited on a release (main, featured, producer…). The credited artist is who a track is by. |
| stem | `Stem` | One separated part of a track (vocals, drums, bass…), which producers may license. |
| playlist | `Playlist` | A listener's own ordered list of tracks. |
| saved track | `LibraryTrack` | A track a listener saved to their library. |
| focus session | `AssistantFocusSession` | A timed listening set an assistant started for a listener, confirmed on their own Resonate. |
| budget session | `Session` | A spending budget for an agent acting for a user. Not a listening session. |

## Values

### `release.status`

Where a release is in its life, from draft to public.

| Value | Meaning |
| --- | --- |
| `draft` | Created by the artist, not yet uploaded for processing. Not public. |
| `processing` | Audio is being separated, encrypted and stored. Not public yet. |
| `ready` | Processed and listenable by the public, when its rights route allows it. |
| `published` | Released to the public, when its rights route allows it. |
| `failed` | Processing failed. Not public; the artist can upload again. |
| `withdrawn` | The artist withdrew it from streaming. Saved copies and playlists keep it, but it does not play. |
| `duplicate_consolidated` | A duplicate upload merged into another release. Not public. |

### `release.rightsRoute`

How a release's rights were assessed, which decides whether it can be public.

| Value | Meaning |
| --- | --- |
| `BLOCKED` | Not allowed on Resonate. Never public. |
| `QUARANTINED_REVIEW` | Held for a rights review before anything is public. |
| `LIMITED_MONITORING` | Public, from an uploader not yet verified; marketplace and payouts are restricted. |
| `STANDARD_ESCROW` | Public, from a verified independent or trusted artist, under standard escrow. |
| `TRUSTED_FAST_PATH` | Public, from an artist linked to an approved distributor, label, official team or catalog operator. |

### `track.processingStatus`

Where a track's audio processing is.

| Value | Meaning |
| --- | --- |
| `pending` | Waiting to be processed. |
| `separating` | Being separated into stems. |
| `encrypting` | Stems are being encrypted. |
| `storing` | Stems are being stored. |
| `complete` | Processing finished. |
| `failed` | Processing failed. |

### `track.contentStatus`

Whether a rights issue holds the track back.

| Value | Meaning |
| --- | --- |
| `clean` | No open rights issue. |
| `quarantined` | Held while a rights issue is reviewed. Does not play. |
| `dmca_removed` | Taken down after a rights complaint. Does not play. |

### `track.availability.reason`

Why a track a listener saved or listed does not play right now.

| Value | Meaning |
| --- | --- |
| `removed` | The track or its release no longer exists. |
| `rights_removed` | Taken down after a rights complaint. |
| `under_review` | Held while a rights issue is reviewed. |
| `restricted` | The track's or release's rights route does not allow public streaming. |
| `not_published` | The release is not public: a draft, still processing, failed, or merged into another release. |
| `local_file` | A file on the listener's own device, not in the catalog. |

### `artist.catalogVisibility`

Who can see an artist's music.

| Value | Meaning |
| --- | --- |
| `public` | Anyone can find and play this artist's music. |
| `restricted` | Only accounts with full catalog access see this artist's music. |

### `artist.assistantFocusUse`

The artist's choice for assistant focus sessions.

| Value | Meaning |
| --- | --- |
| `allowed` | Assistant focus sessions may pick this artist's tracks. |
| `disabled` | Assistant focus sessions never pick this artist's tracks. |

### `artist.agentLicensing`

The artist's choice for licensing requests from creator agents.

| Value | Meaning |
| --- | --- |
| `ask` | Creator agents may find this music for licensing, always as a request the artist answers. |
| `disabled` | Creator agents never offer this music for licensing. |

### `artist.agentAiUse`

The artist's choice for AI use and training requests from agents.

| Value | Meaning |
| --- | --- |
| `ask` | Agents may ask the artist to use this music with AI or for training; nothing happens without a yes. |
| `never` | Agents never ask to use this music with AI or for training. |
