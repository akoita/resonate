/**
 * Payee verification — Integration (real Prisma, fake provider) (#2895).
 *
 * Proves: onboarding creates one provider account per person and resumes it;
 * the status is refreshed from the provider when the person comes back; the
 * connected-account webhook refreshes it too; and with the check required,
 * the payout gate blocks an otherwise eligible artist until the provider has
 * verified them.
 *
 * Run: npx jest --runInBand --config jest.integration.config.js \
 *        --testPathPattern='payee_verification'
 */
import { prisma } from "../db/prisma";
import type { StripeConnectGateway } from "../modules/billing/stripe_gateway";
import { PayeeVerificationConfig } from "../modules/payee_verification/payee_verification_config";
import { PayeeVerificationService } from "../modules/payee_verification/payee_verification.service";
import { PayoutEligibilityService } from "../modules/trust/payout-eligibility.service";

const TEST_PREFIX = `payee_verif_${Date.now()}_`;
const userId = `${TEST_PREFIX}user`;
const artistId = `${TEST_PREFIX}artist`;
const releaseId = `${TEST_PREFIX}release`;
const accountId = `acct_${TEST_PREFIX}`;

const verifiedAccount = {
  id: accountId,
  details_submitted: true,
  capabilities: { transfers: "active" },
  requirements: { currently_due: [], past_due: [], disabled_reason: null },
};
const pendingAccount = { id: accountId, details_submitted: false, requirements: { currently_due: ["individual.dob.day"] } };

function fakeGateway() {
  return {
    createAccount: jest.fn(async () => ({ id: accountId })),
    retrieveAccount: jest.fn(async () => pendingAccount as never),
    createOnboardingLink: jest.fn(async () => ({ url: "https://connect.example/onboarding" })),
    constructEvent: jest.fn(),
  } satisfies StripeConnectGateway;
}

const config = new PayeeVerificationConfig({
  STRIPE_SECRET_KEY: "sk_test_payee",
  STRIPE_CONNECT_WEBHOOK_SECRET: "whsec_payee",
  FRONTEND_URL: "https://app.example",
  PAYEE_VERIFICATION_MODE: "required",
});

describe("Payee verification (integration, #2895)", () => {
  const previousMode = process.env.PAYEE_VERIFICATION_MODE;

  beforeAll(async () => {
    await prisma.user.create({ data: { id: userId, email: `${TEST_PREFIX}@test.resonate` } });
    await prisma.artist.create({
      data: { id: artistId, userId, displayName: `${TEST_PREFIX}Artist`, payoutAddress: `0x${"5".repeat(40)}` },
    });
    await prisma.release.create({
      data: {
        id: releaseId,
        artistId,
        title: `${TEST_PREFIX}Release`,
        status: "ready",
        primaryArtist: `${TEST_PREFIX}Artist`,
        rightsRoute: "STANDARD_ESCROW",
      },
    });
    await prisma.curatorReputation.create({
      data: {
        walletAddress: userId.toLowerCase(),
        verifiedHuman: true,
        humanVerificationStatus: "human_verified",
        humanVerifiedAt: new Date(),
      },
    });
  });

  afterAll(async () => {
    process.env.PAYEE_VERIFICATION_MODE = previousMode;
    await prisma.payeeVerification.deleteMany({ where: { userId } }).catch(() => {});
    await prisma.release.deleteMany({ where: { id: releaseId } }).catch(() => {});
    await prisma.artist.deleteMany({ where: { id: artistId } }).catch(() => {});
    await prisma.curatorReputation.deleteMany({ where: { walletAddress: userId.toLowerCase() } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: userId } }).catch(() => {});
    await prisma.$disconnect();
  });

  it("creates one provider account, then resumes it", async () => {
    const gateway = fakeGateway();
    const service = new PayeeVerificationService(config, gateway);

    expect((await service.getForUser(userId)).status).toBe("not_started");
    expect(await service.startOnboarding(userId, "fr")).toEqual({ url: "https://connect.example/onboarding" });
    expect(gateway.createAccount).toHaveBeenCalledWith(
      { country: "FR", metadata: { resonateUserId: userId } },
      `payee-account-${userId}-FR`,
    );
    expect(gateway.createOnboardingLink).toHaveBeenCalledWith({
      account: accountId,
      refreshUrl: "https://app.example/settings?section=get-paid&payee=refresh",
      returnUrl: "https://app.example/settings?section=get-paid&payee=return",
    });

    await service.startOnboarding(userId, "DE");
    expect(gateway.createAccount).toHaveBeenCalledTimes(1);
    const row = await prisma.payeeVerification.findUniqueOrThrow({ where: { userId } });
    expect(row).toMatchObject({ provider: "stripe_connect", providerAccountId: accountId, status: "pending", country: "FR" });
  });

  it("blocks payouts while the identity is not verified, when the check is required", async () => {
    process.env.PAYEE_VERIFICATION_MODE = "required";
    const eligibility = await new PayoutEligibilityService().checkForArtist(artistId);
    expect(eligibility.eligible).toBe(false);
    expect(eligibility.reasons.map((reason) => reason.code)).toEqual(["identity_verification_required"]);
    expect(eligibility.inputs.payeeVerificationState).toBe("not_verified");
  });

  it("leaves the rule out when the check is not required", async () => {
    process.env.PAYEE_VERIFICATION_MODE = "off";
    const eligibility = await new PayoutEligibilityService().checkForArtist(artistId);
    expect(eligibility.eligible).toBe(true);
    expect(eligibility.inputs.payeeVerificationState).toBe("not_required");
  });

  it("refreshes from the provider when the person comes back, and unblocks payouts", async () => {
    const gateway = fakeGateway();
    gateway.retrieveAccount.mockResolvedValue(verifiedAccount as never);
    const view = await new PayeeVerificationService(config, gateway).getForUser(userId);
    expect(view).toMatchObject({ required: true, available: true, status: "verified", country: "FR" });
    expect(view.verifiedAt).not.toBeNull();

    process.env.PAYEE_VERIFICATION_MODE = "required";
    const eligibility = await new PayoutEligibilityService().checkForArtist(artistId);
    expect(eligibility.eligible).toBe(true);
    expect(eligibility.inputs.payeeVerificationState).toBe("verified");
  });

  it("refreshes from the connected-account webhook", async () => {
    const gateway = fakeGateway();
    gateway.constructEvent.mockReturnValue({
      id: "evt_1",
      type: "account.updated",
      livemode: false,
      account: accountId,
      data: { object: { id: accountId } },
    } as never);
    gateway.retrieveAccount.mockResolvedValue({
      id: accountId,
      details_submitted: true,
      capabilities: { transfers: "inactive" },
      requirements: { currently_due: ["individual.verification.document"] },
    } as never);
    const service = new PayeeVerificationService(config, gateway);
    await expect(service.handleWebhook(Buffer.from("{}"), "sig")).resolves.toEqual({ received: true, outcome: "synced" });
    expect((await prisma.payeeVerification.findUniqueOrThrow({ where: { userId } })).status).toBe("needs_more");
  });
});
