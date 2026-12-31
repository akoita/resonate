import { flowGains } from "./flowPlan";

/**
 * The end of the outgoing track during a blend.
 *
 * The player has one audio element, which every part of the app follows. To
 * let two tracks overlap, a second element takes over the last seconds of the
 * outgoing track ("the tail") while the player's own element moves on to the
 * next track and fades in.
 *
 * Life of a tail:
 * 1. `armed`: a few seconds before the blend it loads the same audio, silent,
 *    and runs alongside the player, nudging its speed until the two are at the
 *    same position.
 * 2. `fading`: at the handover it becomes audible at the player's level, in
 *    place of the player's element, and fades out as it plays to its end.
 * 3. `done`: it has ended or was stopped, and holds no audio.
 *
 * If the tail cannot load or start in time, it reports not ready and the
 * player simply lets the track end as it always did.
 */

export type FlowTailPhase = "armed" | "fading" | "done";

/** The parts of an audio element the tail uses; lets tests pass a stand-in. */
export type FlowAudio = Pick<
  HTMLAudioElement,
  | "src"
  | "currentTime"
  | "duration"
  | "volume"
  | "muted"
  | "paused"
  | "ended"
  | "readyState"
  | "error"
  | "playbackRate"
  | "preload"
  | "play"
  | "pause"
  | "load"
  | "removeAttribute"
  | "addEventListener"
  | "removeEventListener"
>;

/** Positions closer than this are heard as one. */
export const FLOW_TAIL_ALIGNED_SECONDS = 0.06;
/** Beyond this the tail jumps to the player's position instead of drifting to it. */
const RESEEK_SECONDS = 1;
/** Seconds over which a drift is closed; a larger value is gentler. */
const DRIFT_CLOSE_SECONDS = 0.5;
const MAX_RATE_NUDGE = 0.1;
/** `HAVE_FUTURE_DATA`: enough is buffered to keep playing. */
const READY_STATE_PLAYABLE = 3;
/** The shortest fade-out, when the handover comes very late. */
const MIN_FADE_SECONDS = 0.5;

export class FlowTail {
  phase: FlowTailPhase = "armed";
  private failed = false;
  private fadeFrom = 0;
  private fadeSeconds = MIN_FADE_SECONDS;
  private readonly onMetadata: () => void;

  constructor(
    private readonly el: FlowAudio,
    main: Pick<FlowAudio, "src" | "currentTime">,
    private readonly onTick: () => void,
    /** The level over the fade, from 1 to 0, at `progress` 0..1. Equal power when not given. */
    private readonly curve: (progress: number) => number = (progress) => flowGains(progress).out,
  ) {
    el.preload = "auto";
    el.muted = true;
    el.volume = 0;
    this.onMetadata = () => {
      if (this.phase !== "armed") return;
      el.currentTime = main.currentTime;
      void Promise.resolve(el.play()).catch(() => {
        this.failed = true;
      });
    };
    el.addEventListener("loadedmetadata", this.onMetadata);
    el.addEventListener("timeupdate", this.onTick);
    el.addEventListener("ended", this.onTick);
    el.addEventListener("error", this.onTick);
    el.src = main.src;
    el.load();
  }

  private drift(main: Pick<FlowAudio, "currentTime">): number {
    return this.el.currentTime - main.currentTime;
  }

  private get playing(): boolean {
    return !this.failed && !this.el.error && !this.el.paused && this.el.readyState >= READY_STATE_PLAYABLE;
  }

  /** While armed: keep the silent tail at the player's position. */
  follow(main: Pick<FlowAudio, "currentTime">): void {
    if (this.phase !== "armed" || !this.playing) return;
    const drift = this.drift(main);
    if (Math.abs(drift) > RESEEK_SECONDS) {
      this.el.currentTime = main.currentTime;
      this.el.playbackRate = 1;
      return;
    }
    const nudge = Math.max(-MAX_RATE_NUDGE, Math.min(MAX_RATE_NUDGE, -drift / DRIFT_CLOSE_SECONDS));
    this.el.playbackRate = 1 + nudge;
  }

  /** True when the tail can take over without an audible jump. */
  ready(main: Pick<FlowAudio, "currentTime">): boolean {
    return this.phase === "armed" && this.playing && Math.abs(this.drift(main)) <= FLOW_TAIL_ALIGNED_SECONDS;
  }

  /**
   * Just before the handover: stop being muted, still at no level. Some
   * browsers pause audio that turns audible without a tap; returns false then,
   * and the caller lets the track end by itself.
   */
  unmute(): boolean {
    if (this.phase !== "armed") return false;
    this.el.volume = 0;
    this.el.muted = false;
    return this.playing;
  }

  /** The handover: audible at `level`, fading out over what is left of the track. */
  takeOver(level: number): void {
    if (this.phase !== "armed") return;
    const el = this.el;
    el.playbackRate = 1;
    this.fadeFrom = el.currentTime;
    const left = Number.isFinite(el.duration) ? el.duration - el.currentTime : MIN_FADE_SECONDS;
    this.fadeSeconds = Math.max(MIN_FADE_SECONDS, left);
    this.phase = "fading";
    el.volume = clampLevel(level);
    el.muted = false;
  }

  /** While fading: set the tail's level. Returns false once it has finished. */
  fade(level: number): boolean {
    if (this.phase !== "fading") return false;
    const el = this.el;
    const progress = (el.currentTime - this.fadeFrom) / this.fadeSeconds;
    if (this.failed || el.error || el.ended || el.paused || progress >= 1) {
      this.stop();
      return false;
    }
    el.volume = clampLevel(level * this.curve(progress));
    return true;
  }

  /** Silence the tail and let go of its audio. Safe to call twice. */
  stop(): void {
    if (this.phase === "done") return;
    this.phase = "done";
    const el = this.el;
    el.removeEventListener("loadedmetadata", this.onMetadata);
    el.removeEventListener("timeupdate", this.onTick);
    el.removeEventListener("ended", this.onTick);
    el.removeEventListener("error", this.onTick);
    el.pause();
    el.removeAttribute("src");
    el.load();
  }
}

/** What the player needs from whatever carries the outgoing track through a blend. */
export type FlowHandover = Pick<FlowTail, "phase" | "follow" | "ready" | "unmute" | "takeOver" | "fade" | "stop">;

/** One separated part of a track: its kind (drums, bass, vocals, ...) and where its audio is. */
export type FlowPart = { type: string; src: string };

/** The parts that carry the beat. In a handover by parts they leave first. */
const RHYTHM_PARTS = new Set(["drums", "bass"]);
/** The share of the blend after which the outgoing beat and bass are gone. */
export const FLOW_RHYTHM_OUT_SHARE = 0.4;
/** A handover by parts plays at most this many parts at once. */
export const FLOW_MAX_PARTS = 6;

export function isRhythmPart(type: string): boolean {
  return RHYTHM_PARTS.has(type.toLowerCase());
}

/** The level of one outgoing part at `progress` of a handover by parts. */
export function flowPartGain(type: string, progress: number): number {
  return isRhythmPart(type)
    ? flowGains(progress / FLOW_RHYTHM_OUT_SHARE).out
    : flowGains(progress).out;
}

/**
 * The parts of a track a handover can use, or null when it should be a plain
 * blend: it takes at least one part that carries the beat and one that does
 * not, all of them playable as they are.
 */
export function flowParts(
  stems: ReadonlyArray<{ type: string; uri: string; isEncrypted?: boolean }> | null | undefined,
): FlowPart[] | null {
  const parts: FlowPart[] = [];
  const seen = new Set<string>();
  for (const stem of stems ?? []) {
    const type = stem.type.toLowerCase();
    if (type === "original" || type === "master" || seen.has(type)) continue;
    // A locked part cannot be played without the listener's key: plain blend.
    if (stem.isEncrypted || !stem.uri) return null;
    seen.add(type);
    parts.push({ type, src: stem.uri });
  }
  if (parts.length < 2 || parts.length > FLOW_MAX_PARTS) return null;
  if (!parts.some((part) => isRhythmPart(part.type))) return null;
  if (parts.every((part) => isRhythmPart(part.type))) return null;
  return parts;
}

/**
 * A handover by parts: the outgoing track is carried by its separated parts
 * instead of its full mix. Its beat and bass leave first, so the two rhythm
 * sections never fight; its voice and melody ride over the incoming track to
 * the end. Every part is the artist's own recording, unchanged.
 */
export class FlowPartsTail implements FlowHandover {
  private readonly tails: FlowTail[];

  constructor(
    parts: readonly FlowPart[],
    main: Pick<FlowAudio, "currentTime">,
    makeAudio: () => FlowAudio,
    onTick: () => void,
  ) {
    this.tails = parts.map(
      (part) =>
        new FlowTail(
          makeAudio(),
          { src: part.src, get currentTime() { return main.currentTime; } },
          onTick,
          (progress) => flowPartGain(part.type, progress),
        ),
    );
  }

  get phase(): FlowTailPhase {
    if (this.tails.some((tail) => tail.phase === "fading")) return "fading";
    return this.tails.some((tail) => tail.phase === "armed") ? "armed" : "done";
  }

  follow(main: Pick<FlowAudio, "currentTime">): void {
    for (const tail of this.tails) tail.follow(main);
  }

  /** Every part is lined up; one late part and the handover is a plain blend instead. */
  ready(main: Pick<FlowAudio, "currentTime">): boolean {
    return this.tails.length > 0 && this.tails.every((tail) => tail.ready(main));
  }

  unmute(): boolean {
    // Not short-circuited: each part is unmuted, then all are checked.
    return this.tails.map((tail) => tail.unmute()).every(Boolean);
  }

  takeOver(level: number): void {
    for (const tail of this.tails) tail.takeOver(level);
  }

  fade(level: number): boolean {
    return this.tails.map((tail) => tail.fade(level)).some(Boolean);
  }

  stop(): void {
    for (const tail of this.tails) tail.stop();
  }
}

function clampLevel(level: number): number {
  return Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0;
}

/**
 * An audio element of the flow's own, never attached to the page. Made through
 * the document so the player's single `Audio` stays the only one constructed.
 */
export function createFlowAudio(): HTMLAudioElement {
  return document.createElement("audio");
}

let fadeSupport: boolean | null = null;

/**
 * Whether this device lets a page set an audio element's volume. iPhones and
 * iPads do not, so two overlapping tracks would both play at full level there
 * and no blend is attempted.
 */
export function canFadeAudio(): boolean {
  if (fadeSupport !== null) return fadeSupport;
  if (typeof document === "undefined") return false;
  try {
    const probe = createFlowAudio();
    probe.volume = 0.5;
    fadeSupport = probe.volume === 0.5;
  } catch {
    fadeSupport = false;
  }
  return fadeSupport;
}
