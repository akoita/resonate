import { HttpException, Injectable, Optional, Logger, NotFoundException, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { Prisma, type PersonalUpload } from "@prisma/client";
import { randomUUID } from "crypto";
import type { Response } from "express";
import { appendFile, mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { shouldRunBackgroundLoop } from "../../config/runtime_mode";
import { assertSurfaceEnabled, isSurfaceEnabled, SurfaceDisabledException } from "../../config/product_surfaces";
import { prisma } from "../../db/prisma";
import { accountChanged } from "../../events/event_types";
import { EventBus } from "../shared/event_bus";
import { validateArtworkUpload } from "../shared/artwork-validation";
import { MP3_MIME_TYPE } from "../shared/stem-media";
import { sendStoredAudio } from "../storage/send_stored_audio";
import { StorageProvider } from "../storage/storage_provider";
import { findOwnedLibraryTrack } from "./library.service";
import {
  PERSONAL_UPLOAD_ABANDONED_MS,
  PERSONAL_UPLOAD_EXTENSIONS,
  PERSONAL_UPLOAD_LEASE_MS,
  PERSONAL_UPLOAD_MAX_ARTWORK_BYTES,
  PERSONAL_UPLOAD_MAX_ATTEMPTS,
  PERSONAL_UPLOAD_MAX_FILE_BYTES,
  PERSONAL_UPLOAD_MAX_OPEN,
  PERSONAL_UPLOAD_MAX_PENDING_BYTES,
  PERSONAL_UPLOAD_MAX_TRACK_SECONDS,
  PERSONAL_UPLOAD_PART_BYTES,
  personalUploadAllowanceSeconds,
  personalUploadTotalSeconds,
} from "./personal_upload.config";
import { checkUploadSounds } from "./catalog_sound_match";
import { fingerprintAudio, preparePersonalAudio, UnplayableFileError, type PreparedAudio } from "./personal_upload_audio";
import { PersonalUploadLinkService } from "./personal_upload_link.service";

/**
 * Listeners' own music, playable on all their devices (#3081).
 *
 * A personal upload is a private copy attached to the listener's own `local`
 * library row. It is never a Release, Track or Stem, so nothing that works on
 * the catalog (search, charts, recommendations, plays, payouts, agents) can
 * reach it, and only the account that sent it can get a link to it.
 */

const SWEEP_INTERVAL_MS = 15_000;
/** A copy whose sound could not be read is tried again after this long. */
const FINGERPRINT_RETRY_MS = 7 * 24 * 60 * 60_000;
const SWEEP_BATCH = 20;
/** Reserving the measured length may differ this much from the declared one. */
const DURATION_SLACK_SECONDS = 5;
/** No audio format we accept uses more bytes per second (24-bit, 192 kHz, stereo). */
const MAX_BYTES_PER_SECOND = 1_200_000;
/**
 * CD quality, for a file whose length nobody could read. A low guess is safe,
 * because the measured length is checked again; a high one would refuse music
 * that fits.
 */
const CD_BYTES_PER_SECOND = 176_400;

export type PersonalUploadRefusal =
  | "blocked"
  | "rights_not_confirmed"
  | "file_empty"
  | "file_too_large"
  | "too_long"
  | "over_limit"
  | "service_full"
  | "busy"
  | "not_a_local_file"
  | "wrong_part"
  | "out_of_order"
  | "incomplete"
  | "not_ready";

const REFUSALS: Record<PersonalUploadRefusal, { status: number; message: string }> = {
  blocked: { status: 403, message: "Adding your own music is turned off for this account. Contact support." },
  rights_not_confirmed: { status: 400, message: "Confirm that you may keep a personal copy of this music." },
  file_empty: { status: 400, message: "This file is empty." },
  file_too_large: { status: 413, message: "This file is larger than 200 MB." },
  too_long: { status: 400, message: "This file is longer than 3 hours." },
  over_limit: { status: 409, message: "This would go over the hours of your own music you can keep online." },
  service_full: { status: 503, message: "Uploads are full for now. Nothing already online is affected." },
  busy: { status: 429, message: "Other files are still being sent or prepared. Try again shortly." },
  not_a_local_file: { status: 400, message: "Only a file of your own can be uploaded." },
  wrong_part: { status: 400, message: "This part of the file does not have the expected size." },
  out_of_order: { status: 409, message: "An earlier part of this file is missing." },
  incomplete: { status: 409, message: "Some parts of this file have not arrived yet." },
  not_ready: { status: 409, message: "This copy is not ready to play." },
};

export function refusal(code: PersonalUploadRefusal, extra: Record<string, unknown> = {}): HttpException {
  const { status, message } = REFUSALS[code];
  return new HttpException({ statusCode: status, code, message, ...extra }, status);
}

export type StartPersonalUpload = {
  trackId: string;
  sizeBytes: number;
  durationSeconds?: number | null;
  rightsConfirmed: boolean;
  newTrack?: boolean;
};

export type PersonalUploadView = {
  id: string;
  trackId: string;
  status: string;
  failureCode: string | null;
  durationSeconds: number;
  partBytes: number;
  partCount: number;
  receivedParts: number;
  artworkUrl: string | null;
};

type UploadWithTrack = PersonalUpload & { libraryTrack: { id: string; clientKey: string | null } | null };

const WITH_TRACK = { libraryTrack: { select: { id: true, clientKey: true } } } as const;

/** Rows that use the listener's allowance: attached to their library, and not refused. */
export const COUNTED = { libraryTrackId: { not: null }, status: { not: "failed" } };

@Injectable()
export class PersonalUploadService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PersonalUploadService.name);
  private interval: NodeJS.Timeout | null = null;
  private sweepInFlight: Promise<void> | null = null;
  private runsSweep = false;

  constructor(
    private readonly storage: StorageProvider,
    private readonly links: PersonalUploadLinkService,
    @Optional() private readonly eventBus?: EventBus,
  ) {}

  /** The listener's other open devices read where their online copies stand. */
  private announce(userId: string): void {
    this.eventBus?.publish(accountChanged(userId, "library"));
  }

  onModuleInit() {
    if (process.env.NODE_ENV === "test") return;
    if (!shouldRunBackgroundLoop("personalUploadSweep", this.logger)) return;
    this.runsSweep = true;
    this.interval = setInterval(() => this.kick(), SWEEP_INTERVAL_MS);
    this.interval.unref?.();
    this.kick();
  }

  onModuleDestroy() {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    this.runsSweep = false;
  }

  // ============ What the listener sees ============

  async overview(userId: string) {
    const [usedSeconds, blocked, uploads] = await Promise.all([
      this.usedSeconds(prisma, { userId }),
      isBlocked(userId),
      prisma.personalUpload.findMany({
        where: { userId, libraryTrackId: { not: null } },
        include: WITH_TRACK,
        orderBy: { createdAt: "desc" },
      }),
    ]);
    return {
      enabled: this.storage.keepsFilesPrivate && isSurfaceEnabled("personalUploads"),
      blocked,
      usedSeconds,
      limitSeconds: personalUploadAllowanceSeconds(),
      maxFileBytes: PERSONAL_UPLOAD_MAX_FILE_BYTES,
      maxTrackSeconds: PERSONAL_UPLOAD_MAX_TRACK_SECONDS,
      extensions: PERSONAL_UPLOAD_EXTENSIONS,
      uploads: uploads.map((upload) => this.present(upload)),
    };
  }

  /** Adds `onlineCopy` to the listener's own files that have one. */
  async annotate<T extends { id: string; source: string }>(
    userId: string,
    tracks: T[],
  ): Promise<Array<T & { onlineCopy?: PersonalUploadView }>> {
    if (!tracks.some((track) => track.source === "local")) return tracks;
    const uploads = await prisma.personalUpload.findMany({
      where: { userId, libraryTrackId: { not: null } },
      include: WITH_TRACK,
    });
    if (uploads.length === 0) return tracks;
    const byTrack = new Map(uploads.map((upload) => [trackIdOf(upload), this.present(upload)]));
    return tracks.map((track) => {
      const onlineCopy = track.source === "local" ? byTrack.get(track.id) : undefined;
      return onlineCopy ? { ...track, onlineCopy } : track;
    });
  }

  // ============ Sending a file ============

  async start(userId: string, input: StartPersonalUpload): Promise<PersonalUploadView> {
    assertSurfaceEnabled("personalUploads");
    if (!this.storage.keepsFilesPrivate) throw new SurfaceDisabledException("personalUploads");
    if (await isBlocked(userId)) throw refusal("blocked");
    if (input.rightsConfirmed !== true) throw refusal("rights_not_confirmed");
    if (input.sizeBytes < 1) throw refusal("file_empty");
    if (input.sizeBytes > PERSONAL_UPLOAD_MAX_FILE_BYTES) throw refusal("file_too_large");
    const declared = input.durationSeconds && input.durationSeconds > 0 ? input.durationSeconds : null;
    if (declared !== null && declared > PERSONAL_UPLOAD_MAX_TRACK_SECONDS + 1) throw refusal("too_long");

    const track = await findOwnedLibraryTrack(userId, input.trackId);
    if (!track) throw new NotFoundException("Library track not found");
    if (track.source !== "local") throw refusal("not_a_local_file");

    // The declared length only reserves room until the real one is measured, but
    // it cannot be shorter than the file's size allows.
    const reserved = Math.min(
      PERSONAL_UPLOAD_MAX_TRACK_SECONDS,
      Math.max(
        declared ?? track.duration ?? input.sizeBytes / CD_BYTES_PER_SECOND,
        input.sizeBytes / MAX_BYTES_PER_SECOND,
      ),
    );

    const upload = await prisma.$transaction(async (tx) => {
      // One start at a time per listener, so two devices cannot both take the last hour.
      await lockUser(tx, userId);
      const existing = await tx.personalUpload.findUnique({
        where: { libraryTrackId: track.id },
        include: WITH_TRACK,
      });
      if (existing) {
        const resumable = existing.status === "uploading" && existing.sizeBytes === input.sizeBytes;
        if (resumable || existing.status === "processing" || existing.status === "ready") return existing;
        await tx.personalUpload.update({ where: { id: existing.id }, data: { libraryTrackId: null } });
      }

      const limitSeconds = personalUploadAllowanceSeconds();
      const usedSeconds = await this.usedSeconds(tx, { userId });
      if (usedSeconds + reserved > limitSeconds) throw refusal("over_limit", { usedSeconds, limitSeconds });
      // Not locked across listeners: the total may be passed by a few files at most.
      if ((await this.usedSeconds(tx, {})) + reserved > personalUploadTotalSeconds()) throw refusal("service_full");

      const pending = await tx.personalUpload.findMany({
        where: { userId, libraryTrackId: { not: null }, status: { in: ["uploading", "processing"] } },
        select: { status: true, sizeBytes: true },
      });
      const open = pending.filter((row) => row.status === "uploading").length;
      const pendingBytes = pending.reduce((sum, row) => sum + row.sizeBytes, 0);
      if (open >= PERSONAL_UPLOAD_MAX_OPEN || pendingBytes + input.sizeBytes > PERSONAL_UPLOAD_MAX_PENDING_BYTES) {
        throw refusal("busy");
      }

      return tx.personalUpload.create({
        data: {
          userId,
          libraryTrackId: track.id,
          sizeBytes: input.sizeBytes,
          durationSeconds: reserved,
          partCount: Math.ceil(input.sizeBytes / PERSONAL_UPLOAD_PART_BYTES),
          rightsConfirmedAt: new Date(),
          newTrack: input.newTrack === true,
        },
        include: WITH_TRACK,
      });
    });
    return this.present(upload);
  }

  /** Stores the next part. Sending a part again after a lost answer changes nothing. */
  async receivePart(userId: string, id: string, index: number, data: Buffer): Promise<{ receivedParts: number }> {
    const upload = await this.owned(userId, id);
    if (await isBlocked(userId)) throw refusal("blocked");
    if (index < 0 || index >= upload.partCount) throw refusal("wrong_part");
    if (upload.status !== "uploading" || index < upload.partUris.length) {
      return { receivedParts: upload.status === "uploading" ? upload.partUris.length : upload.partCount };
    }
    if (index > upload.partUris.length) throw refusal("out_of_order", { receivedParts: upload.partUris.length });
    const last = index === upload.partCount - 1;
    const expected = last
      ? upload.sizeBytes - PERSONAL_UPLOAD_PART_BYTES * (upload.partCount - 1)
      : PERSONAL_UPLOAD_PART_BYTES;
    if (data.length !== expected) throw refusal("wrong_part");

    const stored = await this.storage.upload(data, `${randomUUID()}.part`, "application/octet-stream", {
      prefix: "personal",
    });
    const { count } = await prisma.personalUpload.updateMany({
      where: {
        id,
        userId,
        status: "uploading",
        libraryTrackId: { not: null },
        partUris: { equals: upload.partUris },
      },
      data: { partUris: [...upload.partUris, stored.uri] },
    });
    if (count === 0) {
      // The same part arrived twice at once, or the upload was removed meanwhile.
      await this.discard(id, stored.uri);
      return { receivedParts: (await this.owned(userId, id)).partUris.length };
    }
    return { receivedParts: index + 1 };
  }

  async complete(userId: string, id: string): Promise<PersonalUploadView> {
    const upload = await this.owned(userId, id);
    if (upload.status === "uploading") {
      if (await isBlocked(userId)) throw refusal("blocked");
      if (upload.partUris.length !== upload.partCount) {
        throw refusal("incomplete", { receivedParts: upload.partUris.length });
      }
      await prisma.personalUpload.updateMany({ where: { id, status: "uploading" }, data: { status: "processing" } });
      this.announce(userId);
      this.kick();
    }
    return this.present(await this.owned(userId, id));
  }

  async setArtwork(userId: string, id: string, data: Buffer, mimeType: string | undefined): Promise<PersonalUploadView> {
    const upload = await this.owned(userId, id);
    const image = validateArtworkUpload(
      { buffer: data, mimetype: mimeType },
      { field: "Cover", maxBytes: PERSONAL_UPLOAD_MAX_ARTWORK_BYTES, maxInputPixels: 2048 * 2048 },
    );
    const extension = image.mimeType === "image/jpeg" ? "jpg" : image.mimeType === "image/png" ? "png" : "webp";
    const stored = await this.storage.upload(data, `${randomUUID()}.${extension}`, image.mimeType, {
      prefix: "personal",
    });
    const { count } = await prisma.personalUpload.updateMany({
      where: { id, userId, libraryTrackId: { not: null }, artworkUri: upload.artworkUri },
      data: { artworkUri: stored.uri },
    });
    await this.discard(id, count === 1 ? upload.artworkUri : stored.uri);
    if (count === 1) this.announce(userId);
    return this.present(await this.owned(userId, id));
  }

  /** Takes the copy offline and frees its hours at once. The library row stays. */
  async remove(userId: string, id: string): Promise<void> {
    const { count } = await prisma.personalUpload.updateMany({
      where: { id, userId, libraryTrackId: { not: null } },
      data: { libraryTrackId: null },
    });
    if (count === 0) throw new NotFoundException("Upload not found");
    this.announce(userId);
    this.kick();
  }

  /** An operator takes all of one listener's copies offline. Their library rows stay. */
  async removeAllFor(userId: string): Promise<number> {
    const { count } = await prisma.personalUpload.updateMany({
      where: { userId, libraryTrackId: { not: null } },
      data: { libraryTrackId: null },
    });
    if (count > 0) {
      this.announce(userId);
      this.kick();
    }
    return count;
  }

  // ============ Playing it back ============

  async audioLink(userId: string, id: string): Promise<{ url: string; expiresAt: string }> {
    const upload = await this.owned(userId, id);
    if (upload.status !== "ready") throw refusal("not_ready", { status: upload.status });
    const { path, expiresAt } = this.links.audioPath(id);
    return { url: path, expiresAt };
  }

  async sendAudio(id: string, token: unknown, range: string | undefined, res: Response): Promise<void> {
    const upload = this.links.verify("audio", id, token) ? await this.attached(id) : null;
    if (!upload?.fileUri || upload.status !== "ready") {
      res.status(404).set({ "Cache-Control": "no-store" }).end();
      return;
    }
    await sendStoredAudio(this.storage, upload.fileUri, MP3_MIME_TYPE, range, res);
  }

  async sendArtwork(id: string, token: unknown, res: Response): Promise<void> {
    const upload = this.links.verify("artwork", id, token) ? await this.attached(id) : null;
    const data = upload?.artworkUri ? await this.storage.download(upload.artworkUri) : null;
    if (!upload?.artworkUri || !data) {
      res.status(404).set({ "Cache-Control": "no-store" }).end();
      return;
    }
    res.status(200).set({
      "Content-Type": imageMimeType(upload.artworkUri),
      "Content-Length": String(data.length),
      "Cache-Control": "private, max-age=86400",
    });
    res.end(data);
  }

  // ============ Background work ============

  /** Starts a sweep now in a process that runs them; elsewhere the worker's timer does it. */
  private kick(): void {
    if (!this.runsSweep) return;
    void this.runSweep().catch((err) => this.logger.error(`Personal upload sweep failed: ${err}`));
  }

  /** Prepares waiting files and deletes what nobody owns any more. Concurrent callers share one run. */
  runSweep(): Promise<void> {
    if (!this.sweepInFlight) {
      this.sweepInFlight = this.sweep().finally(() => {
        this.sweepInFlight = null;
      });
    }
    return this.sweepInFlight;
  }

  private async sweep(): Promise<void> {
    const now = new Date();
    const abandoned = {
      status: "uploading",
      updatedAt: { lt: new Date(now.getTime() - PERSONAL_UPLOAD_ABANDONED_MS) },
    };
    // A song that was only ever this upload goes too, unless a device has found
    // its file in a folder since. Deleting the row detaches the upload.
    await prisma.libraryTrack.deleteMany({
      where: { source: "local", sourceFolder: null, personalUpload: { is: { ...abandoned, newTrack: true } } },
    });
    await prisma.personalUpload.updateMany({
      where: { ...abandoned, libraryTrackId: { not: null } },
      data: { libraryTrackId: null },
    });
    // A process that died on its last try leaves the row in "processing".
    await prisma.personalUpload.updateMany({
      where: {
        status: "processing",
        attempts: { gte: PERSONAL_UPLOAD_MAX_ATTEMPTS },
        OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
      },
      data: { status: "failed", failureCode: "processing_failed" },
    });

    const detached = await prisma.personalUpload.findMany({
      // A file being prepared keeps its row until that ends, so nothing it stores is lost track of.
      where: { libraryTrackId: null, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
      orderBy: { updatedAt: "asc" },
      take: SWEEP_BATCH * 5,
    });
    for (const upload of detached) await purgeUpload(this.storage, upload, this.logger);

    const leftovers = await prisma.personalUpload.findMany({
      where: {
        OR: [
          { status: { in: ["ready", "failed"] }, partUris: { isEmpty: false } },
          { discardedUris: { isEmpty: false } },
        ],
        libraryTrackId: { not: null },
      },
      take: SWEEP_BATCH,
    });
    for (const upload of leftovers) await this.deleteLeftovers(upload);

    for (let done = 0; done < SWEEP_BATCH; done += 1) {
      const claimed = await this.claimNext();
      if (!claimed) break;
      await this.process(claimed);
    }

    // "Also on Resonate" by sound (#3180): only an extra, so its failures stay here,
    // and one step failing does not stop the other.
    for (const step of [() => this.fingerprintOlderCopies(), () => checkUploadSounds(SWEEP_BATCH)]) {
      try {
        await step();
      } catch (err) {
        this.logger.warn(`Comparing own music with the catalog failed: ${err instanceof Error ? err.message : err}`);
      }
    }
  }

  /**
   * Copies made before #3180 have no fingerprint yet: a few get theirs on each
   * sweep. One that cannot be read now is tried again a week later, and never
   * keeps the others waiting.
   */
  private async fingerprintOlderCopies(now = new Date()): Promise<void> {
    const retryBefore = new Date(now.getTime() - FINGERPRINT_RETRY_MS);
    const copies = await prisma.personalUpload.findMany({
      where: {
        status: "ready",
        libraryTrackId: { not: null },
        fileUri: { not: null },
        fingerprint: null,
        OR: [{ fingerprintedAt: null }, { fingerprintedAt: { lt: retryBefore } }],
      },
      select: { id: true, fileUri: true },
      orderBy: [{ fingerprintedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
      take: SWEEP_BATCH,
    });
    for (const copy of copies) {
      let fingerprint: string | null = null;
      let directory: string | null = null;
      try {
        const audio = await this.storage.download(copy.fileUri!);
        if (audio) {
          directory = await mkdtemp(join(tmpdir(), "resonate-sound-"));
          const path = join(directory, "copy.mp3");
          await appendFile(path, audio);
          fingerprint = await this.fingerprint(path);
        }
      } catch (err) {
        this.logger.warn(`An online copy could not be read for its sound: ${err instanceof Error ? err.message : err}`);
      } finally {
        if (directory) await rm(directory, { recursive: true, force: true }).catch(() => undefined);
      }
      await prisma.personalUpload.updateMany({
        where: { id: copy.id },
        data: { fingerprint, fingerprintedAt: now },
      });
    }
  }

  /** Seam for tests; production always uses ffmpeg. */
  protected fingerprint(path: string): Promise<string | null> {
    return fingerprintAudio(path);
  }

  /** Takes the oldest waiting file. The lease keeps other instances off it. */
  private async claimNext(): Promise<PersonalUpload | null> {
    const now = new Date();
    const free = { OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] };
    const next = await prisma.personalUpload.findFirst({
      where: {
        status: "processing",
        libraryTrackId: { not: null },
        attempts: { lt: PERSONAL_UPLOAD_MAX_ATTEMPTS },
        ...free,
      },
      orderBy: { createdAt: "asc" },
    });
    if (!next) return null;
    const { count } = await prisma.personalUpload.updateMany({
      where: { id: next.id, status: "processing", attempts: next.attempts, ...free },
      data: { attempts: { increment: 1 }, leaseUntil: new Date(now.getTime() + PERSONAL_UPLOAD_LEASE_MS) },
    });
    // Another instance took it first: look again on the next sweep.
    return count === 1 ? { ...next, attempts: next.attempts + 1 } : null;
  }

  private async process(upload: PersonalUpload): Promise<void> {
    const heartbeat = setInterval(() => {
      void prisma.personalUpload
        .updateMany({
          where: { id: upload.id, status: "processing" },
          data: { leaseUntil: new Date(Date.now() + PERSONAL_UPLOAD_LEASE_MS) },
        })
        .catch(() => undefined);
    }, PERSONAL_UPLOAD_LEASE_MS / 3);
    let directory: string | null = null;
    try {
      directory = await mkdtemp(join(tmpdir(), "resonate-personal-"));
      const input = join(directory, "input");
      for (const uri of upload.partUris) {
        const part = await this.storage.download(uri);
        if (!part) throw new Error("a stored part could not be read");
        await appendFile(input, part);
      }
      const prepared = await this.prepare(input, directory);
      // The temp directory may be memory-backed, so the input goes before the upload.
      await rm(input, { force: true });
      const failure = await this.publish(upload, prepared);
      if (failure) await this.fail(upload, failure);
    } catch (err) {
      if (err instanceof UnplayableFileError) {
        await this.fail(upload, err.reason);
      } else {
        this.logger.warn(`Personal upload ${upload.id} failed (try ${upload.attempts}): ${err instanceof Error ? err.message : err}`);
        if (upload.attempts >= PERSONAL_UPLOAD_MAX_ATTEMPTS) await this.fail(upload, "processing_failed");
        else {
          await prisma.personalUpload.updateMany({
            where: { id: upload.id, status: "processing" },
            data: { leaseUntil: new Date(Date.now() + 60_000) },
          });
        }
      }
    } finally {
      clearInterval(heartbeat);
      if (directory) await rm(directory, { recursive: true, force: true }).catch(() => undefined);
      // Removed meanwhile: let the next sweep delete everything now, not after the lease.
      await prisma.personalUpload.updateMany({
        where: { id: upload.id, libraryTrackId: null },
        data: { leaseUntil: null },
      });
    }
  }

  /** Seam for tests; production always uses ffmpeg. */
  protected prepare(input: string, directory: string): Promise<PreparedAudio> {
    return preparePersonalAudio(input, directory);
  }

  /** Stores the prepared copy and turns it on, unless it no longer fits or was removed meanwhile. */
  private async publish(upload: PersonalUpload, prepared: PreparedAudio): Promise<"over_limit" | null> {
    const stored = await this.storage.uploadFile(prepared.path, `${randomUUID()}.mp3`, MP3_MIME_TYPE, {
      prefix: "personal",
    });
    let outcome: "ready" | "over_limit" | "gone";
    try {
      outcome = await prisma.$transaction(async (tx) => {
        await lockUser(tx, upload.userId);
        if (prepared.durationSeconds > upload.durationSeconds + DURATION_SLACK_SECONDS) {
          const others = await this.usedSeconds(tx, { userId: upload.userId, id: { not: upload.id } });
          if (others + prepared.durationSeconds > personalUploadAllowanceSeconds()) return "over_limit" as const;
        }
        const { count } = await tx.personalUpload.updateMany({
          where: { id: upload.id, status: "processing", libraryTrackId: { not: null } },
          data: {
            status: "ready",
            failureCode: null,
            fileUri: stored.uri,
            fileBytes: prepared.bytes,
            durationSeconds: prepared.durationSeconds,
            fingerprint: prepared.fingerprint ?? null,
            fingerprintedAt: new Date(),
            readyAt: new Date(),
            leaseUntil: null,
          },
        });
        if (count === 0) return "gone" as const;
        // Some browsers cannot read a file's length; now it is known.
        await tx.libraryTrack.updateMany({
          where: { id: upload.libraryTrackId ?? "", duration: null },
          data: { duration: prepared.durationSeconds },
        });
        return "ready" as const;
      });
    } catch (err) {
      await this.discard(upload.id, stored.uri);
      throw err;
    }
    if (outcome !== "ready") await this.discard(upload.id, stored.uri);
    if (outcome === "over_limit") return "over_limit";
    if (outcome === "ready") {
      // Announced first: clearing the sent parts can take a while.
      this.announce(upload.userId);
      await this.deleteLeftovers({ ...upload, status: "ready", discardedUris: [] });
    }
    return null;
  }

  private async fail(upload: PersonalUpload, failureCode: string): Promise<void> {
    await prisma.personalUpload.updateMany({
      where: { id: upload.id, status: "processing" },
      data: { status: "failed", failureCode, leaseUntil: null },
    });
    this.announce(upload.userId);
    await this.deleteLeftovers({ ...upload, status: "failed", discardedUris: [] });
  }

  /** Deletes files a live row no longer needs; those storage refuses stay listed for the next sweep. */
  private async deleteLeftovers(
    upload: Pick<PersonalUpload, "id" | "status" | "partUris" | "discardedUris">,
  ): Promise<void> {
    // The parts of an unfinished upload are still wanted.
    const parts = upload.status === "ready" || upload.status === "failed" ? upload.partUris : [];
    for (const [column, uris] of [["partUris", parts], ["discardedUris", upload.discardedUris]] as const) {
      if (uris.length === 0) continue;
      const kept = await deleteStored(this.storage, uris);
      await prisma.personalUpload.updateMany({
        where: { id: upload.id, [column]: { equals: uris } },
        data: { [column]: kept },
      });
    }
  }

  /** Deletes a file no row will point at; if storage refuses, the row remembers it. */
  private async discard(id: string, uri: string | null): Promise<void> {
    if (!uri || (await this.storage.deleteConfirmed(uri))) return;
    const { count } = await prisma.personalUpload.updateMany({
      where: { id },
      data: { discardedUris: { push: uri } },
    });
    if (count === 0) this.logger.error("A file of a removed personal upload could not be deleted from storage");
  }

  // ============ Shared reads ============

  private async usedSeconds(
    client: Pick<Prisma.TransactionClient, "personalUpload">,
    where: Prisma.PersonalUploadWhereInput,
  ): Promise<number> {
    const { _sum } = await client.personalUpload.aggregate({
      where: { ...COUNTED, ...where },
      _sum: { durationSeconds: true },
    });
    return _sum.durationSeconds ?? 0;
  }

  private async owned(userId: string, id: string): Promise<UploadWithTrack> {
    const upload = await prisma.personalUpload.findFirst({
      where: { id, userId, libraryTrackId: { not: null } },
      include: WITH_TRACK,
    });
    if (!upload) throw new NotFoundException("Upload not found");
    return upload;
  }

  private attached(id: string): Promise<PersonalUpload | null> {
    return prisma.personalUpload.findFirst({ where: { id, libraryTrackId: { not: null } } });
  }

  private present(upload: UploadWithTrack): PersonalUploadView {
    return {
      id: upload.id,
      trackId: trackIdOf(upload),
      status: upload.status,
      failureCode: upload.failureCode,
      durationSeconds: upload.durationSeconds,
      partBytes: PERSONAL_UPLOAD_PART_BYTES,
      partCount: upload.partCount,
      receivedParts: upload.status === "uploading" ? upload.partUris.length : upload.partCount,
      artworkUrl: upload.artworkUri ? this.links.artworkPath(upload.id, artworkVersion(upload.artworkUri)) : null,
    };
  }
}

type StoredFiles = Pick<PersonalUpload, "id" | "partUris" | "fileUri" | "artworkUri" | "discardedUris">;

/** Deletes files and returns those storage did not confirm. */
async function deleteStored(storage: StorageProvider, uris: string[]): Promise<string[]> {
  const kept: string[] = [];
  for (const uri of uris) {
    if (!(await storage.deleteConfirmed(uri).catch(() => false))) kept.push(uri);
  }
  return kept;
}

/**
 * Deletes every stored file of a detached upload, then its row. The row stays
 * while a file remains, so a later sweep tries again. Also used when an
 * account is erased.
 */
export async function purgeUpload(
  storage: StorageProvider,
  upload: StoredFiles,
  logger?: Pick<Logger, "warn">,
): Promise<boolean> {
  const uris = [...upload.partUris, ...upload.discardedUris, upload.fileUri, upload.artworkUri].filter(
    (uri): uri is string => Boolean(uri),
  );
  const kept = await deleteStored(storage, uris);
  if (kept.length > 0) {
    logger?.warn(`Personal upload ${upload.id}: ${kept.length} stored file(s) could not be deleted yet`);
    // To the back of the queue, so one stuck row never blocks the others.
    await prisma.personalUpload.updateMany({ where: { id: upload.id }, data: { updatedAt: new Date() } });
    return false;
  }
  await prisma.personalUpload.deleteMany({
    where: { id: upload.id, libraryTrackId: null, discardedUris: { equals: upload.discardedUris } },
  });
  return true;
}

/** The id the listener's devices know the row by (see `presentLibraryTrack`). */
function trackIdOf(upload: UploadWithTrack): string {
  return upload.libraryTrack?.clientKey ?? upload.libraryTrack?.id ?? "";
}

/** An operator stopped this listener from adding more (#3081). What is online keeps playing. */
async function isBlocked(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { personalUploadsBlockedAt: true } });
  return Boolean(user?.personalUploadsBlockedAt);
}

async function lockUser(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`);
}

function storedFilename(uri: string): string {
  return /([^/]+?)(?:\/blob)?$/.exec(uri)?.[1] ?? "";
}

/** Changes with the picture, so a browser never shows a replaced cover. */
export function artworkVersion(uri: string): string {
  return storedFilename(uri).slice(0, 8);
}

export function imageMimeType(uri: string): string {
  const name = storedFilename(uri);
  if (name.endsWith(".png")) return "image/png";
  return name.endsWith(".webp") ? "image/webp" : "image/jpeg";
}
