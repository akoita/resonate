/*
 * Dropping tracks onto a playlist — shared by the playlist panel and the
 * library's playlist cards. The payload/effect/toast decisions are pure and
 * unit-tested; `applyPlaylistDrop` performs the store writes.
 */
import { getTrack } from "../../lib/localLibrary";
import {
  addTrackRefsToPlaylist,
  addTracksByCriteria,
  getPlaylist,
  isReadOnlyPlaylist,
  type Playlist,
} from "../../lib/playlistStore";

/**
 * The `dropEffect` a playlist drop target must advertise during `dragover`.
 *
 * A browser silently refuses a drop whose `dropEffect` is not allowed by the
 * source's `effectAllowed`. Library, catalog and release rows drag with
 * `effectAllowed = "copy"`; only a playlist's own track rows drag with
 * `"move"` (reorder). Advertising `"move"` for everything broke dropping
 * library tracks onto an expanded playlist, so: copy whenever the source allows
 * it, move only for a move-only (internal reorder) drag.
 */
export function playlistDropEffect(
  effectAllowed: DataTransfer["effectAllowed"] | undefined | null,
  target?: { types?: readonly string[] | null; playlistId?: string | null },
): "copy" | "move" {
  // A playlist track hovering its own playlist is a reorder; hovering any
  // other playlist it is a copy (the source playlist keeps it).
  if (target?.playlistId && target.types) {
    return target.types.includes(playlistSourceType(target.playlistId)) ? "move" : "copy";
  }
  switch (effectAllowed) {
    case "move":
    case "linkMove":
      return "move";
    default:
      return "copy";
  }
}

/**
 * Drag-data type naming the playlist a dragged track row comes from. Drag data
 * values are unreadable during `dragover`, but types are, so the source
 * playlist is encoded in the type itself (browsers lowercase types).
 */
export const PLAYLIST_SOURCE_TYPE_PREFIX = "application/x-resonate-playlist-source.";

export function playlistSourceType(playlistId: string): string {
  return `${PLAYLIST_SOURCE_TYPE_PREFIX}${playlistId.toLowerCase()}`;
}

export type PlaylistDropRequest =
  | { kind: "reorder"; playlistId: string | null; trackId: string | null; index: number }
  | {
      kind: "tracks";
      trackIds: string[];
      title?: string;
      /** Catalog id per track id, when the dragged track has one (dedupe across ids). */
      catalogTrackIds?: Record<string, string>;
    }
  | { kind: "criteria"; criteria: { album?: string; artist?: string }; title: string };

type TrackLike = { id?: unknown; title?: unknown; catalogTrackId?: unknown };

function catalogIdsOf(tracks: TrackLike[]): Record<string, string> | undefined {
  const entries = tracks
    .filter((track) => typeof track?.id === "string" && typeof track.catalogTrackId === "string" && track.catalogTrackId)
    .map((track) => [track.id as string, track.catalogTrackId as string] as const);
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function trackIdsOf(tracks: unknown): string[] {
  if (!Array.isArray(tracks)) return [];
  return tracks
    .map((track: TrackLike) => (typeof track?.id === "string" ? track.id : null))
    .filter((id): id is string => Boolean(id));
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

/**
 * Normalize every drag payload shape the app produces (library tracks, a
 * multi-selection, album and artist cards, release tracks/selections, playlist
 * reorder) into one request. Returns null for anything unrecognised.
 */
export function parsePlaylistDropPayload(raw: string | null | undefined): PlaylistDropRequest | null {
  if (!raw) return null;
  let data: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    data = parsed as Record<string, unknown>;
  } catch {
    return null;
  }

  switch (data.type) {
    case "reorder-track": {
      const playlistId = typeof data.playlistId === "string" ? data.playlistId : null;
      const trackId = typeof data.trackId === "string" ? data.trackId : null;
      return typeof data.index === "number" && (playlistId || trackId)
        ? { kind: "reorder", playlistId, trackId, index: data.index }
        : null;
    }
    case "track":
      return typeof data.id === "string"
        ? {
            kind: "tracks",
            trackIds: [data.id],
            title: text(data.title),
            catalogTrackIds: catalogIdsOf([data as TrackLike]),
          }
        : null;
    case "release-track": {
      const track = data.track as TrackLike | undefined;
      return typeof track?.id === "string"
        ? { kind: "tracks", trackIds: [track.id], title: text(track.title) ?? text(data.title) }
        : null;
    }
    case "album":
    case "release-selection":
    case "release-album": {
      const trackIds = trackIdsOf(data.tracks);
      if (trackIds.length > 0) {
        return {
          kind: "tracks",
          trackIds,
          title: trackIds.length === 1 ? undefined : text(data.name) ?? text(data.title),
          catalogTrackIds: catalogIdsOf(data.tracks as TrackLike[]),
        };
      }
      // Legacy album payloads without a track list resolve from the library.
      const album = text(data.name);
      return data.type === "album" && album
        ? { kind: "criteria", criteria: { album, artist: text(data.artist) }, title: album }
        : null;
    }
    case "artist": {
      const artist = text(data.name);
      return artist ? { kind: "criteria", criteria: { artist }, title: artist } : null;
    }
    default:
      return null;
  }
}

/**
 * What a drop means for a given target playlist: a playlist track dropped on
 * its own playlist is a reorder; dropped on any other playlist it is copied
 * there (the source keeps it). Null when there is nothing to do.
 */
export function playlistDropForTarget(
  request: PlaylistDropRequest | null,
  targetPlaylistId: string,
): PlaylistDropRequest | null {
  if (!request || request.kind !== "reorder") return request;
  if (request.playlistId === targetPlaylistId) return request;
  return request.trackId ? { kind: "tracks", trackIds: [request.trackId] } : null;
}

/** Toast copy for a finished drop, given how many tracks were actually new. */
export function playlistDropToast(
  playlistName: string,
  requested: number,
  added: number,
  title?: string,
): { type: "success" | "info"; title: string; message: string } {
  if (added === 0) {
    return {
      type: "info",
      title: "Already in playlist",
      message: requested === 1 && title
        ? `"${title}" is already in ${playlistName}.`
        : `Those tracks are already in ${playlistName}.`,
    };
  }
  const skipped = Math.max(0, requested - added);
  const what = added === 1 && title && requested === 1 ? `"${title}"` : `${added} track${added === 1 ? "" : "s"}`;
  return {
    type: "success",
    title: added > 1 ? "Tracks Added" : "Track Added",
    message: `Added ${what} to ${playlistName}${skipped > 0 ? ` (${skipped} already there)` : ""}.`,
  };
}

/** Shown when something is dropped on a playlist Resonance made: its songs are fixed. */
export function readOnlyDropToast(playlistName: string) {
  return {
    type: "info" as const,
    title: `${playlistName} keeps its songs`,
    message: "Resonance made it from your year. Add these to another playlist instead.",
  };
}

export type PlaylistAddRequest = Exclude<PlaylistDropRequest, { kind: "reorder" }>;

export type PlaylistDropOutcome =
  | { ok: false; readOnly?: boolean }
  | { ok: true; playlist: Playlist; requested: number; added: number; title?: string };

/**
 * Add a dropped request to a playlist. `ok: false` means nothing could be
 * written (the playlist is missing from this device's store) and must be
 * reported as a failure, never as "added". `added` counts tracks that were
 * actually new — duplicates are skipped by the store.
 */
export async function applyPlaylistDrop(
  playlistId: string,
  request: PlaylistAddRequest,
  index?: number,
): Promise<PlaylistDropOutcome> {
  const before = await getPlaylist(playlistId);
  if (!before) return { ok: false };
  if (isReadOnlyPlaylist(before)) return { ok: false, readOnly: true };

  let result: Playlist | null;
  let requested: number;
  let title: string | undefined;
  if (request.kind === "tracks") {
    requested = request.trackIds.length;
    title = request.title;
    if (requested === 1 && !title) title = (await getTrack(request.trackIds[0]))?.title;
    // A saved catalog track may already be in the playlist under its other id.
    const refs = request.trackIds.map((id) => ({ id, catalogTrackId: request.catalogTrackIds?.[id] ?? null }));
    result = (await addTrackRefsToPlaylist(playlistId, refs, index))?.playlist ?? null;
  } else {
    title = request.title;
    result = await addTracksByCriteria(playlistId, request.criteria);
    requested = result ? Math.max(0, result.trackIds.length - before.trackIds.length) : 0;
  }

  if (!result) return { ok: false };
  const added = Math.max(0, result.trackIds.length - before.trackIds.length);
  return { ok: true, playlist: result, requested, added, title };
}
