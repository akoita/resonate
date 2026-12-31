import { Injectable, NotFoundException } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { prisma } from "../../db/prisma";
import { classifyTrackAvailability, isPlayableAvailability } from "../catalog/track-availability";
import { dailyRepeatCap, decidePlay, type NotCountedReason, requiredSecondsFor } from "./play-counting.policy";

const DAY_MS = 24 * 60 * 60 * 1000;

export type StartPlayResult =
  | { playToken: string; requiredSeconds: number }
  /** The track is not publicly playable (an owner preview, a held release): nothing is counted. */
  | { playToken: null; reason: "not_countable" };

export type FinishPlayResult = { counted: boolean; reason?: NotCountedReason };

/**
 * Server-side play records (#3012): the counted plays behind artist
 * reporting and, later, listener payouts. Recorded under the terms of
 * service, independent of the optional product-analytics consent, and kept
 * free of analytics context. A suspended or closed account cannot reach these
 * routes (the account status interceptor refuses them), so its plays are
 * never counted.
 */
@Injectable()
export class PlaysService {
  async start(
    listenerUserId: string,
    input: { trackId: string; initiator?: string; playbackCommandId?: string },
  ): Promise<StartPlayResult> {
    const track = await prisma.track.findUnique({
      where: { id: input.trackId },
      select: {
        id: true,
        contentStatus: true,
        rightsRoute: true,
        releaseId: true,
        release: {
          select: { artistId: true, status: true, rightsRoute: true, withdrawnAt: true, withdrawalReason: true },
        },
        stems: { where: { isCurrent: true }, select: { durationSeconds: true } },
        fingerprint: { select: { duration: true } },
      },
    });
    if (!track) throw new NotFoundException("Track not found");
    if (!isPlayableAvailability(classifyTrackAvailability(track))) {
      return { playToken: null, reason: "not_countable" };
    }
    const durations = track.stems
      .map((stem) => stem.durationSeconds)
      .filter((value): value is number => typeof value === "number" && value > 0);
    // Stems may carry no duration; the audio check measured the whole track.
    const requiredSeconds = requiredSecondsFor(
      durations.length ? Math.max(...durations) : track.fingerprint?.duration ?? null,
    );
    const playToken = randomBytes(24).toString("base64url");
    await prisma.playRecord.create({
      data: {
        token: playToken,
        listenerUserId,
        trackId: track.id,
        releaseId: track.releaseId,
        // The artist always comes from the catalog, never from the request.
        artistId: track.release.artistId,
        requiredSeconds,
        initiator: input.initiator ?? null,
        playbackCommandId: input.initiator === "external_agent" ? input.playbackCommandId ?? null : null,
      },
    });
    return { playToken, requiredSeconds };
  }

  async finish(
    listenerUserId: string,
    input: { playToken: string; listenedSeconds: number },
    now: Date = new Date(),
  ): Promise<FinishPlayResult> {
    return prisma.$transaction(async (tx) => {
      const record = await tx.playRecord.findUnique({ where: { token: input.playToken } });
      // Someone else's token is treated like an unknown one.
      if (!record || record.listenerUserId !== listenerUserId) throw new NotFoundException("Play not found");
      if (record.finishedAt) {
        return record.counted
          ? { counted: true }
          : { counted: false, reason: (record.notCountedReason ?? "too_short") as NotCountedReason };
      }
      // Serialise finishes of one listener and track so the cap holds under concurrency.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(3012, hashtext(${`${listenerUserId}:${record.trackId}`}))::text AS locked`;
      const countedTodayForTrack = await tx.playRecord.count({
        where: {
          listenerUserId,
          trackId: record.trackId,
          counted: true,
          finishedAt: { gte: new Date(now.getTime() - DAY_MS) },
        },
      });
      const decision = decidePlay({
        issuedAt: record.issuedAt,
        finishedAt: now,
        requiredSeconds: record.requiredSeconds,
        listenedSeconds: input.listenedSeconds,
        countedTodayForTrack,
        dailyRepeatCap: dailyRepeatCap(),
      });
      const updated = await tx.playRecord.updateMany({
        where: { id: record.id, finishedAt: null },
        data: {
          finishedAt: now,
          counted: decision.counted,
          notCountedReason: decision.counted ? null : decision.reason,
        },
      });
      if (updated.count !== 1) {
        const again = await tx.playRecord.findUnique({ where: { id: record.id } });
        return again?.counted ? { counted: true } : { counted: false, reason: (again?.notCountedReason ?? "too_short") as NotCountedReason };
      }
      return decision.counted ? { counted: true } : { counted: false, reason: decision.reason };
    });
  }
}
