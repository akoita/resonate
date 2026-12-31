import { subscribe } from "node:diagnostics_channel";
import type { ClientRequest, IncomingMessage } from "node:http";
import {
  context,
  propagation,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
  type Span,
} from "@opentelemetry/api";
import { isTracingSuppressed } from "@opentelemetry/core";
import type { NextFunction, Request, Response } from "express";

/**
 * Request spans without patching modules (#3015).
 *
 * OpenTelemetry's http, Express and NestJS instrumentations work by wrapping
 * modules as `require()` loads them. An ahead-of-time compiled backend
 * (`bun compile`) resolves every module at build time, so those wrappers never
 * run and record nothing. These spans use only public hooks instead, which
 * work the same on Node, on Bun and in a compiled binary:
 *
 * - incoming requests: an Express middleware (`requestTracingMiddleware`);
 * - outgoing `http`/`https` calls (ethers RPC, node-fetch in Google clients):
 *   Node's `http.client.*` diagnostics channels (`startHttpClientTracing`).
 *   Those channels fire after the request headers are written, so these spans
 *   do not pass a `traceparent` on; the calls still appear in the trace.
 *
 * Outgoing `fetch` calls are traced by `UndiciInstrumentation`, which already
 * listens on diagnostics channels (see `src/tracing.ts`).
 *
 * Only the OpenTelemetry API (and `isTracingSuppressed` from core) is imported
 * here, so this module is safe to load anywhere; nothing is recorded until
 * `markRequestTracingStarted()`.
 */

/** Paths that are polled by probes and would only add noise and cost. */
const UNTRACED_PATH_PREFIXES = ["/health", "/metadata/indexer/status"];

/** Our own telemetry and auth traffic is never traced (it would trace itself). */
const UNTRACED_HOSTS = ["telemetry.googleapis.com", "oauth2.googleapis.com", "metadata.google.internal", "169.254.169.254"];

const TRACER_NAME = "resonate-backend";

let started = false;

export function markRequestTracingStarted(value = true): void {
  started = value;
}

export function isUntracedIncomingPath(url: string | undefined): boolean {
  const path = (url ?? "/").split("?")[0];
  return UNTRACED_PATH_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

export function isUntracedOutgoingHost(host: string | undefined): boolean {
  const name = (host ?? "").split(":")[0].toLowerCase();
  return UNTRACED_HOSTS.includes(name);
}

/** The Express route pattern (`/catalog/releases/:releaseId`), never raw ids. */
function routePattern(req: Request): string | undefined {
  const path: unknown = req.route?.path;
  if (typeof path !== "string") return undefined;
  return `${req.baseUrl ?? ""}${path}` || "/";
}

/**
 * Starts a server span for each traced request and makes it the active span
 * while the request runs, so outgoing calls and log lines join it. The span is
 * named by method and route pattern once the route is known. No headers, query
 * strings or bodies are recorded: they carry tokens and payment proofs.
 */
export function requestTracingMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (!started || isUntracedIncomingPath(req.originalUrl ?? req.url)) {
    next();
    return;
  }
  const method = req.method;
  const parent = propagation.extract(ROOT_CONTEXT, req.headers);
  const span = trace.getTracer(TRACER_NAME).startSpan(
    method,
    {
      kind: SpanKind.SERVER,
      attributes: {
        "http.request.method": method,
        "url.scheme": req.protocol,
      },
    },
    parent,
  );

  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    const route = routePattern(req);
    if (route) {
      span.updateName(`${method} ${route}`);
      span.setAttribute("http.route", route);
    }
    span.setAttribute("http.response.status_code", res.statusCode);
    if (res.statusCode >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
    if (!res.writableFinished) span.setAttribute("http.request.aborted", true);
    span.end();
  };
  res.once("finish", end);
  res.once("close", end);

  context.with(trace.setSpan(parent, span), next);
}

type ClientStart = { request: ClientRequest };
type ClientFinish = { request: ClientRequest; response: IncomingMessage };
type ClientError = { request: ClientRequest; error: Error };

let httpClientTracingStarted = false;

/** Records a client span for each outgoing `http`/`https` request. */
export function startHttpClientTracing(): void {
  if (httpClientTracingStarted) return;
  httpClientTracingStarted = true;
  const spans = new WeakMap<ClientRequest, Span>();

  subscribe("http.client.request.start", (message) => {
    // The span exporter's own uploads run with tracing suppressed: never
    // trace them, or every export would make a span to export.
    if (!started || isTracingSuppressed(context.active())) return;
    const { request } = message as ClientStart;
    const host = request.host || String(request.getHeader("host") ?? "");
    if (isUntracedOutgoingHost(host)) return;
    // Only join an existing trace: a background call alone is not worth a trace.
    if (!trace.getSpan(context.active())) return;
    const method = request.method || "GET";
    spans.set(
      request,
      trace.getTracer(TRACER_NAME).startSpan(method, {
        kind: SpanKind.CLIENT,
        attributes: {
          "http.request.method": method,
          "server.address": host.split(":")[0],
          "url.scheme": request.protocol?.replace(/:$/, "") || "http",
        },
      }),
    );
  });

  subscribe("http.client.response.finish", (message) => {
    const { request, response } = message as ClientFinish;
    const span = spans.get(request);
    if (!span) return;
    spans.delete(request);
    const status = response.statusCode ?? 0;
    span.setAttribute("http.response.status_code", status);
    if (status >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
    span.end();
  });

  subscribe("http.client.request.error", (message) => {
    const { request, error } = message as ClientError;
    const span = spans.get(request);
    if (!span) return;
    spans.delete(request);
    span.setAttribute("error.type", (error as NodeJS.ErrnoException).code ?? error.name);
    span.setStatus({ code: SpanStatusCode.ERROR });
    span.end();
  });
}
