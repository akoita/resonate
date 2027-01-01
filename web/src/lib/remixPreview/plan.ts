import { remixFxMaster, remixFxPitch, type RemixFxRecipe } from "../remixFx";
import type { RemixBeatGrid, RemixBeatRecipe, RemixBeatSegment } from "../remixBeat";
import { REMIX_PART_SPAN_FADE_SECONDS, type RemixPartSpan } from "../remixParts";
import {
  buildUpCutoffHzAt,
  buildUpGainAt,
  masterFadeValueAt,
  REMIX_BUILDUP_START_HZ,
  REMIX_STRUCTURE_JOIN_FADE_SECONDS,
  type RemixBuildUpRamp,
  type RemixMasterFadeRamp,
  type RemixStructureSegment,
} from "../remixStructure";

export type RemixDraftOutputMetadata = {
  outputUri: string | null;
  mimeType?: string | null;
  synthIdPresent?: boolean | null;
  seed?: number | null;
  sampleRate?: number | null;
};

export type RemixGenerationMetadata = {
  output?: RemixDraftOutputMetadata | null;
};

export type PreviewStemState = {
  stemId: string;
  gainDb: number | null;
  muted: boolean;
  /**
   * Section-grid play spans (#1314): undefined/null = whole stem plays;
   * [] = every section off (silent); otherwise the preview schedules a gain
   * envelope over these spans, mirroring the server render's gating.
   */
  activeIntervals?: Array<{ startSec: number; endSec: number }> | null;
};

/**
 * The beat (#1902) as the preview plays it: the recipe rendered over the
 * timeline's blocks (timeline time, so never structure-scheduled). A muted
 * recipe (`recipe.muted`) stays in the graph at gain 0, like a muted stem.
 */
export type PreviewBeat = {
  recipe: RemixBeatRecipe;
  grid: RemixBeatGrid;
  segments: RemixBeatSegment[];
};

/**
 * One AI part (#1901) as the preview plays it: a decoded take (the loop,
 * exactly `bars` bars at the song's tempo, decoded on the engine context
 * with `partTakeBuffer`) placed on the timeline blocks it is on, like the
 * render. Level and mute apply live through `update`.
 */
export type PreviewPart = {
  partId: string;
  role: string;
  takeId: string;
  buffer: AudioBuffer;
  /** Take length in bars: the loop length the placement reads (shared with the render). */
  bars: number;
  gainDb: number;
  muted: boolean;
  /** Per-timeline-block on/off; null = on everywhere. */
  blocks: boolean[] | null;
};

/** Live level/mute of a playing part (#1901), by part id. */
export type PreviewPartState = Pick<PreviewPart, "partId" | "gainDb" | "muted">;

/** The bar grid + timeline blocks the parts are placed on (#1901). */
export type PreviewPartTimeline = {
  grid: RemixBeatGrid;
  segments: RemixBeatSegment[];
};

/** A part take to time-stretch ahead of play (#1898, #1901). */
export type PreviewStretchPart = {
  takeId: string;
  role: string;
  buffer: AudioBuffer;
};

/** Store id of a part take in the stretched-buffer store (#1901). */
export function partStretchItemId(takeId: string): string {
  return `part:${takeId}`;
}

/**
 * One scheduled part source (#1901) for a span: it starts at `whenSec`
 * (context time) at `phaseSec` into the loop (buffer time; 0 unless play
 * starts inside the span), loops the whole buffer and stops at `stopSec`.
 * `fade` is the 10 ms fade-out (context times) where the span cuts the loop.
 */
export type PartSourcePlan = {
  span: RemixPartSpan;
  whenSec: number;
  phaseSec: number;
  stopSec: number;
  fade: { startSec: number; endSec: number } | null;
};

/**
 * Part span sources for a play (#1901): timeline position T plays at
 * `startAt + (T − offset)/speed`; spans already over at the offset are
 * skipped, one under way starts mid-loop (the loop phase in buffer time is
 * the time into the span ÷ `tempo` modulo the loop's buffer length). The
 * fade-out is 10 ms of TIMELINE time, like the render's part track.
 */
export function planPartSources(
  spans: RemixPartSpan[],
  input: {
    startAt: number;
    offsetSec: number;
    speed: number;
    /** Stretch tempo of the buffer (1 = timeline time). */
    tempo: number;
    /** The loop's length in buffer time (the buffer's duration). */
    loopBufferSec: number;
  },
): PartSourcePlan[] {
  const { startAt, offsetSec, speed, tempo, loopBufferSec } = input;
  const toContext = (sec: number) => startAt + (sec - offsetSec) / speed;
  const plans: PartSourcePlan[] = [];
  for (const span of spans) {
    if (span.outEndSec <= offsetSec) continue;
    const into = Math.max(0, offsetSec - span.outStartSec);
    const phase = loopBufferSec > 0 ? (into / tempo) % loopBufferSec : 0;
    const fadeStart = Math.max(
      span.outEndSec - REMIX_PART_SPAN_FADE_SECONDS,
      span.outStartSec,
      offsetSec,
    );
    plans.push({
      span,
      whenSec: startAt + Math.max(0, span.outStartSec - offsetSec) / speed,
      phaseSec: phase,
      stopSec: toContext(span.outEndSec),
      fade: span.fadeOut
        ? { startSec: toContext(fadeStart), endSec: toContext(span.outEndSec) }
        : null,
    });
  }
  return plans;
}

/**
 * A part's audio over one timeline loop (#1901), for looped playback: the
 * loop range [startSec, endSec) of the part's track, in BUFFER time (÷
 * `tempo`), as channel data one looping source can cycle. Frames follow the
 * render's rules — the loop restarts at phase 0 at each span start and a
 * cut span fades out over its last 10 ms (÷ tempo). Memory: one timeline
 * loop (a loop lies within one block). Null when no span overlaps it.
 */
export function partLoopChannels(
  source: Float32Array[],
  sampleRate: number,
  spans: RemixPartSpan[],
  loop: PreviewLoop,
  tempo: number,
): Float32Array[] | null {
  const loopFrames = source[0]?.length ?? 0;
  if (loopFrames === 0) return null;
  const frame = (sec: number) => Math.round((sec / tempo) * sampleRate);
  const a0 = frame(loop.startSec);
  const a1 = frame(loop.endSec);
  if (a1 <= a0) return null;
  const overlapping = spans.filter(
    (span) => frame(span.outStartSec) < a1 && frame(span.outEndSec) > a0,
  );
  if (overlapping.length === 0) return null;
  const out = source.map(() => new Float32Array(a1 - a0));
  const fadeLength = frame(REMIX_PART_SPAN_FADE_SECONDS);
  for (const span of overlapping) {
    const s0 = frame(span.outStartSec);
    const s1 = frame(span.outEndSec);
    const fadeFrames = span.fadeOut ? Math.min(fadeLength, s1 - s0) : 0;
    for (let f = Math.max(s0, a0); f < Math.min(s1, a1); f += 1) {
      const phase = (f - s0) % loopFrames;
      const gain = fadeFrames > 0 && f >= s1 - fadeFrames ? (s1 - f) / fadeFrames : 1;
      source.forEach((channel, c) => {
        out[c][f - a0] = channel[phase] * gain;
      });
    }
  }
  return out;
}

/** Take buffers kept decoded by the engine (#1901), least recently used out. */
export const PREVIEW_PART_TAKE_CACHE_SIZE = 8;

/** Matches the server render's section edge fade (SECTION_FADE_SECONDS). */
export const PREVIEW_SECTION_FADE_SECONDS = 0.05;

type SchedulableParam = {
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
};

/** A param whose pending automation can be replaced mid-playback (#1879). */
type ReschedulableParam = SchedulableParam & {
  cancelScheduledValues(time: number): unknown;
};

type SectionInterval = { startSec: number; endSec: number };

type EnvelopeEvent = {
  kind: "set" | "ramp";
  value: number;
  /** Seconds on the stem timeline (0 = start of the source). */
  atSec: number;
};

/**
 * The section envelope as timeline events (after the initial value at 0):
 * a trapezoid per span with the render's edge fades. Shared by the from-zero
 * and from-offset schedulers so both produce the same shape.
 */
function sectionEnvelopeEvents(
  intervals: SectionInterval[],
  fadeSeconds: number,
): EnvelopeEvent[] {
  const fade = Math.max(fadeSeconds, 0.001);
  const events: EnvelopeEvent[] = [];
  for (const interval of intervals) {
    if (interval.startSec > 0) {
      events.push({ kind: "set", value: 0, atSec: interval.startSec });
      events.push({ kind: "ramp", value: 1, atSec: interval.startSec + fade });
    }
    const fadeOutStart = Math.max(
      interval.endSec - fade,
      interval.startSec > 0 ? interval.startSec + fade : 0,
    );
    events.push({ kind: "set", value: 1, atSec: fadeOutStart });
    events.push({ kind: "ramp", value: 0, atSec: interval.endSec });
  }
  return events;
}

function applyEnvelopeEvent(
  param: SchedulableParam,
  event: EnvelopeEvent,
  timelineZero: number,
): void {
  if (event.kind === "set") {
    param.setValueAtTime(event.value, timelineZero + event.atSec);
  } else {
    param.linearRampToValueAtTime(event.value, timelineZero + event.atSec);
  }
}

/**
 * Section gain at one timeline position, ignoring the edge fades: 1 inside
 * an active span, 0 outside; null/undefined intervals = whole stem (1),
 * [] = every section off (0).
 */
export function sectionGainAt(
  intervals: SectionInterval[] | null | undefined,
  atSec: number,
): number {
  if (intervals === null || intervals === undefined) return 1;
  return intervals.some(
    (interval) => interval.startSec <= atSec && atSec < interval.endSec,
  )
    ? 1
    : 0;
}

/**
 * Schedule the section envelope on a dedicated gain param, relative to the
 * preview's start time. Pure over an AudioParam-like interface so it is
 * testable without a real AudioContext. Live mute/solo/gain stay on the
 * separate manual gain node and never fight this automation.
 */
export function scheduleSectionEnvelope(
  param: SchedulableParam,
  intervals: SectionInterval[] | null | undefined,
  startAt: number,
  fadeSeconds: number = PREVIEW_SECTION_FADE_SECONDS,
): void {
  if (intervals === null || intervals === undefined) {
    param.setValueAtTime(1, startAt);
    return;
  }
  if (intervals.length === 0) {
    param.setValueAtTime(0, startAt);
    return;
  }
  param.setValueAtTime(intervals[0].startSec <= 0 ? 1 : 0, startAt);
  for (const event of sectionEnvelopeEvents(intervals, fadeSeconds)) {
    applyEnvelopeEvent(param, event, startAt);
  }
}

/**
 * (Re)schedule the section envelope from a timeline position (#1879): used
 * when playback starts at a seek offset and when cells are edited while the
 * preview runs. Drops pending automation from `now`, pins the value the
 * envelope has at `fromSec` (fades ignored — a mid-fade restart snaps to the
 * span's level), then schedules only the boundaries later than `fromSec`,
 * in context time `timelineZero + t` (`timelineZero` = context time of the
 * stem's timeline 0).
 */
export function scheduleSectionEnvelopeFrom(
  param: ReschedulableParam,
  intervals: SectionInterval[] | null | undefined,
  timelineZero: number,
  fromSec: number,
  now: number,
  fadeSeconds: number = PREVIEW_SECTION_FADE_SECONDS,
): void {
  param.cancelScheduledValues(now);
  param.setValueAtTime(sectionGainAt(intervals, fromSec), now);
  if (!intervals || intervals.length === 0) return;
  for (const event of sectionEnvelopeEvents(intervals, fadeSeconds)) {
    if (event.atSec > fromSec) applyEnvelopeEvent(param, event, timelineZero);
  }
}

/**
 * Section spans in OUTPUT time for a varispeed factor (#1897): a source
 * position t plays at t/speed after the source's timeline zero, so the
 * render and the preview both gate at intervals ÷ speed (edge fades stay a
 * fixed output-time length). null/undefined pass through unchanged.
 */
export function outputTimeIntervals(
  intervals: SectionInterval[] | null | undefined,
  speed: number,
): SectionInterval[] | null | undefined {
  if (!intervals || speed === 1) return intervals;
  return intervals.map((interval) => ({
    startSec: interval.startSec / speed,
    endSec: interval.endSec / speed,
  }));
}

/**
 * Source-timeline position while playing at `speed` (#1897): the source
 * advances `speed` seconds per context second from `offsetSec` at
 * `startAt` (before the scheduled start it sits on the offset).
 */
export function sourcePositionAt(input: {
  offsetSec: number;
  startAt: number;
  now: number;
  speed: number;
}): number {
  return input.offsetSec + Math.max(0, input.now - input.startAt) * input.speed;
}

/** A looped span on the stem timeline, in seconds. */
export type PreviewLoop = { startSec: number; endSec: number };

/**
 * Where playback enters a loop (#1879): the requested offset when it lies
 * inside the loop, otherwise the loop start.
 */
export function loopEntryOffset(offsetSec: number, loop: PreviewLoop): number {
  return offsetSec >= loop.startSec && offsetSec < loop.endSec
    ? offsetSec
    : loop.startSec;
}

/**
 * Fold a linear play position back into the loop once it passes the loop
 * end (the source keeps cycling [start, end) after entering it).
 */
export function wrapLoopPosition(positionSec: number, loop: PreviewLoop): number {
  const length = loop.endSec - loop.startSec;
  if (length <= 0 || positionSec < loop.endSec) return positionSec;
  return loop.startSec + ((positionSec - loop.startSec) % length);
}

/**
 * A block loop under a structure (#1899): the timeline loop clamped to the
 * block that contains its start, and the matching SOURCE range the looping
 * buffer source cycles. Null when the loop is shorter than `minSeconds`
 * after clamping or starts outside every block.
 */
export function blockLoopSource(
  segments: RemixStructureSegment[],
  loop: PreviewLoop,
  minSeconds = 0.05,
): {
  segment: RemixStructureSegment;
  loop: PreviewLoop;
  srcLoopStartSec: number;
  srcLoopEndSec: number;
} | null {
  const startSec = Math.max(loop.startSec, 0);
  const segment = segments.find(
    (candidate) =>
      candidate.outStartSec <= startSec + 1e-9 && startSec < candidate.outEndSec,
  );
  if (!segment) return null;
  const endSec = Math.min(loop.endSec, segment.outEndSec);
  if (endSec - startSec < minSeconds) return null;
  return {
    segment,
    loop: { startSec, endSec },
    srcLoopStartSec: segment.srcStartSec + (startSec - segment.outStartSec),
    srcLoopEndSec: segment.srcStartSec + (endSec - segment.outStartSec),
  };
}

/**
 * One scheduled block source (#1899): `start(whenSec, offsetSec,
 * durationSec)` in context time with source offsets/durations in buffer
 * time. Timeline position T plays at `startAt + (T − offset)/speed`; a block
 * already under way at the offset starts mid-block.
 */
export type BlockSourcePlan = {
  segment: RemixStructureSegment;
  whenSec: number;
  offsetSec: number;
  durationSec: number;
  /** Apply the 10 ms join fade-in (the block starts from its beginning). */
  fadeIn: boolean;
  fadeOut: boolean;
};

export function planBlockSources(
  segments: RemixStructureSegment[],
  input: { startAt: number; offsetSec: number; speed: number },
): BlockSourcePlan[] {
  const { startAt, offsetSec, speed } = input;
  const plans: BlockSourcePlan[] = [];
  segments.forEach((segment, index) => {
    const isLast = index === segments.length - 1;
    // Past blocks are skipped; the last one is kept (possibly empty) so a
    // start at the very end still ends through onended.
    if (segment.outEndSec <= offsetSec && !isLast) return;
    const into = Math.max(0, offsetSec - segment.outStartSec);
    const length = segment.srcEndSec - segment.srcStartSec;
    plans.push({
      segment,
      whenSec: startAt + Math.max(0, segment.outStartSec - offsetSec) / speed,
      offsetSec: segment.srcStartSec + Math.min(into, length),
      durationSec: Math.max(0, length - into),
      fadeIn: segment.joinFadeIn && into === 0,
      fadeOut: segment.joinFadeOut && segment.outEndSec > offsetSec,
    });
  });
  return plans;
}

/**
 * Schedule a block's 10 ms join fades (source time, so J/speed in context
 * time) on its own gain param: fade-in from the block start, fade-out
 * ending at the block end.
 */
export function scheduleJoinFades(
  param: SchedulableParam,
  plan: BlockSourcePlan,
  input: { startAt: number; offsetSec: number; speed: number },
  fadeSeconds: number = REMIX_STRUCTURE_JOIN_FADE_SECONDS,
): void {
  const toContext = (sec: number) =>
    input.startAt + (sec - input.offsetSec) / input.speed;
  const { outStartSec, outEndSec } = plan.segment;
  if (plan.fadeIn) {
    param.setValueAtTime(0, toContext(outStartSec));
    param.linearRampToValueAtTime(1, toContext(outStartSec + fadeSeconds));
  }
  if (plan.fadeOut) {
    const fadeStart = Math.max(
      outEndSec - fadeSeconds,
      input.offsetSec,
      plan.fadeIn ? outStartSec + fadeSeconds : outStartSec,
    );
    param.setValueAtTime(1, toContext(Math.min(fadeStart, outEndSec)));
    param.linearRampToValueAtTime(0, toContext(outEndSec));
  }
}

/** A time-stretch stage (#1898), as `remixFxStretchPlan` returns it. */
export type PreviewStretchPlan = { tempo: number; semitones: number };

/** Outcome of preparing stretched stems (#1898). */
export type StretchPrepareResult = "ready" | "cancelled" | "failed";

/**
 * Store key of one stretched stem (#1898): `stemId | tempo | semitones |
 * sampleRate`; everything that changes the stretched audio.
 */
export function stretchVariantKey(
  stemId: string,
  plan: PreviewStretchPlan,
  sampleRate: number,
): string {
  return `${stemId}|${plan.tempo}|${plan.semitones}|${sampleRate}`;
}

/**
 * Source time → the stretched buffer's time (#1898): a stem stretched by
 * `tempo` holds source second t at t ÷ tempo (the render seeks its
 * stretched files the same way).
 */
export function stretchedSourceSec(sec: number, tempo: number): number {
  return tempo === 1 ? sec : sec / tempo;
}

/** A source span (loop range) in the stretched buffer's time (#1898). */
export function stretchedSpan(
  span: PreviewLoop,
  tempo: number,
): PreviewLoop {
  return {
    startSec: stretchedSourceSec(span.startSec, tempo),
    endSec: stretchedSourceSec(span.endSec, tempo),
  };
}

/**
 * A block source plan on a stretched buffer (#1898): the buffer offset and
 * duration move to stretched time; when it starts (context time) and its
 * timeline segment don't change.
 */
export function stretchedBlockPlan(
  plan: BlockSourcePlan,
  tempo: number,
): BlockSourcePlan {
  if (tempo === 1) return plan;
  return {
    ...plan,
    offsetSec: stretchedSourceSec(plan.offsetSec, tempo),
    durationSec: stretchedSourceSec(plan.durationSec, tempo),
  };
}

/**
 * The join fade's length on the timeline for stretched blocks (#1898): the
 * render fades 10 ms of the STRETCHED file, which is 10 ms × tempo of
 * timeline (source) time.
 */
export function stretchedJoinFadeSeconds(
  tempo: number,
  fadeSeconds: number = REMIX_STRUCTURE_JOIN_FADE_SECONDS,
): number {
  return fadeSeconds * tempo;
}

/**
 * How the beat track plays for a recipe (#1898). With keepPitch it is
 * synthesized in OUTPUT time (`beatTimingAtSpeed`: timeline ÷ speed) and
 * plays at rate 1 from timeline offset ÷ speed, never transposed, like the
 * render; otherwise it is timeline-time audio at the varispeed rate.
 */
export function beatPlayback(effects: RemixFxRecipe | null | undefined): {
  /** The speed the beat is synthesized at (1 = timeline time). */
  timingSpeed: number;
  /** Its source's playbackRate. */
  rate: number;
} {
  const speed = remixFxMaster(effects).speed;
  const timingSpeed = remixFxPitch(effects).keepPitch ? speed : 1;
  return { timingSpeed, rate: speed / timingSpeed };
}

/**
 * Schedule the master fade ramps (#1899) from timeline position
 * `offsetSec`: pins the level at the offset at `startAt`, then each later
 * ramp in context time. A non-final fade-out returns to 1 at its end
 * (unless a ramp starts right there); a `holdAfter` ramp leaves the level
 * at 0 for the effects tail.
 */
export function scheduleMasterFades(
  param: SchedulableParam,
  ramps: RemixMasterFadeRamp[],
  input: { startAt: number; offsetSec: number; speed: number },
): void {
  const toContext = (sec: number) =>
    input.startAt + (sec - input.offsetSec) / input.speed;
  param.setValueAtTime(masterFadeValueAt(ramps, input.offsetSec), input.startAt);
  ramps.forEach((ramp, index) => {
    if (ramp.endSec <= input.offsetSec) return;
    if (ramp.startSec >= input.offsetSec) {
      param.setValueAtTime(ramp.from, toContext(ramp.startSec));
    }
    param.linearRampToValueAtTime(ramp.to, toContext(ramp.endSec));
    if (!ramp.holdAfter && ramp.to !== 1) {
      const next = ramps[index + 1];
      if (!next || next.startSec > ramp.endSec + 1e-9) {
        param.setValueAtTime(1, toContext(ramp.endSec));
      }
    }
  });
}

/** A frequency param: linear and exponential automation (#1908). */
type SweepParam = SchedulableParam & {
  exponentialRampToValueAtTime(value: number, time: number): unknown;
};

/**
 * Schedule the build-up stage (#1908) from timeline position `offsetSec`.
 * `ramps` are the OUTPUT-time spans (`buildUpOutputRamps`, 1 ms grid) the
 * render uses too. The stage is a dry gain (1 outside build-ups, 0 inside)
 * plus a high-pass → wet gain path: inside a build-up the cutoff ramps
 * exponentially fromHz → toHz and the wet gain linearly fromGain → toGain;
 * at the drop the dry path returns, the wet gain drops to 0 and the cutoff
 * resets (unless the next build-up starts right there). A position inside
 * a build-up starts at that build-up's current values.
 */
export function scheduleBuildUps(
  params: { dry: SchedulableParam; wet: SchedulableParam; frequency: SweepParam },
  ramps: RemixBuildUpRamp[],
  input: { startAt: number; offsetSec: number; speed: number },
): void {
  const { dry, wet, frequency } = params;
  const offsetOut = input.offsetSec / input.speed;
  const toContext = (outSec: number) => input.startAt + (outSec - offsetOut);
  const active = ramps.find(
    (ramp) => offsetOut >= ramp.startSec && offsetOut < ramp.endSec,
  );
  dry.setValueAtTime(active ? 0 : 1, input.startAt);
  wet.setValueAtTime(active ? buildUpGainAt(active, offsetOut) : 0, input.startAt);
  frequency.setValueAtTime(
    active ? buildUpCutoffHzAt(active, offsetOut) : (ramps[0]?.fromHz ?? REMIX_BUILDUP_START_HZ),
    input.startAt,
  );
  ramps.forEach((ramp, index) => {
    if (ramp.endSec <= offsetOut) return;
    if (ramp.startSec >= offsetOut) {
      dry.setValueAtTime(0, toContext(ramp.startSec));
      wet.setValueAtTime(ramp.fromGain, toContext(ramp.startSec));
      frequency.setValueAtTime(ramp.fromHz, toContext(ramp.startSec));
    }
    wet.linearRampToValueAtTime(ramp.toGain, toContext(ramp.endSec));
    frequency.exponentialRampToValueAtTime(ramp.toHz, toContext(ramp.endSec));
    const next = ramps[index + 1];
    if (!next || next.startSec > ramp.endSec + 1e-9) {
      dry.setValueAtTime(1, toContext(ramp.endSec));
      wet.setValueAtTime(0, toContext(ramp.endSec));
      frequency.setValueAtTime(ramp.fromHz, toContext(ramp.endSec));
    }
  });
}
