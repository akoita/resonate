/**
 * Jest Setup File — loads Testcontainers env vars
 *
 * Reads connection strings from the temp file written by globalSetup,
 * so the global prisma singleton and all services connect to Testcontainers.
 *
 * Env vars set:
 *   DATABASE_URL       → Postgres container
 *   REDIS_URL          → Redis container
 *   REDIS_HOST/PORT    → Redis container coordinates for BullMQ
 *   ANVIL_RPC_URL      → Anvil (Foundry) container
 *   PUBSUB_EMULATOR_HOST → Pub/Sub emulator container
 *   PUBSUB_PROJECT_ID    → Pub/Sub project ID
 */

import fs from 'fs';
import path from 'path';

const ENV_FILE = path.join(__dirname, '.testcontainers.env.json');

try {
  const env = JSON.parse(fs.readFileSync(ENV_FILE, 'utf-8'));
  for (const [key, value] of Object.entries(env)) {
    if (value) process.env[key] = value as string;
  }
} catch {
  // No env file = no Testcontainers (logic tests only)
}

// Track embeddings (#1452) call Vertex AI when a GCP project is configured.
// Integration suites must never reach a real model, even on a developer
// machine with ambient GCP credentials; suites that exercise embeddings opt in
// explicitly (e.g. `TRACK_EMBEDDING_PROVIDER=hash`).
process.env.TRACK_EMBEDDING_PROVIDER ??= 'disabled';

// Releases from unverified uploaders wait for their audio check before public
// listening (#3011). Suites seed releases without running the fingerprint
// worker, so the wait is off here; `audio_check_hold.integration.spec.ts`
// turns it on.
process.env.PUBLIC_STREAMING_REQUIRES_CHECK ??= 'false';
