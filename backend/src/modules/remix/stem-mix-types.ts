import type { RemixRenderMetadata, StemArrangementEntry, StemRenderAuthorization } from "./remix-generation.provider";
import type { SectionInterval } from "./remix-arrangement";
import type { RemixFxRecipe, RemixRenderFx } from "./remix-fx";
import type { RemixRenderStructure, RemixStructureSegment } from "./remix-structure";
import type { RemixRenderBeat } from "./remix-beat";
import type { RemixRenderParts } from "./remix-parts";
import type { TimedStemAutomation } from "./remix-automation";
import type { RemixRenderWatermark, RemixRenderWatermarkMetadata } from "./remix-watermark";

export type MixedStemAudio = {
  buffer: Buffer;
  mimeType: string;
  /** Number of unmuted stems that went into the mix. */
  stemCount: number;
  renderMetadata: RemixRenderMetadata;
  /**
   * #2573: the token a watermarked render embedded, for the token row. Present
   * only when the caller asked for a watermark and the master carries it.
   */
  watermark?: RemixRenderWatermark;
};

/**
 * Per-call mixer options. Absent = the pre-#2550/#2573 behaviour,
 * byte-identical.
 */
export type StemMixOptions = {
  /**
   * #2550: also write each layer as a pre-master stem file and hand it to
   * `stemTaps` before cleanup.
   */
  stemTaps?: StemTapSink;
  /**
   * #2573: embed a watermark in the master (and every stem tap) when a key is
   * configured. Only final drafts ask; conditioning mixes never do.
   */
  watermark?: boolean;
};

/**
 * One layer written as its own file by a stem-tap render (#2550): a source
 * stem, the beat, an AI part or an AI layer, in ffmpeg input order.
 */
export type StemTapLayer = {
  index: number;
  kind: "stem" | "beat" | "part" | "ai_layer";
  /** Project stem id (source stems only). */
  stemId?: string;
  /** AI part role (parts only). */
  partRole?: string;
};

/**
 * Receives each layer file of a stem-tap render (#2550) before the render's
 * temp dir is removed. Called once per layer, one at a time, so the caller
 * can upload a file without holding every stem in memory.
 */
export type StemTapSink = (layer: StemTapLayer, path: string) => Promise<void>;

export type AudioBufferMixInput = {
  buffer: Buffer;
  mimeType: string;
  gainDb?: number | null;
  label: string;
};

export type MixedAudioBuffers = {
  buffer: Buffer;
  mimeType: string;
  inputCount: number;
  renderMetadata: RemixRenderMetadata;
  /** #2573: see {@link MixedStemAudio.watermark}. */
  watermark?: RemixRenderWatermark;
};

/**
 * Mixes a project's unmuted stems into one audio buffer. Extracted from the
 * stem_mix renderer (#1189) so audio-conditioned generation (#1182 slice 4)
 * conditions on exactly what the user arranged, and the encrypted-stem
 * decrypt-for-render boundary (#1214) + path-traversal containment live in one
 * place.
 *
 * Every caller passes a {@link StemRenderAuthorization} the generation worker
 * built after re-verifying project ownership and current eligibility. Encrypted
 * source stems are decrypted in memory into the mixer's unique temp dir and
 * never persisted or returned individually.
 */
export interface StemAudioMixer {
  /**
   * @param fx Shared effects recipe (#1897) + grid tempo; absent = the
   *   pre-#1897 graph, byte-identical.
   * @param structure Structure blocks (#1899) + derived timeline; absent =
   *   the original section order, byte-identical. Stem `activeIntervals` are
   *   then in timeline time (block-indexed masks).
   * @param beat Beat maker recipe (#1902) + bar grid + timeline; absent = no
   *   beat, byte-identical. Rendered to a 48 kHz track in the temp dir and
   *   mixed as one extra input.
   * @param parts AI parts (#1901) + bar grid + timeline; absent = no parts,
   *   byte-identical. Each part's take is fetched through the storage
   *   provider into the temp dir, laid out on the timeline and mixed as one
   *   extra input; skipped parts are only recorded.
   */
  mixUnmutedStems(
    stems: StemArrangementEntry[],
    authorization: StemRenderAuthorization,
    fx?: RemixRenderFx,
    structure?: RemixRenderStructure,
    beat?: RemixRenderBeat,
    parts?: RemixRenderParts,
    /** Stem taps (#2550) and watermarking (#2573); see {@link StemMixOptions}. */
    options?: StemMixOptions,
  ): Promise<MixedStemAudio>;
  mixUnmutedStemsWithAudioBuffers(
    stems: StemArrangementEntry[],
    inputs: AudioBufferMixInput[],
    authorization: StemRenderAuthorization,
    fx?: RemixRenderFx,
    structure?: RemixRenderStructure,
    beat?: RemixRenderBeat,
    parts?: RemixRenderParts,
    /** Watermarking (#2573); stem taps are a stem_mix-only feature. */
    options?: Pick<StemMixOptions, "watermark">,
  ): Promise<MixedAudioBuffers>;
  /**
   * #2602: marks generated audio that never goes through the mix graph (a
   * draft a model returned whole). With a key the result is a marked WAV and
   * its token; an embed that keeps failing throws, because generated audio
   * must not ship unmarked. Without a key the audio is returned untouched
   * with `watermark: none, no_key`.
   */
  markGeneratedAudio(audio: Buffer, mimeType: string, label: string): Promise<MarkedGeneratedAudio>;
}

/** The result of {@link StemAudioMixer.markGeneratedAudio}. */
export type MarkedGeneratedAudio = {
  buffer: Buffer;
  mimeType: string;
  metadata: RemixRenderWatermarkMetadata;
  /** The embedded token, for the admin-only token row. Absent without a key. */
  watermark?: RemixRenderWatermark;
};

export type StemMixFfmpegInput = {
  path: string;
  gainDb: number;
  /** Section-grid gating (#1314); undefined/null = play the whole stem. */
  activeIntervals?: SectionInterval[] | null;
  /** Project stem id keying this input's per-stem fx (#1897). */
  fxStemId?: string;
  /**
   * Automation lanes (#2541) in TIMELINE time; the graph divides by speed
   * (they run after varispeed, like the gate). Source stems only.
   */
  automation?: TimedStemAutomation | null;
  /**
   * Mashups (#2559): a second-source stem's conform to the leading source
   * (B's tempo ratio and key, composed with the master stretch, then a
   * shift and a cut). Source stems only; see {@link conformMixInputs}.
   */
  conform?: {
    tempo: number;
    semitones: number;
    shiftSec: number;
    endSec: number | null;
  };
  /**
   * The input file's channel count, probed only for a source stem with a Pro
   * pan (#1903): 1 inserts the explicit unity mono → stereo up-mix before
   * the pan. Absent = stereo.
   */
  channels?: number;
  /**
   * AI-generated layer input (#1209): varispeed applies, per-stem fx do not,
   * and it sends `master.space` to the reverb bus (#1897).
   */
  aiLayer?: boolean;
  /**
   * The synthesized beat track (#1902): a mono WAV already in timeline time
   * with block on/off baked in. Varispeed and its gain apply; per-stem fx,
   * gating and the structure front end do not; it sends `master.space` to the
   * reverb bus like an AI layer. With keepPitch (#1898) the track is already
   * in output time and the varispeed rate is 1.
   */
  beat?: boolean;
  /**
   * An AI part track (#1901): a stereo WAV already in timeline time with its
   * blocks and loop phase baked in, like the beat. Varispeed and its gain
   * (stem gain rules) apply; per-stem fx, gating and the structure front end
   * do not; it sends `master.space` to the reverb bus like an AI layer. It
   * goes through the time-stretch pre-stage like a stem (drums never
   * transposed).
   */
  part?: { role: string };
};

/** Effects context for {@link buildStemMixFfmpegArgs} (#1897). */
export type StemMixFfmpegFx = {
  effects: RemixFxRecipe | null;
  /** Grid tempo for echo timing; null/undefined = the 0.375 s fallback. */
  bpm?: number | null;
  /** Stereo reverb IR WAV; required when any input sends to the reverb bus. */
  impulsePath?: string | null;
  /**
   * afir options that disable its IR auto-gain so the bus is a plain
   * convolution with the energy-normalized IR. ffmpeg >= 7 needs
   * `irnorm=-1` (default); `gtype` is a deprecated no-op there.
   */
  afirOptions?: string;
};

/**
 * Structure context for {@link buildStemMixFfmpegArgs} (#1899): the derived
 * timeline (see remix-structure.ts). Empty/absent = the original order.
 */
export type StemMixFfmpegStructure = {
  segments: RemixStructureSegment[];
};
