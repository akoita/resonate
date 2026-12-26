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
    el.volume = clampLevel(level * flowGains(progress).out);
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
