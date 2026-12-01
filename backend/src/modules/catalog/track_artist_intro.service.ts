import { BadRequestException, Injectable, Logger, NotFoundException, ForbiddenException } from "@nestjs/common";
import { execFile } from "child_process";
import { randomUUID } from "crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { promisify } from "util";
import { prisma } from "../../db/prisma";
import { hasReleaseManagementAccess } from "../management/management-access";
import { StorageProvider } from "../storage/storage_provider";
import { CatalogService } from "./catalog.service";
import {
  buildIntroDecodeArgs,
  buildIntroEncodeArgs,
  checkIntroDuration,
  isAcceptedIntroMimeType,
  isOwnVoiceConfirmed,
  ownerTrackIntroView,
  TRACK_INTRO_MAX_UPLOAD_BYTES,
  TRACK_INTRO_OWN_VOICE_ATTESTATION,
  type OwnerTrackIntro,
} from "./track_artist_intro";

const execFileAsync = promisify(execFile);
const FFMPEG_TIMEOUT_MS = 30_000;

/** What `transcode` hands back: MP3 bytes and the duration measured from the decoded audio. */
export type TranscodedIntro = { mp3: Buffer; durationMs: number };

/**
 * Artist-recorded intros (#2795). Stores a short intro the artist recorded in
 * their own voice for one track, after an own-voice confirmation, a type and
 * size check, a server-side transcode (nothing from the uploaded container is
 * kept) and a duration measured on the decoded audio.
 */
@Injectable()
export class TrackArtistIntroService {
  private readonly logger = new Logger(TrackArtistIntroService.name);

  constructor(
    private readonly storageProvider: StorageProvider,
    private readonly catalogService: CatalogService,
  ) {}

  /** Decodes and re-encodes the upload with ffmpeg. Overridable in tests. */
  async transcode(data: Buffer): Promise<TranscodedIntro> {
    const workDir = await mkdtemp(join(tmpdir(), "track-intro-"));
    try {
      const input = join(workDir, "upload.audio");
      const pcm = join(workDir, "intro.pcm");
      const output = join(workDir, "intro.mp3");
      await writeFile(input, data);
      try {
        await execFileAsync("ffmpeg", buildIntroDecodeArgs(input, pcm), { timeout: FFMPEG_TIMEOUT_MS });
      } catch (error) {
        this.logger.warn(`intro decode failed: ${error instanceof Error ? error.message.split("\n")[0] : "unknown"}`);
        throw new BadRequestException("That file could not be read as audio. Try recording again or another file.");
      }
      const duration = checkIntroDuration((await stat(pcm)).size);
      if (!duration.ok) throw new BadRequestException(duration.error);
      try {
        await execFileAsync("ffmpeg", buildIntroEncodeArgs(pcm, output), { timeout: FFMPEG_TIMEOUT_MS });
      } catch (error) {
        this.logger.error(`intro encode failed: ${error instanceof Error ? error.message.split("\n")[0] : "unknown"}`);
        throw new BadRequestException("The intro could not be prepared. Please try again.");
      }
      const mp3 = await readFile(output);
      if (mp3.length === 0) throw new BadRequestException("The intro could not be prepared. Please try again.");
      return { mp3, durationMs: duration.durationMs };
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private async assertManagedTrack(releaseId: string, trackId: string, userId: string) {
    if (!(await hasReleaseManagementAccess(userId, releaseId, "track_metadata"))) {
      throw new ForbiddenException("Not authorized to manage this release");
    }
    const track = await prisma.track.findFirst({ where: { id: trackId, releaseId }, select: { id: true } });
    if (!track) throw new NotFoundException("Track not found for this release.");
  }

  /** Save or replace the intro of one track. Authorization comes before any check of the file. */
  async setIntro(
    releaseId: string,
    trackId: string,
    userId: string,
    file: { buffer: Buffer; mimetype: string; size: number } | undefined,
    ownVoice: unknown,
  ): Promise<OwnerTrackIntro> {
    await this.assertManagedTrack(releaseId, trackId, userId);
    if (!isOwnVoiceConfirmed(ownVoice)) {
      throw new BadRequestException("Confirm that the intro is your own voice, recorded by you.");
    }
    if (!file || !file.buffer?.length) throw new BadRequestException("Add a recording or an audio file.");
    if (file.size > TRACK_INTRO_MAX_UPLOAD_BYTES || file.buffer.length > TRACK_INTRO_MAX_UPLOAD_BYTES) {
      throw new BadRequestException("That file is too large. An intro is at most 20 seconds.");
    }
    if (!isAcceptedIntroMimeType(file.mimetype)) {
      throw new BadRequestException("Use an audio recording or file (WebM, Ogg, M4A, MP3 or WAV).");
    }

    const { mp3, durationMs } = await this.transcode(file.buffer);
    const stored = await this.storageProvider.upload(mp3, `intro-${trackId}-${randomUUID()}.mp3`, "audio/mpeg");
    const previous = await prisma.trackArtistIntro.findUnique({ where: { trackId }, select: { uri: true } });
    const data = {
      uri: stored.uri,
      storageProvider: stored.provider,
      mimeType: "audio/mpeg",
      durationMs,
      bytes: mp3.length,
      authorUserId: userId,
      ownVoiceAttestedAt: new Date(),
      ownVoiceAttestation: TRACK_INTRO_OWN_VOICE_ATTESTATION,
      status: "active",
      removedAt: null,
    };
    const row = await prisma.trackArtistIntro.upsert({
      where: { trackId },
      create: { trackId, ...data },
      update: data,
      select: { status: true, durationMs: true, updatedAt: true },
    });
    if (previous && previous.uri !== stored.uri) await this.deleteStored(previous.uri);
    return ownerTrackIntroView(row);
  }

  /** The artist removes their intro; the stored audio is deleted too. */
  async deleteIntro(releaseId: string, trackId: string, userId: string): Promise<{ removed: boolean }> {
    await this.assertManagedTrack(releaseId, trackId, userId);
    const row = await prisma.trackArtistIntro.findUnique({ where: { trackId }, select: { uri: true } });
    if (!row) return { removed: false };
    await prisma.trackArtistIntro.delete({ where: { trackId } });
    await this.deleteStored(row.uri);
    return { removed: true };
  }

  /**
   * An operator takes an intro down after a report. It stops playing
   * everywhere at once; the audio is kept for the review record until the
   * artist replaces or removes it.
   */
  async removeByOperator(trackId: string): Promise<{ removed: boolean }> {
    // Who removed it is recorded by the route's admin audit event.
    const { count } = await prisma.trackArtistIntro.updateMany({
      where: { trackId, status: "active" },
      data: { status: "removed", removedAt: new Date() },
    });
    return { removed: count > 0 };
  }

  /** The intro audio for listeners: active intros of publicly playable tracks only. */
  async getPublicAudio(trackId: string): Promise<Buffer | null> {
    const row = await prisma.trackArtistIntro.findUnique({ where: { trackId }, select: { uri: true, status: true } });
    if (!row || row.status !== "active") return null;
    if (!(await this.catalogService.isTrackPubliclyPlayable(trackId))) return null;
    return this.storageProvider.download(row.uri);
  }

  /** The intro audio for the people who manage the release (to preview), whatever its status. */
  async getOwnerAudio(releaseId: string, trackId: string, userId: string): Promise<Buffer | null> {
    if (!(await hasReleaseManagementAccess(userId, releaseId, "catalog_read"))) {
      throw new ForbiddenException("Not authorized to manage this release");
    }
    const row = await prisma.trackArtistIntro.findFirst({
      where: { trackId, track: { releaseId } },
      select: { uri: true },
    });
    return row ? this.storageProvider.download(row.uri) : null;
  }

  private async deleteStored(uri: string) {
    try {
      await this.storageProvider.delete(uri);
    } catch (error) {
      this.logger.warn(`could not delete a replaced intro: ${error instanceof Error ? error.message : "unknown"}`);
    }
  }
}
