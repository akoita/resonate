import { ForbiddenException } from "@nestjs/common";
import {
  AI_PROMOTIONAL_ELIGIBILITY_WHERE,
  FULLY_AI_NOT_PAID_REFUSAL,
  evaluateLyria4PilotDisclosure,
  isEarningEligible,
  isPromotionEligible,
} from "../modules/catalog/ai-disclosure.policy";
import { RemixApprovalService } from "../modules/remix/remix-approval.service";
import { prisma } from "../db/prisma";

describe("Lyria 4 disclosure policy & artist approval boundary (#2981)", () => {
  it("never automatically grants PARTLY from uploaded reference audio alone", () => {
    const refOnly = evaluateLyria4PilotDisclosure({
      uploadedReferenceAudio: true,
      isolatedAiPartMixed: true,
      retainedHumanLayersVerified: false,
      retainedHumanLayerAudible: false,
      humanSamplesPreservedOutsideFades: true,
    });

    expect(refOnly.classifiedLevel).toBe("ALL");
    expect(refOnly.holdForReview).toBe(true);
    expect(refOnly.reason).toBe("reference_upload_alone_cannot_grant_partly");
    expect(refOnly.earningEligibleIfReleased).toBe(false);
    expect(refOnly.promotionEligibleIfReleased).toBe(false);
    expect(refOnly.pilotEarningEligible).toBe(false);
    expect(refOnly.pilotPromotionEligible).toBe(false);
    expect(refOnly.pilotDistributionAllowed).toBe(false);
  });

  it("holds muted or token human layers and disputed/uncertain origin for review as ALL", () => {
    const mutedToken = evaluateLyria4PilotDisclosure({
      uploadedReferenceAudio: true,
      isolatedAiPartMixed: true,
      retainedHumanLayersVerified: true,
      retainedHumanLayerAudible: false,
      humanSamplesPreservedOutsideFades: true,
    });
    expect(mutedToken.classifiedLevel).toBe("ALL");
    expect(mutedToken.holdForReview).toBe(true);
    expect(mutedToken.reason).toBe("muted_or_token_human_layer_cannot_grant_partly");
    expect(mutedToken.earningEligibleIfReleased).toBe(false);
    expect(mutedToken.promotionEligibleIfReleased).toBe(false);

    const disputed = evaluateLyria4PilotDisclosure({
      uploadedReferenceAudio: true,
      isolatedAiPartMixed: true,
      retainedHumanLayersVerified: true,
      retainedHumanLayerAudible: true,
      humanSamplesPreservedOutsideFades: true,
      originDisputed: true,
    });
    expect(disputed.classifiedLevel).toBe("ALL");
    expect(disputed.holdForReview).toBe(true);
    expect(disputed.reason).toBe("disputed_or_uncertain_origin_held_for_review");

    const uncertainSamples = evaluateLyria4PilotDisclosure({
      uploadedReferenceAudio: true,
      isolatedAiPartMixed: true,
      retainedHumanLayersVerified: true,
      retainedHumanLayerAudible: true,
      humanSamplesPreservedOutsideFades: false,
    });
    expect(uncertainSamples.classifiedLevel).toBe("ALL");
    expect(uncertainSamples.holdForReview).toBe(true);
    expect(isEarningEligible(uncertainSamples.classifiedLevel)).toBe(false);
    expect(isPromotionEligible(uncertainSamples.classifiedLevel)).toBe(false);
  });

  it("classifies verified audible retained human layers + isolated AI part as PARTLY while keeping pilot outputs non-distributable", () => {
    const mixed = evaluateLyria4PilotDisclosure({
      uploadedReferenceAudio: true,
      isolatedAiPartMixed: true,
      retainedHumanLayersVerified: true,
      retainedHumanLayerAudible: true,
      humanSamplesPreservedOutsideFades: true,
    });

    expect(mixed.classifiedLevel).toBe("PARTLY");
    expect(mixed.facets).toEqual(["instruments"]);
    expect(mixed.holdForReview).toBe(false);
    expect(mixed.earningEligibleIfReleased).toBe(true);
    expect(mixed.promotionEligibleIfReleased).toBe(true);
    // Pilot outputs remain strictly excluded from earnings, promotion, and release.
    expect(mixed.privatePilotOnly).toBe(true);
    expect(mixed.pilotEarningEligible).toBe(false);
    expect(mixed.pilotPromotionEligible).toBe(false);
    expect(mixed.pilotDistributionAllowed).toBe(false);

    const untouchedHuman = evaluateLyria4PilotDisclosure({
      uploadedReferenceAudio: true,
      isolatedAiPartMixed: false,
      retainedHumanLayersVerified: true,
      retainedHumanLayerAudible: true,
      humanSamplesPreservedOutsideFades: true,
    });
    expect(untouchedHuman.classifiedLevel).toBe("NONE");
    expect(untouchedHuman.facets).toEqual([]);
    expect(untouchedHuman.pilotDistributionAllowed).toBe(false);
  });

  it("aligns with ADR-BM-5 / #1164 / #2884 promotion & earning guards", () => {
    expect(AI_PROMOTIONAL_ELIGIBILITY_WHERE).toEqual({
      aiDisclosureLevel: { not: "ALL" },
    });
    expect(FULLY_AI_NOT_PAID_REFUSAL.code).toBe("fully_ai_not_paid");
    expect(isEarningEligible("ALL")).toBe(false);
    expect(isPromotionEligible("ALL")).toBe(false);
    expect(isEarningEligible("PARTLY")).toBe(true);
    expect(isEarningEligible("NONE")).toBe(true);
  });

  it("blocks RemixApprovalService.requestApproval when the project keeps a private Lyria 4 take", async () => {
    const findProjectSpy = jest
      .spyOn(prisma.remixProject, "findUnique")
      .mockResolvedValue({
        id: "proj-1",
        creatorUserId: "user-1",
        sourceTrackId: "track-1",
        secondarySourceTrackId: null,
        status: "draft",
        generationMetadata: {
          generationJobId: "draft-1",
          status: "completed",
        },
        sourceTrack: { id: "track-1", release: { artistId: "artist-1" } },
        secondarySourceTrack: null,
        stems: [],
      } as never);
    const findKeptSpy = jest
      .spyOn(prisma.lyriaPilotAccompanimentJob, "findFirst")
      .mockResolvedValue({ id: "lyria4-kept-1" } as never);

    try {
      const approvalService = new RemixApprovalService({
        download: jest.fn(),
      } as never);
      await expect(
        approvalService.requestApproval("user-1", "proj-1", {}),
      ).rejects.toThrow(ForbiddenException);
    } finally {
      findProjectSpy.mockRestore();
      findKeptSpy.mockRestore();
    }
  });
});
