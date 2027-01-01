import { Body, Controller, Get, Param, Patch, Post, Request, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { seconds, Throttle } from "@nestjs/throttler";
import { AdminAudit, auditBoolean, auditCode, auditNumber, auditRef, auditResult } from "../admin_audit/admin_audit.interceptor";
import { Roles } from "../auth/roles.decorator";
import { OptionalJwtAuthGuard } from "../auth/optional-jwt.guard";
import { CATALOG_VISIBILITIES } from "../../db/catalog_scope";
import {
  ArtistCatalogVisibilityDto,
  BulkCatalogVisibilityDto,
  CATALOG_ACCESS_DECISIONS,
  CatalogAccessDecisionDto,
  ReleaseOpenToEveryoneDto,
} from "./catalog_access.dto";
import { CatalogAccessService } from "./catalog_access.service";
import type { MaybeSignedInRequest, SignedInRequest } from "../auth/request_user";

/** A viewer's own full catalog access (#2836). */
@Controller("catalog-access")
export class CatalogAccessController {
  constructor(private readonly access: CatalogAccessService) {}

  /** Works signed out too: tells the page whether anything is hidden from this viewer. */
  @UseGuards(OptionalJwtAuthGuard)
  @Get("me")
  me(@Request() req: MaybeSignedInRequest) {
    return this.access.getMine(req.user?.userId ?? null, req.user?.role ?? null);
  }

  @UseGuards(AuthGuard("jwt"))
  @Throttle({ default: { limit: 5, ttl: seconds(60) } })
  @Post("request")
  request(@Request() req: SignedInRequest) {
    return this.access.request(req.user.userId, req.user.role);
  }
}

/** Operator side: answer requests and choose which artists are restricted. */
@Controller("admin/catalog-access")
export class AdminCatalogAccessController {
  constructor(private readonly access: CatalogAccessService) {}

  @UseGuards(AuthGuard("jwt"))
  @Roles("admin")
  @Get("requests")
  @AdminAudit("catalog_access.viewed", (c) => ({ detail: { entries: Array.isArray(c.result) ? c.result.length : undefined } }))
  requests() {
    return this.access.listRequests();
  }

  @UseGuards(AuthGuard("jwt"))
  @Roles("admin")
  @Post("requests/:userId")
  @AdminAudit("catalog_access.decided", (c) => ({
    targetUserId: auditRef(c.params.userId) ?? null,
    detail: { decision: auditCode((c.body as any)?.decision, CATALOG_ACCESS_DECISIONS) },
  }))
  decide(@Request() req: SignedInRequest, @Param("userId") userId: string, @Body() body: CatalogAccessDecisionDto) {
    return this.access.decide(userId, body.decision, req.user.userId);
  }

  @UseGuards(AuthGuard("jwt"))
  @Roles("admin")
  @Get("artists")
  @AdminAudit("catalog_visibility.viewed", (c) => ({ detail: { entries: Array.isArray(c.result) ? c.result.length : undefined } }))
  artists() {
    return this.access.listArtists();
  }

  @UseGuards(AuthGuard("jwt"))
  @Roles("admin")
  @Patch("artists/:artistId")
  @AdminAudit("catalog_visibility.artist_set", (c) => ({
    detail: {
      artistId: auditRef(c.params.artistId),
      visibility: auditCode(auditResult(c).visibility, CATALOG_VISIBILITIES),
    },
  }))
  setArtist(@Param("artistId") artistId: string, @Body() body: ArtistCatalogVisibilityDto) {
    return this.access.setArtistVisibility(artistId, body.visibility);
  }

  @UseGuards(AuthGuard("jwt"))
  @Roles("admin")
  @Post("artists/all")
  @AdminAudit("catalog_visibility.all_set", (c) => ({
    detail: {
      visibility: auditCode(auditResult(c).visibility, CATALOG_VISIBILITIES),
      updated: auditNumber(auditResult(c).updated),
    },
  }))
  setAll(@Body() body: BulkCatalogVisibilityDto) {
    return this.access.setAllArtistsVisibility(body.visibility);
  }

  @UseGuards(AuthGuard("jwt"))
  @Roles("admin")
  @Get("releases")
  @AdminAudit("catalog_visibility.releases_viewed", (c) => ({ detail: { entries: Array.isArray(c.result) ? c.result.length : undefined } }))
  releases() {
    return this.access.listRestrictedReleases();
  }

  @UseGuards(AuthGuard("jwt"))
  @Roles("admin")
  @Patch("releases/:releaseId")
  @AdminAudit("catalog_visibility.release_set", (c) => ({
    detail: {
      releaseId: auditRef(c.params.releaseId),
      open: auditBoolean(auditResult(c).open),
    },
  }))
  setRelease(@Param("releaseId") releaseId: string, @Body() body: ReleaseOpenToEveryoneDto) {
    return this.access.setReleaseOpenToEveryone(releaseId, body.open);
  }
}
