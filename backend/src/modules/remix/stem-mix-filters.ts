import { RemixGenerationProviderError } from "./remix-generation.provider";
import { normalizeRemixStemGainDb } from "./remix-gain";
import { buildSectionGateVolumeExpression } from "./remix-arrangement";
import {
  echoTaps,
  panGains,
  punchCompressor,
  REMIX_FX_EQ_BANDS,
  REMIX_FX_FILTER_Q,
  REMIX_FX_IMPULSE,
  REMIX_FX_SCHEMA_VERSION,
  remixFxSpeed,
  stemEqStages,
  remixFxStretchPlan,
  remixFxVarispeedRate,
  reverbWet,
  toneFilter,
  warmthK,
  type RemixFxRecipe,
  type RemixFxStem,
} from "./remix-fx";
import {
  JOIN_FADE_SECONDS,
  BUILDUP_FILTER_Q,
  buildUpOutputRamps,
  buildUpRamps,
  buildUpSweepSteps,
  masterFadeRamps,
  type RemixBuildUpRamp,
  type RemixMasterFadeRamp,
  type RemixStructureSegment,
} from "./remix-structure";
import { automationFilters, type TimedStemAutomation } from "./remix-automation";
import { aiGeneratedTagArgs, UNMARKED_GENERATED_AUDIO_MESSAGE } from "./remix-watermark";
import type { StemMixFfmpegFx, StemMixFfmpegInput, StemMixFfmpegStructure } from "./stem-mix-types";

/** Lanes in output time (timeline ÷ speed). */
function automationAtSpeed(
  lanes: TimedStemAutomation,
  speed: number,
): TimedStemAutomation {
  if (speed === 1) return lanes;
  const scale = (points: TimedStemAutomation["level"]) =>
    points
      ? points.map((point) => ({ ...point, atSec: point.atSec / speed }))
      : null;
  return { level: scale(lanes.level), filter: scale(lanes.filter) };
}

/**
 * Product audio policy, not environment configuration. Identical saved
 * arrangements must render identically across environments; changing any
 * value requires a schema-version bump so old drafts remain auditable.
 */
export const REMIX_RENDER_AUDIO_POLICY = Object.freeze({
  schemaVersion: "remix-render-policy/v1",
  targetLufs: -14,
  loudnessRangeLufs: 11,
  truePeakDbtp: -1.5,
  outputCodec: "mp3" as const,
  outputMimeType: "audio/mpeg" as const,
  outputBitrateKbps: 320,
  outputSampleRateHz: 48_000,
  outputChannels: 2,
});

/** Stem-tap stems (#2550): 24-bit FLAC at the render rate, stereo. */
export const REMIX_STEM_TAP_AUDIO_POLICY = Object.freeze({
  codec: "flac",
  bitDepth: 24,
  sampleRateHz: 48_000,
  channels: 2,
  mimeType: "audio/flac",
  extension: ".flac",
});

/** How the stems relate to the draft (#2550); bump when the tap moves. */
export const REMIX_STEM_TAP_DSP_VERSION = "remix-stems-dsp/v1";

/** Default afir options: no IR normalization (ffmpeg >= 7.0). */
export const AFIR_UNITY_GAIN_OPTIONS = "irnorm=-1";

/**
 * Pure arg construction (unit-tested without ffmpeg). Inputs are passed as an
 * execFile argument array — stem-derived values are never interpolated into a
 * shell string. Per-stem gain applies as an ffmpeg volume filter (dB), then
 * amix sums to the longest input without renormalizing each source down,
 * matching the studio's preview gain model.
 *
 * With a non-null effects recipe (#1897) and/or a structure timeline (#1899)
 * the graph gains the remix-fx/v1 chain and the structure front end (see
 * {@link buildFxStemMixFilter}); without either the args are byte-identical
 * to the pre-#1897 graph, and without a structure they are byte-identical to
 * the #1897 graph.
 */
export function buildStemMixFfmpegArgs(
  inputs: StemMixFfmpegInput[],
  outputPath: string,
  fx?: StemMixFfmpegFx | null,
  structure?: StemMixFfmpegStructure | null,
  /**
   * #2550: one output path per input (in input order); each gets that
   * layer's pre-master stem as 24-bit FLAC. Forces the effects graph.
   */
  stemOutputs?: string[] | null,
): string[] {
  if (inputs.length === 0) {
    throw new RemixGenerationProviderError(
      "invalid_input",
      "A stem mix render needs at least one unmuted stem.",
      false,
    );
  }
  // -loglevel error keeps execFile's stderr buffer tiny on long renders.
  const args: string[] = ["-y", "-nostdin", "-hide_banner", "-loglevel", "error"];
  const hasStructure = !!structure && structure.segments.length > 0;
  // A beat (#1902) or AI part (#1901) input needs the fx graph; without one
  // nothing changes.
  const hasAddedTrack = inputs.some((input) => input.beat || input.part);
  // Automation lanes (#2541) also need the fx graph.
  const hasAutomation = inputs.some((input) => input.automation);
  const stemTaps = !!stemOutputs && stemOutputs.length > 0;
  if (stemTaps && stemOutputs!.length !== inputs.length) {
    throw new Error("A stem-tap render needs one stem output per input.");
  }
  if (fx?.effects || hasStructure || hasAddedTrack || hasAutomation || stemTaps) {
    const renderFx: StemMixFfmpegFx = fx ?? { effects: null };
    const segments = hasStructure
      ? stretchedSourceSegments(structure!.segments, renderFx.effects)
      : null;
    // One ffmpeg input per source run with a structure (#1899): every run of
    // one stem reads the same (already decrypted) temp file.
    for (const plan of ffmpegInputPlan(inputs, segments)) {
      for (const source of plan.sources) {
        if (source.run) {
          args.push(
            "-ss",
            fxNum(source.run.seekSec),
            "-t",
            fxNum(source.run.readSec),
          );
        }
        args.push("-i", source.path);
      }
    }
    const { filter, needsImpulse } = buildFxStemMixFilter(
      inputs,
      renderFx,
      hasStructure ? structure : null,
      stemTaps ? { stemTaps: true } : undefined,
    );
    if (needsImpulse) {
      if (!renderFx.impulsePath) {
        throw new Error("A reverb send needs the impulse response file path.");
      }
      args.push("-i", renderFx.impulsePath);
    }
    pushOutputArgs(args, filter, outputPath);
    if (stemTaps) pushStemOutputArgs(args, stemOutputs!);
    return args;
  }
  for (const input of inputs) {
    args.push("-i", input.path);
  }
  const labelled = inputs.map((input, index) => {
    const gain = normalizeRemixStemGainDb(input.gainDb);
    // Section gating (#1314) applies after the user's static gain: a generated
    // per-frame volume envelope with short edge fades. The expression contains
    // only validated numeric spans (commas escaped for the filtergraph
    // parser), never user strings. Fully-active stems skip the filter so
    // untouched arrangements render byte-identically to pre-#1314.
    const gate =
      input.activeIntervals && input.activeIntervals.length > 0
        ? `,volume=volume=${buildSectionGateVolumeExpression(input.activeIntervals)}:eval=frame`
        : "";
    return `[${index}:a]volume=${gain}dB${gate}[a${index}]`;
  });
  const mixInputs = inputs.map((_, index) => `[a${index}]`).join("");
  const filter = `${labelled.join(";")};${mixInputs}amix=inputs=${inputs.length}:duration=longest:normalize=0[sum];[sum]${loudnormFilter()}[mix]`;
  return pushOutputArgs(args, filter, outputPath);
}

function loudnormFilter(): string {
  const policy = REMIX_RENDER_AUDIO_POLICY;
  return `loudnorm=I=${policy.targetLufs}:LRA=${policy.loudnessRangeLufs}:TP=${policy.truePeakDbtp}`;
}

function pushOutputArgs(
  args: string[],
  filter: string,
  outputPath: string,
): string[] {
  const policy = REMIX_RENDER_AUDIO_POLICY;
  // #2573: a watermarked render writes the master as 32-bit float PCM, so the
  // mark goes onto the mix before the one lossy encode. An MP3 path keeps
  // today's args byte-identical.
  const codec = outputPath.endsWith(".wav")
    ? ["-codec:a", "pcm_f32le"]
    : ["-codec:a", "libmp3lame", "-b:a", `${policy.outputBitrateKbps}k`];
  args.push(
    "-filter_complex",
    filter,
    "-map",
    "[mix]",
    ...codec,
    "-ar",
    String(policy.outputSampleRateHz),
    "-ac",
    String(policy.outputChannels),
    outputPath,
  );
  return args;
}

/**
 * #2573: the final MP3 encode of a watermarked PCM master, with the same
 * settings as the single-pass render ({@link pushOutputArgs}).
 */
export function buildMasterEncodeArgs(
  inputPath: string,
  outputPath: string,
  /** #2602: tag the file as AI-generated (a render with generated audio). */
  aiGenerated = false,
): string[] {
  const policy = REMIX_RENDER_AUDIO_POLICY;
  return [
    "-y",
    "-nostdin",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    inputPath,
    ...(aiGenerated ? aiGeneratedTagArgs() : []),
    "-codec:a",
    "libmp3lame",
    "-b:a",
    `${policy.outputBitrateKbps}k`,
    "-ar",
    String(policy.outputSampleRateHz),
    "-ac",
    String(policy.outputChannels),
    outputPath,
  ];
}

/** #2573: re-encodes a watermarked stem tap to the stem policy's FLAC. */
export function buildStemTapEncodeArgs(inputPath: string, outputPath: string): string[] {
  const policy = REMIX_STEM_TAP_AUDIO_POLICY;
  return [
    "-y",
    "-nostdin",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    inputPath,
    "-codec:a",
    policy.codec,
    "-sample_fmt",
    "s32",
    "-bits_per_raw_sample",
    String(policy.bitDepth),
    "-ar",
    String(policy.sampleRateHz),
    "-ac",
    String(policy.channels),
    outputPath,
  ];
}

/** #2602: an input that is generated audio (an AI layer or an AI part). */
export function isGeneratedAudioInput(input: Pick<StemMixFfmpegInput, "aiLayer" | "part">): boolean {
  return Boolean(input.aiLayer || input.part);
}

/** #2602: the retryable failure of a render whose generated audio stayed unmarked. */
export function unmarkedGeneratedAudioError(): RemixGenerationProviderError {
  return new RemixGenerationProviderError(
    "provider_unavailable",
    UNMARKED_GENERATED_AUDIO_MESSAGE,
    true,
  );
}

/**
 * A short reason for the log. Never the error message itself: execFile puts
 * the whole command line in it, and that holds the token.
 */
export function watermarkErrorMessage(error: unknown): string {
  const failure = error as {
    code?: unknown;
    signal?: unknown;
    killed?: unknown;
    stderr?: unknown;
  } | null;
  const parts: string[] = [];
  if (failure?.killed) parts.push("timed out");
  if (failure?.code !== undefined && failure?.code !== null) parts.push(`code ${String(failure.code)}`);
  if (failure?.signal) parts.push(`signal ${String(failure.signal)}`);
  const stderr =
    typeof failure?.stderr === "string" ? failure.stderr.trim().split("\n")[0] : "";
  if (stderr) parts.push(stderr.slice(0, 200));
  return parts.length > 0 ? parts.join(", ") : "unknown error";
}

/** One 24-bit FLAC output per stem tap `[stem<i>]` (#2550). */
function pushStemOutputArgs(args: string[], stemOutputs: string[]): void {
  const policy = REMIX_STEM_TAP_AUDIO_POLICY;
  stemOutputs.forEach((path, index) => {
    args.push(
      "-map",
      `[stem${index}]`,
      "-codec:a",
      policy.codec,
      "-sample_fmt",
      "s32",
      "-bits_per_raw_sample",
      String(policy.bitDepth),
      "-ar",
      String(policy.sampleRateHz),
      "-ac",
      String(policy.channels),
      path,
    );
  });
}

/** Filter-graph number: finite, ≤ 6 decimals, never exponent notation. */
function fxNum(value: number): string {
  if (!Number.isFinite(value)) {
    throw new Error("Non-finite value in the effects filter graph.");
  }
  const rounded = Math.round(value * 1e6) / 1e6;
  return String(rounded === 0 ? 0 : rounded);
}

function fxToneFilter(tone: number | undefined): string | null {
  const filter = toneFilter(tone ?? 0);
  if (!filter) return null;
  return `${filter.type}=f=${fxNum(filter.frequencyHz)}:width_type=q:width=${fxNum(REMIX_FX_FILTER_Q)}`;
}

/**
 * Pro stages of one source stem (#1903 S6a, remix-fx-pro-dsp/v1; S6b,
 * remix-fx-dyn-dsp/v1), in chain order: EQ low → mid → high → pan → punch
 * compressor. Each is inserted only when its value is
 * non-default, so a stem without Pro fields gets none. The biquads are the
 * Audio EQ Cookbook filters the preview's BiquadFilterNodes compute (shelves
 * with slope 1, the peaking band with a linear Q). The pan applies the
 * StereoPannerNode stereo law as an explicit matrix with '=' (no
 * renormalization); a mono input is first duplicated to both channels at
 * unity, like the preview's explicit 2-channel "speakers" up-mix (ffmpeg's
 * automatic mono up-mix would be −3 dB). The punch is ffmpeg's `acompressor`
 * with every option spelled out ({@link punchCompressor}); the preview runs
 * a faithful port of the same filter (remix-punch-compressor.ts).
 */
export function stemProFilters(
  stemFx: RemixFxStem,
  channels?: number,
): string[] {
  const filters = stemEqStages(stemFx).map(({ band, gainDb }) => {
    const spec = REMIX_FX_EQ_BANDS[band];
    const g = fxNum(gainDb);
    const f = fxNum(spec.frequencyHz);
    if (spec.type === "peaking") {
      return `equalizer=f=${f}:t=q:w=${fxNum(spec.q!)}:g=${g}`;
    }
    return `${spec.type}=f=${f}:t=s:w=${fxNum(spec.slope!)}:g=${g}`;
  });
  const pan = panGains(stemFx.pan ?? 0);
  if (pan) {
    if (channels === 1) filters.push("pan=stereo|c0=c0|c1=c0");
    const { ll, lr, rl, rr } = pan.matrix;
    filters.push(
      `pan=stereo|c0=${fxNum(ll)}*c0+${fxNum(lr)}*c1|c1=${fxNum(rl)}*c0+${fxNum(rr)}*c1`,
    );
  }
  const punch = punchCompressor(stemFx.punch ?? 0);
  if (punch) filters.push(punchCompressorFilter(punch));
  return filters;
}

/** The render's `acompressor` stage for one punch mapping (#1903 S6b). */
export function punchCompressorFilter(
  punch: NonNullable<ReturnType<typeof punchCompressor>>,
): string {
  return [
    "acompressor=level_in=1:mode=downward",
    `threshold=${fxNum(punch.threshold)}`,
    `ratio=${fxNum(punch.ratio)}`,
    `attack=${fxNum(punch.attackMs)}`,
    `release=${fxNum(punch.releaseMs)}`,
    `makeup=${fxNum(punch.makeup)}`,
    `knee=${fxNum(punch.knee)}`,
    "link=average:detection=rms:level_sc=1:mix=1",
  ].join(":");
}

function stemFxFor(
  effects: RemixFxRecipe,
  input: StemMixFfmpegInput,
): RemixFxStem {
  if (input.aiLayer || input.beat || input.part || !input.fxStemId) return {};
  return effects.stems?.[input.fxStemId] ?? {};
}

/**
 * Per-input reverb wet level (0 = no send). AI layers, the beat (#1902) and
 * AI parts (#1901) send master.space.
 */
export function stemMixReverbSends(
  inputs: StemMixFfmpegInput[],
  effects: RemixFxRecipe | null,
): number[] {
  if (!effects) return inputs.map(() => 0);
  const masterSpace = effects.master?.space ?? 0;
  return inputs.map((input) =>
    reverbWet(stemFxFor(effects, input).space ?? 0, masterSpace),
  );
}

/**
 * An empty recipe: structure or a beat without effects renders the plain
 * chain.
 */
const NO_EFFECTS: RemixFxRecipe = { schemaVersion: REMIX_FX_SCHEMA_VERSION };

/**
 * The timeline as the source stems' structure front end reads it (#1898):
 * with a keepPitch time-stretch (tempo ≠ 1) every source stem was stretched
 * before the graph, so its source times scale by 1/tempo — the run seeks and
 * trims land in the stretched file's time. Timeline (out*) times are
 * untouched; without a tempo stretch the segments are returned as is.
 */
export function stretchedSourceSegments(
  segments: RemixStructureSegment[],
  effects: RemixFxRecipe | null | undefined,
): RemixStructureSegment[] {
  const tempo = remixFxStretchPlan(effects)?.tempo ?? 1;
  if (tempo === 1) return segments;
  return segments.map((segment) => ({
    ...segment,
    srcStartSec: segment.srcStartSec / tempo,
    srcEndSec: segment.srcEndSec / tempo,
  }));
}

/**
 * ffmpeg volume expression for the whole-mix structure fades (#1899), in
 * OUTPUT time (ramp times ÷ speed). Each ramp is
 * `if(between(t,s,e), from+(to-from)*(t-s)/(e-s), 1)`; a `holdAfter` ramp
 * (last-block fade-out) is wrapped in `if(gte(t,e), 0, …)` so the reverb and
 * echo tails stay silent; the terms multiply. Numbers only, never user
 * strings (commas escaped for the filtergraph parser). Null = no ramps.
 */
export function buildMasterFadeVolumeExpression(
  ramps: RemixMasterFadeRamp[],
  speed = 1,
): string | null {
  if (ramps.length === 0) return null;
  const terms = ramps.map((ramp) => {
    const start = ramp.startSec / speed;
    const end = ramp.endSec / speed;
    const s = fxNum(start);
    const e = fxNum(end);
    const value = `${fxNum(ramp.from)}+(${fxNum(ramp.to - ramp.from)})*(t-${s})/${fxNum(end - start)}`;
    const term = `if(between(t\\,${s}\\,${e})\\,${value}\\,1)`;
    return ramp.holdAfter ? `if(gte(t\\,${e})\\,0\\,${term})` : term;
  });
  return terms.join("*");
}

/**
 * Frame size of the build-up stage (#1908): 48 samples = 1 ms at 48 kHz, the
 * build-up edge grid, so the per-frame masks, gain and cutoff commands land
 * on the same 1 ms boundaries the preview schedules.
 */
export const BUILDUP_STAGE_FRAME_SAMPLES = 48;
/** Frame size the master chain returns to after the build-up stage. */
const BUILDUP_STAGE_RECHUNK_SAMPLES = 1024;

/**
 * The build-up stage (#1908) on the master sum, in OUTPUT time, given
 * {@link buildUpOutputRamps} (edges on the 1 ms grid):
 *
 *   in → [pre…] → 1 ms frames → asplit
 *     dry: × (1 − inside a build-up)
 *     wet: asendcmd → highpass@bu (RBJ, Q 1/√2, direct form I) → × gain
 *   → amix(sum) → back to 1024-sample frames → out
 *
 * The wet high-pass runs continuously at the start cutoff; each build-up
 * steps it through {@link buildUpSweepSteps} (the continuous exponential
 * sweep, sampled at step midpoints) and resets it to the start cutoff at the
 * drop — exactly the preview's single BiquadFilterNode automation, stepped.
 * The wet gain ramps fromGain → toGain inside each build-up and is 0
 * outside. Numbers only, never user strings. `pre` filters (the master
 * fades) run before the 1 ms framing.
 */
export function buildBuildUpStageGraph(
  ramps: RemixBuildUpRamp[],
  input: string,
  pre: string[],
  output: string,
): string[] {
  const inside = (ramp: RemixBuildUpRamp) =>
    `gte(t\\,${fxNum(ramp.startSec)})*lt(t\\,${fxNum(ramp.endSec)})`;
  const mask = ramps.map(inside).join("+");
  const gain = ramps
    .map(
      (ramp) =>
        `${inside(ramp)}*(${fxNum(ramp.fromGain)}+${fxNum(ramp.toGain - ramp.fromGain)}*(t-${fxNum(ramp.startSec)})/${fxNum(ramp.endSec - ramp.startSec)})`,
    )
    .join("+");
  const commands: string[] = [];
  ramps.forEach((ramp, index) => {
    for (const step of buildUpSweepSteps(ramp)) {
      commands.push(`${fxNum(step.atSec)} highpass@bu f ${fxNum(step.hz)}`);
    }
    // Back to the start cutoff at the drop, unless the next build-up starts
    // right there (its first step sets the cutoff at the same instant).
    const next = ramps[index + 1];
    if (!next || next.startSec > ramp.endSec + 1e-9) {
      commands.push(
        `${fxNum(ramp.endSec)} highpass@bu f ${fxNum(ramp.fromHz)}`,
      );
    }
  });
  const fromHz = ramps.length > 0 ? ramps[0].fromHz : 0;
  return [
    `${input}${[...pre, `asetnsamples=n=${BUILDUP_STAGE_FRAME_SAMPLES}:p=0`, "asplit=2[bud][buw]"].join(",")}`,
    `[bud]volume=volume='1-(${mask})':eval=frame[budo]`,
    `[buw]asendcmd=c='${commands.join("\\;")}',highpass@bu=f=${fxNum(fromHz)}:width_type=q:width=${fxNum(BUILDUP_FILTER_Q)}:transform=di,volume=volume='${gain}':eval=frame[buwo]`,
    `[budo][buwo]amix=inputs=2:duration=longest:normalize=0,asetnsamples=n=${BUILDUP_STAGE_RECHUNK_SAMPLES}:p=0${output}`,
  ];
}

/**
 * Pre/post-roll decoded around every structure run and discarded in-graph
 * (#1899). A cold seek glitches at the cut — an MP3 decoder lacks its bit
 * reservoir and the resampler starts from silence — so each run decodes from
 * up to {@link RUN_PREROLL_SECONDS} earlier (and past its end), resamples,
 * then trims at 48 kHz exactly like a full decode would.
 */
export const RUN_PREROLL_SECONDS = 0.1;
/**
 * Seek points land on a 1/50 s grid: exact in ffmpeg's microsecond time base
 * and on the sample grid of every common rate (44.1/48/88.2/96/32/22.05/16
 * kHz), so the resampler phase matches a full decode.
 */
const RUN_SEEK_GRID_PER_SECOND = 50;

/**
 * One contiguous stretch of source audio on the timeline: consecutive blocks
 * (section k then k+1) are one run — their join is seamless source audio —
 * and join fades only ever sit at run edges.
 */
export type StructureRun = {
  srcStartSec: number;
  srcEndSec: number;
  joinFadeIn: boolean;
  joinFadeOut: boolean;
  /** Input seek (`-ss`): the run start minus the pre-roll, grid-aligned. */
  seekSec: number;
  /** Decoded pre-roll trimmed off the front: srcStartSec − seekSec. */
  prerollSec: number;
  /** Input read length (`-t`): pre-roll + run + post-roll. */
  readSec: number;
};

/** Group the timeline into source runs (see {@link StructureRun}). */
export function structureRuns(
  segments: RemixStructureSegment[],
): StructureRun[] {
  const groups: RemixStructureSegment[][] = [];
  segments.forEach((segment, index) => {
    const previous = index > 0 ? segments[index - 1] : null;
    const continues =
      previous !== null &&
      !segment.joinFadeIn &&
      !previous.joinFadeOut &&
      Math.abs(previous.srcEndSec - segment.srcStartSec) < 1e-9;
    if (continues) groups[groups.length - 1].push(segment);
    else groups.push([segment]);
  });
  return groups.map((group) => {
    const first = group[0];
    const last = group[group.length - 1];
    const seekSec = Math.max(
      0,
      Math.floor(
        (first.srcStartSec - RUN_PREROLL_SECONDS) * RUN_SEEK_GRID_PER_SECOND,
      ) / RUN_SEEK_GRID_PER_SECOND,
    );
    const prerollSec = first.srcStartSec - seekSec;
    return {
      srcStartSec: first.srcStartSec,
      srcEndSec: last.srcEndSec,
      joinFadeIn: first.joinFadeIn,
      joinFadeOut: last.joinFadeOut,
      seekSec,
      prerollSec,
      readSec:
        prerollSec + (last.srcEndSec - first.srcStartSec) + RUN_PREROLL_SECONDS,
    };
  });
}

type FfmpegInputPlan = {
  /** ffmpeg input index of this stem input's first source. */
  firstIndex: number;
  sources: Array<{ path: string; run: StructureRun | null }>;
};

/**
 * ffmpeg input layout: without a structure one input per stem (identical to
 * the pre-#1899 layout); with one, every SOURCE stem contributes one seeked
 * input per run of the same file, while AI layers stay a single input.
 */
function ffmpegInputPlan(
  inputs: StemMixFfmpegInput[],
  segments: RemixStructureSegment[] | null,
): FfmpegInputPlan[] {
  const runs = segments ? structureRuns(segments) : null;
  let next = 0;
  return inputs.map((input) => {
    const sources =
      runs && !input.aiLayer && !input.beat && !input.part
        ? runs.map((run) => ({ path: input.path, run }))
        : [{ path: input.path, run: null }];
    const plan = { firstIndex: next, sources };
    next += sources.length;
    return plan;
  });
}

/**
 * Structure front end for one source stem (#1899), in SOURCE time: each run
 * is its own seeked input, normalized to 48 kHz float, padded (a stem shorter
 * than the run's range keeps later blocks aligned), trimmed past its pre-roll
 * to exactly the run, given 10 ms join fades where the audio jumps, and the
 * runs are concatenated. Memory stays flat: runs decode lazily in order.
 * Returns the graph parts and the head feeding the per-stem chain.
 */
function structureFrontEnd(
  index: number,
  plan: FfmpegInputPlan,
): { parts: string[]; head: string } {
  const branch = (run: StructureRun) => {
    const duration = run.srcEndSec - run.srcStartSec;
    const trimEnd = fxNum(run.prerollSec + duration);
    const filters = [
      "aresample=48000",
      "aformat=sample_fmts=fltp",
      `apad=whole_dur=${trimEnd}`,
      `atrim=start=${fxNum(run.prerollSec)}:end=${trimEnd}`,
      "asetpts=PTS-STARTPTS",
    ];
    if (run.joinFadeIn) {
      filters.push(`afade=t=in:st=0:d=${fxNum(JOIN_FADE_SECONDS)}`);
    }
    if (run.joinFadeOut) {
      filters.push(
        `afade=t=out:st=${fxNum(duration - JOIN_FADE_SECONDS)}:d=${fxNum(JOIN_FADE_SECONDS)}`,
      );
    }
    return filters.join(",");
  };
  const runs = plan.sources.map((source) => source.run!);
  if (runs.length === 1) {
    return { parts: [], head: `[${plan.firstIndex}:a]${branch(runs[0])},` };
  }
  const labels = runs.map((_, k) => `[x${index}c${k}]`);
  return {
    parts: runs.map(
      (run, k) => `[${plan.firstIndex + k}:a]${branch(run)}${labels[k]}`,
    ),
    head: `${labels.join("")}concat=n=${runs.length}:v=0:a=1,`,
  };
}

/**
 * remix-fx render graph (#1897, #1903), in the contract order:
 *  - per input: aresample=48000 (float) → varispeed (asetrate=48000·s,
 *    aresample=48000) → gain dB → [source stems only, v3 Pro, each only when
 *    non-default] EQ low → EQ mid → EQ high → pan → punch
 *    ({@link stemProFilters}) →
 *    section gate with intervals ÷ s (output time) → [stems only] tone → echo
 *    (aecho, feed-forward taps) → asplit into dry + a reverb send scaled by
 *    its wet level;
 *  - reverb bus: amix(sends) → apad by the IR length → afir with the
 *    energy-normalized stereo IR and afir's own IR auto-gain disabled (plain
 *    convolution). afir stops at its input's EOF, so the pad sits BEFORE it:
 *    afir convolves the padded silence and the full IR tail rings out after
 *    the last send ends (padding after afir would only append silence);
 *  - master: amix(dry + AI layers + reverb) → master tone → warmth
 *    tanh(k·x)/tanh(k) → the versioned loudness policy.
 *
 * With a structure timeline (#1899) each SOURCE stem first runs the
 * structure front end in source time ({@link structureFrontEnd}: one seeked
 * input per run → trim past the pre-roll + join fades → concat) before the
 * chain above, whose gate
 * intervals are then timeline (block) spans ÷ s. AI layers are generated
 * audio, not source stems, so they are NOT restructured. The whole-mix block
 * fades run on the master sum (dry + AI layers + reverb) in output time,
 * before master tone/warmth/loudness ({@link buildMasterFadeVolumeExpression}).
 *
 * The beat input (#1902) is a single plain input already in timeline time:
 * normalize → mono-to-stereo → varispeed → gain → master amix (plus a
 * `0.7 × master.space` reverb send), with no per-stem fx, gate or structure
 * front end; master fades, tone, warmth and loudness apply to it in the mix.
 * AI part inputs (#1901) are stereo tracks already in timeline time, like
 * the beat without the mono up-mix: normalize → varispeed → gain → master
 * amix (plus the same reverb send).
 * Every value is numeric and derived from the validated recipe.
 */
export function buildFxStemMixFilter(
  inputs: StemMixFfmpegInput[],
  fx: StemMixFfmpegFx,
  structure?: StemMixFfmpegStructure | null,
  options?: { stemTaps?: boolean },
): { filter: string; needsImpulse: boolean } {
  const segments =
    structure && structure.segments.length > 0 ? structure.segments : null;
  const stemTaps = options?.stemTaps === true;
  const hasAddedTrack =
    stemTaps ||
    inputs.some((input) => input.beat || input.part || input.automation);
  const effects =
    fx.effects ?? (segments || hasAddedTrack ? NO_EFFECTS : null);
  if (!effects) {
    throw new Error("buildFxStemMixFilter requires an effects recipe.");
  }
  const master = effects.master ?? {};
  // speed has 2 decimals, so 48000·s = 480·(100·s) is an exact integer rate.
  // Output time always scales by 1/speed; the varispeed RATE is the speed,
  // or 1 when a keepPitch time-stretch (#1898) already changed the tempo.
  const speed = remixFxSpeed(effects);
  const rateHundredths = Math.round(remixFxVarispeedRate(effects) * 100);
  const bpm = fx.bpm ?? null;
  const sends = stemMixReverbSends(inputs, effects);
  const needsImpulse = sends.some((wet) => wet > 0);

  // Source runs seek in the (possibly stretched) stem file's time.
  const plans = ffmpegInputPlan(
    inputs,
    segments ? stretchedSourceSegments(segments, effects) : null,
  );
  const graph: string[] = [];
  const dryLabels: string[] = [];
  const wetLabels: string[] = [];
  inputs.forEach((input, index) => {
    const stemFx = stemFxFor(effects, input);
    // aformat pins float processing so gain/echo never clip in an integer
    // sample format before the loudness policy (the preview is float too).
    // With a structure (#1899) every run is normalized before the concat,
    // so all runs share one format.
    const plan = plans[index];
    const restructure =
      segments !== null && !input.aiLayer && !input.beat && !input.part;
    const front = restructure ? structureFrontEnd(index, plan) : null;
    const head = front ? front.head : `[${plan.firstIndex}:a]`;
    if (front) graph.push(...front.parts);
    const chain: string[] = front
      ? []
      : ["aresample=48000", "aformat=sample_fmts=fltp"];
    // The beat track is mono: duplicate it to both channels at unity, like
    // the preview's mono → stereo up-mix (ffmpeg's auto up-mix is −3 dB).
    if (input.beat) chain.push("pan=stereo|c0=c0|c1=c0");
    if (rateHundredths !== 100) {
      chain.push(`asetrate=${480 * rateHundredths}`, "aresample=48000");
    }
    chain.push(`volume=${normalizeRemixStemGainDb(input.gainDb)}dB`);
    // Pro EQ + pan (#1903): source stems only (stemFxFor is empty for AI
    // layers, the beat and parts), each stage only when non-default.
    chain.push(...stemProFilters(stemFx, input.channels));
    // Automation lanes (#2541): after the Pro stages, before the gate, in
    // output time. Source stems only.
    if (input.automation && !input.aiLayer && !input.beat && !input.part) {
      chain.push(
        ...automationFilters(automationAtSpeed(input.automation, speed), index),
      );
    }
    // The beat's (and a part's) block on/off is baked into its track: never
    // gated.
    if (
      !input.beat &&
      !input.part &&
      input.activeIntervals &&
      input.activeIntervals.length > 0
    ) {
      // The gate runs after varispeed, i.e. in output time.
      const scaled = input.activeIntervals.map((interval) => ({
        startSec: interval.startSec / speed,
        endSec: interval.endSec / speed,
      }));
      chain.push(
        `volume=volume=${buildSectionGateVolumeExpression(scaled)}:eval=frame`,
      );
    }
    if (!input.aiLayer && !input.beat && !input.part) {
      const tone = fxToneFilter(stemFx.tone);
      if (tone) chain.push(tone);
      const taps = echoTaps(stemFx.echo ?? 0, bpm, speed);
      if (taps.length > 0) {
        const delays = taps.map((tap) => fxNum(tap.delaySec * 1000)).join("|");
        const decays = taps.map((tap) => fxNum(tap.gain)).join("|");
        chain.push(
          `aecho=in_gain=1:out_gain=1:delays=${delays}:decays=${decays}`,
        );
      }
    }
    // #2550: the stem tap is the layer's own chain, before the reverb
    // send and every master stage.
    const tap = stemTaps ? `[t${index}]` : "";
    if (sends[index] > 0) {
      graph.push(
        `${head}${chain.join(",")},asplit=${stemTaps ? 3 : 2}[d${index}][s${index}]${tap}`,
      );
      graph.push(`[s${index}]volume=${fxNum(sends[index])}[w${index}]`);
      dryLabels.push(`[d${index}]`);
      wetLabels.push(`[w${index}]`);
    } else if (stemTaps) {
      graph.push(`${head}${chain.join(",")},asplit=2[a${index}]${tap}`);
      dryLabels.push(`[a${index}]`);
    } else {
      graph.push(`${head}${chain.join(",")}[a${index}]`);
      dryLabels.push(`[a${index}]`);
    }
  });

  if (needsImpulse) {
    const last = plans[plans.length - 1];
    const irIndex = last.firstIndex + last.sources.length;
    const afirOptions = fx.afirOptions ?? AFIR_UNITY_GAIN_OPTIONS;
    // Stereo bus so afir convolves L/R with the IR's own L/R channels; the
    // pad lets the natural reverb tail ring out (master amix is "longest").
    graph.push(
      `${wetLabels.join("")}amix=inputs=${wetLabels.length}:duration=longest:normalize=0,aformat=sample_fmts=fltp:channel_layouts=stereo,apad=pad_dur=${fxNum(REMIX_FX_IMPULSE.lengthSeconds)}[rvin]`,
    );
    graph.push(`[rvin][${irIndex}:a]afir=${afirOptions}[rv]`);
    dryLabels.push("[rv]");
  }

  const masterChain: string[] = [];
  const fades = segments
    ? buildMasterFadeVolumeExpression(masterFadeRamps(segments), speed)
    : null;
  if (fades) masterChain.push(`volume=volume=${fades}:eval=frame`);
  // Build-ups (#1908) run after the fades, before master tone/warmth.
  const buildUps = segments
    ? buildUpOutputRamps(buildUpRamps(segments), speed)
    : [];
  const preBuildUp = buildUps.length > 0 ? masterChain.splice(0) : [];
  const masterTone = fxToneFilter(master.tone);
  if (masterTone) masterChain.push(masterTone);
  const warmth = master.warmth ?? 0;
  if (warmth > 0) {
    const k = fxNum(warmthK(warmth));
    masterChain.push(
      `aeval=exprs=tanh(${k}*val(ch))/tanh(${k}):channel_layout=same`,
    );
  }
  masterChain.push(loudnormFilter());
  graph.push(
    `${dryLabels.join("")}amix=inputs=${dryLabels.length}:duration=longest:normalize=0[${stemTaps ? "sumall" : "sum"}]`,
  );
  if (stemTaps) {
    // #2550: every stem is as long as the mix (tail included) and starts at
    // 0: each tap is summed with a silenced copy of the mix, which adds
    // exact zeros and only sets the length.
    const zeros = inputs.map((_, index) => `[z${index}]`).join("");
    graph.push(`[sumall]asplit=${inputs.length + 1}[sum]${zeros}`);
    inputs.forEach((_, index) => {
      graph.push(
        `[z${index}]volume=0[zz${index}]`,
        `[t${index}][zz${index}]amix=inputs=2:duration=longest:normalize=0[stem${index}]`,
      );
    });
  }
  if (buildUps.length > 0) {
    graph.push(...buildBuildUpStageGraph(buildUps, "[sum]", preBuildUp, "[bu]"));
    graph.push(`[bu]${masterChain.join(",")}[mix]`);
  } else {
    graph.push(`[sum]${masterChain.join(",")}[mix]`);
  }
  return { filter: graph.join(";"), needsImpulse };
}
