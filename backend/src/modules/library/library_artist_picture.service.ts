import { BadRequestException, HttpException, Injectable, Optional, Logger } from "@nestjs/common";
import { randomUUID } from "crypto";
import type { Response } from "express";
import { prisma } from "../../db/prisma";
import { assertSurfaceEnabled, SurfaceDisabledException } from "../../config/product_surfaces";
import { accountChanged } from "../../events/event_types";
import { EventBus } from "../shared/event_bus";
import { validateArtworkUpload } from "../shared/artwork-validation";
import { StorageProvider } from "../storage/storage_provider";
import { PERSONAL_UPLOAD_MAX_ARTWORK_BYTES } from "./personal_upload.config";
import { artworkVersion, imageMimeType } from "./personal_upload.service";
import { PersonalUploadLinkService } from "./personal_upload_link.service";

/** Pictures one listener may keep. Far above a real library's artists; it bounds storage. */
export const LIBRARY_ARTIST_PICTURE_LIMIT = 500;
const MAX_NAME_LENGTH = 200;

export type LibraryArtistPictureView = { name: string; url: string };

/** How an artist's name is matched: as the listener's tracks spell it, whatever the case. */
export function artistNameKey(name: unknown): string {
  const key = typeof name === "string" ? name.trim().toLowerCase() : "";
  if (!key || key.length > MAX_NAME_LENGTH) throw new BadRequestException("Give the artist's name.");
  return key;
}

/**
 * A picture a listener chooses for an artist of their own music (#3081), so
 * the artist looks the same on all their devices. Private to that listener:
 * it is never an `Artist` row, never public and never shown to anyone else.
 * Kept in the same private storage as their own music, behind the same switch.
 */
@Injectable()
export class LibraryArtistPictureService {
  private readonly logger = new Logger(LibraryArtistPictureService.name);

  constructor(
    private readonly storage: StorageProvider,
    private readonly links: PersonalUploadLinkService,
    @Optional() private readonly eventBus?: EventBus,
  ) {}

  /** The listener's other open devices read their artist pictures again. */
  private announce(userId: string): void {
    this.eventBus?.publish(accountChanged(userId, "library"));
  }

  async list(userId: string): Promise<LibraryArtistPictureView[]> {
    const rows = await prisma.libraryArtistPicture.findMany({ where: { userId }, orderBy: { nameKey: "asc" } });
    return rows.map((row) => this.present(row));
  }

  async set(userId: string, name: unknown, data: Buffer, mimeType: string | undefined): Promise<LibraryArtistPictureView> {
    this.assertOpen();
    const nameKey = artistNameKey(name);
    const image = validateArtworkUpload(
      { buffer: data, mimetype: mimeType },
      { field: "Picture", maxBytes: PERSONAL_UPLOAD_MAX_ARTWORK_BYTES, maxInputPixels: 2048 * 2048 },
    );
    const existing = await prisma.libraryArtistPicture.findUnique({ where: { userId_nameKey: { userId, nameKey } } });
    if (!existing && (await prisma.libraryArtistPicture.count({ where: { userId } })) >= LIBRARY_ARTIST_PICTURE_LIMIT) {
      throw new HttpException({ code: "too_many_pictures", message: "You have reached the number of artist pictures you can keep." }, 409);
    }
    const extension = image.mimeType === "image/jpeg" ? "jpg" : image.mimeType === "image/png" ? "png" : "webp";
    const stored = await this.storage.upload(data, `${randomUUID()}.${extension}`, image.mimeType, { prefix: "personal" });
    const row = await prisma.libraryArtistPicture.upsert({
      where: { userId_nameKey: { userId, nameKey } },
      create: { userId, nameKey, imageUri: stored.uri },
      update: { imageUri: stored.uri },
    });
    this.announce(userId);
    if (existing && existing.imageUri !== stored.uri) await this.discard(existing.imageUri);
    return this.present(row);
  }

  /** The artist was renamed in the listener's library: the picture follows the name. */
  async rename(userId: string, from: unknown, to: unknown): Promise<LibraryArtistPictureView | null> {
    const fromKey = artistNameKey(from);
    const toKey = artistNameKey(to);
    const row = await prisma.libraryArtistPicture.findUnique({ where: { userId_nameKey: { userId, nameKey: fromKey } } });
    if (!row) return null;
    if (fromKey === toKey) return this.present(row);
    // A picture already chosen for the new name is replaced by the one that moves.
    const replaced = await prisma.$transaction(async (tx) => {
      const taken = await tx.libraryArtistPicture.findUnique({ where: { userId_nameKey: { userId, nameKey: toKey } } });
      if (taken) await tx.libraryArtistPicture.delete({ where: { id: taken.id } });
      await tx.libraryArtistPicture.update({ where: { id: row.id }, data: { nameKey: toKey } });
      return taken?.imageUri ?? null;
    });
    this.announce(userId);
    if (replaced) await this.discard(replaced);
    return this.present({ ...row, nameKey: toKey });
  }

  async remove(userId: string, name: unknown): Promise<void> {
    const nameKey = artistNameKey(name);
    const row = await prisma.libraryArtistPicture.findUnique({ where: { userId_nameKey: { userId, nameKey } } });
    if (!row) return;
    await prisma.libraryArtistPicture.delete({ where: { id: row.id } });
    this.announce(userId);
    await this.discard(row.imageUri);
  }

  async sendFile(id: string, token: unknown, res: Response): Promise<void> {
    const row = this.links.verify("artist-picture", id, token)
      ? await prisma.libraryArtistPicture.findUnique({ where: { id } })
      : null;
    const data = row ? await this.storage.download(row.imageUri) : null;
    if (!row || !data) {
      res.status(404).set({ "Cache-Control": "no-store" }).end();
      return;
    }
    res.status(200).set({
      "Content-Type": imageMimeType(row.imageUri),
      "Content-Length": String(data.length),
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(data);
  }

  private assertOpen(): void {
    assertSurfaceEnabled("personalUploads");
    if (!this.storage.keepsFilesPrivate) throw new SurfaceDisabledException("personalUploads");
  }

  private present(row: { id: string; nameKey: string; imageUri: string }): LibraryArtistPictureView {
    return { name: row.nameKey, url: this.links.artistPicturePath(row.id, artworkVersion(row.imageUri)) };
  }

  private async discard(uri: string): Promise<void> {
    if (await this.storage.deleteConfirmed(uri)) return;
    this.logger.error("A replaced artist picture could not be deleted from storage");
  }
}
