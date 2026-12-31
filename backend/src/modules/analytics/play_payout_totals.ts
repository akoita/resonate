import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";

/**
 * Which completed plays may count toward an artist payout (#2812, ADR-TE-9.4).
 *
 * Plays are server-side play records (#3012), counted whether or not the
 * listener allowed product analytics.
 *
 * Resonate pays no per-play payouts yet (Listener Pro's pre-funded,
 * user-centric pay-per-play is a later phase, docs/rfc/business-model.md).
 * This is the one place a payout total of plays is computed, so the rule
 * holds from the first payout: a play an outside assistant started
 * (`initiator: external_agent` with its `playbackCommandId`) counts only after
 * that command's `AssistantPlayCheck` passed. Pending or failed checks, and
 * assistant plays with no check at all, are held out and reported as held.
 *
 * Counts only; no listener appears in the result.
 */
export type PlayPayoutTotals = {
  /** Completed plays that count toward payouts in the window. */
  countable: number;
  /** Assistant-started plays held out until their check passes (or because it failed). */
  heldAssistantPlays: number;
  /** Assistant-started plays whose check passed, included in `countable`. */
  checkedAssistantPlays: number;
};

@Injectable()
export class PlayPayoutTotalsService {
  async totals(input: { since: Date; until?: Date; artistId?: string }): Promise<PlayPayoutTotals> {
    const until = input.until ?? new Date();
    const artistFilter = input.artistId
      ? Prisma.sql`AND play."artistId" = ${input.artistId}`
      : Prisma.empty;
    // #3012: counted plays come from server-side play records (30 s on the
    // server's clock, daily repeat cap, artist from the catalog), not from
    // browser-reported analytics.
    const rows = await prisma.$queryRaw<Array<{ countable: bigint; held: bigint; checked: bigint }>>(Prisma.sql`
      WITH plays AS (
        SELECT
          COALESCE(play."initiator", '') = 'external_agent' AS "byAssistant",
          check_row."status" AS "checkStatus"
        FROM "PlayRecord" play
        LEFT JOIN "AssistantPlayCheck" check_row
          ON check_row."commandId" = play."playbackCommandId"
        WHERE play."counted" = true
          AND play."finishedAt" >= ${input.since}
          AND play."finishedAt" < ${until}
          ${artistFilter}
      )
      SELECT
        COUNT(*) FILTER (WHERE NOT "byAssistant" OR "checkStatus" = 'passed') AS countable,
        COUNT(*) FILTER (WHERE "byAssistant" AND "checkStatus" IS DISTINCT FROM 'passed') AS held,
        COUNT(*) FILTER (WHERE "byAssistant" AND "checkStatus" = 'passed') AS checked
      FROM plays
    `);
    const row = rows[0];
    return {
      countable: Number(row?.countable ?? 0),
      heldAssistantPlays: Number(row?.held ?? 0),
      checkedAssistantPlays: Number(row?.checked ?? 0),
    };
  }
}
