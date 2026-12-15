import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { prisma } from "../../db/prisma";
import {
  evaluateLyria4PilotEligibility,
  LYRIA4_PILOT_OPERATION,
  LYRIA4_PILOT_PROVIDER,
  resolveLyria4PilotConfigFromEnv,
  type Lyria4PilotEligibilityDecision,
  type Lyria4PilotGrantRecord,
  type Lyria4PilotRuntimeConfig,
  type Lyria4PilotStage,
  type Lyria4TransportMode,
} from "./lyria4-pilot-eligibility.policy";

export type Lyria4PilotCheckParams = {
  userId: string;
  trackId: string;
  sourceVersion?: string | null;
  stemIds?: string[];
  provider?: string;
  operation?: string;
  stage: Lyria4PilotStage;
  transportMode?: Lyria4TransportMode;
  selectionDurationSeconds?: number;
  inputBytes?: number;
  containsSpeech?: boolean;
  configOverride?: Lyria4PilotRuntimeConfig;
};

export type Lyria4PilotStageCheckParams = Omit<Lyria4PilotCheckParams, "stage">;

@Injectable()
export class Lyria4PilotEligibilityService {
  async checkEligibility(
    params: Lyria4PilotCheckParams,
  ): Promise<Lyria4PilotEligibilityDecision> {
    const provider = params.provider ?? LYRIA4_PILOT_PROVIDER;
    const operation = params.operation ?? LYRIA4_PILOT_OPERATION;
    const transportMode = params.transportMode ?? "simulated";
    const config = params.configOverride ?? resolveLyria4PilotConfigFromEnv();
    const requestedStemIds = params.stemIds?.length
      ? Array.from(new Set(params.stemIds))
      : null;

    const track = await prisma.track.findUnique({
      where: { id: params.trackId },
      select: {
        id: true,
        activeAudioRevision: true,
        contentStatus: true,
        rightsRoute: true,
        aiDisclosureLevel: true,
        release: {
          select: {
            rightsRoute: true,
            artist: {
              select: {
                id: true,
                userId: true,
                remixConsent: true,
                aiSourceUse: true,
              },
            },
          },
        },
        descriptor: {
          select: { vocal: true },
        },
        composition: {
          select: { coverOrSamples: true },
        },
        stems: {
          where: requestedStemIds
            ? { id: { in: requestedStemIds } }
            : { isCurrent: true },
          select: {
            id: true,
            type: true,
            isCurrent: true,
            audioRevision: true,
          },
        },
      },
    });

    if (!track) {
      throw new NotFoundException(`Track ${params.trackId} not found`);
    }

    if (requestedStemIds) {
      const foundStemIds = new Set(track.stems.map((stem) => stem.id));
      const unknownStemIds = requestedStemIds.filter(
        (stemId) => !foundStemIds.has(stemId),
      );
      if (unknownStemIds.length > 0) {
        throw new BadRequestException(
          `Stems do not belong to track ${params.trackId}: ${unknownStemIds.join(", ")}`,
        );
      }
    }

    const requestedSourceVersion =
      params.sourceVersion !== undefined
        ? params.sourceVersion
        : track.activeAudioRevision;

    const hasHistoricalOrMismatchedStem = track.stems.some(
      (stem) =>
        !stem.isCurrent ||
        (!!track.activeAudioRevision &&
          !!stem.audioRevision &&
          stem.audioRevision !== track.activeAudioRevision),
    );

    const lookupVersion = requestedSourceVersion?.trim();
    const grantRow = lookupVersion
      ? await prisma.lyriaPilotSourceGrant.findUnique({
          where: {
            trackId_sourceVersion_provider_operation: {
              trackId: track.id,
              sourceVersion: lookupVersion,
              provider,
              operation,
            },
          },
        })
      : null;

    const grant: Lyria4PilotGrantRecord | null = grantRow
      ? {
          id: grantRow.id,
          trackId: grantRow.trackId,
          sourceVersion: grantRow.sourceVersion,
          provider: grantRow.provider,
          operation: grantRow.operation,
          internalFixture: grantRow.internalFixture,
          containsThirdParty: grantRow.containsThirdParty,
          containsVocals: grantRow.containsVocals,
          containsSpeech: grantRow.containsSpeech,
          grantedByUserId: grantRow.grantedByUserId,
          authorizedUserIds: grantRow.authorizedUserIds,
          policyVersion: grantRow.policyVersion,
          grantedAt: grantRow.grantedAt,
          revokedAt: grantRow.revokedAt,
        }
      : null;

    const rightsRoute = track.rightsRoute ?? track.release?.rightsRoute ?? null;
    const sourceArtist = track.release?.artist ?? null;

    return evaluateLyria4PilotEligibility({
      config,
      stage: params.stage,
      transportMode,
      callerUserId: params.userId,
      provider,
      operation,
      requestedSourceVersion,
      activeAudioRevision: track.activeAudioRevision,
      contentStatus: track.contentStatus,
      rightsRoute,
      aiDisclosureLevel: track.aiDisclosureLevel,
      artistRemixConsent:
        sourceArtist?.remixConsent === "disabled" ? "disabled" : "allowed",
      artistAiSourceUse:
        sourceArtist?.aiSourceUse === "disabled" ? "disabled" : "allowed",
      compositionCoverOrSamples: track.composition?.coverOrSamples ?? false,
      descriptorVocal: track.descriptor?.vocal ?? null,
      containsSpeech: params.containsSpeech,
      selectedStemTypes: track.stems.map((stem) => stem.type),
      hasHistoricalOrMismatchedStem,
      selectionDurationSeconds: params.selectionDurationSeconds,
      inputBytes: params.inputBytes,
      grant,
    });
  }

  async assertEligible(
    params: Lyria4PilotCheckParams,
  ): Promise<Lyria4PilotEligibilityDecision> {
    const decision = await this.checkEligibility(params);
    if (!decision.allowed) {
      throw new ForbiddenException({
        code: decision.reasons[0]?.code ?? "lyria4_pilot_denied",
        message:
          decision.reasons[0]?.message ?? "Lyria 4 pilot access denied",
        stage: decision.stage,
        policyVersion: decision.policyVersion,
        unresolvedRequirements: decision.unresolvedRequirements,
        reasons: decision.reasons,
      });
    }
    return decision;
  }

  checkEnqueue(params: Lyria4PilotStageCheckParams) {
    return this.checkEligibility({ ...params, stage: "enqueue" });
  }

  assertEnqueue(params: Lyria4PilotStageCheckParams) {
    return this.assertEligible({ ...params, stage: "enqueue" });
  }

  checkDispatch(params: Lyria4PilotStageCheckParams) {
    return this.checkEligibility({ ...params, stage: "dispatch" });
  }

  assertDispatch(params: Lyria4PilotStageCheckParams) {
    return this.assertEligible({ ...params, stage: "dispatch" });
  }

  checkCompletion(params: Lyria4PilotStageCheckParams) {
    return this.checkEligibility({ ...params, stage: "completion" });
  }

  assertCompletion(params: Lyria4PilotStageCheckParams) {
    return this.assertEligible({ ...params, stage: "completion" });
  }

  checkAudition(params: Lyria4PilotStageCheckParams) {
    return this.checkEligibility({ ...params, stage: "audition" });
  }

  assertAudition(params: Lyria4PilotStageCheckParams) {
    return this.assertEligible({ ...params, stage: "audition" });
  }

  checkSubsequentEdit(params: Lyria4PilotStageCheckParams) {
    return this.checkEligibility({ ...params, stage: "subsequent_edit" });
  }

  assertSubsequentEdit(params: Lyria4PilotStageCheckParams) {
    return this.assertEligible({ ...params, stage: "subsequent_edit" });
  }

  /**
   * Enforces eligibility at the dispatch boundary before any external or
   * simulated transfer callback runs.
   */
  async guardBeforeTransfer<T>(
    params: Lyria4PilotStageCheckParams,
    transferFn: (decision: Lyria4PilotEligibilityDecision) => Promise<T>,
  ): Promise<T> {
    const decision = await this.assertDispatch(params);
    return transferFn(decision);
  }

  async revokeGrant(params: {
    trackId: string;
    sourceVersion: string;
    provider?: string;
    operation?: string;
    revokedByUserId: string;
    reason?: string;
  }) {
    const provider = params.provider ?? LYRIA4_PILOT_PROVIDER;
    const operation = params.operation ?? LYRIA4_PILOT_OPERATION;

    return prisma.lyriaPilotSourceGrant.update({
      where: {
        trackId_sourceVersion_provider_operation: {
          trackId: params.trackId,
          sourceVersion: params.sourceVersion,
          provider,
          operation,
        },
      },
      data: {
        revokedAt: new Date(),
        revokedByUserId: params.revokedByUserId,
        revocationReason: params.reason ?? null,
      },
    });
  }
}
