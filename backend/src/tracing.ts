/**
 * Distributed tracing with OpenTelemetry, exported to Google Cloud Trace.
 *
 * What it gives: for a sampled request, a timeline ("trace") of where the
 * time went: the incoming HTTP request, the Nest handler, and every outgoing
 * HTTP call it made (Vertex, bundler, RPC, storage). Logs written during the
 * request carry the same trace id, so Cloud Logging can show "all logs for
 * this request" and Cloud Trace can jump to them.
 *
 * Why OpenTelemetry: it is the vendor-neutral standard. The same code can
 * export to Cloud Trace today and to Grafana, Jaeger or Honeycomb later by
 * changing the endpoint, not the instrumentation.
 *
 * How it exports: OTLP over HTTP/protobuf straight to Google's Telemetry API
 * (`telemetry.googleapis.com`), authenticated with the service account's
 * Application Default Credentials. No collector sidecar is needed.
 *
 * Cost: Cloud Trace includes 2.5 million spans a month for free. Traces are
 * sampled (`OTEL_TRACES_SAMPLE_RATIO`, default 10% of new requests) and
 * health checks are never traced, so staging stays far below that.
 *
 * Off unless `OTEL_TRACES_ENABLED=true`, so local runs and tests export
 * nothing.
 *
 * How spans are made (#3015): nothing here patches modules as they load, so
 * tracing works the same on Node, on Bun and in an ahead-of-time compiled
 * binary, where load-time patching records nothing. Incoming requests get a
 * span from `requestTracingMiddleware`, outgoing `http` calls from Node's
 * diagnostics channels (both in `modules/shared/request_tracing.ts`), and
 * outgoing `fetch` calls from `UndiciInstrumentation`, which also listens on
 * diagnostics channels. Import this first in `main.ts` all the same, so the
 * provider is registered before any request or outgoing call.
 */
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import { UndiciInstrumentation } from "@opentelemetry/instrumentation-undici";
import { gcpDetector } from "@opentelemetry/resource-detector-gcp";
import { detectResources, resourceFromAttributes } from "@opentelemetry/resources";
import {
  BatchSpanProcessor,
  ParentBasedSampler,
  TraceIdRatioBasedSampler,
} from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { GoogleAuth } from "google-auth-library";
import { setTraceLogProject } from "./modules/shared/trace_log_fields";
import {
  isUntracedIncomingPath,
  isUntracedOutgoingHost,
  markRequestTracingStarted,
  startHttpClientTracing,
} from "./modules/shared/request_tracing";

export { isUntracedIncomingPath, isUntracedOutgoingHost };

const DEFAULT_ENDPOINT = "https://telemetry.googleapis.com";
const DEFAULT_SAMPLE_RATIO = 0.1;
const DEFAULT_SERVICE_NAME = "resonate-backend";

export type TracingConfig = {
  enabled: boolean;
  endpoint: string;
  sampleRatio: number;
  serviceName: string;
  serviceVersion: string;
  projectId?: string;
};

export function tracingConfigFromEnv(env: NodeJS.ProcessEnv = process.env): TracingConfig {
  const ratio = Number(env.OTEL_TRACES_SAMPLE_RATIO);
  return {
    enabled: env.OTEL_TRACES_ENABLED?.trim().toLowerCase() === "true",
    endpoint: (env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT || env.OTEL_EXPORTER_OTLP_ENDPOINT || DEFAULT_ENDPOINT).replace(/\/+$/, ""),
    sampleRatio: Number.isFinite(ratio) && ratio >= 0 && ratio <= 1 ? ratio : DEFAULT_SAMPLE_RATIO,
    serviceName: env.OTEL_SERVICE_NAME?.trim() || DEFAULT_SERVICE_NAME,
    serviceVersion: env.APP_VERSION?.trim() || "unknown",
    projectId: env.GCP_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT || undefined,
  };
}

function isGoogleEndpoint(endpoint: string): boolean {
  try {
    return new URL(endpoint).hostname.endsWith(".googleapis.com");
  } catch {
    return false;
  }
}

export function startTracing(config: TracingConfig = tracingConfigFromEnv()): NodeTracerProvider | null {
  if (!config.enabled) return null;
  if (!config.projectId) {
    console.warn("[Tracing] OTEL_TRACES_ENABLED is set but GCP_PROJECT_ID is not; tracing stays off.");
    return null;
  }

  // Google's endpoint needs the service account's token; a local collector
  // (for example Jaeger at http://localhost:4318 while learning) does not.
  const auth = isGoogleEndpoint(config.endpoint)
    ? new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] })
    : null;
  const exporter = new OTLPTraceExporter({
    url: `${config.endpoint}/v1/traces`,
    ...(auth ? { headers: async () => ({ Authorization: `Bearer ${await auth.getAccessToken()}` }) } : {}),
  });

  const resource = resourceFromAttributes({
    "service.name": config.serviceName,
    "service.version": config.serviceVersion,
    // Required by the Telemetry API to route spans to the right project.
    "gcp.project_id": config.projectId,
  }).merge(detectResources({ detectors: [gcpDetector] }));

  const provider = new NodeTracerProvider({
    resource,
    // Keep a request's whole trace together: follow the caller's decision
    // when there is one, otherwise sample this share of new traces.
    sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(config.sampleRatio) }),
    spanProcessors: [new BatchSpanProcessor(exporter)],
  });
  provider.register();

  // Node's built-in fetch (used by the AI and RPC clients) runs on undici,
  // which reports each request on diagnostics channels; Bun's fetch does too.
  const undici = new UndiciInstrumentation({
    ignoreRequestHook: (request) => isUntracedOutgoingHost(new URL(request.origin).host),
  });
  undici.setTracerProvider(provider);
  undici.enable();
  startHttpClientTracing();
  markRequestTracingStarted();

  setTraceLogProject(config.projectId);

  // Flush buffered spans when Cloud Run stops the instance.
  process.once("SIGTERM", () => {
    void provider.shutdown().catch(() => undefined);
  });

  console.log(
    `[Tracing] OpenTelemetry tracing on: ${Math.round(config.sampleRatio * 100)}% of new requests to ${config.endpoint}`,
  );
  return provider;
}

startTracing();
