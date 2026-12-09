/**
 * Sentry trial: the parts that decide what may leave the browser.
 *
 * Kept free of the Sentry SDK so it can be unit-tested and reused by the
 * tunnel route. The rules match `browserErrors.ts` (our own reporter):
 * no user id, no cookies, no query strings, a few reports per page.
 *
 * - `parseSentryDsn` reads the DSN once, so the tunnel only forwards to the
 *   one Sentry project this build was configured with.
 * - `scrubUrl` keeps the path of our own URLs (minus the query string) and
 *   only the origin of anyone else's: chain RPC and bundler URLs can carry an
 *   API key in their path or query.
 * - `scrubEvent` / `scrubBreadcrumb` apply that to everything an event or a
 *   breadcrumb carries, and drop user and request details the SDK may add.
 */

export const SENTRY_TUNNEL_PATH = "/api/monitoring/sentry";
export const MAX_SENTRY_EVENTS_PER_PAGE = 5;

export type SentryDsn = {
  publicKey: string;
  host: string;
  projectId: string;
  /** Where Sentry accepts envelopes for this project. */
  envelopeUrl: string;
};

/** Parses `https://<key>@<host>/<projectId>`. Returns null for anything else. */
export function parseSentryDsn(raw: string | undefined | null): SentryDsn | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !url.username || url.password) return null;
  const projectId = url.pathname.replace(/^\/+|\/+$/g, "");
  if (!/^\d+$/.test(projectId)) return null;
  // Only Sentry's own ingest hosts, so a wrong value can't turn the tunnel
  // into a relay to an arbitrary server.
  if (!/(^|\.)ingest(\.[a-z]{2})?\.sentry\.io$/.test(url.hostname)) return null;
  return {
    publicKey: url.username,
    host: url.host,
    projectId,
    envelopeUrl: `https://${url.host}/api/${projectId}/envelope/`,
  };
}

/**
 * The local viewer URL `sentry local run` passes in development. Only plain
 * http on this machine is accepted, so a stray value can't ship events
 * anywhere else.
 */
export function localSpotlightUrl(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    const localHosts = ["localhost", "127.0.0.1", "[::1]"];
    return url.protocol === "http:" && localHosts.includes(url.hostname) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** Reads a Sentry envelope's header (its first line) and returns its `dsn`. */
export function envelopeDsn(body: Uint8Array): string | null {
  const newline = body.indexOf(0x0a);
  const headerBytes = newline === -1 ? body : body.subarray(0, newline);
  try {
    const header = JSON.parse(new TextDecoder().decode(headerBytes)) as { dsn?: unknown };
    return typeof header.dsn === "string" ? header.dsn : null;
  } catch {
    return null;
  }
}

/** Same project? Host, project id and public key must all match. */
export function isSameSentryProject(a: SentryDsn, b: SentryDsn): boolean {
  return a.host === b.host && a.projectId === b.projectId && a.publicKey === b.publicKey;
}

/**
 * Our own URLs keep their path (no query or fragment). Anything else is cut to
 * its origin. Relative URLs are treated as ours. Unparseable values become "".
 */
export function scrubUrl(value: string | undefined, ownOrigins: readonly string[]): string {
  if (!value) return "";
  let url: URL;
  try {
    url = new URL(value, "relative://own");
  } catch {
    return "";
  }
  if (url.protocol === "relative:") return url.pathname;
  if (ownOrigins.includes(url.origin)) return `${url.origin}${url.pathname}`;
  if (url.protocol === "http:" || url.protocol === "https:") return url.origin;
  // chrome-extension://, blob:, data: and the like say nothing useful.
  return `${url.protocol}`;
}

type Frame = { filename?: string; abs_path?: string };
type ExceptionValue = { stacktrace?: { frames?: Frame[] } };
type MinimalEvent = {
  user?: unknown;
  request?: { url?: string; headers?: unknown; cookies?: unknown; query_string?: unknown; data?: unknown };
  exception?: { values?: ExceptionValue[] };
  breadcrumbs?: MinimalBreadcrumb[];
  tags?: Record<string, unknown>;
  transaction?: string;
};
type MinimalBreadcrumb = { category?: string; message?: string; data?: Record<string, unknown> };

const URL_KEYS = ["url", "from", "to"] as const;

export function scrubBreadcrumb<T extends MinimalBreadcrumb>(crumb: T, ownOrigins: readonly string[]): T | null {
  // Console messages can hold anything the app logged (ids, addresses).
  if (crumb.category === "console") return null;
  if (crumb.data) {
    const data = { ...crumb.data };
    for (const key of URL_KEYS) {
      if (typeof data[key] === "string") data[key] = scrubUrl(data[key] as string, ownOrigins);
    }
    // Request/response bodies and sizes are not needed to debug a crash.
    delete data.request_body_size;
    delete data.response_body_size;
    crumb = { ...crumb, data };
  }
  // A click breadcrumb's message is a CSS selector; it may include text.
  if (crumb.category === "ui.click" || crumb.category === "ui.input") {
    crumb = { ...crumb, message: crumb.message?.replace(/\[[^\]]*\]/g, "").slice(0, 200) };
  }
  return crumb;
}

export function scrubEvent<T extends MinimalEvent>(event: T, ownOrigins: readonly string[]): T {
  const next: T = { ...event };
  delete next.user;
  if (next.request) {
    next.request = { url: scrubUrl(next.request.url, ownOrigins) };
  }
  if (next.exception?.values) {
    next.exception = {
      ...next.exception,
      values: next.exception.values.map((value) => ({
        ...value,
        stacktrace: value.stacktrace
          ? {
              ...value.stacktrace,
              frames: value.stacktrace.frames?.map((frame) => ({
                ...frame,
                filename: frame.filename ? stripQuery(frame.filename) : frame.filename,
                abs_path: frame.abs_path ? stripQuery(frame.abs_path) : frame.abs_path,
              })),
            }
          : value.stacktrace,
      })),
    };
  }
  if (next.breadcrumbs) {
    next.breadcrumbs = next.breadcrumbs
      .map((crumb) => scrubBreadcrumb(crumb, ownOrigins))
      .filter((crumb): crumb is MinimalBreadcrumb => crumb !== null);
  }
  if (typeof next.transaction === "string") next.transaction = stripQuery(next.transaction);
  return next;
}

type MinimalSpan = { name: string; attributes: Record<string, unknown> };

/**
 * Spans (page loads, Web Vitals, fetches) carry the requested URL in their
 * attributes. Apply the same URL rule as for breadcrumbs, and drop the parts
 * that would bring a foreign path or any query string back.
 */
export function scrubSpan<T extends MinimalSpan>(span: T, ownOrigins: readonly string[]): T {
  const attributes = { ...span.attributes };
  let foreign = false;
  for (const key of ["url.full", "http.url", "url"]) {
    const value = attributes[key];
    if (typeof value !== "string") continue;
    const scrubbed = scrubUrl(value, ownOrigins);
    if (/^https?:\/\//.test(value) && !ownOrigins.some((origin) => scrubbed.startsWith(origin))) foreign = true;
    attributes[key] = scrubbed;
  }
  delete attributes["url.query"];
  delete attributes["http.query"];
  if (typeof attributes["url.path"] === "string") {
    if (foreign) delete attributes["url.path"];
    else attributes["url.path"] = stripQuery(attributes["url.path"] as string);
  }
  const name = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) /.test(span.name)
    ? span.name.replace(/ (\S+)$/, (_, target: string) => ` ${/^https?:/.test(target) ? scrubUrl(target, ownOrigins) : stripQuery(target)}`)
    : /^https?:\/\//.test(span.name)
      ? scrubUrl(span.name, ownOrigins)
      : stripQuery(span.name);
  return { ...span, name, attributes };
}

function stripQuery(value: string): string {
  return value.replace(/[?#].*$/, "");
}

/** At most `limit` error events per page load, so one loop can't spend the month's quota. */
export function createPageEventBudget(limit = MAX_SENTRY_EVENTS_PER_PAGE) {
  let sent = 0;
  return () => {
    if (sent >= limit) return false;
    sent += 1;
    return true;
  };
}
