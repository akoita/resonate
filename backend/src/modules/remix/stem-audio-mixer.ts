import { Injectable, Logger } from "@nestjs/common";
import { mkdtemp, readFile, rename, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { prisma } from "../../db/prisma";
import { EncryptionService, RenderDecryptionError } from "../encryption/encryption.service";
import { StorageProvider } from "../storage/storage_provider";
import {
  RemixGenerationProviderError,
  type RemixRenderMetadata,
  type StemArrangementEntry,
  type StemRenderAuthorization,
} from "./remix-generation.provider";
import {
  panGains,
  remixFxSpeed,
  remixFxStretchPlan,
  remixFxVarispeedRate,
  writeImpulseWav,
  type RemixFxRecipe,
  type RemixRenderFx,
} from "./remix-fx";
import type { RemixRenderStructure } from "./remix-structure";
import {
  beatTimingAtSpeed,
  REMIX_BEAT_RENDER_SAMPLE_RATE,
  writeBeatWav,
  type RemixRenderBeat,
} from "./remix-beat";
import {
  decodePartTakeLoop,
  partLengthSeconds,
  partPlacementSpans,
  renderedPartLineage,
  writePartTrackWav,
  type RemixRenderParts,
} from "./remix-parts";
import { REMIX_AUTOMATION_DSP_VERSION } from "./remix-automation";
import {
  newRemixWatermarkToken,
  REMIX_WATERMARK_SCHEME,
  REMIX_WATERMARK_SCHEME_VERSION,
  type RemixRenderWatermark,
  type RemixRenderWatermarkMetadata,
  RemixWatermarkEmbedder,
  embedWatermarkWithRetry,
} from "./remix-watermark";
import type {
  AudioBufferMixInput,
  MarkedGeneratedAudio,
  MixedAudioBuffers,
  MixedStemAudio,
  StemAudioMixer,
  StemMixFfmpegFx,
  StemMixFfmpegInput,
  StemMixOptions,
} from "./stem-mix-types";
import {
  FFMPEG_TIMEOUT_MS,
  conformMixInputs,
  execFileAsync,
  mixInputStretchStage,
  probeAudioChannels,
  resolveAfirUnityGainOptions,
  stretchMixInputs,
} from "./stem-mix-conform";
import {
  REMIX_RENDER_AUDIO_POLICY,
  REMIX_STEM_TAP_AUDIO_POLICY,
  buildMasterEncodeArgs,
  buildStemMixFfmpegArgs,
  buildStemTapEncodeArgs,
  isGeneratedAudioInput,
  stemMixReverbSends,
  unmarkedGeneratedAudioError,
  watermarkErrorMessage,
} from "./stem-mix-filters";
import { type RenderedPartsRecord, renderMetadata, stemTapLayer } from "./stem-mix-metadata";

export const STEM_AUDIO_MIXER = "STEM_AUDIO_MIXER";

// Re-exported for back-compat: the canonical definition lives in the provider
// boundary so RemixGenerationInput and the mixer share one type.
export type { StemArrangementEntry };

@Injectable()
export class FfmpegStemAudioMixer implements StemAudioMixer {
  private readonly logger = new Logger(FfmpegStemAudioMixer.name);

  constructor(
    private readonly storageProvider: StorageProvider,
    private readonly encryptionService: EncryptionService,
    /**
     * #2573: absent when no watermark key is configured. Optional plain class
     * type, not `| null` (#2492 guard); the module builds this class through a
     * factory.
     */
    private readonly watermarkEmbedder?: RemixWatermarkEmbedder,
  ) {}

  async mixUnmutedStems(
    stems: StemArrangementEntry[],
    authorization: StemRenderAuthorization,
    fx?: RemixRenderFx,
    structure?: RemixRenderStructure,
    beat?: RemixRenderBeat,
    parts?: RemixRenderParts,
    options?: StemMixOptions,
  ): Promise<MixedStemAudio> {
    return this.mixStemArrangement(
      stems,
      [],
      authorization,
      true,
      fx,
      structure,
      beat,
      parts,
      options,
    );
  }

  async mixUnmutedStemsWithAudioBuffers(
    stems: StemArrangementEntry[],
    inputs: AudioBufferMixInput[],
    authorization: StemRenderAuthorization,
    fx?: RemixRenderFx,
    structure?: RemixRenderStructure,
    beat?: RemixRenderBeat,
    parts?: RemixRenderParts,
    options?: Pick<StemMixOptions, "watermark">,
  ): Promise<MixedAudioBuffers> {
    return this.mixStemArrangement(
      stems,
      inputs,
      authorization,
      false,
      fx,
      structure,
      beat,
      parts,
      options,
    );
  }

  private async mixStemArrangement(
    stems: StemArrangementEntry[],
    additionalInputs: AudioBufferMixInput[],
    authorization: StemRenderAuthorization,
    stemOnly: true,
    fx?: RemixRenderFx,
    structure?: RemixRenderStructure,
    beat?: RemixRenderBeat,
    parts?: RemixRenderParts,
    options?: StemMixOptions,
  ): Promise<MixedStemAudio>;
  private async mixStemArrangement(
    stems: StemArrangementEntry[],
    additionalInputs: AudioBufferMixInput[],
    authorization: StemRenderAuthorization,
    stemOnly: false,
    fx?: RemixRenderFx,
    structure?: RemixRenderStructure,
    beat?: RemixRenderBeat,
    parts?: RemixRenderParts,
    options?: Pick<StemMixOptions, "watermark">,
  ): Promise<MixedAudioBuffers>;
  private async mixStemArrangement(
    stems: StemArrangementEntry[],
    additionalInputs: AudioBufferMixInput[],
    authorization: StemRenderAuthorization,
    stemOnly: boolean,
    fx?: RemixRenderFx,
    structure?: RemixRenderStructure,
    renderBeat?: RemixRenderBeat,
    renderParts?: RemixRenderParts,
    options?: StemMixOptions,
  ): Promise<MixedStemAudio | MixedAudioBuffers> {
    const label = authorization.remixProjectId;
    const stemTaps = options?.stemTaps;
    // #2573: one token per render job covers the master and every stem tap.
    const embedder = options?.watermark ? (this.watermarkEmbedder ?? null) : null;
    const watermarkToken = embedder ? newRemixWatermarkToken() : null;
    // A muted beat (#1902) is skipped entirely: the graph and metadata are
    // identical to a render without a beat.
    const beat = renderBeat && !renderBeat.beat.muted ? renderBeat : undefined;
    // A stem whose section mask disables every section ([]) is effectively
    // muted (#1314); undefined/null intervals mean fully active.
    const activeStems = stems.filter(
      (stem) =>
        !stem.muted &&
        !(stem.activeIntervals && stem.activeIntervals.length === 0),
    );
    if (activeStems.length === 0) {
      throw new RemixGenerationProviderError(
        "invalid_input",
        "All stems are muted; unmute at least one stem to render a mix.",
        false,
      );
    }

    const stemRows = await prisma.stem.findMany({
      where: { id: { in: activeStems.map((stem) => stem.stemId) } },
      select: {
        id: true,
        uri: true,
        data: true,
        isEncrypted: true,
        encryptionMetadata: true,
      },
    });
    const rowsById = new Map(stemRows.map((row) => [row.id, row]));
    const missing = activeStems.filter((stem) => !rowsById.has(stem.stemId));
    if (missing.length > 0) {
      throw new RemixGenerationProviderError(
        "invalid_input",
        `Stems not found: ${missing.map((stem) => stem.stemId).join(", ")}`,
        false,
      );
    }

    const workDir = await mkdtemp(join(tmpdir(), "remix-mix-"));
    try {
      const ffmpegInputs: StemMixFfmpegInput[] = [];
      for (const stem of activeStems) {
        const row = rowsById.get(stem.stemId)!;
        const audio = await this.loadStemAudio(row, authorization);
        if (!audio) {
          throw new RemixGenerationProviderError(
            "invalid_input",
            `Audio for stem ${stem.stemId} is unavailable.`,
            false,
          );
        }
        const inputPath = join(workDir, `stem-${ffmpegInputs.length}.audio`);
        await writeFile(inputPath, audio);
        ffmpegInputs.push({
          path: inputPath,
          gainDb: stem.gainDb ?? 0,
          activeIntervals: stem.activeIntervals ?? null,
          fxStemId: stem.stemId,
          ...(stem.automation ? { automation: stem.automation } : {}),
          ...(stem.conform ? { conform: stem.conform } : {}),
        });
      }
      for (const input of additionalInputs) {
        const inputPath = join(
          workDir,
          `input-${ffmpegInputs.length}${extensionForMimeType(input.mimeType)}`,
        );
        await writeFile(inputPath, input.buffer);
        ffmpegInputs.push({
          path: inputPath,
          gainDb: input.gainDb ?? 0,
          aiLayer: true,
        });
      }
      // #1901: every audible AI part becomes one timeline-time track, BEFORE
      // the stretch stage (parts take the tempo stretch like stems).
      const partsRecord = renderParts
        ? await this.addPartInputs(renderParts, ffmpegInputs, workDir, label)
        : undefined;
      if (ffmpegInputs.some((input) => input.conform)) {
        // Mashups (#2559): B's stems are first fitted to A's tempo, key and
        // bars, so everything after treats them as A-time stems.
        const conformStarted = Date.now();
        const conformed = await conformMixInputs(
          ffmpegInputs,
          workDir,
          (message) => this.logger.error(`${label}: ${message}`),
        );
        this.logger.log(
          `[mix] ${label}: fitted ${conformed} second-source stems to the lead grid in ${Date.now() - conformStarted}ms`,
        );
      }
      const stretchPlan = fx ? remixFxStretchPlan(fx.effects) : null;
      if (stretchPlan) {
        // #1898: every source stem and AI layer is time-stretched / pitch-
        // shifted before the graph, replacing its input file. AI parts take
        // a per-input stage (drums: tempo only, #1901).
        const stretchStarted = Date.now();
        const stageOf = (input: StemMixFfmpegInput) =>
          mixInputStretchStage(input, stretchPlan);
        await stretchMixInputs(ffmpegInputs, workDir, stageOf, (message) =>
          this.logger.error(`${label}: ${message}`),
        );
        const stretched = ffmpegInputs.filter((input) => stageOf(input)).length;
        this.logger.log(
          `[mix] ${label}: time-stretched ${stretched} inputs (tempo ${stretchPlan.tempo}, ${stretchPlan.semitones} st) in ${Date.now() - stretchStarted}ms`,
        );
      }
      if (fx) {
        // #1903: a Pro pan needs to know a mono stem (explicit unity
        // up-mix); only such stems are probed, after any stretch replaced
        // the file.
        await this.probePannedStemChannels(ffmpegInputs, fx.effects, label);
      }
      if (beat) {
        // #1902: the beat is synthesized over the (structured) timeline at
        // 48 kHz and streamed to a WAV in this render's temp dir. With
        // keepPitch (#1898) it is synthesized in output time instead (hits ÷
        // speed, no varispeed) and never transposed.
        const beatPath = join(workDir, "beat.wav");
        const beatStarted = Date.now();
        const beatTiming =
          fx && remixFxVarispeedRate(fx.effects) !== remixFxSpeed(fx.effects)
            ? beatTimingAtSpeed(
                beat.grid,
                beat.segments,
                remixFxSpeed(fx.effects),
              )
            : { grid: beat.grid, segments: beat.segments };
        const { frames } = await writeBeatWav(
          beatPath,
          beat.beat,
          beatTiming.grid,
          beatTiming.segments,
        );
        this.logger.log(
          `[mix] ${label}: synthesized a ${(frames / REMIX_BEAT_RENDER_SAMPLE_RATE).toFixed(1)}s beat track in ${Date.now() - beatStarted}ms`,
        );
        ffmpegInputs.push({
          path: beatPath,
          gainDb: beat.beat.gainDb,
          beat: true,
        });
      }

      const outputPath = join(workDir, "mix.mp3");
      // #2573: with a watermark, ffmpeg writes the PCM master, the mark goes
      // on it, then one MP3 encode (see encodeWatermarkedMaster).
      const mixPath = embedder ? join(workDir, "mix.wav") : outputPath;
      let ffmpegFx: StemMixFfmpegFx | undefined;
      if (fx) {
        // #1897: the reverb IR is code-generated (deterministic, unlicensed)
        // and only written when some input actually sends to the bus.
        const needsImpulse = stemMixReverbSends(ffmpegInputs, fx.effects).some(
          (wet) => wet > 0,
        );
        const impulsePath = needsImpulse
          ? join(workDir, "reverb-ir.wav")
          : null;
        if (impulsePath) await writeImpulseWav(impulsePath);
        ffmpegFx = {
          effects: fx.effects,
          bpm: fx.bpm,
          impulsePath,
          ...(needsImpulse
            ? { afirOptions: await resolveAfirUnityGainOptions(this.logger) }
            : {}),
        };
      }
      // #2550: one pre-master stem file per input, named by input order.
      const stemOutputs = stemTaps
        ? ffmpegInputs.map((_, index) =>
            join(workDir, `stem-out-${index}${REMIX_STEM_TAP_AUDIO_POLICY.extension}`),
          )
        : null;
      const args = stemOutputs
        ? buildStemMixFfmpegArgs(
            ffmpegInputs,
            mixPath,
            ffmpegFx,
            structure ?? null,
            stemOutputs,
          )
        : structure
        ? buildStemMixFfmpegArgs(ffmpegInputs, mixPath, ffmpegFx, structure)
        : buildStemMixFfmpegArgs(ffmpegInputs, mixPath, ffmpegFx);
      const started = Date.now();
      try {
        // The FLAC encodes add work to the same pass: twice the budget.
        await execFileAsync("ffmpeg", args, {
          timeout: stemOutputs ? FFMPEG_TIMEOUT_MS * 2 : FFMPEG_TIMEOUT_MS,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(`ffmpeg mix failed for ${label}: ${message}`);
        throw new RemixGenerationProviderError(
          "provider_unavailable",
          "The stems could not be mixed. Please try again later.",
          true,
        );
      }
      this.logger.log(
        `[mix] ${label}: mixed ${ffmpegInputs.length} stems in ${Date.now() - started}ms`,
      );

      let watermark: RemixRenderWatermark | undefined;
      let watermarkMetadata: RemixRenderWatermarkMetadata | undefined;
      if (options?.watermark && !embedder) {
        watermarkMetadata = { status: "none", reason: "no_key" };
      }
      if (embedder && watermarkToken) {
        // #2602: a render with a generated layer or an AI part contains
        // generated audio, so it must not ship unmarked.
        const embedded = await this.encodeWatermarkedMaster(
          embedder,
          workDir,
          mixPath,
          outputPath,
          watermarkToken,
          label,
          ffmpegInputs.some(isGeneratedAudioInput),
        );
        watermarkMetadata = embedded
          ? {
              status: "embedded",
              scheme: REMIX_WATERMARK_SCHEME,
              schemeVersion: REMIX_WATERMARK_SCHEME_VERSION,
              strength: embedder.strength,
              keyId: embedder.keyId,
            }
          : { status: "none", reason: "embed_failed" };
        if (embedded) {
          watermark = {
            token: watermarkToken,
            scheme: REMIX_WATERMARK_SCHEME,
            schemeVersion: REMIX_WATERMARK_SCHEME_VERSION,
            strength: embedder.strength,
            keyId: embedder.keyId,
            stemIndexes: [],
          };
        }
      }
      const buffer = await readFile(outputPath);
      if (stemTaps && stemOutputs) {
        let stemsFailed = 0;
        // One at a time, before the temp dir goes: the sink uploads each.
        for (const [index, input] of ffmpegInputs.entries()) {
          // #2573: the same token goes into each stem on its own, so every
          // stem file carries a readable mark. Only when the master has it.
          if (watermark && embedder) {
            const ok = await this.watermarkStemTap(
              embedder,
              workDir,
              stemOutputs[index],
              watermark.token,
              index,
              label,
              isGeneratedAudioInput(input),
            );
            if (ok) watermark.stemIndexes.push(index);
            else stemsFailed += 1;
          }
          await stemTaps(stemTapLayer(input, index), stemOutputs[index]);
        }
        if (watermark && watermarkMetadata?.status === "embedded") {
          watermarkMetadata = {
            ...watermarkMetadata,
            stemsEmbedded: watermark.stemIndexes.length,
            ...(stemsFailed > 0 ? { stemsFailed } : {}),
          };
        }
      }
      const automationStemIds = ffmpegInputs
        .filter((input) => input.automation && input.fxStemId)
        .map((input) => input.fxStemId!);
      const metadata: RemixRenderMetadata = {
        ...renderMetadata(
          ffmpegInputs.length,
          activeStems.length,
          fx,
          structure,
          beat,
          partsRecord,
        ),
        // #2541: the automation curves this render ran.
        ...(automationStemIds.length > 0
          ? {
              automationDspVersion: REMIX_AUTOMATION_DSP_VERSION,
              automationStemIds,
            }
          : {}),
        // #2573: whether the artifact carries a watermark (never the token).
        ...(watermarkMetadata ? { watermark: watermarkMetadata } : {}),
      };
      return stemOnly
        ? {
            buffer,
            mimeType: REMIX_RENDER_AUDIO_POLICY.outputMimeType,
            stemCount: activeStems.length,
            renderMetadata: metadata,
            ...(watermark ? { watermark } : {}),
          }
        : {
            buffer,
            mimeType: REMIX_RENDER_AUDIO_POLICY.outputMimeType,
            inputCount: ffmpegInputs.length,
            renderMetadata: metadata,
            ...(watermark ? { watermark } : {}),
          };
    } finally {
      // Plaintext for encrypted stems lives only here; deletion must run on
      // every success/failure path. Log (never silently swallow) a cleanup
      // failure so a leaking-disk condition is observable. The dir path carries
      // no secret — only the random mkdtemp suffix.
      await rm(workDir, { recursive: true, force: true }).catch((error) => {
        this.logger.warn(
          `Failed to remove remix render temp dir ${workDir}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
    }
  }

  /**
   * #2573: embeds the token in the PCM master and encodes the MP3 the policy
   * ships. The embed is tried {@link REMIX_WATERMARK_EMBED_ATTEMPTS} times.
   * If it still fails, a render with no generated audio encodes the
   * unwatermarked PCM and goes on; a render that contains generated audio
   * fails (#2602), because generated audio must not ship unmarked. An encode
   * failure is a render failure, as it was before.
   */
  private async encodeWatermarkedMaster(
    embedder: RemixWatermarkEmbedder,
    workDir: string,
    mixPath: string,
    outputPath: string,
    token: string,
    label: string,
    containsGeneratedAudio: boolean,
  ): Promise<boolean> {
    const markedPath = join(workDir, "mix.wm.wav");
    let embedded = true;
    const started = Date.now();
    try {
      await embedWatermarkWithRetry(embedder, mixPath, markedPath, token, (error) =>
        this.logger.warn(
          `[watermark] ${label}: embed failed, retrying: ${watermarkErrorMessage(error)}`,
        ),
      );
    } catch (error) {
      embedded = false;
      if (containsGeneratedAudio) {
        this.logger.error(
          `[watermark] ${label}: embed failed on a render with generated audio, failing the render: ${watermarkErrorMessage(error)}`,
        );
        throw unmarkedGeneratedAudioError();
      }
      this.logger.warn(
        `[watermark] ${label}: embed failed, shipping the render unwatermarked: ${watermarkErrorMessage(error)}`,
      );
    }
    try {
      await execFileAsync(
        "ffmpeg",
        buildMasterEncodeArgs(
          embedded ? markedPath : mixPath,
          outputPath,
          containsGeneratedAudio,
        ),
        { timeout: FFMPEG_TIMEOUT_MS },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`ffmpeg master encode failed for ${label}: ${message}`);
      throw new RemixGenerationProviderError(
        "provider_unavailable",
        "The stems could not be mixed. Please try again later.",
        true,
      );
    }
    if (embedded) {
      this.logger.log(
        `[watermark] ${label}: embedded and encoded in ${Date.now() - started}ms`,
      );
    }
    return embedded;
  }

  /**
   * #2573: embeds the token in one stem-tap FLAC, rewriting it in place as
   * 24-bit FLAC. On failure the original file is left as it was, unless the
   * tap is generated audio (#2602): then the render fails.
   */
  private async watermarkStemTap(
    embedder: RemixWatermarkEmbedder,
    workDir: string,
    stemPath: string,
    token: string,
    index: number,
    label: string,
    generatedAudio: boolean,
  ): Promise<boolean> {
    const markedPath = join(workDir, `stem-wm-${index}.wav`);
    const encodedPath = join(
      workDir,
      `stem-wm-${index}${REMIX_STEM_TAP_AUDIO_POLICY.extension}`,
    );
    try {
      await embedWatermarkWithRetry(embedder, stemPath, markedPath, token);
      await execFileAsync(
        "ffmpeg",
        buildStemTapEncodeArgs(markedPath, encodedPath),
        { timeout: FFMPEG_TIMEOUT_MS },
      );
      await rename(encodedPath, stemPath);
      return true;
    } catch (error) {
      if (generatedAudio) {
        this.logger.error(
          `[watermark] ${label}: stem ${index} is generated audio and could not be marked, failing the render: ${watermarkErrorMessage(error)}`,
        );
        throw unmarkedGeneratedAudioError();
      }
      this.logger.warn(
        `[watermark] ${label}: stem ${index} embed failed, shipping it unwatermarked: ${watermarkErrorMessage(error)}`,
      );
      return false;
    } finally {
      await rm(markedPath, { force: true }).catch(() => undefined);
      await rm(encodedPath, { force: true }).catch(() => undefined);
    }
  }

  async markGeneratedAudio(
    audio: Buffer,
    mimeType: string,
    label: string,
  ): Promise<MarkedGeneratedAudio> {
    const embedder = this.watermarkEmbedder;
    if (!embedder) {
      return { buffer: audio, mimeType, metadata: { status: "none", reason: "no_key" } };
    }
    const token = newRemixWatermarkToken();
    const workDir = await mkdtemp(join(tmpdir(), "remix-mark-"));
    try {
      const sourcePath = join(workDir, "source");
      const pcmPath = join(workDir, "source.wav");
      const markedPath = join(workDir, "marked.wav");
      await writeFile(sourcePath, audio);
      try {
        // The embedder reads WAV or FLAC: decode whatever the model returned.
        await execFileAsync(
          "ffmpeg",
          ["-y", "-nostdin", "-hide_banner", "-loglevel", "error", "-i", sourcePath, "-codec:a", "pcm_f32le", pcmPath],
          { timeout: FFMPEG_TIMEOUT_MS },
        );
        await embedWatermarkWithRetry(embedder, pcmPath, markedPath, token, (error) =>
          this.logger.warn(
            `[watermark] ${label}: embed failed, retrying: ${watermarkErrorMessage(error)}`,
          ),
        );
      } catch (error) {
        this.logger.error(
          `[watermark] ${label}: generated audio could not be marked, failing the draft: ${watermarkErrorMessage(error)}`,
        );
        throw unmarkedGeneratedAudioError();
      }
      return {
        buffer: await readFile(markedPath),
        mimeType: "audio/wav",
        metadata: {
          status: "embedded",
          scheme: REMIX_WATERMARK_SCHEME,
          schemeVersion: REMIX_WATERMARK_SCHEME_VERSION,
          strength: embedder.strength,
          keyId: embedder.keyId,
        },
        watermark: {
          token,
          scheme: REMIX_WATERMARK_SCHEME,
          schemeVersion: REMIX_WATERMARK_SCHEME_VERSION,
          strength: embedder.strength,
          keyId: embedder.keyId,
          stemIndexes: [],
        },
      };
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * Pro pan (#1903): records the channel count of every source stem input
   * whose recipe pans it, so a mono stem gets the explicit unity up-mix. A
   * probe failure fails the render (retryable) rather than guessing.
   */
  private async probePannedStemChannels(
    ffmpegInputs: StemMixFfmpegInput[],
    effects: RemixFxRecipe,
    label: string,
  ): Promise<void> {
    for (const input of ffmpegInputs) {
      if (input.aiLayer || input.beat || input.part || !input.fxStemId) {
        continue;
      }
      if (!panGains(effects.stems?.[input.fxStemId]?.pan ?? 0)) continue;
      try {
        input.channels = await probeAudioChannels(input.path);
      } catch (error) {
        this.logger.error(
          `${label}: channel probe failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw new RemixGenerationProviderError(
          "provider_unavailable",
          "The stems could not be mixed. Please try again later.",
          true,
        );
      }
    }
  }

  /**
   * AI parts (#1901): for each audible part, fetch the take's conformed FLAC
   * through the StorageProvider into this render's temp dir, decode it (the
   * loop), lay it out on the timeline ({@link partPlacementSpans}) and
   * stream it to a stereo WAV input. One part at a time, so memory stays at
   * one loop plus one chunk. A take with no stored bytes is skipped
   * (`take_missing`, recorded); a storage or decode failure fails the render
   * (retryable). The takes were already paid for: nothing here costs credits.
   */
  private async addPartInputs(
    renderParts: RemixRenderParts,
    ffmpegInputs: StemMixFfmpegInput[],
    workDir: string,
    label: string,
  ): Promise<RenderedPartsRecord> {
    const record: RenderedPartsRecord = {
      rendered: [],
      skipped: [...renderParts.skipped],
    };
    const bpm = renderParts.grid.bpm;
    const segments = renderParts.segments;
    const durationSec =
      segments.length > 0 ? segments[segments.length - 1].outEndSec : 0;
    if (!bpm || !(bpm > 0) || segments.length === 0) {
      for (const part of renderParts.parts) {
        record.skipped.push({
          partId: part.partId,
          takeId: part.takeId,
          reason: "take_not_ready",
        });
      }
      return record;
    }
    const started = Date.now();
    for (const [index, part] of renderParts.parts.entries()) {
      let audio: Buffer | null;
      try {
        audio = await this.storageProvider.download(part.storageUri);
      } catch {
        // Ids only: storage messages can carry bucket names or paths.
        this.logger.warn(
          `Storage download failed for part take ${part.takeId} (${label})`,
        );
        throw new RemixGenerationProviderError(
          "provider_unavailable",
          "An AI part could not be loaded for the mix. Please try again later.",
          true,
        );
      }
      if (!audio || audio.length === 0) {
        record.skipped.push({
          partId: part.partId,
          takeId: part.takeId,
          reason: "take_missing",
        });
        continue;
      }
      const takePath = join(workDir, `part-${index}.take`);
      const rawPath = join(workDir, `part-${index}.f32`);
      const trackPath = join(workDir, `part-${index}.wav`);
      let loop: Float32Array;
      try {
        await writeFile(takePath, audio);
        audio = null;
        loop = await decodePartTakeLoop(takePath, rawPath);
      } catch (error) {
        this.logger.error(
          `${label}: part take ${part.takeId} decode failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        throw new RemixGenerationProviderError(
          "provider_unavailable",
          "An AI part could not be prepared for the mix. Please try again later.",
          true,
        );
      } finally {
        await rm(takePath, { force: true });
      }
      const spans = partPlacementSpans(
        part,
        renderParts.grid,
        segments,
        partLengthSeconds(bpm, part.bars),
      );
      await writePartTrackWav(trackPath, loop, spans, durationSec);
      ffmpegInputs.push({
        path: trackPath,
        gainDb: part.gainDb,
        part: { role: part.role },
      });
      record.rendered.push(renderedPartLineage(part));
    }
    this.logger.log(
      `[mix] ${label}: laid out ${record.rendered.length} AI part tracks in ${Date.now() - started}ms`,
    );
    return record;
  }

  /**
   * Returns plaintext audio for one active stem (#1214).
   *
   * Stored bytes in fetch order: DB bytes, then the configured storage
   * provider. Local path containment belongs to LocalStorageProvider so local
   * and GCS reads share one boundary instead of duplicating URI parsing.
   *
   * For `isEncrypted` rows the loaded bytes are ciphertext: they are decrypted
   * in memory through the strict render boundary only after the stem is
   * confirmed authorized for this render. We never return ciphertext as audio,
   * and never write plaintext anywhere except the caller's temp dir.
   */
  private async loadStemAudio(
    row: {
      id: string;
      uri: string;
      data: Buffer | Uint8Array | null;
      isEncrypted: boolean;
      encryptionMetadata: string | null;
    },
    authorization: StemRenderAuthorization,
  ): Promise<Buffer | null> {
    const raw = await this.loadStoredBytes(row);
    if (!raw) {
      return null;
    }
    if (!row.isEncrypted) {
      return raw;
    }

    // Defense in depth: only decrypt stems the worker re-confirmed as eligible
    // for this owned project. An encrypted stem outside that set must never be
    // decrypted, even though the arrangement comes from the owned project.
    if (!authorization.authorizedStemIds.has(row.id)) {
      this.logger.warn(
        `Refusing to decrypt unauthorized encrypted stem for project ${authorization.remixProjectId}`,
      );
      throw new RemixGenerationProviderError(
        "invalid_input",
        "A source stem is no longer authorized for this remix render.",
        false,
      );
    }

    const internalAuthSig = {
      // Sentinel + internal purpose: the AES provider grants access only when
      // INTERNAL_SERVICE_KEY matches (SBPR-004 / #1214). No user signature.
      address: "0x0000000000000000000000000000000000000000",
      sig: "remix-render-authorized",
      signedMessage: "Remix render decryption authorization",
      internalKey: process.env.INTERNAL_SERVICE_KEY,
    };

    try {
      const plaintext = await this.encryptionService.decryptForRender(
        raw,
        row.encryptionMetadata ?? "",
        internalAuthSig,
      );
      if (!plaintext || plaintext.length === 0) {
        return null;
      }
      return plaintext;
    } catch (error) {
      throw this.mapDecryptError(error, row.id);
    }
  }

  private async loadStoredBytes(row: {
    id: string;
    uri: string;
    data: Buffer | Uint8Array | null;
  }): Promise<Buffer | null> {
    if (row.data && row.data.length > 0) {
      return Buffer.from(row.data);
    }
    try {
      const audio = await this.storageProvider.download(row.uri);
      return audio && audio.length > 0 ? audio : null;
    } catch {
      // Do not log provider messages: they can contain bucket names, local
      // paths, signed URLs, or other storage internals.
      this.logger.warn(`Storage download failed for stem ${row.id}`);
      throw new RemixGenerationProviderError(
        "provider_unavailable",
        `Stored audio for stem ${row.id} could not be loaded. Please try again later.`,
        true,
      );
    }
  }

  /**
   * Translate strict render-decryption failures into safe provider errors.
   * The reason codes carry no secrets; the user-facing messages never name
   * keys, metadata, URIs, or provider internals.
   */
  private mapDecryptError(
    error: unknown,
    stemId: string,
  ): RemixGenerationProviderError {
    if (error instanceof RenderDecryptionError) {
      switch (error.reason) {
        case "unauthorized":
          return new RemixGenerationProviderError(
            "invalid_input",
            "A source stem is no longer authorized for this remix render.",
            false,
          );
        case "invalid_metadata":
          return new RemixGenerationProviderError(
            "invalid_input",
            `Source audio for stem ${stemId} could not be prepared for rendering.`,
            false,
          );
        case "encryption_disabled":
        case "decryption_failed":
        default:
          // Opaque + retryable: distinguishing a transient key/provider fault
          // from corrupt ciphertext here would leak internals.
          this.logger.warn(
            `Render decryption failed for stem ${stemId}: ${error.reason}`,
          );
          return new RemixGenerationProviderError(
            "provider_unavailable",
            `Source audio for stem ${stemId} could not be prepared for rendering. Please try again later.`,
            true,
          );
      }
    }
    if (error instanceof RemixGenerationProviderError) {
      return error;
    }
    this.logger.warn(`Unexpected render decryption error for stem ${stemId}`);
    return new RemixGenerationProviderError(
      "provider_unavailable",
      `Source audio for stem ${stemId} could not be prepared for rendering. Please try again later.`,
      true,
    );
  }
}

function extensionForMimeType(mimeType: string): string {
  const normalized = mimeType.toLowerCase().split(";")[0].trim();
  if (normalized === "audio/wav" || normalized === "audio/x-wav") return ".wav";
  if (normalized === "audio/mpeg" || normalized === "audio/mp3") return ".mp3";
  if (normalized === "audio/ogg") return ".ogg";
  if (normalized === "audio/flac") return ".flac";
  return ".audio";
}
