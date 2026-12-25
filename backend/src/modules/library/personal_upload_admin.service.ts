import { Injectable, NotFoundException } from "@nestjs/common";
import { prisma } from "../../db/prisma";
import { isSurfaceEnabled } from "../../config/product_surfaces";
import { StorageProvider } from "../storage/storage_provider";
import { personalUploadAllowanceSeconds, personalUploadTotalSeconds } from "./personal_upload.config";
import { COUNTED, PersonalUploadService } from "./personal_upload.service";

/** Wallet sign-in creates accounts with a generated address, not a real mailbox. */
function isPlaceholderEmail(email: string): boolean {
  return /@wallet\.(resonate|placeholder)$/i.test(email);
}

/** Listeners shown, largest first. Blocked listeners are always shown. */
const MAX_LISTENERS = 200;

export type PersonalUploadListener = {
  userId: string;
  displayName: string | null;
  email: string | null;
  usedSeconds: number;
  files: number;
  lastAddedAt: string | null;
  blockedAt: string | null;
};

/**
 * What an operator sees of listeners' own music (#3081): how much room is
 * used and by whom, never what the music is. Titles, covers and the audio stay
 * with the listener. The operator can stop one listener from adding more, and
 * take a listener's copies offline.
 */
@Injectable()
export class PersonalUploadAdminService {
  constructor(
    private readonly storage: StorageProvider,
    private readonly uploads: PersonalUploadService,
  ) {}

  async report() {
    const [total, byStatus, waitingDeletion, largest, listeners, blocked] = await Promise.all([
      prisma.personalUpload.aggregate({ where: COUNTED, _sum: { durationSeconds: true } }),
      prisma.personalUpload.groupBy({ by: ["status"], where: { libraryTrackId: { not: null } }, _count: { _all: true } }),
      prisma.personalUpload.count({ where: { libraryTrackId: null } }),
      prisma.personalUpload.groupBy({
        by: ["userId"],
        where: COUNTED,
        _sum: { durationSeconds: true },
        _count: { _all: true },
        _max: { createdAt: true },
        orderBy: { _sum: { durationSeconds: "desc" } },
        take: MAX_LISTENERS,
      }),
      prisma.personalUpload.findMany({ where: COUNTED, distinct: ["userId"], select: { userId: true } }),
      prisma.user.findMany({ where: { personalUploadsBlockedAt: { not: null } }, select: { id: true } }),
    ]);
    const usage = new Map(largest.map((row) => [row.userId, row]));
    const ids = [...new Set([...usage.keys(), ...blocked.map((user) => user.id)])];
    const users = await prisma.user.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        email: true,
        personalUploadsBlockedAt: true,
        artist: { select: { displayName: true } },
        communityProfile: { select: { displayName: true } },
      },
    });
    const rows: PersonalUploadListener[] = users
      .map((user) => {
        const used = usage.get(user.id);
        return {
          userId: user.id,
          displayName: user.communityProfile?.displayName ?? user.artist?.displayName ?? null,
          email: isPlaceholderEmail(user.email) ? null : user.email,
          usedSeconds: used?._sum.durationSeconds ?? 0,
          files: used?._count._all ?? 0,
          lastAddedAt: used?._max.createdAt?.toISOString() ?? null,
          blockedAt: user.personalUploadsBlockedAt?.toISOString() ?? null,
        };
      })
      .sort((a, b) => b.usedSeconds - a.usedSeconds || a.userId.localeCompare(b.userId));
    const count = (status: string) => byStatus.find((row) => row.status === status)?._count._all ?? 0;
    return {
      enabled: this.storage.keepsFilesPrivate && isSurfaceEnabled("personalUploads"),
      usedSeconds: total._sum.durationSeconds ?? 0,
      totalSeconds: personalUploadTotalSeconds(),
      perListenerSeconds: personalUploadAllowanceSeconds(),
      listenerCount: listeners.length,
      files: {
        ready: count("ready"),
        sending: count("uploading"),
        preparing: count("processing"),
        failed: count("failed"),
        waitingDeletion,
      },
      listeners: rows,
    };
  }

  async setBlocked(userId: string, blocked: boolean) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { personalUploadsBlockedAt: true } });
    if (!user) throw new NotFoundException("Account not found");
    // Blocking twice keeps the first date.
    const blockedAt = blocked ? (user.personalUploadsBlockedAt ?? new Date()) : null;
    await prisma.user.update({ where: { id: userId }, data: { personalUploadsBlockedAt: blockedAt } });
    return { userId, blocked, blockedAt: blockedAt?.toISOString() ?? null };
  }

  async removeFiles(userId: string) {
    return { userId, removed: await this.uploads.removeAllFor(userId) };
  }
}
