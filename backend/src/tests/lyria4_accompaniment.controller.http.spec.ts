import request from "supertest";
import { type INestApplication } from "@nestjs/common";
import { RemixController } from "../modules/remix/remix.controller";
import { RemixService } from "../modules/remix/remix.service";
import { RemixEligibilityService } from "../modules/remix/remix-eligibility.service";
import { RemixProjectService } from "../modules/remix/remix-project.service";
import { RemixWorkerPrewarmService } from "../modules/remix/remix-worker-prewarm.service";
import { RemixApprovalService } from "../modules/remix/remix-approval.service";
import { Lyria4AccompanimentJobService } from "../modules/remix/lyria4-accompaniment-job.service";
import { authToken, createControllerTestApp } from "./e2e-helpers";

describe("RemixController Lyria 4 routes (#2979)", () => {
  let app: INestApplication;
  const token = authToken("user-1");

  const mockLyria4JobService = {
    createQuote: jest.fn().mockResolvedValue({
      quoteId: "l4q_1",
      quotedCostCents: 10,
      quoteSignature: "sig",
    }),
    enqueueJob: jest.fn().mockResolvedValue({
      id: "job-1",
      status: "queued",
      quotedCostCents: 10,
    }),
    getJob: jest.fn().mockResolvedValue({
      id: "job-1",
      status: "completed",
      audioAvailable: true,
    }),
    listJobs: jest.fn().mockResolvedValue([
      {
        id: "job-1",
        status: "completed",
        audioAvailable: true,
        decisionState: "undecided",
        canMixOverSource: true,
      },
    ]),
    setJobDecision: jest.fn().mockResolvedValue({
      id: "job-1",
      status: "completed",
      decisionState: "kept",
    }),
    verifyPreservationBeforeMaster: jest.fn().mockResolvedValue({
      jobId: "job-1",
      sourceOrigin: "simulated_fixture",
      levelMatchGainDb: -1.5,
      fadeSeconds: 0.02,
      report: { intact: true, checkedSamples: 1000, mismatchedSamples: 0 },
    }),
    cancelJob: jest.fn().mockResolvedValue({
      id: "job-1",
      status: "cancelled",
    }),
    reconcileJob: jest.fn().mockResolvedValue({
      id: "job-1",
      status: "failed",
    }),
    getJobAudio: jest.fn().mockResolvedValue({
      buffer: Buffer.from("RIFF-lyria4-wav"),
      mimeType: "audio/wav",
    }),
  };

  beforeAll(async () => {
    app = await createControllerTestApp(RemixController, [
      { provide: RemixService, useValue: {} },
      { provide: RemixEligibilityService, useValue: {} },
      { provide: RemixProjectService, useValue: {} },
      { provide: RemixWorkerPrewarmService, useValue: { prewarm: jest.fn() } },
      { provide: RemixApprovalService, useValue: {} },
      { provide: Lyria4AccompanimentJobService, useValue: mockLyria4JobService },
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => jest.clearAllMocks());

  it("rejects unauthenticated requests with 401 across all Lyria 4 routes", async () => {
    await request(app.getHttpServer())
      .post("/remix/projects/proj-1/lyria4/quote")
      .send({})
      .expect(401);
    await request(app.getHttpServer())
      .post("/remix/projects/proj-1/lyria4/jobs")
      .send({})
      .expect(401);
    await request(app.getHttpServer())
      .get("/remix/projects/proj-1/lyria4/jobs/job-1")
      .expect(401);
    await request(app.getHttpServer())
      .get("/remix/projects/proj-1/lyria4/jobs")
      .expect(401);
    await request(app.getHttpServer())
      .patch("/remix/projects/proj-1/lyria4/jobs/job-1/decision")
      .send({ decision: "kept" })
      .expect(401);
    await request(app.getHttpServer())
      .post("/remix/projects/proj-1/lyria4/jobs/job-1/verify-preservation")
      .send({})
      .expect(401);
    await request(app.getHttpServer())
      .post("/remix/projects/proj-1/lyria4/jobs/job-1/cancel")
      .expect(401);
    await request(app.getHttpServer())
      .post("/remix/projects/proj-1/lyria4/jobs/job-1/reconcile")
      .expect(401);
    await request(app.getHttpServer())
      .get("/remix/projects/proj-1/lyria4/jobs/job-1/audio")
      .expect(401);
  });

  it("validates DTO bodies with 400 on /quote and /jobs", async () => {
    await request(app.getHttpServer())
      .post("/remix/projects/proj-1/lyria4/quote")
      .set("Authorization", `Bearer ${token}`)
      .send({
        inputHash: "not-sha256",
        startBar: 0,
        bars: 32,
        startSeconds: -1,
        durationSeconds: 45,
        accompanimentRole: "",
        prompt: "",
      })
      .expect(400);

    await request(app.getHttpServer())
      .post("/remix/projects/proj-1/lyria4/jobs")
      .set("Authorization", `Bearer ${token}`)
      .send({
        quoteId: "",
        userApprovedQuote: "yes",
      })
      .expect(400);

    expect(mockLyria4JobService.createQuote).not.toHaveBeenCalled();
    expect(mockLyria4JobService.enqueueJob).not.toHaveBeenCalled();
  });

  it("routes quote, enqueue, status, cancel, reconcile, and audio with verified JWT userId", async () => {
    const validHash = "a".repeat(64);
    await request(app.getHttpServer())
      .post("/remix/projects/proj-1/lyria4/quote")
      .set("Authorization", `Bearer ${token}`)
      .send({
        inputHash: validHash,
        startBar: 1,
        bars: 8,
        startSeconds: 0,
        durationSeconds: 16,
        accompanimentRole: "percussion",
        prompt: "light brushed drums",
      })
      .expect(200);
    expect(mockLyria4JobService.createQuote).toHaveBeenCalledWith(
      "user-1",
      "proj-1",
      expect.objectContaining({ inputHash: validHash, bars: 8 }),
    );

    await request(app.getHttpServer())
      .post("/remix/projects/proj-1/lyria4/jobs")
      .set("Authorization", `Bearer ${token}`)
      .send({
        quoteId: "l4q_1",
        quoteSignature: "sig",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        quotedCostCents: 10,
        policyVersion: "2026-12-15.v1",
        grantId: "grant-1",
        userApprovedQuote: true,
        idempotencyKey: "idem-1",
        inputHash: validHash,
        startBar: 1,
        bars: 8,
        startSeconds: 0,
        durationSeconds: 16,
        accompanimentRole: "percussion",
        prompt: "light brushed drums",
      })
      .expect(201);
    expect(mockLyria4JobService.enqueueJob).toHaveBeenCalledWith(
      "user-1",
      "proj-1",
      expect.objectContaining({ quoteId: "l4q_1", userApprovedQuote: true }),
    );

    await request(app.getHttpServer())
      .get("/remix/projects/proj-1/lyria4/jobs/job-1")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(mockLyria4JobService.getJob).toHaveBeenCalledWith(
      "user-1",
      "proj-1",
      "job-1",
    );

    await request(app.getHttpServer())
      .post("/remix/projects/proj-1/lyria4/jobs/job-1/cancel")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(mockLyria4JobService.cancelJob).toHaveBeenCalledWith(
      "user-1",
      "proj-1",
      "job-1",
    );

    await request(app.getHttpServer())
      .post("/remix/projects/proj-1/lyria4/jobs/job-1/reconcile")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(mockLyria4JobService.reconcileJob).toHaveBeenCalledWith(
      "user-1",
      "proj-1",
      "job-1",
    );

    const audioRes = await request(app.getHttpServer())
      .get("/remix/projects/proj-1/lyria4/jobs/job-1/audio")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(mockLyria4JobService.getJobAudio).toHaveBeenCalledWith(
      "user-1",
      "proj-1",
      "job-1",
    );
    expect(audioRes.headers["content-type"]).toContain("audio/wav");
    expect(audioRes.headers["cache-control"]).toBe("private, no-store");

    await request(app.getHttpServer())
      .get("/remix/projects/proj-1/lyria4/jobs")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(mockLyria4JobService.listJobs).toHaveBeenCalledWith(
      "user-1",
      "proj-1",
    );

    await request(app.getHttpServer())
      .patch("/remix/projects/proj-1/lyria4/jobs/job-1/decision")
      .set("Authorization", `Bearer ${token}`)
      .send({ decision: "publish_publicly" })
      .expect(400);
    expect(mockLyria4JobService.setJobDecision).not.toHaveBeenCalled();

    await request(app.getHttpServer())
      .patch("/remix/projects/proj-1/lyria4/jobs/job-1/decision")
      .set("Authorization", `Bearer ${token}`)
      .send({ decision: "kept" })
      .expect(200);
    expect(mockLyria4JobService.setJobDecision).toHaveBeenCalledWith(
      "user-1",
      "proj-1",
      "job-1",
      expect.objectContaining({ decision: "kept" }),
    );

    await request(app.getHttpServer())
      .post("/remix/projects/proj-1/lyria4/jobs/job-1/verify-preservation")
      .set("Authorization", `Bearer ${token}`)
      .send({ fadeSeconds: 0.02 })
      .expect(200);
    expect(
      mockLyria4JobService.verifyPreservationBeforeMaster,
    ).toHaveBeenCalledWith(
      "user-1",
      "proj-1",
      "job-1",
      expect.objectContaining({ fadeSeconds: 0.02 }),
    );
  });
});
