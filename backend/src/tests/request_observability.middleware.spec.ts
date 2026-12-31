import { EventEmitter } from "events";
import { requestObservabilityMiddleware, requestPath } from "../modules/shared/request_observability.middleware";
import { normalizeRequestId, redactForLog, writeStructuredLog } from "../modules/shared/structured_logging";

describe("request observability middleware", () => {
  it("propagates inbound request IDs and logs completion metadata without sensitive headers", () => {
    const info = jest.spyOn(console, "info").mockImplementation(() => undefined);
    const res = new EventEmitter() as any;
    res.statusCode = 200;
    res.setHeader = jest.fn();
    const req = {
      method: "GET",
      path: "/api/stems/stem-1/x402",
      url: "/api/stems/stem-1/x402?download=1",
      headers: {
        "x-request-id": "req-test",
        authorization: "Bearer secret",
        "payment-signature": "proof-secret",
      },
    } as any;
    const next = jest.fn();

    requestObservabilityMiddleware()(req, res, next);
    res.emit("finish");

    expect(next).toHaveBeenCalled();
    expect(req.requestId).toBe("req-test");
    expect(res.setHeader).toHaveBeenCalledWith("x-request-id", "req-test");

    const payload = JSON.parse(info.mock.calls[0][0]);
    expect(payload).toEqual(
      expect.objectContaining({
        event: "http.request.completed",
        requestId: "req-test",
        method: "GET",
        path: "/api/stems/stem-1/x402",
        statusCode: 200,
        hasAuth: true,
        severity: "INFO",
        paymentHeaderType: "payment-signature",
      }),
    );
    expect(JSON.stringify(payload)).not.toContain("proof-secret");
    expect(JSON.stringify(payload)).not.toContain("Bearer secret");

    info.mockRestore();
  });

  it("never logs the SNS bounce route's path token (#2177)", () => {
    const token = "k".repeat(48);
    expect(requestPath({ path: `/email/webhook/sns/${token}`, url: `/email/webhook/sns/${token}` })).toBe(
      "/email/webhook/sns/:token",
    );
    expect(requestPath({ path: "", url: `/email/webhook/sns/${token}?x=1` })).toBe("/email/webhook/sns/:token");
    expect(requestPath({ path: `/Email/Webhook/SNS/${token}`, url: "" })).toBe("/Email/Webhook/SNS/:token");
    expect(requestPath({ path: "/email/webhook", url: "/email/webhook" })).toBe("/email/webhook");
  });

  it("never logs the fee sponsoring webhook's secret", () => {
    const token = "s".repeat(48);
    expect(requestPath({ path: `/fee-sponsorship/policy/${token}`, url: "" })).toBe("/fee-sponsorship/policy/:token");
    expect(requestPath({ path: "", url: `/fee-sponsorship/policy/${token}?x=1` })).toBe(
      "/fee-sponsorship/policy/:token",
    );
    expect(requestPath({ path: `/Fee-Sponsorship/Policy/${token}`, url: "" })).toBe("/Fee-Sponsorship/Policy/:token");
  });

  it("generates a request ID when the inbound value is missing or unusable", () => {
    expect(normalizeRequestId(undefined)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(normalizeRequestId(" ".repeat(4))).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it("redacts sensitive fields from structured log payloads", () => {
    expect(
      redactForLog({
        authorization: "Bearer secret",
        paymentSignature: "proof",
        nested: { apiKey: "secret", stemId: "stem-1" },
      }),
    ).toEqual({
      authorization: "[redacted]",
      paymentSignature: "[redacted]",
      nested: { apiKey: "[redacted]", stemId: "stem-1" },
    });
  });

  it("writes JSON structured logs with service and timestamp defaults", () => {
    const lines: string[] = [];

    writeStructuredLog(
      {
        level: "info",
        event: "test.event",
        message: "test message",
        privateKey: "secret",
      },
      (line) => lines.push(line),
    );

    const payload = JSON.parse(lines[0]);
    expect(payload.service).toBe("resonate-backend");
    expect(payload.timestamp).toEqual(expect.any(String));
    expect(payload.privateKey).toBe("[redacted]");
    expect(payload.severity).toBe("INFO");
  });
});

