/**
 * One Resonance story as words and shapes, for its share image and its link
 * preview. First person, because the listener is the one posting it. Nothing
 * about who the listener is. Covers appear only in the listener's own
 * downloads (`coverBase`); public links and their previews carry none.
 */
import type { YearRecap } from "./api";
import { formatListeningTime, MOMENT_LABELS, topMoment } from "./listeningStats";
import {
  buildResonanceCards,
  formatShare,
  momentPersona,
  monthlyMinutes,
  peakMonth,
  resonanceArchetype,
  type ResonanceCardKind,
  stemLabel,
  yearDays,
} from "./resonance";

/** Story kinds that can open on their own from a link, in story order. */
export const STORY_KINDS: readonly ResonanceCardKind[] = [
  "intro",
  "time",
  "first",
  "top-artist",
  "fair-share",
  "tracks",
  "stems",
  "sound",
  "discovery",
  "support",
  "making",
  "dj",
  "outro",
];

export function isStoryKind(value: unknown): value is ResonanceCardKind {
  return typeof value === "string" && (STORY_KINDS as readonly string[]).includes(value);
}

/** The stories this year actually has, so a link never opens an empty card. */
export function availableStoryKinds(recap: YearRecap): ResonanceCardKind[] {
  return buildResonanceCards(recap)
    .map((card) => card.kind)
    .filter((kind) => isStoryKind(kind));
}

export type StoryVisual =
  | { kind: "signature"; months: number[] }
  | { kind: "months"; months: number[]; peak: number | null; centre: { year: string; label: string } }
  | { kind: "planets"; artists: Array<{ name: string; share: string; detail?: string; weight: number; cover?: string | null }> }
  | { kind: "list"; items: Array<{ title: string; detail: string; cover?: string | null }> }
  | { kind: "words"; words: string[] }
  /** The #1 song on a record, its stems as chips under it. */
  | { kind: "turntable"; words: string[]; cover?: string | null; initials: string }
  /** The artist of the year as a framed poster with a name plate, over a print of the name. */
  | { kind: "poster"; cover?: string | null; initials: string; name: string }
  /** The day as a 24 h dial, the peak moment lit, with genre chips under it. */
  | { kind: "moment"; shares: Record<"morning" | "afternoon" | "evening" | "night", number>; top: "morning" | "afternoon" | "evening" | "night" | null; label: string; percent: number; words: string[] }
  /** Remix inputs patched into the published output. */
  | { kind: "patchbay"; started: number; published: number }
  /** Big numbered tiles. */
  | { kind: "readouts"; items: Array<{ value: string; label: string }> }
  /** New artists as an orbit, with the early-ear releases under it. */
  | { kind: "orbit"; count: number; value: string; label: string; picks: Array<{ title: string; detail: string; cover?: string | null }> }
  /** Two decks with a number on each (AI DJ sets and songs, remixes started and published). */
  | { kind: "decks"; left: { value: string; label: string }; right: { value: string; label: string }; link: "crossfader" | "cable" }
  | { kind: "none" };

export interface StoryImageModel {
  kind: ResonanceCardKind;
  year: number;
  eyebrow: string;
  /** Huge number or name, when the story has one. */
  big: string | null;
  title: string;
  lines: string[];
  /** A short Tomato label under the drawing, as on the card (the peak month, the ranking). */
  cue?: string | null;
  /** A quiet sentence under the cue. */
  note?: string | null;
  /** Faint word behind the story. */
  backdrop: string;
  /** The first song's cover, for its sleeve, when covers were asked for. */
  cover?: string | null;
  visual: StoryVisual;
  /** Short alt text for the image. */
  alt: string;
}

function plural(count: number, one: string, many = `${one}s`) {
  return `${count.toLocaleString("en")} ${count === 1 ? one : many}`;
}

interface CoverSource {
  releaseId: string;
  artworkUrl: string | null;
  hasUploadedArtwork: boolean;
  artworkRevision: number;
}

/**
 * Where a release's cover can be fetched: its own URL, else the uploaded artwork
 * on the API at `base`. Null when the release has none.
 */
export function storyCoverUrl(item: CoverSource | null | undefined, base: string): string | null {
  if (!item) return null;
  const root = base.replace(/\/$/, "");
  if (item.artworkUrl) {
    if (/^https?:\/\//.test(item.artworkUrl)) return item.artworkUrl;
    if (item.artworkUrl.startsWith("/")) return `${root}${item.artworkUrl}`;
    return null;
  }
  if (!item.hasUploadedArtwork || !item.releaseId) return null;
  const revision = Number.isInteger(item.artworkRevision) && item.artworkRevision > 0 ? `/v${item.artworkRevision}` : "";
  return `${root}/catalog/releases/${encodeURIComponent(item.releaseId)}/artwork${revision}`;
}

export function storyInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? `${words[0][0]}${words[1][0]}` : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

function listNames(names: string[], total: number) {
  if (names.length === 0) return "";
  const rest = total - names.length;
  const joined = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return rest > 0 ? `${names.join(", ")} and ${rest.toLocaleString("en")} more` : joined;
}

function percentOf(part: number, total: number) {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

/**
 * The facts one story shows, or the year's summary when the story has no data this year.
 * `days` adds the days-with-music line; leave it off for a public link, whose activity is
 * folded to one slot per month and has no days to count.
 */
export function storyImageModel(
  recap: YearRecap,
  kind: ResonanceCardKind,
  options: { days?: boolean; coverBase?: string } = {},
): StoryImageModel {
  const { listening, year } = recap;
  const months = monthlyMinutes(recap);
  const time = formatListeningTime(listening.minutes);
  const archetype = resonanceArchetype(recap);
  const has = availableStoryKinds(recap).includes(kind);
  const base = { kind, year };
  // Covers only when the caller asks (own downloads); a public link never carries artwork.
  const cover = (item: CoverSource | null | undefined) =>
    options.coverBase === undefined ? null : storyCoverUrl(item, options.coverBase);

  const outro = (): StoryImageModel => ({
    ...base,
    kind: "outro",
    eyebrow: `My ${year} in Resonance`,
    big: null,
    title: archetype.name,
    lines: [
      archetype.line,
      listening.plays > 0 ? `${time.text} of music · ${plural(listening.artists, "artist")} reached` : "",
    ].filter(Boolean),
    backdrop: String(year),
    visual: { kind: "signature", months },
    alt: `${archetype.name}: a year in music on Resonate`,
  });
  if (!has) return outro();

  switch (kind) {
    case "intro":
      return {
        ...base,
        eyebrow: `My ${year}, played back`,
        big: null,
        title: "My year in resonance",
        lines: ["The music I played, the artists it reached, and what I made of it."],
        backdrop: String(year),
        visual: { kind: "signature", months },
        alt: `My ${year} in music on Resonate`,
      };
    case "time": {
      const peak = peakMonth(months);
      const total = months.reduce((sum, value) => sum + value, 0);
      const days = options.days ? yearDays(recap) : null;
      return {
        ...base,
        eyebrow: `${plural(listening.plays, "play")}${peak ? ` · peak in ${peak.name}` : ""}`,
        big: time.text,
        title: `of music together in ${year}`,
        lines: [],
        cue: peak
          ? `${peak.name} · ${formatListeningTime(peak.minutes).text} (${percentOf(peak.minutes, total)}% of my year)`
          : null,
        note:
          days && days.activeDays > 0
            ? `Music on ${plural(days.activeDays, "day")}${days.longestStreakDays > 1 ? `, with a run of ${days.longestStreakDays} days in a row` : ""}.`
            : null,
        backdrop: String(year),
        visual: {
          kind: "months",
          months,
          peak: peak?.index ?? null,
          centre: { year: String(year), label: plural(listening.plays, "play") },
        },
        alt: `${time.text} of music in ${year}`,
      };
    }
    case "first": {
      const first = recap.firstPlay!;
      const day = new Date(first.playedAt).toLocaleDateString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      });
      return {
        ...base,
        eyebrow: `${day.replace(",", "")} · First needle drop`,
        big: first.title,
        title: `My first song of ${year}`,
        lines: [`by ${first.artistName}`],
        backdrop: "first",
        cover:
          cover({
            releaseId: first.releaseId,
            artworkUrl: first.artworkUrl ?? null,
            hasUploadedArtwork: first.hasUploadedArtwork ?? false,
            artworkRevision: first.artworkRevision ?? 0,
          }) ?? cover(listening.topTracks.find((track) => track.trackId === first.trackId)),
        visual: { kind: "none" },
        alt: `My first song of ${year}: ${first.title} by ${first.artistName}`,
      };
    }
    case "top-artist": {
      const artist = listening.topArtists[0];
      return {
        ...base,
        eyebrow: `Nº 1 · ${formatListeningTime(artist.minutes).text} together`,
        big: null,
        title: "My artist of the year",
        lines: [],
        note: `${plural(artist.plays, "play")} across ${plural(artist.tracks, "song")}, ${formatShare(artist.share)} of my listening time.`,
        backdrop: "Nº1",
        visual: { kind: "poster", cover: cover(artist), initials: storyInitials(artist.name), name: artist.name },
        alt: `My artist of ${year}: ${artist.name}`,
      };
    }
    case "fair-share": {
      const top = listening.topArtists.slice(0, 5);
      return {
        ...base,
        eyebrow: "Where my listening went",
        big: null,
        title: `My year reached ${plural(listening.artists, "artist")}`,
        lines: [],
        cue: `Ranked by plays${listening.artists > top.length ? ` · and ${plural(listening.artists - top.length, "more artist")}` : ""}`,
        backdrop: "fair",
        visual: {
          kind: "planets",
          artists: top.map((artist) => ({
            name: artist.name,
            share: plural(artist.plays, "play"),
            detail: formatListeningTime(artist.minutes).text,
            weight: artist.plays,
            cover: cover(artist),
          })),
        },
        alt: `My ${year} reached ${plural(listening.artists, "artist")}, led by ${top.map((a) => a.name).join(", ")}`,
      };
    }
    case "tracks": {
      const tracks = listening.topTracks.slice(0, 5);
      return {
        ...base,
        eyebrow: "On repeat",
        big: null,
        title: `My songs of ${year}`,
        lines: [],
        backdrop: "repeat",
        visual: {
          kind: "list",
          items: tracks.map((track) => ({
            title: track.title,
            detail: `${track.artistName} · ${plural(track.plays, "play")}`,
            cover: cover(track),
          })),
        },
        alt: `My songs of ${year}: ${tracks.map((t) => `${t.title} by ${t.artistName}`).join("; ")}`,
      };
    }
    case "stems": {
      const track = recap.soundtrack!;
      return {
        ...base,
        eyebrow: `Taken apart · My #1 in ${plural(track.stems.length, "piece")}`,
        big: track.title,
        title: "My #1, layer by layer",
        lines: [`by ${track.artistName}`],
        cue: "Every song on Resonate opens up into stems",
        backdrop: "layers",
        visual: {
          kind: "turntable",
          words: track.stems.map((stem) => stemLabel(stem.type)),
          cover: cover(track),
          initials: storyInitials(track.title),
        },
        alt: `My top song ${track.title}, in stems`,
      };
    }
    case "sound": {
      const persona = momentPersona(listening.moments);
      const top = topMoment(listening.moments);
      const momentTotal = Object.values(listening.moments).reduce((sum, value) => sum + value, 0);
      const words = [
        ...listening.genres.slice(0, 3).map((genre) => genre.name),
        ...listening.moods.slice(0, 4).map((mood) => mood.name),
      ];
      return {
        ...base,
        eyebrow: "My sound",
        big: null,
        title: persona ? `I was ${persona.persona}` : "How my year sounded",
        lines: persona ? [`Most of my plays came in the ${persona.label.toLowerCase()}.`] : [],
        cue: top
          ? `Peak: ${MOMENT_LABELS[top].label.toLowerCase()}, ${MOMENT_LABELS[top].hours} · ${percentOf(listening.moments[top], momentTotal)}% of plays`
          : null,
        backdrop: "sound",
        visual: top
          ? {
              kind: "moment",
              shares: listening.moments,
              top,
              label: MOMENT_LABELS[top].label,
              percent: percentOf(listening.moments[top], momentTotal),
              words,
            }
          : { kind: "words", words },
        alt: `My sound of ${year}: ${words.join(", ")}`,
      };
    }
    case "discovery":
      return {
        ...base,
        eyebrow: `Discoveries${recap.earlyEar.releases > 0 ? ` · Early ear on ${plural(recap.earlyEar.releases, "release")}` : ""}`,
        big: null,
        title:
          listening.newArtists > 0
            ? listening.newArtists === 1
              ? "One new voice met"
              : `${listening.newArtists.toLocaleString("en")} new voices met`
            : "I heard it first",
        lines: [],
        note:
          recap.earlyEar.releases > 0
            ? `One of the first listeners of ${plural(recap.earlyEar.releases, "new release")}.`
            : null,
        backdrop: "new",
        visual: {
          kind: "orbit",
          count: listening.newArtists,
          value: listening.newArtists.toLocaleString("en"),
          label: listening.newArtists === 1 ? "new artist" : "new artists",
          picks: recap.earlyEar.picks.slice(0, 3).map((pick) => ({
            title: pick.releaseTitle,
            detail: pick.artistName,
            cover: cover(pick),
          })),
        },
        alt: `${plural(listening.newArtists, "new artist")} discovered in ${year}`,
      };
    case "support": {
      const { support } = recap;
      const items = [
        support.followed > 0 ? { title: support.followed.toLocaleString("en"), detail: support.followed === 1 ? "artist followed" : "artists followed" } : null,
        support.stemsBought > 0 ? { title: support.stemsBought.toLocaleString("en"), detail: support.stemsBought === 1 ? "stem bought" : "stems bought" } : null,
        support.showsBacked > 0 ? { title: support.showsBacked.toLocaleString("en"), detail: support.showsBacked === 1 ? "live show backed" : "live shows backed" } : null,
      ].filter((item): item is { title: string; detail: string } => item !== null);
      return {
        ...base,
        eyebrow: "Beyond the play button",
        big: null,
        title: "I backed artists directly",
        lines: [],
        note: support.followedArtists.length > 0 ? `Following ${listNames(support.followedArtists, support.followed)}.` : null,
        backdrop: "direct",
        visual: { kind: "readouts", items: items.map((item) => ({ value: item.title, label: item.detail })) },
        alt: `How I backed artists directly in ${year}`,
      };
    }
    case "making":
      return {
        ...base,
        eyebrow: `${plural(recap.making.remixesStarted, "remix", "remixes")} started${recap.making.remixesPublished > 0 ? ` · ${recap.making.remixesPublished.toLocaleString("en")} published` : ""}`,
        big: null,
        title: "From listener to maker",
        lines: [
          recap.making.remixesPublished > 0
            ? "Every stem I reshaped kept its original artist's credit."
            : "Every stem I reshape keeps its original artist's credit.",
        ],
        backdrop: "remix",
        cue:
          recap.making.remixedArtists.length > 0
            ? `Built on music by ${listNames(recap.making.remixedArtists, recap.making.remixedArtists.length)}`
            : null,
        visual: { kind: "patchbay", started: recap.making.remixesStarted, published: recap.making.remixesPublished },
        alt: `${plural(recap.making.remixesStarted, "remix", "remixes")} started in ${year}`,
      };
    case "dj":
      return {
        ...base,
        eyebrow: `My AI DJ · ${plural(recap.dj.sessions, "set")}`,
        big: null,
        title:
          recap.dj.sessions === 1
            ? "One set built around my taste"
            : `${recap.dj.sessions.toLocaleString("en")} sets built around my taste`,
        lines: [],
        cue: recap.dj.plays > 0 ? `${plural(recap.dj.plays, "song")} played in them` : null,
        backdrop: "dj",
        visual: {
          kind: "decks",
          left: { value: recap.dj.sessions.toLocaleString("en"), label: recap.dj.sessions === 1 ? "set" : "sets" },
          right: { value: recap.dj.plays.toLocaleString("en"), label: recap.dj.plays === 1 ? "song" : "songs" },
          link: "crossfader",
        },
        alt: `${plural(recap.dj.sessions, "AI DJ set")} in ${year}`,
      };
    default:
      return outro();
  }
}
