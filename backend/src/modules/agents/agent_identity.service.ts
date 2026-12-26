import { Injectable } from "@nestjs/common";
import { Prisma, type AgentConfig } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { AgentLearningService } from "./agent_learning.service";
import {
  AgentReputationFeedbackService,
  applyIndependentValidationToScore,
  type IndependentValidationSummary,
} from "./agent_reputation_feedback.service";

export type AgentReputationInput = {
  sessions: number;
  tracksCurated: number;
  totalSpendUsd: number;
  monthlyCapUsd: number;
  genresExplored: string[];
  genreBreakdown?: Record<string, number>;
  tasteScore?: number;
  stemQualityRatings?: number;
  curatorReputationDelta?: number;
  independentValidation?: IndependentValidationSummary | null;
};

export type AgentReputationSnapshot = AgentReputationInput & {
  score: number;
  platformComputedScore: number;
  tier: "New" | "Emerging" | "Trusted" | "Proven";
  acceptanceRate: number;
  budgetUtilization: number;
  tasteDepth: number;
  independentValidation: IndependentValidationSummary | null;
  updatedAt: string;
};

export type AgentIdentityCredential = Prisma.InputJsonObject;
export type EnrichedAgentConfig = Omit<AgentConfig, "identityCredential" | "reputationSnapshot"> & {
  reputationSnapshot: AgentReputationSnapshot;
  identityCredential: AgentIdentityCredential;
};

function buildEqualGenreBreakdown(genres: string[]): Record<string, number> {
  if (genres.length === 0) {
    return {};
  }
  const weight = Number((1 / genres.length).toFixed(4));
  return Object.fromEntries(genres.map((genre) => [genre, weight]));
}

function sanitizeGenreBreakdown(
  genreBreakdown: Record<string, number> | undefined,
  genresExplored: string[],
): Record<string, number> {
  const entries = Object.entries(genreBreakdown ?? {})
    .filter(([genre, weight]) => Boolean(genre) && Number.isFinite(weight) && weight > 0);
  if (entries.length === 0) {
    return buildEqualGenreBreakdown(genresExplored);
  }

  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  return Object.fromEntries(entries.map(([genre, weight]) => [
    genre,
    Number((weight / total).toFixed(4)),
  ]));
}

export function computeAgentReputationSnapshot(
  input: AgentReputationInput,
  now = new Date(),
): AgentReputationSnapshot {
  const sessions = Math.max(0, input.sessions);
  const tracksCurated = Math.max(0, input.tracksCurated);
  const monthlyCapUsd = Math.max(0, input.monthlyCapUsd);
  const totalSpendUsd = Math.max(0, input.totalSpendUsd);
  const stemQualityRatings = Math.max(0, input.stemQualityRatings ?? 0);
  const curatorReputationDelta = input.curatorReputationDelta ?? 0;
  const genresExplored = Array.from(new Set(input.genresExplored.filter(Boolean)));
  const genreBreakdown = sanitizeGenreBreakdown(input.genreBreakdown, genresExplored);
  const acceptanceRate = sessions === 0 ? 0 : Math.min(1, tracksCurated / sessions);
  const budgetUtilization = monthlyCapUsd === 0 ? 0 : Math.min(1, totalSpendUsd / monthlyCapUsd);
  const tasteDepth = Math.min(1, (tracksCurated / 12) + (genresExplored.length / 10));
  const platformComputedScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        sessions * 6 +
        tracksCurated * 4 +
        genresExplored.length * 5 +
        Math.min(20, stemQualityRatings * 2) +
        curatorReputationDelta +
        (input.tasteScore ?? 0) * 0.25 +
        acceptanceRate * 20 +
        budgetUtilization * 10
      ),
    ),
  );
  const independentValidation = input.independentValidation ?? null;
  const score = independentValidation
    ? applyIndependentValidationToScore(platformComputedScore, independentValidation)
    : platformComputedScore;
  const tier =
    score >= 80 ? "Proven" :
      score >= 50 ? "Trusted" :
        score >= 20 ? "Emerging" :
          "New";

  return {
    ...input,
    sessions,
    tracksCurated,
    totalSpendUsd,
    monthlyCapUsd,
    stemQualityRatings,
    curatorReputationDelta,
    genresExplored,
    genreBreakdown,
    independentValidation,
    score,
    platformComputedScore,
    tier,
    acceptanceRate,
    budgetUtilization,
    tasteDepth,
    updatedAt: now.toISOString(),
  };
}

@Injectable()
export class AgentIdentityService {
  constructor(
    private readonly learningService: AgentLearningService,
    private readonly feedbackService: AgentReputationFeedbackService,
  ) {}

  async enrichConfig(config: AgentConfig): Promise<EnrichedAgentConfig> {
    const reputationSnapshot = await this.computeReputation(config);
    const identityCredential = this.buildCredential(config, reputationSnapshot);

    if (this.shouldPersistSnapshot(config, reputationSnapshot)) {
      await prisma.agentConfig.update({
        where: { id: config.id },
        data: {
          reputationScore: reputationSnapshot.score,
          reputationSnapshot,
          identityCredential,
        },
      });
    }

    return {
      ...config,
      reputationScore: reputationSnapshot.score,
      reputationSnapshot,
      identityCredential,
    };
  }
  private shouldPersistSnapshot(
    config: AgentConfig,
    next: AgentReputationSnapshot,
  ): boolean {
    const stored = config.reputationSnapshot;
    if (config.reputationScore !== next.score || !config.identityCredential) {
      return true;
    }
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
      return true;
    }

    const snapshot = stored as Record<string, unknown>;
    const storedValidation = (snapshot.independentValidation ?? null) as IndependentValidationSummary | null;
    const nextValidation = next.independentValidation ?? null;
    return (
      snapshot.score !== next.score ||
      snapshot.platformComputedScore !== next.platformComputedScore ||
      snapshot.sessions !== next.sessions ||
      snapshot.tracksCurated !== next.tracksCurated ||
      snapshot.totalSpendUsd !== next.totalSpendUsd ||
      snapshot.monthlyCapUsd !== next.monthlyCapUsd ||
      snapshot.updatedAt !== next.updatedAt ||
      JSON.stringify(snapshot.genreBreakdown ?? {}) !== JSON.stringify(next.genreBreakdown ?? {}) ||
      JSON.stringify(snapshot.genresExplored ?? []) !== JSON.stringify(next.genresExplored) ||
      (storedValidation?.count ?? 0) !== (nextValidation?.count ?? 0) ||
      (storedValidation?.weightedScore ?? 0) !== (nextValidation?.weightedScore ?? 0) ||
      (storedValidation?.lastFeedbackAt ?? null) !== (nextValidation?.lastFeedbackAt ?? null)
    );
  }

  private async computeReputation(config: AgentConfig): Promise<AgentReputationSnapshot> {
    const [tasteProfile, sessions, stemQualityRatings, independentValidation] = await Promise.all([
      this.learningService.computeTasteProfile(config.userId, config.vibes),
      prisma.session.findMany({
        where: { userId: config.userId },
        include: {
          licenses: {
            include: {
              track: {
                select: {
                  release: {
                    select: { genre: true },
                  },
                },
              },
            },
          },
        },
        orderBy: { startedAt: "desc" },
        take: 100,
      }),
      prisma.stemQualityRating.findMany({
        where: { curatorUserId: config.userId },
        select: {
          reputationDelta: true,
        },
        take: 500,
      }),
      this.feedbackService.summarize(config.id),
    ]);

    const licenseGenres = sessions.flatMap((session) =>
      session.licenses
        .map((license) => license.track.release.genre)
        .filter((genre): genre is string => Boolean(genre)),
    );
    const totalSpendUsd = sessions.reduce((sum, session) => sum + session.spentUsd, 0);
    const tracksCurated = sessions.reduce((sum, session) => sum + session.licenses.length, 0);
    const curatorReputationDelta = stemQualityRatings.reduce(
      (sum, rating) => sum + rating.reputationDelta,
      0,
    );
    const genresExplored = tasteProfile.genresExplored.length > 0
      ? tasteProfile.genresExplored
      : (licenseGenres.length > 0 ? licenseGenres : config.vibes);
    const genreBreakdown = Object.keys(tasteProfile.genreWeights).length > 0
      ? tasteProfile.genreWeights
      : buildEqualGenreBreakdown(Array.from(new Set(genresExplored.filter(Boolean))));

    const lastSignalAt = new Date(Math.max(
      sessions[0]?.startedAt.getTime() ?? 0,
      Date.parse(tasteProfile.updatedAt),
      config.updatedAt.getTime(),
    ));
    return computeAgentReputationSnapshot({
      sessions: sessions.length,
      tracksCurated: Math.max(tracksCurated, tasteProfile.positiveSignals),
      totalSpendUsd,
      monthlyCapUsd: config.monthlyCapUsd,
      genresExplored,
      genreBreakdown,
      tasteScore: tasteProfile.score,
      stemQualityRatings: stemQualityRatings.length,
      curatorReputationDelta,
      independentValidation,
    }, lastSignalAt);
  }

  private buildCredential(
    config: AgentConfig,
    reputationSnapshot: AgentReputationSnapshot,
  ): AgentIdentityCredential {
    return {
      "@context": [
        "urn:w3c:credentials:v1",
        "urn:resonate:agent-identity:v1",
      ],
      id: `urn:resonate:agent-credential:${config.id}`,
      type: ["VerifiableCredential", "ResonateAgentIdentityCredential"],
      issuer: "did:resonate:protocol",
      issuanceDate: reputationSnapshot.updatedAt,
      credentialSubject: {
        id: `urn:resonate:agent:${config.id}`,
        owner: config.userId,
        agentId: config.id,
        name: config.name,
        vibes: config.vibes,
        stemTypes: config.stemTypes,
        monthlyCapUsd: config.monthlyCapUsd,
        reputation: reputationSnapshot,
      },
    };
  }
}
