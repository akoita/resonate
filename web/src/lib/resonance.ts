/**
 * Resonance, the year in review: the pure rules behind the story cards, the
 * sound signature and the share text. No React and no DOM here, so every rule
 * is unit-tested directly (`resonance.test.ts`).
 */
import type { ArtistYearRecap, ListeningMoment, ListeningStatsTrack, YearRecap } from "./api";
import { formatListeningTime, localDays, MOMENT_LABELS, topMoment } from "./listeningStats";
import { showcaseSiteUrl } from "./showcase";
import type { Translator } from "../i18n/translator";

export const RESONANCE_HREF = "/resonance";
export const RESONANCE_ARTIST_HREF = "/resonance/artist";

/**
 * The season Resonance is promoted in (Home banner, sidebar entry): 1 December
 * to 31 January, local time. The page itself opens all year.
 */
export function isResonanceSeason(now: Date = new Date()): boolean {
  const month = now.getMonth();
  return month === 11 || month === 0;
}

/** The year the season celebrates: last year during January. */
export function seasonYear(now: Date = new Date()): number {
  return now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
}

const SLOT_MS = 15 * 60_000;

/** Listened minutes per local month of the recap year, January first. */
export function monthlyMinutes(recap: Pick<YearRecap, "year" | "listening">): number[] {
  const months = new Array<number>(12).fill(0);
  for (const [slot, , seconds] of recap.listening.activity) {
    const at = new Date(slot * SLOT_MS + SLOT_MS / 2);
    // The year is cut in UTC; a play just across it in local time joins the
    // nearest month, so the months add up to the year's total.
    const month = at.getFullYear() < recap.year ? 0 : at.getFullYear() > recap.year ? 11 : at.getMonth();
    months[month] += seconds / 60;
  }
  return months.map((minutes) => Math.round(minutes));
}

export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** The month with the most listening, or null in an empty year. */
export function peakMonth(months: number[]): { index: number; name: string; minutes: number } | null {
  let best = -1;
  months.forEach((minutes, index) => {
    if (minutes > 0 && (best < 0 || minutes > months[best])) best = index;
  });
  return best < 0 ? null : { index: best, name: MONTH_NAMES[best], minutes: months[best] };
}

/** Local-day numbers for the year: days with music and the longest run of days in a row. */
export function yearDays(recap: Pick<YearRecap, "listening" | "from" | "to">) {
  const windowDays = Math.max(1, Math.ceil((Date.parse(recap.to) - Date.parse(recap.from)) / 86_400_000));
  // localDays counts back from `now`; a finished year ends at its last day.
  const end = new Date(Math.min(Date.now(), Date.parse(recap.to) - 1));
  const days = localDays(
    { activity: recap.listening.activity, windowDays: windowDays as never, from: recap.from },
    end,
  );
  return { activeDays: days.activeDays, longestStreakDays: days.longestStreakDays, peakDay: days.peakDay };
}

export interface ResonanceArchetype {
  key: "maker" | "patron" | "devotee" | "wayfinder" | "early-ear" | "steady" | "drifter";
  name: string;
  line: string;
}

/**
 * The one-word portrait on the closing card. The first rule that fits wins,
 * so doing (making, supporting) outranks listening patterns.
 */
export function resonanceArchetype(recap: YearRecap): ResonanceArchetype {
  const { listening, making, support, earlyEar } = recap;
  if (making.remixesPublished > 0 || making.remixesStarted >= 3) {
    return { key: "maker", name: "The Studio Hand", line: "You didn't just listen. You took songs apart and built new ones." };
  }
  if (support.stemsBought + support.showsBacked >= 2) {
    return { key: "patron", name: "The Patron", line: "You put your money where your ears are, straight to the artists." };
  }
  const topShare = listening.topArtists[0]?.share ?? 0;
  if (topShare >= 0.35 && listening.plays >= 10) {
    return { key: "devotee", name: "The Devotee", line: `One artist had your heart: ${listening.topArtists[0].name}.` };
  }
  if (earlyEar.releases >= 2) {
    return { key: "early-ear", name: "The Early Ear", line: "You heard new music before almost anyone else." };
  }
  if (listening.artists >= 5 && listening.newArtists / Math.max(1, listening.artists) >= 0.6) {
    return { key: "wayfinder", name: "The Wayfinder", line: "Always looking for the next voice. Most of your artists were new to you." };
  }
  if (listening.plays >= 30) {
    return { key: "steady", name: "The Steady Pulse", line: "Music was part of your days, again and again." };
  }
  return { key: "drifter", name: "The Drifter", line: "A little here, a little there. Your year in music is just getting started." };
}

/** "an evening listener" style phrase for the busiest moment, or null. */
export function momentPersona(moments: Record<ListeningMoment, number>): { moment: ListeningMoment; label: string; persona: string } | null {
  const moment = topMoment(moments);
  if (!moment) return null;
  return { moment, label: MOMENT_LABELS[moment].label, persona: MOMENT_LABELS[moment].persona };
}

export type ResonanceCardKind =
  | "intro"
  | "time"
  | "first"
  | "top-artist"
  | "artists"
  | "fair-share"
  | "tracks"
  | "stems"
  | "sound"
  | "discovery"
  | "support"
  | "making"
  | "dj"
  | "outro";

/** The music under a card: a track to fade to, its stems layered in, or whatever is already playing. */
export type ResonanceCardSound =
  | { kind: "track"; track: Pick<ListeningStatsTrack, "trackId" | "releaseId" | "title" | "artistName"> }
  | { kind: "stems" }
  | { kind: "keep" };

export interface ResonanceCard {
  kind: ResonanceCardKind;
  /** Short name for the progress bar and screen readers. */
  label: string;
  sound: ResonanceCardSound;
}

function playableTracks(recap: YearRecap) {
  return recap.listening.topTracks.filter((track) => track.available);
}

/**
 * The cards this listener's year has, in story order. A card without data is
 * left out, so a small catalog or a quiet year still tells a complete story;
 * an empty year gets an intro and an outro that explain how to start one.
 */
export function buildResonanceCards(recap: YearRecap): ResonanceCard[] {
  const { listening } = recap;
  const tracks = playableTracks(recap);
  const track = (index: number): ResonanceCardSound =>
    tracks.length > 0 ? { kind: "track", track: tracks[index % tracks.length] } : { kind: "keep" };
  const cards: ResonanceCard[] = [{ kind: "intro", label: "Your year", sound: track(0) }];

  if (listening.plays > 0) {
    cards.push({ kind: "time", label: "Time together", sound: { kind: "keep" } });
    if (recap.firstPlay) cards.push({ kind: "first", label: "Where it began", sound: { kind: "keep" } });
    const topArtist = listening.topArtists[0];
    if (topArtist) {
      const theirs = tracks.find((item) => item.artistName === topArtist.name);
      cards.push({
        kind: "top-artist",
        label: "Your artist",
        sound: theirs ? { kind: "track", track: theirs } : { kind: "keep" },
      });
    }
    if (listening.topArtists.length >= 2) {
      cards.push({ kind: "fair-share", label: "Where it went", sound: { kind: "keep" } });
    }
    if (listening.topTracks.length > 0) cards.push({ kind: "tracks", label: "Your songs", sound: track(1) });
    if (recap.soundtrack && recap.soundtrack.stems.length >= 2) {
      cards.push({ kind: "stems", label: "Taken apart", sound: { kind: "stems" } });
    }
    if (listening.genres.length > 0 || listening.moods.length > 0 || topMoment(listening.moments)) {
      cards.push({ kind: "sound", label: "Your sound", sound: track(2) });
    }
    if (listening.newArtists > 0 || recap.earlyEar.releases > 0) {
      cards.push({ kind: "discovery", label: "Discoveries", sound: { kind: "keep" } });
    }
  }
  const { support, making, dj } = recap;
  if (support.followed + support.stemsBought + support.showsBacked > 0) {
    cards.push({ kind: "support", label: "Your support", sound: { kind: "keep" } });
  }
  if (making.remixesStarted > 0) cards.push({ kind: "making", label: "You made", sound: { kind: "keep" } });
  if (dj.sessions > 0) cards.push({ kind: "dj", label: "AI DJ", sound: track(3) });
  cards.push({ kind: "outro", label: "Your Resonance", sound: track(0) });
  return cards;
}

/** A stable 32-bit hash, so the same year always draws the same signature. */
export function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round(value: number) {
  return Math.round(value * 100) / 100;
}

/** A smooth closed path through the points (Catmull-Rom as cubic Béziers). */
function closedCurve(points: Array<[number, number]>): string {
  const n = points.length;
  let d = `M${round(points[0][0])} ${round(points[0][1])}`;
  for (let i = 0; i < n; i += 1) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    const c1: [number, number] = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: [number, number] = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${round(c1[0])} ${round(c1[1])} ${round(c2[0])} ${round(c2[1])} ${round(p2[0])} ${round(p2[1])}`;
  }
  return `${d} Z`;
}

export interface SignatureRing {
  d: string;
  /** 0 is the outermost ring. */
  depth: number;
  opacity: number;
  width: number;
}

/**
 * The sound signature: the year drawn as ripples. Twelve petals, one per month
 * clockwise from the top, swell with that month's listening; echoes ring
 * inward like a struck bell. A quiet year still draws a calm, round ripple.
 * Paths are in a `size` x `size` box, centred.
 */
export function signatureRings(months: number[], seedText: string, size = 400, rings = 6): SignatureRing[] {
  const random = mulberry32(hashSeed(seedText));
  const max = Math.max(...months, 0);
  const center = size / 2;
  const outer = size * 0.46;
  const base = size * 0.24;
  const twist = random() * Math.PI * 2;
  const wobble = months.map(() => 0.9 + random() * 0.2);
  const out: SignatureRing[] = [];
  for (let ring = 0; ring < rings; ring += 1) {
    const scale = 1 - ring * (0.7 / rings);
    // Inner echoes are calmer: their petals flatten towards a circle.
    const calm = 1 - ring * (0.8 / rings);
    const rotate = twist * 0.015 * ring;
    const tips = months.map((minutes, month) => {
      const level = max > 0 ? minutes / max : 0;
      return base + (outer - base) * (0.15 + 0.85 * level) * wobble[month] * calm;
    });
    const points: Array<[number, number]> = [];
    // Two points per month: the petal tip, then a soft valley before the next.
    for (let i = 0; i < 24; i += 1) {
      const month = Math.floor(i / 2);
      const radius =
        i % 2 === 0 ? tips[month] : base + ((tips[month] + tips[(month + 1) % 12]) / 2 - base) * 0.45;
      const angle = -Math.PI / 2 + (i / 24) * Math.PI * 2 + rotate;
      points.push([center + Math.cos(angle) * radius * scale, center + Math.sin(angle) * radius * scale]);
    }
    out.push({
      d: closedCurve(points),
      depth: ring,
      opacity: round(1 - ring * (0.75 / rings)),
      width: round(Math.max(0.8, 2.6 - ring * 0.3) * (size / 400)),
    });
  }
  return out;
}

/**
 * One line that tells newcomers what Resonate is, for the end of a post.
 * Most people who see a post have never heard of Resonate.
 */
export const RESONATE_TAGLINE = "Made on Resonate, a music streaming app in development.";

/** A few words that say how a year sounded: hours, top artist, archetype, then what Resonate is. */
export function shareText(recap: YearRecap, archetype: ResonanceArchetype, t: Translator<"Resonance">): string {
  const parts = [t("caption.opening", { year: recap.year, archetype: t(`archetype.${archetype.key}.name`) })];
  if (recap.listening.minutes > 0) parts.push(t("caption.time", { time: formatListeningTime(recap.listening.minutes).text }));
  if (recap.listening.artists > 0) parts.push(t("count.artist", { count: recap.listening.artists }));
  const top = recap.listening.topArtists[0];
  if (top) parts.push(t("caption.onTop", { name: top.name }));
  const summary = parts.length > 1 ? `${parts[0]} ${parts.slice(1).join(", ")}.` : parts[0];
  return `${summary} ${t("caption.tagline")}`;
}

/** Where the page's quiet "Made on Resonate" line leads: the showcase site when one is configured. */
export function resonateShowcaseUrl(): string {
  return showcaseSiteUrl() ?? "/";
}

/** "42%" for a 0..1 share; "<1%" when it rounds to nothing. */
export function formatShare(share: number): string {
  const percent = Math.round(share * 100);
  return percent < 1 && share > 0 ? "<1%" : `${percent}%`;
}

/** The fair-share ring: the top artists' slices of the year, plus everyone else. */
export function fairShareSlices(recap: YearRecap, limit = 5): Array<{ name: string; share: number; rest?: boolean }> {
  const top = recap.listening.topArtists.slice(0, limit).filter((artist) => artist.share > 0);
  const used = top.reduce((sum, artist) => sum + artist.share, 0);
  const slices: Array<{ name: string; share: number; rest?: boolean }> = top.map((artist) => ({ name: artist.name, share: artist.share }));
  const others = recap.listening.artists - top.length;
  if (others > 0 && used < 0.999) {
    slices.push({ name: `${others.toLocaleString("en")} other artist${others === 1 ? "" : "s"}`, share: Math.max(0, 1 - used), rest: true });
  }
  return slices;
}

/** The display name of a stem kind, for captions. */
export function stemLabel(type: string): string {
  const labels: Record<string, string> = {
    drums: "Drums",
    bass: "Bass",
    vocals: "Vocals",
    piano: "Keys",
    guitar: "Guitar",
    other: "Melody",
  };
  return labels[type.toLowerCase()] ?? type;
}

/**
 * Small listener counts come back as null so a handful of fans can't be
 * singled out; show them as "Under 5" instead of a number.
 */
export function countOrFew(count: number | null, t: Translator<"Resonance">): string {
  return count === null ? t("artist.underFive") : t("artist.exactCount", { count });
}

/** One line an artist can post about their year. Counts only, no listener named. */
export function artistShareText(recap: ArtistYearRecap, t: Translator<"Resonance">): string {
  const parts = [t("artistCaption.opening", { year: recap.year })];
  if (recap.listeners !== null && recap.listeners > 0) parts.push(t("artistCaption.listeners", { count: recap.listeners }));
  if (recap.followers.gained > 0) parts.push(t("artistCaption.followers", { count: recap.followers.gained }));
  if (recap.remixes.started > 0) parts.push(t("artistCaption.remixes", { count: recap.remixes.started }));
  if (parts.length === 1) parts.push(t("artistCaption.newMusic"));
  return t("artistCaption.sentence", { opening: parts[0], rest: parts.slice(1).join(", ") });
}
