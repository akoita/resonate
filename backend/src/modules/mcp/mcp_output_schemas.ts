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
};

export const CATALOG_CARD_OUTPUT = {
  summary: z.string(),
  kind: z.enum(["track", "release"]),
  title: z.string(),
  subtitle: z.string().nullable(),
  artist: z.object({ name: z.string(), url: z.string().nullable() }).nullable(),
  artworkUrl: z.string().nullable(),
  deeplink: z.string(),
  playTrackIds: z.array(z.string()),
  saveTrackId: z.string().nullable(),
  aiDisclosure: z.enum(["NONE", "PARTLY", "ALL", "UNDECLARED"]).nullable(),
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

export const TASTE_SUMMARY_OUTPUT = {
  schemaVersion: z.literal("assistant-taste-summary/v1"),
  summary: z.string(),
  genres: z.array(z.string()),
  moods: z.array(z.string()),
  energy: z.enum(["low", "medium", "high"]).nullable(),
  recentDiscoveries: z.number().int(),
  tasteMemory: z.enum(["on", "off"]),
};

/** The shape of every tool error, on both endpoints. */
export const MCP_TOOL_ERROR_OUTPUT = z.object({
  code: z.string(),
  message: z.string(),
  recovery: z.string(),
  context: z.record(z.string(), z.unknown()).optional(),
});
