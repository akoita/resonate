import { Injectable } from "@nestjs/common";
import { prisma } from "../../db/prisma";
import { mergeRecentPages, type RecentPage } from "./listening_recent_pages";
import { readListeningMemory } from "./listening_stats.service";

export interface RecentPages {
  pages: RecentPage[];
  /** The last Clear or taste reset: everything up to it is hidden, plays included. */
  clearedAt: string | null;
  /** Lets a device with a wrong clock date what it opens in server time. */
  serverTime: string;
}

/**
 * The pages a listener opened, kept on their account so "Jump back in" is the
 * same on each device. Follows the rule for plays: nothing is kept unless they
 * let Resonate remember their listening, and a taste reset forgets it. Read by
 * no other feature.
 */
@Injectable()
export class ListeningRecentPagesService {
  async read(userId: string, now: Date = new Date()): Promise<RecentPages> {
    const [memory, row] = await Promise.all([
      readListeningMemory(userId),
      prisma.listenerRecentPages.findUnique({ where: { userId } }),
    ]);
    const forgetBefore = latest(row?.clearedAt ?? null, memory.resetAt);
    const clearedAt = forgetBefore > 0 ? new Date(forgetBefore).toISOString() : null;
    const serverTime = now.toISOString();
    if (!memory.recording) {
      if (Array.isArray(row?.pages) && row.pages.length > 0) await this.forget(userId);
      return { pages: [], clearedAt, serverTime };
    }
    return {
      pages: mergeRecentPages([row?.pages ?? []], { now: now.getTime(), forgetBefore }),
      clearedAt,
      serverTime,
    };
  }

  async save(userId: string, pages: unknown[], now: Date = new Date()): Promise<{ saved: boolean }> {
    const { recording, resetAt } = await readListeningMemory(userId);
    if (!recording) {
      await this.forget(userId);
      return { saved: false };
    }
    await prisma.$transaction(async (tx) => {
      await tx.listenerRecentPages.createMany({ data: [{ userId }], skipDuplicates: true });
      // Two devices can save at the same moment: the second waits and merges.
      await tx.$queryRaw`SELECT "userId" FROM "ListenerRecentPages" WHERE "userId" = ${userId} FOR UPDATE`;
      const row = await tx.listenerRecentPages.findUniqueOrThrow({ where: { userId } });
      const merged = mergeRecentPages([row.pages, pages], {
        now: now.getTime(),
        forgetBefore: latest(row.clearedAt, resetAt),
      });
      await tx.listenerRecentPages.update({ where: { userId }, data: { pages: merged } });
    });
    return { saved: true };
  }

  async clear(userId: string, now: Date = new Date()): Promise<{ clearedAt: string }> {
    await prisma.listenerRecentPages.upsert({
      where: { userId },
      create: { userId, clearedAt: now },
      update: { pages: [], clearedAt: now },
    });
    return { clearedAt: now.toISOString() };
  }

  private async forget(userId: string): Promise<void> {
    await prisma.listenerRecentPages.updateMany({ where: { userId }, data: { pages: [] } });
  }
}

function latest(...dates: (Date | null)[]): number {
  return Math.max(0, ...dates.map((date) => date?.getTime() ?? 0));
}
