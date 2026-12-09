import { describe, expect, it } from "vitest";
import {
  createPageEventBudget,
  envelopeDsn,
  isSameSentryProject,
  localSpotlightUrl,
  MAX_SENTRY_EVENTS_PER_PAGE,
  parseSentryDsn,
  scrubBreadcrumb,
  scrubEvent,
  scrubSpan,
  scrubUrl,
} from "./sentryPrivacy";

const DSN = "https://abc123@o42.ingest.de.sentry.io/4507";
const OWN = ["https://app.example", "https://api.example"];

describe("parseSentryDsn", () => {
  it("reads key, host, project and the envelope URL", () => {
    expect(parseSentryDsn(DSN)).toEqual({
      publicKey: "abc123",
      host: "o42.ingest.de.sentry.io",
      projectId: "4507",
      envelopeUrl: "https://o42.ingest.de.sentry.io/api/4507/envelope/",
    });
    expect(parseSentryDsn("https://k@o1.ingest.sentry.io/1")?.host).toBe("o1.ingest.sentry.io");
  });

  it("refuses anything that is not a Sentry ingest DSN", () => {
    for (const bad of [
      undefined,
      "",
      "not a url",
      "http://abc@o42.ingest.de.sentry.io/4507",
      "https://o42.ingest.de.sentry.io/4507",
      "https://abc@evil.example/4507",
      "https://abc@ingest.sentry.io.evil.example/4507",
      "https://abc@o42.ingest.de.sentry.io/not-a-number",
      "https://abc:secret@o42.ingest.de.sentry.io/4507",
    ]) {
      expect(parseSentryDsn(bad)).toBeNull();
    }
  });

  it("compares projects on host, id and key", () => {
    const a = parseSentryDsn(DSN)!;
    expect(isSameSentryProject(a, parseSentryDsn(DSN)!)).toBe(true);
    expect(isSameSentryProject(a, parseSentryDsn("https://abc123@o42.ingest.de.sentry.io/9")!)).toBe(false);
    expect(isSameSentryProject(a, parseSentryDsn("https://other@o42.ingest.de.sentry.io/4507")!)).toBe(false);
  });
});

describe("envelopeDsn", () => {
  const encode = (text: string) => new TextEncoder().encode(text);
  it("reads the dsn from the first line only", () => {
    expect(envelopeDsn(encode(`{"dsn":"${DSN}","sent_at":"x"}\n{"type":"event"}\n{}`))).toBe(DSN);
  });
  it("returns null for a missing or broken header", () => {
    expect(envelopeDsn(encode(`{"sent_at":"x"}\n{}`))).toBeNull();
    expect(envelopeDsn(encode("garbage\n{}"))).toBeNull();
  });
});

describe("scrubUrl", () => {
  it("keeps our paths without query strings", () => {
    expect(scrubUrl("https://api.example/catalog/1?token=t#x", OWN)).toBe("https://api.example/catalog/1");
    expect(scrubUrl("/player?track=9", OWN)).toBe("/player");
  });
  it("cuts other sites to their origin, so keys in paths or queries never leave", () => {
    expect(scrubUrl("https://rpc.example/v2/SECRETKEY?apikey=k", OWN)).toBe("https://rpc.example");
    expect(scrubUrl("chrome-extension://abc/script.js", OWN)).toBe("chrome-extension:");
    expect(scrubUrl(undefined, OWN)).toBe("");
  });
});

describe("scrubBreadcrumb", () => {
  it("drops console breadcrumbs", () => {
    expect(scrubBreadcrumb({ category: "console", message: "wallet 0xabc" }, OWN)).toBeNull();
  });
  it("scrubs request and navigation URLs and drops body sizes", () => {
    const crumb = scrubBreadcrumb(
      {
        category: "fetch",
        data: { url: "https://rpc.example/key/abc?x=1", method: "POST", request_body_size: 10, response_body_size: 20 },
      },
      OWN,
    );
    expect(crumb?.data).toEqual({ url: "https://rpc.example", method: "POST" });
    expect(scrubBreadcrumb({ category: "navigation", data: { from: "/a?x=1", to: "/b?y=2" } }, OWN)?.data).toEqual({
      from: "/a",
      to: "/b",
    });
  });
  it("removes attribute values from click selectors", () => {
    expect(scrubBreadcrumb({ category: "ui.click", message: 'button[aria-label="Pay Alice"] > span' }, OWN)?.message).toBe(
      "button > span",
    );
  });
});

describe("scrubEvent", () => {
  it("removes user and request details and query strings in frames", () => {
    const event = scrubEvent(
      {
        user: { id: "u1", ip_address: "1.2.3.4" },
        request: { url: "https://app.example/listening?year=2026", headers: { cookie: "s" }, cookies: { s: "1" } },
        exception: {
          values: [{ stacktrace: { frames: [{ filename: "https://app.example/_next/a.js?v=1", abs_path: "/b.js#x" }] } }],
        },
        breadcrumbs: [{ category: "console", message: "x" }, { category: "navigation", data: { to: "/p?q=1" } }],
        transaction: "/catalog?search=x",
      },
      OWN,
    );
    expect(event.user).toBeUndefined();
    expect(event.request).toEqual({ url: "https://app.example/listening" });
    expect(event.exception?.values?.[0].stacktrace?.frames?.[0]).toEqual({
      filename: "https://app.example/_next/a.js",
      abs_path: "/b.js",
    });
    expect(event.breadcrumbs).toEqual([{ category: "navigation", data: { to: "/p" } }]);
    expect(event.transaction).toBe("/catalog");
  });
});

describe("createPageEventBudget", () => {
  it("allows a few events per page load, then refuses", () => {
    const allow = createPageEventBudget();
    const results = Array.from({ length: MAX_SENTRY_EVENTS_PER_PAGE + 2 }, () => allow());
    expect(results.filter(Boolean)).toHaveLength(MAX_SENTRY_EVENTS_PER_PAGE);
    expect(results.at(-1)).toBe(false);
  });
});

describe("localSpotlightUrl", () => {
  it("accepts the local viewer on this machine only", () => {
    expect(localSpotlightUrl("http://localhost:8969/stream/abc")).toBe("http://localhost:8969/stream/abc");
    expect(localSpotlightUrl("http://127.0.0.1:8969/stream")).toBe("http://127.0.0.1:8969/stream");
    for (const bad of [undefined, "", "nope", "https://localhost:8969/stream", "http://evil.example:8969/stream"]) {
      expect(localSpotlightUrl(bad)).toBeUndefined();
    }
  });
});

describe("scrubSpan", () => {
  it("cuts foreign request URLs to their origin and drops their path and query", () => {
    const span = scrubSpan(
      {
        name: "GET https://rpc.example/v2/SECRETKEY?apikey=k",
        attributes: {
          "url.full": "https://rpc.example/v2/SECRETKEY?apikey=k",
          "url.path": "/v2/SECRETKEY",
          "url.query": "apikey=k",
          "url.domain": "rpc.example",
          "http.request.method": "GET",
        },
      },
      OWN,
    );
    expect(span.name).toBe("GET https://rpc.example");
    expect(span.attributes).toEqual({
      "url.full": "https://rpc.example",
      "url.domain": "rpc.example",
      "http.request.method": "GET",
    });
  });

  it("keeps our own paths without query strings", () => {
    const span = scrubSpan(
      { name: "/listening?year=2026", attributes: { "url.full": "https://api.example/me?token=t", "url.path": "/me?x" } },
      OWN,
    );
    expect(span.name).toBe("/listening");
    expect(span.attributes).toEqual({ "url.full": "https://api.example/me", "url.path": "/me" });
  });
});
