import type { TrackAbout, TrackAboutSource } from "../catalog/track_about";
import { parseSessionSteer } from "./agent_session_steer";

/**
 * "Ask the DJ" (#2773): one plain-language box that decides whether a sentence
 * starts a session, steers the live one (#2772), asks about what is playing
 * (#2771), builds a playlist from the session, or is something the listener
 * wants remembered (the confirmed taste-edits flow).
 *
 * This file is pure: the rules router, the validator for a model's routing
 * answer, and the answer builder. Answers are written from templates over the
 * grounded facts only; no model writes an answer, so the DJ can never describe
 * an artist beyond what Resonate holds, and an unknown fact says so.
 *
 * Privacy: the sentence is read here and never stored or logged.
 */

export const ASK_DJ_TEXT_MAX_LENGTH = 200;

export const ASK_DJ_INTENTS = ["start", "steer", "ask", "playlist", "remember", "unclear"] as const;
export type AskDjIntent = (typeof ASK_DJ_INTENTS)[number];

/**
 * How the route was reached, for the quality dashboard (#2776): `rules` (the
 * rules decided), `off` (the rules left it unclear and the model is off or has
 * no key), `model`, `cache` (a remembered model route), `limit` (a budget was
 * spent, so the rules' route stands) or `fallback` (the model failed: timeout,
 * provider error or a reply that did not validate).
 */
export const ASK_DJ_ROUTE_OUTCOMES = ["rules", "off", "model", "cache", "limit", "fallback"] as const;
export type AskDjRouteOutcome = (typeof ASK_DJ_ROUTE_OUTCOMES)[number];

export const ASK_DJ_TOPICS = [
  "about",
  "who",
  "release",
  "year",
  "genre",
  "label",
  "tempo",
  "key",
  "energy",
  "ai",
  "why",
  "show",
] as const;
export type AskDjTopic = (typeof ASK_DJ_TOPICS)[number];

/** At most this many facts are answered for one question. */
export const ASK_DJ_MAX_TOPICS = 3;

export type AskDjRoute = {
  intent: AskDjIntent;
  /** Only for `ask`: what the question is about, in reading order. Empty means "something we can't answer". */
  topics: AskDjTopic[];
};

export type AskDjContext = {
  /** A DJ session is live for this listener. */
  sessionLive: boolean;
  /** A catalog track is playing. */
  hasCurrentTrack: boolean;
};

function normalize(text: unknown): string {
  return (typeof text === "string" ? text.slice(0, ASK_DJ_TEXT_MAX_LENGTH) : "")
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

const REMEMBER = [
  /^(please )?remember\b/,
  /\bremember (that|this|me)\b/,
  /\babout me\b/,
  /\b(note|keep in mind) that i\b/,
  /\bfrom now on\b/,
];

const PLAYLIST = /\bplaylist\b/;
const PLAYLIST_ACTION = /\b(make|build|create|save|turn|keep)\b/;
/** "put on my workout playlist", "start from my chill playlist": playing one, not saving one. */
const PLAY_A_PLAYLIST = /\b(play|put on|start|listen to)\b|\bmy\b[a-z' ]*\bplaylist\b/;

/** Questions about the track itself, never read as a steer. */
const FACT_QUESTION_START = /^(what|what's|whats|which|who|whose|when|why|how (fast|slow|old|long|much|recent)|is|was|does|did|are|tell me)\b/;

const QUESTION_START =
  /^(who|whose|what|what's|whats|when|which|why|how|is|was|does|did|are|can you tell|tell me|do you know)\b/;

const TOPIC_PATTERNS: Array<[AskDjTopic, RegExp]> = [
  ["why", /\bwhy\b/],
  ["who", /\b(who|whose|which artist|what artist|artist|singer|band|producer)\b/],
  ["release", /\b(album|release|ep|record|lp)\b/],
  ["year", /\b(when|what year|which year|year|released|came out|how old|how recent)\b/],
  ["genre", /\b(genre|style|what kind of music|what type of music|kind of song|type of song)\b/],
  ["label", /\blabel\b/],
  ["tempo", /\b(bpm|tempo|how fast|how slow|speed)\b/],
  ["key", /\b(key|scale|major|minor)\b/],
  ["energy", /\b(energy|energetic|intense|how calm|how chill|mellow)\b/],
  ["ai", /\b(ai|artificial|generated|machine|robot|human made|made by a human)\b|\ba\.i\./],
  ["show", /\b(show|shows|concert|gig|gigs|live|tour|see them|see her|see him)\b/],
  ["about", /\b(tell me about|tell me more|what is this|what's this|whats this|about this|about the (song|track)|more about)\b/],
];

function questionTopics(normalized: string): AskDjTopic[] {
  const found: AskDjTopic[] = [];
  for (const [topic, pattern] of TOPIC_PATTERNS) {
    if (pattern.test(normalized) && !found.includes(topic)) found.push(topic);
  }
  // "why did you pick this artist" asks why, not who.
  if (found.includes("why")) return ["why"];
  return found.slice(0, ASK_DJ_MAX_TOPICS);
}

const START_CUES =
  /\b(play|put on|start|i want|i'd like|i would like|give me|something|music|songs|tracks|a set|a mix|session|let's|lets)\b/;

/** The rules router. Handles the common cases; a model may route what it leaves unclear. */
export function routeAskDjByRules(text: unknown, context: AskDjContext): AskDjRoute {
  const normalized = normalize(text);
  if (!normalized || !/[a-z0-9]/.test(normalized)) return { intent: "unclear", topics: [] };

  const isQuestion = normalized.endsWith("?") || QUESTION_START.test(normalized);
  // "do you remember this song?" is a question, not a taste to remember.
  if (!isQuestion && REMEMBER.some((pattern) => pattern.test(normalized))) return { intent: "remember", topics: [] };
  if (PLAYLIST.test(normalized) && PLAYLIST_ACTION.test(normalized) && !PLAY_A_PLAYLIST.test(normalized)) {
    return { intent: "playlist", topics: [] };
  }

  if (isQuestion) {
    const topics = questionTopics(normalized);
    // "can we go slower?", "more energy?": a steer phrased as a question. A
    // question about the track itself ("how fast is this?", "is this calm?")
    // stays a question.
    if (context.sessionLive && !FACT_QUESTION_START.test(normalized)) {
      const steer = parseSessionSteer(normalized);
      if (steer.changes.length > 0 || steer.unsupported.length > 0) return { intent: "steer", topics: [] };
    }
    // "can you play something calmer?" or "what should I listen to?" is a
    // request phrased as a question, not a question about the track.
    const asksForMusic =
      /\b(can|could|would) you (play|put on|give)\b/.test(normalized) ||
      (topics.length === 0 && START_CUES.test(normalized)) ||
      /\b(listen to|should i (play|hear))\b/.test(normalized);
    if (!asksForMusic) return topics.length > 0 ? { intent: "ask", topics } : { intent: "unclear", topics: [] };
  }

  if (context.sessionLive) {
    const steer = parseSessionSteer(normalized);
    if (steer.changes.length > 0 || steer.unsupported.length > 0) return { intent: "steer", topics: [] };
    return START_CUES.test(normalized) ? { intent: "start", topics: [] } : { intent: "unclear", topics: [] };
  }
  return { intent: "start", topics: [] };
}

/** A model's routing answer is untrusted: only known intents and topics survive. */
export function sanitizeAskDjRoute(raw: unknown): AskDjRoute | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as { intent?: unknown; topics?: unknown };
  const intent = ASK_DJ_INTENTS.find((value) => value === record.intent);
  if (!intent) return null;
  const topics = Array.isArray(record.topics)
    ? record.topics.filter((topic): topic is AskDjTopic => ASK_DJ_TOPICS.includes(topic as AskDjTopic))
    : [];
  return { intent, topics: intent === "ask" ? Array.from(new Set(topics)).slice(0, ASK_DJ_MAX_TOPICS) : [] };
}

/** One sentence of an answer and where its fact comes from (null: a plain DJ note, no fact). */
export type AskDjAnswerLine = { text: string; source: TrackAboutSource | null };

/** An absence the shows read established, not a guess. */
const NO_SHOW = "There's no open show campaign for this artist right now.";

const NO_TRACK = "Nothing from the catalog is playing, so there's no track to tell you about.";

const UNANSWERABLE =
  "I can only answer from what Resonate knows about this track: who made it, the release, its tempo, key and energy, AI use, a live show, and why it was picked.";

function names(list: string[]): string {
  if (list.length <= 1) return list[0] ?? "";
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

const AI_SENTENCES: Record<string, string> = {
  NONE: "The artist declared that no AI was used.",
  PARTLY: "The artist declared that it was partly made with AI.",
  ALL: "The artist declared that it was made with AI.",
  UNDECLARED: "The artist has not made an AI-use declaration, so whether AI was used is not known yet.",
};

const NOTE_EXCERPT_MAX = 200;

function excerpt(text: string): string {
  const chars = Array.from(text);
  return chars.length > NOTE_EXCERPT_MAX ? `${chars.slice(0, NOTE_EXCERPT_MAX - 1).join("").trimEnd()}…` : text;
}

function topicLines(topic: AskDjTopic, about: TrackAbout): AskDjAnswerLine[] {
  switch (topic) {
    case "who": {
      const artists = about.artists.value ?? [];
      const primary = artists.filter((artist) => artist.role === "primary").map((artist) => artist.name);
      const featured = artists.filter((artist) => artist.role === "featured").map((artist) => artist.name);
      if (primary.length === 0) return [{ text: "Who made this is not known yet.", source: about.artists.source }];
      return [{
        text: `It's by ${names(primary)}${featured.length ? `, featuring ${names(featured)}` : ""}.`,
        source: about.artists.source,
      }];
    }
    case "release":
      return [{
        text: about.release.value ? `It's from the release ${about.release.value.title}.` : "The release is not known yet.",
        source: about.release.source,
      }];
    case "year":
      return [{
        text: about.year.value !== null ? `It came out in ${about.year.value}.` : "The release year is not known yet.",
        source: about.year.source,
      }];
    case "genre":
      return [{
        text: about.genre.value ? `The artist filed it under ${about.genre.value}.` : "The genre is not known yet.",
        source: about.genre.source,
      }];
    case "label":
      return [{
        text: about.label.value ? `It's released on ${about.label.value}.` : "The label is not known yet.",
        source: about.label.source,
      }];
    case "tempo":
      return [{
        text: about.tempoBpm.value !== null
          ? `It runs at about ${about.tempoBpm.value} BPM, measured from the full mix.`
          : "The tempo is not known yet: it hasn't been measured with enough confidence.",
        source: about.tempoBpm.source,
      }];
    case "key":
      return [{
        text: about.key.value ? `It's in ${about.key.value}, measured from the full mix.` : "The key is not known yet: it hasn't been measured with enough confidence.",
        source: about.key.source,
      }];
    case "energy":
      return [{
        text: about.energy.value ? `Its energy is ${about.energy.value}, measured from the full mix.` : "Its energy is not known yet.",
        source: about.energy.source,
      }];
    case "ai":
      return [{
        text: about.aiDisclosure.value ? AI_SENTENCES[about.aiDisclosure.value] : "Whether AI was used is not known yet.",
        source: about.aiDisclosure.source,
      }];
    case "why": {
      const pick = about.pick.value;
      if (!pick) {
        return [{ text: "Why it was picked is not known: there is no DJ pick note for this track in this session.", source: about.pick.source }];
      }
      const who = pick.curatedBy === "llm" ? "The AI DJ" : "The DJ's rules";
      return [{ text: `${who} picked it because: ${pick.reasons.join(" ")}`, source: about.pick.source }];
    }
    case "show": {
      const show = about.show.value;
      return [{
        text: show
          ? `There's a live show you can back: ${show.title}, ${show.city}.`
          : NO_SHOW,
        source: about.show.source,
      }];
    }
    case "about": {
      const lines = [...topicLines("who", about)];
      if (about.release.value || about.year.value !== null) {
        const parts = [
          about.release.value ? `from ${about.release.value.title}` : null,
          about.year.value !== null ? `released in ${about.year.value}` : null,
        ].filter(Boolean);
        lines.push({ text: `It's ${parts.join(", ")}.`, source: about.release.value ? about.release.source : about.year.source });
      }
      if (about.genre.value) lines.push(...topicLines("genre", about));
      const measured = [
        about.tempoBpm.value !== null ? `${about.tempoBpm.value} BPM` : null,
        about.key.value,
        about.energy.value ? `${about.energy.value} energy` : null,
      ].filter(Boolean);
      lines.push(
        measured.length
          ? { text: `Measured from the full mix: ${measured.join(", ")}.`, source: "measurement" }
          : { text: "Its tempo, key and energy are not known yet.", source: null },
      );
      // #2794: the artist's own note about this track comes before their
      // general profile text, and is quoted whole (it is short by design).
      const trackNote = about.trackNote?.value;
      if (trackNote) {
        lines.push({ text: `${trackNote.name} on this track: "${trackNote.text}"`, source: about.trackNote.source });
      }
      const note = about.artistNote.value;
      if (note) lines.push({ text: `In ${note.name}'s own words: "${excerpt(note.text)}"`, source: about.artistNote.source });
      return lines;
    }
  }
}

/**
 * The answer to a question about the playing track, from its grounded facts
 * only. Every line names its source; an unknown fact reads "not known yet".
 */
export function answerAskDj(topics: AskDjTopic[], about: TrackAbout | null): AskDjAnswerLine[] {
  if (!about) return [{ text: NO_TRACK, source: null }];
  const wanted = topics.length > 0 ? topics.slice(0, ASK_DJ_MAX_TOPICS) : [];
  if (wanted.length === 0) return [{ text: UNANSWERABLE, source: null }];
  const lines: AskDjAnswerLine[] = [];
  // "About" already covers who, release, year, genre and the measurement; any
  // other fact asked for ("tell me about the label") is answered after it.
  const coveredByAbout: AskDjTopic[] = ["who", "release", "year", "genre", "tempo", "key", "energy"];
  const ordered = wanted.includes("about")
    ? (["about", ...wanted.filter((topic) => topic !== "about" && !coveredByAbout.includes(topic))] as AskDjTopic[])
    : wanted;
  for (const topic of ordered) lines.push(...topicLines(topic, about));
  return lines;
}

/**
 * Grounding check for the quality dashboard (#2776). A line is grounded when it states no
 * fact (a "not known" line, no track playing, or what the DJ can answer), states the absence
 * of an open show (a read of the shows, not a guess), or cites a
 * source for which the track's facts hold a value. A line citing a source whose facts are all
 * empty, or stating something with no source at all, fails: it would be the DJ guessing.
 * Should hold for every answer; a false here is a bug. It checks by source, not by fact:
 * several release facts share the "release" source, so a line stating an empty label next to
 * a known release still passes. Tagging each line with its fact key would close that gap.
 */
export function isAskDjAnswerGrounded(lines: readonly AskDjAnswerLine[], about: TrackAbout | null): boolean {
  const known = new Set<string>();
  if (about) {
    for (const fact of Object.values(about)) {
      if (!fact || typeof fact !== "object" || !("source" in fact)) continue;
      const { value, source } = fact as { value: unknown; source: string };
      if (value === null || value === undefined || (Array.isArray(value) && value.length === 0)) continue;
      known.add(source);
    }
  }
  return lines.every((line) => {
    if (/\bnot known\b/.test(line.text) || line.text === NO_TRACK || line.text === UNANSWERABLE) return true;
    if (line.text === NO_SHOW && line.source === "shows") return true;
    return line.source !== null && known.has(line.source);
  });
}
