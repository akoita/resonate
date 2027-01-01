import {
  biquadQDb,
  echoTaps,
  punchCompressor,
  remixFxMaster,
  remixFxStem,
  remixFxStemPro,
  REMIX_FX_EQ_BANDS,
  REMIX_FX_EQ_BAND_ORDER,
  REMIX_FX_REVERB_SECONDS,
  REMIX_FX_WARMTH_CURVE_POINTS,
  reverbWet,
  toneFilter,
  warmthCurve,
  type RemixEqBandId,
  type RemixFxRecipe,
} from "../remixFx";
import { REMIX_BEAT_LANE_ID } from "../remixBeat";
import { partLaneId } from "../remixParts";
import type {
  PreviewBeat,
  PreviewPartState,
  PreviewStemState,
  RemixGenerationMetadata,
} from "./plan";
import type { PreviewLevel, StemArrangementPreviewHandle } from "./types";

/**
 * Master limiter: summing every stem at unity clips, so the preview runs
 * through a brickwall-ish compressor. The server render is loudness-normalized
 * instead; this only keeps the browser preview from distorting.
 */
export const PREVIEW_LIMITER_THRESHOLD_DB = -3;
export const PREVIEW_LIMITER_KNEE_DB = 0;
export const PREVIEW_LIMITER_RATIO = 20;
export const PREVIEW_LIMITER_ATTACK_SECONDS = 0.003;
export const PREVIEW_LIMITER_RELEASE_SECONDS = 0.25;
/** Gain reduction (dB) beyond which the meter reports "limiting". */
export const PREVIEW_LIMITING_REDUCTION_DB = -1;
export const PREVIEW_METER_FFT_SIZE = 1024;

export const SILENT_LEVEL: PreviewLevel = { peak: 0, limiting: false };

type AudioContextConstructor = new () => AudioContext;

export function dbToLinearGain(db: number | null | undefined): number {
  const value = typeof db === "number" && Number.isFinite(db) ? db : 0;
  return Math.pow(10, value / 20);
}

/**
 * Live gain for one stem. With a reference (A/B "compare with original")
 * active, only the reference stem plays, at unity — its mute and any solo are
 * ignored because the point is to hear the untouched full mix.
 */
export function stemPreviewGain(
  stem: PreviewStemState,
  soloStemId: string | null,
  referenceStemId: string | null = null,
): number {
  if (referenceStemId) {
    return stem.stemId === referenceStemId ? 1 : 0;
  }
  if (stem.muted) return 0;
  if (soloStemId && soloStemId !== stem.stemId) return 0;
  return dbToLinearGain(stem.gainDb);
}

/**
 * Live gain for an AI part (#1901): silent while a reference plays, when
 * muted, or while any other lane is soloed; its level otherwise (soloing the
 * part — `partLaneId` — silences the stems and the beat).
 */
export function partPreviewGain(
  part: PreviewPartState | null | undefined,
  soloStemId: string | null,
  referenceStemId: string | null = null,
): number {
  if (!part || referenceStemId || part.muted) return 0;
  if (soloStemId && soloStemId !== partLaneId(part.partId)) return 0;
  return dbToLinearGain(part.gainDb);
}

/**
 * Live gain for the beat (#1902): silent while a reference plays, when
 * muted, or while a stem is soloed; its level otherwise (soloing the beat
 * itself — `REMIX_BEAT_LANE_ID` — silences the stems in `stemPreviewGain`).
 */
export function beatPreviewGain(
  beat: Pick<PreviewBeat, "recipe"> | null | undefined,
  soloStemId: string | null,
  referenceStemId: string | null = null,
): number {
  if (!beat || referenceStemId || beat.recipe.muted) return 0;
  if (soloStemId && soloStemId !== REMIX_BEAT_LANE_ID) return 0;
  return dbToLinearGain(beat.recipe.gainDb);
}

export function remixDraftOutputUri(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== "object") return null;
  const output = (metadata as RemixGenerationMetadata).output;
  if (!output || typeof output !== "object") return null;
  return typeof output.outputUri === "string" && output.outputUri.trim()
    ? output.outputUri
    : null;
}

export function audioContextConstructor(): AudioContextConstructor {
  if (typeof window === "undefined") {
    throw new Error("Audio preview is not available in this environment.");
  }
  const contextWindow = window as Window & {
    webkitAudioContext?: AudioContextConstructor;
  };
  const constructor = window.AudioContext ?? contextWindow.webkitAudioContext;
  if (!constructor) {
    throw new Error("Audio preview is not supported by this browser.");
  }
  return constructor as AudioContextConstructor;
}

/** Older engines exposed `reduction` as an AudioParam rather than a number. */
export function compressorReductionDb(compressor: DynamicsCompressorNode): number {
  const reduction = compressor.reduction as unknown;
  if (typeof reduction === "number") return reduction;
  if (reduction && typeof reduction === "object" && "value" in reduction) {
    const value = (reduction as { value: unknown }).value;
    return typeof value === "number" ? value : 0;
  }
  return 0;
}

export const INERT_HANDLE: StemArrangementPreviewHandle = {
  update: () => undefined,
  stop: () => undefined,
  level: () => SILENT_LEVEL,
  position: () => 0,
  duration: () => 0,
  updateSections: () => undefined,
  updateEffects: () => "applied",
  stretchPending: () => false,
};

/** Shortest loop the engine will cycle; anything shorter plays unlooped. */
export const MIN_LOOP_SECONDS = 0.05;

/**
 * The preview's warmth WaveShaper sees its input pre-scaled by 1/this and a
 * curve stretched over ±this, so summed stems louder than full scale keep
 * the render's tanh shape instead of hitting the curve's end values.
 */
export const PREVIEW_WARMTH_INPUT_RANGE = 4;

export function positiveBpm(bpm: number | null | undefined): number | null {
  return typeof bpm === "number" && Number.isFinite(bpm) && bpm > 0 ? bpm : null;
}

/**
 * Switchable tone stage: `input` feeds a dry gain and a biquad → wet gain,
 * both summed into `output`. No filter = dry 1 / wet 0, i.e. bit-identical
 * bypass, so a live tone edit never changes the graph's topology.
 */
export function createToneStage(context: AudioContext, input: AudioNode, nodes: AudioNode[]) {
  const dry = context.createGain();
  const filter = context.createBiquadFilter();
  const wet = context.createGain();
  const output = context.createGain();
  input.connect(dry).connect(output);
  input.connect(filter).connect(wet).connect(output);
  nodes.push(dry, filter, wet, output);
  const set = (tone: number) => {
    const spec = toneFilter(tone);
    if (spec) {
      filter.type = spec.type;
      filter.frequency.value = spec.frequencyHz;
      // WebAudio's lowpass/highpass Q is in dB; see biquadQDb.
      filter.Q.value = biquadQDb(spec.q);
      dry.gain.value = 0;
      wet.gain.value = 1;
    } else {
      dry.gain.value = 1;
      wet.gain.value = 0;
    }
  };
  return { output, filter, dry, wet, set };
}

// --- Pro punch compressor worklet (#1903 S6b) ---------------------------------

/** The punch compressor AudioWorklet module (served from `public/`). */
export const REMIX_PUNCH_WORKLET_URL = "/worklets/remix-punch-compressor.js";
/** The processor name the module registers. */
export const REMIX_PUNCH_WORKLET_NAME = "remix-punch-compressor";

const punchWorkletLoads = new WeakMap<BaseAudioContext, Promise<boolean>>();
const punchWorkletReady = new WeakMap<BaseAudioContext, boolean>();
/** A module load failed: the preview bypasses the punch from then on. */
let punchWorkletFailed = false;

/**
 * Whether this browser can run the punch compressor in the preview. Without
 * AudioWorklet the preview bypasses it (the studio says so); the render
 * still applies it.
 */
export function punchPreviewSupported(): boolean {
  return typeof globalThis.AudioWorkletNode === "function";
}

/**
 * Load the punch worklet module on `context` once; resolves to whether the
 * processor can be created (false when AudioWorklet is missing or the
 * module failed to load, so the preview bypasses the punch).
 */
export function loadPunchWorklet(context: BaseAudioContext): Promise<boolean> {
  const pending = punchWorkletLoads.get(context);
  if (pending) return pending;
  const load: Promise<boolean> =
    punchPreviewSupported() && context.audioWorklet
      ? context.audioWorklet.addModule(REMIX_PUNCH_WORKLET_URL).then(
          () => true,
          () => false,
        )
      : Promise.resolve(false);
  const tracked = load.then((ready) => {
    punchWorkletReady.set(context, ready);
    if (!ready && punchPreviewSupported()) punchWorkletFailed = true;
    return ready;
  });
  punchWorkletLoads.set(context, tracked);
  return tracked;
}

/**
 * Pro stages of one source stem (#1903 S6a/S6b), in chain order EQ low →
 * mid → high → (2-channel up-mix) → pan → punch compressor, between the
 * stem's gain and its section gain. Each node exists only when its value was
 * non-default at play: a stem without Pro fields gets none, so such previews
 * stay byte-identical.
 */
export type StemProStage = {
  input: AudioNode;
  output: AudioNode;
  eq: Partial<Record<RemixEqBandId, BiquadFilterNode>>;
  panner: StereoPannerNode | null;
  /** The punch worklet (#1903 S6b); null without a punch at play. */
  punch: AudioWorkletNode | null;
  /** A punch was set but the worklet is unavailable: bypassed in preview. */
  punchBypassed: boolean;
  /** The punch amount last sent to the worklet. */
  punchAmount: number;
};

/**
 * Builds a stem's Pro stage for `effects`, or null when it has no Pro
 * field. Biquads follow the Web Audio spec (shelves ignore Q; the peaking
 * band's Q is linear); a 2-channel "speakers" GainNode up-mixes a mono stem
 * at unity before the StereoPannerNode so its stereo law applies, like the
 * render's explicit up-mix.
 */
export function createStemProStage(
  context: BaseAudioContext,
  effects: RemixFxRecipe | null,
  stemId: string,
  nodes: AudioNode[],
): StemProStage | null {
  const pro = remixFxStemPro(effects, stemId);
  const chain: AudioNode[] = [];
  const eq: StemProStage["eq"] = {};
  for (const band of REMIX_FX_EQ_BAND_ORDER) {
    const spec = REMIX_FX_EQ_BANDS[band];
    if (pro[spec.key] === 0) continue;
    const filter = context.createBiquadFilter();
    filter.type = spec.type;
    filter.frequency.value = spec.frequencyHz;
    if (spec.q !== undefined) filter.Q.value = spec.q;
    eq[band] = filter;
    chain.push(filter);
  }
  let panner: StereoPannerNode | null = null;
  if (pro.pan !== 0) {
    const upmix = context.createGain();
    upmix.channelCount = 2;
    upmix.channelCountMode = "explicit";
    upmix.channelInterpretation = "speakers";
    panner = context.createStereoPanner();
    chain.push(upmix, panner);
  }
  // Punch (#1903 S6b): the ffmpeg acompressor port, once its module loaded
  // (play() awaits loadPunchWorklet); otherwise bypassed in the preview.
  let punch: AudioWorkletNode | null = null;
  let punchBypassed = false;
  const punchParams = punchCompressor(pro.punch);
  if (punchParams) {
    if (punchWorkletReady.get(context) === true) {
      punch = new AudioWorkletNode(context, REMIX_PUNCH_WORKLET_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        processorOptions: { params: punchParams },
      });
      chain.push(punch);
    } else {
      punchBypassed = true;
    }
  }
  if (chain.length === 0) return null;
  for (let index = 1; index < chain.length; index += 1) {
    chain[index - 1].connect(chain[index]);
  }
  nodes.push(...chain);
  const stage: StemProStage = {
    input: chain[0],
    output: chain[chain.length - 1],
    eq,
    panner,
    punch,
    punchBypassed,
    punchAmount: punch ? pro.punch : 0,
  };
  applyStemProValues(stage, effects, stemId);
  return stage;
}

/** Live EQ gains and pan on a built Pro stage (0 = neutral). */
export function applyStemProValues(
  stage: StemProStage,
  effects: RemixFxRecipe | null,
  stemId: string,
): void {
  const pro = remixFxStemPro(effects, stemId);
  for (const band of REMIX_FX_EQ_BAND_ORDER) {
    const filter = stage.eq[band];
    if (filter) filter.gain.value = pro[REMIX_FX_EQ_BANDS[band].key];
  }
  if (stage.panner) stage.panner.pan.value = pro.pan;
  if (stage.punch && stage.punchAmount !== pro.punch) {
    // 0 passes audio through; the envelope carries across changes.
    stage.punch.port.postMessage({ params: punchCompressor(pro.punch) });
    stage.punchAmount = pro.punch;
  }
}

/** End a released stage's punch processor so the browser can collect it. */
export function disposeStemProStage(stage: StemProStage): void {
  stage.punch?.port.postMessage({ dispose: true });
}

/**
 * Whether a built stage can play `effects` live: every non-default Pro
 * value needs its node. A missing node (a band or pan turned on after the
 * play started) needs a restart.
 */
export function stemProStageCovers(
  stage: StemProStage | undefined,
  effects: RemixFxRecipe | null,
  stemId: string,
): boolean {
  const pro = remixFxStemPro(effects, stemId);
  for (const band of REMIX_FX_EQ_BAND_ORDER) {
    if (pro[REMIX_FX_EQ_BANDS[band].key] !== 0 && !stage?.eq[band]) return false;
  }
  if (pro.pan !== 0 && !stage?.panner) return false;
  // A bypassed punch (no AudioWorklet) never needs a restart.
  return (
    pro.punch === 0 ||
    !!stage?.punch ||
    !!stage?.punchBypassed ||
    !punchPreviewSupported() ||
    punchWorkletFailed
  );
}

export type StemFxChain = {
  tone: ReturnType<typeof createToneStage>;
  tapGains: GainNode[];
  send: GainNode;
};

export type FxGraph = {
  stems: Map<string, StemFxChain>;
  /** Pro stages by stem id (#1903); only stems with Pro fields at play. */
  pro: Map<string, StemProStage>;
  /** The beat's reverb send (#1902); null without a beat. */
  beatSend: GainNode | null;
  /** The AI parts' reverb sends (#1901). */
  partSends: GainNode[];
  masterTone: ReturnType<typeof createToneStage>;
  warmthDry: GainNode;
  warmthWet: GainNode;
  shaper: WaveShaperNode;
  nodes: AudioNode[];
  /**
   * Seconds the graph keeps ringing after the sources end (#1897): the
   * reverb IR length when any send is open, the last echo tap when any echo
   * is on — the max of the two; 0 without either.
   */
  tailSeconds: number;
  speed: number;
  bpm: number | null;
};

/** Apply tone / echo / space / warmth values to a built graph, in place. */
export function applyFxValues(graph: FxGraph, effects: RemixFxRecipe | null): void {
  const master = remixFxMaster(effects);
  for (const [stemId, stage] of graph.pro) {
    applyStemProValues(stage, effects, stemId);
  }
  let tail = 0;
  for (const [stemId, chain] of graph.stems) {
    const stemFx = remixFxStem(effects, stemId);
    chain.tone.set(stemFx.tone);
    const taps = echoTaps(stemFx.echo, graph.bpm, graph.speed);
    chain.tapGains.forEach((tapGain, index) => {
      tapGain.gain.value = taps[index]?.gain ?? 0;
    });
    const wet = reverbWet(stemFx.space, master.space);
    chain.send.gain.value = wet;
    if (wet > 0) tail = Math.max(tail, REMIX_FX_REVERB_SECONDS);
    const lastTap = taps[taps.length - 1];
    if (lastTap) tail = Math.max(tail, lastTap.delaySec);
  }
  if (graph.beatSend) {
    const wet = reverbWet(0, master.space);
    graph.beatSend.gain.value = wet;
    if (wet > 0) tail = Math.max(tail, REMIX_FX_REVERB_SECONDS);
  }
  for (const send of graph.partSends) {
    const wet = reverbWet(0, master.space);
    send.gain.value = wet;
    if (wet > 0) tail = Math.max(tail, REMIX_FX_REVERB_SECONDS);
  }
  graph.tailSeconds = tail;
  graph.masterTone.set(master.tone);
  if (master.warmth > 0) {
    graph.shaper.curve = warmthCurve(
      master.warmth,
      REMIX_FX_WARMTH_CURVE_POINTS,
      PREVIEW_WARMTH_INPUT_RANGE,
    );
    graph.warmthDry.gain.value = 0;
    graph.warmthWet.gain.value = 1;
  } else {
    graph.warmthDry.gain.value = 1;
    graph.warmthWet.gain.value = 0;
  }
}
