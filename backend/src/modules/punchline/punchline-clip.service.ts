import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { execFile } from "child_process";
import { mkdtemp, readFile, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { promisify } from "util";
import { prisma } from "../../db/prisma";
import {
  EncryptionService,
  RenderDecryptionError,
} from "../encryption/encryption.service";
import { StorageProvider } from "../storage/storage_provider";
import { PUNCHLINE_SOURCE_STEM_TYPE } from "./punchline-rights";
import { loudnessEnvelope, SUGGEST_SAMPLE_RATE, SUGGEST_WINDOW_MS } from "./punchline-suggest";
import {
  normalizeSourceLayer,
  sourceLayerLabel,
  stemTypesForSourceLayer,
} from "./punchline-source";
import {
  PUNCHLINE_CLIP_AUDIO_POLICY,
  PUNCHLINE_CLIP_SOURCE_TOLERANCE_MS,
  resolvePunchlineClipBounds,
} from "./punchline-clip.config";

const execFileAsync = promisify(execFile);

export const PUNCHLINE_CLIP_SERVICE = "PUNCHLINE_CLIP_SERVICE";

// Trimming + re-encoding a <=15s clip is quick; keep a bounded timeout so a
// wedged ffmpeg can never hang the request. Mirrors the mixer's guard shape.
const FFMPEG_TIMEOUT_MS = 60_000;

/** Largest decoded scan kept in memory: 8 kHz mono 16-bit is ~16 KB/s, so ~1 h. */
const LOUDNESS_SCAN_MAX_BYTES = 64 * 1024 * 1024;
/** Scans kept per process, oldest dropped first (#1476 slice 3). */
const LOUDNESS_CACHE_LIMIT = 200;

/** A source layer's loudness over time, for suggested moment ranges. */
export type PunchlineLoudnessScan = {
  stemId: string;
  windowMs: number;
  durationMs: number;
  envelope: number[];
  tempoBpm: number | null;
  firstBeatSec: number | null;
};

function featureNumber(features: unknown, key: string): number | null {
  if (!features || typeof features !== "object" || Array.isArray(features)) return null;
  const value = (features as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Stable machine codes callers (and #482) can branch on. */
export type PunchlineClipErrorCode =
  | "invalid_range"
  | "clip_too_short"
  | "clip_too_long"
  | "no_source_stem"
  | "source_asset_missing"
  | "range_exceeds_source"
  | "extraction_failed";

/**
 * Typed failure for clip extraction. Extends BadRequestException so that when a
 * controller later exposes this service (#482) an unhandled throw surfaces as
 * HTTP 400 with the stable `code`, rather than a 500. `extraction_failed` is
 * still a 400 by default because the common cause is an unusable source range;
 * genuinely transient ffmpeg/storage faults are logged with detail server-side.
 */
export class PunchlineClipException extends BadRequestException {
  constructor(
    public readonly code: PunchlineClipErrorCode,
    message: string,
  ) {
    super({ code, message });
    this.name = "PunchlineClipException";
  }
}

export type PunchlineClipInput = {
  trackId: string;
  startMs: number;
  endMs: number;
  /**
   * Source layer to clip (#1476): a stem type such as `vocals`/`drums`, or
   * `full` for the full mix. Defaults to `vocals`. The caller (#482 boundary)
   * checks the layer against the allowlist before calling.
   */
  sourceLayer?: string;
};

/**
 * Stable descriptor for an extracted clip asset. #482 persists `clipAssetUri`
 * onto the PunchlineMoment; the rest is provenance for auditing/debugging.
 */
export type PunchlineClipResult = {
  clipAssetUri: string;
  storageProvider: string;
  sourceStemId: string;
  /** The source layer clipped (e.g. `vocals`, `full`). */
  sourceStemType: string;
  startMs: number;
  endMs: number;
  durationMs: number;
  byteSize: number;
  mimeType: typeof PUNCHLINE_CLIP_AUDIO_POLICY.outputMimeType;
};

/**
 * Extracts a short MP3 clip from one source layer of a track (#481): the
 * `vocals` stem by default, any other stem, or the full mix (#1476).
 *
 * This is the media primitive behind Punchline Drops: given a validated
 * [startMs, endMs) range it trims + re-encodes the vocal stem into a stored
 * clip asset and returns a descriptor. It intentionally does NOT touch the DB
 * (no PunchlineMoment write) and does NOT run the rights/eligibility gate —
 * both belong to the mutation boundary in #482. It reuses the remix mixer's
 * source-load + decrypt-for-render boundary so encrypted vocal stems are
 * handled identically and ciphertext never reaches ffmpeg.
 */
@Injectable()
export class PunchlineClipService {
  private readonly logger = new Logger(PunchlineClipService.name);
  private readonly loudnessCache = new Map<string, PunchlineLoudnessScan>();

  constructor(
    private readonly storageProvider: StorageProvider,
    private readonly encryptionService: EncryptionService,
    private readonly configService?: ConfigService,
  ) {}

  /**
   * Bytes of a moment's clip for a listener. A clip is a short preview of a
   * published drop, so anyone may hear it while the drop is published. After
   * that, only an owner of an edition and the drop's artist may.
   */
  async readMomentClip(
    momentId: string,
    userId?: string | null,
  ): Promise<{ data: Buffer; mimeType: string } | null> {
    const moment = await prisma.punchlineMoment.findUnique({
      where: { id: momentId },
      select: {
        clipAssetUri: true,
        drop: { select: { status: true, artist: { select: { userId: true } } } },
      },
    });
    if (!moment?.clipAssetUri) return null;
    let allowed = moment.drop.status === "published";
    if (!allowed && userId) {
      allowed =
        moment.drop.artist?.userId === userId ||
        (await prisma.punchlineCollectible.count({
          where: { momentId, collectorUserId: userId, status: "owned" },
        })) > 0;
    }
    if (!allowed) return null;
    return this.readClipBytes(moment.clipAssetUri);
  }

  /**
   * Bytes of a set reward's bonus clip: only for a collector who was granted
   * the reward, and for the drop's artist.
   */
  async readUnlockClip(
    unlockId: string,
    userId: string,
  ): Promise<{ data: Buffer; mimeType: string } | null> {
    const unlock = await prisma.punchlineUnlock.findUnique({
      where: { id: unlockId },
      select: {
        rewardMetadata: true,
        drop: { select: { artist: { select: { userId: true } } } },
      },
    });
    if (!unlock) return null;
    const meta = unlock.rewardMetadata as Record<string, unknown> | null;
    const uri =
      meta && typeof meta === "object" && !Array.isArray(meta) && typeof meta.clipAssetUri === "string"
        ? meta.clipAssetUri
        : null;
    if (!uri) return null;
    const allowed =
      unlock.drop.artist?.userId === userId ||
      (await prisma.punchlineUnlockGrant.count({
        where: { unlockId, collectorUserId: userId },
      })) > 0;
    if (!allowed) return null;
    return this.readClipBytes(uri);
  }

  private async readClipBytes(
    uri: string,
  ): Promise<{ data: Buffer; mimeType: string } | null> {
    const data = await this.storageProvider.download(uri);
    if (!data) return null;
    return { data, mimeType: "audio/mpeg" };
  }

  async extractClip(input: PunchlineClipInput): Promise<PunchlineClipResult> {
    const { trackId } = input;
    const sourceLayer =
      normalizeSourceLayer(input.sourceLayer) || PUNCHLINE_SOURCE_STEM_TYPE;
    const startMs = input.startMs;
    const endMs = input.endMs;

    // 1. Range shape.
    if (
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      startMs < 0 ||
      endMs <= startMs
    ) {
      throw new PunchlineClipException(
        "invalid_range",
        "Clip range is invalid: require finite startMs >= 0 and endMs > startMs.",
      );
    }

    // 2. Length bounds.
    const durationMs = endMs - startMs;
    const { minMs, maxMs } = resolvePunchlineClipBounds(
      this.configService,
      sourceLayer,
    );
    if (durationMs < minMs) {
      throw new PunchlineClipException(
        "clip_too_short",
        `Clip is ${durationMs}ms; minimum is ${minMs}ms.`,
      );
    }
    if (durationMs > maxMs) {
      throw new PunchlineClipException(
        "clip_too_long",
        `Clip is ${durationMs}ms; maximum is ${maxMs}ms.`,
      );
    }

    // 3. Resolve the source layer's stem (the current row first).
    const stem = await prisma.stem.findFirst({
      where: { trackId, type: { in: stemTypesForSourceLayer(sourceLayer) } },
      orderBy: { isCurrent: "desc" },
      select: {
        id: true,
        uri: true,
        data: true,
        isEncrypted: true,
        encryptionMetadata: true,
        durationSeconds: true,
        storageProvider: true,
      },
    });
    if (!stem) {
      throw new PunchlineClipException(
        "no_source_stem",
        `Track ${trackId} has no ${sourceLayerLabel(sourceLayer)} to clip.`,
      );
    }

    // 4. Source asset present (inline bytes OR a non-empty URI to download).
    const hasInlineBytes = !!stem.data && stem.data.length > 0;
    const hasUri = typeof stem.uri === "string" && stem.uri.trim().length > 0;
    if (!hasInlineBytes && !hasUri) {
      throw new PunchlineClipException(
        "source_asset_missing",
        `Source stem ${stem.id} has no stored audio to clip.`,
      );
    }

    // 5. Range within source (best-effort: only when the duration is known).
    if (stem.durationSeconds != null) {
      const sourceMs = stem.durationSeconds * 1000;
      if (endMs > sourceMs + PUNCHLINE_CLIP_SOURCE_TOLERANCE_MS) {
        throw new PunchlineClipException(
          "range_exceeds_source",
          `Clip end ${endMs}ms exceeds source length ${Math.round(sourceMs)}ms.`,
        );
      }
    }

    // 6. Load source bytes (data-first, then storage download, then decrypt) and
    //    run ffmpeg in an isolated temp dir that is always cleaned up.
    const buffer = await this.renderClip(
      {
        id: stem.id,
        uri: stem.uri,
        data: stem.data,
        isEncrypted: stem.isEncrypted,
        encryptionMetadata: stem.encryptionMetadata,
      },
      startMs,
      durationMs,
    );

    // 7. Store under a flat, deterministic filename so the same range maps to a
    //    stable asset (LocalStorageProvider cannot create subdirectories).
    //    Vocals keeps the pre-#1476 name so existing clips stay stable; other
    //    layers carry the layer so two layers on one range never collide.
    const filename =
      sourceLayer === PUNCHLINE_SOURCE_STEM_TYPE
        ? `punchline-clip-${trackId}-${startMs}-${endMs}.mp3`
        : `punchline-clip-${trackId}-${sourceLayer}-${startMs}-${endMs}.mp3`;
    let stored;
    try {
      stored = await this.storageProvider.upload(
        buffer,
        filename,
        PUNCHLINE_CLIP_AUDIO_POLICY.outputMimeType,
      );
    } catch (error) {
      // Storage messages can carry bucket names / local paths — log, don't leak.
      this.logger.error(
        `Failed to store punchline clip for track ${trackId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw new PunchlineClipException(
        "extraction_failed",
        "The clip could not be stored. Please try again later.",
      );
    }

    return {
      clipAssetUri: stored.uri,
      storageProvider: stored.provider,
      sourceStemId: stem.id,
      sourceStemType: sourceLayer,
      startMs,
      endMs,
      durationMs,
      byteSize: buffer.length,
      mimeType: PUNCHLINE_CLIP_AUDIO_POLICY.outputMimeType,
    };
  }

  /**
   * Loudness over time of a track's source layer (#1476 slice 3), decoded once
   * with ffmpeg and cached per stem and stored asset. Carries the stem's
   * measured tempo and first beat (#1184) so suggestions can snap to the grid.
   */
  async measureLoudness(trackId: string, layer?: string): Promise<PunchlineLoudnessScan> {
    const sourceLayer = normalizeSourceLayer(layer) || PUNCHLINE_SOURCE_STEM_TYPE;
    const stem = await prisma.stem.findFirst({
      where: { trackId, type: { in: stemTypesForSourceLayer(sourceLayer) } },
      orderBy: { isCurrent: "desc" },
      select: {
        id: true,
        uri: true,
        data: true,
        isEncrypted: true,
        encryptionMetadata: true,
        audioFeatures: true,
      },
    });
    if (!stem) {
      throw new PunchlineClipException(
        "no_source_stem",
        `Track ${trackId} has no ${sourceLayerLabel(sourceLayer)} to scan.`,
      );
    }
    const cacheKey = `${stem.id}|${stem.uri}`;
    const cached = this.loudnessCache.get(cacheKey);
    if (cached) return cached;

    const audio = await this.loadStemAudio(stem);
    if (!audio || audio.length === 0) {
      throw new PunchlineClipException(
        "source_asset_missing",
        `Source stem ${stem.id} audio could not be loaded.`,
      );
    }
    const workDir = await mkdtemp(join(tmpdir(), "punchline-scan-"));
    let pcm: Buffer;
    try {
      const inputPath = join(workDir, "source.audio");
      await writeFile(inputPath, audio);
      const { stdout } = await execFileAsync(
        "ffmpeg",
        ["-hide_banner", "-loglevel", "error", "-i", inputPath, "-vn", "-ac", "1", "-ar", String(SUGGEST_SAMPLE_RATE), "-f", "s16le", "pipe:1"],
        { timeout: FFMPEG_TIMEOUT_MS, encoding: "buffer", maxBuffer: LOUDNESS_SCAN_MAX_BYTES },
      );
      pcm = stdout as Buffer;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`ffmpeg loudness scan failed for stem ${stem.id}: ${message}`);
      throw new PunchlineClipException(
        "extraction_failed",
        "The source audio could not be scanned.",
      );
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    }

    const scan: PunchlineLoudnessScan = {
      stemId: stem.id,
      windowMs: SUGGEST_WINDOW_MS,
      durationMs: Math.floor((pcm.length / 2 / SUGGEST_SAMPLE_RATE) * 1000),
      envelope: loudnessEnvelope(pcm, SUGGEST_SAMPLE_RATE, SUGGEST_WINDOW_MS),
      tempoBpm: featureNumber(stem.audioFeatures, "tempoBpm"),
      firstBeatSec: featureNumber(stem.audioFeatures, "firstBeatSec"),
    };
    if (this.loudnessCache.size >= LOUDNESS_CACHE_LIMIT) {
      const oldest = this.loudnessCache.keys().next().value;
      if (oldest !== undefined) this.loudnessCache.delete(oldest);
    }
    this.loudnessCache.set(cacheKey, scan);
    return scan;
  }

  /**
   * Trim [startMs, startMs+durationMs) out of the vocal stem and re-encode MP3.
   * The plaintext for encrypted stems lives only inside the unique temp dir and
   * is removed on every exit path.
   */
  private async renderClip(
    stem: {
      id: string;
      uri: string;
      data: Buffer | Uint8Array | null;
      isEncrypted: boolean;
      encryptionMetadata: string | null;
    },
    startMs: number,
    durationMs: number,
  ): Promise<Buffer> {
    const audio = await this.loadStemAudio(stem);
    if (!audio || audio.length === 0) {
      throw new PunchlineClipException(
        "source_asset_missing",
        `Source stem ${stem.id} audio could not be loaded.`,
      );
    }

    const workDir = await mkdtemp(join(tmpdir(), "punchline-clip-"));
    try {
      const inputPath = join(workDir, "source.audio");
      const outputPath = join(workDir, "clip.mp3");
      await writeFile(inputPath, audio);

      const args = buildPunchlineClipFfmpegArgs(
        inputPath,
        outputPath,
        startMs,
        durationMs,
      );
      try {
        await execFileAsync("ffmpeg", args, { timeout: FFMPEG_TIMEOUT_MS });
      } catch (error) {
        // Never surface raw ffmpeg stderr (it can echo the temp path / source
        // details); log server-side and return an opaque code.
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(
          `ffmpeg clip failed for stem ${stem.id}: ${message}`,
        );
        throw new PunchlineClipException(
          "extraction_failed",
          "The clip could not be extracted from the source audio.",
        );
      }

      const buffer = await readFile(outputPath);
      if (buffer.length === 0) {
        throw new PunchlineClipException(
          "extraction_failed",
          "The extracted clip was empty.",
        );
      }
      return buffer;
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch((error) => {
        this.logger.warn(
          `Failed to remove punchline clip temp dir ${workDir}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
    }
  }

  /**
   * Returns plaintext audio for the vocal stem. Fetch order mirrors the remix
   * mixer (#1214): inline DB bytes first, then the configured storage provider;
   * encrypted rows are decrypted in memory through the strict render boundary so
   * ciphertext never reaches ffmpeg. Path containment lives in the storage
   * provider, so this reuses one boundary for local/GCS/IPFS.
   */
  private async loadStemAudio(stem: {
    id: string;
    uri: string;
    data: Buffer | Uint8Array | null;
    isEncrypted: boolean;
    encryptionMetadata: string | null;
  }): Promise<Buffer | null> {
    const raw = await this.loadStoredBytes(stem);
    if (!raw) {
      return null;
    }
    if (!stem.isEncrypted) {
      return raw;
    }

    const internalAuthSig = {
      // Sentinel + internal purpose: the AES provider grants access only when
      // INTERNAL_SERVICE_KEY matches (SBPR-004 / #1214). No user signature. This
      // is a backend-initiated clip extraction of an owned/eligible track; #482
      // enforces ownership/eligibility before calling this service.
      address: "0x0000000000000000000000000000000000000000",
      sig: "punchline-clip-authorized",
      signedMessage: "Punchline clip extraction authorization",
      internalKey: process.env.INTERNAL_SERVICE_KEY,
    };

    try {
      const plaintext = await this.encryptionService.decryptForRender(
        raw,
        stem.encryptionMetadata ?? "",
        internalAuthSig,
      );
      return plaintext && plaintext.length > 0 ? plaintext : null;
    } catch (error) {
      throw this.mapDecryptError(error, stem.id);
    }
  }

  private async loadStoredBytes(stem: {
    id: string;
    uri: string;
    data: Buffer | Uint8Array | null;
  }): Promise<Buffer | null> {
    if (stem.data && stem.data.length > 0) {
      return Buffer.from(stem.data);
    }
    try {
      const audio = await this.storageProvider.download(stem.uri);
      return audio && audio.length > 0 ? audio : null;
    } catch (error) {
      // Do not log provider messages: they can contain bucket names, local
      // paths, or signed URLs.
      this.logger.warn(
        `Storage download failed for punchline source stem ${stem.id}`,
      );
      this.logger.debug?.(
        error instanceof Error ? error.message : String(error),
      );
      throw new PunchlineClipException(
        "extraction_failed",
        "The source audio could not be loaded. Please try again later.",
      );
    }
  }

  /**
   * Translate strict render-decryption failures into safe clip errors. The
   * user-facing messages never name keys, metadata, URIs, or provider internals.
   */
  private mapDecryptError(
    error: unknown,
    stemId: string,
  ): PunchlineClipException {
    if (error instanceof PunchlineClipException) {
      return error;
    }
    if (error instanceof RenderDecryptionError) {
      this.logger.warn(
        `Punchline clip decryption failed for stem ${stemId}: ${error.reason}`,
      );
    } else {
      this.logger.warn(
        `Unexpected punchline clip decryption error for stem ${stemId}`,
      );
    }
    return new PunchlineClipException(
      "extraction_failed",
      "The source audio could not be prepared for clipping.",
    );
  }
}

/**
 * Pure ffmpeg arg construction (unit-testable without ffmpeg). Stem-derived
 * paths are passed as execFile arguments — never interpolated into a shell
 * string.
 *
 * `-ss` is placed BEFORE `-i` for a fast input seek to the clip start, and the
 * clip length is expressed with `-t` (duration), NOT `-to` (absolute end). With
 * `-ss` before `-i`, ffmpeg resets the timeline to the seek point, so a `-to`
 * end-timestamp would be interpreted relative to that reset origin and cut the
 * clip short — the classic `-ss`-before-`-i` footgun. `-t durationSec` is
 * unambiguous regardless of seek placement.
 */
export function buildPunchlineClipFfmpegArgs(
  inputPath: string,
  outputPath: string,
  startMs: number,
  durationMs: number,
): string[] {
  const policy = PUNCHLINE_CLIP_AUDIO_POLICY;
  const startSec = (startMs / 1000).toFixed(3);
  const durationSec = (durationMs / 1000).toFixed(3);
  return [
    "-y",
    "-nostdin",
    "-hide_banner",
    "-loglevel",
    "error",
    "-ss",
    startSec,
    "-i",
    inputPath,
    "-t",
    durationSec,
    "-codec:a",
    policy.outputCodec,
    "-b:a",
    `${policy.bitrateKbps}k`,
    "-ar",
    String(policy.sampleRate),
    "-ac",
    String(policy.channels),
    outputPath,
  ];
}
