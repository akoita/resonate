import { BadRequestException, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { NotificationService } from "../notifications/notification.service";
import { writeStructuredLog } from "../shared/structured_logging";
import { basePrisma } from "../../db/prisma";
import {
  CATALOG_VISIBILITY_RESTRICTED,
  type CatalogScope,
  type CatalogVisibility,
} from "../../db/catalog_scope";
import type { CatalogAccessDecision } from "./catalog_access.dto";

export type CatalogAccessStatus = "none" | "requested" | "approved" | "declined" | "revoked";

/** Roles that always see the whole catalog. */
const FULL_ACCESS_ROLES = new Set(["admin", "operator"]);
const CACHE_TTL_MS = 30_000;
const MAX_GRANT_CACHE_ENTRIES = 5_000;

export interface CatalogAccessView {
  /** Whether any artist is restricted right now. When false, nothing is hidden from anyone. */
  restrictedContent: boolean;
  /** Whether this viewer sees restricted content. */
  fullAccess: boolean;
  status: CatalogAccessStatus;
  requestedAt: string | null;
  decidedAt: string | null;
}

/**
 * Full catalog access (#2836): who sees restricted artists, the access
 * requests, and each artist's visibility. Reads go through `basePrisma`: this
 * service decides the scope, so it must never be narrowed by it.
 *
 * Answers are cached in process for 30 s; a decision made here clears this
 * instance's cache at once, other instances follow within the TTL.
 */
@Injectable()
export class CatalogAccessService {
  private restrictedCache: { value: boolean; at: number } | null = null;
  private grantCache = new Map<string, { value: boolean; at: number }>();

  constructor(@Optional() private readonly notifications?: NotificationService) {}

  async restrictedContentExists(): Promise<boolean> {
    const now = Date.now();
    if (this.restrictedCache && now - this.restrictedCache.at < CACHE_TTL_MS) return this.restrictedCache.value;
    const count = await basePrisma.artist.count({
      where: { catalogVisibility: CATALOG_VISIBILITY_RESTRICTED },
    });
    this.restrictedCache = { value: count > 0, at: now };
    return count > 0;
  }

  async hasFullAccess(userId: string | null, role?: string | null): Promise<boolean> {
    if (!userId) return false;
    if (role && FULL_ACCESS_ROLES.has(role)) return true;
    const now = Date.now();
    const hit = this.grantCache.get(userId);
    if (hit && now - hit.at < CACHE_TTL_MS) return hit.value;
    const row = await basePrisma.catalogAccess.findUnique({ where: { userId }, select: { status: true } });
    const value = row?.status === "approved";
    if (this.grantCache.size >= MAX_GRANT_CACHE_ENTRIES) this.grantCache.clear();
    this.grantCache.set(userId, { value, at: now });
    return value;
  }

  /** The scope one request runs in. Nothing is narrowed while no artist is restricted. */
  async scopeFor(userId: string | null, role?: string | null): Promise<CatalogScope> {
    if (!(await this.restrictedContentExists())) return { viewerUserId: userId, restricted: false };
    return { viewerUserId: userId, restricted: !(await this.hasFullAccess(userId, role)) };
  }

  async getMine(userId: string | null, role?: string | null): Promise<CatalogAccessView> {
    const restrictedContent = await this.restrictedContentExists();
    const row = userId ? await basePrisma.catalogAccess.findUnique({ where: { userId } }) : null;
    // Read from the row, not the grant cache: the banner reloads when a
    // decision notice arrives, and must not lag behind it on another instance.
    const fullAccess = !!userId && ((!!role && FULL_ACCESS_ROLES.has(role)) || row?.status === "approved");
    return {
      restrictedContent,
      fullAccess,
      status: (row?.status as CatalogAccessStatus | undefined) ?? "none",
      requestedAt: row?.requestedAt?.toISOString() ?? null,
      decidedAt: row?.decidedAt?.toISOString() ?? null,
    };
  }

  /**
   * Asks for full access. Idempotent while a request is open or granted; a
   * declined or revoked account may ask again.
   */
  async request(userId: string, role?: string | null): Promise<CatalogAccessView> {
    const existing = await basePrisma.catalogAccess.findUnique({ where: { userId } });
    if (!existing || existing.status === "declined" || existing.status === "revoked") {
      await basePrisma.catalogAccess.upsert({
        where: { userId },
        create: { userId, status: "requested", requestedAt: new Date() },
        update: { status: "requested", requestedAt: new Date(), decidedAt: null, decidedBy: null },
      });
      await this.notifyAdmins();
    }
    return this.getMine(userId, role);
  }

  /** Bell notice to admins; a failure never fails the request. */
  private async notifyAdmins(): Promise<void> {
    if (!this.notifications) return;
    try {
      await this.notifications.notifyAdminsOfCatalogAccessRequest();
    } catch (error) {
      writeStructuredLog({
        level: "warn",
        event: "catalog_access.admin_notice_failed",
        message: "Could not notify admins of a catalog access request",
        errorCode: error instanceof Error ? error.name : "unknown",
      });
    }
  }

  /** Bell notice to the account; a failure never fails the decision. */
  private async notifyDecision(userId: string, status: "approved" | "declined" | "revoked"): Promise<void> {
    if (!this.notifications) return;
    try {
      await this.notifications.notifyCatalogAccessDecision(userId, status);
    } catch (error) {
      writeStructuredLog({
        level: "warn",
        event: "catalog_access.decision_notice_failed",
        message: "Could not notify an account of a catalog access decision",
        errorCode: error instanceof Error ? error.name : "unknown",
      });
    }
  }

  async listRequests() {
    const rows = await basePrisma.catalogAccess.findMany({
      orderBy: [{ requestedAt: "desc" }, { updatedAt: "desc" }],
      take: 500,
      include: {
        user: {
          select: {
            id: true,
            email: true,
            createdAt: true,
            artist: { select: { displayName: true } },
            communityProfile: { select: { displayName: true } },
          },
        },
      },
    });
    return rows.map((row) => ({
      userId: row.userId,
      status: row.status as CatalogAccessStatus,
      requestedAt: row.requestedAt?.toISOString() ?? null,
      decidedAt: row.decidedAt?.toISOString() ?? null,
      displayName: row.user.communityProfile?.displayName ?? row.user.artist?.displayName ?? null,
      email: isPlaceholderEmail(row.user.email) ? null : row.user.email,
      accountCreatedAt: row.user.createdAt.toISOString(),
    }));
  }

  async decide(userId: string, decision: CatalogAccessDecision, actorUserId: string) {
    const user = await basePrisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) throw new NotFoundException("Account not found");
    const existing = await basePrisma.catalogAccess.findUnique({ where: { userId } });
    const status = decision === "approve" ? "approved" : decision === "decline" ? "declined" : "revoked";
    if (decision === "revoke" && existing?.status !== "approved") {
      throw new BadRequestException("Only an approved account can have its access revoked");
    }
    if (decision === "decline" && existing?.status !== "requested") {
      throw new BadRequestException("Only an open request can be declined");
    }
    const now = new Date();
    const row = await basePrisma.catalogAccess.upsert({
      where: { userId },
      create: { userId, status, decidedAt: now, decidedBy: actorUserId },
      update: { status, decidedAt: now, decidedBy: actorUserId },
    });
    this.grantCache.delete(userId);
    if (existing?.status !== status) await this.notifyDecision(userId, status);
    return { userId: row.userId, status: row.status as CatalogAccessStatus, decidedAt: now.toISOString() };
  }

  async listArtists() {
    const artists = await basePrisma.artist.findMany({
      orderBy: [{ catalogVisibility: "desc" }, { displayName: "asc" }],
      take: 1_000,
      select: {
        id: true,
        displayName: true,
        catalogVisibility: true,
        _count: { select: { releases: true } },
      },
    });
    return artists.map((artist) => ({
      artistId: artist.id,
      displayName: artist.displayName,
      visibility: artist.catalogVisibility as CatalogVisibility,
      releases: artist._count.releases,
    }));
  }

  async setArtistVisibility(artistId: string, visibility: CatalogVisibility) {
    const artist = await basePrisma.artist.findUnique({ where: { id: artistId }, select: { id: true } });
    if (!artist) throw new NotFoundException("Artist not found");
    const updated = await basePrisma.artist.update({
      where: { id: artistId },
      data: { catalogVisibility: visibility },
      select: { id: true, catalogVisibility: true },
    });
    this.restrictedCache = null;
    return { artistId: updated.id, visibility: updated.catalogVisibility as CatalogVisibility };
  }

  /** Releases of restricted artists, opened ones first: the only ones the per-release switch changes. */
  async listRestrictedReleases() {
    const releases = await basePrisma.release.findMany({
      where: { artist: { is: { catalogVisibility: CATALOG_VISIBILITY_RESTRICTED } } },
      orderBy: [{ openToEveryone: "desc" }, { createdAt: "desc" }],
      take: 1_000,
      select: {
        id: true,
        title: true,
        primaryArtist: true,
        status: true,
        openToEveryone: true,
        artist: { select: { displayName: true } },
      },
    });
    return releases.map((release) => ({
      releaseId: release.id,
      title: release.title,
      creditedArtist: release.primaryArtist ?? null,
      account: release.artist.displayName,
      status: release.status,
      open: release.openToEveryone,
    }));
  }

  /** Opens one release of a restricted artist to everyone, or closes it again (#3163). */
  async setReleaseOpenToEveryone(releaseId: string, open: boolean) {
    const release = await basePrisma.release.findUnique({ where: { id: releaseId }, select: { id: true } });
    if (!release) throw new NotFoundException("Release not found");
    const updated = await basePrisma.release.update({
      where: { id: releaseId },
      data: { openToEveryone: open },
      select: { id: true, openToEveryone: true },
    });
    return { releaseId: updated.id, open: updated.openToEveryone };
  }

  /** Sets every artist that exists now (artists created later stay public). */
  async setAllArtistsVisibility(visibility: CatalogVisibility) {
    const result = await basePrisma.artist.updateMany({ data: { catalogVisibility: visibility } });
    this.restrictedCache = null;
    return { visibility, updated: result.count };
  }
}

/** Wallet sign-in creates accounts with a generated address, not a real mailbox. */
function isPlaceholderEmail(email: string): boolean {
  return /@wallet\.(resonate|placeholder)$/i.test(email);
}
