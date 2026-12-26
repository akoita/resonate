/**
 * Optional model reading for "Describe it" (#3148).
 *
 * The on-device parser (`remixDescribe.ts`) always runs first and keeps every
 * word it read. Only when it left words unread, and only when the server says
 * its reader is on, the sentence is sent to `POST /remix/describe`, which
 * answers in the parser's own directives. That answer is UNTRUSTED: every
 * field is checked against the allowed values here, a directive is kept only
 * when its phrase covers a word the parser did not read, and the result goes
 * through the same `planToEdits` as typed words. The model can therefore
 * never do more than the controls allow, and never overrides a word the
 * listener's device already understood.
 */

import {
  describeWords,
  type RemixDescribeIntensity,
  type RemixDescribeStemType,
  type RemixIntentDirective,
  type RemixIntentPlan,
} from "./remixDescribe";

/** Who reads the words: the device only, or the device then the model. */
export type RemixDescribeReader = "device" | "assisted";

/** Directives read from one answer, at most. */
export const REMIX_DESCRIBE_ASSIST_MAX = 8;

const PARTS: readonly RemixDescribeStemType[] = [
  "vocals",
  "drums",
  "bass",
  "guitar",
  "piano",
  "other",
];
const VIBES = ["slowed_reverb", "sped_up", "lofi", "dreamy", "club"] as const;
const SHAPES = ["extended", "short", "original"] as const;
const INTENSITIES: readonly RemixDescribeIntensity[] = ["bit", "normal", "very"];

function oneOf<T extends string>(allowed: readonly T[], value: unknown): T | null {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** One answer entry as a parser directive, or null when anything is off. */
function toDirective(entry: unknown): RemixIntentDirective | null {
  if (!isRecord(entry)) return null;
  const phrase = typeof entry.phrase === "string" ? entry.phrase.trim().slice(0, 80) : "";
  if (!phrase) return null;
  const intensity = oneOf(INTENSITIES, entry.intensity) ?? "normal";
  const part = oneOf(PARTS, entry.part);
  switch (entry.kind) {
    case "vibe": {
      const id = oneOf(VIBES, entry.id);
      return id ? { kind: "vibe", id, phrase } : null;
    }
    case "speed": {
      const direction = oneOf(["slower", "faster"] as const, entry.direction);
      return direction ? { kind: "speed", direction, intensity, phrase } : null;
    }
    case "tone": {
      const direction = oneOf(["darker", "brighter"] as const, entry.direction);
      return direction ? { kind: "tone", direction, intensity, phrase } : null;
    }
    case "space":
    case "warmth": {
      const direction = oneOf(["more", "less"] as const, entry.direction);
      return direction ? { kind: entry.kind, direction, intensity, phrase } : null;
    }
    case "echo": {
      const direction = oneOf(["more", "less"] as const, entry.direction);
      return direction
        ? { kind: "stemEcho", stemType: part, direction, intensity, phrase }
        : null;
    }
    case "volume": {
      const direction = oneOf(["louder", "quieter"] as const, entry.direction);
      return direction && part
        ? { kind: "stemVolume", stemType: part, direction, intensity, phrase }
        : null;
    }
    case "mute":
      return part ? { kind: "stemMute", stemType: part, phrase } : null;
    case "only":
      return part ? { kind: "only", stemType: part, phrase } : null;
    case "instrumental":
      return { kind: "instrumental", phrase };
    case "shape": {
      const id = oneOf(SHAPES, entry.id);
      return id ? { kind: "shape", id, phrase } : null;
    }
    default:
      return null;
  }
}

/** The server's answer as checked directives. Anything malformed is dropped. */
export function sanitizeAssistedDirectives(answer: unknown): RemixIntentDirective[] {
  const list = isRecord(answer) && Array.isArray(answer.directives) ? answer.directives : [];
  const directives: RemixIntentDirective[] = [];
  for (const entry of list.slice(0, REMIX_DESCRIBE_ASSIST_MAX * 2)) {
    const directive = toDirective(entry);
    if (directive) directives.push(directive);
    if (directives.length >= REMIX_DESCRIBE_ASSIST_MAX) break;
  }
  return directives;
}

/**
 * The device's plan plus the model's reading of the words it left unread.
 * A model directive is kept only when its phrase contains an unread word and
 * no word the device turned into a directive, so it can add to the plan but
 * never change what the device understood. Words
 * it covered leave "not understood".
 */
export function mergeAssistedDirectives(
  plan: RemixIntentPlan,
  assisted: readonly RemixIntentDirective[],
): RemixIntentPlan {
  const unread = new Set(plan.unrecognizedWords);
  if (unread.size === 0 || assisted.length === 0) return plan;
  // Words the device turned into a directive: a model phrase that reaches
  // into them could contradict the device ("slower" read as "faster").
  const read = new Set(plan.directives.flatMap((directive) => describeWords(directive.phrase)));
  const covered = new Set<string>();
  const added: RemixIntentDirective[] = [];
  for (const directive of assisted) {
    const phrase = describeWords(directive.phrase);
    if (phrase.some((word) => read.has(word))) continue;
    const words = phrase.filter((word) => unread.has(word));
    if (words.length === 0) continue;
    for (const word of words) covered.add(word);
    added.push(directive);
  }
  if (added.length === 0) return plan;
  return {
    directives: [...plan.directives, ...added],
    unrecognizedWords: plan.unrecognizedWords.filter((word) => !covered.has(word)),
    notes: plan.notes,
  };
}
