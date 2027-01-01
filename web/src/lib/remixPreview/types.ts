import type { MashupConform } from "../remixMashup";
import type { TimedStemAutomation } from "../remixAutomation";
import type { RemixFxRecipe } from "../remixFx";
import type { RemixStructureTimeline } from "../remixStructure";
import type {
  PreviewBeat,
  PreviewLoop,
  PreviewPart,
  PreviewPartState,
  PreviewPartTimeline,
  PreviewStemState,
  PreviewStretchPart,
  PreviewStretchPlan,
  StretchPrepareResult,
} from "./plan";

/** Post-limiter output level for the studio meter. */
export type PreviewLevel = {
  /** Peak absolute sample value after the limiter, linear 0..1. */
  peak: number;
  /** True while the limiter is pulling more than 1 dB of gain reduction. */
  limiting: boolean;
};

export type StemArrangementPreviewHandle = {
  update(
    stems: PreviewStemState[],
    soloStemId: string | null,
    referenceStemId?: string | null,
    /**
     * Live beat level/mute (#1902); absent = the last known beat. A beat
     * that appears or changes its audio needs a restart (new play()).
     */
    beat?: PreviewBeat | null,
    /**
     * Live AI part levels/mutes (#1901) by part id; absent = the last known.
     * Parts appearing or changing what they play need a restart.
     */
    parts?: PreviewPartState[] | null,
  ): void;
  stop(): void;
  level(): PreviewLevel;
  /**
   * Seconds on the timeline (#1879): the source timeline, or the structure's
   * output timeline when one plays (#1899). Wraps inside a loop, clamps to
   * the duration otherwise, and freezes at the last position after stop.
   */
  position(): number;
  /**
   * Longest decoded buffer among the playing stems, in seconds; the
   * structure timeline's duration when one plays (#1899).
   */
  duration(): number;
  /**
   * Live section-cell edits (#1879): re-schedule each playing stem's section
   * envelope from the current position. In loop mode the section gain is a
   * constant (see `play`), so this only recomputes it.
   */
  updateSections(stems: PreviewStemState[]): void;
  /**
   * Live effects edits (#1897): tone, echo, space and warmth update in place
   * and return "applied". A speed (or bpm) change, a Keep original pitch or
   * key change (#1898), or effects appearing on a preview started without
   * any, returns "restart": the caller restarts playback at the current
   * source position — the simplest correct option, since the source rate,
   * the stretched buffers, echo spacing and output-time envelopes all
   * depend on it.
   */
  updateEffects(
    effects: RemixFxRecipe | null,
    bpm?: number | null,
  ): "applied" | "restart";
  /**
   * Tempo/key still pending (#1898): the recipe needs a time-stretch but
   * some audible stem had no stretched buffer ready when this started, so
   * everything plays the varispeed fallback (right timing, no key shift).
   * The caller restarts once `prepareStretch` is done.
   */
  stretchPending(): boolean;
};

export type StemPreviewEngine = {
  /**
   * Start every stem in sync. `offsetSec` starts mid-timeline (seek);
   * `loop` cycles one span. Loops are single sections (#1879): while looping,
   * each stem's section gain is held constant at whether the stem is active
   * at the loop midpoint instead of following the envelope, and `onEnded`
   * never fires.
   */
  play(input: {
    stems: PreviewStemState[];
    soloStemId: string | null;
    referenceStemId?: string | null;
    onEnded?: () => void;
    offsetSec?: number;
    loop?: PreviewLoop | null;
    /**
     * Effects recipe `remix-fx/v2` (#1897, #1898); null/absent keeps the plain
     * graph (source → gain → section gain → limiter), with no extra nodes.
     * A recipe with a time-stretch stage (`remixFxStretchPlan`) plays the
     * stems' stretched buffers (see `prepareStretch`) at the varispeed rate
     * when every audible stem has one ready — source offsets, loop ranges
     * and block spans move to stretched time (÷ tempo), while the timeline
     * and everything scheduled on it (position, gates, echo, fades) is
     * unchanged. A muted stem without one is left out. Otherwise it plays
     * the varispeed path at `speed` without the key shift and the handle
     * reports `stretchPending()`.
     */
    effects?: RemixFxRecipe | null;
    /** Bar-grid tempo for tempo-synced echo; null = the 0.375 s fallback. */
    bpm?: number | null;
    /**
     * Structure timeline `remix-structure/v1`/v2 (#1899, #1908 build-ups). Null/absent (or an
     * identity timeline) keeps the plain single-source-per-stem graph.
     * Otherwise `offsetSec`, `loop`, `position()`, `duration()` and the
     * stems' `activeIntervals` (from `gateIntervalsForBlocks`) are all in
     * TIMELINE time; each stem plays one buffer source per block, with
     * 10 ms join-fade gains only where flagged, and a master fade gain
     * (after the reverb return, before master tone) carries the user fades.
     * A loop must lie within a single block: it is clamped to the block
     * containing its start and cycles that block's source range; master
     * fades are held at 1 while looping.
     */
    timeline?: RemixStructureTimeline | null;
    /**
     * Beat `remix-beat/v1` (#1902). Null/absent keeps the graph unchanged.
     * Otherwise ONE extra buffer source plays the beat track (built by
     * `beatBuffer`) from the timeline offset at `speed` → a beat gain
     * (level, mute, solo via `REMIX_BEAT_LANE_ID`; silent while a
     * reference plays) → the master (fade) chain; with effects, into the
     * master bus plus a reverb send of 0.7 × master space. It loops with
     * the timeline loop. With keepPitch (#1898) the track is synthesized in
     * output time and plays at rate 1 (see `beatPlayback`).
     */
    beat?: PreviewBeat | null;
    /**
     * AI parts `remix-parts/v1` (#1901) with their decoded takes, placed on
     * `partTimeline` (bar grid + timeline blocks) exactly like the render
     * (`partPlacementSpans`). Null/absent (or no timeline) keeps the graph
     * unchanged. Per span, one looping buffer source starts at the span's
     * context time from loop phase 0 (mid-loop when play starts inside it)
     * and stops at its end, with the 10 ms fade-out gain where flagged →
     * a part gain (level, mute, solo via `partLaneId`; silent while a
     * reference plays) → the master (fade) chain; with effects, into the
     * master bus plus a 0.7 × master space reverb send. A timeline loop
     * cycles the part's audio over that loop. Tempo/key: parts play their
     * stretched buffers (per-item plan: drums tempo only) in the stretched
     * path and count toward its readiness like stems.
     */
    parts?: PreviewPart[] | null;
    partTimeline?: PreviewPartTimeline | null;
    /**
     * Automation lanes (#2541) by stem id, in TIMELINE time
     * (`previewAutomation`). Null/absent keeps the graph unchanged.
     * Otherwise each stem with lanes gets a level gain → low-pass →
     * high-pass after its Pro stage and before its section gain, like the
     * render, scheduled from the offset in output time (timeline ÷ speed).
     * The lanes run on the context clock, so a loop with automation must be
     * cycled by restarting play (the transport does that).
     */
    automation?: Record<string, TimedStemAutomation> | null;
  }): Promise<StemArrangementPreviewHandle>;
  /**
   * Time-stretch the stems for a plan (#1898) in the worker pool, ahead of
   * play. Keeps ONLY the current plan's stretched buffers: a new plan (or
   * null) cancels the previous plan's jobs and drops its buffers. Idempotent
   * for the same plan: stems already stretched or in flight are not redone.
   * Decodes stems as needed (a stem that can't be decoded is skipped, as in
   * preload). `onProgress` gets the share done across these stems (0..1).
   * Resolves "cancelled" when superseded by another plan or disposed, and
   * "failed" when a stretch failed (a later call retries it).
   */
  prepareStretch(
    plan: PreviewStretchPlan | null,
    stemIds: string[],
    onProgress?: (fraction: number) => void,
    /**
     * AI part takes (#1901) stretched alongside, each with its own plan
     * (`partStretchPlan`: drums tempo only; an identity plan needs nothing).
     */
    parts?: PreviewStretchPart[],
  ): Promise<StretchPrepareResult>;
  /**
   * Mashups (#2559): the conform of each second-source stem, by stem id
   * (absent = played as it is). A conformed stem's buffer is B's audio
   * stretched by its tempo ratio and key, shifted onto A's bar and cut at
   * A's end, so everything else (master stretch, structure, gates) treats
   * it like an A stem. Changing a stem's conform drops its buffers; the
   * next play or prepare conforms it again.
   */
  setConforms(conforms: Record<string, MashupConform>): void;
  /**
   * Whether every stem in `stemIds` (and every part take in `parts`) has its
   * stretched buffer for `plan`.
   */
  stretchReady(
    plan: PreviewStretchPlan | null,
    stemIds: string[],
    parts?: Array<Pick<PreviewStretchPart, "takeId" | "role">>,
  ): boolean;
  /**
   * A part take (#1901) decoded on the engine's context, created lazily and
   * never resumed here: `load` fetches the bytes on a miss. The last
   * {@link PREVIEW_PART_TAKE_CACHE_SIZE} takes stay cached (LRU); a failed
   * load is not cached. Rejects once disposed.
   */
  partTakeBuffer(
    takeId: string,
    load: () => Promise<ArrayBuffer>,
  ): Promise<AudioBuffer>;
  /**
   * The beat track (#1902) as a mono AudioBuffer at the context's sample
   * rate, rendered with `renderBeatInto` and memoized by
   * `beatRenderKey` (the last one only). Creates the context without
   * resuming it. Null once disposed or without WebAudio.
   */
  beatBuffer(beat: PreviewBeat): AudioBuffer | null;
  /**
   * Fetch and decode stems into the cache ahead of play (#1879), e.g. for
   * waveforms. Creates the AudioContext without resuming it (a suspended
   * context can decode). Calls `onStemLoaded` per decoded stem, including
   * already-cached ones; per-stem failures are swallowed. Never rejects.
   */
  preload(
    stemIds: string[],
    onStemLoaded?: (stemId: string, buffer: AudioBuffer) => void,
  ): Promise<void>;
  /**
   * Longest decoded buffer in the cache (optionally only among `stemIds`),
   * or null while nothing has decoded yet.
   */
  bufferDuration(stemIds?: string[]): number | null;
  /**
   * Decode arbitrary audio (e.g. a draft, for its waveform — #1879) on the
   * engine's context, created lazily and never resumed here. Bypasses the
   * stem cache. Rejects once disposed.
   */
  decode(data: ArrayBuffer): Promise<AudioBuffer>;
  /**
   * Listening volume (#1910): the linear gain (clamped to 0..1) of the
   * final output stage — after the limiter and the meter's analyser, right
   * before the destination — so the meter still shows the mix level. Applies
   * live to a running preview and to every later play; never restarts.
   * Remembered before the context exists.
   */
  setOutputVolume(gain: number): void;
  dispose(): void;
};
