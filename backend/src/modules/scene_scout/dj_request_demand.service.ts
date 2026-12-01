import { createHash } from "node:crypto";
import { Injectable, Logger, Optional } from "@nestjs/common";
import { prisma } from "../../db/prisma";
import { ANALYTICS_CONSENT_POLICY_VERSION } from "../analytics/analytics_consent.service";
import { SceneScoutEntitlementsService, sceneScoutMinimumAudience } from "./scene_scout.service";
import {
  aggregateDjRequestDemand,
  DJ_REQUEST_WINDOW_DAYS,
  djRequestCombinationKey,
  type DjRequestCombination,
  type DjRequestDemandResult,
  type DjRequestTempoBand,
} from "./dj_request_demand";
import type { AgentSessionEnergy } from "../agents/agent_session_request";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Observations read per aggregate; more means the result would be partial, so it says unavailable. */
export const DJ_REQUEST_READ_CAP = 20_000;
const PURGE_BATCH = 1_000;

/**
 * Records and serves "What listeners asked the DJ for" (#2797). A row is
 * written only for a listener with current analytics consent whose taste
 * memory may learn from DJ sessions, and only with values the caller built
 * from {@link djRequestCombination}. Reads recheck consent and apply the k floor.
 */
@Injectable()
export class DjRequestDemandService {
  private readonly logger = new Logger(DjRequestDemandService.name);
  private readonly entitlements: SceneScoutEntitlementsService;

  constructor(@Optional() entitlements?: SceneScoutEntitlementsService) {
    this.entitlements = entitlements ?? new SceneScoutEntitlementsService();
  }

  /** The platform-wide aggregate, for an artist whose access includes Scene Scout. */
  async getArtistDjRequestDemand(artistId: string, options: { now?: Date } = {}): Promise<DjRequestDemandResult> {
    if (!(await this.entitlements.canRead(artistId))) {
      return { status: "unavailable", minimumListeners: sceneScoutMinimumAudience(), windowDays: DJ_REQUEST_WINDOW_DAYS, rows: [] };
    }
    return this.getDjRequestDemand(options);
  }

  async record(input: {
    userId: string;
    sessionId: string;
    combination: DjRequestCombination | null;
    nothingFits: boolean;
    observedAt?: Date;
  }): Promise<boolean> {
    const { combination } = input;
    if (!combination) return false;
    const observedAt = input.observedAt ?? new Date();
    try {
      await this.purgeExpired(observedAt);
      const consent = await this.currentConsent(input.userId);
      if (!consent || consent.decidedAt.getTime() > observedAt.getTime()) return false;
      const taste = await prisma.listenerTasteMemorySettings.findUnique({
        where: { userId: input.userId },
        select: { agentPlaybackTrainingEnabled: true },
      });
      if (taste?.agentPlaybackTrainingEnabled === false) return false;

      const sourceKey = createHash("sha256").update(`dj-request\u0000${input.userId}\u0000${input.sessionId}`).digest("hex");
      const comboKey = djRequestCombinationKey(combination);
      const values = {
        genreFamily: combination.genreFamily,
        mood: combination.mood,
        energy: combination.energy,
        tempoBand: combination.tempoBand,
        vocals: combination.vocals,
      };
      await prisma.djRequestObservation.upsert({
        where: { userId_sourceKey_comboKey: { userId: input.userId, sourceKey, comboKey } },
        create: {
          userId: input.userId,
          sourceKey,
          comboKey,
          ...values,
          nothingFits: input.nothingFits,
          consentDecidedAt: consent.decidedAt,
          observedAt,
          expiresAt: new Date(observedAt.getTime() + DJ_REQUEST_WINDOW_DAYS * DAY_MS),
        },
        // A refill of the same steer is the same request; "nothing fits" sticks once seen.
        update: input.nothingFits ? { nothingFits: true } : {},
      });
      return true;
    } catch {
      this.logger.warn("A DJ request observation was skipped.");
      return false;
    }
  }

  async getDjRequestDemand(options: { now?: Date } = {}): Promise<DjRequestDemandResult> {
    const now = options.now ?? new Date();
    const minimumListeners = sceneScoutMinimumAudience();
    const base = { minimumListeners, windowDays: DJ_REQUEST_WINDOW_DAYS };
    const rows = await prisma.djRequestObservation.findMany({
      where: { observedAt: { gte: new Date(now.getTime() - DJ_REQUEST_WINDOW_DAYS * DAY_MS), lte: now }, expiresAt: { gt: now } },
      select: {
        userId: true, genreFamily: true, mood: true, energy: true, tempoBand: true, vocals: true,
        nothingFits: true, consentDecidedAt: true,
      },
      take: DJ_REQUEST_READ_CAP + 1,
    });
    if (rows.length > DJ_REQUEST_READ_CAP) return { status: "unavailable", ...base, rows: [] };

    const userIds = [...new Set(rows.map((row) => row.userId))];
    const consents = userIds.length > 0
      ? await prisma.analyticsConsent.findMany({
          where: { userId: { in: userIds } },
          select: { userId: true, productAnalytics: true, policyVersion: true, decidedAt: true },
        })
      : [];
    const current = new Map(consents
      .filter((row) => row.productAnalytics && row.policyVersion === ANALYTICS_CONSENT_POLICY_VERSION)
      .map((row) => [row.userId, row.decidedAt.getTime()]));
    // Consent withdrawn or decided again since the row was written: the row no longer counts.
    const consented = rows.filter((row) => current.get(row.userId) === row.consentDecidedAt.getTime());

    const aggregated = aggregateDjRequestDemand(
      consented.map((row) => ({
        userId: row.userId,
        genreFamily: row.genreFamily,
        mood: row.mood,
        energy: (row.energy as AgentSessionEnergy | null) ?? null,
        tempoBand: (row.tempoBand as DjRequestTempoBand | null) ?? null,
        vocals: row.vocals,
        nothingFits: row.nothingFits,
      })),
      minimumListeners,
    );
    return { status: aggregated.length > 0 ? "ready" : "thin_data", ...base, rows: aggregated };
  }

  async purgeExpired(now = new Date()): Promise<number> {
    const expired = await prisma.djRequestObservation.findMany({
      where: { expiresAt: { lte: now } },
      select: { id: true },
      take: PURGE_BATCH,
    });
    if (expired.length === 0) return 0;
    const deleted = await prisma.djRequestObservation.deleteMany({ where: { id: { in: expired.map((row) => row.id) } } });
    return deleted.count;
  }

  private async currentConsent(userId: string) {
    const row = await prisma.analyticsConsent.findUnique({
      where: { userId },
      select: { productAnalytics: true, policyVersion: true, decidedAt: true },
    });
    return row && row.productAnalytics && row.policyVersion === ANALYTICS_CONSENT_POLICY_VERSION ? { decidedAt: row.decidedAt } : null;
  }
}
