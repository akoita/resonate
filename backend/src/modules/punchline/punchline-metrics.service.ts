import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { prisma } from "../../db/prisma";

/**
 * Artist-facing Punchline metrics (#489).
 *
 * Aggregates the funnel for one drop from two truths:
 *   - the local analytics fact store (`AnalyticsEvent`) for client funnel
 *     events (drop_viewed → preview_played → collect_started), and
 *   - the ownership tables for what actually happened (collected editions,
 *     set completions) — the DB rows, not events, so the numbers an artist
 *     sees can never drift from reality.
 *
 * Conversion = collected / views (server-side, so every consumer agrees).
 * Owner-scoped: only the drop's artist can read its metrics.
 */

export interface PunchlineMomentMetrics {
  momentId: string;
  title: string;
  previews: number;
  collectStarts: number;
  collected: number;
  editionSize: number;
  soldOut: boolean;
}

export interface PunchlineDropMetrics {
  dropId: string;
  views: number;
  previews: number;
  collectStarts: number;
  collected: number;
  totalEditions: number;
  /** collected / views, 0..1, null when there are no views yet. */
  conversion: number | null;
  setCompletions: number;
  moments: PunchlineMomentMetrics[];
}

/** Named holders shown per moment; the rest stay a count. */
export const PUNCHLINE_PUBLIC_HOLDERS_CAP = 24;

/** A fan who already shows their collection on a public profile (#3146). */
export interface PunchlinePublicHolder {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  editionNumber: number;
}

export interface PunchlineMomentHolders {
  momentId: string;
  title: string;
  editionSize: number;
  /** Owned editions. */
  holders: number;
  /** Paid editions still inside their delivery hold. */
  pending: number;
  freeClaims: number;
  paidCollects: number;
  publicHolders: PunchlinePublicHolder[];
  /** Holders who are counted but never named. */
  privateHolders: number;
}

export interface PunchlineDropHolders {
  dropId: string;
  /** Distinct fans holding at least one owned moment of the drop. */
  collectors: number;
  /** Fans holding every moment of the drop. */
  completeSets: number;
  moments: PunchlineMomentHolders[];
}

@Injectable()
export class PunchlineMetricsService {
  /**
   * Who holds a drop's moments, for its artist (#3146).
   *
   * What a fan owns is private by default, so the artist gets counts for
   * everyone and a name only for a fan who ALREADY shows the same collection in
   * public: community profile `public` and `showOwnedItems` on. Never a wallet,
   * a payment reference, a price paid, or the id of a private holder.
   */
  async getDropHolders(userId: string, dropId: string): Promise<PunchlineDropHolders> {
    const drop = await prisma.punchlineDrop.findUnique({
      where: { id: dropId },
      select: {
        id: true,
        artistId: true,
        moments: {
          orderBy: { createdAt: "asc" },
          select: { id: true, title: true, editionSize: true },
        },
      },
    });
    if (!drop) {
      throw new NotFoundException(`Punchline Drop ${dropId} not found`);
    }
    const artist = await prisma.artist.findUnique({ where: { userId } });
    if (!artist || artist.id !== drop.artistId) {
      throw new ForbiddenException("You do not own this Punchline Drop.");
    }

    const momentIds = drop.moments.map((moment) => moment.id);
    const collectibles = await prisma.punchlineCollectible.findMany({
      where: { momentId: { in: momentIds }, status: { in: ["owned", "pending"] } },
      orderBy: { editionNumber: "asc" },
      select: {
        momentId: true,
        collectorUserId: true,
        editionNumber: true,
        status: true,
        pricePaidCents: true,
      },
    });

    const owned = collectibles.filter((row) => row.status === "owned");
    const ownerIds = [...new Set(owned.map((row) => row.collectorUserId))];
    const [profiles, consents] = ownerIds.length
      ? await Promise.all([
          prisma.communityProfile.findMany({
            where: { userId: { in: ownerIds }, profileVisibility: "public" },
            select: { userId: true, displayName: true, avatarUrl: true },
          }),
          prisma.communityVisibilitySettings.findMany({
            where: { userId: { in: ownerIds }, showOwnedItems: true },
            select: { userId: true },
          }),
        ])
      : [[], []];
    const consenting = new Set(consents.map((row) => row.userId));
    const publicProfiles = new Map(
      profiles
        .filter((profile) => consenting.has(profile.userId))
        .map((profile) => [profile.userId, profile]),
    );

    const ownedCountByUser = new Map<string, number>();
    for (const row of owned) {
      ownedCountByUser.set(
        row.collectorUserId,
        (ownedCountByUser.get(row.collectorUserId) ?? 0) + 1,
      );
    }
    const completeSets =
      momentIds.length === 0
        ? 0
        : [...ownedCountByUser.values()].filter((count) => count >= momentIds.length).length;

    const moments: PunchlineMomentHolders[] = drop.moments.map((moment) => {
      const rows = collectibles.filter((row) => row.momentId === moment.id);
      const ownedRows = rows.filter((row) => row.status === "owned");
      const named = ownedRows.filter((row) => publicProfiles.has(row.collectorUserId));
      const publicHolders = named.slice(0, PUNCHLINE_PUBLIC_HOLDERS_CAP).map((row) => {
        const profile = publicProfiles.get(row.collectorUserId)!;
        return {
          userId: profile.userId,
          displayName: profile.displayName,
          avatarUrl: profile.avatarUrl,
          editionNumber: row.editionNumber,
        };
      });
      return {
        momentId: moment.id,
        title: moment.title,
        editionSize: moment.editionSize,
        holders: ownedRows.length,
        pending: rows.length - ownedRows.length,
        freeClaims: rows.filter((row) => row.pricePaidCents === 0).length,
        paidCollects: rows.filter((row) => row.pricePaidCents > 0).length,
        publicHolders,
        privateHolders: ownedRows.length - publicHolders.length,
      };
    });

    return { dropId: drop.id, collectors: ownerIds.length, completeSets, moments };
  }

  async getDropMetrics(
    userId: string,
    dropId: string,
  ): Promise<PunchlineDropMetrics> {
    const drop = await prisma.punchlineDrop.findUnique({
      where: { id: dropId },
      include: {
        moments: {
          orderBy: { createdAt: "asc" },
          include: { _count: { select: { collectibles: true } } },
        },
        unlocks: { include: { _count: { select: { grants: true } } } },
      },
    });
    if (!drop) {
      throw new NotFoundException(`Punchline Drop ${dropId} not found`);
    }
    const artist = await prisma.artist.findUnique({ where: { userId } });
    if (!artist || artist.id !== drop.artistId) {
      throw new ForbiddenException("You do not own this Punchline Drop.");
    }

    const [views, previews, collectStarts] = await Promise.all([
      this.countFunnelEvents("punchline.drop_viewed", dropId),
      this.countFunnelEvents("punchline.preview_played", dropId),
      this.countFunnelEvents("punchline.collect_started", dropId),
    ]);

    // Per-moment funnel splits, grouped in one pass per event kind.
    const [previewsByMoment, startsByMoment] = await Promise.all([
      this.countFunnelEventsByMoment("punchline.preview_played", dropId),
      this.countFunnelEventsByMoment("punchline.collect_started", dropId),
    ]);

    const moments: PunchlineMomentMetrics[] = drop.moments.map((moment) => ({
      momentId: moment.id,
      title: moment.title,
      previews: previewsByMoment.get(moment.id) ?? 0,
      collectStarts: startsByMoment.get(moment.id) ?? 0,
      collected: moment._count.collectibles,
      editionSize: moment.editionSize,
      soldOut: moment._count.collectibles >= moment.editionSize,
    }));

    const collected = moments.reduce((sum, m) => sum + m.collected, 0);
    const totalEditions = moments.reduce((sum, m) => sum + m.editionSize, 0);
    const setCompletions = drop.unlocks.reduce(
      (sum, unlock) => sum + unlock._count.grants,
      0,
    );

    return {
      dropId: drop.id,
      views,
      previews,
      collectStarts,
      collected,
      totalEditions,
      conversion: views > 0 ? collected / views : null,
      setCompletions,
      moments,
    };
  }

  private countFunnelEvents(
    eventName: string,
    dropId: string,
  ): Promise<number> {
    return prisma.analyticsEvent.count({
      where: {
        eventName,
        payload: { path: ["dropId"], equals: dropId },
      },
    });
  }

  private async countFunnelEventsByMoment(
    eventName: string,
    dropId: string,
  ): Promise<Map<string, number>> {
    const rows = await prisma.analyticsEvent.findMany({
      where: {
        eventName,
        payload: { path: ["dropId"], equals: dropId },
      },
      select: { payload: true },
      take: 10_000,
    });
    const counts = new Map<string, number>();
    for (const row of rows) {
      const momentId =
        row.payload &&
        typeof row.payload === "object" &&
        !Array.isArray(row.payload)
          ? (row.payload as Record<string, unknown>).momentId
          : null;
      if (typeof momentId === "string") {
        counts.set(momentId, (counts.get(momentId) ?? 0) + 1);
      }
    }
    return counts;
  }
}
