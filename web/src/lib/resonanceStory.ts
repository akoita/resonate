/**
 * One Resonance story as words and shapes, for its share image and its link
 * preview. First person, because the listener is the one posting it. Drawn
 * from numbers and names only: no catalog artwork, and nothing about who the
 * listener is.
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
  | { kind: "planets"; artists: Array<{ name: string; share: string; detail?: string; weight: number }> }
  | { kind: "list"; items: Array<{ title: string; detail: string }> }
  | { kind: "words"; words: string[] }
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
  visual: StoryVisual;
  /** Short alt text for the image. */
  alt: string;
}

function plural(count: number, one: string, many = `${one}s`) {
  return `${count.toLocaleString("en")} ${count === 1 ? one : many}`;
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
  options: { days?: boolean } = {},
): StoryImageModel {
  const { listening, year } = recap;
  const months = monthlyMinutes(recap);
  const time = formatListeningTime(listening.minutes);
  const archetype = resonanceArchetype(recap);
  const has = availableStoryKinds(recap).includes(kind);
  const base = { kind, year };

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
        visual: { kind: "none" },
        alt: `My first song of ${year}: ${first.title} by ${first.artistName}`,
      };
    }
    case "top-artist": {
      const artist = listening.topArtists[0];
      return {
        ...base,
        eyebrow: "My artist of the year",
        big: artist.name,
        title: `${formatListeningTime(artist.minutes).text} together`,
        lines: [`${plural(artist.plays, "play")} across ${plural(artist.tracks, "song")}, ${formatShare(artist.share)} of my listening time`],
        backdrop: "Nº1",
        visual: { kind: "none" },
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
          items: tracks.map((track) => ({ title: track.title, detail: `${track.artistName} · ${plural(track.plays, "play")}` })),
        },
        alt: `My songs of ${year}: ${tracks.map((t) => `${t.title} by ${t.artistName}`).join("; ")}`,
      };
    }
    case "stems": {
      const track = recap.soundtrack!;
      return {
        ...base,
        eyebrow: "Taken apart",
        big: track.title,
        title: "My #1, layer by layer",
        lines: [`by ${track.artistName}`],
        backdrop: "layers",
        visual: { kind: "words", words: track.stems.map((stem) => stemLabel(stem.type)) },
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
        visual: { kind: "words", words },
        alt: `My sound of ${year}: ${words.join(", ")}`,
      };
    }
    case "discovery":
      return {
        ...base,
        eyebrow: "Discoveries",
        big: listening.newArtists > 0 ? listening.newArtists.toLocaleString("en") : null,
        title:
          listening.newArtists > 0
            ? listening.newArtists === 1
              ? "new artist met this year"
              : "new artists met this year"
            : "I heard it first",
        lines:
          recap.earlyEar.releases > 0
            ? [`One of the first listeners of ${plural(recap.earlyEar.releases, "new release")}.`]
            : [],
        cue: recap.earlyEar.picks.length > 0 ? recap.earlyEar.picks.map((pick) => pick.releaseTitle).join(" · ") : null,
        backdrop: "new",
        visual: { kind: "none" },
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
        backdrop: "direct",
        visual: { kind: "list", items },
        alt: `How I backed artists directly in ${year}`,
      };
    }
    case "making":
      return {
        ...base,
        eyebrow: "I made music too",
        big: recap.making.remixesStarted.toLocaleString("en"),
        title: recap.making.remixesStarted === 1 ? "remix started" : "remixes started",
        lines:
          recap.making.remixesPublished > 0
            ? [`${plural(recap.making.remixesPublished, "remix", "remixes")} published, credited to the original artists.`]
            : [],
        backdrop: "remix",
        visual: { kind: "none" },
        alt: `${plural(recap.making.remixesStarted, "remix", "remixes")} started in ${year}`,
      };
    case "dj":
      return {
        ...base,
        eyebrow: "My AI DJ",
        big: recap.dj.sessions.toLocaleString("en"),
        title: recap.dj.sessions === 1 ? "set built around my taste" : "sets built around my taste",
        lines: recap.dj.plays > 0 ? [`${plural(recap.dj.plays, "song")} played in them.`] : [],
        backdrop: "dj",
        visual: { kind: "none" },
        alt: `${plural(recap.dj.sessions, "AI DJ set")} in ${year}`,
      };
    default:
      return outro();
  }
}
