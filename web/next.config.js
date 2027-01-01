// #2660: a production build refuses development switches such as mock auth.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- next.config.js is CJS
require("./src/lib/build/productionBuildGuard.cjs").assertProductionBuild(process.env);
// eslint-disable-next-line @typescript-eslint/no-require-imports -- next.config.js is CJS
const { securityHeaders } = require("./src/lib/build/securityHeaders.cjs");
// eslint-disable-next-line @typescript-eslint/no-require-imports -- next.config.js is CJS
const { legalBuildInputs } = require("./src/lib/build/legalBuildInputs.cjs");

/** @type {import('next').NextConfig} */
const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000";
const apiOrigin = new URL(apiUrl);
const apiBasePath = apiOrigin.pathname.replace(/\/+$/, "");
const localImageOptimizerHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
// Accommodate high-resolution square cover art while bounding Sharp decompression.
const MAX_RELEASE_ARTWORK_INPUT_PIXELS = 4096 * 4096;
const IMAGE_OPTIMIZER_MINIMUM_CACHE_TTL_DEFAULT = 0;
const IMAGE_OPTIMIZER_MINIMUM_CACHE_TTL_MIN = 0;
const IMAGE_OPTIMIZER_MINIMUM_CACHE_TTL_MAX = 86400;
const IMAGE_OPTIMIZER_SHARP_CONCURRENCY_DEFAULT = 1;
const IMAGE_OPTIMIZER_SHARP_CONCURRENCY_MIN = 1;
const IMAGE_OPTIMIZER_SHARP_CONCURRENCY_MAX = 4;

function parseIntegerEnv(rawValue, defaultValue, min, max) {
  if (typeof rawValue !== "string" || rawValue.trim() === "") {
    return defaultValue;
  }
  const value = Number(rawValue);
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    return defaultValue;
  }
  return Math.min(max, Math.max(min, value));
}

const imageOptimizerMinimumCacheTTL = parseIntegerEnv(
  process.env.IMAGE_OPTIMIZER_MINIMUM_CACHE_TTL,
  IMAGE_OPTIMIZER_MINIMUM_CACHE_TTL_DEFAULT,
  IMAGE_OPTIMIZER_MINIMUM_CACHE_TTL_MIN,
  IMAGE_OPTIMIZER_MINIMUM_CACHE_TTL_MAX,
);
const imageOptimizerSharpConcurrency = parseIntegerEnv(
  process.env.IMAGE_OPTIMIZER_SHARP_CONCURRENCY,
  IMAGE_OPTIMIZER_SHARP_CONCURRENCY_DEFAULT,
  IMAGE_OPTIMIZER_SHARP_CONCURRENCY_MIN,
  IMAGE_OPTIMIZER_SHARP_CONCURRENCY_MAX,
);

// Build-time identity exposed in the in-app About modal. Prefer the
// CI-provided SHA (GitHub Actions / Vercel) so container builds without
// git history still show a useful value; fall back to local git, then
// empty string. APP_VERSION is read from package.json so a single bump
// flows through.
function readCommitSha() {
  const fromEnv =
    process.env.NEXT_PUBLIC_COMMIT_SHA ||
    process.env.GITHUB_SHA ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.CI_COMMIT_SHA;
  if (fromEnv) return String(fromEnv).slice(0, 7);
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- next.config.js is CJS
    const { execSync } = require("child_process");
    return execSync("git rev-parse --short HEAD", {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return "";
  }
}
// eslint-disable-next-line @typescript-eslint/no-require-imports -- next.config.js is CJS
const appVersion = require("./package.json").version || "";
const commitSha = readCommitSha();

// Sentry trial: with a DSN, the build also writes source maps so errors can
// be shown against the real code. They are uploaded to Sentry at release time
// and removed before the image is built (.github/scripts/
// prepare-frontend-runtime-context.sh), so visitors never download them.
const sentrySourceMaps = Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN);

const nextConfig = {
  output: "standalone",
  productionBrowserSourceMaps: sentrySourceMaps,
  // Don't advertise the framework in every response.
  poweredByHeader: false,
  images: {
    remotePatterns: [
      {
        protocol: apiOrigin.protocol.slice(0, -1),
        hostname: apiOrigin.hostname,
        port: apiOrigin.port,
        pathname: `${apiBasePath}/catalog/releases/*/artwork`,
        search: "",
      },
      {
        protocol: apiOrigin.protocol.slice(0, -1),
        hostname: apiOrigin.hostname,
        port: apiOrigin.port,
        pathname: `${apiBasePath}/catalog/releases/*/artwork/v*`,
        search: "",
      },
      {
        protocol: apiOrigin.protocol.slice(0, -1),
        hostname: apiOrigin.hostname,
        port: apiOrigin.port,
        pathname: `${apiBasePath}/shows/campaigns/*/visuals/*`,
        search: "",
      },
      {
        protocol: apiOrigin.protocol.slice(0, -1),
        hostname: apiOrigin.hostname,
        port: apiOrigin.port,
        pathname: `${apiBasePath}/shows/campaigns/*/visuals/*/v*`,
        search: "",
      },
    ],
    dangerouslyAllowLocalIP: localImageOptimizerHosts.has(apiOrigin.hostname),
    minimumCacheTTL: imageOptimizerMinimumCacheTTL,
    maximumRedirects: 0,
  },
  env: {
    NEXT_PUBLIC_APP_VERSION: appVersion,
    NEXT_PUBLIC_COMMIT_SHA: commitSha,
    // Read by src/lib/legalDocuments.ts, on the server only.
    LEGAL_BUILD_INPUTS: legalBuildInputs(process.env, `${__dirname}/../docs/legal`),
  },
  experimental: {
    cssChunking: 'strict',  // Only load CSS for components actually rendered
    imgOptMaxInputPixels: MAX_RELEASE_ARTWORK_INPUT_PIXELS,
    imgOptConcurrency: imageOptimizerSharpConcurrency,
  },
  turbopack: {
    root: __dirname,
  },
  // Marketplace and Crate Digger became one destination (#2032), and the AI DJ
  // moved into Home and Settings. Old URLs keep working; they are temporary
  // (non-permanent) redirects while the new layout settles. Staff pages redirect
  // in src/proxy.ts, after the role check.
  // Browser security headers on every route; see securityHeaders.cjs for
  // what each one does and why the script policy is report-only for now.
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders(process.env) },
      // The browser must re-check the service worker on every visit so a new
      // deploy's worker (and its cache rules) takes over promptly.
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      { source: "/marketplace", destination: "/crates?tab=stems", permanent: false },
      { source: "/marketplace/manage", destination: "/artist/listings", permanent: false },
      { source: "/agent", destination: "/dj", permanent: false },
    ];
  },
  async rewrites() {
    return [
      // ZeroDev passkey proxy is handled by /api/zerodev/[...slug]/route.ts
      // which routes to either self-hosted (NestJS) or ZeroDev based on slug
      {
        source: "/api/bundler/:path*",
        destination: "http://localhost:4337/:path*",
      },
      {
        source: "/api/metadata/:path*",
        destination: `${apiUrl}/metadata/:path*`,
      },
      {
        source: "/api/encryption/:path*",
        destination: `${apiUrl}/encryption/:path*`,
      },
      {
        source: "/api/stem-pricing/:path*",
        destination: `${apiUrl}/api/stem-pricing/:path*`,
      },
    ];
  },
};

// i18n (#838): next-intl reads its per-request config (locale and messages)
// from src/i18n/request.ts. See docs/features/internationalization.md.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- next.config.js is CJS
const createNextIntlPlugin = require("next-intl/plugin");
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

module.exports = withNextIntl(nextConfig);
