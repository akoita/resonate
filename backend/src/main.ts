import "dotenv/config";
// Tracing first: it registers the tracer provider before any request (see tracing.ts).
import "./tracing";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { join } from "path";
import * as express from "express";
import { AppModule } from "./modules/app.module";
import { RedisIoAdapter } from "./modules/shared/redis.adapter";
import { getCorsAllowedOrigins } from "./config/cors";
import { applyGlobalValidation } from "./config/validation";
import { applyTrustProxy } from "./config/trust_proxy";
import { requestTracingMiddleware } from "./modules/shared/request_tracing";
import { requestObservabilityMiddleware } from "./modules/shared/request_observability.middleware";
import { securityHeadersMiddleware } from "./modules/shared/security_headers.middleware";
import { createAppLogger } from "./modules/shared/structured_nest_logger";
import { assertAnalyticsActorIdSaltConfiguration } from "./modules/analytics/analytics_identity";
import {
  resolveBackendRuntimeMode,
  servesPublicApi,
  shouldRunBackgroundLoop,
} from "./config/runtime_mode";
import { fastForwardStaleIndexerCursor } from "./modules/contracts/indexer_cursor_self_heal";
import { workerHealthOnlyMiddleware } from "./modules/health/worker_health_only.middleware";
import { assertProductionConfiguration } from "./config/production_guards";

/**
 * Boot-time repair: fast-forwards a stale indexer cursor and normalises absolute
 * URIs. It is background work, so an `api` process skips it (#1608): that keeps
 * cold starts short and leaves the indexer cursor to the process that runs it.
 */
async function runStartupSelfHealing() {
  // Self-Healing: Reset indexer if it's vastly out of date (e.g. from an old Sepolia fork/deployment)
  try {
    const { prisma } = require("./db/prisma");
    const chainId = parseInt(process.env.AA_CHAIN_ID || "11155111");
    await fastForwardStaleIndexerCursor(chainId);

    // Self-Healing: Convert any absolute URLs in stem URIs and release artwork to relative paths
    // This ensures the frontend can prepend its own API_BASE for browser access
    const absoluteStemCount = await prisma.$executeRaw`UPDATE "Stem" SET uri = regexp_replace(uri, '^https?://[^/]+', '') WHERE uri ~ '^https?://'`;
    if (absoluteStemCount > 0) {
      console.log(`[Self-Healing] Converted ${absoluteStemCount} stem URIs to relative paths.`);
    }
    const absoluteArtworkCount = await prisma.$executeRaw`UPDATE "Release" SET "artworkUrl" = regexp_replace("artworkUrl", '^https?://[^/]+', '') WHERE "artworkUrl" ~ '^https?://'`;
    if (absoluteArtworkCount > 0) {
      console.log(`[Self-Healing] Converted ${absoluteArtworkCount} release artwork URLs to relative paths.`);
    }
  } catch (e) {
    console.warn(`[Self-Healing] Could not check indexer state:`, e);
  }
}

async function bootstrap() {
  console.log("========================================");
  console.log("🚀 RESONATE BACKEND BOOTING...");
  console.log("========================================");

  // #2660: a production deployment refuses to start on development defaults.
  assertProductionConfiguration();
  assertAnalyticsActorIdSaltConfiguration();

  // #1608: one image, one entrypoint; BACKEND_RUNTIME_MODE picks the role.
  const runtimeMode = resolveBackendRuntimeMode();
  console.log(`[Bootstrap] Runtime mode: ${runtimeMode}`);

  if (
    shouldRunBackgroundLoop("startupSelfHealing", {
      log: (message) => console.log(`[Bootstrap] ${message}`),
    })
  ) {
    await runStartupSelfHealing();
  }

  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    // #2169: the email provider webhook signs the raw request body.
    rawBody: true,
  });
  app.useLogger(createAppLogger());
  applyGlobalValidation(app);
  // Real client addresses behind the load balancer, for per-address limits.
  const proxyHops = applyTrustProxy(app.getHttpAdapter().getInstance());
  console.log(`[Bootstrap] Trusted proxy hops: ${proxyHops ?? "none"}`);

  // Enable cross-instance WebSocket broadcasting via Redis pub/sub
  try {
    const redisIoAdapter = new RedisIoAdapter(app);
    await redisIoAdapter.connectToRedis();
    app.useWebSocketAdapter(redisIoAdapter);
    console.log('[Bootstrap] Redis Socket.IO adapter enabled');
  } catch (err) {
    console.warn('[Bootstrap] Redis Socket.IO adapter failed, falling back to in-memory:', err);
  }

  // First middleware, so every later step and log line joins the request's
  // span. Does nothing unless tracing is on (see tracing.ts).
  app.use(requestTracingMiddleware);

  const allowedOrigins = getCorsAllowedOrigins();
  console.log(`[Bootstrap] CORS allowed origins: ${allowedOrigins.join(", ")}`);

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    // The browser reads the file name of a crate export (#1965) from this header.
    exposedHeaders: ["Content-Disposition"],
  });

  // Browser security headers on every response (see the middleware for why each one).
  const httpServer = app.getHttpAdapter().getInstance();
  httpServer.disable("x-powered-by");
  app.use(securityHeadersMiddleware());
  app.use(requestObservabilityMiddleware());
  if (!servesPublicApi(runtimeMode)) {
    // A worker runs the Nest app only so the in-process event bus joins each
    // indexer to its subscribers; it must not answer the public API. Its HTTP
    // listener exists for the platform's health probe.
    app.use(workerHealthOnlyMiddleware());
  }
  const port = process.env.PORT || 3000;
  await app.listen(port);
  console.log(`🚀 Backend is running on: http://localhost:${port}`);
}

bootstrap();
