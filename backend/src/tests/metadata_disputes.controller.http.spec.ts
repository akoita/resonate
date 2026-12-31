/**
 * MetadataController dispute actions — HTTP contract. Filing, adding evidence,
 * voting and proving personhood need a session, and act only for the caller's own addresses.
 */
import request from "supertest";
import { type INestApplication } from "@nestjs/common";
import { ContractsService } from "../modules/contracts/contracts.service";
import { CuratorReputationService } from "../modules/contracts/curator-reputation.service";
import { HumanVerificationService } from "../modules/contracts/human-verification.service";
import { IndexerService } from "../modules/contracts/indexer.service";
import { MetadataController } from "../modules/contracts/metadata.controller";
import { NotificationService } from "../modules/notifications/notification.service";
import { RightsRouteReassessmentService } from "../modules/rights/rights-route-reassessment.service";
import { TrustedSourceService } from "../modules/rights/trusted-source.service";
import { EventBus } from "../modules/shared/event_bus";
import { authToken, createControllerTestApp } from "./e2e-helpers";

const SELF = `0x${"a1".repeat(20)}`;
const LINKED = `0x${"b2".repeat(20)}`;
const OTHER = `0x${"c3".repeat(20)}`;

const contracts = {
  getCallerWalletAddresses: jest.fn(async () => new Set([SELF, LINKED])),
  createDispute: jest.fn(async () => ({ id: "d-1" })),
  submitDisputeEvidence: jest.fn(async () => ({ id: "e-1" })),
  castJuryVote: jest.fn(async () => ({ id: "d-1" })),
  getCuratorReputation: jest.fn(async () => ({})),
};

const ACTIONS = [
  { name: "file a dispute", verb: "post", url: "/metadata/disputes", service: contracts.createDispute,
    body: (address: string) => ({ tokenId: "7", reporterAddr: address, evidenceURI: "https://example.test/e", counterStake: "0" }) },
  { name: "add evidence", verb: "post", url: "/metadata/disputes/d-1/evidence", service: contracts.submitDisputeEvidence,
    body: (address: string) => ({ submitter: address, party: "reporter", evidenceURI: "https://example.test/e" }) },
  { name: "vote as a juror", verb: "patch", url: "/metadata/disputes/d-1/jury-vote", service: contracts.castJuryVote,
    body: (address: string) => ({ jurorAddr: address, vote: "creator" }) },
] as const;

describe("MetadataController dispute actions (HTTP)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    jest.spyOn(CuratorReputationService.prototype, "assertCanFileDispute").mockResolvedValue(undefined as never);
    jest.spyOn(CuratorReputationService.prototype, "saveHumanVerificationStatus").mockResolvedValue(undefined as never);
    jest.spyOn(HumanVerificationService.prototype, "verify").mockResolvedValue({ provider: "mock", status: "verified", verified: true });
    app = await createControllerTestApp(MetadataController, [
      { provide: ContractsService, useValue: contracts },
      { provide: IndexerService, useValue: {} },
      { provide: NotificationService, useValue: {} },
      { provide: EventBus, useValue: { publish: jest.fn() } },
      { provide: RightsRouteReassessmentService, useValue: {} },
      { provide: TrustedSourceService, useValue: {} },
    ]);
  });
  afterAll(async () => {
    await app.close();
    jest.restoreAllMocks();
  });
  beforeEach(() => jest.clearAllMocks());

  describe.each(ACTIONS)("$name", ({ verb, url, body, service }) => {
    const send = (address: string, role?: string) => {
      const call = request(app.getHttpServer())[verb](url);
      return (role ? call.set("Authorization", `Bearer ${authToken(SELF, role)}`) : call).send(body(address));
    };

    it("401 without a session", async () => {
      await send(SELF).expect(401);
      expect(service).not.toHaveBeenCalled();
    });

    it.each(["listener", "admin"])("403 for a %s using someone else's address", async (role) => {
      await send(OTHER, role).expect(403);
      expect(service).not.toHaveBeenCalled();
    });

    it("400 for a malformed address", async () => {
      await send("not-an-address", "listener").expect(400);
      expect(service).not.toHaveBeenCalled();
    });

    it.each([SELF, LINKED])("works for the caller's own address %s", async (address) => {
      const response = await send(address, "listener");
      expect(response.status).toBeLessThan(300);
      expect(service).toHaveBeenCalledTimes(1);
    });
  });

  describe("prove personhood", () => {
    const send = (address: string, role?: string) => {
      const call = request(app.getHttpServer()).post(`/metadata/curators/${address}/verification`);
      return (role ? call.set("Authorization", `Bearer ${authToken(SELF, role)}`) : call).send({ provider: "mock", proof: "p" });
    };

    it.each([
      ["without a session", SELF, undefined, 401],
      ["for someone else's address", OTHER, "listener", 403],
      ["for someone else's address, as an admin", OTHER, "admin", 403],
    ])("is refused %s", async (_name, address, role, status) => {
      await send(address, role).expect(status);
      expect(HumanVerificationService.prototype.verify).not.toHaveBeenCalled();
    });

    it("works for the caller's own address", async () => {
      await send(LINKED, "listener").expect(201);
      expect(CuratorReputationService.prototype.saveHumanVerificationStatus).toHaveBeenCalledWith(LINKED, expect.objectContaining({ verified: true }));
    });
  });

  it.each(["1 or more", 0, -1, 1.5, 3_000_000_000])("400 when a dispute's chainId is %p", async (chainId) => {
    await request(app.getHttpServer())
      .post("/metadata/disputes")
      .set("Authorization", `Bearer ${authToken(SELF, "listener")}`)
      .send({ ...ACTIONS[0].body(SELF), chainId })
      .expect(400);
    expect(contracts.createDispute).not.toHaveBeenCalled();
  });
});
