import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";

/**
 * How long a listener stayed with an AI DJ session (#2751). A session ends when the next one
 * starts, so `endedAt - startedAt` is not listening time. The last playback or feedback signal
 * tied to the session is: plays carry the DJ session in their metadata, "Not this" in its
 * `sessionId`. Signals exist only with the listener's playback consent; without them the time
 * is unknown and left out.
 */
export async function lastSessionActivity(
  userId: string,
  sessions: ReadonlyArray<{ id: string; startedAt: Date }>,
): Promise<Map<string, Date>> {
  if (sessions.length === 0) return new Map();
  const ids = sessions.map((session) => session.id);
  const since = new Date(Math.min(...sessions.map((session) => session.startedAt.getTime())));
  const rows = await prisma.$queryRaw<Array<{ sessionId: string | null; lastAt: Date }>>(Prisma.sql`
    SELECT COALESCE("sessionId", "metadata"->>'agentSessionId') AS "sessionId", MAX("createdAt") AS "lastAt"
    FROM "AgentSignal"
    WHERE "userId" = ${userId}
      AND "createdAt" >= ${since}
      AND ("sessionId" IN (${Prisma.join(ids)}) OR "metadata"->>'agentSessionId' IN (${Prisma.join(ids)}))
    GROUP BY 1
  `);
  const last = new Map<string, Date>();
  for (const row of rows) {
    if (row.sessionId) last.set(row.sessionId, new Date(row.lastAt));
  }
  return last;
}

/** Listening time in ms, or null when no signal followed the start. */
export function listenedMs(startedAt: Date, lastActivityAt: Date | undefined): number | null {
  if (!lastActivityAt) return null;
  const ms = lastActivityAt.getTime() - startedAt.getTime();
  return ms > 0 ? ms : null;
}
