import { type INestApplication } from "@nestjs/common";
import request from "supertest";
import { ListeningRecentController } from "../modules/listening_stats/listening_recent.controller";
import { ListeningRecentPagesService } from "../modules/listening_stats/listening_recent_pages.service";
import { ListeningRecentService } from "../modules/listening_stats/listening_recent.service";
import { authToken, createControllerTestApp } from "./e2e-helpers";

describe("ListeningRecentController (HTTP)", () => {
  let app: INestApplication;
  const getRecent = jest.fn();
  const pages = { read: jest.fn(), save: jest.fn(), clear: jest.fn() };

  beforeAll(async () => {
    app = await createControllerTestApp(ListeningRecentController, [
      { provide: ListeningRecentService, useValue: { getRecent } },
      { provide: ListeningRecentPagesService, useValue: pages },
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    getRecent.mockReset();
    getRecent.mockResolvedValue({ schemaVersion: "listening-recent/v1", recording: true, items: [] });
    pages.read.mockReset().mockResolvedValue({ pages: [], clearedAt: null });
    pages.save.mockReset().mockResolvedValue({ saved: true });
    pages.clear.mockReset().mockResolvedValue({ clearedAt: "2026-12-23T12:00:00.000Z" });
  });

  const auth = () => `Bearer ${authToken("listener-1")}`;

  it("rejects requests without a JWT", async () => {
    await request(app.getHttpServer()).get("/listening/recent").expect(401);
    expect(getRecent).not.toHaveBeenCalled();
  });

  it("reads only the JWT user and applies the default limit", async () => {
    await request(app.getHttpServer())
      .get("/listening/recent?userId=someone-else")
      .set("Authorization", auth())
      .expect(200);
    expect(getRecent).toHaveBeenCalledWith("listener-1", { limit: 12 });
  });

  it("accepts a limit within range", async () => {
    await request(app.getHttpServer()).get("/listening/recent?limit=8").set("Authorization", auth()).expect(200);
    expect(getRecent).toHaveBeenCalledWith("listener-1", { limit: 8 });
  });

  it.each(["0", "25", "abc", "-1", "1.5"])("rejects limit=%s", async (limit) => {
    await request(app.getHttpServer())
      .get(`/listening/recent?limit=${limit}`)
      .set("Authorization", auth())
      .expect(400);
    expect(getRecent).not.toHaveBeenCalled();
  });

  it("returns plays with the pages opened on any device", async () => {
    pages.read.mockResolvedValue({ pages: [{ id: "r1" }], clearedAt: null });
    const response = await request(app.getHttpServer()).get("/listening/recent").set("Authorization", auth()).expect(200);
    expect(response.body).toMatchObject({ recording: true, items: [], pages: [{ id: "r1" }], clearedAt: null });
    expect(pages.read).toHaveBeenCalledWith("listener-1");
  });

  it("saves and clears only for the JWT user", async () => {
    await request(app.getHttpServer()).put("/listening/recent/pages").send({ pages: [] }).expect(401);
    await request(app.getHttpServer()).delete("/listening/recent").expect(401);
    expect(pages.save).not.toHaveBeenCalled();
    expect(pages.clear).not.toHaveBeenCalled();

    const body = { pages: [{ id: "r1" }] };
    await request(app.getHttpServer()).put("/listening/recent/pages").set("Authorization", auth()).send(body).expect(200);
    expect(pages.save).toHaveBeenCalledWith("listener-1", body.pages);
    await request(app.getHttpServer()).delete("/listening/recent").set("Authorization", auth()).expect(200);
    expect(pages.clear).toHaveBeenCalledWith("listener-1");
  });

  it.each([{}, { pages: "r1" }, { pages: ["r1"] }, { pages: Array.from({ length: 31 }, () => ({})) }])(
    "rejects a malformed page list (%#)",
    async (body) => {
      await request(app.getHttpServer()).put("/listening/recent/pages").set("Authorization", auth()).send(body).expect(400);
      expect(pages.save).not.toHaveBeenCalled();
    },
  );
});
