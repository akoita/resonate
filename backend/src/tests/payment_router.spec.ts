import { PaymentRouterService } from "../modules/agents/payment_router.service";
import { PolicyGuardService } from "../modules/agents/policy_guard.service";

describe("PaymentRouterService", () => {
  it("rejects x402 when the rail is not configured", async () => {
    const service = new PaymentRouterService(new PolicyGuardService());

    // No rail named: x402 is the only one.
    const result = await service.purchase({
      sessionId: "session-1",
      userId: "user-1",
      stemId: "stem-1",
      licenseType: "personal",
      budgetRemainingUsd: 5,
    });

    expect(result).toEqual(
      expect.objectContaining({
        success: false,
        rail: "x402",
        status: "rejected",
        reason: "x402_not_configured",
      }),
    );
  });
});
