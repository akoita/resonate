import request from "supertest";
import { type INestApplication, NotFoundException } from "@nestjs/common";
import { RolesGuard } from "../modules/auth/roles.guard";
import { AdminAssistantsController } from "../modules/assistant_auth/admin_assistants.controller";
import { AdminAssistantsService } from "../modules/assistant_auth/admin_assistants.service";
import { writeAdminAuditEvent } from "../modules/admin_audit/admin_audit_event";
import { authToken, confirmedBearer, createControllerTestApp, expectStepUpRequired } from "./e2e-helpers";

jest.mock("../modules/admin_audit/admin_audit_event", () => ({
  ...jest.requireActual("../modules/admin_audit/admin_audit_event"),
  writeAdminAuditEvent: jest.fn().mockResolvedValue(undefined),
}));
const mockAudit = writeAdminAuditEvent as jest.Mock;

const mockAssistants = {
  overview: jest.fn().mockResolvedValue({ windowDays: 30, assistants: [] }),
  revoke: jest.fn().mockResolvedValue({ clientId: "client-1", revoked: 3 }),
};

describe("AdminAssistantsController (http, #2863)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createControllerTestApp(
      [AdminAssistantsController],
      [{ provide: AdminAssistantsService, useValue: mockAssistants }, RolesGuard],
    );
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => jest.clearAllMocks());

  const server = () => app.getHttpServer();
  const bearer = (userId: string, role: string) => ({ Authorization: `Bearer ${authToken(userId, role)}` });

  describe("GET /admin/assistants", () => {
    it("requires a JWT (401)", async () => {
      await request(server()).get("/admin/assistants").expect(401);
      expect(mockAssistants.overview).not.toHaveBeenCalled();
    });

    it.each(["listener", "artist", "curator", "agent"])("rejects the %s role (403)", async (role) => {
      await request(server()).get("/admin/assistants").set(bearer("u-1", role)).expect(403);
      expect(mockAssistants.overview).not.toHaveBeenCalled();
    });

    it.each(["admin", "operator"])("lets an %s read the overview", async (role) => {
      await request(server()).get("/admin/assistants?days=7").set(bearer("u-1", role)).expect(200);
      expect(mockAssistants.overview).toHaveBeenCalledWith(7);
    });

    it("falls back to 30 days for a window it does not offer", async () => {
      await request(server()).get("/admin/assistants?days=365").set(bearer("admin-1", "admin")).expect(200);
      await request(server()).get("/admin/assistants").set(bearer("admin-1", "admin")).expect(200);
      expect(mockAssistants.overview.mock.calls).toEqual([[30], [30]]);
    });
  });

  describe("POST /admin/assistants/:clientId/revoke", () => {
    const route = "/admin/assistants/client-1/revoke";

    it("is admin-only: an operator is refused (403)", async () => {
      await request(server()).post(route).set(confirmedBearer("op-1", "operator")).expect(403);
      expect(mockAssistants.revoke).not.toHaveBeenCalled();
    });

    it("needs a fresh step-up proof", async () => {
      await expectStepUpRequired(app, "post", route, { userId: "admin-1", role: "admin" });
      expect(mockAssistants.revoke).not.toHaveBeenCalled();
    });

    it("revokes with a proof and records ids and counts in the admin audit log", async () => {
      const response = await request(server()).post(route).set(confirmedBearer("admin-1", "admin")).expect(200);
      expect(response.body).toEqual({ clientId: "client-1", revoked: 3 });
      expect(mockAssistants.revoke).toHaveBeenCalledWith("client-1");
      expect(mockAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: "admin-1",
          action: "assistant_client.revoked",
          detail: expect.objectContaining({ clientId: "client-1", revoked: 3 }),
        }),
      );
    });

    it("answers 404 for an unknown assistant", async () => {
      mockAssistants.revoke.mockRejectedValueOnce(new NotFoundException("No such assistant"));
      await request(server()).post(route).set(confirmedBearer("admin-1", "admin")).expect(404);
    });
  });
});
