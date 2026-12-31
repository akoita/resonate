import { context, propagation, SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import { suppressTracing } from "@opentelemetry/core";
import request from "supertest";
import { InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { writeStructuredLog } from "../modules/shared/structured_logging";
import { setTraceLogProject, traceLogFields } from "../modules/shared/trace_log_fields";
import {
  markRequestTracingStarted,
  requestTracingMiddleware,
  startHttpClientTracing,
} from "../modules/shared/request_tracing";
import { isUntracedIncomingPath, isUntracedOutgoingHost, startTracing, tracingConfigFromEnv } from "../tracing";

describe("tracing configuration", () => {
  it("is off unless explicitly enabled", () => {
    expect(tracingConfigFromEnv({}).enabled).toBe(false);
    expect(tracingConfigFromEnv({ OTEL_TRACES_ENABLED: "TRUE" }).enabled).toBe(true);
    expect(startTracing(tracingConfigFromEnv({}))).toBeNull();
  });

  it("refuses to start without a project id", () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(startTracing(tracingConfigFromEnv({ OTEL_TRACES_ENABLED: "true" }))).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("bounds the sample ratio and defaults the endpoint", () => {
    expect(tracingConfigFromEnv({ OTEL_TRACES_SAMPLE_RATIO: "0.25" }).sampleRatio).toBe(0.25);
    expect(tracingConfigFromEnv({ OTEL_TRACES_SAMPLE_RATIO: "7" }).sampleRatio).toBe(0.1);
    expect(tracingConfigFromEnv({}).endpoint).toBe("https://telemetry.googleapis.com");
    expect(tracingConfigFromEnv({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://collector:4318/" }).endpoint).toBe(
      "http://collector:4318",
    );
  });

  it("skips probes and its own telemetry traffic", () => {
    expect(isUntracedIncomingPath("/health")).toBe(true);
    expect(isUntracedIncomingPath("/health?x=1")).toBe(true);
    expect(isUntracedIncomingPath("/healthy-tracks")).toBe(false);
    expect(isUntracedIncomingPath("/catalog")).toBe(false);
    expect(isUntracedOutgoingHost("telemetry.googleapis.com:443")).toBe(true);
    expect(isUntracedOutgoingHost("aiplatform.googleapis.com")).toBe(false);
  });
});

describe("trace log fields", () => {
  const exporter = new InMemorySpanExporter();
  const provider = new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] });

  beforeAll(() => {
    // Registers the async context manager that real tracing uses.
    provider.register();
  });

  afterAll(() => {
    setTraceLogProject(undefined);
    trace.disable();
    context.disable();
  });

  it("adds nothing outside a trace or before tracing starts", () => {
    setTraceLogProject(undefined);
    expect(traceLogFields()).toEqual({});
  });

  it("links log lines to the active span", () => {
    setTraceLogProject("demo-project");
    const info = jest.spyOn(console, "info").mockImplementation(() => undefined);
    const span = provider.getTracer("test").startSpan("request");
    context.with(trace.setSpan(context.active(), span), () => {
      writeStructuredLog({ level: "info", event: "test.event", message: "inside" });
    });
    span.end();
    const payload = JSON.parse(info.mock.calls[0][0] as string);
    expect(payload["logging.googleapis.com/trace"]).toBe(`projects/demo-project/traces/${span.spanContext().traceId}`);
    expect(payload["logging.googleapis.com/spanId"]).toBe(span.spanContext().spanId);
    info.mockRestore();
  });
});

describe("request spans without module patching (#3015)", () => {
  // Real Express app, real HTTP: the same hooks a compiled (AOT) binary uses.
  const express = require("express") as typeof import("express");
  const http = require("node:http") as typeof import("node:http");
  const exporter = new InMemorySpanExporter();
  const provider = new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] });
  let upstream: import("node:http").Server;
  let upstreamPort = 0;

  beforeAll(async () => {
    provider.register();
    markRequestTracingStarted(true);
    startHttpClientTracing();
    upstream = http.createServer((_req, res) => res.end("ok"));
    await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    upstreamPort = (upstream.address() as import("node:net").AddressInfo).port;
  });

  afterAll(async () => {
    markRequestTracingStarted(false);
    await new Promise((resolve) => upstream.close(resolve));
    trace.disable();
    context.disable();
    propagation.disable();
  });

  beforeEach(() => exporter.reset());

  function app() {
    const a = express();
    a.use(requestTracingMiddleware);
    a.get("/health", (_req, res) => res.send("ok"));
    a.get("/items/:id", async (_req, res) => {
      // An outgoing http call made while handling the request.
      await new Promise<void>((resolve, reject) =>
        http.get(`http://127.0.0.1:${upstreamPort}/`, (r) => r.resume().on("end", resolve)).on("error", reject),
      );
      res.status(201).send("made");
    });
    a.get("/boom", (_req, res) => res.status(503).send("down"));
    return a;
  }

  it("names the server span by route pattern and joins outgoing calls to it", async () => {
    await request(app()).get("/items/secret-id-123?token=abc").expect(201);
    const spans = exporter.getFinishedSpans();
    const server = spans.find((span) => span.kind === SpanKind.SERVER)!;
    const client = spans.find((span) => span.kind === SpanKind.CLIENT)!;
    expect(server.name).toBe("GET /items/:id");
    expect(server.attributes["http.route"]).toBe("/items/:id");
    expect(server.attributes["http.response.status_code"]).toBe(201);
    // No raw ids, query strings or headers anywhere on the span.
    expect(JSON.stringify(server.attributes)).not.toMatch(/secret-id-123|token|abc/);
    expect(client.spanContext().traceId).toBe(server.spanContext().traceId);
    expect(client.parentSpanContext?.spanId).toBe(server.spanContext().spanId);
    expect(client.attributes["server.address"]).toBe("127.0.0.1");
  });

  it("continues the caller's trace from a traceparent header", async () => {
    const traceId = "0af7651916cd43dd8448eb211c80319c";
    await request(app()).get("/items/1").set("traceparent", `00-${traceId}-b7ad6b7169203331-01`).expect(201);
    const server = exporter.getFinishedSpans().find((span) => span.kind === SpanKind.SERVER)!;
    expect(server.spanContext().traceId).toBe(traceId);
    expect(server.parentSpanContext?.spanId).toBe("b7ad6b7169203331");
  });

  it("marks server errors and never traces probes", async () => {
    await request(app()).get("/boom").expect(503);
    await request(app()).get("/health").expect(200);
    const spans = exporter.getFinishedSpans();
    expect(spans.map((span) => span.name)).toEqual(["GET /boom"]);
    expect(spans[0].status.code).toBe(SpanStatusCode.ERROR);
  });

  it("never traces calls made with tracing suppressed (the exporter's own uploads)", async () => {
    const outer = provider.getTracer("test").startSpan("outer");
    await context.with(suppressTracing(trace.setSpan(context.active(), outer)), () =>
      new Promise<void>((resolve, reject) =>
        http.get(`http://127.0.0.1:${upstreamPort}/`, (r) => r.resume().on("end", resolve)).on("error", reject),
      ),
    );
    outer.end();
    expect(exporter.getFinishedSpans().filter((span) => span.kind === SpanKind.CLIENT)).toEqual([]);
  });

  it("records nothing until tracing is started", async () => {
    markRequestTracingStarted(false);
    await request(app()).get("/items/1").expect(201);
    markRequestTracingStarted(true);
    expect(exporter.getFinishedSpans()).toEqual([]);
  });
});
