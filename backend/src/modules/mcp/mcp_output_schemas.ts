import { z } from "zod";

/**
 * Output schemas of the listener tools (#2822). Assistant directories expect
 * every tool to declare what it returns; the MCP SDK checks each successful
 * `structuredContent` against these. Error results (`isError`) are not
 * checked: they share `MCP_TOOL_ERROR_OUTPUT`.
 *
 * Objects accept extra keys, so a new field never breaks a call, but every
 * key listed here is required.
 */

const trackSummary = z.object({
  id: z.string(),
  title: z.string(),
  artist: z.string().nullable(),
  releaseId: z.string(),
  releaseTitle: z.string(),
});

export const TRACK_ABOUT_OUTPUT = {
  summary: z.string(),
  about: z.record(z.string(), z.unknown()).describe("Sourced facts; each fact carries its value and source."),
  deeplink: z.string().nullable(),
  artistChoices: z
    .object({
      focusSessions: z.enum(["allowed", "disabled"]),
      licensing: z.enum(["ask", "disabled"]),
      aiUse: z.enum(["ask", "never"]),
      source: z.literal("artist_settings"),
    })
    .nullable()
    .describe("What the artist allows agents to do with this music (#2826)."),
};

export const ARTIST_ABOUT_OUTPUT = {
  summary: z.string(),
  artistId: z.string(),
  name: z.string(),
  bio: z.string().nullable().describe("The artist's own profile text, as written on their Resonate page."),
  imageUrl: z.string().nullable(),
  website: z.string().nullable(),
  deeplink: z.string().describe("The artist's page on Resonate."),
  releases: z
    .array(z.object({ id: z.string(), title: z.string(), releaseDate: z.string().nullable(), genre: z.string().nullable(), deeplink: z.string() }))
    .describe("Public releases credited to the artist, newest first (at most 20): pass an id to catalog.card."),
  releaseCount: z.number().int().describe("How many public releases the artist has in all."),
  topTracks: z
    .array(z.object({ trackId: z.string(), title: z.string(), releaseId: z.string(), releaseTitle: z.string() }))
    .describe("Most listened tracks, best first: pass a track id to catalog.card or playback.play."),
  topTracksRankedBy: z
    .enum(["listeners_30d", "newest_release"])
    .describe("listeners_30d: most listened in the last 30 days. newest_release: not enough listeners yet, so the newest releases' tracks in order."),
};

export const CATALOG_CARD_OUTPUT = {
  summary: z.string(),
  kind: z.enum(["track", "release", "artist"]),
  title: z.string(),
  subtitle: z.string().nullable(),
  artist: z.object({ name: z.string(), url: z.string().nullable() }).nullable(),
  artworkUrl: z.string().nullable(),
  deeplink: z.string(),
  playTrackIds: z.array(z.string()),
  playHereUrl: z.string().nullable(),
  saveTrackId: z.string().nullable(),
  aiDisclosure: z.enum(["NONE", "PARTLY", "ALL", "UNDECLARED"]).nullable(),
  loop: z
    .object({
      repeat: z.enum(["none", "one", "all"]),
      startSec: z.number().nullable(),
      endSec: z.number().nullable(),
    })
    .optional()
    .describe("How the in-chat player loops, when a loop was asked for."),
};

export const PLAYLIST_CARD_OUTPUT = {
  ...CATALOG_CARD_OUTPUT,
  kind: z.literal("playlist"),
  playlistId: z.string(),
  tracks: z.array(trackSummary).describe("The playlist's public tracks, in order, with credited artists."),
  unavailableCount: z.number().int().describe("Tracks in the playlist that are no longer public."),
  localCount: z.number().int().describe("Entries that are files on the listener's device, which play only in their Resonate app."),
  skipped: z
    .array(z.object({ title: z.string().nullable(), reason: z.enum(["not_public", "device_only"]) }))
    .describe("Entries the chat cannot play, by title, and why."),
};

const listeningSummary = z.object({
  plays: z.number().int(),
  minutes: z.number(),
  tracks: z.number().int(),
  artists: z.number().int(),
  newArtists: z.number().int(),
  saves: z.number().int(),
});
const listeningArtist = z.object({
  name: z.string(),
  minutes: z.number(),
  plays: z.number().int(),
  url: z.string().nullable(),
});
const listeningTrack = z.object({
  trackId: z.string(),
  title: z.string(),
  artist: z.string(),
  releaseId: z.string(),
  plays: z.number().int(),
  minutes: z.number(),
  available: z.boolean(),
});
const listeningTag = z.object({ name: z.string(), share: z.number() });

export const LISTENING_STATS_OUTPUT = {
  summary: z.string(),
  days: z.number().int(),
  recording: z.boolean().describe("Whether Resonate is remembering new plays; when false the stats stop growing."),
  listening: listeningSummary,
  topArtists: z.array(listeningArtist),
  topTracks: z.array(listeningTrack),
  genres: z.array(listeningTag),
  moods: z.array(listeningTag),
};

export const RESONANCE_YEAR_OUTPUT = {
  ...CATALOG_CARD_OUTPUT,
  kind: z.literal("resonance"),
  year: z.number().int(),
  years: z.array(z.number().int()),
  recording: z.boolean(),
  listening: listeningSummary,
  topArtists: z.array(listeningArtist.extend({ share: z.number() })),
  topTracks: z.array(listeningTrack),
  genres: z.array(listeningTag),
  moods: z.array(listeningTag),
  firstPlay: z.object({ trackId: z.string(), title: z.string(), artist: z.string(), playedAt: z.string() }).nullable(),
  discoveries: z.array(z.object({ releaseTitle: z.string(), artist: z.string() })),
  playlist: z.object({ id: z.string(), url: z.string() }).nullable().describe("The saved Resonance playlist of this year, if any."),
};

export const LIBRARY_PLAYLISTS_OUTPUT = {
  summary: z.string(),
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      trackCount: z.number().int(),
      visibility: z.string(),
      updatedAt: z.string(),
    }),
  ),
};

export const SAVE_TRACK_OUTPUT = {
  summary: z.string(),
  track: trackSummary,
};

export const ARTIST_FOLLOW_OUTPUT = {
  summary: z.string(),
  artistId: z.string(),
  following: z.boolean(),
};

const playlistRef = z.object({
  id: z.string(),
  name: z.string().nullable(),
  trackCount: z.number().int(),
});

export const PLAYLIST_CREATE_OUTPUT = {
  summary: z.string(),
  playlist: playlistRef,
};

export const PLAYLIST_ADD_TRACKS_OUTPUT = {
  summary: z.string(),
  playlist: playlistRef,
  addedCount: z.number().int(),
};

export const PLAYBACK_PLAY_OUTPUT = {
  summary: z.string(),
  commandId: z.string(),
  outcome: z.string(),
  requiresConfirmation: z.boolean(),
  trackCount: z.number().int(),
};

export const PLAYBACK_DEVICES_OUTPUT = {
  summary: z.string(),
  devices: z.array(
    z.object({
      deviceId: z.string(),
      label: z.string(),
      state: z.enum(["idle", "playing", "paused"]),
      lastSeenAt: z.string(),
    }),
  ),
};

export const PLAYER_QUEUE_OUTPUT = {
  summary: z.string(),
  queuedCount: z.number().int(),
  added: z.array(z.object({ trackId: z.string(), title: z.string(), artist: z.string().nullable() })),
};

export const PLAYER_STATE_OUTPUT = {
  summary: z.string(),
  nowPlaying: z
    .object({
      deviceLabel: z.string(),
      state: z.enum(["playing", "paused"]),
      trackId: z.string(),
      title: z.string(),
      artist: z.string().nullable(),
      release: z.string(),
      artworkUrl: z.string().nullable(),
    })
    .nullable(),
};

export const PLAYER_LOAD_OUTPUT = {
  summary: z.string(),
  tracks: z.array(
    z.object({
      trackId: z.string(),
      releaseId: z.string(),
      artistId: z.string().nullable(),
      title: z.string(),
      artist: z.string().nullable(),
      release: z.string(),
      artworkUrl: z.string().nullable(),
      streamUrl: z.string(),
    }),
  ),
};

export const PLAYER_REPORT_OUTPUT = {
  summary: z.string(),
  recorded: z.boolean(),
};

export const TASTE_SUMMARY_OUTPUT = {
  schemaVersion: z.literal("assistant-taste-summary/v1"),
  summary: z.string(),
  genres: z.array(z.string()),
  moods: z.array(z.string()),
  energy: z.enum(["low", "medium", "high"]).nullable(),
  recentDiscoveries: z.number().int(),
  tasteMemory: z.enum(["on", "off"]),
};

const focusArtist = z.object({
  artistId: z.string().nullable(),
  name: z.string(),
  trackCount: z.number().int(),
  url: z.string().nullable(),
});

const focusSession = z.object({
  id: z.string(),
  state: z.enum(["waiting_for_listener", "playing", "declined", "ended"]),
  minutes: z.number().int(),
  energy: z.enum(["low", "medium", "high"]).nullable(),
  vocals: z.boolean(),
  trackCount: z.number().int(),
  startedAt: z.string(),
  endsAt: z.string(),
  minutesLeft: z.number().int(),
  endReason: z.string().nullable(),
  artists: z.array(focusArtist),
});

export const FOCUS_START_OUTPUT = {
  summary: z.string(),
  session: focusSession,
  picks: z.array(z.object({ trackId: z.string(), title: z.string(), artist: z.string().nullable(), reason: z.string() })),
};

export const FOCUS_STATUS_OUTPUT = {
  summary: z.string(),
  session: focusSession.nullable(),
};

export const FOCUS_END_OUTPUT = {
  summary: z.string(),
  session: focusSession,
  playlist: z.object({ id: z.string(), name: z.string(), trackCount: z.number().int() }).nullable(),
};

/** The shape of every tool error, on both endpoints. */
export const MCP_TOOL_ERROR_OUTPUT = z.object({
  code: z.string(),
  message: z.string(),
  recovery: z.string(),
  context: z.record(z.string(), z.unknown()).optional(),
});
