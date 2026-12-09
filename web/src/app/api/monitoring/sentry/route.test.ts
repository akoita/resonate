import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DSN = "https://abc123@o42.ingest.de.sentry.io/4507";

function envelope(dsn: string | undefined) {
  const header = dsn ? { dsn, sent_at: "2026-12-09T00:00:00Z" } : { sent_at: "x" };
  return `${JSON.stringify(header)}\n{"type":"event"}\n{"message":"boom"}`;
}

async function loadRoute() {
  vi.resetModules();
  return import("./route");
}

describe("POST /api/monitoring/sentry", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("is off (404) when the build has no DSN", async () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
    const { POST } = await loadRoute();
    const response = await POST(new Request("http://app/api/monitoring/sentry", { method: "POST", body: envelope(DSN) }));
    expect(response.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards an envelope for the configured project and passes back rate limits", async () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", DSN);
    fetchMock.mockResolvedValue(new Response(null, { status: 429, headers: { "retry-after": "60" } }));
    const { POST } = await loadRoute();
    const response = await POST(new Request("http://app/api/monitoring/sentry", { method: "POST", body: envelope(DSN) }));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("60");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://o42.ingest.de.sentry.io/api/4507/envelope/");
    expect(init.method).toBe("POST");
    // No visitor headers (IP, cookies, user agent) are passed on.
    expect(Object.keys(init.headers)).toEqual(["Content-Type"]);
  });

  it("refuses envelopes for any other project or host", async () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", DSN);
    const { POST } = await loadRoute();
    for (const other of [
      "https://abc123@o42.ingest.de.sentry.io/999",
      "https://abc123@evil.example/4507",
      undefined,
    ]) {
      const response = await POST(new Request("http://app/api/monitoring/sentry", { method: "POST", body: envelope(other) }));
      expect(response.status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses bodies over 1 MiB", async () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", DSN);
    const { POST } = await loadRoute();
    const big = envelope(DSN) + "x".repeat(1024 * 1024);
    const response = await POST(new Request("http://app/api/monitoring/sentry", { method: "POST", body: big }));
    expect(response.status).toBe(413);
  });

  it("answers 502 when Sentry can't be reached", async () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", DSN);
    fetchMock.mockRejectedValue(new Error("network"));
    const { POST } = await loadRoute();
    const response = await POST(new Request("http://app/api/monitoring/sentry", { method: "POST", body: envelope(DSN) }));
    expect(response.status).toBe(502);
  });
});
