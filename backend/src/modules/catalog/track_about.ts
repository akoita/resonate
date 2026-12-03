import { bandForEnergy, measuredTrackFeatures } from "../agents/measured_track_features";
import { resolveCreditedArtistName } from "../shared/artist_attribution";

/**
 * "About this track" (#2771): grounded facts about one track, each with where
 * it comes from. Only Resonate's own data: credits and release metadata the
 * artist entered, the full-mix measurement, the artist's own profile text, the
 * AI DJ's recorded pick note and a live show campaign. Nothing is inferred and
 * no model writes anything here; an unknown fact is `value: null` ("not known
 * yet"), never a guess. The same shape is what the chat box (#2773) reads.
 *
 * Pure: no database, no network, no logging.
 */

/** Where a fact comes from. Every field of the answer names one. */
export type TrackAboutSource =
  /** Who the release credits, as the artist or their team entered it. */
  | "credits"
  /** Release metadata the artist entered (title, date, label, genre). */
  | "release"
  /** Measured from the full mix by the audio analysis (tempo, key, energy). */
  | "measurement"
  /** The artist's own profile text. */
  | "artist_profile"
  /** A note the artist wrote about this track (#2794). */
  | "artist_note"
  /** An intro the artist recorded in their own voice (#2795). */
  | "artist_intro"
  /** The AI-use declaration the artist made at upload. */
  | "artist_declaration"
  /** What the AI DJ recorded when it picked this track for the listener. */
  | "pick_note"
  /** A show campaign the artist runs on Resonate. */
  | "shows";

export type TrackAboutFact<T> = { value: T | null; source: TrackAboutSource };

export type TrackAboutArtist = {
  name: string;
  /** Resonate artist profile, when the credit is linked to one. */
  artistId: string | null;
  role: "primary" | "featured";
};

export type TrackAbout = {
  trackId: string;
  title: TrackAboutFact<string>;
  artists: TrackAboutFact<TrackAboutArtist[]>;
  release: TrackAboutFact<{ id: string; title: string }>;
  year: TrackAboutFact<number>;
  label: TrackAboutFact<string>;
  genre: TrackAboutFact<string>;
  tempoBpm: TrackAboutFact<number>;
  key: TrackAboutFact<string>;
  energy: TrackAboutFact<"low" | "medium" | "high">;
  aiDisclosure: TrackAboutFact<"NONE" | "PARTLY" | "ALL" | "UNDECLARED">;
  artistNote: TrackAboutFact<{ artistId: string; name: string; text: string }>;
  /** The artist's own note about this track (#2794), in their words. */
  trackNote: TrackAboutFact<{ name: string; text: string }>;
  /** An intro the artist recorded for this track in their own voice (#2795). */
  intro: TrackAboutFact<{ name: string; durationMs: number }>;
  /** Only for the listener the DJ picked it for; null for anyone else. */
  pick: TrackAboutFact<{ reasons: string[]; curatedBy: "llm" | "rules" }>;
  show: TrackAboutFact<{ id: string; slug: string; title: string; city: string; country: string }>;
};

/** Longest artist profile excerpt the view shows. */
export const TRACK_ABOUT_NOTE_MAX_LENGTH = 400;
const MAX_PICK_REASONS = 2;
const MAX_ARTISTS = 8;

export type TrackAboutInput = {
  id: string;
  title: string;
  /** Per-track credited artist, when the track has its own. */
  trackArtist: string | null;
  aiDisclosureLevel: string | null;
  release: {
    id: string;
    title: string;
    artistId: string;
    primaryArtist: string | null;
    featuredArtists: string | null;
    genre: string | null;
    label: string | null;
    releaseDate: Date | null;
    artistDisplayName: string | null;
    artistSummary: string | null;
    credits: Array<{
      role: string;
      displayName: string;
      artistId: string | null;
      /** An `ambiguous` credit is shown by name only: never linked or followed. */
      identityStatus?: string;
      artistSummary?: string | null;
    }>;
  };
  /** The original stem's stored analysis (`Stem.audioFeatures`), raw. */
  originalStemAudioFeatures: unknown;
  pickNote: { explanation: string[]; curatedBy: string } | null;
  liveShow: { id: string; slug: string; title: string; city: string; country: string } | null;
  /** The artist's active note about this track (#2794); null when none or removed. */
  trackNote?: string | null;
  /** The duration of the artist's active intro (#2795); null when none or removed. */
  introDurationMs?: number | null;
};

function text(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed ? trimmed : null;
}

function splitNames(value: string | null | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

function creditedArtists(input: TrackAboutInput): TrackAboutArtist[] {
  const release = input.release;
  const out: TrackAboutArtist[] = [];
  const seen = new Set<string>();
  const add = (name: string, artistId: string | null, role: TrackAboutArtist["role"]) => {
    const key = name.toLowerCase();
    if (!name || seen.has(key)) return;
    seen.add(key);
    out.push({ name, artistId, role });
  };
  const ownProfile = (name: string) =>
    release.artistDisplayName && name.toLowerCase() === release.artistDisplayName.toLowerCase()
      ? release.artistId
      : null;

  // Resolved credits by name, so a name is linked only to a profile it was
  // matched to; an ambiguous match stays unlinked.
  const linkedCredits = release.credits.filter((credit) => credit.identityStatus !== "ambiguous" && credit.artistId);
  const creditProfile = (name: string) =>
    linkedCredits.find((credit) => text(credit.displayName)?.toLowerCase() === name.toLowerCase())?.artistId ??
    ownProfile(name);

  const trackArtists = splitNames(input.trackArtist);
  if (trackArtists.length > 0) {
    for (const name of trackArtists) add(name, creditProfile(name), "primary");
  } else if (release.credits.length > 0) {
    for (const credit of release.credits) {
      const name = text(credit.displayName);
      const artistId = credit.identityStatus === "ambiguous" ? null : credit.artistId;
      if (name) add(name, artistId, credit.role === "featured" ? "featured" : "primary");
    }
  } else {
    const primary = text(release.primaryArtist) ?? text(release.artistDisplayName);
    if (primary) add(primary, ownProfile(primary), "primary");
  }
  for (const name of splitNames(release.featuredArtists)) add(name, ownProfile(name), "featured");
  return out.slice(0, MAX_ARTISTS);
}

function artistNote(input: TrackAboutInput, artists: TrackAboutArtist[]): TrackAbout["artistNote"]["value"] {
  const primary = artists.find((artist) => artist.role === "primary" && artist.artistId);
  if (!primary?.artistId) return null;
  const credit = input.release.credits.find(
    (entry) => entry.artistId === primary.artistId && entry.identityStatus !== "ambiguous",
  );
  const summary = text(
    credit?.artistSummary ?? (primary.artistId === input.release.artistId ? input.release.artistSummary : null),
  );
  if (!summary) return null;
  // Count characters, not UTF-16 units, so an emoji is never cut in half.
  const chars = Array.from(summary);
  const bounded =
    chars.length > TRACK_ABOUT_NOTE_MAX_LENGTH
      ? `${chars.slice(0, TRACK_ABOUT_NOTE_MAX_LENGTH - 1).join("").trimEnd()}…`
      : summary;
  return { artistId: primary.artistId, name: primary.name, text: bounded };
}

function trackNote(input: TrackAboutInput, artists: TrackAboutArtist[]): TrackAbout["trackNote"]["value"] {
  const note = text(input.trackNote);
  if (!note) return null;
  // The note is shown under the credited artist; the managing account's label
  // is a last resort only (#2849).
  const name = creditedName(input);
  return name ? { name, text: note } : null;
}

/**
 * The whole credited name ("Tyler, The Creator" stays whole), through the
 * shared resolver: the managing account's label only when nothing is credited
 * (#2849).
 */
function creditedName(input: TrackAboutInput): string | null {
  return resolveCreditedArtistName({
    trackArtist: input.trackArtist,
    credits: input.release.credits,
    primaryArtist: input.release.primaryArtist,
    accountDisplayName: input.release.artistDisplayName,
  });
}

function intro(input: TrackAboutInput, artists: TrackAboutArtist[]): TrackAbout["intro"]["value"] {
  const durationMs = input.introDurationMs;
  if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs <= 0) return null;
  const name = creditedName(input);
  return name ? { name, durationMs } : null;
}

function disclosure(value: string | null): TrackAbout["aiDisclosure"]["value"] {
  return value === "NONE" || value === "PARTLY" || value === "ALL" || value === "UNDECLARED" ? value : null;
}

/** Shapes the grounded facts. Every field carries its source; unknown is null. */
export function shapeTrackAbout(input: TrackAboutInput): TrackAbout {
  const measured = measuredTrackFeatures(input.originalStemAudioFeatures);
  const artists = creditedArtists(input);
  const year = input.release.releaseDate ? input.release.releaseDate.getUTCFullYear() : null;
  const reasons = (input.pickNote?.explanation ?? [])
    .map((sentence) => sentence.trim())
    .filter((sentence, index, all) => Boolean(sentence) && all.indexOf(sentence) === index)
    .slice(0, MAX_PICK_REASONS);
  return {
    trackId: input.id,
    title: { value: text(input.title), source: "release" },
    artists: { value: artists.length > 0 ? artists : null, source: "credits" },
    release: { value: { id: input.release.id, title: input.release.title }, source: "release" },
    year: { value: year !== null && Number.isFinite(year) ? year : null, source: "release" },
    label: { value: text(input.release.label), source: "release" },
    genre: { value: text(input.release.genre), source: "release" },
    tempoBpm: {
      value: measured.tempoBpm !== null ? Math.round(measured.tempoBpm) : null,
      source: "measurement",
    },
    key: {
      value: measured.key ? `${measured.key.tonic} ${measured.key.mode}` : null,
      source: "measurement",
    },
    energy: { value: measured.energy !== null ? bandForEnergy(measured.energy) : null, source: "measurement" },
    aiDisclosure: { value: disclosure(input.aiDisclosureLevel), source: "artist_declaration" },
    artistNote: { value: artistNote(input, artists), source: "artist_profile" },
    trackNote: { value: trackNote(input, artists), source: "artist_note" },
    intro: { value: intro(input, artists), source: "artist_intro" },
    pick: {
      value:
        input.pickNote && reasons.length > 0
          ? { reasons, curatedBy: input.pickNote.curatedBy === "llm" ? "llm" : "rules" }
          : null,
      source: "pick_note",
    },
    show: { value: input.liveShow, source: "shows" },
  };
}
