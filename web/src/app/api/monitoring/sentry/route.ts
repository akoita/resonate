import { createReportBudget } from "../../../../lib/security/cspReport";
import { envelopeDsn, isSameSentryProject, parseSentryDsn } from "../../../../lib/monitoring/sentryPrivacy";

// Sentry "tunnel": the browser SDK posts its envelopes here, on our own
// origin, and this route forwards them to the one Sentry project the build
// was configured with. Why: the CSP needs no new origin, ad blockers don't
// drop error reports, and Sentry sees our server's address, not the
// visitor's IP. Anything addressed to another project is refused, so this
// can't be used as an open relay. See docs/operations/sentry_browser_trial.md.
export const dynamic = "force-dynamic";

// Replay segments are compressed and usually well under 100 KB.
const MAX_BODY_BYTES = 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 5_000;
const budget = createReportBudget(600, 60_000);

export async function POST(request: Request) {
  const configured = parseSentryDsn(process.env.NEXT_PUBLIC_SENTRY_DSN);
  if (!configured) return new Response(null, { status: 404 });

  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (declaredLength > MAX_BODY_BYTES) return new Response(null, { status: 413 });
  const body = new Uint8Array(await request.arrayBuffer());
  if (body.byteLength > MAX_BODY_BYTES) return new Response(null, { status: 413 });

  const target = parseSentryDsn(envelopeDsn(body));
  if (!target || !isSameSentryProject(target, configured)) return new Response(null, { status: 400 });
  // Same answer Sentry gives when over quota, so the SDK backs off.
  if (budget.take(1) === 0) return new Response(null, { status: 429 });

  try {
    const upstream = await fetch(configured.envelopeUrl, {
      method: "POST",
      body,
      headers: { "Content-Type": "application/x-sentry-envelope" },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    const retryAfter = upstream.headers.get("retry-after");
    const rateLimits = upstream.headers.get("x-sentry-rate-limits");
    const headers = new Headers();
    if (retryAfter) headers.set("Retry-After", retryAfter);
    if (rateLimits) headers.set("X-Sentry-Rate-Limits", rateLimits);
    return new Response(null, { status: upstream.status, headers });
  } catch {
    return new Response(null, { status: 502 });
  }
}
