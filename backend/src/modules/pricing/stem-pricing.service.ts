import { checkCompositionClearanceForStem } from "../composition/composition-clearance";
import { compositionRefusalBody } from "../composition/composition-clearance.policy";
import {
  ConflictException,
  Injectable,
  Logger,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { prisma } from "../../db/prisma";
import { calculatePrice, type PricingInput } from "../../pricing/pricing";
import { resolveStemSource, type StemSourceValue } from "../shared/stem-source";
import {
  FULLY_AI_NOT_PAID_REFUSAL,
  isEarningEligible,
} from "../catalog/ai-disclosure.policy";

export interface StemPricingDto {
  basePlayPriceUsd: number;
  remixLicenseUsd: number;
  commercialLicenseUsd: number;
  floorUsd: number;
  ceilingUsd: number;
  listingDurationDays: number | null;
}

export interface PricingTemplate {
  id: string;
  name: string;
  description: string;
  pricing: Omit<StemPricingDto, "listingDurationDays">;
}

export interface ComputedPrices {
  personal: number;
  remix: number;
  commercial: number;
}

const PRICING_TEMPLATES: PricingTemplate[] = [
  {
    id: "free",
    name: "Free Tier",
    description: "Free streaming, minimal licensing fees",
    pricing: {
      basePlayPriceUsd: 0,
      remixLicenseUsd: 0,
      commercialLicenseUsd: 0,
      floorUsd: 0,
      ceilingUsd: 0,
    },
  },
  {
    id: "standard",
    name: "Standard",
    description: "Balanced pricing for most artists",
    pricing: {
      basePlayPriceUsd: 0.05,
      remixLicenseUsd: 5.0,
      commercialLicenseUsd: 25.0,
      floorUsd: 0.01,
      ceilingUsd: 50.0,
    },
  },
  {
    id: "premium",
    name: "Premium",
    description: "Higher base price with strong remix protection",
    pricing: {
      basePlayPriceUsd: 0.15,
      remixLicenseUsd: 15.0,
      commercialLicenseUsd: 75.0,
      floorUsd: 0.05,
      ceilingUsd: 100.0,
    },
  },
  {
    id: "exclusive",
    name: "Exclusive",
    description: "Premium pricing for high-demand content",
    pricing: {
      basePlayPriceUsd: 0.5,
      remixLicenseUsd: 50.0,
      commercialLicenseUsd: 250.0,
      floorUsd: 0.1,
      ceilingUsd: 500.0,
    },
  },
];

@Injectable()
export class StemPricingService {
  private readonly logger = new Logger(StemPricingService.name);

  /**
   * Validate that the requesting user owns the stem (via stem → track → release → artist → user)
   */
  async validateOwnership(stemId: string, userId: string): Promise<void> {
    const stem = await prisma.stem.findUnique({
      where: { id: stemId },
      include: {
        track: {
          include: {
            release: {
              include: { artist: true },
            },
          },
        },
      },
    });

    if (!stem) {
      throw new NotFoundException(`Stem ${stemId} not found`);
    }

    if (stem.track.release.artist.userId !== userId) {
      throw new ForbiddenException("You do not own this stem");
    }
  }

  /**
   * Get pricing for a single stem (returns defaults if not configured)
   */
  async getPricing(stemId: string) {
    const pricing = await prisma.stemPricing.findUnique({
      where: { stemId },
    });
    // Official and separated stems are priced separately (#1976): the response
    // says which source this price belongs to.
    const stemRow = await prisma.stem.findUnique({
      where: { id: stemId },
      select: { type: true, source: true },
    });
    const source = stemRow ? resolveStemSource(stemRow) : null;

    if (!pricing) {
      return {
        stemId,
        source,
        basePlayPriceUsd: 0.05,
        remixLicenseUsd: 5.0,
        commercialLicenseUsd: 25.0,
        floorUsd: 0.01,
        ceilingUsd: 50.0,
        listingDurationDays: null,
        computed: this.computePrices({
          basePlayPriceUsd: 0.05,
          remixLicenseUsd: 5.0,
          commercialLicenseUsd: 25.0,
        }),
      };
    }

    return {
      ...pricing,
      source,
      computed: this.computePrices({
        basePlayPriceUsd: pricing.basePlayPriceUsd,
        remixLicenseUsd: pricing.remixLicenseUsd,
        commercialLicenseUsd: pricing.commercialLicenseUsd,
      }),
    };
  }

  /**
   * Batch-get pricing for multiple stems (public, no auth).
   * Returns a map of stemId → pricing with computed prices.
   * Stems without custom pricing get standard defaults.
   */
  async batchGetPricing(stemIds: string[]) {
    if (stemIds.length === 0) return {};

    const pricingRows = await prisma.stemPricing.findMany({
      where: { stemId: { in: stemIds } },
    });

    const pricingMap = new Map(pricingRows.map((p) => [p.stemId, p]));
    const stemRows = await prisma.stem.findMany({
      where: { id: { in: stemIds } },
      select: { id: true, type: true, source: true },
    });
    const sourceByStem = new Map(stemRows.map((row) => [row.id, resolveStemSource(row)]));
    const result: Record<string, unknown> = {};

    for (const stemId of stemIds) {
      const pricing = pricingMap.get(stemId);
      if (!pricing) {
        result[stemId] = {
          stemId,
          source: sourceByStem.get(stemId) ?? null,
          basePlayPriceUsd: 0.05,
          remixLicenseUsd: 5.0,
          commercialLicenseUsd: 25.0,
          floorUsd: 0.01,
          ceilingUsd: 50.0,
          listingDurationDays: null,
          computed: this.computePrices({
            basePlayPriceUsd: 0.05,
            remixLicenseUsd: 5.0,
            commercialLicenseUsd: 25.0,
          }),
        };
      } else {
        result[stemId] = {
          ...pricing,
          source: sourceByStem.get(stemId) ?? null,
          computed: this.computePrices({
            basePlayPriceUsd: pricing.basePlayPriceUsd,
            remixLicenseUsd: pricing.remixLicenseUsd,
            commercialLicenseUsd: pricing.commercialLicenseUsd,
          }),
        };
      }
    }

    return result;
  }

  /**
   * Upsert pricing for a stem
   */
  async upsertPricing(stemId: string, userId: string, dto: StemPricingDto) {
    await this.validateOwnership(stemId, userId);
    await this.validateCurrentStemForPricing(stemId);

    const pricing = await prisma.stemPricing.upsert({
      where: { stemId },
      create: {
        stemId,
        ...dto,
      },
      update: dto,
    });

    this.logger.log(`Pricing updated for stem ${stemId} by user ${userId}`);

    return {
      ...pricing,
      computed: this.computePrices({
        basePlayPriceUsd: pricing.basePlayPriceUsd,
        remixLicenseUsd: pricing.remixLicenseUsd,
        commercialLicenseUsd: pricing.commercialLicenseUsd,
      }),
    };
  }

  /**
   * Batch-update pricing for all stems of a release
   */
  async batchUpdateByRelease(
    releaseId: string,
    userId: string,
    dto: StemPricingDto,
    source?: StemSourceValue,
  ) {
    const release = await prisma.release.findUnique({
      where: { id: releaseId },
      include: {
        artist: true,
        tracks: {
          include: {
            stems: {
              // With a source, only that source's stems are priced (#1976):
              // official and separated stems carry separate prices, and a
              // source never matches the full-mix rows.
              where: {
                type: { not: "ORIGINAL" },
                isCurrent: true,
                ...(source ? { source } : {}),
              },
            },
          },
        },
      },
    });

    if (!release) {
      throw new NotFoundException(`Release ${releaseId} not found`);
    }

    if (release.artist.userId !== userId) {
      throw new ForbiddenException("You do not own this release");
    }

    const stemIds: string[] = [];
    for (const track of release.tracks) {
      // Fully AI-generated tracks are never priced (ADR-BM-5 amendment).
      if (!isEarningEligible(track.aiDisclosureLevel)) continue;
      for (const stem of track.stems) {
        stemIds.push(stem.id);
      }
    }

    if (stemIds.length === 0) {
      return { updated: 0, stemIds: [] };
    }

    await prisma.$transaction(
      stemIds.map((stemId: string) =>
        prisma.stemPricing.upsert({
          where: { stemId },
          create: { stemId, ...dto },
          update: dto,
        }),
      ),
    );

    this.logger.log(
      `Batch pricing updated: ${stemIds.length} stems in release ${releaseId}`,
    );

    return { updated: stemIds.length, stemIds };
  }

  /**
   * Batch-upsert pricing with per-stem configs.
   * Validates release ownership once, then applies individual pricing per stem.
   */
  async batchUpsertByMap(
    releaseId: string,
    userId: string,
    pricingMap: Record<string, StemPricingDto>,
  ) {
    const release = await prisma.release.findUnique({
      where: { id: releaseId },
      include: {
        artist: true,
        tracks: {
          include: {
            stems: {
              where: { type: { not: "ORIGINAL" }, isCurrent: true },
            },
          },
        },
      },
    });

    if (!release) {
      throw new NotFoundException(`Release ${releaseId} not found`);
    }

    if (release.artist.userId !== userId) {
      throw new ForbiddenException("You do not own this release");
    }

    // Collect all valid stem IDs from this release
    const validStemIds = new Set<string>();
    for (const track of release.tracks) {
      // Fully AI-generated tracks are never priced (ADR-BM-5 amendment).
      if (!isEarningEligible(track.aiDisclosureLevel)) continue;
      for (const stem of track.stems) {
        validStemIds.add(stem.id);
      }
    }

    // Filter to only stems that belong to this release
    const entries = Object.entries(pricingMap).filter(([stemId]) =>
      validStemIds.has(stemId),
    );

    if (entries.length === 0) {
      return { updated: 0, stemIds: [] };
    }

    await prisma.$transaction(
      entries.map(([stemId, dto]) =>
        prisma.stemPricing.upsert({
          where: { stemId },
          create: { stemId, ...dto },
          update: dto,
        }),
      ),
    );

    const updatedIds = entries.map(([id]) => id);
    this.logger.log(
      `Batch pricing upserted: ${updatedIds.length} stems in release ${releaseId}`,
    );

    return { updated: updatedIds.length, stemIds: updatedIds };
  }

  /**
   * Get available pricing templates
   */
  getTemplates(): PricingTemplate[] {
    return PRICING_TEMPLATES;
  }

  private async validateCurrentStemForPricing(stemId: string): Promise<void> {
    const stem = await prisma.stem.findUnique({
      where: { id: stemId },
      select: { isCurrent: true, trackId: true, track: { select: { aiDisclosureLevel: true } } },
    });

    if (!stem) {
      throw new NotFoundException(`Stem ${stemId} not found`);
    }
    if (!stem.isCurrent) {
      throw new ConflictException(
        `Historical stem ${stemId} cannot receive new pricing`,
      );
    }
    // ADR-BM-5 amendment (2026-12-05): fully AI-generated music is never sold.
    if (!isEarningEligible(stem.track?.aiDisclosureLevel)) {
      throw new ForbiddenException(FULLY_AI_NOT_PAID_REFUSAL);
    }
    // #3009: a price offers licences to reuse the song, which everyone who
    // owns it must have agreed to.
    const clearance = await checkCompositionClearanceForStem(stemId);
    if (!clearance.cleared) {
      throw new ForbiddenException(compositionRefusalBody(clearance));
    }
  }

  /**
   * Compute final prices — personal uses floor/ceiling from calculatePrice,
   * remix and commercial are flat independent amounts.
   */
  private computePrices(input: {
    basePlayPriceUsd: number;
    remixLicenseUsd: number;
    commercialLicenseUsd: number;
  }): ComputedPrices {
    return {
      personal: input.basePlayPriceUsd,
      remix: input.remixLicenseUsd,
      commercial: input.commercialLicenseUsd,
    };
  }
}
