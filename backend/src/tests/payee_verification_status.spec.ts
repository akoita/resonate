/** #2895: provider account → stored payee status, and the deployment config. */
import { deriveStripeConnectStatus } from "../modules/payee_verification/payee_verification_status";
import { PayeeVerificationConfig } from "../modules/payee_verification/payee_verification_config";

describe("deriveStripeConnectStatus (#2895)", () => {
  it("is pending while onboarding has not been submitted", () => {
    expect(deriveStripeConnectStatus({ details_submitted: false, requirements: { currently_due: ["individual.id_number"] } })).toBe("pending");
    expect(deriveStripeConnectStatus({})).toBe("pending");
  });

  it("is verified once submitted, transfers are active and nothing is due", () => {
    expect(
      deriveStripeConnectStatus({
        details_submitted: true,
        capabilities: { transfers: "active" },
        requirements: { currently_due: [], past_due: [], disabled_reason: null },
      }),
    ).toBe("verified");
  });

  it("asks for more when the provider needs more after submission", () => {
    expect(
      deriveStripeConnectStatus({
        details_submitted: true,
        capabilities: { transfers: "inactive" },
        requirements: { currently_due: ["individual.verification.document"] },
      }),
    ).toBe("needs_more");
    expect(
      deriveStripeConnectStatus({
        details_submitted: true,
        capabilities: { transfers: "active" },
        requirements: { past_due: ["external_account"] },
      }),
    ).toBe("needs_more");
  });

  it("is refused when the provider rejected the account", () => {
    expect(
      deriveStripeConnectStatus({ details_submitted: true, requirements: { disabled_reason: "rejected.fraud" } }),
    ).toBe("refused");
  });

  it("is never verified while transfers are not active", () => {
    expect(
      deriveStripeConnectStatus({ details_submitted: true, capabilities: { transfers: "pending" }, requirements: {} }),
    ).toBe("pending");
  });
});

describe("PayeeVerificationConfig (#2895)", () => {
  it("is off by default and unavailable without a key", () => {
    const config = new PayeeVerificationConfig({});
    expect(config.mode).toBe("off");
    expect(config.isAvailable()).toBe(false);
  });

  it("requires the check when asked", () => {
    expect(new PayeeVerificationConfig({ PAYEE_VERIFICATION_MODE: "required" }).mode).toBe("required");
  });

  it("always requires the check with real money, whatever the variable says", () => {
    expect(new PayeeVerificationConfig({ BILLING_LIVE_MODE: "true", PAYEE_VERIFICATION_MODE: "off" }).mode).toBe("required");
  });

  it("refuses a live key outside live mode", () => {
    const config = new PayeeVerificationConfig({ STRIPE_SECRET_KEY: "sk_live_x" });
    expect(config.unavailableReason).toBe("live_key_refused");
  });

  it("returns people to Settings → Get paid", () => {
    const config = new PayeeVerificationConfig({ STRIPE_SECRET_KEY: "sk_test_x", FRONTEND_URL: "https://app.example/" });
    expect(config.isAvailable()).toBe(true);
    expect(config.returnUrl("return")).toBe("https://app.example/settings?section=get-paid&payee=return");
  });

  it("needs a web address in production", () => {
    const config = new PayeeVerificationConfig({ STRIPE_SECRET_KEY: "sk_test_x", NODE_ENV: "production" });
    expect(config.unavailableReason).toBe("no_frontend_url");
  });
});
