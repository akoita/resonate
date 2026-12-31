import { type INestApplication } from "@nestjs/common";
import request from "supertest";
import { LicenseRequestController } from "../modules/license_requests/license-request.controller";
import { LicenseRequestService } from "../modules/license_requests/license-request.service";
import { authToken, createControllerTestApp } from "./e2e-helpers";

const service = {
  create: jest.fn(),
  listSent: jest.fn(),
  listIncoming: jest.fn(),
  countPendingIncoming: jest.fn(),
  answer: jest.fn(),
};

const validRequest = {
  trackId: "track-1",
  kind: "business_use",
  requesterName: "Northlight Studio",
  project: "A 30-second online advert.",
};

/** "Ask the artist" (#3133): every route is for a signed-in person. */
describe("LicenseRequestController (HTTP contract)", () => {
  let app: INestApplication;
  const bearer = (userId = "asker-1") => `Bearer ${authToken(userId)}`;

  beforeAll(async () => {
    app = await createControllerTestApp(LicenseRequestController, [
      { provide: LicenseRequestService, useValue: service },
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.resetAllMocks();
    service.create.mockResolvedValue({ id: "request-1", status: "pending" });
    service.listSent.mockResolvedValue([]);
    service.listIncoming.mockResolvedValue([]);
    service.countPendingIncoming.mockResolvedValue({ pending: 0 });
    service.answer.mockResolvedValue({ id: "request-1", status: "open" });
  });

  it.each([
    ["POST /license-requests", "post", "/license-requests"],
    ["GET /license-requests/sent", "get", "/license-requests/sent"],
    ["GET /license-requests/incoming", "get", "/license-requests/incoming"],
    ["GET /license-requests/incoming/count", "get", "/license-requests/incoming/count"],
    ["POST /license-requests/:id/answer", "post", "/license-requests/request-1/answer"],
  ] as const)("%s requires a JWT", async (_label, method, path) => {
    await request(app.getHttpServer())[method](path).send(validRequest).expect(401);
    for (const mock of Object.values(service)) expect(mock).not.toHaveBeenCalled();
  });

  it("sends a request as the signed-in person, whatever the body claims", async () => {
    const response = await request(app.getHttpServer())
      .post("/license-requests")
      .set("Authorization", bearer())
      .send({ ...validRequest, media: "Online video", contact: "hello@northlight.example" })
      .expect(201);
    expect(response.body).toEqual({ id: "request-1", status: "pending" });
    expect(service.create).toHaveBeenCalledWith(
      "asker-1",
      expect.objectContaining({ ...validRequest, media: "Online video", contact: "hello@northlight.example" }),
    );
  });

  it.each([
    ["an unknown kind", { ...validRequest, kind: "buy_commercial" }],
    ["a missing project", { trackId: "track-1", kind: "business_use", requesterName: "Northlight" }],
    ["a name that is too long", { ...validRequest, requesterName: "n".repeat(121) }],
    ["a project that is too long", { ...validRequest, project: "p".repeat(1001) }],
    ["a contact that is not text", { ...validRequest, contact: 42 }],
  ])("rejects %s with 400", async (_label, body) => {
    await request(app.getHttpServer())
      .post("/license-requests")
      .set("Authorization", bearer())
      .send(body)
      .expect(400);
    expect(service.create).not.toHaveBeenCalled();
  });

  it("lists sent and incoming requests for the caller only", async () => {
    await request(app.getHttpServer())
      .get("/license-requests/sent")
      .query({ userId: "someone-else" })
      .set("Authorization", bearer())
      .expect(200);
    expect(service.listSent).toHaveBeenCalledWith("asker-1");

    await request(app.getHttpServer())
      .get("/license-requests/incoming")
      .query({ status: "pending" })
      .set("Authorization", bearer("artist-user"))
      .expect(200);
    expect(service.listIncoming).toHaveBeenCalledWith("artist-user", "pending");

    const count = await request(app.getHttpServer())
      .get("/license-requests/incoming/count")
      .set("Authorization", bearer("artist-user"))
      .expect(200);
    expect(count.body).toEqual({ pending: 0 });
    expect(service.countPendingIncoming).toHaveBeenCalledWith("artist-user");
  });

  it("answers as the signed-in person and refuses an unknown answer", async () => {
    await request(app.getHttpServer())
      .post("/license-requests/request-1/answer")
      .set("Authorization", bearer("artist-user"))
      .send({ answer: "open", reply: "Happy to talk." })
      .expect(200);
    expect(service.answer).toHaveBeenCalledWith(
      "artist-user",
      "request-1",
      expect.objectContaining({ answer: "open", reply: "Happy to talk." }),
    );

    await request(app.getHttpServer())
      .post("/license-requests/request-1/answer")
      .set("Authorization", bearer("artist-user"))
      .send({ answer: "grant_licence" })
      .expect(400);
    expect(service.answer).toHaveBeenCalledTimes(1);
  });
});
