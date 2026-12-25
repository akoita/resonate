import { type INestApplication } from "@nestjs/common";
import request from "supertest";
import { PlaysController } from "../modules/plays/plays.controller";
import { PlaysService } from "../modules/plays/plays.service";
import { authToken, createControllerTestApp } from "./e2e-helpers";

const plays = { start: jest.fn(), finish: jest.fn() };

describe("PlaysController (HTTP contract, #3012)", () => {
  let app: INestApplication;
  const bearer = () => `Bearer ${authToken("listener-1")}`;
  const token = "A".repeat(32);

  beforeAll(async () => {
    app = await createControllerTestApp(PlaysController, [{ provide: PlaysService, useValue: plays }]);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.resetAllMocks();
    plays.start.mockResolvedValue({ playToken: token, requiredSeconds: 30 });
    plays.finish.mockResolvedValue({ counted: true });
  });

  it.each(["start", "finish"])("POST /plays/%s requires a JWT", async (route) => {
    await request(app.getHttpServer()).post(`/plays/${route}`).send({}).expect(401);
    expect(plays.start).not.toHaveBeenCalled();
    expect(plays.finish).not.toHaveBeenCalled();
  });

  it("starts a play for the signed-in listener only", async () => {
    const response = await request(app.getHttpServer())
      .post("/plays/start")
      .set("Authorization", bearer())
      .send({ trackId: "track-1", initiator: "external_agent", playbackCommandId: "cmd-1" })
      .expect(200);
    expect(response.body).toEqual({ playToken: token, requiredSeconds: 30 });
    expect(plays.start).toHaveBeenCalledWith("listener-1", expect.objectContaining({ trackId: "track-1", initiator: "external_agent" }));
  });

  it.each([
    [{ trackId: "has spaces" }],
    [{ trackId: "track-1", initiator: "robot" }],
    [{}],
  ])("refuses a malformed start %#", async (body) => {
    await request(app.getHttpServer()).post("/plays/start").set("Authorization", bearer()).send(body).expect(400);
    expect(plays.start).not.toHaveBeenCalled();
  });

  it("finishes a play", async () => {
    const response = await request(app.getHttpServer())
      .post("/plays/finish")
      .set("Authorization", bearer())
      .send({ playToken: token, listenedSeconds: 31.5 })
      .expect(200);
    expect(response.body).toEqual({ counted: true });
    expect(plays.finish).toHaveBeenCalledWith("listener-1", expect.objectContaining({ playToken: token, listenedSeconds: 31.5 }));
  });

  it.each([
    [{ playToken: "short", listenedSeconds: 31 }],
    [{ playToken: token, listenedSeconds: -1 }],
    [{ playToken: token, listenedSeconds: "31" }],
    [{ playToken: token }],
  ])("refuses a malformed finish %#", async (body) => {
    await request(app.getHttpServer()).post("/plays/finish").set("Authorization", bearer()).send(body).expect(400);
    expect(plays.finish).not.toHaveBeenCalled();
  });
});
