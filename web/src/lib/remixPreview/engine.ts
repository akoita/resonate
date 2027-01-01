import { mashupConformKey, shiftConformedChannels, type MashupConform } from "../remixMashup";
import { automationAtSpeed, createAutomationStage, type AutomationStage } from "../remixAutomation";
import {
  biquadQDb,
  echoTapSpacing,
  generateReverbImpulse,
  normalizeRemixFx,
  remixFxHasPunch,
  remixFxMaster,
  remixFxPitch,
  remixFxStretchPlan,
  remixFxVarispeedRate,
  REMIX_FX_ECHO_TAPS,
  REMIX_FX_REVERB_SEEDS,
} from "../remixFx";
import { beatRenderKey, beatTimingAtSpeed, beatTrackLength, renderBeatInto } from "../remixBeat";
import { partLengthSeconds, partPlacementSpans, partStretchPlan } from "../remixParts";
import {
  buildUpOutputRamps,
  isIdentityTimeline,
  REMIX_BUILDUP_FILTER_Q,
  REMIX_BUILDUP_START_HZ,
} from "../remixStructure";
import { createStretchPool, StretchCancelledError, type StretchPool } from "../remixStretchPool";
import {
  type FxGraph,
  INERT_HANDLE,
  MIN_LOOP_SECONDS,
  PREVIEW_LIMITER_ATTACK_SECONDS,
  PREVIEW_LIMITER_KNEE_DB,
  PREVIEW_LIMITER_RATIO,
  PREVIEW_LIMITER_RELEASE_SECONDS,
  PREVIEW_LIMITER_THRESHOLD_DB,
  PREVIEW_LIMITING_REDUCTION_DB,
  PREVIEW_METER_FFT_SIZE,
  PREVIEW_WARMTH_INPUT_RANGE,
  SILENT_LEVEL,
  type StemFxChain,
  type StemProStage,
  applyFxValues,
  audioContextConstructor,
  beatPreviewGain,
  compressorReductionDb,
  createStemProStage,
  createToneStage,
  disposeStemProStage,
  loadPunchWorklet,
  partPreviewGain,
  positiveBpm,
  stemPreviewGain,
  stemProStageCovers,
} from "./stages";
import {
  PREVIEW_PART_TAKE_CACHE_SIZE,
  type PreviewBeat,
  type PreviewLoop,
  type PreviewPartState,
  type PreviewStemState,
  type PreviewStretchPlan,
  type StretchPrepareResult,
  beatPlayback,
  blockLoopSource,
  loopEntryOffset,
  outputTimeIntervals,
  partLoopChannels,
  partStretchItemId,
  planBlockSources,
  planPartSources,
  scheduleBuildUps,
  scheduleJoinFades,
  scheduleMasterFades,
  scheduleSectionEnvelope,
  scheduleSectionEnvelopeFrom,
  sectionGainAt,
  sourcePositionAt,
  stretchVariantKey,
  stretchedBlockPlan,
  stretchedJoinFadeSeconds,
  stretchedSourceSec,
  stretchedSpan,
  wrapLoopPosition,
} from "./plan";
import type { PreviewLevel, StemArrangementPreviewHandle, StemPreviewEngine } from "./types";

/**
 * Persistent studio preview engine. One AudioContext (created lazily on the
 * first play or preload; resumed only by play, i.e. inside a user gesture)
 * and one master limiter/meter chain live for the editor's lifetime; decoded
 * stem buffers are cached so repeat "Play preview" presses start instantly
 * instead of re-downloading and re-decoding every stem.
 */
export function createStemPreviewEngine(input: {
  urlForStem: (stemId: string) => string;
  fetchImpl?: typeof fetch;
  audioContextFactory?: () => AudioContext;
  /** Stretch worker pool (#1898), created on the first `prepareStretch`. */
  stretchPoolFactory?: () => StretchPool;
}): StemPreviewEngine {
  const doFetch: typeof fetch =
    input.fetchImpl ?? ((resource, init) => fetch(resource, init));
  const createContext =
    input.audioContextFactory ?? (() => new (audioContextConstructor())());
  const buffers = new Map<string, Promise<AudioBuffer>>();
  // Settled buffers, for synchronous duration reads (#1879).
  const decodedBuffers = new Map<string, AudioBuffer>();
  let context: AudioContext | null = null;
  let master: {
    compressor: DynamicsCompressorNode;
    analyser: AnalyserNode;
    /** Listening volume (#1910), the last stage before the destination. */
    output: GainNode;
  } | null = null;
  let outputVolume = 1;
  let meterData: Float32Array<ArrayBuffer> | null = null;
  // Reverb IR (#1897), generated once per context at its sample rate.
  let reverbImpulse: AudioBuffer | null = null;
  // Beat track (#1902): the last built buffer, by render key.
  let beatCache: { key: string; buffer: AudioBuffer; audibleSec: number } | null =
    null;
  // Time-stretched stems (#1898): only the current plan's, by variant key,
  // plus its in-flight jobs by stem id. Source buffers stay cached above.
  let stretchPool: StretchPool | null = null;
  let stretchPlanKey: string | null = null;
  const stretchedBuffers = new Map<string, AudioBuffer>();
  const stretchJobs = new Map<
    string,
    {
      jobId: string;
      listeners: Set<(fraction: number) => void>;
      promise: Promise<StretchPrepareResult>;
    }
  >();
  let stretchJobCount = 0;
  // AI part takes (#1901): decoded on this context, LRU by take id.
  const partTakes = new Map<string, Promise<AudioBuffer>>();
  let current: StemArrangementPreviewHandle | null = null;
  let playGeneration = 0;
  let disposed = false;

  const ensureContext = (): AudioContext => {
    if (context) return context;
    const created = createContext();
    const compressor = created.createDynamicsCompressor();
    compressor.threshold.value = PREVIEW_LIMITER_THRESHOLD_DB;
    compressor.knee.value = PREVIEW_LIMITER_KNEE_DB;
    compressor.ratio.value = PREVIEW_LIMITER_RATIO;
    compressor.attack.value = PREVIEW_LIMITER_ATTACK_SECONDS;
    compressor.release.value = PREVIEW_LIMITER_RELEASE_SECONDS;
    const analyser = created.createAnalyser();
    analyser.fftSize = PREVIEW_METER_FFT_SIZE;
    const output = created.createGain();
    output.gain.value = outputVolume;
    compressor.connect(analyser).connect(output).connect(created.destination);
    context = created;
    master = { compressor, analyser, output };
    return created;
  };

  // Mashups (#2559): second-source stems' conforms, by stem id.
  let conforms = new Map<string, { key: string; conform: MashupConform }>();

  /** B's decoded audio stretched by its ratio and key, then shifted and cut. */
  const conformBuffer = async (
    audioContext: AudioContext,
    stemId: string,
    source: AudioBuffer,
    conform: MashupConform,
  ): Promise<AudioBuffer> => {
    let channels: Float32Array[] = Array.from(
      { length: source.numberOfChannels },
      (_, c) => source.getChannelData(c).slice(),
    );
    if (conform.tempo !== 1 || conform.semitones !== 0) {
      stretchPool ??= (input.stretchPoolFactory ?? (() => createStretchPool()))();
      channels = await stretchPool.run({
        jobId: `conform-${stemId}-${(stretchJobCount += 1)}`,
        sampleRate: source.sampleRate,
        tempo: conform.tempo,
        semitones: conform.semitones,
        channels,
      });
    }
    const placed = shiftConformedChannels(channels, source.sampleRate, conform);
    const buffer = audioContext.createBuffer(
      placed.length,
      placed[0]?.length ?? 1,
      source.sampleRate,
    );
    placed.forEach((channel, c) =>
      buffer.copyToChannel(channel as Float32Array<ArrayBuffer>, c),
    );
    return buffer;
  };

  const setConforms: StemPreviewEngine["setConforms"] = (next) => {
    const nextMap = new Map(
      Object.entries(next).map(([stemId, conform]) => [
        stemId,
        { key: mashupConformKey(conform), conform },
      ]),
    );
    const changed = new Set<string>();
    for (const stemId of new Set([...conforms.keys(), ...nextMap.keys()])) {
      if (conforms.get(stemId)?.key !== nextMap.get(stemId)?.key) changed.add(stemId);
    }
    conforms = nextMap;
    for (const stemId of changed) {
      buffers.delete(stemId);
      decodedBuffers.delete(stemId);
      for (const key of [...stretchedBuffers.keys()]) {
        if (key.startsWith(`${stemId}|`)) stretchedBuffers.delete(key);
      }
      const job = stretchJobs.get(stemId);
      if (job) {
        stretchJobs.delete(stemId);
        stretchPool?.cancel([job.jobId]);
      }
    }
  };

  const loadBuffer = (
    audioContext: AudioContext,
    stemId: string,
  ): Promise<AudioBuffer> => {
    const cached = buffers.get(stemId);
    if (cached) return cached;
    const conform = conforms.get(stemId)?.conform ?? null;
    const pending = (async () => {
      const response = await doFetch(input.urlForStem(stemId));
      if (!response.ok) {
        throw new Error(`Stem preview unavailable for ${stemId}`);
      }
      const data = await response.arrayBuffer();
      const decoded = await audioContext.decodeAudioData(data);
      return conform
        ? conformBuffer(audioContext, stemId, decoded, conform)
        : decoded;
    })();
    buffers.set(stemId, pending);
    pending.then(
      (buffer) => {
        if (buffers.get(stemId) === pending) decodedBuffers.set(stemId, buffer);
      },
      // A failed fetch/decode must not poison the cache: the next play retries.
      () => {
        if (buffers.get(stemId) === pending) buffers.delete(stemId);
      },
    );
    return pending;
  };

  const level = (): PreviewLevel => {
    if (!master) return SILENT_LEVEL;
    const data = meterData ?? new Float32Array(master.analyser.fftSize);
    meterData = data;
    master.analyser.getFloatTimeDomainData(data);
    let peak = 0;
    for (const sample of data) {
      const magnitude = Math.abs(sample);
      if (magnitude > peak) peak = magnitude;
    }
    return {
      peak: Math.min(1, peak),
      limiting:
        compressorReductionDb(master.compressor) < PREVIEW_LIMITING_REDUCTION_DB,
    };
  };

  const preload: StemPreviewEngine["preload"] = async (stemIds, onStemLoaded) => {
    if (disposed) return;
    let audioContext: AudioContext;
    try {
      audioContext = ensureContext();
    } catch {
      // No WebAudio here: nothing to preload; play() reports the error.
      return;
    }
    await Promise.all(
      stemIds.map(async (stemId) => {
        try {
          const buffer = await loadBuffer(audioContext, stemId);
          if (!disposed) onStemLoaded?.(stemId, buffer);
        } catch {
          // Swallowed: the cache entry is already dropped for a retry.
        }
      }),
    );
  };

  const bufferDuration: StemPreviewEngine["bufferDuration"] = (stemIds) => {
    let longest: number | null = null;
    const ids = stemIds ?? [...decodedBuffers.keys()];
    for (const stemId of ids) {
      const buffer = decodedBuffers.get(stemId);
      if (buffer && (longest === null || buffer.duration > longest)) {
        longest = buffer.duration;
      }
    }
    return longest;
  };

  const reverbBuffer = (audioContext: AudioContext): AudioBuffer => {
    if (reverbImpulse) return reverbImpulse;
    const rate = audioContext.sampleRate;
    const left = generateReverbImpulse(rate, REMIX_FX_REVERB_SEEDS.left);
    const right = generateReverbImpulse(rate, REMIX_FX_REVERB_SEEDS.right);
    const buffer = audioContext.createBuffer(2, left.length, rate);
    buffer.copyToChannel(Float32Array.from(left), 0);
    buffer.copyToChannel(Float32Array.from(right), 1);
    reverbImpulse = buffer;
    return buffer;
  };

  const beatEntry = (
    audioContext: AudioContext,
    beat: PreviewBeat,
    // keepPitch (#1898): synthesized in output time at this speed.
    timingSpeed = 1,
  ): { buffer: AudioBuffer; audibleSec: number } => {
    const rate = audioContext.sampleRate;
    const { grid, segments } = beatTimingAtSpeed(
      beat.grid,
      beat.segments,
      timingSpeed,
    );
    // The timing speed is 1 without keepPitch (the beat doesn't depend on
    // the speed then), the speed with it.
    const key = `${rate}:${timingSpeed}:${beatRenderKey(beat.recipe, grid, segments)}`;
    if (beatCache?.key === key) return beatCache;
    const length = Math.max(1, beatTrackLength(beat.recipe.kit, segments, rate));
    const buffer = audioContext.createBuffer(1, length, rate);
    const data = buffer.getChannelData(0);
    renderBeatInto(data, beat.recipe, grid, segments, rate);
    // The source stops after the last hit has rung out, not after the
    // track's silent padding.
    let last = data.length - 1;
    while (last >= 0 && data[last] === 0) last -= 1;
    beatCache = { key, buffer, audibleSec: (last + 1) / rate };
    return beatCache;
  };

  const beatBuffer: StemPreviewEngine["beatBuffer"] = (beat) => {
    if (disposed) return null;
    try {
      return beatEntry(ensureContext(), beat).buffer;
    } catch {
      return null;
    }
  };

  const decode: StemPreviewEngine["decode"] = async (data) => {
    if (disposed) {
      throw new Error("Audio preview engine was disposed.");
    }
    return ensureContext().decodeAudioData(data);
  };

  const planKeyFor = (plan: PreviewStretchPlan, sampleRate: number) =>
    stretchVariantKey("", plan, sampleRate);

  /** Switch the store to a plan: another plan's jobs and buffers go. */
  const switchStretchPlan = (planKey: string | null) => {
    if (planKey === stretchPlanKey) return;
    stretchPlanKey = planKey;
    const inFlight = [...stretchJobs.values()].map((job) => job.jobId);
    stretchJobs.clear();
    stretchedBuffers.clear();
    stretchPool?.cancel(inFlight);
  };

  /**
   * Stretch one store item (a stem, or a part take `part:{takeId}`, #1901)
   * with its own plan; `loadSource` gives its unstretched buffer.
   */
  const startStretchJob = (
    audioContext: AudioContext,
    stemId: string,
    plan: PreviewStretchPlan,
    planKey: string,
    loadSource: () => Promise<AudioBuffer> = () => loadBuffer(audioContext, stemId),
  ) => {
    const sampleRate = audioContext.sampleRate;
    const jobId = `stretch-${(stretchJobCount += 1)}`;
    const listeners = new Set<(fraction: number) => void>();
    const current = () => !disposed && stretchPlanKey === planKey;
    const promise = (async (): Promise<StretchPrepareResult> => {
      try {
        let source: AudioBuffer;
        try {
          source = await loadSource();
        } catch {
          // Undecodable stems stay skipped, as in preload; play() reports.
          return "ready";
        }
        if (!current()) return "cancelled";
        stretchPool ??= (input.stretchPoolFactory ?? (() => createStretchPool()))();
        const out = await stretchPool.run(
          {
            jobId,
            sampleRate,
            tempo: plan.tempo,
            semitones: plan.semitones,
            // Copied when a worker takes the job, then transferred to it.
            channels: () =>
              Array.from({ length: source.numberOfChannels }, (_, c) =>
                source.getChannelData(c).slice(),
              ),
          },
          (fraction) => listeners.forEach((listener) => listener(fraction)),
        );
        if (!current() || !context) return "cancelled";
        const length = Math.max(1, out[0]?.length ?? 0);
        const buffer = context.createBuffer(out.length, length, sampleRate);
        out.forEach((channel, c) =>
          buffer.copyToChannel(channel as Float32Array<ArrayBuffer>, c),
        );
        stretchedBuffers.set(stretchVariantKey(stemId, plan, sampleRate), buffer);
        listeners.forEach((listener) => listener(1));
        return "ready";
      } catch (error) {
        return error instanceof StretchCancelledError || !current()
          ? "cancelled"
          : "failed";
      } finally {
        if (stretchJobs.get(stemId)?.jobId === jobId) stretchJobs.delete(stemId);
      }
    })();
    const job = { jobId, listeners, promise };
    stretchJobs.set(stemId, job);
    return job;
  };

  const prepareStretch: StemPreviewEngine["prepareStretch"] = async (
    plan,
    stemIds,
    onProgress,
    parts = [],
  ) => {
    if (disposed) return "cancelled";
    if (!plan) {
      switchStretchPlan(null);
      return "ready";
    }
    let audioContext: AudioContext;
    try {
      audioContext = ensureContext();
    } catch {
      return "failed";
    }
    const sampleRate = audioContext.sampleRate;
    const planKey = planKeyFor(plan, sampleRate);
    switchStretchPlan(planKey);
    // Every store item with its own plan: stems take the recipe plan, part
    // takes (#1901) their per-role plan; an identity part plan needs nothing.
    const items = new Map<
      string,
      { plan: PreviewStretchPlan; load?: () => Promise<AudioBuffer> }
    >();
    for (const stemId of stemIds) items.set(stemId, { plan });
    for (const part of parts) {
      const itemPlan = partStretchPlan(part.role, plan);
      if (!itemPlan) continue;
      const buffer = part.buffer;
      items.set(partStretchItemId(part.takeId), {
        plan: itemPlan,
        load: async () => buffer,
      });
    }
    const ids = [...items.keys()];
    const done = new Map<string, number>();
    const report = () => {
      if (!onProgress || ids.length === 0) return;
      let sum = 0;
      for (const fraction of done.values()) sum += fraction;
      onProgress(Math.min(1, sum / ids.length));
    };
    const tasks = ids.map((itemId) => {
      const item = items.get(itemId)!;
      if (stretchedBuffers.has(stretchVariantKey(itemId, item.plan, sampleRate))) {
        done.set(itemId, 1);
        return "ready" as const;
      }
      const job =
        stretchJobs.get(itemId) ??
        startStretchJob(audioContext, itemId, item.plan, planKey, item.load);
      job.listeners.add((fraction) => {
        done.set(itemId, fraction);
        report();
      });
      return job.promise;
    });
    report();
    const results = await Promise.all(tasks);
    if (disposed || stretchPlanKey !== planKey || results.includes("cancelled")) {
      return "cancelled";
    }
    return results.includes("failed") ? "failed" : "ready";
  };

  const stretchReady: StemPreviewEngine["stretchReady"] = (
    plan,
    stemIds,
    parts = [],
  ) => {
    if (!plan) return true;
    if (!context) return false;
    const sampleRate = context.sampleRate;
    return (
      stretchPlanKey === planKeyFor(plan, sampleRate) &&
      stemIds.every((stemId) =>
        stretchedBuffers.has(stretchVariantKey(stemId, plan, sampleRate)),
      ) &&
      parts.every((part) => {
        const itemPlan = partStretchPlan(part.role, plan);
        return (
          !itemPlan ||
          stretchedBuffers.has(
            stretchVariantKey(partStretchItemId(part.takeId), itemPlan, sampleRate),
          )
        );
      })
    );
  };

  const partTakeBuffer: StemPreviewEngine["partTakeBuffer"] = (takeId, load) => {
    if (disposed) {
      return Promise.reject(new Error("Audio preview engine was disposed."));
    }
    const cached = partTakes.get(takeId);
    if (cached) {
      // Most recently used goes last.
      partTakes.delete(takeId);
      partTakes.set(takeId, cached);
      return cached;
    }
    let audioContext: AudioContext;
    try {
      audioContext = ensureContext();
    } catch (error) {
      return Promise.reject(error);
    }
    const pending = (async () => audioContext.decodeAudioData(await load()))();
    partTakes.set(takeId, pending);
    while (partTakes.size > PREVIEW_PART_TAKE_CACHE_SIZE) {
      const oldest = partTakes.keys().next().value as string;
      partTakes.delete(oldest);
    }
    // A failed fetch/decode is not cached: the next call retries.
    pending.catch(() => {
      if (partTakes.get(takeId) === pending) partTakes.delete(takeId);
    });
    return pending;
  };

  const play: StemPreviewEngine["play"] = async (request) => {
    if (disposed) {
      throw new Error("Audio preview engine was disposed.");
    }
    current?.stop();
    current = null;
    const generation = ++playGeneration;
    const audioContext = ensureContext();
    // resume() is kicked off synchronously so it still counts as part of the
    // user gesture that triggered play.
    const resuming =
      audioContext.state === "suspended" ? audioContext.resume() : null;
    const [decoded] = await Promise.all([
      Promise.all(
        request.stems.map((stem) => loadBuffer(audioContext, stem.stemId)),
      ),
      resuming,
      // Pro punch (#1903 S6b): its worklet module, before the graph is built.
      remixFxHasPunch(normalizeRemixFx(request.effects ?? null))
        ? loadPunchWorklet(audioContext)
        : null,
    ]);
    // A newer play() (or dispose) superseded this one while loading: start
    // nothing and hand back an inert handle.
    if (disposed || generation !== playGeneration || !master) {
      return INERT_HANDLE;
    }
    const output = master.compressor;
    // Structure (#1899): everything below runs in timeline time.
    const structure =
      request.timeline && !isIdentityTimeline(request.timeline)
        ? request.timeline
        : null;
    const duration = structure
      ? structure.durationSec
      : decoded.reduce((longest, buffer) => Math.max(longest, buffer.duration), 0);
    // Clamp the loop to the audio; a degenerate loop plays unlooped.
    const requestedLoop = request.loop ?? null;
    const structureLoop =
      structure && requestedLoop
        ? blockLoopSource(structure.segments, requestedLoop, MIN_LOOP_SECONDS)
        : null;
    const loop: PreviewLoop | null = structure
      ? structureLoop?.loop ?? null
      : requestedLoop &&
          Math.min(requestedLoop.endSec, duration) -
            Math.max(requestedLoop.startSec, 0) >=
            MIN_LOOP_SECONDS
        ? {
            startSec: Math.max(requestedLoop.startSec, 0),
            endSec: Math.min(requestedLoop.endSec, duration),
          }
        : null;
    const requestedOffset = Math.min(
      Math.max(request.offsetSec ?? 0, 0),
      duration,
    );
    const offset = loop ? loopEntryOffset(requestedOffset, loop) : requestedOffset;
    const effects = normalizeRemixFx(request.effects ?? null);
    // Varispeed (#1897): the source plays `speed` source-seconds per
    // context second; pitch follows, like the render.
    const speed = remixFxMaster(effects).speed;
    const bpm = positiveBpm(request.bpm);
    const pitch = remixFxPitch(effects);
    // Tempo/key (#1898): the stretched buffers of this plan, when every
    // audible stem has one; else the varispeed fallback (key shift pending).
    // A muted stem without one is left out (it is silent anyway).
    const stretchPlan = remixFxStretchPlan(effects);
    // AI parts (#1901): placed on the part timeline like the render.
    const partTimeline = request.partTimeline ?? null;
    const requestedParts =
      partTimeline && positiveBpm(partTimeline.grid.bpm) ? request.parts ?? [] : [];
    let stretched: Array<AudioBuffer | null> | null = null;
    // Per part: its buffer and stretch tempo in the stretched path (drums
    // take the tempo only; an identity plan plays the take as is).
    let stretchedParts: Array<{ buffer: AudioBuffer | null; tempo: number }> | null =
      null;
    if (stretchPlan) {
      const sampleRate = audioContext.sampleRate;
      const planReady = stretchPlanKey === planKeyFor(stretchPlan, sampleRate);
      const variants = request.stems.map((stem) =>
        planReady
          ? stretchedBuffers.get(
              stretchVariantKey(stem.stemId, stretchPlan, sampleRate),
            ) ?? null
          : null,
      );
      const partVariants = requestedParts.map((part) => {
        const itemPlan = partStretchPlan(part.role, stretchPlan);
        if (!itemPlan) return { buffer: part.buffer, tempo: 1 };
        return {
          buffer: planReady
            ? stretchedBuffers.get(
                stretchVariantKey(
                  partStretchItemId(part.takeId),
                  itemPlan,
                  sampleRate,
                ),
              ) ?? null
            : null,
          tempo: itemPlan.tempo,
        };
      });
      if (
        request.stems.every((stem, index) => variants[index] || stem.muted) &&
        requestedParts.every((part, index) => partVariants[index].buffer || part.muted)
      ) {
        stretched = variants;
        stretchedParts = partVariants;
      }
    }
    const pendingStretch = stretchPlan !== null && stretched === null;
    // Stretched buffers hold source time t at t ÷ tempo and play at the
    // varispeed rate; the fallback plays the sources at `speed`.
    const tempo = stretched && stretchPlan ? stretchPlan.tempo : 1;
    const sourceRate = stretched ? remixFxVarispeedRate(effects) : speed;
    const joinFadeSeconds = stretchedJoinFadeSeconds(tempo);
    const beatTiming = beatPlayback(effects);

    const sources: AudioBufferSourceNode[] = [];
    const gains = new Map<string, GainNode>();
    const sectionGains = new Map<string, GainNode>();
    let stopped = false;
    let endedCount = 0;
    const startAt = audioContext.currentTime + 0.03;
    // Context time of source timeline 0 in OUTPUT time (#1897): source time
    // t plays at startAt + (t − offset)/speed = timelineZero + t/speed.
    const timelineZero = startAt - offset / speed;
    let frozenPosition: number | null = null;
    let fx: FxGraph | null = null;
    // Effects tail hold (#1897): pending release after the sources ended.
    let tailTimer: ReturnType<typeof setTimeout> | null = null;

    const livePosition = (): number => {
      const linear = sourcePositionAt({
        offsetSec: offset,
        startAt,
        now: audioContext.currentTime,
        speed,
      });
      return loop ? wrapLoopPosition(linear, loop) : Math.min(linear, duration);
    };

    // Structure-only nodes (#1899): per-block join gains, master fade.
    const structureNodes: AudioNode[] = [];
    // Beat (#1902): one source + gain, only with an audible beat.
    const beat = request.beat
      ? beatEntry(audioContext, request.beat, beatTiming.timingSpeed)
      : null;
    const beatPlays = beat !== null && beat.audibleSec > 0;
    let beatState: PreviewBeat | null = request.beat ?? null;
    const beatGain = beatPlays ? audioContext.createGain() : null;

    // AI parts (#1901): what each part plays — its (stretched) buffer, the
    // tempo that buffer is stretched by, its source rate and its spans.
    // A muted part without its stretched buffer sits this play out.
    const partStates = new Map<string, PreviewPartState>(
      requestedParts.map((part) => [
        part.partId,
        { partId: part.partId, gainDb: part.gainDb, muted: part.muted },
      ]),
    );
    const partPlays = requestedParts.flatMap((part, index) => {
      const variant = stretchedParts ? stretchedParts[index] : null;
      const buffer = variant ? variant.buffer : part.buffer;
      if (!buffer || !partTimeline) return [];
      const spans = partPlacementSpans(
        part,
        partTimeline.grid,
        partTimeline.segments,
        partLengthSeconds(partTimeline.grid.bpm as number, part.bars),
      );
      if (spans.length === 0) return [];
      return [
        {
          part,
          buffer,
          tempo: variant ? variant.tempo : 1,
          rate: stretchedParts ? sourceRate : speed,
          spans,
          gain: audioContext.createGain(),
        },
      ];
    });
    const partGains = new Map(partPlays.map((play) => [play.part.partId, play.gain]));
    const partNodes: AudioNode[] = [];

    const releaseNodes = () => {
      for (const source of sources) source.disconnect();
      for (const gain of gains.values()) gain.disconnect();
      for (const gain of sectionGains.values()) gain.disconnect();
      for (const node of fx?.nodes ?? []) node.disconnect();
      for (const stage of fx?.pro.values() ?? []) disposeStemProStage(stage);
      for (const node of structureNodes) node.disconnect();
      beatGain?.disconnect();
      for (const gain of partGains.values()) gain.disconnect();
      for (const node of partNodes) node.disconnect();
    };

    const scheduleSections = (stems: PreviewStemState[], now: number) => {
      for (const stem of stems) {
        const sectionGain = sectionGains.get(stem.stemId);
        if (!sectionGain) continue;
        if (loop) {
          // Loops are single sections: hold the loop-midpoint gain.
          const param = sectionGain.gain;
          param.cancelScheduledValues(now);
          param.setValueAtTime(
            sectionGainAt(
              stem.activeIntervals,
              (loop.startSec + loop.endSec) / 2,
            ),
            now,
          );
        } else if (offset === 0 && now === startAt) {
          // From-zero start: the original envelope (in output time).
          scheduleSectionEnvelope(
            sectionGain.gain,
            outputTimeIntervals(stem.activeIntervals, speed),
            startAt,
          );
        } else {
          scheduleSectionEnvelopeFrom(
            sectionGain.gain,
            outputTimeIntervals(stem.activeIntervals, speed),
            timelineZero,
            now - timelineZero,
            now,
          );
        }
      }
    };

    const handle: StemArrangementPreviewHandle = {
      update(stems, soloStemId, referenceStemId = null, nextBeat, nextParts) {
        for (const stem of stems) {
          const gain = gains.get(stem.stemId);
          if (gain) {
            gain.gain.value = stemPreviewGain(stem, soloStemId, referenceStemId);
          }
        }
        if (nextBeat !== undefined) beatState = nextBeat;
        if (beatGain) {
          beatGain.gain.value = beatPreviewGain(
            beatState,
            soloStemId,
            referenceStemId,
          );
        }
        for (const next of nextParts ?? []) {
          if (partStates.has(next.partId)) {
            partStates.set(next.partId, {
              partId: next.partId,
              gainDb: next.gainDb,
              muted: next.muted,
            });
          }
        }
        for (const [partId, gain] of partGains) {
          gain.gain.value = partPreviewGain(
            partStates.get(partId),
            soloStemId,
            referenceStemId,
          );
        }
      },
      stop() {
        if (stopped) return;
        // A stop during the effects tail releases immediately.
        if (tailTimer !== null) {
          clearTimeout(tailTimer);
          tailTimer = null;
        }
        frozenPosition = livePosition();
        stopped = true;
        for (const source of sources) {
          try {
            source.stop();
          } catch {
            // Already stopped.
          }
        }
        releaseNodes();
        if (current === handle) current = null;
      },
      level: () => (stopped ? SILENT_LEVEL : level()),
      position: () => frozenPosition ?? livePosition(),
      duration: () => duration,
      updateSections(stems) {
        if (stopped) return;
        scheduleSections(stems, Math.max(audioContext.currentTime, startAt));
      },
      updateEffects(nextEffects, nextBpm = null) {
        if (stopped) return "applied";
        const normalized = normalizeRemixFx(nextEffects);
        if (!fx) return normalized === null ? "applied" : "restart";
        const nextPitch = remixFxPitch(normalized);
        const graph = fx;
        if (
          remixFxMaster(normalized).speed !== fx.speed ||
          positiveBpm(nextBpm) !== fx.bpm ||
          // Tempo/key (#1898) pick the buffers and the beat timing.
          nextPitch.keepPitch !== pitch.keepPitch ||
          nextPitch.semitones !== pitch.semitones ||
          // Pro (#1903): a band or pan turned on needs its node.
          [...fx.stems.keys()].some(
            (stemId) =>
              !stemProStageCovers(graph.pro.get(stemId), normalized, stemId),
          )
        ) {
          return "restart";
        }
        applyFxValues(fx, normalized);
        return "applied";
      },
      stretchPending: () => pendingStretch,
    };

    // Effects graph (#1897), only when a recipe is set: per stem
    // section gain → tone → echo (dry + 4 explicit taps) → master bus, plus
    // a reverb send into one shared convolver → master bus; then master
    // bus → master tone → warmth → limiter. Every stage is built with
    // bypass gains so live edits never change the topology.
    // Master fade (#1899), structure only: after the master bus sum (reverb
    // return included), before master tone; straight into the limiter
    // without effects.
    let masterFade: GainNode | null = null;
    if (structure) {
      masterFade = audioContext.createGain();
      structureNodes.push(masterFade);
    }
    // Build-ups (#1908), structure only: right after the master fade. A dry
    // gain plus a high-pass → wet gain path, summed; only built when the
    // timeline has build-ups, so other graphs are unchanged.
    let buildUpStage: {
      dry: GainNode;
      wet: GainNode;
      filter: BiquadFilterNode;
      out: GainNode;
    } | null = null;
    if (masterFade && (structure?.buildUps?.length ?? 0) > 0) {
      const dry = audioContext.createGain();
      const wet = audioContext.createGain();
      const out = audioContext.createGain();
      const filter = audioContext.createBiquadFilter();
      filter.type = "highpass";
      // WebAudio's lowpass/highpass Q is in dB; see biquadQDb.
      filter.Q.value = biquadQDb(REMIX_BUILDUP_FILTER_Q);
      filter.frequency.value = REMIX_BUILDUP_START_HZ;
      wet.gain.value = 0;
      masterFade.connect(dry);
      masterFade.connect(filter);
      filter.connect(wet);
      dry.connect(out);
      wet.connect(out);
      structureNodes.push(dry, wet, filter, out);
      buildUpStage = { dry, wet, filter, out };
    }
    const masterFadeOut: AudioNode | null = buildUpStage?.out ?? masterFade;
    let stemInput: (stemId: string) => AudioNode = () => masterFade ?? output;
    if (masterFadeOut && !effects) masterFadeOut.connect(output);
    if (effects) {
      const nodes: AudioNode[] = [];
      const masterBus = audioContext.createGain();
      const convolver = audioContext.createConvolver();
      convolver.normalize = false;
      convolver.buffer = reverbBuffer(audioContext);
      convolver.connect(masterBus);
      nodes.push(masterBus, convolver);
      if (masterFade) masterBus.connect(masterFade);
      const masterTone = createToneStage(
        audioContext,
        masterFadeOut ?? masterBus,
        nodes,
      );
      const warmthDry = audioContext.createGain();
      const warmthPre = audioContext.createGain();
      const shaper = audioContext.createWaveShaper();
      const warmthWet = audioContext.createGain();
      shaper.oversample = "none";
      warmthPre.gain.value = 1 / PREVIEW_WARMTH_INPUT_RANGE;
      masterTone.output.connect(warmthDry).connect(output);
      masterTone.output
        .connect(warmthPre)
        .connect(shaper)
        .connect(warmthWet)
        .connect(output);
      nodes.push(warmthDry, warmthPre, shaper, warmthWet);

      // Tap spacing depends only on bpm and speed, fixed for this play.
      const spacing = echoTapSpacing(bpm, speed);
      const stemChains = new Map<string, StemFxChain>();
      const stemInputs = new Map<string, AudioNode>();
      // Pro stages (#1903): only for stems with Pro fields at play.
      const proStages = new Map<string, StemProStage>();
      for (const stem of request.stems) {
        if (proStages.has(stem.stemId)) continue;
        const stage = createStemProStage(audioContext, effects, stem.stemId, nodes);
        if (stage) proStages.set(stem.stemId, stage);
      }
      for (const stem of request.stems) {
        if (stemChains.has(stem.stemId)) continue;
        const input = audioContext.createGain();
        nodes.push(input);
        const tone = createToneStage(audioContext, input, nodes);
        const echoOut = audioContext.createGain();
        tone.output.connect(echoOut); // dry
        const tapGains: GainNode[] = [];
        for (let k = 1; k <= REMIX_FX_ECHO_TAPS; k += 1) {
          const delay = audioContext.createDelay(k * spacing + 0.01);
          delay.delayTime.value = k * spacing;
          const tapGain = audioContext.createGain();
          tone.output.connect(delay).connect(tapGain).connect(echoOut);
          tapGains.push(tapGain);
          nodes.push(delay, tapGain);
        }
        const send = audioContext.createGain();
        echoOut.connect(masterBus);
        echoOut.connect(send).connect(convolver);
        nodes.push(echoOut, send);
        stemChains.set(stem.stemId, { tone, tapGains, send });
        stemInputs.set(stem.stemId, input);
      }
      let beatSend: GainNode | null = null;
      if (beatGain) {
        // The beat joins the master bus with its own reverb send (#1902).
        beatSend = audioContext.createGain();
        beatGain.connect(masterBus);
        beatGain.connect(beatSend).connect(convolver);
        nodes.push(beatSend);
      }
      // AI parts (#1901) join the master bus with their own reverb sends.
      const partSends: GainNode[] = [];
      for (const gain of partGains.values()) {
        const send = audioContext.createGain();
        gain.connect(masterBus);
        gain.connect(send).connect(convolver);
        partSends.push(send);
        nodes.push(send);
      }
      fx = {
        stems: stemChains,
        pro: proStages,
        beatSend,
        partSends,
        masterTone,
        warmthDry,
        warmthWet,
        shaper,
        nodes,
        tailSeconds: 0,
        speed,
        bpm,
      };
      applyFxValues(fx, effects);
      stemInput = (stemId) => stemInputs.get(stemId) ?? masterBus;
    } else {
      beatGain?.connect(masterFade ?? output);
      for (const gain of partGains.values()) gain.connect(masterFade ?? output);
    }

    // Pro (#1903): gain → [EQ → up-mix → pan] → section gain, so the Pro
    // stages sit where the render puts them (before the section gate).
    // Automation (#2541): level → low-pass → high-pass after the Pro stage,
    // before the section gain; one stage per stem, scheduled once per play.
    const automationTiming = { startAt, offsetOutSec: offset / speed };
    const automationStages = new Map<string, AutomationStage | null>();
    const automationStageFor = (stemId: string): AutomationStage | null => {
      if (!automationStages.has(stemId)) {
        automationStages.set(
          stemId,
          createAutomationStage(
            audioContext,
            automationAtSpeed(request.automation?.[stemId], speed),
            automationTiming,
            structureNodes,
          ),
        );
      }
      return automationStages.get(stemId) ?? null;
    };
    const connectThroughPro = (
      stemId: string,
      gain: GainNode,
      sectionGain: GainNode,
    ): GainNode => {
      const stage = fx?.pro.get(stemId);
      const automationStage = automationStageFor(stemId);
      const into = automationStage ?? null;
      if (stage) {
        gain.connect(stage.input);
        stage.output.connect(into ? into.input : sectionGain);
      } else {
        gain.connect(into ? into.input : sectionGain);
      }
      if (into) into.output.connect(sectionGain);
      return sectionGain;
    };
    const onSourceEnded = () => {
      endedCount += 1;
      // A looping preview only ends through stop().
      if (!loop && !stopped && tailTimer === null && endedCount >= sources.length) {
        const finish = () => {
          tailTimer = null;
          if (stopped) return;
          frozenPosition = livePosition();
          stopped = true;
          releaseNodes();
          if (current === handle) current = null;
          request.onEnded?.();
        };
        // Like the render (#1897), keep the graph connected until the
        // reverb/echo tail has rung out; the playhead holds at the end
        // (position clamps to the duration) meanwhile.
        const tail = fx?.tailSeconds ?? 0;
        if (tail > 0) {
          tailTimer = setTimeout(finish, tail * 1000);
        } else {
          finish();
        }
      }
    };
    // Deferred source starts, run after the envelopes are scheduled.
    const starts: Array<() => void> = [];
    const timing = { startAt, offsetSec: offset, speed };

    request.stems.forEach((stem, index) => {
      const buffer = stretched ? stretched[index] : decoded[index];
      // A muted stem without its stretched buffer sits this play out.
      if (!buffer) return;
      if (structure) {
        // One buffer source per block (#1899): no audio copies, flat memory.
        const gain = audioContext.createGain();
        const sectionGain = audioContext.createGain();
        connectThroughPro(stem.stemId, gain, sectionGain).connect(
          stemInput(stem.stemId),
        );
        gains.set(stem.stemId, gain);
        sectionGains.set(stem.stemId, sectionGain);
        if (structureLoop) {
          // A block loop cycles the block's source range on one source.
          const source = audioContext.createBufferSource();
          source.buffer = buffer;
          source.loop = true;
          const range = stretchedSpan(
            {
              startSec: structureLoop.srcLoopStartSec,
              endSec: structureLoop.srcLoopEndSec,
            },
            tempo,
          );
          source.loopStart = range.startSec;
          source.loopEnd = range.endSec;
          if (sourceRate !== 1) source.playbackRate.value = sourceRate;
          source.connect(gain);
          source.onended = onSourceEnded;
          sources.push(source);
          const entry = stretchedSourceSec(
            structureLoop.segment.srcStartSec +
              (offset - structureLoop.segment.outStartSec),
            tempo,
          );
          starts.push(() => source.start(startAt, entry));
          return;
        }
        for (const block of planBlockSources(structure.segments, timing)) {
          const plan = stretchedBlockPlan(block, tempo);
          const source = audioContext.createBufferSource();
          source.buffer = buffer;
          if (sourceRate !== 1) source.playbackRate.value = sourceRate;
          if (plan.fadeIn || plan.fadeOut) {
            // Click-free join: a small per-block gain, only where flagged.
            const joinGain = audioContext.createGain();
            scheduleJoinFades(joinGain.gain, plan, timing, joinFadeSeconds);
            source.connect(joinGain).connect(gain);
            structureNodes.push(joinGain);
          } else {
            source.connect(gain);
          }
          source.onended = onSourceEnded;
          sources.push(source);
          starts.push(() =>
            source.start(plan.whenSec, plan.offsetSec, plan.durationSec),
          );
        }
        return;
      }
      const source = audioContext.createBufferSource();
      const gain = audioContext.createGain();
      // Section envelope (#1314) lives on its own node so scheduled
      // automation and live manual-gain updates never conflict.
      const sectionGain = audioContext.createGain();
      source.buffer = buffer;
      if (loop) {
        // Stems of one separation share a length; a shorter stem would wrap
        // at its own end (the browser clamps loopEnd to the buffer).
        const range = stretchedSpan(loop, tempo);
        source.loop = true;
        source.loopStart = range.startSec;
        source.loopEnd = range.endSec;
      }
      if (sourceRate !== 1) source.playbackRate.value = sourceRate;
      source.connect(gain);
      connectThroughPro(stem.stemId, gain, sectionGain).connect(
        stemInput(stem.stemId),
      );
      source.onended = onSourceEnded;
      sources.push(source);
      gains.set(stem.stemId, gain);
      sectionGains.set(stem.stemId, sectionGain);
      starts.push(() => source.start(startAt, stretchedSourceSec(offset, tempo)));
    });

    if (beat && beatGain) {
      // Already in timeline time (output time with keepPitch, #1898): one
      // source from the offset, never structure-scheduled; it loops with
      // the timeline loop.
      const { timingSpeed, rate } = beatTiming;
      const beatSec = (sec: number) => sec / timingSpeed;
      const source = audioContext.createBufferSource();
      source.buffer = beat.buffer;
      if (rate !== 1) source.playbackRate.value = rate;
      source.connect(beatGain);
      source.onended = onSourceEnded;
      sources.push(source);
      if (loop) {
        source.loop = true;
        source.loopStart = beatSec(loop.startSec);
        source.loopEnd = beatSec(loop.endSec);
        starts.push(() => source.start(startAt, beatSec(offset)));
      } else {
        const remaining = Math.max(0, beat.audibleSec - beatSec(offset));
        starts.push(() => source.start(startAt, beatSec(offset), remaining));
      }
    }

    for (const play of partPlays) {
      if (loop) {
        // A timeline loop cycles the part's audio over that loop: its
        // frames (one loop, within one block) on one looping source.
        const channels = partLoopChannels(
          Array.from({ length: play.buffer.numberOfChannels }, (_, c) =>
            play.buffer.getChannelData(c),
          ),
          play.buffer.sampleRate,
          play.spans,
          loop,
          play.tempo,
        );
        if (!channels) continue;
        const loopBuffer = audioContext.createBuffer(
          channels.length,
          channels[0].length,
          play.buffer.sampleRate,
        );
        channels.forEach((channel, c) =>
          loopBuffer.copyToChannel(channel as Float32Array<ArrayBuffer>, c),
        );
        const source = audioContext.createBufferSource();
        source.buffer = loopBuffer;
        source.loop = true;
        source.loopStart = 0;
        source.loopEnd = loopBuffer.duration;
        if (play.rate !== 1) source.playbackRate.value = play.rate;
        source.connect(play.gain);
        source.onended = onSourceEnded;
        sources.push(source);
        starts.push(() =>
          source.start(startAt, (offset - loop.startSec) / play.tempo),
        );
        continue;
      }
      const plans = planPartSources(play.spans, {
        ...timing,
        tempo: play.tempo,
        loopBufferSec: play.buffer.duration,
      });
      for (const plan of plans) {
        // One looping source per span, from loop phase 0 at the span start.
        const source = audioContext.createBufferSource();
        source.buffer = play.buffer;
        source.loop = true;
        source.loopStart = 0;
        source.loopEnd = play.buffer.duration;
        if (play.rate !== 1) source.playbackRate.value = play.rate;
        if (plan.fade) {
          const fadeGain = audioContext.createGain();
          fadeGain.gain.setValueAtTime(1, plan.fade.startSec);
          fadeGain.gain.linearRampToValueAtTime(0, plan.fade.endSec);
          source.connect(fadeGain).connect(play.gain);
          partNodes.push(fadeGain);
        } else {
          source.connect(play.gain);
        }
        source.onended = onSourceEnded;
        sources.push(source);
        starts.push(() => {
          source.start(plan.whenSec, plan.phaseSec);
          source.stop(plan.stopSec);
        });
      }
    }

    handle.update(
      request.stems,
      request.soloStemId,
      request.referenceStemId ?? null,
    );
    // Envelopes follow the arrangement at start; `updateSections` re-schedules
    // them live when cells change during playback (#1879).
    scheduleSections(request.stems, startAt);
    if (masterFade) {
      if (loop) {
        // Loops audition the block's audio; fades play in linear playback.
        masterFade.gain.setValueAtTime(1, startAt);
      } else {
        scheduleMasterFades(masterFade.gain, structure?.masterFades ?? [], timing);
      }
    }
    if (buildUpStage) {
      if (loop) {
        // Like the fades: a loop auditions the block's audio, unprocessed.
        buildUpStage.dry.gain.setValueAtTime(1, startAt);
        buildUpStage.wet.gain.setValueAtTime(0, startAt);
      } else {
        scheduleBuildUps(
          {
            dry: buildUpStage.dry.gain,
            wet: buildUpStage.wet.gain,
            frequency: buildUpStage.filter.frequency,
          },
          buildUpOutputRamps(structure?.buildUps ?? [], speed),
          timing,
        );
      }
    }
    for (const start of starts) start();
    current = handle;
    return handle;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    current?.stop();
    current = null;
    buffers.clear();
    decodedBuffers.clear();
    master?.compressor.disconnect();
    master?.analyser.disconnect();
    master?.output.disconnect();
    master = null;
    meterData = null;
    reverbImpulse = null;
    beatCache = null;
    stretchPool?.dispose();
    stretchPool = null;
    stretchPlanKey = null;
    stretchJobs.clear();
    stretchedBuffers.clear();
    partTakes.clear();
    const closing = context;
    context = null;
    void closing?.close().catch(() => undefined);
  };

  const setOutputVolume = (gain: number) => {
    outputVolume = clampOutputVolume(gain);
    if (!master || !context) return;
    const param = master.output.gain;
    // A short glide keeps a dragged slider free of zipper clicks.
    param.cancelScheduledValues(context.currentTime);
    param.setTargetAtTime(
      outputVolume,
      context.currentTime,
      PREVIEW_OUTPUT_VOLUME_SMOOTHING_SECONDS,
    );
  };

  return {
    play,
    preload,
    bufferDuration,
    decode,
    beatBuffer,
    prepareStretch,
    setConforms,
    stretchReady,
    partTakeBuffer,
    setOutputVolume,
    dispose,
  };
}

/** Time constant of the listening-volume glide (#1910). */
export const PREVIEW_OUTPUT_VOLUME_SMOOTHING_SECONDS = 0.015;

/** Output volume gain on 0..1; non-finite values play at unity. */
export function clampOutputVolume(gain: number): number {
  if (!Number.isFinite(gain)) return 1;
  return Math.min(1, Math.max(0, gain));
}
