import { Logger } from "@nestjs/common";
import { execFile } from "child_process";
import { rm } from "fs/promises";
import { join } from "path";
import { promisify } from "util";
import { RemixGenerationProviderError } from "./remix-generation.provider";
import { partStretchPlan } from "./remix-parts";
import {
  REMIX_STRETCH_CHANNELS,
  REMIX_STRETCH_DITHER_SEED_BASE,
  REMIX_STRETCH_SAMPLE_RATE,
  stretchRawFileToWavInWorker,
} from "./remix-stretch";
import { AFIR_UNITY_GAIN_OPTIONS } from "./stem-mix-filters";
import type { StemMixFfmpegInput } from "./stem-mix-types";

export const execFileAsync = promisify(execFile);

export const FFMPEG_TIMEOUT_MS = 120_000;
/**
 * Stems stretched at once (#1898): each stretch is a worker thread at ~30×
 * realtime; a small pool bounds CPU, heap and temp-dir use per render.
 */
export const STRETCH_POOL_SIZE = 2;

/** ffprobe args reading the first audio stream's channel count. */
export function buildChannelProbeArgs(inputPath: string): string[] {
  return [
    "-v",
    "error",
    "-select_streams",
    "a:0",
    "-show_entries",
    "stream=channels",
    "-of",
    "csv=p=0",
    inputPath,
  ];
}

/** The first audio stream's channel count (#1903); throws when unreadable. */
export async function probeAudioChannels(inputPath: string): Promise<number> {
  const { stdout } = await execFileAsync(
    "ffprobe",
    buildChannelProbeArgs(inputPath),
    { timeout: 30_000 },
  );
  const channels = Number.parseInt(String(stdout).trim(), 10);
  if (!Number.isInteger(channels) || channels < 1) {
    throw new Error("ffprobe reported no audio channels");
  }
  return channels;
}

let afirOptionsProbe: Promise<string> | null = null;

/**
 * Picks the afir options that make the reverb bus a plain convolution on the
 * installed ffmpeg (#1897). ffmpeg >= 7 normalizes the IR by default and only
 * `irnorm=-1` disables it (`gtype` became a no-op). Older builds lack
 * `irnorm`; there `gtype=none` disables auto-gain — exact on 6.x, but 5.x
 * applies an extra 2x inverse-FFT scale, so parity is only guaranteed on the
 * production ffmpeg (>= 7). Memoized per process.
 */
export function resolveAfirUnityGainOptions(logger?: Logger): Promise<string> {
  afirOptionsProbe ??= execFileAsync(
    "ffmpeg",
    ["-hide_banner", "-h", "filter=afir"],
    { timeout: 15_000 },
  )
    .then(({ stdout }) => {
      if (/\birnorm\b/.test(String(stdout))) return AFIR_UNITY_GAIN_OPTIONS;
      logger?.warn(
        "ffmpeg afir has no irnorm option (ffmpeg < 7); using gtype=none — reverb level parity with the preview is only guaranteed on ffmpeg >= 7.",
      );
      return "gtype=none";
    })
    .catch(() => {
      // Probe failures are retried next render; the render itself surfaces
      // any real ffmpeg problem.
      afirOptionsProbe = null;
      return AFIR_UNITY_GAIN_OPTIONS;
    });
  return afirOptionsProbe;
}

/**
 * ffmpeg args decoding one input to raw interleaved 16-bit stereo at 48 kHz
 * — the time-stretch stage's input (#1898; 16-bit halves the temp-dir
 * footprint, the stretch worker converts to float). Paths are argv entries,
 * never shell-interpolated.
 */
export function buildStretchDecodeArgs(
  inputPath: string,
  outputPath: string,
): string[] {
  return [
    "-y",
    "-nostdin",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    inputPath,
    "-vn",
    "-f",
    "s16le",
    "-c:a",
    "pcm_s16le",
    "-ac",
    String(REMIX_STRETCH_CHANNELS),
    "-ar",
    String(REMIX_STRETCH_SAMPLE_RATE),
    outputPath,
  ];
}

/** One time-stretch stage (#1898): tempo factor and key shift. */
export type StretchStage = { tempo: number; semitones: number };

/**
 * The stretch stage of one mix input for a recipe's plan (#1901): stems and
 * AI layers take the recipe plan; AI parts take it through
 * {@link partStretchPlan} (drums: tempo only, never transposed; null when
 * that is the identity). The beat never reaches the stretch stage.
 */
export function mixInputStretchStage(
  input: StemMixFfmpegInput,
  plan: StretchStage | null,
): StretchStage | null {
  if (!plan || input.beat) return null;
  if (input.part) return partStretchPlan(input.part.role, plan);
  return plan;
}

/**
 * The conform stage of a second-source stem (#2559): B's own tempo ratio
 * and key, or null when that is the identity (or the input is not B's).
 * It runs before, and separately from, the master stage, exactly like the
 * preview, so B then takes the master's tempo and key like any stem.
 */
export function mixInputConformStage(
  input: StemMixFfmpegInput,
): StretchStage | null {
  if (!input.conform) return null;
  const { tempo, semitones } = input.conform;
  return tempo === 1 && semitones === 0 ? null : { tempo, semitones };
}

/**
 * ffmpeg args placing a conformed second-source stem on the leading
 * source's time (#2559): resampled to the render rate in stereo, delayed by
 * a positive shift or trimmed by a negative one (whole samples), then cut
 * at A's end, all in A's source time.
 */
export function buildConformShiftArgs(
  inputPath: string,
  outputPath: string,
  shiftSec: number,
  endSec: number | null,
): string[] {
  const rate = REMIX_STRETCH_SAMPLE_RATE;
  const shiftSamples = Math.round(shiftSec * rate);
  const filters = [
    `aresample=${rate}`,
    "aformat=sample_fmts=fltp:channel_layouts=stereo",
  ];
  if (shiftSamples > 0) {
    filters.push(`adelay=delays=${shiftSamples}S:all=1`);
  } else if (shiftSamples < 0) {
    filters.push(`atrim=start_sample=${-shiftSamples}`, "asetpts=PTS-STARTPTS");
  }
  if (endSec !== null && endSec > 0) {
    filters.push(`atrim=end_sample=${Math.round(endSec * rate)}`);
  }
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-i",
    inputPath,
    "-af",
    filters.join(","),
    "-c:a",
    "pcm_s16le",
    "-ar",
    String(rate),
    "-ac",
    String(REMIX_STRETCH_CHANNELS),
    outputPath,
  ];
}

/**
 * Mashups (#2559): every second-source stem is stretched by B's own ratio
 * and key ({@link mixInputConformStage}), then shifted onto A's bars and
 * cut at A's end, replacing its input file. The result is in A's source
 * time, so the master stage and the graph treat it like any stem.
 */
export async function conformMixInputs(
  inputs: StemMixFfmpegInput[],
  workDir: string,
  logError: (message: string) => void = () => undefined,
): Promise<number> {
  await stretchMixInputs(inputs, workDir, mixInputConformStage, logError);
  let conformed = 0;
  for (const [index, input] of inputs.entries()) {
    if (!input.conform) continue;
    const outputPath = join(workDir, `conform-${index}.wav`);
    try {
      await execFileAsync(
        "ffmpeg",
        buildConformShiftArgs(
          input.path,
          outputPath,
          input.conform.shiftSec,
          input.conform.endSec,
        ),
        { timeout: FFMPEG_TIMEOUT_MS },
      );
    } catch (error) {
      logError(
        `ffmpeg mashup conform failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new RemixGenerationProviderError(
        "provider_unavailable",
        "The second track could not be fitted to the first. Please try again later.",
        true,
      );
    }
    await rm(input.path, { force: true });
    input.path = outputPath;
    conformed += 1;
  }
  return conformed;
}

/** Run `task` over `items` with at most `limit` in flight; fail fast. */
async function runPooled<T>(
  items: T[],
  limit: number,
  task: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let next = 0;
  let failed = false;
  const lane = async () => {
    while (!failed && next < items.length) {
      const index = next;
      next += 1;
      try {
        await task(items[index], index);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  const lanes = Array.from({ length: Math.min(limit, items.length) }, lane);
  const results = await Promise.allSettled(lanes);
  const rejected = results.find(
    (result): result is PromiseRejectedResult => result.status === "rejected",
  );
  if (rejected) throw rejected.reason;
}

/**
 * The time-stretch pre-stage (#1898): each input is decoded by ffmpeg to raw
 * 48 kHz 16-bit stereo, stretched chunk-streamed in a worker thread
 * (tempo/semitones from the recipe; float DSP) into a TPDF-dithered 16-bit
 * WAV (dither seed = base + input index, so identical renders are
 * byte-identical) that REPLACES the input's path, at most
 * {@link STRETCH_POOL_SIZE} at a time. 16-bit intermediates keep the temp dir
 * small where it is memory-backed. Every file stays in `workDir` (the
 * render's temp dir, so plaintext of encrypted stems never leaves its cleanup
 * boundary); the decoded source and the raw intermediate are deleted as soon
 * as they are consumed. Audio shorter than the engine minimum is zero-padded
 * and trimmed back by the worker. Errors map to safe provider errors;
 * `logError` receives internal detail only.
 *
 * `plan` is one stage for every input, or a PER-INPUT plan (#1901): a
 * function returning an input's stage, or null to leave that input as is
 * (e.g. a drum part at tempo 1). Dither seeds stay base + input index.
 */
export async function stretchMixInputs(
  inputs: StemMixFfmpegInput[],
  workDir: string,
  plan: StretchStage | ((input: StemMixFfmpegInput, index: number) => StretchStage | null),
  logError: (message: string) => void = () => undefined,
): Promise<void> {
  await runPooled(inputs, STRETCH_POOL_SIZE, async (input, index) => {
    const stage = typeof plan === "function" ? plan(input, index) : plan;
    if (!stage) return;
    const rawPath = join(workDir, `stretch-${index}.s16`);
    const wavPath = join(workDir, `stretch-${index}.wav`);
    try {
      await execFileAsync("ffmpeg", buildStretchDecodeArgs(input.path, rawPath), {
        timeout: FFMPEG_TIMEOUT_MS,
      });
    } catch (error) {
      await rm(rawPath, { force: true });
      logError(
        `ffmpeg stretch decode failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new RemixGenerationProviderError(
        "provider_unavailable",
        "The stems could not be prepared for a tempo or key change. Please try again later.",
        true,
      );
    }
    await rm(input.path, { force: true });
    try {
      await stretchRawFileToWavInWorker({
        inputPath: rawPath,
        outputPath: wavPath,
        tempo: stage.tempo,
        semitones: stage.semitones,
        ditherSeed: REMIX_STRETCH_DITHER_SEED_BASE + index,
      });
    } catch (error) {
      logError(
        `time-stretch failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new RemixGenerationProviderError(
        "provider_unavailable",
        "The tempo or key change could not be rendered. Please try again later.",
        true,
      );
    } finally {
      await rm(rawPath, { force: true });
    }
    input.path = wavPath;
  });
}
