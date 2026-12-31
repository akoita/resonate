import type { MessageKey, Translator } from "../i18n/translator";

/**
 * What a starter is called on screen (#838). A session records the starter's
 * English name, so that name stays the stable value in analytics, in history
 * and in what the DJ is sent; only what the listener reads is translated.
 */
const KEY_BY_INTENT = {
  Focus: "focus",
  Hype: "hype",
  Chill: "chill",
  Dark: "dark",
  Zen: "zen",
  Club: "club",
  "Late Night": "lateNight",
  Warm: "warm",
  "Hip-Hop": "hipHop",
  "R&B": "rnb",
  Pop: "pop",
  Afrobeats: "afrobeats",
  Reggae: "reggae",
  Latin: "latin",
  World: "world",
  Electronic: "electronic",
  Jazz: "jazz",
  Rock: "rock",
  Ambient: "ambient",
  Classical: "classical",
} as const;

type PresetKey = (typeof KEY_BY_INTENT)[keyof typeof KEY_BY_INTENT];

/** Plain names a session may be recorded under, when they differ from the intent id. */
const INTENT_BY_NAME: Readonly<Record<string, keyof typeof KEY_BY_INTENT>> = {
  "High energy": "Hype",
  Calm: "Zen",
  "Late night": "Late Night",
  "Hip-Hop & Rap": "Hip-Hop",
  "R&B & Soul": "R&B",
  "Pop Hits": "Pop",
  "Afrobeats & Amapiano": "Afrobeats",
  "Reggae & Dancehall": "Reggae",
  "Latin & Reggaeton": "Latin",
  "World Music": "World",
  "Rock & Indie": "Rock",
  "Ambient & Lo-fi": "Ambient",
};

const has = <T extends object>(map: T, key: PropertyKey): key is keyof T => Object.hasOwn(map, key);

export type PresetText = "name" | "description" | "output" | "sentence";

/** One of a starter's texts, by its intent id; null for a starter this build does not know. */
export function presetText(intent: string, field: PresetText, t: Translator<"Dj">): string | null {
  if (!has(KEY_BY_INTENT, intent)) return null;
  const key: PresetKey = KEY_BY_INTENT[intent];
  return t(`preset.${key}.${field}` as MessageKey<"Dj">);
}

/** The label for a plain starter name as a session recorded it; any other name is shown as it is. */
export function presetNameLabel(name: string, t: Translator<"Dj">): string {
  const intent = has(INTENT_BY_NAME, name) ? INTENT_BY_NAME[name] : name;
  return presetText(intent, "name", t) ?? name;
}
