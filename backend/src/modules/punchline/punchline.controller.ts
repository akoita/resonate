import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import { AuthGuard } from "@nestjs/passport";
import { OptionalJwtAuthGuard } from "../auth/optional-jwt.guard";
import { PunchlineCollectService } from "./punchline-collect.service";
import { PunchlineDropService } from "./punchline-drop.service";
import { PunchlineX402Service } from "./punchline-x402.service";
import { CreateDropDto, SmartAccountCollectDto } from "./punchline.dto";
import { PunchlineMetricsService } from "./punchline-metrics.service";
import { PunchlineEligibilityService } from "./punchline-eligibility.service";
import {
  PunchlineUnlockService,
  type SetDropUnlockInput,
} from "./punchline-unlock.service";
import { Put } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { minutes } from "../shared/rate_limits";
import { RequireSurface } from "../product_surfaces/product_surface.guard";
import { PunchlineClipService } from "./punchline-clip.service";
import { CLIP_CACHE_CONTROL } from "./punchline-clip-delivery";
import { SkipCatalogScope } from "../catalog_access/skip_catalog_scope.decorator";
import type { MaybeSignedInRequest, SignedInRequest } from "../auth/request_user";

/** A paid collect: generous for a person retrying, tight for a script (each call may verify a signature on-chain). */
const SMART_ACCOUNT_COLLECT_RATE_LIMIT = { limit: 10, ttl: minutes(1) } as const;
/** Suggested moment ranges: plenty for an artist switching layers, tight for a script. */
const SUGGESTED_RANGES_RATE_LIMIT = { limit: 20, ttl: minutes(1) } as const;

@Controller("punchline")
export class PunchlineController {
  constructor(
    private readonly eligibilityService: PunchlineEligibilityService,
    private readonly dropService: PunchlineDropService,
    private readonly collectService: PunchlineCollectService,
    private readonly x402Service: PunchlineX402Service,
    private readonly unlockService: PunchlineUnlockService,
    private readonly metricsService: PunchlineMetricsService,
    private readonly clipService: PunchlineClipService,
  ) {}

  /**
   * Explainable eligibility check for creating a Punchline Drop from a track
   * (#480). JWT-guarded; the create/publish APIs re-run the same gate
   * server-side. Returns allow/deny with typed reasons and the collectible
   * rights label so the UI can render the gate and the rights posture together.
   */
  @UseGuards(AuthGuard("jwt"))
  @Get("eligibility")
  checkEligibility(
    @Query("trackId") trackId?: string,
    @Query("sourceLayer") sourceLayer?: string,
  ) {
    if (!trackId) {
      throw new BadRequestException("trackId query parameter is required");
    }
    return this.eligibilityService.checkEligibility(
      trackId,
      sourceLayer ? { sourceLayer } : {},
    );
  }

  // ---------------------------------------------------------------------------
  // Draft + publish (JWT-guarded, owner-scoped in the service)
  // ---------------------------------------------------------------------------

  /** Create a draft drop on an owned, eligible track (#482). */
  @UseGuards(AuthGuard("jwt"))
  @Post("drops")
  createDraft(
    @Req() req: SignedInRequest,
    @Body() body: CreateDropDto,
  ) {
    return this.dropService.createDraft(req.user.userId, {
      trackId: body?.trackId as string,
      title: body?.title,
      description: body?.description,
    });
  }

  /** Update a draft drop's metadata. */
  @UseGuards(AuthGuard("jwt"))
  @Patch("drops/:dropId")
  updateDraft(
    @Req() req: SignedInRequest,
    @Param("dropId") dropId: string,
    @Body() body: { title?: string | null; description?: string | null },
  ) {
    return this.dropService.updateDraft(req.user.userId, dropId, {
      title: body?.title,
      description: body?.description,
    });
  }

  /** Add a collectible moment to a draft drop. */
  @UseGuards(AuthGuard("jwt"))
  @Post("drops/:dropId/moments")
  addMoment(
    @Req() req: SignedInRequest,
    @Param("dropId") dropId: string,
    @Body()
    body: {
      title?: string;
      lyricText?: string;
      artworkUrl?: string | null;
      startMs?: number;
      endMs?: number;
      editionSize?: number;
      priceCents?: number;
    },
  ) {
    return this.dropService.addMoment(req.user.userId, dropId, {
      title: body?.title,
      lyricText: body?.lyricText,
      artworkUrl: body?.artworkUrl,
      startMs: body?.startMs,
      endMs: body?.endMs,
      editionSize: body?.editionSize,
      priceCents: body?.priceCents,
    });
  }

  /** Edit a moment on a draft drop. */
  @UseGuards(AuthGuard("jwt"))
  @Patch("drops/:dropId/moments/:momentId")
  updateMoment(
    @Req() req: SignedInRequest,
    @Param("dropId") dropId: string,
    @Param("momentId") momentId: string,
    @Body()
    body: {
      title?: string;
      lyricText?: string;
      artworkUrl?: string | null;
      startMs?: number;
      endMs?: number;
      editionSize?: number;
      priceCents?: number;
    },
  ) {
    return this.dropService.updateMoment(req.user.userId, dropId, momentId, {
      title: body?.title,
      lyricText: body?.lyricText,
      artworkUrl: body?.artworkUrl,
      startMs: body?.startMs,
      endMs: body?.endMs,
      editionSize: body?.editionSize,
      priceCents: body?.priceCents,
    });
  }

  /** Remove a moment from a draft drop. */
  @UseGuards(AuthGuard("jwt"))
  @Delete("drops/:dropId/moments/:momentId")
  removeMoment(
    @Req() req: SignedInRequest,
    @Param("dropId") dropId: string,
    @Param("momentId") momentId: string,
  ) {
    return this.dropService.removeMoment(req.user.userId, dropId, momentId);
  }

  /** Publish a draft: re-run the gate, extract each clip, persist, emit event. */
  @UseGuards(AuthGuard("jwt"))
  @Post("drops/:dropId/publish")
  publish(@Req() req: SignedInRequest, @Param("dropId") dropId: string) {
    return this.dropService.publish(req.user.userId, dropId);
  }

  /**
   * Owner-scoped list of the caller's drops (any status) on a track (#484).
   * Powers the release-panel drop builder's resume flow — the newest draft can
   * be resumed and published drops shown as summaries. Path is under `me/` so it
   * never collides with the public `GET /punchline/drops/:dropId` route.
   */
  @UseGuards(AuthGuard("jwt"))
  @Get("me/track-drops")
  listMyTrackDrops(@Req() req: SignedInRequest, @Query("trackId") trackId?: string) {
    if (!trackId) {
      throw new BadRequestException("trackId query parameter is required");
    }
    return this.dropService.listDropsForTrackOwner(req.user.userId, trackId);
  }

  // ---------------------------------------------------------------------------
  // Complete-set unlock (#488)
  // ---------------------------------------------------------------------------

  /**
   * Create/replace the drop's single complete_set bonus (owner + draft only):
   * a bonus vocal clip range + optional note, extracted at publish time.
   */
  @UseGuards(AuthGuard("jwt"))
  @Put("drops/:dropId/unlock")
  setDropUnlock(
    @Req() req: SignedInRequest,
    @Param("dropId") dropId: string,
    @Body() body: SetDropUnlockInput,
  ) {
    return this.unlockService.setDropUnlock(req.user.userId, dropId, body ?? {});
  }

  /**
   * Suggested ranges for a new moment (#1476 slice 3), owner only. Each call
   * may decode the source layer with ffmpeg (cached afterwards), so it is
   * rate-limited.
   */
  @UseGuards(AuthGuard("jwt"))
  @Throttle({ default: SUGGESTED_RANGES_RATE_LIMIT })
  @Get("drops/:dropId/suggested-ranges")
  suggestRanges(
    @Req() req: SignedInRequest,
    @Param("dropId") dropId: string,
    @Query("sourceLayer") sourceLayer?: string,
  ) {
    return this.dropService.suggestRanges(req.user.userId, dropId, sourceLayer);
  }

  /** Remove the drop's set bonus (owner + draft only). */
  @UseGuards(AuthGuard("jwt"))
  @Delete("drops/:dropId/unlock")
  removeDropUnlock(@Req() req: SignedInRequest, @Param("dropId") dropId: string) {
    return this.unlockService.removeDropUnlock(req.user.userId, dropId);
  }

  /**
   * Owner-only funnel metrics for one drop (#489): views → previews →
   * collect starts (analytics facts) joined with collected editions and set
   * completions (DB truth), per drop and per moment.
   */
  @UseGuards(AuthGuard("jwt"))
  @Get("me/drops/:dropId/metrics")
  getDropMetrics(@Req() req: SignedInRequest, @Param("dropId") dropId: string) {
    return this.metricsService.getDropMetrics(req.user.userId, dropId);
  }

  /**
   * Owner-only: who holds a drop's moments (#3146). Counts for everyone; a
   * name only for a fan who already shows their collection in public.
   */
  @UseGuards(AuthGuard("jwt"))
  @Get("me/drops/:dropId/holders")
  getDropHolders(@Req() req: SignedInRequest, @Param("dropId") dropId: string) {
    return this.metricsService.getDropHolders(req.user.userId, dropId);
  }

  /** The caller's granted set rewards, revealed — collector reward state. */
  @UseGuards(AuthGuard("jwt"))
  @Get("me/unlocks")
  listMyUnlocks(@Req() req: SignedInRequest) {
    return this.unlockService.listMyUnlocks(req.user.userId);
  }

  // ---------------------------------------------------------------------------
  // Collect + ownership (#485)
  // ---------------------------------------------------------------------------

  /**
   * Collect one edition of a published moment (#485). Free moments grant
   * immediately (rail "free_claim"); priced moments are rejected here with
   * `payment_required` and must go through the paid x402 checkout below.
   * Edition scarcity and the one-per-fan cap are DB-enforced.
   */
  @UseGuards(AuthGuard("jwt"))
  @Post("moments/:momentId/collect")
  collectMoment(
    @Req() req: SignedInRequest,
    @Param("momentId") momentId: string,
    @Body() body?: { collectorWallet?: string | null },
  ) {
    return this.collectService.collectMoment(req.user.userId, momentId, {
      collectorWallet: body?.collectorWallet ?? null,
    });
  }

  /** Whether the caller has earned a reserved free moment (#3144). */
  @UseGuards(AuthGuard("jwt"))
  @Get("moments/:momentId/claim-status")
  getClaimStatus(@Req() req: SignedInRequest, @Param("momentId") momentId: string) {
    return this.collectService.getClaimStatus(req.user.userId, momentId);
  }

  /**
   * Public x402 quote for a priced moment (#1462): the USD amount, 15% personal
   * take breakdown, USDC asset, and payout address the fan's passkey wallet
   * pays. Honest 4xx for free / sold-out / not-published moments.
   */
  @RequireSurface("paidCollects")
  @Get("moments/:momentId/collect/quote")
  getCollectQuote(@Param("momentId") momentId: string) {
    return this.x402Service.buildMomentQuote(momentId);
  }

  /**
   * Paid collect (#1462): the fan's Resonate passkey wallet has already sent
   * USDC to the payout address; this verifies the on-chain payment, grants the
   * edition, and records the settlement in one transaction. Re-posting the same
   * txHash is idempotent. A verified-but-unfulfillable payment returns
   * `paid_but_unfulfilled` (support refund; no edition granted).
   */
  @UseGuards(AuthGuard("jwt"))
  @Throttle({ default: SMART_ACCOUNT_COLLECT_RATE_LIMIT })
  @Post("moments/:momentId/collect/smart-account")
  collectMomentWithSmartAccount(
    @Req() req: SignedInRequest,
    @Param("momentId") momentId: string,
    @Body() body: SmartAccountCollectDto,
  ) {
    return this.x402Service.collectWithSmartAccount(req.user.userId, momentId, body ?? {});
  }

  /** The caller's owned collectibles — the inventory read (#485/#487). */
  @UseGuards(AuthGuard("jwt"))
  @Get("me/collectibles")
  listMyCollectibles(@Req() req: SignedInRequest) {
    return this.collectService.listMyCollectibles(req.user.userId);
  }

  // ---------------------------------------------------------------------------
  // Public reads
  // ---------------------------------------------------------------------------

  /** Public deterministic, paginated Punchline Drop browse surface (#1510). */
  @Get("drops")
  listDrops(
    @Query("page") page?: unknown,
    @Query("limit") limit?: unknown,
    @Query("kind") kind?: unknown,
    @Query("genre") genre?: unknown,
    @Query("price") price?: unknown,
    @Query("availability") availability?: unknown,
  ) {
    const parseStrictPositiveInteger = (
      value: unknown,
      name: string,
      fallback: number,
      maximum?: number,
    ) => {
      if (value === undefined) return fallback;
      if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
        throw new BadRequestException(`${name} must be a positive integer`);
      }
      const parsed = Number(value);
      if (!Number.isSafeInteger(parsed) || (maximum !== undefined && parsed > maximum)) {
        throw new BadRequestException(
          maximum === undefined
            ? `${name} must be a positive integer`
            : `${name} must be an integer between 1 and ${maximum}`,
        );
      }
      return parsed;
    };
    const parseEnum = <T extends string>(
      value: unknown,
      name: string,
      allowed: readonly T[],
      fallback: T,
    ): T => {
      if (value === undefined) return fallback;
      if (typeof value !== "string" || !allowed.includes(value as T)) {
        throw new BadRequestException(
          `${name} must be one of: ${allowed.join(", ")}`,
        );
      }
      return value as T;
    };

    let normalizedGenre: string | undefined;
    if (genre !== undefined) {
      if (typeof genre !== "string") {
        throw new BadRequestException("genre must be a string");
      }
      normalizedGenre = genre.trim() || undefined;
      if (normalizedGenre && normalizedGenre.length > 100) {
        throw new BadRequestException("genre must be at most 100 characters");
      }
    }

    return this.dropService.listDrops({
      page: parseStrictPositiveInteger(page, "page", 1),
      limit: parseStrictPositiveInteger(limit, "limit", 24, 48),
      kind: parseEnum(kind, "kind", ["all", "punchline"] as const, "all"),
      genre: normalizedGenre,
      price: parseEnum(price, "price", ["all", "free", "paid"] as const, "all"),
      availability: parseEnum(
        availability,
        "availability",
        ["available", "sold_out", "all"] as const,
        "available",
      ),
    });
  }

  /**
   * Drop detail. Uses OptionalJwtAuthGuard so a signed-in owner can preview
   * their own draft, while published/archived drops are visible to anyone.
   * Draft drops are hidden (404) from anonymous or non-owner callers.
   */
  @UseGuards(OptionalJwtAuthGuard)
  @Get("drops/:dropId")
  getDrop(@Req() req: MaybeSignedInRequest, @Param("dropId") dropId: string) {
    return this.dropService.getDropDetail(dropId, req.user?.userId);
  }

  /**
   * A moment's clip, served from private storage. Anyone may hear the clip of
   * a published drop; otherwise only an edition owner or the drop's artist.
   * Every other case answers 404, so the response never reveals a draft.
   */
  @UseGuards(OptionalJwtAuthGuard)
  @SkipCatalogScope()
  @Get("moments/:momentId/clip")
  async getMomentClip(
    @Req() req: MaybeSignedInRequest,
    @Param("momentId") momentId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const clip = await this.clipService.readMomentClip(momentId, req.user?.userId);
    if (!clip) {
      res.status(404).send("Clip not found");
      return;
    }
    res.set({ "Content-Type": clip.mimeType, "Cache-Control": CLIP_CACHE_CONTROL });
    return new StreamableFile(clip.data);
  }

  /** A set reward's bonus clip: for a collector granted the reward, and the artist. */
  @UseGuards(AuthGuard("jwt"))
  @Get("unlocks/:unlockId/clip")
  async getUnlockClip(
    @Req() req: SignedInRequest,
    @Param("unlockId") unlockId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const clip = await this.clipService.readUnlockClip(unlockId, req.user.userId);
    if (!clip) {
      res.status(404).send("Clip not found");
      return;
    }
    res.set({ "Content-Type": clip.mimeType, "Cache-Control": CLIP_CACHE_CONTROL });
    return new StreamableFile(clip.data);
  }

  /**
   * Public single-moment share payload (#1477 slice 2): powers the moment
   * permalink and its server-rendered OG card. Published-drop moments only;
   * anything else 404s. No auth — this is a public share surface.
   */
  @Get("moments/:momentId/public")
  getPublicMoment(@Param("momentId") momentId: string) {
    return this.dropService.getPublicMomentShare(momentId);
  }

  /**
   * Public edition-pride share (#1477 slice 2): the moment card plus edition
   * number and collector display name — ONLY when the collector opted in
   * (public community profile + "show owned items"). Otherwise 404, so the
   * response never reveals that the edition or a private collector exists.
   */
  @Get("collectibles/:collectibleId/public")
  getPublicCollectible(@Param("collectibleId") collectibleId: string) {
    return this.dropService.getPublicCollectibleShare(collectibleId);
  }

  /** Public featured drops for the Home shelf (#1479) — momentum-ranked. */
  @Get("featured")
  listFeatured(@Query("limit") limit?: string) {
    const parsed =
      typeof limit === "string" && limit.trim().length > 0
        ? Number.parseInt(limit, 10)
        : undefined;
    return this.dropService.listFeaturedDrops({
      limit: Number.isFinite(parsed) ? (parsed as number) : undefined,
    });
  }

  /** Public list of published drops for a track. */
  @Get("tracks/:trackId/drops")
  listPublishedForTrack(
    @Param("trackId") trackId: string,
    @Query("limit") limit?: string,
  ) {
    const parsed =
      typeof limit === "string" && limit.trim().length > 0
        ? Number.parseInt(limit, 10)
        : undefined;
    return this.dropService.listPublishedDropsForTrack(trackId, {
      limit: Number.isFinite(parsed) ? (parsed as number) : undefined,
    });
  }
}
