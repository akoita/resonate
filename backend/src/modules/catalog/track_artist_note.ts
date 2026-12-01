/**
 * Artist notes (#2794): a short note per track in the artist's own words,
 * shown in About this track and in Ask the DJ answers, always labelled as the
 * artist's. This module only checks and normalizes the text; the service
 * authorizes and stores it.
 *
 * Pure: no database, no network, no logging.
 */

/** Longest note, in characters (code points, so an emoji counts once). */
export const TRACK_ARTIST_NOTE_MAX_LENGTH = 280;

export const TRACK_ARTIST_NOTE_STATUSES = ["active", "removed"] as const;
export type TrackArtistNoteStatus = (typeof TRACK_ARTIST_NOTE_STATUSES)[number];

export type TrackArtistNoteCheck =
  | { ok: true; text: string }
  | { ok: false; error: string };

// Control and invisible formatting characters (bidi overrides included) are
// dropped; ordinary spaces and line breaks are folded into single spaces.
const CONTROL_OR_FORMAT = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;

// A note is the artist's words about the track, not a place for links: links
// would turn the DJ into an advertising channel and are a common spam vector.
const LINK = /(?:https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|co|xyz|app|link|ly|me|gg|fm|tv|info|biz)\b)/i;

/** Checks and normalizes a note typed by the artist. */
export function checkTrackArtistNote(input: unknown): TrackArtistNoteCheck {
  if (typeof input !== "string") return { ok: false, error: "Write the note as text." };
  const text = input.replace(CONTROL_OR_FORMAT, "").replace(/\s+/g, " ").trim();
  if (!text) return { ok: false, error: "Write a few words, or remove the note instead." };
  if (Array.from(text).length > TRACK_ARTIST_NOTE_MAX_LENGTH) {
    return { ok: false, error: `Keep the note to ${TRACK_ARTIST_NOTE_MAX_LENGTH} characters.` };
  }
  if (LINK.test(text)) return { ok: false, error: "Notes can't contain links." };
  return { ok: true, text };
}

/** What the people who manage the release see about a track's note. */
export type OwnerTrackArtistNote = {
  text: string;
  status: TrackArtistNoteStatus;
  updatedAt: string;
};

export function ownerTrackArtistNoteView(row: {
  text: string;
  status: string;
  updatedAt: Date;
}): OwnerTrackArtistNote {
  return {
    text: row.text,
    status: row.status === "removed" ? "removed" : "active",
    updatedAt: row.updatedAt.toISOString(),
  };
}
