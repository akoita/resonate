/**
 * FeeSponsorshipController: HTTP contract of the paymaster provider's webhook.
 *
 * POST /fee-sponsorship/policy/:token
 *   - 404 for a wrong secret, and when the deployment has none
 *   - 200 { proceed } otherwise, and nothing else in the body
 *   - a failure while deciding answers 200 { proceed: false }
 */
import request from "supertest";
import { type INestApplication } from "@nestjs/common";
import { FeeSponsorshipController } from "../modules/fee_sponsorship/fee_sponsorship.controller";
import { FeeSponsorshipService } from "../modules/fee_sponsorship/fee_sponsorship.service";
import { createControllerTestApp } from "./e2e-helpers";

const TOKEN = "s".repeat(40);

describe("FeeSponsorshipController (HTTP)", () => {
  let app: INestApplication;
  const service = {
    tokenMatches: jest.fn((candidate: string) => candidate === TOKEN),
    decide: jest.fn(),
  };

  beforeAll(async () => {
    app = await createControllerTestApp(FeeSponsorshipController, [
      { provide: FeeSponsorshipService, useValue: service },
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    service.decide.mockReset();
    service.tokenMatches.mockClear();
  });

  it("answers 404 for a wrong secret and decides nothing", async () => {
    await request(app.getHttpServer()).post("/fee-sponsorship/policy/wrong").send({ chainId: 1 }).expect(404);
    await request(app.getHttpServer()).post("/fee-sponsorship/policy").send({}).expect(404);
    expect(service.decide).not.toHaveBeenCalled();
  });

  it("answers yes with nothing but the answer", async () => {
    service.decide.mockResolvedValue({ proceed: true, action: "buy", account: "0xabc", usedToday: 3 });
    const body = { projectId: "p", chainId: 84532, userOp: { sender: "0xabc", nonce: "0x1", callData: "0x" } };
    const response = await request(app.getHttpServer()).post(`/fee-sponsorship/policy/${TOKEN}`).send(body).expect(200);
    expect(response.body).toEqual({ proceed: true });
    expect(service.decide).toHaveBeenCalledWith(body);
  });

  it("answers no without saying why", async () => {
    service.decide.mockResolvedValue({ proceed: false, reason: "unknown_account" });
    const response = await request(app.getHttpServer()).post(`/fee-sponsorship/policy/${TOKEN}`).send({}).expect(200);
    expect(response.body).toEqual({ proceed: false });
  });

  it("answers no when deciding fails", async () => {
    service.decide.mockRejectedValue(new Error("database unavailable"));
    const response = await request(app.getHttpServer()).post(`/fee-sponsorship/policy/${TOKEN}`).send({}).expect(200);
    expect(response.body).toEqual({ proceed: false });
  });

  it("needs no sign-in: the provider carries only the secret", async () => {
    service.decide.mockResolvedValue({ proceed: false, reason: "unreadable_request" });
    await request(app.getHttpServer()).post(`/fee-sponsorship/policy/${TOKEN}`).expect(200);
  });
});
