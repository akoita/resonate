import { Injectable, Optional } from "@nestjs/common";
import { prisma } from "../../db/prisma";
import { PlayPayoutTotalsService, type PlayPayoutTotals } from "./play_payout_totals";

/**
 * Resonate inside assistants (#2812): how outside assistants use Resonate, for
 * the admin-only AI DJ quality dashboard. Counts only: no listener, assistant
 * name, track or text appears in the result.
 */
export type AssistantQualityReport = {
  status: "ok" | "no_data" | "unavailable";
  connectedAssistants: number;
  listenersWithAssistant: number;
  /** `refused`: calls stopped before they ran (no sign-in, or a scope not allowed). */
  toolCalls: Array<{ tool: string; calls: number; errors: number; refused: number }>;
  plays: { requested: number; passed: number; pending: number; failed: number };
  saves: number;
  follows: number;
  playlistsCreated: number;
  payout: PlayPayoutTotals;
};

const EMPTY: AssistantQualityReport = {
  status: "unavailable",
  connectedAssistants: 0,
  listenersWithAssistant: 0,
  toolCalls: [],
  plays: { requested: 0, passed: 0, pending: 0, failed: 0 },
  saves: 0,
  follows: 0,
  playlistsCreated: 0,
  payout: { countable: 0, heldAssistantPlays: 0, checkedAssistantPlays: 0 },
};

@Injectable()
export class AssistantQualitySource {
  constructor(@Optional() private readonly payoutTotals?: PlayPayoutTotalsService) {}

  async report(windowDays: number, now = new Date()): Promise<AssistantQualityReport> {
    try {
      const since = new Date(now.getTime() - windowDays * 24 * 60 * 60 * 1000);
      const sinceDay = new Date(since);
      sinceDay.setUTCHours(0, 0, 0, 0);
      const [connected, listeners, calls, checks, payout] = await Promise.all([
        prisma.assistantConnection.count({ where: { revokedAt: null } }),
        prisma.assistantConnection.findMany({ where: { revokedAt: null }, distinct: ["userId"], select: { userId: true } }),
        prisma.assistantToolCallCount.groupBy({
          by: ["tool"],
          where: { day: { gte: sinceDay } },
          _sum: { calls: true, errors: true, refused: true },
        }),
        prisma.assistantPlayCheck.groupBy({
          by: ["status"],
          where: { createdAt: { gte: since } },
          _count: { _all: true },
        }),
        this.payoutTotals?.totals({ since, until: now }) ?? Promise.resolve(EMPTY.payout),
      ]);
      const toolCalls = calls
        .map((row) => ({
          tool: row.tool,
          calls: row._sum.calls ?? 0,
          errors: row._sum.errors ?? 0,
          refused: row._sum.refused ?? 0,
        }))
        .sort((a, b) => b.calls - a.calls || a.tool.localeCompare(b.tool));
      const succeeded = (tool: string) => {
        const row = toolCalls.find((entry) => entry.tool === tool);
        return row ? Math.max(0, row.calls - row.errors) : 0;
      };
      const byStatus = (status: string) => checks.find((row) => row.status === status)?._count._all ?? 0;
      const plays = {
        passed: byStatus("passed"),
        pending: byStatus("pending"),
        failed: byStatus("failed"),
        requested: 0,
      };
      plays.requested = plays.passed + plays.pending + plays.failed;
      const report: AssistantQualityReport = {
        status: "ok",
        connectedAssistants: connected,
        listenersWithAssistant: listeners.length,
        toolCalls,
        plays,
        saves: succeeded("library.save_track"),
        follows: succeeded("artist.follow"),
        playlistsCreated: succeeded("playlist.create"),
        payout,
      };
      if (!connected && !toolCalls.length && !plays.requested) report.status = "no_data";
      return report;
    } catch {
      return EMPTY;
    }
  }
}
