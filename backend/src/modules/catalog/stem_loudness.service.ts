import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { execFile } from "child_process";
import { mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { promisify } from "util";
import { shouldRunBackgroundLoop } from "../../config/runtime_mode";
import { prisma } from "../../db/prisma";
import { stemFileExtension } from "../shared/stem-media";
import { StorageProvider } from "../storage/storage_provider";
import { CatalogService } from "./catalog.service";

/**
 * Loudness curves (#3033, #3035): how loud each stem is over time, measured
 * once and kept as one byte per step. The waveform on a share image and the
 * shapes of the player are drawn from these, so neither downloads audio.
 */

const execFileAsync = promisify(execFile);

/** Steps per second: enough to see a drum hit, small enough to send with the page. */
export const LOUDNESS_HZ = 20;
/** Quieter than this counts as silence. */
export const LOUDNESS_FLOOR_DB = -60;
export const LOUDNESS_MAX_FAILURES = 3;
const SAMPLE_RATE = 8_000;
const SWEEP_INTERVAL_MS = 30_000;
const SWEEP_BATCH = 6;
const FFMPEG_TIMEOUT_MS = 5 * 60_000;
/** Two hours of decoded audio at the analysis rate. */
const MAX_PCM_BYTES = 2 * 3600 * SAMPLE_RATE * 2;

/** Stems with audio to measure: their streaming copy, or the file of an official stem. */
const PENDING_WHERE = {
  isCurrent: true,
  AND: [
    { OR: [{ streamUri: { not: null } }, { source: "official" as const }] },
    { OR: [{ loudness: null }, { loudness: { curve: null, failureCount: { lt: LOUDNESS_MAX_FAILURES } } }] },
  ],
};

export interface TrackLoudness {
  /** Steps per second. */
  hz: number;
  /** Stem type to its curve, base64: one byte per step, 0 silence to 255 full scale. */
  parts: Record<string, string>;
}

/** RMS of each step of 16-bit mono PCM, on a decibel scale squeezed into a byte. */
export function loudnessCurve(pcm: Buffer, sampleRate = SAMPLE_RATE, hz = LOUDNESS_HZ): Buffer {
  const samples = Math.floor(pcm.length / 2);
  const step = Math.round(sampleRate / hz);
  const curve = Buffer.alloc(Math.ceil(samples / step));
  for (let index = 0; index < curve.length; index += 1) {
    const start = index * step;
    const end = Math.min(samples, start + step);
    let sum = 0;
    for (let sample = start; sample < end; sample += 1) sum += (pcm.readInt16LE(sample * 2) / 32768) ** 2;
    const rms = Math.sqrt(sum / (end - start));
    const db = rms > 0 ? 20 * Math.log10(rms) : -Infinity;
    curve[index] = Math.round(255 * Math.min(1, Math.max(0, 1 - db / LOUDNESS_FLOOR_DB)));
  }
  return curve;
}

@Injectable()
export class StemLoudnessService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StemLoudnessService.name);
  private interval: NodeJS.Timeout | null = null;
  private sweeping: Promise<number> | null = null;

  constructor(
    private readonly catalog: CatalogService,
    private readonly storage: StorageProvider,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === "test") return;
    if (!shouldRunBackgroundLoop("stemLoudnessSweep", this.logger)) return;
    const run = () => void this.runSweep().catch((err) => this.logger.error(`Loudness sweep failed: ${err}`));
    this.interval = setInterval(run, SWEEP_INTERVAL_MS);
    this.interval.unref?.();
    run();
  }

  onModuleDestroy() {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
  }

  /** Measures up to `limit` stems, newest first. Answers how many succeeded; concurrent callers share one run. */
  runSweep(limit = SWEEP_BATCH): Promise<number> {
    this.sweeping ??= this.sweep(limit).finally(() => {
      this.sweeping = null;
    });
    return this.sweeping;
  }

  private async sweep(limit: number): Promise<number> {
    const stems = await prisma.stem.findMany({
      where: PENDING_WHERE,
      orderBy: [{ track: { createdAt: "desc" } }, { id: "asc" }],
      select: { id: true },
      take: limit,
    });
    let measured = 0;
    for (const stem of stems) if (await this.measure(stem.id)) measured += 1;
    return measured;
  }

  async measure(stemId: string): Promise<boolean> {
    try {
      const stem = await prisma.stem.findUnique({ where: { id: stemId }, select: { streamUri: true, streamMimeType: true } });
      if (!stem) return false;
      const data = stem.streamUri ? await this.storage.download(stem.streamUri) : null;
      const audio = data ? { data, mimeType: stem.streamMimeType } : await this.catalog.loadStemArchiveAudio(stemId);
      if (!audio) throw new Error("audio not found");
      const curve = new Uint8Array(loudnessCurve(await this.decode(audio.data, audio.mimeType)));
      if (curve.length === 0) throw new Error("no audio decoded");
      await prisma.stemLoudness.upsert({
        where: { stemId },
        create: { stemId, hz: LOUDNESS_HZ, curve },
        update: { hz: LOUDNESS_HZ, curve, failureCount: 0 },
      });
      return true;
    } catch (err) {
      this.logger.warn(`Loudness of stem ${stemId} failed: ${err instanceof Error ? err.message : err}`);
      await prisma.stemLoudness
        .upsert({
          where: { stemId },
          create: { stemId, hz: LOUDNESS_HZ, failureCount: 1 },
          update: { failureCount: { increment: 1 } },
        })
        .catch(() => undefined);
      return false;
    }
  }

  /** The curves of a track the public may stream, or null. */
  async forTrack(trackId: string): Promise<TrackLoudness | null> {
    // The same gate as the audio itself: withdrawn or restricted music has no picture either.
    if (!(await this.catalog.resolveTrackStreamStem(trackId))) return null;
    const rows = await prisma.stemLoudness.findMany({
      where: { stem: { trackId, isCurrent: true }, curve: { not: null } },
      select: { hz: true, curve: true, stem: { select: { type: true } } },
    });
    const parts = Object.fromEntries(
      rows
        .filter((row) => row.hz === LOUDNESS_HZ && row.curve)
        .map((row) => [row.stem.type.toLowerCase(), Buffer.from(row.curve!).toString("base64")]),
    );
    return Object.keys(parts).length > 0 ? { hz: LOUDNESS_HZ, parts } : null;
  }

  /** 16-bit mono PCM at the analysis rate. Seam for tests; production uses ffmpeg. */
  protected async decode(data: Buffer, mimeType: string | null | undefined): Promise<Buffer> {
    const directory = await mkdtemp(join(tmpdir(), "resonate-loudness-"));
    try {
      const input = join(directory, `input.${stemFileExtension(mimeType)}`);
      await writeFile(input, data);
      const { stdout } = await execFileAsync(
        "ffmpeg",
        ["-v", "error", "-nostdin", "-i", input, "-vn", "-ac", "1", "-ar", String(SAMPLE_RATE), "-f", "s16le", "-"],
        { encoding: "buffer", maxBuffer: MAX_PCM_BYTES, timeout: FFMPEG_TIMEOUT_MS },
      );
      return stdout;
    } finally {
      await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
