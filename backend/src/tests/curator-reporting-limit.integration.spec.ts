import { randomBytes } from "crypto";
import { prisma } from "../db/prisma";
import { ContractsService } from "../modules/contracts/contracts.service";
import { CuratorReputationService } from "../modules/contracts/curator-reputation.service";
import { EventBus } from "../modules/shared/event_bus";

const TEST_PREFIX = `currlim_${Date.now()}_`;
const address = () => `0x${randomBytes(20).toString("hex")}`;

describe("Curator reporting limit and proof of humanity (integration)", () => {
  const reputation = new CuratorReputationService();
  let contracts: ContractsService;
  const wallets: string[] = [];
  const originalEnv = { ...process.env };

  const newWallet = () => {
    const wallet = address();
    wallets.push(wallet);
    return wallet;
  };
  const file = (reporterAddr: string, accountAddresses?: string[]) =>
    contracts.createDispute(
      { tokenId: `${TEST_PREFIX}token`, reporterAddr, evidenceURI: "ipfs://evidence", counterStake: "0" },
      { accountAddresses },
    );
  const disputesBy = (addresses: string[]) => prisma.dispute.count({ where: { reporterAddr: { in: addresses } } });

  beforeAll(() => {
    contracts = new ContractsService(new EventBus(), {} as any);
  });

  beforeEach(() => {
    process.env.HUMAN_VERIFICATION_REQUIRED_REPORTS = "3";
    process.env.HUMAN_VERIFICATION_PROVIDER = "passport";
  });

  afterAll(async () => {
    process.env = originalEnv;
    await prisma.rightsEvidenceBundle.deleteMany({ where: { submittedByAddress: { in: wallets } } }).catch(() => {});
    await prisma.dispute.deleteMany({ where: { reporterAddr: { in: wallets } } });
    await prisma.curatorReputation.deleteMany({ where: { walletAddress: { in: wallets } } });
  });

  it("lets only the allowed number through when many reports arrive at once", async () => {
    const wallet = newWallet();

    const results = await Promise.allSettled(Array.from({ length: 8 }, () => file(wallet, [wallet])));

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(3);
    for (const result of results.filter((r): r is PromiseRejectedResult => r.status === "rejected")) {
      expect(result.reason?.response?.code).toBe("human_verification_required");
    }
    expect(await disputesBy([wallet])).toBe(3);
  });

  it("counts the reports of every address of the account together", async () => {
    const owner = newWallet();
    const smartAccount = newWallet();
    await file(owner, [owner, smartAccount]);
    await file(smartAccount, [owner, smartAccount]);
    await file(owner, [owner, smartAccount]);

    await expect(file(smartAccount, [owner, smartAccount])).rejects.toMatchObject({
      response: { code: "human_verification_required", reportsFiled: 3 },
    });
    expect(await disputesBy([owner, smartAccount])).toBe(3);
  });

  it("lifts the limit for the account when any of its addresses is verified", async () => {
    const owner = newWallet();
    const smartAccount = newWallet();
    for (let i = 0; i < 3; i++) await file(owner, [owner, smartAccount]);
    await reputation.saveHumanVerificationStatus(smartAccount, {
      provider: "passport",
      status: "verified",
      verified: true,
      score: 25,
      threshold: 20,
    });

    await expect(file(owner, [owner, smartAccount])).resolves.toBeTruthy();
  });

  it("stops counting a mock verification once a real provider is configured, and an expired one", async () => {
    const mocked = newWallet();
    const expired = newWallet();
    await reputation.saveHumanVerificationStatus(mocked, { provider: "mock", status: "verified", verified: true });
    await reputation.saveHumanVerificationStatus(expired, {
      provider: "passport",
      status: "verified",
      verified: true,
      expiresAt: new Date(Date.now() - 1000),
    });

    process.env.HUMAN_VERIFICATION_PROVIDER = "mock";
    expect((await reputation.getProfile(mocked)).humanVerification.verified).toBe(true);

    process.env.HUMAN_VERIFICATION_PROVIDER = "passport";
    const mockedProfile = await reputation.getProfile(mocked);
    expect(mockedProfile.humanVerification).toMatchObject({ verified: false, status: "unverified" });
    const expiredProfile = await reputation.getProfile(expired);
    expect(expiredProfile.humanVerification).toMatchObject({ verified: false, status: "expired" });

    for (let i = 0; i < 3; i++) await file(mocked, [mocked]);
    await expect(file(mocked, [mocked])).rejects.toMatchObject({ response: { code: "human_verification_required" } });
  });

  it("lets one World ID nullifier verify one wallet only", async () => {
    const first = newWallet();
    const second = newWallet();
    const nullifier = `0x${randomBytes(32).toString("hex")}`;
    const proof = { provider: "worldcoin", status: "verified", verified: true, nullifier };

    await reputation.saveHumanVerificationStatus(first, proof);
    // The same wallet can verify again with it.
    await expect(reputation.saveHumanVerificationStatus(first, proof)).resolves.toBeTruthy();
    await expect(
      reputation.saveHumanVerificationStatus(second, { ...proof, nullifier: nullifier.toUpperCase().replace("0X", "0x") }),
    ).rejects.toMatchObject({ response: { code: "human_verification_already_used" } });

    // Verifying another way later does not free the nullifier for another wallet.
    await reputation.saveHumanVerificationStatus(first, { provider: "passport", status: "verified", verified: true });
    await expect(reputation.saveHumanVerificationStatus(second, proof)).rejects.toMatchObject({
      response: { code: "human_verification_already_used" },
    });
    expect((await reputation.getProfile(second)).humanVerification.verified).toBe(false);
  });

  it("refuses the second of two wallets saving one nullifier at the same time", async () => {
    const nullifier = `0x${randomBytes(32).toString("hex")}`;
    const results = await Promise.allSettled(
      [newWallet(), newWallet()].map((wallet) =>
        reputation.saveHumanVerificationStatus(wallet, { provider: "worldcoin", status: "verified", verified: true, nullifier }),
      ),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.curatorReputation.count({ where: { humanVerificationNullifier: nullifier } })).toBe(1);
  });
});
