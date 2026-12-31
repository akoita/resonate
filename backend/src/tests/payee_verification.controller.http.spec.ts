/**
 * Payee verification HTTP contract (#2895): JWT on the person's routes, the
 * country validated by the DTO, 503 when the provider is not configured, and
 * the webhook refusing an unsigned call. Prisma is never reached: every request
 * here stops before the service reads the database.
 */
import { type INestApplication } from "@nestjs/common";
import request from "supertest";
import {
  PayeeVerificationController,
  PayeeVerificationWebhookController,
} from "../modules/payee_verification/payee_verification.controller";
import { PayeeVerificationConfig } from "../modules/payee_verification/payee_verification_config";
import {
  PayeeVerificationService,
  STRIPE_CONNECT_GATEWAY,
} from "../modules/payee_verification/payee_verification.service";
import { authToken, createControllerTestApp } from "./e2e-helpers";

const bearer = (userId = "user-1") => ({ Authorization: `Bearer ${authToken(userId)}` });

describe("Payee verification (HTTP, #2895)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createControllerTestApp(
      [PayeeVerificationController, PayeeVerificationWebhookController],
      [
        { provide: PayeeVerificationConfig, useValue: new PayeeVerificationConfig({}) },
        { provide: STRIPE_CONNECT_GATEWAY, useValue: null },
        PayeeVerificationService,
      ],
    );
  });
  afterAll(() => app.close());

  it("requires a JWT", async () => {
    await request(app.getHttpServer()).get("/payee-verification/me").expect(401);
    await request(app.getHttpServer()).post("/payee-verification/onboarding").send({ country: "FR" }).expect(401);
  });

  it("validates the country", async () => {
    await request(app.getHttpServer()).post("/payee-verification/onboarding").set(bearer()).send({}).expect(400);
    await request(app.getHttpServer())
      .post("/payee-verification/onboarding")
      .set(bearer())
      .send({ country: "France" })
      .expect(400);
  });

  it("answers 503 when the provider is not configured", async () => {
    const response = await request(app.getHttpServer())
      .post("/payee-verification/onboarding")
      .set(bearer())
      .send({ country: "FR" })
      .expect(503);
    expect(response.body.code).toBe("payee_verification_unavailable");
  });

  it("refuses the webhook when it cannot verify the signature", async () => {
    await request(app.getHttpServer()).post("/payee-verification/stripe/webhook").send("{}").expect(503);
  });
});
