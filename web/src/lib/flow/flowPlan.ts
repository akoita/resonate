import type { FlowMode } from "./flowMode";

/**
 * Decides how one track hands over to the next. Pure: no audio, no clock.
 *
 * The blend is a plain equal-power crossfade of the two recordings as they
 * are. Nothing is generated, stretched or re-pitched. The plan only chooses
 * whether to blend and for how long, from measured tempo, key and energy, and
 * keeps the facts it used so the listener can be told why.
 */

export type FlowFacts = {
  tempoBpm: number | null;
  camelot: string | null;
  energy: number | null;
};

export const UNKNOWN_FLOW_FACTS: FlowFacts = { tempoBpm: null, camelot: null, energy: null };

export type FlowKeyRelation = "same" | "neighbor" | "clash" | "unknown";
/** `halfTime`: one tempo is about twice the other, so they share a pulse. */
export type FlowTempoRelation = "same" | "close" | "halfTime" | "apart" | "unknown";

export type FlowNoBlendReason =
  | "off"
  | "last"
  | "album"
  | "short"
  | "intro"
  | "repeat"
  | "loop"
  | "stems"
  | "unsupported";

export type FlowBlendStyle = "gentle" | "long" | "quick";

export type FlowPlan =
  | { kind: "none"; reason: FlowNoBlendReason }
  | {
      kind: "blend";
      style: FlowBlendStyle;
      /** Length of the overlap in seconds. */
      seconds: number;
      /** Whole beats of the outgoing track the overlap lasts, when its tempo is known. */
      beats: number | null;
      tempo: FlowTempoRelation;
      key: FlowKeyRelation;
      /** The outgoing track hands over by its separated parts: beat and bass first. */
      byParts: boolean;
      /** Next tempo minus current tempo, rounded, when both are known. */
      bpmDelta: number | null;
    };

/** A track shorter than this is never blended. */
export const FLOW_MIN_TRACK_SECONDS = 45;
/**
 * The overlap never takes more than this share of the outgoing track, so it
 * always starts after the 90% mark at which a play counts as heard through.
 */
export const FLOW_MAX_SHARE_OF_OUTGOING = 0.08;
/** Nor more than this share of the incoming track. */
export const FLOW_MAX_SHARE_OF_INCOMING = 0.25;
/** An overlap shorter than this is not worth the handover. */
export const FLOW_MIN_SECONDS = 2;
/** Tempos within this ratio of each other mix without a jolt. */
export const FLOW_TEMPO_TOLERANCE = 0.08;
/** Within this many BPM two tempos read as the same. */
const SAME_TEMPO_BPM = 1.5;

const WINDOWS: Record<FlowBlendStyle, { min: number; max: number; fallback: number }> = {
  quick: { min: 2, max: 3.5, fallback: 2.5 },
  gentle: { min: 4, max: 7, fallback: 5 },
  long: { min: 8, max: 13, fallback: 10 },
};
const BEAT_COUNTS = [4, 8, 16, 32, 64];

function known(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function parseCamelot(code: string | null | undefined): { number: number; letter: string } | null {
  const match = typeof code === "string" ? /^(0?[1-9]|1[0-2])([AB])$/i.exec(code.trim()) : null;
  return match ? { number: Number(match[1]), letter: match[2].toUpperCase() } : null;
}

/** How two Camelot codes relate: neighbours are a step round the wheel or the other ring. */
export function flowKeyRelation(from: string | null | undefined, to: string | null | undefined): FlowKeyRelation {
  const a = parseCamelot(from);
  const b = parseCamelot(to);
  if (!a || !b) return "unknown";
  if (a.number === b.number) return a.letter === b.letter ? "same" : "neighbor";
  const step = Math.abs(a.number - b.number);
  return a.letter === b.letter && (step === 1 || step === 11) ? "neighbor" : "clash";
}

export function flowTempoRelation(
  fromBpm: number | null | undefined,
  toBpm: number | null | undefined,
): FlowTempoRelation {
  if (!known(fromBpm) || !known(toBpm)) return "unknown";
  if (Math.abs(fromBpm - toBpm) <= SAME_TEMPO_BPM) return "same";
  const ratio = fromBpm / toBpm;
  if (Math.abs(ratio - 1) <= FLOW_TEMPO_TOLERANCE) return "close";
  if (Math.abs(ratio / 2 - 1) <= FLOW_TEMPO_TOLERANCE || Math.abs(ratio * 2 - 1) <= FLOW_TEMPO_TOLERANCE) {
    return "halfTime";
  }
  return "apart";
}

/** The overlap length for a style: a whole number of beats inside its window when the tempo is known. */
export function flowOverlap(
  style: FlowBlendStyle,
  fromBpm: number | null | undefined,
): { seconds: number; beats: number | null } {
  const window = WINDOWS[style];
  if (known(fromBpm)) {
    for (const beats of BEAT_COUNTS) {
      const seconds = (beats * 60) / fromBpm;
      if (seconds >= window.min && seconds <= window.max) return { seconds, beats };
    }
  }
  return { seconds: window.fallback, beats: null };
}

/** A handover by parts needs at least this long. */
export const FLOW_MIN_PARTS_SECONDS = 4;

export type FlowPlanInput = {
  mode: FlowMode;
  /** False when the device cannot set an element's volume (iPhones), so nothing can fade. */
  canFade: boolean;
  from: {
    id: string;
    durationSeconds: number | null;
    releaseId?: string | null;
    facts: FlowFacts;
    /** The track has separated parts a handover can play (see `flowParts`). */
    hasParts?: boolean;
  };
  /**
   * The track that plays next; `null` when the queue ends here, `"shuffled"`
   * when shuffle will pick it at the last moment.
   */
  to:
    | null
    | "shuffled"
    | { id: string; durationSeconds: number | null; releaseId?: string | null; hasArtistIntro: boolean; facts: FlowFacts };
  /** The current track is set to play again, or a passage of it is looping. */
  repeating: boolean;
  looping: boolean;
  /** The stem mixer is playing the track's parts. */
  stemsPlaying: boolean;
  /** With shuffle: some track in the queue carries an artist intro. */
  queueHasArtistIntro?: boolean;
};

export function planFlow(input: FlowPlanInput): FlowPlan {
  const none = (reason: FlowNoBlendReason): FlowPlan => ({ kind: "none", reason });
  if (input.mode === "off") return none("off");
  if (input.to === null) return none("last");
  if (input.repeating) return none("repeat");
  if (input.looping) return none("loop");
  if (input.stemsPlaying) return none("stems");
  if (!input.canFade) return none("unsupported");

  const fromDuration = input.from.durationSeconds;
  if (!known(fromDuration) || fromDuration < FLOW_MIN_TRACK_SECONDS) return none("short");

  const shuffled = input.to === "shuffled";
  const to = input.to === "shuffled" ? null : input.to;
  if (shuffled ? input.queueHasArtistIntro : to?.hasArtistIntro) return none("intro");
  if (to) {
    if (to.id === input.from.id) return none("repeat");
    // An album plays as its artist sequenced it.
    if (to.releaseId && to.releaseId === input.from.releaseId) return none("album");
    if (known(to.durationSeconds) && to.durationSeconds < FLOW_MIN_TRACK_SECONDS) return none("short");
  }

  const fromFacts = input.from.facts;
  const toFacts = to?.facts ?? UNKNOWN_FLOW_FACTS;
  const tempo = flowTempoRelation(fromFacts.tempoBpm, toFacts.tempoBpm);
  const key = flowKeyRelation(fromFacts.camelot, toFacts.camelot);

  let style: FlowBlendStyle = "gentle";
  if (input.mode === "long" || input.mode === "parts") {
    const tempoFits = tempo === "same" || tempo === "close" || tempo === "halfTime";
    if (tempo === "apart") style = "quick";
    else if (tempoFits && key !== "clash") style = "long";
  }

  const overlap = flowOverlap(style, fromFacts.tempoBpm);
  let seconds = overlap.seconds;
  let beats = overlap.beats;
  const cap = Math.min(
    fromDuration * FLOW_MAX_SHARE_OF_OUTGOING,
    to && known(to.durationSeconds) ? to.durationSeconds * FLOW_MAX_SHARE_OF_INCOMING : Infinity,
  );
  if (seconds > cap) {
    seconds = cap;
    beats = null;
  }
  if (seconds < FLOW_MIN_SECONDS) return none("short");

  return {
    kind: "blend",
    style,
    seconds,
    beats,
    tempo,
    key,
    // Too short a blend leaves no room for the parts to leave one after the other.
    byParts: input.mode === "parts" && !!input.from.hasParts && style !== "quick" && seconds >= FLOW_MIN_PARTS_SECONDS,
    bpmDelta:
      known(fromFacts.tempoBpm) && known(toFacts.tempoBpm)
        ? Math.round(toFacts.tempoBpm - fromFacts.tempoBpm)
        : null,
  };
}

/** Equal-power gains at `progress` (0..1) of a blend: the two squared always add up to 1. */
export function flowGains(progress: number): { out: number; in: number } {
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 1));
  return { out: Math.cos((p * Math.PI) / 2), in: Math.sin((p * Math.PI) / 2) };
}
