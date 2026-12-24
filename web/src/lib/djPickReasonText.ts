import type { MessageKey, Translator } from "../i18n/translator";

/**
 * Why the DJ picked a track, in the listener's language (#838).
 *
 * The server explains a pick with a sentence from a bounded English vocabulary
 * and, in history, with a reason code. Both map to the same messages here. A
 * sentence this build does not know is shown as the server wrote it.
 */
const KEY_BY_SENTENCE = {
  "Selected vibe match": "reason.tasteMatch",
  "Nearby vibe match": "reason.nearbyTaste",
  "Boosted by learned taste": "reason.learnedTaste",
  "Lightly boosted by learned taste": "reason.learnedTasteLight",
  "You asked for more of this": "reason.declaredTaste",
  "Sounds close to your taste": "reason.similarSound",
  "Close to what you asked for": "reason.similarToRequest",
  "Fits this session intent": "reason.sessionFit",
  "Learned listening pattern fit": "reason.listeningPattern",
  "Fresh pick based on replay and skip patterns": "reason.freshPick",
  "Strong save or purchase signal": "reason.librarySignal",
  "Popular with listeners in your scene": "reason.scene",
  "Discovery pick: new verified artist close to your taste": "reason.discoveryPick",
  "Discovery pick: verified artist you haven't played yet": "reason.discoveryUnplayed",
  "New from an artist you discovered": "reason.newFromDiscovered",
  "Among the calmest tracks in the catalog": "reason.calmest",
  "Closest in energy to what you asked for": "reason.closestEnergy",
  "Among the most energetic tracks in the catalog": "reason.mostEnergetic",
  "Less like the tracks you skipped": "reason.steeredAway",
  "More like what you saved": "reason.steeredToward",
  "Fits your current mix request.": "reason.mixRequest",
} as const satisfies Record<string, MessageKey<"Dj">>;

const KEY_BY_CODE = {
  taste_match: "reason.tasteMatch",
  nearby_taste: "reason.nearbyTaste",
  learned_taste: "reason.learnedTaste",
  similar_sound: "reason.similarSound",
  session_fit: "reason.sessionFit",
  listening_pattern: "reason.listeningPattern",
  fresh_pick: "reason.freshPick",
  library_signal: "reason.librarySignal",
  scene: "reason.scene",
  discovery_pick: "reason.discoveryPick",
  new_from_discovered_artist: "reason.newFromDiscovered",
} as const satisfies Record<string, MessageKey<"Dj">>;

const has = <T extends object>(map: T, key: PropertyKey): key is keyof T => Object.hasOwn(map, key);

/** One of the server's explanation sentences, worded for the listener. */
export function pickReasonText(sentence: string, t: Translator<"Dj">): string {
  const line = sentence.trim();
  if (has(KEY_BY_SENTENCE, line)) return t(KEY_BY_SENTENCE[line]);
  const energy = /^(low|medium|high) energy match$/i.exec(line);
  if (energy) return t("reason.energy", { energy: energy[1].toLowerCase() });
  const tempo = /^(under |over )?(\d{1,3}(?:\u2013\d{1,3})?) BPM match$/.exec(line);
  if (tempo?.[1] === "under ") return t("reason.tempoUnder", { max: tempo[2] });
  if (tempo?.[1] === "over ") return t("reason.tempoOver", { min: tempo[2] });
  if (tempo) return t("reason.tempo", { range: tempo[2] });
  const cohort = /^From your (.+) cohort$/.exec(line);
  if (cohort) return t("reason.cohort", { cohort: cohort[1] });
  const trending = /^Trending in (.+) this week$/.exec(line);
  if (trending) return t("reason.trending", { family: trending[1] });
  return line;
}

/** A reason code from history; null when it says nothing a listener can use. */
export function pickReasonCodeText(code: string | null | undefined, t: Translator<"Dj">): string | null {
  return code && has(KEY_BY_CODE, code) ? t(KEY_BY_CODE[code]) : null;
}
