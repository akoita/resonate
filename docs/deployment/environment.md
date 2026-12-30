# Resonate Environment Variables

Application environment variables live here when they affect app code, local
runtime behavior, or contract-adjacent tooling. Infrastructure-only variables
belong in `resonate-iac`. A non-secret build-time variable consumed by an
application build belongs in the application's protected GitHub Actions
environment; IaC may deploy the resulting immutable image without requiring a
separate source change.

When adding a new environment variable:

1. Document it in the table below.
2. Add it to the relevant application build/deploy workflow or service
   configuration. Add a corresponding `resonate-iac` change only when IaC
   itself owns or consumes the variable.
3. Keep secrets in secret managers or GitHub environment secrets, never in
   source.

## Core App Variables

| Variable | Scope | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Backend, Prisma CLI | Postgres connection URL (local default `postgresql://resonate:resonate@localhost:5432/resonate`). Since Prisma 7 (#413) the backend connects through the `pg` driver, and `backend/src/db/prisma_client.ts` translates the URL parameters Prisma's engine used to read: `connection_limit` sets the pool size, `connect_timeout` (seconds, default 5) the connection timeout, `schema` the schema. TLS is used only when the URL asks for it: `sslmode=require` (or `prefer` / `no-verify`) encrypts without checking the server certificate, `verify-ca` / `verify-full` check it, and no `sslmode` means no TLS. The Prisma CLI reads it through `backend/prisma.config.ts`, which loads `backend/.env`. |
| `SHADOW_DATABASE_URL` | Prisma CLI, development only | Optional shadow database for `prisma migrate dev` / `migrate diff` (#413). Unset, Prisma creates and drops a temporary one, which needs `CREATEDB` rights. |
| `NEXT_PUBLIC_API_URL` | Frontend | Defaults to `http://localhost:3001` in local app workflows. This is the only browser API base URL: `NEXT_PUBLIC_BACKEND_URL` is not a Resonate variable (removed from code in #1145 after it silently broke browser metadata fetches on deployed environments) |
| `NEXT_PUBLIC_X402_RPC_URL` | Frontend | Optional browser RPC URL for x402 wallet network switching when using a non-default x402 chain |
| `NEXT_PUBLIC_SITE_URL` | Frontend | Absolute public origin of the web app (e.g. `https://app.resonate.example`). Sets the canonical origin and Next `metadataBase` so canonical links and relative Open Graph / Twitter image URLs — including the per-moment share OG card at `/moments/[momentId]/opengraph-image` — resolve correctly for crawlers and shared links. Defaults to `http://localhost:3001`. See [SEO Metadata Management](../features/seo_metadata.md). |
| `NEXT_PUBLIC_SEARCH_INDEXING` | Frontend build-time | Optional, non-secret GitHub Actions environment variable. Only the exact value `true` lets search engines index public pages; anything else (including unset) makes public pages `noindex, follow, noimageindex` so staging and preview data stay out of search results. Set it only on the environment meant to appear in Google and Bing. See [SEO Metadata Management](../features/seo_metadata.md#search-indexing-per-deployment). |
| `NEXT_PUBLIC_SERVICE_WORKER` | Frontend build-time | Optional, non-secret GitHub Actions environment variable (kill switch). Unset (the default) registers the offline-page service worker in production builds. The exact value `off` (case-insensitive) skips registration and unregisters a worker that an earlier build installed. See [Installable Web App](../features/installable_web_app.md). |
| `NEXT_PUBLIC_SHOWCASE_URL` | Frontend build-time | Optional, non-secret GitHub Actions variable: an `https://` address of the public showcase (marketing) site. Shared Resonance pages link to it in their "shared from Resonate" line, and the global footer shows "About Resonate" (the site) and "What's new" (its `/features/` page). Unset, or not an `http(s)` address, the Resonance line links to the app's Home and the footer leaves both links out. See [Resonance](../features/resonance.md). |
| `PUNCHLINE_SOURCE_LAYERS` | Backend | Optional comma-separated allowlist of Punchline/Golden Moment source layers (#1476): `vocals`, `drums`, `bass`, `guitar`, `piano`, `other`, `full` (the full mix). Unset means all of them; unknown names are dropped and a list that keeps nothing falls back to `vocals`. See [Punchline Drops](../features/punchline_drops_mvp.md). |
| `PUNCHLINE_FULL_MIX_CLIP_MAX_MS` | Backend | Optional maximum length (ms) of a full-mix moment (#1476). Defaults to `10000`; never above `PUNCHLINE_CLIP_MAX_MS` (default `15000`) and ignored if at or below `PUNCHLINE_CLIP_MIN_MS`. |
| `PUBLISH_DEPOSIT_MODE` | Backend | Optional (#2659). `none` makes every trust tier publish with no Content Protection deposit: the stake requirement reads zero and the upload page attests without staking. Anything else, or unset, keeps the deposit (`required`). Existing stakes are untouched. See [Publishing Without a Deposit, With Upload Limits](../features/publish_deposit_and_upload_limits.md). |
| `UPLOAD_LIMIT_RELEASES_PER_DAY` / `UPLOAD_LIMIT_TRACKS_PER_DAY` | Backend | Optional (#2659). Releases (default `5`) and tracks (default `50`) an account that is not yet verified may upload in a rolling 24 hours. `unlimited`, `off` or `0` turns a limit off; an unreadable value keeps the default. Verified artists and accounts an admin lifted are not limited. |
| `PUBLIC_STREAMING_REQUIRES_CHECK` | Backend | Optional (#3011). Default on: a release from an uploader who is not verified (no platform trust, no trusted source) stays out of public listening (`QUARANTINED_REVIEW` with the `AWAITING_AUDIO_CHECK` flag) until every track's audio check passed, then follows the limited route; a reviewer's route decision also ends the wait. `false` or `off` publishes such releases on the limited route at once (local development). |
| `FINGERPRINT_REQUIRED` | Demucs worker | Optional (#3010). Default `true`: when the audio fingerprint cannot be made, or the backend cannot record it, the job fails instead of separating and publishing unchecked audio. `false` keeps the old behaviour for local development without `fpcalc`. |
| `COMPOSITION_CLEARANCE_MODE` | Backend | Optional (#3009). `required` refuses new sales of reuse rights (stem pricing, marketplace mint authorization, assistant stem purchases) unless the track's composition details say everyone who owns the song agrees to reuse and it is neither a cover nor contains samples; a published remix is checked through its sources. Default off. Always required when `BILLING_LIVE_MODE=true`. |
| `PLAY_COUNT_DAILY_REPEAT_CAP` | Backend | Optional (#3012). Counted plays per listener and track in a rolling 24 hours (default `10`); further plays are recorded as not counted (`repeat_cap`). A positive whole number; anything else keeps the default. |
| `UPLOAD_LIMIT_RELEASES_TOTAL` / `UPLOAD_LIMIT_TRACKS_TOTAL` | Backend | Optional (#2659). Releases (default `50`) and tracks (default `500`) in total for an account that is not yet verified. Same values as the daily limits. |
| `REGISTRATION_MODE` | Backend | Optional (#2662). `invite` makes a new account need a valid invitation code; signing in to an existing account is unaffected. Anything else, or unset, keeps registration open (`open`). See [Invitation-Only Sign-Up](../features/invitation_only_signup.md). |
| `FOUNDING_ARTIST_CAP` | Backend | Optional (#2662). The number of founding-artist invitations that can be redeemed. Unset, `0` or not a whole number means no cap. When it is reached, artist codes are refused with a plain message and the waiting list is offered. |
| `FOUNDING_ARTIST_LISTENER_INVITES` | Backend | Optional (#2662). Listener codes each founding artist can create from Settings. Default `3`; `0` turns the allowance off. |
| `PARTICIPATION_AGREEMENT_FILE` / `PARTICIPATION_AGREEMENT_VERSION` | Backend | Optional (#2666). The Markdown file holding the artist participation agreement and its version (up to 64 characters). Until both are set and the file is readable, a marked placeholder is served; production (a production-tier `RESONATE_ENVIRONMENT_ID`, or `NODE_ENV=production` with no identity) then refuses acceptances, which keeps artist uploads closed. Staging and dev accept it. Publishing a new version asks every artist to accept again. See [Artist Participation Agreement](../features/artist_participation_agreement.md). |
| `PARTICIPATION_AGREEMENT_REQUIRED` | Backend | Optional (#2666). Uploads need the current agreement accepted; `false` turns the gate off. Unset means on (off only under `NODE_ENV=test`). |
| `TRUST_PROXY_HOPS` | Backend | Optional. The number of proxies in front of the backend that append to `X-Forwarded-For`; Express trusts exactly that many, so per-address rate limits see the real client. Unset or `0` trusts none, which behind a load balancer makes every client share the balancer's address. Never set it higher than the real chain: a client could then choose its own address with a header. A value that is not a whole number from `0` to `10` stops start-up. |
| `RATE_LIMIT_STORE` | Backend | Optional. `redis` keeps rate-limit counts in the platform Redis (`REDIS_HOST` / `REDIS_PORT`), so a limit holds across every backend instance; `memory` counts per process. Unset means `redis` when `REDIS_HOST` is set, `memory` otherwise. If Redis stops answering, the backend counts per instance and logs one warning until it returns, rather than refusing requests. Per-user limits count the signed-in person (the bearer token is verified before the limit is checked), not their address. |
| `STATE_REPLICATION_IN_TESTS` | Backend tests only | Never set in a deployment. Open players, play commands and the assistant chat queue are shared between backend instances over the platform Redis (`REDIS_HOST` / `REDIS_PORT`, #2952) with no setting of their own; under `NODE_ENV=test` that sharing is off so parallel suites stay apart, and `true` turns it on for the suite that tests it. |
| `OTEL_TRACES_ENABLED` | Backend | Optional. `true` turns on OpenTelemetry request tracing (`backend/src/tracing.ts`); anything else, or unset, keeps it off. Needs `GCP_PROJECT_ID`. Spans go to Google Cloud Trace through the Telemetry API with the service account's credentials, and log lines written during a traced request carry its trace id. See [Request tracing](../operations/request_tracing.md). |
| `OTEL_TRACES_SAMPLE_RATIO` | Backend | Optional share of new requests that start a trace, `0` to `1`. Default `0.1`. A request that arrives with a sampled `traceparent` header is always traced so traces stay whole. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` / `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | Backend | Optional OTLP/HTTP endpoint. Default `https://telemetry.googleapis.com` (authenticated with Google credentials). Any other endpoint, such as a local Jaeger at `http://localhost:4318`, is used without authentication. |
| `NEXT_PUBLIC_SENTRY_DSN` | Frontend build-time | Optional, non-secret GitHub Actions variable (the DSN ends up in the browser bundle). Set, it turns on the Sentry browser trial: errors with readable stacks, replay on error, release health and a small Web Vitals sample, sent through the app's own `/api/monitoring/sentry` tunnel. The build also writes source maps, which are uploaded at release time and deleted before the image is built. Only Sentry ingest DSNs (`https://<key>@<org>.ingest[.<region>].sentry.io/<id>`) are accepted. Unset (the default), no Sentry code is downloaded. See [Sentry browser trial](../operations/sentry_browser_trial.md). |
| `NEXT_PUBLIC_SENTRY_SPOTLIGHT` | Frontend, development only | Set for you by `npx sentry@latest local run -- npm run dev`: the URL of Sentry's local viewer. The browser then sends the same data there, with no DSN or account. Only `http://localhost` (or `127.0.0.1`) URLs are used, and production builds ignore it. |
| `SENTRY_AUTH_TOKEN` / `SENTRY_ORG` / `SENTRY_WEB_PROJECT` / `SENTRY_URL` | Release Deployment (`publish-deployable-images.yml`) | Optional. The token is a GitHub environment **secret** (a Sentry organization token with source map upload rights); org, project slug and an optional API URL are environment variables. With all three, the frontend image step uploads the browser source maps to Sentry. Without them the step is skipped. |
| `IMAGE_OPTIMIZER_MINIMUM_CACHE_TTL` | Frontend build-time | Non-secret GitHub Actions environment variable in `akoita/resonate`, consumed while building the frontend. Optional Next image optimizer cache TTL in seconds; defaults to `0` and clamps to `0..86400`. Release covers and Shows campaign visuals use server-owned revision path segments, so a successful replacement produces a new optimizer key without waiting for expiry; legacy unversioned paths remain readable and resolve the current image. The post-fix [#1666 staging trial](../issue-1666-staging-validation-plan.md) passed the TTL `0` image budget, but the staging-only TTL `300` candidate produced zero warm optimizer hits and did not improve warm reuse, so it was rejected. The staging Actions variable was deleted and staging remains at the default/rollback value `0`; no production value is configured. Terraform in `resonate-iac` deploys the immutable image and did not require a separate source issue, PR, or change. |
| `IMAGE_OPTIMIZER_SHARP_CONCURRENCY` | Frontend build-time | Optional Sharp image optimizer concurrency per process. Defaults to `1` and clamps to `1..4`; this is a per-process memory/CPU bound. |
| `NEXT_PUBLIC_CHAIN_ID` | Frontend | `31337` for local Anvil, `11155111` for Sepolia fork mode, `84532` for Base Sepolia staging |
| `NEXT_PUBLIC_RPC_URL` | Frontend | Optional RPC override. Use for local/fork AA flows; deployed builds otherwise fall back to the chain default RPC. |
| `NEXT_PUBLIC_EXPLORER_URL` | Frontend | Optional HTTP(S) block explorer root for the exact chain in `NEXT_PUBLIC_CHAIN_ID` (for example, `https://base-sepolia.blockscout.com` for Base Sepolia). The override applies only when a link's requested chain matches that safely parsed chain ID; other known chains keep their viem explorer metadata, and an invalid URL falls back to that metadata. Shows contract links to Blockscout open the contract tab. Leave unset for local Anvil. |
| `NEXT_PUBLIC_SHOWS_EXPLORER_BASE_URL` | Frontend | Optional legacy fallback for Shows campaign contract links when a campaign has an unknown or missing chain ID. Known chains use the matching `NEXT_PUBLIC_EXPLORER_URL` override or their authoritative viem metadata, and local chains have no explorer link. Accepts either an explorer root or a base ending in `/address`. Seeded offline samples do not expose a live escrow link. |
| `NEXT_PUBLIC_AA_BUNDLER` | Frontend | Optional public bundler override; when unset the browser falls back to `/api/bundler` unless a public Pimlico key is provided |
| `NEXT_PUBLIC_AA_ENTRY_POINT` | Frontend | EntryPoint address for repository-owned local/custom AA deployments. The supported boundary is EntryPoint v0.7. |
| `NEXT_PUBLIC_AA_FACTORY` | Frontend | Kernel factory deployed on the selected local/custom chain. Generated local config passes this factory directly instead of assuming the public ZeroDev MetaFactory exists. |
| `NEXT_PUBLIC_AA_KERNEL` | Frontend | Kernel implementation behind `NEXT_PUBLIC_AA_FACTORY`; generated from the same `DeployLocalAA` broadcast as the factory. |
| `NEXT_PUBLIC_AA_KERNEL_VERSION` | Frontend | Must be `0.3.1` for the current app SDK boundary. The app fails fast instead of constructing calldata for another Kernel surface. |
| `NEXT_PUBLIC_AA_USE_META_FACTORY` | Frontend | `false` for repository-owned Anvil/custom-chain deployments; `true` for canonical public ZeroDev deployments such as the Sepolia fork. |
| `NEXT_PUBLIC_AA_PAYMASTER_ENABLED` | Frontend build-time | Optional flag (`true` / `1` / `yes`), read when the app is built: a release build takes it from the GitHub Actions environment variable of the same name. When on, the browser asks the paymaster to sponsor the network fee of the named actions only (buy, pledge, claim a refund, anchor a release, change a sign-in method); every other action, and a named one that is not given sponsoring, self-pays from the smart account ETH balance. Turn it on only with the provider's policy webhook pointed at this backend (`FEE_SPONSORSHIP_WEBHOOK_TOKEN`): without it nothing limits what is sponsored. Needs `AA_PAYMASTER` on the frontend server. See [Sponsored Network Fees](../features/fee_sponsorship.md) |
| `FEE_SPONSORSHIP_WEBHOOK_TOKEN` | Backend (secret) | Optional. The secret last segment of the paymaster provider's policy webhook, `POST /fee-sponsorship/policy/<token>`. At least 32 characters; no default. Unset or shorter, the route answers 404 and the backend approves nothing. Keep it in the secret manager and give the provider the full address |
| `FEE_SPONSORSHIP_DAILY_LIMIT` | Backend | Optional. Sponsored operations one account may have in a UTC day, per chain. Default `20`, capped at `1000`. Counted in the platform Redis when `REDIS_HOST` is set (see `RATE_LIMIT_STORE`), otherwise per process |
| `NEXT_PUBLIC_PIMLICO_API_KEY` | Frontend | Optional public Pimlico key. Leave unset when using server-side bundler config via `/api/bundler` |
| `NEXT_PUBLIC_ZERODEV_PROJECT_ID` | Frontend | Optional ZeroDev project ID. When set, passkey login uses the hosted ZeroDev passkey server instead of the self-hosted backend passkey store |
| `NEXT_PUBLIC_PASSKEY_SERVER_URL` | Frontend server runtime | Optional hosted passkey server URL. If it ends with a ZeroDev project UUID, the frontend derives `NEXT_PUBLIC_ZERODEV_PROJECT_ID` from it for backward-compatible passkey login |
| `NEXT_PUBLIC_PASSKEY_RP_ID` | Frontend | Optional WebAuthn relying-party ID override. Leave unset for normal hostname-based passkeys; set only to recover or intentionally share passkeys across subdomains |
| `NEXT_PUBLIC_EMAIL_SIGN_IN` | Frontend (build time) | Optional. Email-first sign-in is on wherever `NEXT_PUBLIC_ZERODEV_PROJECT_ID` is set, with the hosted wallet enabled for the app origin and network in that project. `false` turns it off (passkey-only buttons); `true` forces it on. A browser can override with `?preview=email-sign-in` or `?preview=off` |
| `NEXT_PUBLIC_GOOGLE_SIGN_IN` | Frontend (build time) | Optional, off by default. `true` shows "Continue with Google" in the sign-in window. Needs `NEXT_PUBLIC_ZERODEV_PROJECT_ID` and `<app origin>/oauth-return.html` allowed as the Google redirect URL in that provider project. A browser can override with `?preview=google-sign-in` or `?preview=google-off` |
| `ZERODEV_PROJECT_ID` | Backend | Optional. The same project id as `NEXT_PUBLIC_ZERODEV_PROJECT_ID`. Lets the backend ask the sign-in provider which email address a session belongs to, so an account opened with an emailed code gets that address as its notice address (#2920). Falls back to the id that ends `PASSKEY_SERVER_URL`. Unset: `POST /me/contact-email/from-sign-in` answers `503 not_configured` and the person is invited to add an address as before. Needs `FRONTEND_URL`, whose first entry must be an origin the provider project allows. When set, the fee sponsoring webhook also refuses operations from any other provider project |
| `RPC_URL` | Backend | RPC endpoint used by contract-aware backend flows |
| `ADMIN_ADDRESSES` | Backend | Optional comma-separated wallet addresses that are promoted to `admin` when authenticated through wallet auth or dev login. Store deployment-specific values in environment configuration, not source. |
| `ADMIN_STEP_UP_TTL_SECONDS` | Backend | Optional lifetime in seconds of the admin step-up proof required for suspend, close and broadcast (#2173). Default `300`; values are clamped to 30-300, so a deployment can shorten the window but never exceed five minutes. The proof is signed with a key derived from `JWT_SECRET`. |
| `AGENT_ADDRESSES` | Backend | Optional comma-separated wallet addresses allowed to receive the `agent` JWT role. Wallets that request `agent` without being listed are downgraded to `listener`; admin promotion still wins. |
| `OPERATOR_ADDRESSES` | Backend | Optional deployment-managed comma-separated allowlist of wallet addresses that may authenticate with the `operator` role; used by the staging lifecycle smoke #1392. |
| `AUTH_DEV_LOGIN_ENABLED` | Backend | Local/test-only switch for `POST /auth/login`. The endpoint returns 403 unless this is exactly `true`; leave unset/false in shared and production environments. |
| `GCP_PROJECT_ID` | Backend | Recommended explicit GCP project for Pub/Sub-backed ingestion; when unset in Cloud Run the backend can also derive the project from Application Default Credentials |
| `ANALYTICS_WAREHOUSE_PROJECT_ID` | Backend | Optional analytics warehouse project/target id for export metadata. Falls back to `GCP_PROJECT_ID`, then `local` for local development. |
| `ANALYTICS_WAREHOUSE_DATASET_PREFIX` | Backend | Optional dataset/table prefix for analytics export layer metadata. Defaults to `analytics_local` for local development. |
| `ANALYTICS_WAREHOUSE_TARGET` | Backend | Warehouse loader target provider. Defaults to `local_json`, which writes idempotent JSONL layer files outside process memory. Set `bigquery_insert_all` for legacy streaming inserts or opt into `bigquery_batch` for bounded transactional loads through Google ADC. Batch needs explicit from/to dates, serialized writers, and drained streaming buffers; see [batch operations](../operations/analytics-batch.md). |
| `ANALYTICS_WAREHOUSE_LOCAL_DIR` | Backend | Output directory for the `local_json` analytics warehouse target. Defaults to `.analytics/warehouse` in the backend process working directory. |
| `ANALYTICS_WAREHOUSE_SUPPORTED_EVENT_VERSIONS` | Backend | Comma-separated analytics event versions that may be promoted into clean/fact/view layers. Defaults to `1`; unsupported versions are loaded raw and quarantined. |
| `ANALYTICS_REPORT_SOURCE` | Backend | Artist analytics read source. Defaults to local `warehouse_export`; set `bigquery` to read dashboard facts/views from BigQuery through Google ADC. |
| `ANALYTICS_BIGQUERY_PROJECT_ID` | Backend | Optional BigQuery reporting project override. Falls back to `ANALYTICS_WAREHOUSE_PROJECT_ID`, `GCP_PROJECT_ID`, then warehouse config. |
| `ANALYTICS_BIGQUERY_DATASET` | Backend | Optional BigQuery reporting dataset override. Falls back to `ANALYTICS_WAREHOUSE_DATASET_PREFIX`. |
| `ANALYTICS_BIGQUERY_FACTS_TABLE` | Backend | Optional facts table id for artist reporting. Defaults to `analytics_facts`. |
| `ANALYTICS_BIGQUERY_VIEWS_TABLE` | Backend | Optional views table id for artist reporting. Defaults to `analytics_views`. |
| `ANALYTICS_BIGQUERY_CACHE_TTL_SECONDS` | Backend | Optional in-process cache TTL for identical artist/time-window BigQuery report reads. Defaults to `60`. |
| `ANALYTICS_BIGQUERY_MAXIMUM_BYTES_BILLED` | Backend | Optional BigQuery query cost guard for artist report reads. Defaults to `500000000` bytes. |
| `ANALYTICS_BIGQUERY_QUERY_TIMEOUT_MS` | Backend | Optional timeout for each BigQuery reporting query. Defaults to `10000`. |
| `ANALYTICS_BIGQUERY_ROW_LIMIT` | Backend | Optional row limit per facts/views query to bound response size. Defaults to `10000`. |
| `ANALYTICS_BIGQUERY_API_BASE_URL` | Backend | Optional BigQuery API base URL override for tests or private endpoints. Defaults to the public BigQuery API. |
| `ANALYTICS_ACTOR_ID_SALT` | Backend | **Required outside local/test development.** Stable secret used to derive pseudonymous analytics actor IDs. Startup and identity derivation fail closed when it is absent from a deployed process. Treat it as non-rotatable; changing it requires a planned analytics identity migration or exports and erasures can no longer find historical events. Every component that derives or resolves analytics identities must receive the same value. See #1796. |
| `ANALYTICS_ACTOR_ID_SALT_ALLOW_INSECURE_FALLBACK` | Backend | Emergency compatibility exception only. When exactly `true`, permits a deployed process without `ANALYTICS_ACTOR_ID_SALT` to fall back to `JWT_SECRET` or the local constant and emits a startup warning. This restores the unsafe legacy behavior and must be temporary, deliberate, and monitored. Leave unset/false normally. |
| `GOVERNANCE_VALIDATION_ENABLED` | Backend (non-production only) | Opt-in for the governance validation harness (`dist/scripts/governance_validation.js`), which **seeds fake data**. Must be exactly `true` for the harness to run; it additionally refuses when any environment label indicates production. Never set this in production. See `docs/operations/governance_validation_harness.md`. |
| `GOVERNANCE_VALIDATION_RUN_ID` | Backend (non-production only) | Identifier tying a harness seed phase to its later verify and cleanup phases, which run as separate executions. Matches `[a-z0-9][a-z0-9-]{0,23}`, defaults to `default`. Deliberately not clock-derived, because verify must rediscover the rows seed created. |
| `AGENT_TASTE_SIGNAL_SOURCE` | Backend | Optional agent taste signal provider. Defaults to disabled; set `bigquery` to blend precomputed BigQuery user-track scores into AI DJ recommendation ranking. |
| `AGENT_TASTE_BIGQUERY_PROJECT_ID` | Backend | Optional BigQuery project override for agent taste scores. Falls back to analytics BigQuery/warehouse project config. |
| `AGENT_TASTE_BIGQUERY_DATASET` | Backend | Optional BigQuery dataset override for agent taste scores. Falls back to analytics BigQuery/warehouse dataset config. |
| `AGENT_TASTE_BIGQUERY_CLEAN_TABLE` | Data/ML tooling | Optional clean analytics events table used by `workers/analytics-dataflow/run-agent-taste-materialization.sh`. Defaults to `events_clean`. |
| `AGENT_TASTE_BIGQUERY_TRAINING_TABLE` | Data/ML tooling | Optional training signal table used by Agent Taste verification queries. Defaults to `user_track_signal_training`. |
| `AGENT_TASTE_BIGQUERY_SCORES_TABLE` | Backend | Optional BigQuery table id containing `user_id`, `track_id`, and normalized `recommendation_score` rows. Defaults to `user_track_recommendation_scores`. |
| `AGENT_TASTE_MATERIALIZATION_PROJECT_ID` | Data/ML tooling | Optional BigQuery project override for the Agent Taste materialization runner. Falls back to agent taste, analytics BigQuery, warehouse, and GCP project config. |
| `AGENT_TASTE_MATERIALIZATION_VERSION` | Data/ML tooling | Optional version label written to materialized Agent Taste score rows. Defaults to the current baseline version in the runner. |
| `AGENT_TASTE_BIGQUERY_MAXIMUM_BYTES_BILLED` | Backend | Optional BigQuery query cost guard for agent taste score reads. Defaults to `100000000` bytes. |
| `AGENT_TASTE_BIGQUERY_QUERY_TIMEOUT_MS` | Backend | Optional timeout for agent taste score queries. Defaults to `5000`. |
| `AGENT_TASTE_BIGQUERY_ROW_LIMIT` | Backend | Optional maximum taste score rows returned per selector call. Defaults to `100`. |
| `AGENT_TASTE_BIGQUERY_API_BASE_URL` | Backend | Optional BigQuery API base URL override for tests or private endpoints. Defaults to the analytics BigQuery API base URL, then the public BigQuery API. |
| `DISCOVERY_MIN_AUDIENCE` | Backend | Minimum distinct listeners for discovery popularity and Scene Scout aggregates. Rows below this floor are never written or displayed. The Home exploration rail uses the same floor: a track with this many listeners in 30 days is no longer shown as barely played (#2050). Defaults to `3`; keep the Dataform compilation variable `discovery_min_audience` identical. |
| `DISCOVERY_POPULARITY_REFRESH_MINUTES` | Backend | Cadence of the local popularity filler. `0` disables its scheduler. Defaults to `15`; warehouse mode uses the separately scheduled export documented in `resonate-iac#263`. |
| `DISCOVERY_POPULARITY_SOURCE` | Backend/tooling | `local` (default) aggregates trusted Postgres events; `warehouse` disables the local filler and enables the bounded warehouse export. Configure and verify the external export schedule before switching. |
| `DISCOVERY_POPULARITY_BIGQUERY_PROJECT_ID` | Export tooling | Optional project override; falls back to analytics BigQuery/warehouse project configuration. Required in warehouse mode. |
| `DISCOVERY_POPULARITY_BIGQUERY_DATASET` | Export tooling | Optional dataset override; falls back to analytics BigQuery/warehouse dataset configuration. |
| `DISCOVERY_POPULARITY_TRACKS_TABLE` | Export tooling | Precomputed track mart table name. Defaults to `track_popularity`. |
| `DISCOVERY_POPULARITY_ARTISTS_TABLE` | Export tooling | Precomputed artist mart table name. Defaults to `artist_engagement`. |
| `DISCOVERY_POPULARITY_SNAPSHOT_TABLE` | Export tooling | Snapshot freshness and row-count sentinel. Defaults to `discovery_popularity_snapshot`; export rejects absent or inconsistent metadata, including empty marts without fresh evidence. |
| `DISCOVERY_POPULARITY_SNAPSHOT_MAX_AGE_MINUTES` | Backend/export tooling | Maximum age of stored and exported popularity rows. Defaults to `120`; match Dataform `discovery_snapshot_max_age_minutes`. Stale rows and cached results are suppressed. |
| `DISCOVERY_POPULARITY_EXPORT_ROW_LIMIT` | Export tooling | Maximum complete rows per mart before export fails closed. Defaults to `50000`. |
| `DISCOVERY_POPULARITY_MAXIMUM_BYTES_BILLED` | Export tooling | Query cost guard; falls back to the analytics BigQuery guard, then `100000000` bytes. |
| `DISCOVERY_POPULARITY_QUERY_TIMEOUT_MS` | Export tooling | Total query/pagination deadline; falls back to the analytics BigQuery timeout, then `30000`. |
| `DISCOVERY_POPULARITY_BIGQUERY_API_BASE_URL` | Export tooling | Optional API override for tests/private endpoints; falls back to analytics BigQuery API configuration, then the public BigQuery API. |
| `DISCOVERY_RANKER_EXPERIMENT` | Backend | Optional discovery ranker variant / holdout experiment (#1455). Format `<experimentKey>:<variantA>=<percent>,<variantB>=<percent>` (names `[a-z0-9_-]`, whole-number percents summing to at most 100, remainder is `baseline`), for example `ranker_v2:candidate=10,holdout=5`. Unset, empty or malformed means no experiment: every listener is `baseline` and nothing changes. Assignment is `sha256(key + ":" + userId) mod 100`. Home and other variant names remain label-only. For explicit My Mix requests, `my_mix_habits`, `my_mix_lanes` and `single_profile` enable the three measurement arms (#2067); no automatic promotion. The variant name `hybrid_rrf_v1` (#2242) switches the AI DJ's candidate retrieval to budgeted hybrid retrieval with reciprocal-rank fusion for the listeners in that bucket, for example `hybrid_retrieval_1:hybrid_rrf_v1=10`; the DJ's `recommendation.generated` events record the variant. Other variant names stay label-only. |
| `AGENT_TRACK_LIMIT` | Backend | Optional number of tracks one AI DJ pick targets. Defaults to `12` (was `5`, #2242); values above `50` are capped and invalid ones fall back to the default. |
| `AGENT_RETRIEVAL_BUDGETS` | Backend | Optional per-source candidate budgets for the `hybrid_rrf_v1` retrieval variant (#2242), `keyword=20,semantic=20,audio_range=20,lane=20,seed=20,trending=20` (any subset, each 1–50; unknown names and invalid values are ignored). `keyword` is per query and `lane` per lane. |
| `AGENT_RETRIEVAL_TIMEOUT_MS` | Backend | Optional latency budget, in milliseconds, of the whole `hybrid_rrf_v1` retrieval step (#2242). Defaults to `5000`. A source still running at the deadline is cut off and only its candidates are lost; the others continue. If every source fails, that pick falls back to the default retrieval (logged as `agent.retrieval.hybrid_fallback`); each hybrid retrieval logs per-source durations as `agent.retrieval.sources`. |
| `AGENT_RETRIEVAL_MAX_CANDIDATES` | Backend | Optional cap on the fused candidate list handed to the ranking core under `hybrid_rrf_v1` (#2242). Defaults to `150`. |
| `AGENT_RETRIEVAL_TRENDING_MAX_SHARE_PERCENT` | Backend | Optional cap, as a whole percent of the fused candidate list, on the tracks only the trending source found under `hybrid_rrf_v1` (#2246). Defaults to `20`; clamped to 0–50; `0` turns the trending source off; an invalid value falls back to `20`. The source reads the popularity serving tables only, so it also follows `DISCOVERY_MIN_AUDIENCE` and `DISCOVERY_POPULARITY_SNAPSHOT_MAX_AGE_MINUTES`. Its candidate budget is `trending=` in `AGENT_RETRIEVAL_BUDGETS`. Popularity is never a payout input. |
| `DISCOVERY_EXPLORATION_COUNT` | Backend | Size of the Home feed's exploration slice — fresh/low-data tracks mixed into every personalized render to escape feedback loops (#1454). One track per release; a track counts as low-data while fewer than `DISCOVERY_MIN_AUDIENCE` distinct listeners played it in the last 30 days (#2050). `0` disables the rail. Defaults to `4`. |
| `ANALYTICS_EVENT_PUBLISHING_ENABLED` | Backend | Enables publishing validated analytics event envelopes to Pub/Sub after ledger persistence. Defaults to disabled. |
| `ANALYTICS_EVENT_PUBLISHING_STRICT` | Backend | When true, Pub/Sub publish failures fail analytics ingestion. Defaults to false so user flows keep working while failures are logged. |
| `ANALYTICS_EVENT_PUBSUB_PROJECT_ID` | Backend | Optional Pub/Sub project override for analytics event publishing. Falls back to `GCP_PROJECT_ID`, `GOOGLE_CLOUD_PROJECT`, or `GCLOUD_PROJECT`. |
| `ANALYTICS_EVENT_PUBSUB_TOPIC` | Backend | Pub/Sub topic name for analytics event envelopes, typically provisioned by `resonate-iac` as `resonate-<env>-analytics-events`. |
| `ANALYTICS_RETENTION_PERSONAL_DAYS` | Backend | Optional personal raw analytics event retention window. Defaults to `395` days. |
| `ANALYTICS_RETENTION_SENSITIVE_DAYS` | Backend | Optional sensitive raw analytics event retention window. Defaults to `90` days. |
| `ANALYTICS_RETENTION_PSEUDONYMOUS_DAYS` | Backend | Optional pseudonymous raw analytics event retention window. Defaults to `730` days. |
| `DEMUCS_CLOUD_RUN_JOB_PROJECT` | Backend | Optional project for on-demand Demucs Cloud Run Job execution. Defaults to `GCP_PROJECT_ID` when unset |
| `DEMUCS_CLOUD_RUN_JOB_REGION` | Backend | Cloud Run region for on-demand Demucs jobs |
| `RESONATE_ENVIRONMENT_ID` | Backend | Stable identity of this backend environment, returned by `GET /health` (#1199) and used to label analytics events (#1806). Defaults to `local` for health/session-reset behavior. Set a distinct value per environment (e.g. `staging`, `prod`, or a name containing that tier) — when it changes, browsers pointed at it prompt a guided client session reset, which is what makes a backend migration (#915) graceful for users. Analytics recognizes `local`, `dev`, `staging`, and `prod` (including those tier tokens inside a longer identity); an unknown or missing identity is labelled `dev`, never inferred as `prod` from `NODE_ENV`. |
| `RESONATE_DATA_EPOCH` | Backend | Bump this string when data is reset/migrated within the same environment to trigger the same guided client reset without changing `RESONATE_ENVIRONMENT_ID` (#1199). Defaults to `1` |
| `APP_VERSION` | Backend | Deployed build version surfaced by `GET /health` for client version-skew detection (#1199). Falls back to the backend package version |
| `DEMUCS_WORKER_URL` | Backend | Demucs worker base URL for separation requests and the HTTP transport of the stem feature backfill (`POST /admin/stems/backfill-audio-features` → worker `/analyze`). Separation defaults to `http://localhost:8000`. When it is unset, the backfill dispatches through Pub/Sub (job mode, #2013) or reports `worker_unavailable`; it never falls back to `localhost` |
| `WORKER_MAX_UPLOAD_BYTES` | Demucs worker | Optional upload ceiling for the worker's `/separate` and `/analyze` endpoints (default `209715200` = 200 MiB). Oversized uploads are refused with HTTP 413 before touching disk-backed processing (#1184) |
| `STEM_OUTPUT_FORMAT` | Demucs worker | Optional. Format separated stems are stored and delivered in: `mp3` (320 kbps, default) or `flac` (lossless, 16-bit; on test songs 2% to 20% larger than the MP3 files). Applies to tracks separated from then on. Deploy a backend that reads FLAC stems before setting `flac` |
| `SEPARATION_MODEL` | Demucs worker | Optional. Model that separates tracks: `htdemucs_6s` (default; vocals, drums, bass, other, piano, guitar) or `scnet_large` (vocals, drums, bass, other; no piano or guitar stem). `scnet_large` needs a GPU and never falls back to CPU, where it takes about six times the length of the track; without a GPU the track fails, unless `DEMUCS_DEVICE=cpu` asks for CPU. Applies to tracks separated from then on |
| `SCNET_CHECKPOINT` | Demucs worker | Optional. Path of the SCNet-large checkpoint file. Default: the torch hub cache, filled at image build with `--build-arg CACHE_SCNET=1`, or downloaded on first use. The file is used only if its SHA-256 matches the pinned one |
| `DEMUCS_SHIFTS` | Demucs worker | Optional. Prediction passes averaged per track, whole number 1 to 5 (default `1`); `htdemucs_6s` only. Separation time grows in proportion, and the limits around the worker do not: the HTTP transport gives a track 10 minutes, and a job has its own task timeout. Check both before raising it, above all on CPU |
| `DEMUCS_OVERLAP` | Demucs worker | Optional. Overlap between the windows Demucs works on, 0 to 0.9 (default `0.25`); `htdemucs_6s` only. A higher value is slower |
| `DEMUCS_CLOUD_RUN_JOB_NAME` | Backend | Cloud Run Job name to execute after publishing each `stem-separate` message |
| `GCP_BILLING_QUOTA_PROJECT` | Release image publisher | Optional quota/billing project for Cloud Build submission; release publication defaults it to `GCP_PROJECT_ID` |
| `GCP_CLOUD_BUILD_SOURCE_STAGING_DIR` | Release image publisher | Optional Cloud Storage prefix for `gcloud builds submit` source archives; release publication defaults it from `GCP_PROJECT_ID` |
| `GCP_CLOUD_BUILD_POLLING_INTERVAL_SECONDS` | Release image publisher | Optional Cloud Build polling interval for image publishing. Defaults to `10` seconds to avoid Cloud Build get-request quota spikes when multiple images publish in parallel |
| `ANALYTICS_DATAFLOW_ARTIFACT_REGISTRY_REPOSITORY` | Analytics Dataflow publication | Optional Artifact Registry repository for the analytics Dataflow Flex Template image. Defaults to `resonate-<environment>` |
| `ANALYTICS_DATAFLOW_TEMPLATE_BUCKET` | Analytics Dataflow publication | Optional GCS bucket for analytics Dataflow template, staging, and temp artifacts. Defaults to `<GCP_PROJECT_ID>-analytics-dataflow` |
| `ANALYTICS_DATAFLOW_TEMPLATE_PREFIX` | Analytics Dataflow publication | Optional GCS prefix for analytics Dataflow `template.json`. Defaults to `templates/<environment>/analytics-dataflow` |
| `ANALYTICS_DATAFLOW_TEMPLATE_GCS_PATH` | Analytics Dataflow publication | Optional full `gs://.../template.json` override for the analytics Dataflow Flex Template publish workflow |
| `STORAGE_PROVIDER` | Backend storage | Selects where uploads go: `local` (default) or `gcs`. The former `ipfs` and `filecoin` values were removed in December 2026, because audio stored there could not be deleted; the backend refuses to start on them rather than fall back to local disk. Audio that an older configuration stored under `ipfs://` or Lighthouse gateway URIs is no longer readable: copy it to `gcs` and update the stored URIs before upgrading. |
| `AA_BUNDLER` | Backend / frontend server runtime | Server-side bundler URL used by account-abstraction flows and the `/api/bundler` proxy |
| `AA_PAYMASTER` | Frontend server runtime | Address of the paymaster provider's RPC, used by the `/api/paymaster` proxy for sponsoring requests only. It is not the bundler: sponsoring has its own address. `https` only (plain `http` on localhost). Unset: the proxy answers 503 and every action pays its own fee. See [Sponsored Network Fees](../features/fee_sponsorship.md) |
| `AA_ENTRY_POINT` | Backend | EntryPoint v0.7 address used by AA services and exposed runtime configuration. |
| `AA_FACTORY` | Backend | Kernel v3.1 factory address paired with `AA_ENTRY_POINT`. |
| `AA_KERNEL` | Backend | Kernel v3.1 implementation address produced by the local/custom deployment. |
| `AA_KERNEL_VERSION` | Backend | Must be `0.3.1`; the backend refuses to start with a different configured account surface. |
| `AA_CHAIN_ID` | Backend | Positive execution-chain ID used by AA clients. Custom devnet IDs are preserved rather than mapped to Sepolia. |
| `PIMLICO_API_KEY` | Frontend server runtime | Optional server-side Pimlico key used by `/api/bundler` without exposing it to the browser |
| `FRONTEND_URL` | Backend | Public frontend origin used for generated metadata links, self-hosted WebAuthn fallback, CORS allowlisting and (first entry) the Stripe Checkout and Customer Portal return pages (#2407; required for billing in production, `http://localhost:3001` in development) |
| `PUBLIC_API_URL` | Backend / email job | Public base URL of this API, used for absolute links that must reach the API directly (the RFC 8058 one-click unsubscribe URL in notice emails). Required when `EMAIL_TRANSPORT=smtp`; the development `log` transport falls back to `http://localhost:3000` |
| `ASSISTANT_OAUTH_ISSUER` | Backend | Issuer URL of assistant sign-in, the OAuth 2.1 server MCP clients use to act for a listener (#2807). Defaults to `<PUBLIC_API_URL>/oauth`; must be `https` in a deployed environment, otherwise assistant sign-in stays off |
| `ASSISTANT_OAUTH_RESOURCE` | Backend | The protected resource assistant tokens are minted for. Defaults to `<issuer origin>/mcp` |
| `ASSISTANT_OAUTH_CONSENT_URL` | Backend | The web app's consent page. Defaults to `<FRONTEND_URL>/connect/assistant` |
| `ASSISTANT_OAUTH_SIGNING_JWKS` | Backend secret | JSON Web Key Set holding the private ES256 (P-256) key that signs assistant access tokens; several keys allow rotation (the first signs). Required in a deployed environment; locally a key is generated at start-up and tokens end at restart |
| `ASSISTANT_OAUTH_COOKIE_KEYS` | Backend secret | Comma-separated keys (32+ characters each) that sign the sign-in flow's cookies; the first signs, all verify. Required in a deployed environment |
| `ASSISTANT_OAUTH_ENABLED` | Backend | `false` turns assistant sign-in off. Otherwise it is on whenever its keys are set (or always, locally) |
| `CLAUDE_SIGN_IN_CLIENT_ID` | Backend | Client ID of that OAuth app (public). Its redirect URI must be `<PUBLIC_API_URL origin>/assistant-auth/claude/callback` (#3004) |
| `CLAUDE_SIGN_IN_CLIENT_SECRET` | Backend secret | Client secret of Resonate's "Sign in with Claude" OAuth app (Claude Console). With `CLAUDE_SIGN_IN_CLIENT_ID`, turns on "Continue with Claude" for assistant sign-in (#3004); without both it is off and `idp_hint=claude` is ignored |
| `EMAIL_TRANSPORT` | Backend / email job | `log` or `smtp`. Unset means `log` outside production and email **disabled** in production; `log` is refused in production. `log` sends nothing (it logs only that a message was accepted). The API's `available` flag and the job both follow this setting (#2169) |
| `EMAIL_FROM` | Backend / email job | Sender address and display name for notice emails, e.g. `Name <address@domain>`. Required for `smtp` |
| `EMAIL_SMTP_URL` | Backend / email job secret | SMTP connection URL including credentials. Required for `smtp`; never logged |
| `EMAIL_REPLY_TO` | Backend / email job | Optional `Reply-To` for notice and confirmation emails: an address or `Name <address@domain>`. Unset adds no header; an invalid value is ignored and one warning naming this variable is logged |
| `EMAIL_FOOTER_TEXT` | Backend / email job | Optional plain-text line (up to 500 characters; line breaks kept) added to the footer of every email, e.g. an operator name and postal address where a legal footer is required. Unset omits the line |
| `EMAIL_LINK_SIGNING_SECRET` | Backend / email job secret | Key that signs unsubscribe links. Required for `smtp`; rotating it invalidates unsubscribe links already sent. In development with the `log` transport an ephemeral per-process key is generated when unset |
| `EMAIL_WEBHOOK_SECRET` | Backend secret | Shared secret for `POST /email/webhook`: the provider-neutral bounce and complaint endpoint expects `X-Resonate-Signature: sha256=<hex HMAC-SHA256 of the raw body>` and body `{"events":[{"type":"bounce"\|"complaint","email":"…","bounceType":"hard"\|"soft"}]}`. Unset means the endpoint answers 503. Independent of `EMAIL_TRANSPORT` |
| `EMAIL_SNS_WEBHOOK_TOKEN` | Backend secret | Path token for `POST /email/webhook/sns/:token`, the SNS-compatible bounce and complaint route (#2177). Use 32+ random bytes, encoded (at least 32 characters; shorter is ignored with a warning). It is the route's authentication, so keep it out of logged URLs. Unset means the route answers 404. Independent of `EMAIL_TRANSPORT` |
| `EMAIL_SNS_TOPIC_ARN` | Backend | The only topic ARN the SNS route accepts; other topics get 403. Required for the route |
| `EMAIL_SNS_CONFIRM_HOSTS` | Backend | Comma-separated exact hostnames a subscription confirmation may go to: the provider's own confirmation host for the topic's region. The message's `SubscribeURL` is never fetched as given; the request is rebuilt from this host and `EMAIL_SNS_TOPIC_ARN`, keeping only the subscription token. Unset means confirmations are refused; notifications still work once the subscription is confirmed |
| `EMAIL_SNS_EVENT_FORMAT` | Backend | Which provider event format the topic's messages carry. Supported: `scaleway-tem`. Unset or unknown keeps the route off (an unknown value logs one warning) |
| `STRIPE_SECRET_KEY` | Backend secret | Stripe API secret key for Artist Pro subscriptions (#2407). A live key (`sk_live_`/`rk_live_`) is refused unless `BILLING_LIVE_MODE=true`; use a test key (`sk_test_`). Never logged. Billing is off (checkout, portal and webhook answer 503 `billing_unavailable`) until this and the three variables below are all set. #2430: the scheduled `run_due_erasures` and `run_retention_cleanup` jobs read the same four Stripe variables (and `FRONTEND_URL`) to cancel, pause and resume subscriptions; without them an erasure of an account with a live subscription stays pending and the retention job reports its billing steps as failed |
| `STRIPE_WEBHOOK_SECRET` | Backend secret | Signing secret of the Stripe webhook endpoint for `POST /billing/stripe/webhook` (`whsec_…`); the `Stripe-Signature` header is checked against the raw body. Required for billing |
| `STRIPE_PRICE_ARTIST_PRO_MONTHLY` | Backend | Stripe price id of the monthly Artist Pro price. Required for billing; the amount lives in Stripe |
| `STRIPE_PRICE_ARTIST_PRO_ANNUAL` | Backend | Stripe price id of the yearly Artist Pro price. Required for billing |
| `STRIPE_PRICE_CREDITS_5` | Backend | Stripe price id of the $5 generation-credit pack (#1422): a one-time USD price of 500 cents. Buying credits is off (`POST /billing/credits/checkout` answers 503 `billing_unavailable`) until billing is available and all three pack prices are set. A payment whose subtotal or currency does not match the pack is recorded for review and credits nothing |
| `STRIPE_PRICE_CREDITS_10` | Backend | Stripe price id of the $10 pack (the default pack): one-time, 1000 USD cents. Required for credit packs |
| `STRIPE_PRICE_CREDITS_25` | Backend | Stripe price id of the $25 pack: one-time, 2500 USD cents. Required for credit packs |
| `ARTIST_PRO_MONTHLY_ALLOWANCE_CENTS` | Backend | Monthly generation allowance (USD cents, at sell prices) each paid Artist Pro invoice credits, per month of the paid period (#2408). Default `300` (= $3.00, `docs/rfc/artist-pro.md` §5); `0` turns grants off. Spent before bought credits, expires at the end of each month, never refunded in cash |
| `BILLING_LIVE_MODE` | Backend | `true` allows a live Stripe key. Default false (test mode only); live charging is out of scope until the Artist Pro RFC's pre-charge gates are met. While false the app shows a Test mode note |
| `PAYEE_VERIFICATION_MODE` | Backend | `required` makes a provider-verified identity a payout eligibility rule (#2895): artists can't be a Shows beneficiary or mint a stem for sale until the payment provider has verified them. Default `off`. Always `required` when `BILLING_LIVE_MODE=true`. Onboarding uses `STRIPE_SECRET_KEY` and `FRONTEND_URL` (it returns to `/settings?section=get-paid`); Stripe Connect must be enabled on the Stripe account |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | Backend secret | Signing secret (`whsec_…`) of a Stripe webhook endpoint that listens to **connected-account** events (`account.updated`) and points at `POST /payee-verification/stripe/webhook` (#2895). Optional: without it the status is refreshed each time the person opens Settings → Get paid. Never logged |
| `STRIPE_AUTOMATIC_TAX` | Backend | `true` turns on Stripe Tax in the subscription and credit pack Checkouts (`automatic_tax`, customer address collected). Default false; only enable it once Stripe Tax is configured on the account |
| `STRIPE_EUR_PRICES` | Backend | `true` offers EUR prices with VAT included to buyers with an EU billing address, alongside USD (#2496). Default false: every checkout is USD. Only set it once every Artist Pro and credit pack Stripe price carries a tax-inclusive EUR currency option, or EUR checkouts fail at Stripe |
| `CORS_ORIGIN` | Backend | Optional comma-separated browser origins allowed to call the backend. Defaults include local dev and also derives from `FRONTEND_URL` / `WEBAUTHN_ORIGIN`. Include the public marketing site's origin so its invite dialog can post to `POST /waitlist` |
| `CORS_ORIGINS` | Backend | Optional plural alias for `CORS_ORIGIN` |
| `WEBAUTHN_RP_ID` | Backend | Optional relying-party ID for self-hosted passkey credentials. Usually the frontend hostname, without protocol |
| `WEBAUTHN_ORIGIN` | Backend | Optional relying-party origin for self-hosted passkey verification. Usually the frontend HTTPS origin |
| `SEPOLIA_RPC_URL` | Contracts / backend | Required for Sepolia deploys and forked workflows |
| `BASE_SEPOLIA_RPC_URL` | Contracts / backend | Required for Base Sepolia protocol deploys and single-chain x402 staging |
| `CONTRACT_DEPLOYER_PRIVATE_KEY` | Contracts secret | Preferred GitHub Actions deployer key for `.github/workflows/contracts-deploy.yml`. Use protected GitHub environments; do not store in source. Existing local scripts still read `PRIVATE_KEY` |
| `ALLOW_DEFAULT_ANVIL_PRIVATE_KEY` | Contracts | Explicit override that lets Forge scripts use the default Anvil key on a non-local RPC. Leave unset in shared remote environments. |
| `AA_RPC_URL` | Local AA operator | Host-visible execution RPC used by Forge and app config in `make local-aa-deploy-custom` / `make local-aa-config-custom`. |
| `AA_ALTO_RPC_URL` | Local AA operator | Docker-visible execution RPC used by the `custom-aa` Alto profile. For a host-published Kurtosis port, use `http://host.docker.internal:<port>`. |
| `AA_EXECUTOR_PRIVATE_KEY` / `AA_UTILITY_PRIVATE_KEY` | Local AA secrets | Explicit funded keys required by the custom-chain Alto profile. No default development keys are supplied for custom chain IDs. |
| `AA_BUNDLER_PORT` | Local AA operator | Optional host port for custom-chain Alto; defaults to `4337`. |
| `AA_NETWORK_NAME` | Local AA operator | Optional diagnostic network name passed to custom-chain Alto; defaults to `custom-local`. |
| `AA_EXECUTOR_GAS_MULTIPLIER` | Local AA operator | Optional Alto bundle gas multiplier percentage; use `1500` for the current Platåberget EIP-8037 characterization network. |
| `AA_V7_VERIFICATION_GAS_MULTIPLIER` | Local AA operator | Optional Alto ERC-4337 v0.7 verification-gas multiplier percentage; use `1500` when counterfactual deployment needs Platåberget state-gas headroom. |
| `ETHERSCAN_API_KEY` | Contracts secret | Optional Etherscan API v2 key used for Base Sepolia contract verification. Store in secret manager/GitHub environment secrets when used in CI |
| `BASESCAN_API_KEY` | Contracts secret | Backward-compatible alias for `ETHERSCAN_API_KEY` in Base Sepolia verification scripts |
| `BASESCAN_API_URL` | Contracts | Optional verification API override. Defaults to `https://api.etherscan.io/v2/api`, which requires a key/plan with Base Sepolia API access |
| `VERIFY_CONTRACTS` | Contracts | Optional Base Sepolia deploy verification switch. Defaults to `auto`: verify when an explorer API key is set, skip otherwise. Set `false` to force-disable verification |
| `BROADCAST_FILE` | Contracts | Optional broadcast JSON path for Base Sepolia verification retry commands; defaults to the latest Base Sepolia deployment |
| `VERIFY_RETRIES` / `VERIFY_DELAY_SECONDS` | Contracts | Optional BaseScan retry tuning for `make verify-base-sepolia`; defaults to `8` retries and `15` seconds |
| `SOURCIFY_API_URL` | Contracts | Optional Sourcify server override for `make verify-base-sepolia-sourcify`; defaults to `https://sourcify.dev/server` |
| `SOURCIFY_RETRIES` / `SOURCIFY_DELAY_SECONDS` | Contracts | Optional Sourcify retry tuning for `make verify-base-sepolia-sourcify`; defaults to `12` retries and `5` seconds |
| `STEM_NFT_ADDRESS` / `MARKETPLACE_ADDRESS` / `TRANSFER_VALIDATOR_ADDRESS` | Contracts | Required/optional references for the partial `deploy-content-protection` GitHub workflow operation; set `MARKETPLACE_ADDRESS` when the existing marketplace must receive registrar permission |
| `MARKETPLACE_OWNER` / `MARKETPLACE_GUARDIAN` / `MARKETPLACE_TIMELOCK_MIN_DELAY` | Contracts | Guarded StemMarketplaceV2 deployment authority. Shared networks require an independent guardian and a delay of at least 172800 seconds. |
| `MARKETPLACE_IMPLEMENTATION` / `MARKETPLACE_TIMELOCK_ADDRESS` / `MARKETPLACE_DEPLOYER` / `MARKETPLACE_PAUSED` | Contracts handoff | Expected implementation, authority graph, original deployer, and pause state used by marketplace smoke checks and upgrade operations. Applications continue using the stable `MARKETPLACE_ADDRESS` proxy. |
| `MARKETPLACE_UPGRADE_SALT` / `NEW_IMPLEMENTATION` | Contracts | Optional operation salt and reviewed candidate implementation for the schedule/execute marketplace upgrade workflow. |
| `CONTENT_PROTECTION_PROXY` | Contracts | Stable proxy address used by ContentProtection migration, pause, smoke, and upgrade operations |
| `CONTENT_PROTECTION_OWNER` | Contracts | Operational owner/multisig; required for shared-network guarded deployments and migration |
| `CONTENT_PROTECTION_LIVE_OWNER` | Contracts | Expected current on-chain owner during smoke; may be the deployer until the two-step handoff is accepted |
| `CONTENT_PROTECTION_PENDING_OWNER` | Contracts | Expected staged owner during a two-step post-deploy handoff; zero/empty after acceptance |
| `CONTENT_PROTECTION_GUARDIAN` | Contracts | Independent timelock proposer/executor/canceller; must differ from owner and deployer remotely |
| `CONTENT_PROTECTION_TIMELOCK_ADDRESS` | Contracts | Sole post-V6 UUPS upgrade authority |
| `CONTENT_PROTECTION_TIMELOCK_MIN_DELAY` | Contracts | Timelock delay in seconds; shared networks require at least `172800` (48 hours) |
| `CONTENT_PROTECTION_IMPLEMENTATION` | Contracts | Reviewed implementation expected in the proxy's ERC-1967 slot for smoke validation |
| `CONTENT_PROTECTION_DEPLOYER` | Contracts | Bootstrap deployer recorded for checking timelock admin renunciation |
| `CONTENT_PROTECTION_PAUSED` | Contracts | Expected pause state for read-only smoke checks (default `false`) |
| `CONTENT_PROTECTION_UPGRADE_SALT` / `NEW_IMPLEMENTATION` | Contracts | Optional operation salt and exact reviewed implementation used by ContentProtection schedule/execute or legacy migration execution |
| `CONTENT_PROTECTION_UPGRADE_CALLDATA` | Contracts | Optional hex `upgradeToAndCall` data for ContentProtection schedule/execute (the V7 self-claim upgrade uses `cast calldata "reinitializeV7()"`); must match between the two phases |
| `CONTENT_PROTECTION_STAKE_LOCK_AUTHORITY` | Contracts | Optional expected `stakeLockAuthority` (the DisputeResolution address) asserted by `smoke-content-protection` after V7 (#1759) |
| `DISPUTE_RESOLUTION_ADDRESS` / `CURATION_REWARDS_ADDRESS` | Contracts / backend | Dispute stack addresses. The contracts workflow uses them for `configure-content-protection-stake-lock` (#1759) and, when `PREVIOUS_*` is unset, as the stack `deploy-dispute-stack` replaces. The backend indexer reads them (chain-specific `SEPOLIA_*` / `BASE_SEPOLIA_*` variants win); the web build reads `NEXT_PUBLIC_DISPUTE_RESOLUTION_ADDRESS` / `NEXT_PUBLIC_CURATION_REWARDS_ADDRESS` (and the `NEXT_PUBLIC_SEPOLIA_*` / `NEXT_PUBLIC_BASE_SEPOLIA_*` variants). After a dispute-stack replacement, update all of them together; the indexer reads them only at startup |
| `PREVIOUS_DISPUTE_RESOLUTION_ADDRESS` / `PREVIOUS_CURATION_REWARDS_ADDRESS` | Contracts | `deploy-dispute-stack` (#1759): the stack being replaced. Its `disputeCount()` becomes the new `disputeIdOffset` so dispute ids stay unique per chain; its juror pool, counter-stake bps, treasury and owners are replicated. The workflow defaults them to `DISPUTE_RESOLUTION_ADDRESS` / `CURATION_REWARDS_ADDRESS` and requires a previous DisputeResolution on shared networks |
| `DISPUTE_ID_HEADROOM` | Contracts | Optional (default `0`) extra ids skipped on top of the previous `disputeCount()` by `deploy-dispute-stack`, for environments where reports may still land on the old stack before the app switches |
| `DISPUTE_RESOLUTION_OWNER` / `CURATION_REWARDS_OWNER` | Contracts | Optional owners of a replacement dispute stack; default to the previous contracts' owners, then the deployer. Ownership moves in one step (OpenZeppelin `Ownable`), so use an address that already operates the stack |
| `STAKE_ESCROW_TOKEN_IDS` / `STAKE_ESCROW_BATCH_SIZE` | Contracts | Stake ids (workflow `token_ids` input) and optional batch size (default 100) for `backfill-content-protection-stake-escrow` (#1759) |
| `CONTENT_PROTECTION_ADDRESS` | Contracts / backend | Existing ContentProtection proxy address; required for stake-policy update workflows and backend contract-aware flows |
| `MINT_AUTHORIZER_ADDRESS` | Contracts / operations public config | Public address derived from `MINT_AUTHORIZER_PRIVATE_KEY`. Fresh full and isolated ContentProtection deployments register it as a registrar (default: deployer); V6 migration execution requires it and registers it in a separate transaction after the upgrade within the same workflow run; and `smoke-content-protection` requires it to verify voucher compatibility. Keep it aligned with the backend signing key on every chain. |
| `STAKE_ASSET_ADDRESS` / `STAKE_ASSET_AMOUNT` / `STAKE_ASSET_SYMBOL` | Contracts | Optional stake-policy update workflow inputs; `STAKE_ASSET_ADDRESS` can fall back to `PAYMENT_USDC_ADDRESS` |
| `MINT_AUTHORIZER_PRIVATE_KEY` | Backend secret | Registrar/authorizer signer key reused by both `POST /contracts/mint-authorizations` and the CP-1 `POST /contracts/attestation-vouchers` endpoint. Falls back to `PRIVATE_KEY`. **Its address MUST be registered on ContentProtection via `setRegistrar(signer, true)`** or every attestation voucher reverts `InvalidAttestationSignature` on-chain. Store in secret manager/GitHub environment secrets, never source. Per-chain ContentProtection proxy resolution uses `CONTENT_PROTECTION_ADDRESS` (31337) / `SEPOLIA_CONTENT_PROTECTION_ADDRESS` / `BASE_SEPOLIA_CONTENT_PROTECTION_ADDRESS` |
| `ATTESTATION_VOUCHER_TTL_SECONDS` | Backend | Validity window (seconds) of a CP-1 attestation authorization voucher signed by `POST /contracts/attestation-vouchers`. Bounds how long a signed `(attester, tokenId, deadline)` voucher can be replayed before the caller must re-request. Defaults to `600` (10 minutes) |
| `SHOW_CAMPAIGN_ESCROW_OWNER` | Contracts | Owner/ops multisig for deploying `ShowCampaignEscrow`; required on shared networks, local deployments default to the deployer |
| `SHOW_CAMPAIGN_ESCROW_ADDRESS` | Backend / frontend | Deployed Shows escrow address (chain-agnostic fallback) used by pledge execution and event reconciliation once Shows moves beyond backend receipts. The backend resolver `configuredShowCampaignEscrowAddress(chainId)` prefers per-chain overrides `SEPOLIA_SHOW_CAMPAIGN_ESCROW_ADDRESS` / `BASE_SEPOLIA_SHOW_CAMPAIGN_ESCROW_ADDRESS` / `ARBITRUM_SEPOLIA_SHOW_CAMPAIGN_ESCROW_ADDRESS`, fails closed on unset/zero/malformed values, and supplies the default `contractAddress` at campaign activation |
| `NEXT_PUBLIC_SHOW_CAMPAIGN_ESCROW_ADDRESS` | Frontend | Public default Shows escrow address promoted from `contracts/deployments/show-campaign-escrow.<network>.remote.env`; individual campaigns still come from backend `contractAddress` / `contractCampaignId` records |
| `SHOW_CAMPAIGN_ESCROW_DEPLOYMENT_BLOCK` | Backend / contracts handoff | Exact deployment block for the current escrow. Used as the replay origin when the backend-only multi-address target list is not configured; per-chain overrides follow the address naming pattern |
| `SHOW_CAMPAIGN_ESCROW_INDEXER_TARGETS` | Backend | Comma-separated `address:deploymentBlock` targets watched by the Shows escrow indexer. Per-chain overrides such as `BASE_SEPOLIA_SHOW_CAMPAIGN_ESCROW_INDEXER_TARGETS` take precedence. Every entry requires an exact block, and the current escrow address must be included. Keep legacy escrows listed until all campaigns and refund claims on them are terminal; never expose this list to the frontend |
| `SHOW_CAMPAIGN_TIMELOCK_MIN_DELAY` | Contracts | UUPS upgrade timelock delay in seconds; defaults to and may not be below `172800` (48 hours) on shared networks |
| `SHOW_CAMPAIGN_GUARDIAN` | Contracts | Independent non-zero recovery authority for the escrow upgrade timelock; required on shared networks and must differ from the owner and deployer |
| `SHOW_CAMPAIGN_FULFILLMENT_WINDOW` | Contracts | Seconds after booking confirmation before the permissionless refund escape opens; defaults to `2592000` (30 days) and is bounded by the contract |
| `SHOWS_DEFAULT_PAYMENT_TOKEN_ADDRESS` | Backend | Optional default ERC-20 payment token for artist-created show campaigns; normal artists cannot choose arbitrary payment token addresses |
| `SHOWS_ALLOWED_PAYMENT_TOKEN_ADDRESSES` | Backend | Optional comma-separated allowlist of ERC-20 payment tokens accepted by Shows campaign drafts and pledge intents |
| `TRUST_STAKE_WEI_NEW` | Backend | Optional override for the new-creator content-protection stake requirement |
| `TRUST_STAKE_WEI_ESTABLISHED` | Backend | Optional override for the established-tier content-protection stake requirement |
| `TRUST_STAKE_WEI_TRUSTED` | Backend | Optional override for the trusted-tier content-protection stake requirement |
| `TRUST_STAKE_USD_NEW` | Backend | Optional canonical USD stake requirement for new creators; quoted into the selected stake asset |
| `TRUST_STAKE_USD_ESTABLISHED` | Backend | Optional canonical USD stake requirement for established creators; quoted into the selected stake asset |
| `TRUST_STAKE_USD_TRUSTED` | Backend | Optional canonical USD stake requirement for trusted creators; quoted into the selected stake asset |
| `TRUST_STAKE_USD_MIN` | Backend | Optional protocol minimum canonical USD stake requirement per release track. Defaults to `5`, keeping USDC upload staking at 5 USDC per release track |
| `STREAM_RENDITION_SWEEP_INTERVAL_MS` | Backend | Interval of the streaming rendition sweep (#2661), which makes the listener copy of new uploads and backfills the catalog. Default `30000`. Runs in `combined` and `worker` modes only |
| `STREAM_RENDITION_SWEEP_BATCH` | Backend | Stems transcoded per sweep pass (#2661). Default `4` |
| `REMIX_GENERATION_ENABLED` | Backend | Optional opt-in flag (`true`) for AI remix draft generation through the `RemixGenerationProvider` boundary. Default off: `POST /remix/projects/:id/generate` returns a normalized `provider_disabled` error until a real provider rollout enables it |
| `PROMPT_MODERATION_ENABLED` | Backend | Prompt-safety moderation for the self-hosted generation path (#1343). **Default `true` (on)** — the self-hosted Stable Audio worker has no vendor filter, so `PromptModerationService` screens generation prompts for PUP categories 2–4 (illegal/malicious incl. safety-bypass, deceptive voice-impersonation, sexually explicit, and zero-tolerance minor-sexualization) before dispatch; violations return HTTP 422 `prompt_rejected` and emit `remix.policy_rejected`. Set to `false` only to disable (not recommended in production) |
| `REMIX_DESCRIBE_STRATEGY` | Backend | Optional reader for Remix Studio's "Describe it" box (#3148, #1907). Defaults to `deterministic` in every environment: the studio's on-device parser reads the words and nothing is sent. Set `model-assisted` to let the configured Google AI model read a sentence the device left partly unread into moves of the existing controls; every item is re-validated on the server and in the studio, and a missing key, timeout, budget limit or invalid output leaves the on-device result. Model-assisted mode sends the bounded sentence (max 200 characters) to the model provider, needs `GOOGLE_AI_API_KEY`, and makes the studio tell the listener that unread words are sent. |
| `REMIX_DESCRIBE_MODEL` | Backend | Optional model id for model-assisted "Describe it" reading. Falls back to `VERTEX_AI_MODEL`, then `gemini-3-flash-preview`. |
| `REMIX_DESCRIBE_TIMEOUT_MS` | Backend | Optional timeout for one "Describe it" model reading. Defaults to `4000`, clamps to `1000..15000`; the request is aborted and the on-device result is used. |
| `REMIX_DESCRIBE_USER_DAILY_LIMIT` | Backend | Optional "Describe it" model readings per listener per UTC day. Defaults to `40`. Over the limit the on-device result is used silently. Counted per server instance. |
| `REMIX_DESCRIBE_GLOBAL_DAILY_LIMIT` | Backend | Optional global daily circuit breaker on "Describe it" model readings. Defaults to `5000`. Counted per server instance. |
| `REMIX_GENERATION_PROVIDER_KIND` | Backend | Selects the remix generation implementation: `stub` (default), `lyria` (#1162 — reuses the catalog Lyria stack: `GOOGLE_AI_API_KEY` or `LYRIA_PROJECT_ID`/`LYRIA_LOCATION`, plus the storage provider for draft output), or `audio-conditioned` (#1182 slice 4 — sends the mixed unmuted stems to the self-hosted Stable Audio 3 worker for a true audio-conditioned draft). `REMIX_GENERATION_ENABLED` remains the master gate regardless of kind, together with `AI_GENERATION_ENABLED` (see Product Surface Switches) |
| `REMIX_AUDIO_WORKER_URL` | Backend | Base URL of the Stable Audio 3 worker for `audio-conditioned` generation (`POST /generate`). Defaults to `http://localhost:8000` |
| `REMIX_AUDIO_CFG_SCALE` | Backend | Prompt strength sent to the audio worker (default `7`, the #1193 spike sweet spot — higher steers harder but degrades the source) |
| `REMIX_AUDIO_NOISE_LEVEL` | Backend | `init_noise_level` sent to the audio worker (default `0.2`; low = faithful to the source, high = free regeneration) |
| `REMIX_AUDIO_STEPS` | Backend | Diffusion steps sent to the audio worker (default `25`; 8 is the turbo/low-fidelity default) |
| `REMIX_AUDIO_MODEL` | Backend | Stable Audio 3 model requested from the worker (default `medium`). Self-hosted worker models are `medium`, `small-music`, `small-sfx`, and their `*-base` variants; `large` is API-only and is not supported by this worker |
| `REMIX_AUDIO_TIMEOUT_MS` | Backend | Request timeout for the audio worker (default `360000` = 6 min, generous enough to absorb the worker's scale-to-zero cold model load) |
| `REMIX_WORKER_PREWARM_TTL_SECONDS` | Backend | Optional debounce window for Remix Studio's fire-and-forget Stable Audio worker prewarm ping. Defaults to `600` seconds; only applies when `REMIX_GENERATION_ENABLED=true` and `REMIX_GENERATION_PROVIDER_KIND=audio-conditioned` |
| `SYNTHID_PROJECT_ID` | Backend | Leave unset. It switches on `SynthIdService`, whose request targets a Vertex audio verification method with no public documentation (#2576, checked 2026-11-11). Unset, the SynthID verify routes answer `available: false`. Set, a call that fails or returns nothing usable answers `checked: false`, which means "not checked", never "no watermark" |
| `SYNTHID_LOCATION` | Backend | Region for the same client, default `us-central1`. Only read when `SYNTHID_PROJECT_ID` is set |
| `REMIX_WATERMARK_KEY` | Backend (secret) | Remix render watermarking (#2573, RFC `docs/rfc/remix-watermarking.md`): the audiowmark key-file text (`key <32 hex chars>`, optionally preceded by comment lines). From a secret manager only, no default. Unset = renders proceed unwatermarked and record `watermark: { status: "none", reason: "no_key" }`. A malformed key also leaves watermarking off, with a warning that never prints the key |
| `REMIX_WATERMARK_KEY_ID` | Backend | Required with `REMIX_WATERMARK_KEY`: a non-secret name for the active key (e.g. `staging-2026-11`), recorded in render metadata and the admin-only token row so the detector (#2575) knows which key to try |
| `REMIX_WATERMARK_RETIRED_KEY` | Backend (secret) | Optional. The previous watermark key after a rotation, same key-file format, from a secret manager only. Used only by the admin remix mark check (#2575) so renders made before the rotation can still be detected; nothing is embedded with it. Detection works with the retired key alone when the active key is unset |
| `REMIX_WATERMARK_RETIRED_KEY_ID` | Backend | Required with `REMIX_WATERMARK_RETIRED_KEY`: the key id the retired key had while it was active (the `keyId` recorded on its renders). A match only counts when the token was decoded with the key its render was embedded with |
| `REMIX_WATERMARK_STRENGTH` | Backend | audiowmark embed strength, default `15` (the #2572 spike pick). Values outside (0, 50] fall back to the default |
| `REMIX_WATERMARK_BIN` | Backend | Path of the audiowmark 0.6.5 binary, default `audiowmark` on `PATH`. The backend image builds it from the pinned upstream release (`backend/Dockerfile`), so the variable is only needed where the binary lives elsewhere. It runs as a separate process like ffmpeg (GPLv3, see `NOTICE`). If it is missing, times out or fails, the render ships unwatermarked with `watermark: { status: "none", reason: "embed_failed" }` |
| `STABLE_AUDIO_MODEL` | Stable Audio worker | Default model the worker warms at startup (default `medium`). Must be one of the self-hosted worker models listed for `REMIX_AUDIO_MODEL`. **Keep in sync with the backend's `REMIX_AUDIO_MODEL`** — the backend sends the model per request, so a mismatch makes the worker warm one model then pay a second ~4-min cold load for the requested one |
| `WORKER_MAX_UPLOAD_BYTES` | Demucs / Stable Audio workers | Max conditioning/upload size in bytes (default `209715200` = 200 MiB) |
| `HF_TOKEN` | Stable Audio worker | Hugging Face token (Secret Manager) for the gated `stable-audio-3-medium` download; the HF account must have accepted the model license |
| `REMIX_PROJECT_RATE_LIMIT` | Backend | Optional per-user hourly ceiling for `POST /remix/projects` (sliding window, default `20`). Exceeding it returns HTTP 429 with an actionable message (#1144) |
| `REMIX_GENERATION_RATE_LIMIT` | Backend | Optional per-user hourly ceiling for `POST /remix/projects/:id/generate` (sliding window, default `10` — stricter than drafting because generation will carry provider cost once a real provider ships). Exceeding it returns HTTP 429 (#1144) |
| `REMIX_GENERATION_STALE_AFTER_MS` | Backend | Age (ms, default `900000` = 15 min) after which a non-terminal `pending`/`processing` generation job is considered abandoned (worker died, lost Redis job) and an explicit `retry=true` may reclaim the project instead of receiving HTTP 409 (#1167) |
| `LYRIA_4_PILOT_ENABLED` | Backend | Master opt-in switch (`true`) for the private Lyria 4 accompaniment trial (#2978). Defaults to off (`false`); ordinary remix licenses and artist defaults never satisfy this gate |
| `LYRIA_4_EXTERNAL_REQUESTS_ENABLED` | Backend | External transfer switch (`true`) for sending Lyria 4 audio-reference requests to Google (#2978). Defaults to off (`false`) and remains refused while any requirement in `LYRIA_4_RESOLVED_REQUIREMENTS` is unresolved |
| `LYRIA_4_RESOLVED_REQUIREMENTS` | Backend | Comma-separated list of resolved provider gate keys (`provider_terms_cleared`, `audience_approved`, `region_approved`, `processing_scope_approved`, `retention_policy_confirmed`, `deletion_flow_verified`) from `docs/rfc/lyria-4-private-trial-eligibility.md`. Empty by default; external transfers stay blocked while any key is missing |
| `LYRIA_4_ACCOMPANIMENT_MODEL` | Backend | Gemini API model ID used by `GeminiLyria4AccompanimentTransport` when external pilot mode is active (#2982). Defaults to `lyria-4` (calls reuse `GOOGLE_AI_API_KEY` on `v1beta`) |
| `LYRIA_4_REQUEST_TIMEOUT_MS` | Backend | Upstream request timeout in milliseconds for `GeminiLyria4AccompanimentTransport` (#2982, default `180000`) |
| `LYRIA_CREATE_MODEL` | Backend | Gemini API model ID used by `/create` (`Create with AI`) generation and iterative edits (#2990). Defaults to `lyria-4` (set `lyria-3-pro-preview` to roll back without a code deploy) |
| `GENERATION_PRICE_CENTS_PER_30S` | Backend | Sell price of AI generation in USD cents per 30 seconds for the generation-credit meter (#1334, ADR-BM-3). Default `10` (= $0.10/30s; internal cost baseline is ~6¢, ~40% margin). A generation costs `ceil((durationSeconds / 30) × price)` cents, debited from the user's prepaid credit balance before Lyria/remix drafting. Staging: beyond the starter allowance, credits enter only via the operator `POST /credits/grant` path (or `make grant-credits`); live fiat top-up is deferred |
| `GENERATION_CREDITS_SIGNUP_STARTER_CENTS` | Backend | One-time free generation-credit starter allowance (USD cents) provisioned per account on first use of the meter (balance read or first generation), so new users can try generation before the meter charges (#1334, ADR-BM-3). Default `0` = disabled (production-safe, operator-grant-only). Staging sets `100` (= $1.00 ≈ 5 min of generation). Idempotent per account; a customer-acquisition free tier that subsidises no fan→artist payout (ADR-BM-4 untouched) |
| `X402_ENABLED` | Backend | Enables the x402 payment and storefront purchase surfaces |
| `X402_PAYOUT_ADDRESS` | Backend | Required when x402 is enabled; receives USDC payments |
| `X402_NETWORK` | Backend | CAIP-2 network id for x402 (`eip155:84532` Base Sepolia or `eip155:8453` Base mainnet) |
| `X402_RPC_URL` | Backend | Optional RPC used to verify in-app smart-account x402 payments; falls back to the configured Base/Base Sepolia/local RPC |
| `X402_FACILITATOR_URL` | Backend | x402 verify/settle endpoint; set explicitly for Base mainnet |
| `X402_PERSONAL_PRICE_USD` / `X402_REMIX_LICENSE_USD` / `X402_COMMERCIAL_LICENSE_USD` | Backend | Optional x402 license price overrides. Defaults follow the canonical Layer 3 table in `docs/rfc/business-model.md`: personal `$0.05`, remix `$5`, commercial `$25`. Since #3133 business use is by request and no sale reads `X402_COMMERCIAL_LICENSE_USD`; it is kept so existing configuration still loads |
| `X402_PERSONAL_FEE_BPS` / `X402_REMIX_FEE_BPS` / `X402_COMMERCIAL_FEE_BPS` | Backend | Optional x402 take-rate overrides in basis points. Defaults follow the canonical Layer 3 table: personal `1500`, remix `1000`, commercial `1000` (`X402_COMMERCIAL_FEE_BPS` is unused since #3133). Facilitator-mode settlements account for this off-chain; contract-settlement mode uses the marketplace contract split |
| `X402_LOCAL_MODE` | Backend | Local-only x402 behavior: `local_facilitator`, `mock_facilitator`, or `quote_only`. Generated by `make payments-dev-up` for local Anvil |
| `PROTOCOL_FEE_BPS` | Contracts / deployment handoff | Marketplace protocol fee basis points promoted from deployment outputs for app/deploy consumers. App UI should prefer live `protocolFeeBps` / quote fields and must not hardcode this value |
| `FEE_RECIPIENT` | Contracts / deployment handoff | Marketplace protocol fee recipient promoted from deployment outputs. Use deployment/secret-manager handoffs for shared environments rather than source defaults |
| `PAYMENT_ASSETS_JSON` | Backend | JSON array of chain-scoped payment assets. Local Anvil values are generated from `contracts/deployments/local-payments.json`. An asset whose `kind` is not `stablecoin` is never accepted as a price on the `marketplace`, `x402` or `revenue_escrow` surfaces, whatever its `settlement` list says; the native asset stays listed for fee funding |
| `PAYMENT_DEFAULT_ASSET` | Backend | Default app payment asset id for the active chain, such as `local:usdc`. Prices are in stablecoins only: a native or wrapped-native id here is ignored |
| `PAYMENT_ORACLE_MODE` | Backend | Payment quote oracle mode. Local Anvil uses `fixed_test_price`; deployed environments should use configured feeds or explicit testnet mocks |
| `PAYMENT_ASSET_PRICES_JSON` | Backend | Optional USD quote inputs keyed by asset id, symbol, or `SYMBOL/USD`. Values may be a decimal price or `{ "priceUsd": "3000", "updatedAt": "...", "maxAgeSeconds": 3600 }`; used for fixed local prices and Chainlink-compatible quote snapshots |
| `PAYMENT_QUOTE_TTL_SECONDS` | Backend | Optional lifetime for backend payment quotes returned by `/payments/quote`. Defaults to `60` |
| `PAYMENT_QUOTE_MAX_STALENESS_SECONDS` | Backend | Optional maximum age for timestamped backend oracle price entries. Defaults to `3600` |
| `PAYMENT_FUNDING_OPTIONS_JSON` | Backend | JSON array of environment-aware funding actions exposed by the payment UX |
| `SHOWS_DEFAULT_CHAIN_ID` | Backend | Optional chain ID default for newly created Shows signals/campaign drafts. Falls back to `PAYMENT_CHAIN_ID`, `AA_CHAIN_ID`, `CHAIN_ID`, then Base Sepolia local/staging default. |
| `SHOWS_DEFAULT_PAYMENT_ASSET_SYMBOL` | Backend | Optional display symbol default for newly created Shows signals/campaign drafts. Defaults to `USDC`. |
| `SHOWS_VISUAL_MAX_BYTES` | Backend | Optional maximum size in bytes for each uploaded Shows campaign hero/preview visual. Defaults to `8388608` (8 MiB). |
| `SHOWS_VISUAL_MAX_TOTAL_BYTES` | Backend | Optional aggregate encoded-size ceiling for one Shows campaign visual upload request. Defaults to `33554432` (32 MiB), before multipart overhead. |
| `RELEASE_ARTWORK_MAX_BYTES` | Backend | Optional maximum encoded size in bytes for release artwork uploads and AI-generation artwork publishing. Defaults to `8388608` (8 MiB). |
| `ARTWORK_MAX_INPUT_PIXELS` | Backend | Optional decoded pixel ceiling for uploaded artwork before persistence. Defaults to `16777216` (`4096 × 4096`), matching the frontend optimizer guard. |
| `INGESTION_MULTIPART_TEMP_DIR` | Backend | Optional root for request-owned temporary multipart directories. Each upload uses a unique child directory and cleanup never targets the configured root itself. Defaults to the operating-system temporary directory under `resonate-ingestion`. |
| `INGESTION_MULTIPART_TIMEOUT_MS` | Backend | Optional lifetime timeout for an in-progress ingestion multipart request. Defaults to `900000` (15 minutes) and clamps to `1000..3600000` milliseconds. This is a request-lifecycle safety limit, not an audio-size limit. |
| `INGESTION_MULTIPART_STALE_TTL_MS` | Backend | Optional age before an opportunistic sweep removes a stale generated `request-*` multipart directory. Defaults to `7200000` (2 hours), clamps to `3601000..604800000` milliseconds, and is always greater than the maximum live request timeout. The sweep never targets the configured root or non-generated children. |
| `INGESTION_MULTIPART_MAX_ACTIVE_WRITERS` | Backend | Optional maximum number of simultaneous ingestion multipart stream writers. Defaults to `4` and clamps to `1..20`; additional file streams remain paused under backpressure until a writer slot is available. This does not cap aggregate audio bytes. |
| `ALLOW_SAMPLE_SHOW_FIXTURES` | Backend fixture tooling | Required as `true` before `npm run fixtures:shows` may write to a shared `dev`, `staging`, `test`, or production-labelled environment. Leave unset for normal runtime and local fixture creation. |
| `SAMPLE_SHOWS_CHAIN_ID` | Backend fixture tooling | Optional positive chain ID recorded on sample Shows campaigns. Falls back to `AA_CHAIN_ID`, then local Anvil `31337`. |
| `SAMPLE_SHOWS_ASSET_DIR` | Backend fixture tooling | Optional path to a reviewed sample Shows asset directory. Defaults to `backend/fixtures/show-campaigns/assets` when the command runs from `backend/`. |
| `LOG_FORMAT` | Backend | `json` or `pretty`. Selects the NestJS log format for the API and agent worker. `json` writes one structured JSON object per line with a Cloud Logging `severity` (and Error Reporting fields on errors); `pretty` is the coloured human format. Unset defaults to `pretty` on an interactive terminal and `json` otherwise; unknown values behave as unset. Deployed containers should leave it unset or set `json`. See the [observability contract](../operations/production_observability_contract.md). |

> Seeded Shows images live in storage and only refresh when `fixtures:shows`
> re-runs — deploying backend code alone does not update them. Run the seed after
> each backend deploy that changes Show fixtures: see
> [`seed-sample-shows.md`](./seed-sample-shows.md) (`make seed-shows` locally,
> `make seed-shows-remote` for a deployed env via a Cloud Run Job).
| `PAYMENT_BASE_SEPOLIA_ETH_FAUCET_URL` | Backend | Optional Base Sepolia test ETH faucet URL. When set and no full funding JSON is provided, `/payments/funding-options` exposes a testnet ETH faucet action |
| `PAYMENT_BASE_SEPOLIA_ETH_FAUCET_PROVIDER` | Backend | Optional display name for the configured Base Sepolia ETH faucet |
| `PAYMENT_BASE_SEPOLIA_USDC_FAUCET_URL` | Backend | Optional Base Sepolia Circle USDC faucet URL. When set and no full funding JSON is provided, `/payments/funding-options` exposes a testnet USDC faucet action |
| `PAYMENT_BASE_SEPOLIA_USDC_FAUCET_PROVIDER` | Backend | Optional display name for the configured Base Sepolia USDC faucet; defaults to `Circle` |
| `PAYMENT_DEV_FAUCET_ENABLED` | Backend | Enables local-only payment funding endpoints. Must be `true` only on local Anvil |
| `PAYMENT_DEV_ARTIFACT_PATH` | Backend | Optional path to the generated local payment artifact. Defaults to `contracts/deployments/local-payments.json` |
| `PAYMENT_DEV_FUNDER_ADDRESS` | Backend | Local Anvil unlocked account used to send mock-token mint transactions for `POST /payments/dev/fund` |
| `PAYMENT_USDC_ADDRESS` | Contracts | Optional deployed USDC token address configured into the protocol payment asset registry during contract deployment |
| `PAYMENT_WETH_ADDRESS` | Contracts | Optional deployed WETH token address configured into the protocol payment asset registry during contract deployment |
| `PAYMENT_ENABLE_WETH` | Contracts | Enables WETH in the deployed payment asset registry when `PAYMENT_WETH_ADDRESS` is set. Defaults to `false` |
| `STAKE_USDC_AMOUNT` | Contracts | Optional USDC-denominated content-protection stake amount per release track, in USDC base units, configured when `PAYMENT_USDC_ADDRESS` is set. Defaults to `5000000` (5 USDC) |
| `STAKE_ASSET_ADDRESS` | Contracts | Optional ERC-20 address for `make sync-content-protection-stablecoin-stake`; falls back to `PAYMENT_USDC_ADDRESS` |
| `STAKE_ASSET_AMOUNT` | Contracts | Optional ERC-20 stake amount for `make sync-content-protection-stablecoin-stake`; falls back to `STAKE_USDC_AMOUNT`, then `5000000` |
| `STAKE_ASSET_SYMBOL` | Contracts | Optional display label for `make sync-content-protection-stablecoin-stake`; defaults to `USDC` |
| `PAYMENT_ETH_USD_FEED` | Contracts | Optional Chainlink-compatible ETH/USD feed address wrapped by the deployed oracle adapter |
| `PAYMENT_USDC_USD_FEED` | Contracts | Optional Chainlink-compatible USDC/USD feed address wrapped by the deployed oracle adapter |
| `PAYMENT_ORACLE_MAX_STALENESS` | Contracts | Maximum accepted feed age in seconds for deployed oracle adapters. Defaults to `86400` |
| `NEXT_PUBLIC_PAYMENT_ASSETS_JSON` | Frontend | Public mirror of local/deployed payment asset metadata for client-side display |
| `NEXT_PUBLIC_PAYMENT_DEFAULT_ASSET` | Frontend | Public default payment asset id for client-side display |
| `HUMAN_VERIFICATION_PROVIDER` | Backend | `mock`, `passport`, or `worldcoin`; defaults to `mock` locally. Production requires `passport` or `worldcoin` (see Production Start-up Guards). |
| `HUMAN_VERIFICATION_REQUIRED_REPORTS` | Backend | Report count threshold that triggers proof-of-humanity gating |
| `CURATOR_REPUTATION_DECAY_DAYS` | Backend | Days per inactivity decay window for curator effective score |
| `CURATOR_REPUTATION_DECAY_POINTS` | Backend | Reputation points removed per decay window |
| `GITCOIN_PASSPORT_API_KEY` | Backend | API key for Passport score lookups |
| `GITCOIN_PASSPORT_SCORER_ID` | Backend | Passport scorer used for curator verification |
| `GITCOIN_PASSPORT_THRESHOLD` | Backend | Minimum Passport score treated as verified |
| `WORLD_ID_APP_ID` | Backend | World ID app identifier for verify calls |
| `WORLD_ID_ACTION` | Backend | World ID action string used by the verification payload |
| `WORLD_ID_API_URL` | Backend | Optional override for the World ID verification base URL |
| `WORLD_ID_VERIFICATION_LEVEL` | Backend | Lowest accepted World ID level: `device`, `document`, `secure_document` or `orb` (default `orb`). Weaker proofs are refused. |
| `INTERNAL_SERVICE_KEY` | Backend + internal workers | Shared secret for backend-originated privileged requests and Demucs callback authentication; required in production for internal worker callbacks |
| `STEM_WATCHDOG_TIMEOUT_MS` | Backend | Optional timeout before active stem-processing tracks are failed as stale; defaults to `900000` locally |
| `STEM_WATCHDOG_INTERVAL_MS` | Backend | Optional watchdog sweep interval for stale stem-processing tracks; defaults to `60000` locally |
| `X402_REFUND_DUE_ALERT_INTERVAL_MS` | Backend | Optional sweep interval for the x402 `refund_due` reconciliation watchdog (#1506); defaults to `900000` (15 min) |
| `X402_REFUND_DUE_ALERT_AFTER_HOURS` | Backend | Optional age threshold before an unresolved `refund_due` x402 settlement alerts operators via `x402.refund_due_stale`; defaults to `2` hours. Alerts fan out to `OPERATOR_ADDRESSES` / `ADMIN_ADDRESSES` |
| `BACKEND_RUNTIME_MODE` | Backend | Role of a backend process, one image for all (#1608). `combined` (default; also used for an unset or unrecognised value, with one logged warning) serves HTTP and runs every background loop, exactly as before the flag. `api` serves HTTP and starts no background loop (indexers, reconcilers, watchdogs, refresh timers, BullMQ processors, the Pub/Sub stem-results subscription), so it can scale to zero. `worker` runs those loops and answers only `/health`; every other path is `404`. A worker needs the same configuration as the API plus this value, and must be running before an API instance is switched to `api`. The `ENABLE_*` flags still decide whether each indexer is on. Loop inventory and cut-over notes: [Backend runtime modes](../features/backend_runtime_modes.md) |
| `ENABLE_CONTRACT_INDEXER` | Backend | Enables background contract event indexing when set to `true`; deployed environments should only enable it when contract addresses are configured |
| `INDEXER_POLL_INTERVAL_MS` | Backend | Optional contract indexer poll interval in milliseconds; defaults to `5000` |
| `INDEXER_LEASE_TTL_MS` | Backend | Optional contract indexer lease TTL in milliseconds (#2360): one database-clock lease per chain elects the only process that polls and advances the cursor, and fences stale holders by epoch. Defaults to the greater of `30000` or three times `INDEXER_POLL_INTERVAL_MS`, accepts `5000`–`300000`, and when explicitly set must exceed twice the poll interval. Expiry bounds crash takeover latency. Needs no deploy configuration beyond the migration |
| `ENABLE_SHOWS_ESCROW_INDEXER` | Backend | Enables the `ShowCampaignEscrow` event indexer + on-chain campaign/pledge reconciliation (#948) when `true`; only enable once the current address and any legacy `SHOW_CAMPAIGN_ESCROW_INDEXER_TARGETS` are configured. Watches the chain from `INDEXER_CHAIN_ID`/`CHAIN_ID`. Each chain/address target uses a database-clock lease and fencing epoch, so lease-aware backend revisions can autoscale safely (#1567) |
| `SHOWS_ESCROW_INDEXER_POLL_INTERVAL_MS` | Backend | Optional Shows escrow indexer poll interval in milliseconds; defaults to `5000` |
| `SHOWS_ESCROW_LEASE_TTL_MS` | Backend | Optional per-target lease TTL in milliseconds; defaults to the greater of `30000` or three times `SHOWS_ESCROW_INDEXER_POLL_INTERVAL_MS`, accepts `5000`–`300000`, and when explicitly set must exceed twice the poll interval. Database time is authoritative; expiry bounds crash takeover latency |
| `SHOWS_ESCROW_BLOCKS_PER_BATCH` | Backend | Optional Shows escrow indexer block batch size; defaults to `1000`. An upper bound: when the RPC provider rejects an `eth_getLogs` range as too large, the indexer shrinks its window for the rest of the process (to the stated limit, else by halving) and retries the same block (#2218) |
| `SHOWS_ESCROW_MAX_BATCHES_PER_CYCLE` | Backend | Optional Shows escrow indexer max batches per poll cycle; defaults to `20` |
| `INDEXER_BLOCKS_PER_BATCH` | Backend | Optional maximum block range fetched per indexer batch; defaults to `1000`. An upper bound: the contract indexer adapts to a smaller provider `eth_getLogs` range limit at run time, as described for `SHOWS_ESCROW_BLOCKS_PER_BATCH` (#2218) |
| `INDEXER_MAX_BATCHES_PER_CYCLE` | Backend | Optional maximum indexer batches processed per poll cycle; defaults to `20` |
| `INDEXER_PROGRESS_LOG_LEVEL` | Backend | Optional progress log level for per-batch indexing messages: `silent`, `debug`, or `log`; defaults to `silent` |
| `SIGNUP_FAUCET_ENABLED` | Backend | Enables native ETH funding for newly registered wallets. Defaults to `false`; set `true` only in staging/testnet environments |
| `SIGNUP_FAUCET_AMOUNT_ETH` | Backend | Native ETH amount sent to new signup wallets when the faucet is enabled; defaults to `0.1`. `0` skips the ETH leg (for example when network fees are sponsored) |
| `SIGNUP_FAUCET_USDC_AMOUNT` | Backend | Welcome test USDC sent once per account (decimal dollars, e.g. `20`). Unset or `0` switches the leg off |
| `SIGNUP_FAUCET_USDC_TOKEN_ADDRESS` | Backend | Optional token for the USDC leg; falls back to `SHOWS_DEFAULT_PAYMENT_TOKEN_ADDRESS`, then `PAYMENT_USDC_ADDRESS` |
| `SIGNUP_FAUCET_DAILY_LIMIT` | Backend | Most accounts given welcome money per UTC day (default `25`); `0` pauses the faucet. The faucet only ever pays on test networks (Base Sepolia, Sepolia, local Anvil) |
| `SIGNUP_FAUCET_CHAIN_ID` | Backend | Optional faucet chain guard. When omitted, signup funding uses the active chain verified by the backend auth RPC |
| `SIGNUP_FAUCET_RPC_URL` | Backend | Optional faucet RPC override; otherwise resolves from the active chain (`BASE_SEPOLIA_RPC_URL`, `BASE_RPC_URL`, `SEPOLIA_RPC_URL`, `LOCAL_RPC_URL`) before falling back to `RPC_URL` |
| `SIGNUP_FAUCET_FUNDER_PRIVATE_KEY` | Backend secret | Optional faucet funding key; falls back to the deployer `PRIVATE_KEY`. Store in secret manager/GitHub environment secrets, never source |
| `SIGNUP_SEPOLIA_FAUCET_*` | Backend | Backward-compatible legacy aliases for the signup faucet variables above. Prefer `SIGNUP_FAUCET_*` for new environments; legacy chain ID is only a fallback when no active signup chain is available |
| `LANGFUSE_ENABLED` | Backend | Optional agent observability switch. Set to `true` only when Langfuse credentials and host are configured. Traces redact values by key name: passwords, secrets, tokens, keys, authorization, signatures, payment proofs and payment headers; a `...Sha256` digest of one is kept |
| `LANGFUSE_BASE_URL` | Backend | Langfuse base URL for trace ingestion. Required only when `LANGFUSE_ENABLED=true` |
| `LANGFUSE_HOST` | Backend | Backward-compatible alias for `LANGFUSE_BASE_URL` |
| `LANGFUSE_PUBLIC_KEY` | Backend secret | Langfuse public key for Basic Auth ingestion. Required only when tracing is enabled |
| `LANGFUSE_SECRET_KEY` | Backend secret | Langfuse secret key for Basic Auth ingestion. Store in secret manager/GitHub environment secrets, never source |
| `LANGFUSE_ENVIRONMENT` | Backend | Optional lowercase trace environment label; falls back to `NODE_ENV` when unset |
| `AGENT_RUNTIME` | Backend | AI DJ selection runtime. `adk` (default) lets the ADK model runtime choose adaptive batches, with the deterministic selector as fallback; any other value, such as `local`, uses the deterministic selector only. The Vertex, LangGraph and remote-worker runtimes were retired in #2754 |
| `AGENT_SESSION_HISTORY_LIMIT` | Backend | Optional number of most recent AI DJ sessions returned by `GET /agents/config/history`. Defaults to `5`, capped at `50`; invalid or non-positive values fall back to the default. Lifetime counts come from `GET /agents/config/history/summary` and are not limited |
| `AGENT_RECOMMENDATION_STRATEGY` | Backend | Optional AI DJ recommendation ranking strategy. Defaults to `deterministic`; set `model-assisted` to enable structured Gemini ranking when credentials are available. Unsupported values fall back to deterministic ranking |
| `AGENT_RECOMMENDATION_MODEL` | Backend | Optional model name for `model-assisted` recommendation ranking. Falls back to `VERTEX_AI_MODEL`, then the backend default model |
| `AGENT_RECOMMENDATION_MIN_CONFIDENCE` | Backend | Optional minimum model confidence for accepted model-assisted recommendation decisions. Defaults to `0.55`; lower-confidence selections are rejected by post-model guards |
| `AGENT_SEMANTIC_MIN_SIMILARITY` | Backend | Optional cosine-similarity floor (0–1) for the AI DJ's catalog-wide semantic retrieval (#2088). Defaults to `0.55`; out-of-range values are clamped and invalid ones fall back to the default. Neighbours below the floor are not candidates, so a request nothing in the catalog resembles still finds nothing. Under the `hybrid_rrf_v1` variant (#2242) the fixed floor is replaced by top-k plus a calibrated floor, `max(0.50, best score − 0.15)`, and this variable overrides the `0.50` absolute part. Only has an effect when `TRACK_EMBEDDING_PROVIDER` is enabled |
| `AGENT_SOUNDS_MIN_TRACKS` | Backend | Optional fewest playable, promotion-eligible tracks a genre family needs before `GET /agents/config/session/sounds` offers it as an AI DJ Sounds starter (#2249). Defaults to `3`; invalid values fall back to the default and values below `1` are raised to `1`. Playable means a ready or published release with clean content, a public rights route and a current stem; fully AI-generated tracks never count (ADR-BM-5). |
| `AGENT_SOUNDS_CACHE_TTL_MS` | Backend | Optional lifetime of the in-memory catalog aggregate behind the Sounds row (#2249). Defaults to `600000` (10 minutes); `0` recomputes on every request. Each backend instance keeps its own copy. Deployment wiring lives in `resonate-iac`, and neither value needs setting unless the defaults prove wrong. |
| `TRACK_EMBEDDING_PROVIDER` | Backend | Optional track text-embedding provider (#1452): `vertex`, `hash` or `disabled`. Defaults to `disabled`; Vertex calls are metered, so set `vertex` explicitly to opt in (it also needs a GCP project from `GCP_PROJECT_ID`, `GOOGLE_CLOUD_PROJECT` or `GCLOUD_PROJECT`). `vertex` calls Vertex AI through Application Default Credentials (the runtime identity needs Vertex AI user access); `hash` is a deterministic offline/local fallback stored as model `hash-v1` for development and tests; `disabled` turns embedding calls off (the AI DJ keeps its deterministic order and `similarTracks` uses its metadata fallback). An explicit `vertex` without a project, or an unknown value, resolves to `disabled` |
| `TRACK_EMBEDDING_MODEL` | Backend | Optional Vertex text-embedding model id. Defaults to `text-multilingual-embedding-002` (768 dimensions, matching `TrackEmbedding.vector(768)`). Changing it makes existing vectors stale under the new model id; re-run `POST /admin/embeddings/backfill` until `remaining` is 0 |
| `TRACK_EMBEDDING_LOCATION` | Backend | Optional Vertex AI region for embedding calls. Defaults to `us-central1`; the model must be available in the chosen region |
| `COMMUNITY_MODERATION_ASSIST_STRATEGY` | Backend | Optional moderation assist strategy for `/admin/community/moderation`. Defaults to `deterministic`; set `model-assisted` to enable model-backed summaries when `GOOGLE_AI_API_KEY` is present. Missing credentials, timeouts, malformed output, or unsupported values fall back to deterministic assist. Set `decision` (#2584, also needs `DECISION_CLIENT_ENABLED=true`) for triage on structured decision calls: a yes/no "needs human review", one category from a fixed set and a severity score. No model text reaches the admin, severity can be raised but never lowered, and any error, timeout, low confidence or out-of-range answer leaves the report marked as needing review. Advisory only: a human moderator still decides every action. The queue cap below applies to `decision` too; its timeout and concurrency come from the `DECISION_CLIENT_*` settings |
| `COMMUNITY_MODERATION_ASSIST_MODEL` | Backend | Optional model name for model-backed community moderation assist. Falls back to `VERTEX_AI_MODEL`, then the backend default model |
| `COMMUNITY_MODERATION_ASSIST_TIMEOUT_MS` | Backend | Optional timeout for model-backed community moderation assist. Defaults to `6000` and is clamped between `1000` and `30000` |
| `COMMUNITY_MODERATION_ASSIST_MAX_MODEL_REPORTS` | Backend | Optional cap on model-backed assists per moderation queue response. Defaults to `10`, accepts `0` for deterministic queue hydration, and is clamped to `25` |
| `COMMUNITY_MODERATION_ASSIST_CONCURRENCY` | Backend | Optional per-process concurrency cap for model-backed moderation assist calls. Defaults to `3` and is clamped between `1` and `5` |
| `TASTE_EDIT_PARSER_STRATEGY` | Backend | Optional taste-edit parser strategy for Settings "Tell us what you want more or less of" previews (#2006). Defaults to `deterministic`; set `model-assisted` to let a model read looser phrasing when `GOOGLE_AI_API_KEY` is present. The listener's bounded text (at most 500 characters) is sent to the model provider only in this mode and is never logged. Missing credentials, timeouts, malformed output, or unsupported values fall back to the deterministic parser, and every model item is re-validated against the allowed taste vocabulary |
| `TASTE_EDIT_PARSER_MODEL` | Backend | Optional model name for model-assisted taste edit parsing. Falls back to `VERTEX_AI_MODEL`, then the backend default model |
| `TASTE_EDIT_PARSER_TIMEOUT_MS` | Backend | Optional timeout for model-assisted taste edit parsing. Defaults to `4000` and is clamped between `1000` and `15000` |
| `CRATE_REQUEST_PARSER_STRATEGY` | Backend | Optional Crate Digger request parser (#1962). Defaults to `deterministic`; set `model-assisted` to let the configured Google AI model fill filters the deterministic parser left open. The deterministic result always wins the fields it set, model output is re-validated like client-edited filters, and any missing key, timeout or invalid output falls back to the deterministic result. Model-assisted mode sends the bounded request text (max 500 characters) to the model provider and needs `GOOGLE_AI_API_KEY`. |
| `CRATE_REQUEST_PARSER_MODEL` | Backend | Optional model id for model-assisted crate parsing. Falls back to `VERTEX_AI_MODEL`, then `gemini-3-flash-preview`. |
| `CRATE_REQUEST_PARSER_TIMEOUT_MS` | Backend | Optional timeout for one model-assisted crate parse. Defaults to `4000` and clamps to `1000..15000`; on timeout the deterministic result is used. |
| `TRACK_DESCRIPTOR_STRATEGY` | Backend | Track descriptor tagging (#2240): genre families, sub-genres, measured tempo/energy bands and vocal/instrumental, stored once per track. Defaults to `deterministic` (shared genre-family matcher plus a place lexicon, bands from full-mix audio features; no model call, no credentials). Set `model-assisted` to let the configured Google AI model also read the track's bounded title, genre and release title (one call per track, only when its content hash changed); needs `GOOGLE_AI_API_KEY`. Every model tag is re-validated against the genre-family vocabulary (unknown tags are kept as short free sub-genres), the model can never set a band or any other track column, and a missing key, timeout or malformed output falls back to the deterministic descriptor. Never used on the AI DJ pick path. Runs on `catalog.release_ready` (non-blocking) and in the `catalog:backfill-descriptors` script. Deployment wiring: resonate-iac#317. |
| `TRACK_DESCRIPTOR_MODEL` | Backend | Optional model id for model-assisted track tagging. Falls back to `CRATE_REQUEST_PARSER_MODEL`, then `VERTEX_AI_MODEL`, then `gemini-3-flash-preview`. Part of the descriptor content hash: changing it re-tags tracks. |
| `TRACK_DESCRIPTOR_TIMEOUT_MS` | Backend | Optional timeout for one model-assisted tagging call. Defaults to `4000` and clamps to `1000..15000`; on timeout the track gets the deterministic descriptor and is retried by a later backfill. |
| `TRACK_DESCRIPTOR_DAILY_CALL_BUDGET` | Backend | Optional cap on model tagging calls per UTC day and process for on-ingest tagging, and the default per-run cap of the backfill (`--max-model-calls` overrides it). Defaults to `500`. Over the cap tracks get the deterministic descriptor and one `catalog.track_descriptor.budget_exceeded` structured log per window is written (the alert hook). A track whose model descriptor is under 24 hours old is not re-tagged by the model even if its details changed. |
| `AGENT_SESSION_PARSER_STRATEGY` | Backend | Optional AI DJ session sentence parser (#2241). Defaults to `deterministic` in every environment: the Crate Digger rules plus catalog artist names (`like X`, `more X`, `X-style`). Set `model-assisted` to let the configured Google AI model read the part of a sentence the rules left unread (it runs only then); every model item is re-validated against the allowed vocabulary and the catalog, and a missing key, timeout or invalid output falls back to the rules. Separate from `CRATE_REQUEST_PARSER_STRATEGY`. Model-assisted mode sends the bounded sentence (max 500 characters) to the model provider and needs `GOOGLE_AI_API_KEY`. Deployment half: resonate-iac#318 |
| `AGENT_SESSION_PARSER_MODEL` | Backend | Optional model id for model-assisted session parsing. Falls back to `VERTEX_AI_MODEL`, then `gemini-3-flash-preview`. |
| `DECISION_CLIENT_ENABLED` | Backend | Master switch for structured decision calls (#2582): yes/no, pick-from-a-fixed-set and score-in-a-range answers behind one provider-neutral port. Off unless set to `true` **and** `GOOGLE_AI_API_KEY` is present; otherwise every call answers a typed `disabled` / `missing_api_key` reason and the caller uses its deterministic code. A feature also needs its own `*_STRATEGY=decision` before it calls the port. Bounded caller data (at most 8 KB per input, 64 KB per scoring call) is sent to the model provider only when on, and is never logged; failures log a fixed reason code. Money, payouts, upload rights and watermark gates never use it |
| `DECISION_CLIENT_MODEL` | Backend | Optional model id for decision calls. Falls back to `VERTEX_AI_MODEL`, then `gemini-3-flash-preview` |
| `DECISION_CLIENT_TIMEOUT_MS` | Backend | Optional per-call timeout in milliseconds (default `3000`, clamped to 500–15000). On timeout the provider call is cancelled and the caller gets `timeout` |
| `DECISION_CLIENT_MAX_CONCURRENT` | Backend | Optional number of decision calls in flight per backend instance (default `4`, max 32). There is no queue: one more call answers `over_capacity` at once |
| `AGENT_SESSION_PARSER_TIMEOUT_MS` | Backend | Optional timeout for one model-assisted session parse. Defaults to `4000`, clamps to `1000..15000`; the request is aborted and the rules-only result is used. |
| `AGENT_SESSION_PARSER_USER_DAILY_LIMIT` | Backend | Optional model calls per listener per UTC day for session parsing. Defaults to `30`. Over the limit the rules-only parse is used silently. Counted per server instance. |
| `AGENT_SESSION_PARSER_USER_BURST_LIMIT` | Backend | Optional model calls per listener per minute for session parsing. Defaults to `6`. Counted per server instance. |
| `AGENT_SESSION_PARSER_GLOBAL_DAILY_LIMIT` | Backend | Optional global daily circuit breaker on session-parser model calls. Defaults to `5000`. Counted per server instance. |
| `AGENT_ASK_DJ_ROUTER_STRATEGY` | Backend | Optional "Ask the DJ" router (#2773). Defaults to `rules` in every environment (the off switch): rules route every sentence. Set `model` to let the configured Google AI model route only the sentences the rules leave unclear; it picks an intent and topics from fixed lists and never writes an answer. Sends the bounded sentence (max 200 characters) to the model provider and needs `GOOGLE_AI_API_KEY`. Deployment half: resonate-iac#354 |
| `AGENT_ASK_DJ_ROUTER_MODEL` | Backend | Optional model id for Ask the DJ routing. Defaults to `gemini-3-flash-preview`. |
| `AGENT_ASK_DJ_ROUTER_TIMEOUT_MS` | Backend | Optional timeout for one routing call. Defaults to `2500`, clamps to `500..8000`; on timeout the rules' route is used. |
| `AGENT_ASK_DJ_USER_DAILY_LIMIT` | Backend | Optional Ask the DJ model calls per listener per UTC day. Defaults to `40`; over it the rules route silently. Counted per server instance. |
| `AGENT_ASK_DJ_USER_BURST_LIMIT` | Backend | Optional Ask the DJ model calls per listener per minute. Defaults to `8`. |
| `AGENT_ASK_DJ_GLOBAL_DAILY_LIMIT` | Backend | Optional global daily circuit breaker on Ask the DJ model calls. Defaults to `5000`. |
| `ARTIST_NOTE_ASSIST_STRATEGY` | Backend | Optional drafting assistant for artist notes (#2798). Defaults to `rules` in every environment (the off switch): notes are drafted from stored facts by rules. Set `model` to let the configured Google AI model rewrite the same stored facts into one note; a draft with a link or any number that is not a stored fact is rejected and the rules draft is used. Sends the track's stored facts (title, release, year, genre, label, featured artists, measured tempo, key and energy, descriptor families) to the model provider and needs `GOOGLE_AI_API_KEY`. Nothing is saved until the artist accepts. |
| `ARTIST_NOTE_ASSIST_MODEL` | Backend | Optional model id for note drafts. Defaults to `gemini-3-flash-preview`. |
| `ARTIST_NOTE_ASSIST_USER_DAILY_LIMIT` | Backend | Optional model drafts per user per UTC day. Defaults to `20`; over it the rules draft is used. Counted per server instance. |
| `ARTIST_NOTE_ASSIST_USER_BURST_LIMIT` | Backend | Optional model drafts per user per minute. Defaults to `5`. |
| `ARTIST_NOTE_ASSIST_GLOBAL_DAILY_LIMIT` | Backend | Optional global daily circuit breaker on note-draft model calls. Defaults to `1000`. |
| `RESONATE_DESKTOP_WEB_URL` | Desktop shell | Absolute web app URL loaded by the desktop shell. Defaults to `http://localhost:3001` for local development. Package commands bake this value into ignored `desktop/generated/runtime-config.json` so QA builds can be double-clicked |
| `RESONATE_DESKTOP_START_WEB` | Desktop shell | Set to `false` when `npm run desktop:dev` should connect to an already-running web app instead of starting `web/` |
| `RESONATE_DESKTOP_ALLOWED_ORIGINS` | Desktop shell | Optional comma-separated extra origins allowed to remain in-app. External origins open in the system browser |
| `RESONATE_DESKTOP_DEVTOOLS` | Desktop shell | Optional local debugging flag; set to `true` to open Chromium DevTools on launch |
| `DESKTOP_WEB_URL` | GitHub repository variable | Deployed web URL used by the `Desktop Release Artifacts` workflow when baking desktop packages from tags or manual runs. Manual workflow input `desktop_web_url` takes precedence |
| `DESKTOP_ALLOWED_ORIGINS` | GitHub repository variable | Optional comma-separated extra origins passed to `RESONATE_DESKTOP_ALLOWED_ORIGINS` during desktop artifact builds |
| `RELEASE_AUTOMATION_ENABLED` | GitHub repository variable | Safety switch for automatic Release Please pull-request updates after `main` changes. Leave unset/`false` until the release token and protected release environment are configured; manual preview remains available while disabled |
| `RELEASE_PLEASE_TOKEN` | GitHub Actions repository secret | Dedicated least-privilege token used only to create/update the Release Please version pull request. Never store the value in source |
| `SOFTWARE_RELEASE_TOKEN` | GitHub Actions secret in the protected `software-release` environment | Separate release-publisher credential used only after environment approval to create the immutable software tag and draft release. It must not be exposed to the automatic Release Please job |
| `RELEASE_TAG_RULESET_ID` | GitHub Actions variable in the protected `software-release` environment | Positive numeric ID of the active tag ruleset that includes `refs/tags/v*`, protects creation/deletion/non-fast-forward updates, and has an always-enabled bypass actor. The publish workflow fetches and validates it before creating a tag |
| `MILESTONE_TAG_RULESET_ID` | GitHub Actions variable in the protected `software-release` environment | Positive numeric ID of the active tag ruleset that includes `refs/tags/milestone-*`, protects creation/deletion/non-fast-forward updates, and has an always-enabled bypass actor. The publish workflow fetches and validates it before creating a tag |

The CI-built standalone frontend bundle includes glibc-linked Sharp binaries, so
the runtime defined by `web/Dockerfile.runtime` must provide the matching glibc
ABI. The deployable frontend job builds that runtime context and exercises a
real Sharp resize/WebP encode before the artifact is uploaded. The
image-optimizer TTL policy above is unchanged.

When an ingestion multipart request is rejected, the storage engine marks the
request terminal, destroys every active or queued file stream, and destroys
each active disk writer before removing the request directory. The writer
high-water mark is fixed at `65536` bytes, so post-rejection disk growth is
bounded by `INGESTION_MULTIPART_MAX_ACTIVE_WRITERS × 65536` bytes (256 KiB at
the default of four writers); no later chunks are accepted or written. The
bound covers bytes already handed to a writer when the rejection is observed,
not the bytes received before rejection.

## Production Start-up Guards

A production-tier deployment (`RESONATE_ENVIRONMENT_ID` names a `prod` tier)
refuses to start while it runs on a development default (#2660). The backend
lists every problem, naming each variable, and exits before it serves a
request. Staging, development and tests keep their defaults. `NODE_ENV` is not
the signal: every image sets it to `production`.

Run the same check before a rollout, against the configuration about to be
deployed:

```bash
npm run config:check -- --env production   # from backend/, source tree
npm run config:check:prod -- --env production   # from a built image
```

It exits `1` and lists the problems, or exits `0`.

| Variable | Required in production |
| --- | --- |
| `JWT_SECRET` | Set. |
| `HUMAN_VERIFICATION_PROVIDER` | `passport` or `worldcoin`. Unset means `mock`, which passes everyone. |
| `ENCRYPTION_SECRET` | Set, and different from `JWT_SECRET`, while content encryption is on with the AES provider (the default). Unset, the content key is derived from `JWT_SECRET`. |
| `MINT_AUTHORIZER_PRIVATE_KEY` | Set, and different from the deployer key `PRIVATE_KEY`. Unset, mint and attestation vouchers fall back to the deployer key. |
| `STORAGE_PROVIDER` | `gcs`. `local` (the default) keeps audio on the instance disk; the removed `ipfs` and `filecoin` values are refused. |
| `X402_SETTLEMENT_PRIVATE_KEY` | Unset. Nothing reads it since December 2026; a value left behind is a payout-wallet key held for no reason. |
| `AUTH_DEV_LOGIN_ENABLED`, `ENABLE_DEV_WIPE`, `SIGNUP_FAUCET_ENABLED`, `SIGNUP_SEPOLIA_FAUCET_ENABLED`, `NEXT_PUBLIC_MOCK_AUTH` | Unset or `false`. |

The web build refuses `NEXT_PUBLIC_MOCK_AUTH=true` when `NEXT_PUBLIC_ENV` is
`production` or `prod`, so a production web build must set `NEXT_PUBLIC_ENV`.
The agent worker entry point is not guarded; it does not serve sign-in,
storage or minting.

**Rotating `ENCRYPTION_SECRET` is not supported yet.** The AES provider derives
one key from the secret and stored content carries no key version, so changing
the secret makes earlier encrypted stems unreadable. Until a key version marker
and a re-encryption job exist, treat the secret as long-lived, keep it only in
the secret manager, and rotate it only together with re-uploading the affected
content.

## Product Surface Switches

One switch per surface where money moves or where generative AI runs (#2658).
The backend refuses the matching routes with `403 { code: "surface_disabled", surface }`,
and the web app reads `GET /config/surfaces` and hides the entry points, so hiding a
button is never the only protection. Values are read per request: a new revision
with a changed value takes effect without new code.

Default: on everywhere, except when `RESONATE_ENVIRONMENT_ID` names a `prod`
tier, where every switch is **off** unless set to `true`. `NODE_ENV` is not the
signal (every image sets it to `production`). Accepted values: `true`/`false`
(also `1`/`0`, `on`/`off`, `yes`/`no`); any other value counts as off.

| Variable | Surface | Refused routes when off |
|---|---|---|
| `SHOWS_PLEDGING_ENABLED` | Shows pledging. Campaign pages, interest signals and refunds stay available | `POST /shows/campaigns/:id/pledges/intent` |
| `PAID_COLLECTS_ENABLED` | Paid Punchline collects. Free collects stay available | `GET /punchline/moments/:id/collect/quote` |
| `STEM_PURCHASES_ENABLED` | Stem and licence buying, the Crate quote and purchase path | `GET /api/stems/:id/x402`, `POST /crates/:id/quote`, `POST /purchase-consents`; MCP `stem.quote`/`stem.download` answer `X402_DISABLED` |
| `WALLET_ENABLED` | The Wallet page, self-custody and budget-cap panels | `POST /wallet/fund`, `POST /wallet/budget`, `POST /wallet/provider` |
| `AGENT_PAYMENTS_ENABLED` | The agent storefront purchase tools | MCP `stem.quote`/`stem.download` answer `X402_DISABLED` |
| `AI_GENERATION_ENABLED` | AI generation and prompted remix drafts. Stem-mix renders (no AI) stay available | `POST /generation/create`, `/generation/complementary`, `/generation/artwork`; prompted remix drafts and AI parts answer `provider_disabled` (also requires `REMIX_GENERATION_ENABLED=true`) |
| `FEEDBACK_ENABLED` | "Tell us" feedback from signed-in people (#3034) | `POST /support/feedback` |
| `PERSONAL_UPLOADS_ENABLED` | Uploading your own music (#3081). Copies already online still play and can be removed | `POST /library/uploads` |
| `DISPUTES_ENABLED` | Navigation only (#2663): the Disputes item in the artist group | None; the page stays reachable by link |
| `COMMUNITY_ENABLED` | Navigation only (#2663): the artist Community tab and the Settings card | None |
| `SCENE_SCOUT_ENABLED` | Navigation only (#2663): Scene Scout cards in artist analytics | None |
| `SONIC_RADAR_ENABLED` | Navigation only (#2663): reserved for Sonic Radar entry points | None |
| `DESKTOP_APP_ENABLED` | Navigation only (#2663): the desktop app suggestion | None |

Routes that complete something already paid (pledge confirm and refund, paid
collect and x402 smart-account settlement, crate quote settle) stay open so an
in-flight payment is never stranded when a switch is turned off.

## Listeners' Own Music

Limits of [personal uploads](../features/personal_uploads.md) (#3081). Counted
in hours of music; about 86 MB of storage per hour at the streaming quality.
Lowering a value never deletes anything: listeners above it keep what they have
and cannot add more.

| Variable | Default | Meaning |
|---|---|---|
| `PERSONAL_UPLOAD_HOURS` | `10` | Hours of their own music one listener can keep online |
| `PERSONAL_UPLOAD_TOTAL_HOURS` | `500` | Hours kept online for all listeners together; above it new uploads answer `503 service_full` |

Finding the artist's release of a listener's song
([#3180](https://github.com/akoita/resonate/issues/3180)) needs no setting. The
backend image's `ffmpeg` must include Chromaprint for matching by sound; without
it the backend logs one warning and matches by recording code and names only.

| Variable | Default | Meaning |
|---|---|---|
| `LIBRARY_MATCH_STRATEGY` | `deterministic` | `model-assisted` lets the configured Google AI model read the doubtful pairs of names only. It can raise a doubt or drop it, never create a match. Sends the two titles, artists and albums (cut to 120 characters), never the account or the audio. Needs `GOOGLE_AI_API_KEY`; a missing key, timeout, budget limit or invalid answer leaves the doubt as it is |
| `LIBRARY_MATCH_MODEL` | `VERTEX_AI_MODEL`, then the built-in default | Model id for that reading |
| `LIBRARY_MATCH_TIMEOUT_MS` | `6000` | Timeout of one reading, clamped to `1000..15000` |
| `LIBRARY_MATCH_USER_DAILY_LIMIT` | `10` | Readings per listener per UTC day, counted per server instance |
| `LIBRARY_MATCH_GLOBAL_DAILY_LIMIT` | `2000` | Readings per UTC day for everyone, counted per server instance |

The files live in the stems bucket under the `personal/` prefix, which must
stay private like the rest of that bucket.

## Release-Gated Deployment Workflows

Ordinary CI validates source only. Image publication, deploy-manifest creation,
and non-production handoff use explicit release workflows and the exact source
SHA selected by an operator. The manual **Release Deployment** inputs are
`mode` (`preview` or `publish`), `release_kind` (`planned` or `on-demand`),
full `source_sha`, successful exact-SHA `ci_run_id`, `environment` (`dev` or
`staging`), canonical service selection (all four services by default), and `deploy`.
`dev` maps to `develop`; `staging` maps to `main`.

### Target GitHub environment configuration

The `dev` and `staging` GitHub environments are the publisher boundaries for
Release Deployment and Analytics Dataflow publication. Environment reviewers,
branch restrictions, wait timers, and approval rules are GitHub settings rather
than environment variables; configure and review them outside this document.

| Name | Location | Purpose |
| --- | --- | --- |
| `GCP_WIF_PROVIDER` | `dev`/`staging` GitHub environment secret | Workload Identity Federation provider used by GitHub Actions to authenticate to GCP. |
| `GCP_ARTIFACT_REGISTRY_SA_EMAIL` | `dev`/`staging` GitHub environment secret | Dedicated Cloud Build/Artifact Registry publisher service account. |
| `GCP_PROJECT_ID`, `GCP_REGION` | `dev`/`staging` GitHub environment variables | Target project and region; both are required by image and Analytics Dataflow publication. |
| `NEXT_PUBLIC_*` build variables | `dev`/`staging` GitHub environment variables | Frontend build configuration, including API, chain, contract, and optimizer values listed above. |
| `CI_FORCE_IMAGE_REBUILD` | Optional `dev`/`staging` GitHub environment variable | Set to `true` to bypass content-addressed image reuse for a release publication; leave unset to reuse unchanged image content safely. |
| `GCP_BILLING_QUOTA_PROJECT`, `GCP_CLOUD_BUILD_SOURCE_STAGING_DIR`, `GCP_CLOUD_BUILD_POLLING_INTERVAL_SECONDS` | Optional `dev`/`staging` variables | Cloud Build quota, source-staging, and polling overrides. |
| `ANALYTICS_DATAFLOW_ARTIFACT_REGISTRY_REPOSITORY`, `ANALYTICS_DATAFLOW_TEMPLATE_BUCKET`, `ANALYTICS_DATAFLOW_TEMPLATE_PREFIX`, `ANALYTICS_DATAFLOW_TEMPLATE_GCS_PATH` | Optional `dev`/`staging` variables | Analytics Dataflow image repository and Flex Template storage coordinates; the corresponding variable descriptions are listed above. |
| `RESONATE_IAC_DISPATCH_TOKEN` | Actions secret available to Deploy Handoff | Repository-dispatch credential for `akoita/resonate-iac`; used only when a successful release has `deploy=true`, never for image publication. |

Publish Analytics Dataflow Flex Template is `workflow_dispatch` only. Its
required full `source_sha` must equal the dispatch revision and use the matching
branch (`develop` for `dev`, `main` for `staging`). Deploy Handoff is reusable
via `workflow_call` only from a successful explicitly dispatched Release
Deployment run; its manual `workflow_dispatch` `release_run_id` path supports
retry and rollback without rebuilding. It has no `workflow_run` trigger, and
retries and rollbacks reuse the retained immutable manifest.

## Lyria Auth Modes

- Preferred for Cloud Run / GCE 30-second generation: set `LYRIA_PROJECT_ID`
  and `LYRIA_LOCATION` and let Application Default Credentials from the
  attached service account authenticate Vertex AI `lyria-002` requests.
- Longer-form Lyria 3 generation currently still uses the Google AI Studio /
  Gemini API path, so keep `GOOGLE_AI_API_KEY` configured when you want 1-3
  minute generations.
- Local / non-Vertex fallback: set `GOOGLE_AI_API_KEY` to use the Google AI
  Studio Gemini API path when ADC/Vertex is not available.

## Pub/Sub Auth Modes

- Local development: set `PUBSUB_EMULATOR_HOST` via `make dev-up`.
- Cloud Run / GCE: attach a service account and let Application Default
  Credentials resolve automatically.
- Other non-local environments: use Application Default Credentials via
  `GOOGLE_APPLICATION_CREDENTIALS` if metadata-server auth is not available.
- On-demand Demucs environments also need Cloud Run Job execution permission for
  the backend service account. `resonate-iac` grants this when
  `demucs_deployment_mode = "job"`.

If these variables are deployed through infrastructure, define them in
`resonate-iac` alongside the backend service environment configuration.

## Local x402 Profiles

Base Sepolia:

```env
NEXT_PUBLIC_CHAIN_ID=84532
NEXT_PUBLIC_RPC_URL=https://sepolia.base.org
RPC_URL=https://sepolia.base.org
X402_ENABLED=true
X402_NETWORK=eip155:84532
X402_FACILITATOR_URL=https://x402.org/facilitator
X402_PAYOUT_ADDRESS=<base-sepolia-wallet>
```

For deployed staging, keep the protocol chain and x402 chain aligned on Base
Sepolia: deploy the protocol contracts with `make deploy-base-sepolia`, copy the
resulting contract addresses into the `resonate-iac` environment config, and set
the backend and frontend chain variables to `84532`. This avoids the confusing
state where users see a Sepolia smart account in the app but x402 settlement
requires USDC at a different Base Sepolia address.

Base mainnet with AgentCash:

```env
X402_ENABLED=true
X402_NETWORK=eip155:8453
X402_FACILITATOR_URL=https://facilitator.payai.network
X402_PAYOUT_ADDRESS=<base-mainnet-wallet>
```

The backend refuses to boot with `X402_NETWORK=eip155:8453` unless
`X402_FACILITATOR_URL` is set explicitly, which prevents accidentally pairing
the Base mainnet flow with the default testnet facilitator.

Contract-backed x402 settlement is intentionally disabled by default. Enable it
only after the marketplace contract supports `buyFor`, the x402 asset matches
the listing `paymentToken`, and the settlement private key controls the same
wallet configured as `X402_PAYOUT_ADDRESS`.

## Funding and On-ramp UX

The wallet funding panel is driven by `GET /api/payments/funding-options`.
Funding options are metadata only; they must not change settlement logic.

Local Anvil uses the generated `contracts/deployments/local-payments.json`
artifact. `make payments-dev-up` / `contracts/scripts/update-local-payment-config.sh`
writes local-only endpoint actions for ETH, mock USDC, and WETH when WETH is
enabled. Those actions call `POST /api/payments/dev/fund`, which is guarded by
`PAYMENT_DEV_FAUCET_ENABLED=true` and must never be enabled in production.

Base Sepolia can use explicit JSON:

```env
PAYMENT_FUNDING_OPTIONS_JSON=[
  {
    "id": "base-sepolia-eth-faucet",
    "assetId": "base-sepolia:eth",
    "chainId": 84532,
    "kind": "testnet_faucet",
    "label": "Get Base Sepolia ETH",
    "description": "Use a configured testnet faucet to fund gas.",
    "provider": "Configured faucet",
    "url": "https://example.invalid/base-sepolia-eth",
    "requiresWallet": true
  },
  {
    "id": "base-sepolia-usdc-faucet",
    "assetId": "base-sepolia:usdc",
    "chainId": 84532,
    "kind": "testnet_faucet",
    "label": "Get Circle USDC",
    "description": "Use the configured Circle USDC testnet faucet.",
    "provider": "Circle",
    "url": "https://example.invalid/base-sepolia-usdc",
    "requiresWallet": true
  }
]
```

If `PAYMENT_FUNDING_OPTIONS_JSON` is omitted, the backend can synthesize Base
Sepolia transfer actions and faucet actions from:

```env
PAYMENT_BASE_SEPOLIA_ETH_FAUCET_URL=<configured-test-eth-faucet-url>
PAYMENT_BASE_SEPOLIA_USDC_FAUCET_URL=<configured-circle-usdc-faucet-url>
```

Production on-ramp and off-ramp providers are disabled by default. Enable them
only by adding provider-gated entries to `PAYMENT_FUNDING_OPTIONS_JSON`, scoped
to the eligible asset, chain, region, and provider:

```json
[
  {
    "id": "production-usdc-onramp",
    "assetId": "base:usdc",
    "chainId": 8453,
    "kind": "onramp",
    "label": "Buy USDC",
    "description": "Provider-gated fiat-to-USDC funding.",
    "provider": "Configured on-ramp",
    "region": "eligible regions only",
    "url": "https://provider.example/onramp",
    "requiresWallet": true
  },
  {
    "id": "production-usdc-offramp",
    "assetId": "base:usdc",
    "chainId": 8453,
    "kind": "offramp",
    "label": "Cash out USDC",
    "description": "Optional cash-out for eligible production users.",
    "provider": "Configured off-ramp",
    "region": "eligible regions only",
    "url": "https://provider.example/offramp",
    "requiresWallet": true
  }
]
```

Use `"disabledReason": "Provider not enabled in this environment"` for visible
but unavailable provider entries. Otherwise, omit unavailable providers entirely.

## Enabling Proof-of-Humanity Providers

The curator verification card enables providers dynamically from backend config.
If a provider is missing required credentials, it is shown as disabled in the UI.

### Local Development Defaults

Local development defaults to `mock` mode:

```env
HUMAN_VERIFICATION_PROVIDER=mock
HUMAN_VERIFICATION_MOCK_PROOF=resonate-human
```

This is why Gitcoin Passport and World ID appear disabled in an unconfigured
local environment.

### Enable Gitcoin Passport

1. Create or identify the Passport scorer you want to query.
2. Obtain the Passport API key for backend score lookups.
3. Set these backend env vars:

```env
HUMAN_VERIFICATION_PROVIDER=passport
GITCOIN_PASSPORT_API_KEY=...
GITCOIN_PASSPORT_SCORER_ID=...
GITCOIN_PASSPORT_THRESHOLD=20
```

4. Restart the backend.
5. Refresh the curator verification UI. Gitcoin Passport should now be selectable.

Notes:

- Passport verification is backend-driven. The frontend does not ask the user to
  paste a proof payload.
- The backend checks whether both `GITCOIN_PASSPORT_API_KEY` and
  `GITCOIN_PASSPORT_SCORER_ID` are present before exposing the provider.

### Enable World ID

1. Create a World ID app and action in the World developer dashboard.
2. Set these backend env vars:

```env
HUMAN_VERIFICATION_PROVIDER=worldcoin
WORLD_ID_APP_ID=...
WORLD_ID_ACTION=...
WORLD_ID_VERIFICATION_LEVEL=orb
```

3. Restart the backend.
4. Refresh the curator verification UI. World ID should now be selectable.

Notes:

- World ID verification expects the frontend/client to submit a proof JSON
  payload.
- The backend checks whether both `WORLD_ID_APP_ID` and `WORLD_ID_ACTION` are
  present before exposing the provider.

### Troubleshooting Disabled Providers

If a provider is shown as unavailable:

- Gitcoin Passport requires both `GITCOIN_PASSPORT_API_KEY` and
  `GITCOIN_PASSPORT_SCORER_ID`
- World ID requires both `WORLD_ID_APP_ID` and `WORLD_ID_ACTION`
- `HUMAN_VERIFICATION_PROVIDER` only sets the preferred default; it does not
  force-enable an unconfigured provider
- the mock provider is available only while `HUMAN_VERIFICATION_PROVIDER` is
  `mock` or unset; any other value turns it off, and wallets verified with the mock stop
  counting as verified (they verify again with the real provider)
- restart the backend after changing env vars
- if upstream requests hang, check `HUMAN_VERIFICATION_TIMEOUT_MS`

### Important Scope Note

These providers support **proof-of-humanity / anti-sybil checks for curators**.
They do **not** prove rights ownership for uploaded recordings.

## Operator Identity and Legal Pages

Resonate is software anyone can deploy, and whoever runs an instance is its
operator. The legal pages an instance serves are built from the templates in
[`../legal/`](../legal/README.md) with the operator's own values substituted at
publication time.

**None of these values belong in this repository.** They are deployment
configuration like any other, and for the reference deployment they live in
`resonate-iac`. There are no source-code defaults: an unset value must fail the
build rather than publish a placeholder or a guess.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_OPERATOR_LEGAL_NAME` | Registered name of the operating entity |
| `NEXT_PUBLIC_OPERATOR_LEGAL_FORM` | Legal form |
| `NEXT_PUBLIC_OPERATOR_SHARE_CAPITAL` | Share capital, where the jurisdiction requires it |
| `NEXT_PUBLIC_OPERATOR_REGISTERED_OFFICE` | Registered office address |
| `NEXT_PUBLIC_OPERATOR_REGISTRY_ID` | Trade register number and registry |
| `NEXT_PUBLIC_OPERATOR_CONTACT_EMAIL` | Published contact address |
| `NEXT_PUBLIC_OPERATOR_PUBLICATION_DIRECTOR` | Publication director, where required |
| `NEXT_PUBLIC_OPERATOR_HOSTING_PROVIDER` | Hosting provider's name and address, where required |
| `NEXT_PUBLIC_LEGAL_GOVERNING_LAW` | Law governing the terms |
| `NEXT_PUBLIC_LEGAL_JURISDICTION` | Courts with jurisdiction |
| `NEXT_PUBLIC_LEGAL_SUPERVISORY_AUTHORITY` | Data protection authority for complaints |
| `NEXT_PUBLIC_LEGAL_MINIMUM_AGE` | Minimum age to hold an account |
| `NEXT_PUBLIC_LEGAL_EFFECTIVE_DATE` | Date the published documents take effect |
| `NEXT_PUBLIC_LEGAL_RESPONSE_WINDOW` | Committed response time for a refund request |

These are `NEXT_PUBLIC_` because the pages that render them are public and
unauthenticated; every value is published to users by design. That is a reason
to keep them out of source control, not a reason to treat them as secrets —
they are public facts about a company, sourced from configuration so that a
different deployment publishes different facts.

`{{SERVICE_URL}}`, `{{ACCEPTED_PAYMENT_ASSETS}}`, `{{CHAIN_NAME}}` and
`{{CREDIT_CURRENCY}}` resolve from configuration that already exists — the site
URL, the payment asset registry, and the chain and credit settings documented
above. Do not add duplicates; `AGENTS.md` forbids redeclaring canonical
configuration.

The full placeholder registry, and which documents use which, is in
[`../legal/README.md`](../legal/README.md).
