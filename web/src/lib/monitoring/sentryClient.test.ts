import { describe, expect, it, vi } from "vitest";

vi.mock("@sentry/browser", () => ({
  init: vi.fn(),
  browserTracingIntegration: () => ({ name: "BrowserTracing" }),
  replayIntegration: (options: unknown) => ({ name: "Replay", options }),
  spotlightBrowserIntegration: () => ({ name: "SpotlightBrowser" }),
}));

import { init } from "@sentry/browser";
import { buildSentryOptions, startSentry } from "./sentryClient";
import { MAX_SENTRY_EVENTS_PER_PAGE, SENTRY_TUNNEL_PATH } from "./sentryPrivacy";

const DSN = "https://abc123@o42.ingest.de.sentry.io/4507";
const win = { location: { origin: "https://app.example" } } as Window;
const names = (options: ReturnType<typeof buildSentryOptions>) =>
  (options.integrations as { name: string }[]).map((integration) => integration.name);

describe("buildSentryOptions", () => {
  it("sends through our tunnel with privacy-first settings", () => {
    const options = buildSentryOptions(win, { dsn: DSN });
    expect(options.dsn).toBe(DSN);
    expect(options.tunnel).toBe(SENTRY_TUNNEL_PATH);
    expect(options.tracePropagationTargets).toEqual([]);
    expect(options.replaysSessionSampleRate).toBe(0);
    expect(options.replaysOnErrorSampleRate).toBe(1);
    expect(options.tracesSampleRate).toBeLessThanOrEqual(0.1);
    expect(options.dataCollection).toMatchObject({ userInfo: false, cookies: false, httpHeaders: false, httpBodies: [] });
    expect(names(options)).toEqual(["BrowserTracing", "Replay"]);
    const replay = (options.integrations as { name: string; options?: Record<string, unknown> }[])[1];
    expect(replay.options).toEqual({ maskAllText: true, maskAllInputs: true, blockAllMedia: true });
  });

  it("local mode has no DSN and talks to the local viewer only", () => {
    const options = buildSentryOptions(win, { spotlightUrl: "http://localhost:8969/stream/s1" });
    expect(options.dsn).toBeUndefined();
    expect(options.tunnel).toBeUndefined();
    expect(names(options)).toContain("SpotlightBrowser");
  });

  it("scrubs streamed spans", () => {
    const options = buildSentryOptions(win, { dsn: DSN });
    const span = options.beforeSendSpan!({
      trace_id: "t",
      span_id: "s",
      name: "GET https://rpc.example/key",
      start_timestamp: 0,
      status: "ok",
      is_segment: false,
      attributes: { "url.full": "https://rpc.example/key?apikey=1" },
    });
    expect(span.attributes).toEqual({ "url.full": "https://rpc.example" });
  });

  it("drops error events past the per-page budget", () => {
    const options = buildSentryOptions(win, { dsn: DSN });
    const send = options.beforeSend!;
    const results = Array.from({ length: MAX_SENTRY_EVENTS_PER_PAGE + 1 }, () =>
      send({ type: undefined, user: { id: "u" } }, {}),
    );
    expect(results.filter(Boolean)).toHaveLength(MAX_SENTRY_EVENTS_PER_PAGE);
    expect((results[0] as { user?: unknown }).user).toBeUndefined();
  });
});

describe("startSentry", () => {
  it("does nothing without a DSN or local mode", () => {
    startSentry(win, {});
    expect(init).not.toHaveBeenCalled();
    startSentry(win, { dsn: DSN });
    expect(init).toHaveBeenCalledTimes(1);
  });
});
