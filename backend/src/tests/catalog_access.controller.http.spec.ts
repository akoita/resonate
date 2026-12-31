/**
 * Catalog access (#2836): who may call the routes, body validation, the admin
 * audit record, and the scope the global interceptor gives each request.
 */
import request from "supertest";
import { Controller, Get, type INestApplication, Post } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { RolesGuard } from "../modules/auth/roles.guard";
import {
  AdminCatalogAccessController,
  CatalogAccessController,
} from "../modules/catalog_access/catalog_access.controller";
import { CatalogAccessService } from "../modules/catalog_access/catalog_access.service";
import { CatalogScopeInterceptor } from "../modules/catalog_access/catalog_scope.interceptor";
import { SkipCatalogScope } from "../modules/catalog_access/skip_catalog_scope.decorator";
import { writeAdminAuditEvent } from "../modules/admin_audit/admin_audit_event";
import { currentCatalogScope } from "../db/catalog_scope";
import { authToken, createControllerTestApp } from "./e2e-helpers";

jest.mock("../modules/admin_audit/admin_audit_event", () => ({
  ...jest.requireActual("../modules/admin_audit/admin_audit_event"),
  writeAdminAuditEvent: jest.fn().mockResolvedValue(undefined),
}));
const mockAudit = writeAdminAuditEvent as jest.Mock;

@Controller("probe")
class ProbeController {
  @Get()
  async scope() {
    await new Promise((resolve) => setTimeout(resolve, 1));
    return currentCatalogScope() ?? { none: true };
  }

  @SkipCatalogScope()
  @Get("media")
  media() {
    return currentCatalogScope() ?? { none: true };
  }

  @Post("internal")
  internal() {
    return currentCatalogScope() ?? { none: true };
  }
}

const service = {
  getMine: jest.fn().mockResolvedValue({ restrictedContent: true, fullAccess: false, status: "none" }),
  request: jest.fn().mockResolvedValue({ restrictedContent: true, fullAccess: false, status: "requested" }),
  listRequests: jest.fn().mockResolvedValue([]),
  decide: jest.fn().mockResolvedValue({ userId: "user-2", status: "approved" }),
  listArtists: jest.fn().mockResolvedValue([]),
  setArtistVisibility: jest.fn().mockResolvedValue({ artistId: "artist-1", visibility: "restricted" }),
  listRestrictedReleases: jest.fn().mockResolvedValue([]),
  setReleaseOpenToEveryone: jest.fn().mockResolvedValue({ releaseId: "rel-1", open: true }),
  setAllArtistsVisibility: jest.fn().mockResolvedValue({ visibility: "restricted", updated: 3 }),
  scopeFor: jest.fn(async (userId: string | null, role?: string | null) => ({
    viewerUserId: userId,
    restricted: role !== "admin" && userId !== "granted",
  })),
};

describe("Catalog access routes (http)", () => {
  let app: INestApplication;
  const admin = `Bearer ${authToken("admin-1", "admin")}`;
  const operator = `Bearer ${authToken("op-1", "operator")}`;
  const listener = `Bearer ${authToken("user-1", "listener")}`;

  beforeAll(async () => {
    process.env.INTERNAL_SERVICE_KEY = "internal-key";
    app = await createControllerTestApp([CatalogAccessController, AdminCatalogAccessController, ProbeController], [
      { provide: CatalogAccessService, useValue: service },
      { provide: APP_INTERCEPTOR, useClass: CatalogScopeInterceptor },
      RolesGuard,
    ]);
  });
  afterAll(async () => {
    delete process.env.INTERNAL_SERVICE_KEY;
    await app.close();
  });
  beforeEach(() => jest.clearAllMocks());

  it("answers 'me' signed out and signed in", async () => {
    await request(app.getHttpServer()).get("/catalog-access/me").expect(200);
    expect(service.getMine).toHaveBeenLastCalledWith(null, null);
    await request(app.getHttpServer()).get("/catalog-access/me").set("Authorization", listener).expect(200);
    expect(service.getMine).toHaveBeenLastCalledWith("user-1", "listener");
  });

  it("needs an account to request access", async () => {
    await request(app.getHttpServer()).post("/catalog-access/request").expect(401);
    await request(app.getHttpServer()).post("/catalog-access/request").set("Authorization", listener).expect(201);
    expect(service.request).toHaveBeenCalledWith("user-1", "listener");
  });

  it("keeps the admin routes to admins", async () => {
    for (const token of [listener, operator]) {
      await request(app.getHttpServer()).get("/admin/catalog-access/requests").set("Authorization", token).expect(403);
      await request(app.getHttpServer())
        .post("/admin/catalog-access/requests/user-2")
        .set("Authorization", token)
        .send({ decision: "approve" })
        .expect(403);
      await request(app.getHttpServer())
        .patch("/admin/catalog-access/artists/artist-1")
        .set("Authorization", token)
        .send({ visibility: "restricted" })
        .expect(403);
      await request(app.getHttpServer()).get("/admin/catalog-access/releases").set("Authorization", token).expect(403);
      await request(app.getHttpServer())
        .patch("/admin/catalog-access/releases/rel-1")
        .set("Authorization", token)
        .send({ open: true })
        .expect(403);
    }
    await request(app.getHttpServer()).patch("/admin/catalog-access/releases/rel-1").send({ open: true }).expect(401);
    expect(service.decide).not.toHaveBeenCalled();
    expect(service.setReleaseOpenToEveryone).not.toHaveBeenCalled();
  });

  it("validates bodies and records each admin action", async () => {
    await request(app.getHttpServer())
      .post("/admin/catalog-access/requests/user-2")
      .set("Authorization", admin)
      .send({ decision: "maybe" })
      .expect(400);
    await request(app.getHttpServer())
      .patch("/admin/catalog-access/artists/artist-1")
      .set("Authorization", admin)
      .send({ visibility: "hidden" })
      .expect(400);

    await request(app.getHttpServer())
      .post("/admin/catalog-access/requests/user-2")
      .set("Authorization", admin)
      .send({ decision: "approve" })
      .expect(201);
    expect(service.decide).toHaveBeenCalledWith("user-2", "approve", "admin-1");
    expect(mockAudit).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: "catalog_access.decided", targetUserId: "user-2", detail: { decision: "approve" } }),
    );

    await request(app.getHttpServer())
      .patch("/admin/catalog-access/artists/artist-1")
      .set("Authorization", admin)
      .send({ visibility: "restricted" })
      .expect(200);
    expect(mockAudit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: "catalog_visibility.artist_set",
        detail: { artistId: "artist-1", visibility: "restricted" },
      }),
    );

    await request(app.getHttpServer())
      .post("/admin/catalog-access/artists/all")
      .set("Authorization", admin)
      .send({ visibility: "restricted" })
      .expect(201);
    expect(mockAudit).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: "catalog_visibility.all_set", detail: { visibility: "restricted", updated: 3 } }),
    );

    await request(app.getHttpServer())
      .patch("/admin/catalog-access/releases/rel-1")
      .set("Authorization", admin)
      .send({ open: "yes" })
      .expect(400);
    await request(app.getHttpServer())
      .patch("/admin/catalog-access/releases/rel-1")
      .set("Authorization", admin)
      .send({ open: true })
      .expect(200);
    expect(service.setReleaseOpenToEveryone).toHaveBeenCalledWith("rel-1", true);
    expect(mockAudit).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: "catalog_visibility.release_set", detail: { releaseId: "rel-1", open: true } }),
    );
  });

  describe("request scope", () => {
    it("scopes a signed-out request, through awaits in the handler", async () => {
      const res = await request(app.getHttpServer()).get("/probe").expect(200);
      expect(res.body).toEqual({ viewerUserId: null, restricted: true });
    });

    it("reads the bearer token on a route without an auth guard", async () => {
      const res = await request(app.getHttpServer()).get("/probe").set("Authorization", admin).expect(200);
      expect(res.body).toEqual({ viewerUserId: "admin-1", restricted: false });
      expect(service.scopeFor).toHaveBeenLastCalledWith("admin-1", "admin");
    });

    it("treats an invalid token as signed out, never as an error", async () => {
      const res = await request(app.getHttpServer()).get("/probe").set("Authorization", "Bearer nope").expect(200);
      expect(res.body).toEqual({ viewerUserId: null, restricted: true });
    });

    it("does not scope media routes or internal service calls", async () => {
      expect((await request(app.getHttpServer()).get("/probe/media").expect(200)).body).toEqual({ none: true });
      expect(
        (await request(app.getHttpServer()).post("/probe/internal").set("x-internal-service-key", "internal-key").expect(201)).body,
      ).toEqual({ none: true });
      expect(
        (await request(app.getHttpServer()).post("/probe/internal").set("x-internal-service-key", "wrong-key").expect(201)).body,
      ).toEqual({ viewerUserId: null, restricted: true });
    });
  });
});
