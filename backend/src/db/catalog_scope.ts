import { AsyncLocalStorage } from "node:async_hooks";
import { Prisma } from "@prisma/client";

/**
 * Request-scoped catalog visibility (#2836).
 *
 * An operator can mark an artist's catalog `restricted`. While a request is
 * being served for a viewer without full catalog access, every read of the
 * catalog models below is narrowed to what that viewer may see. The scope is
 * entered by `CatalogScopeInterceptor` for HTTP requests only: workers, timers,
 * queue subscribers, webhooks and internal service callbacks run outside it and
 * read the whole catalog, as before.
 *
 * Filtering in the client instead of at each of the ~170 read sites means a new
 * listing cannot forget it. What it does not cover, and why that is acceptable:
 * - Nested `include`/`select` of a relation is not narrowed. A restricted
 *   release is unreachable as a root row, so its tracks and stems are too; the
 *   remaining case is a visible row that points at a restricted one (a public
 *   remix of a restricted source) and shows that source's title.
 * - Raw SQL is not narrowed. The raw catalog reads return ids that are then
 *   loaded through the models below, which drops the restricted ones.
 */
export interface CatalogScope {
  /** The verified caller, or null for a signed-out request. */
  viewerUserId: string | null;
  /** True when restricted content exists and this viewer may not see it. */
  restricted: boolean;
}

const storage = new AsyncLocalStorage<CatalogScope>();

export function runInCatalogScope<T>(scope: CatalogScope, fn: () => T): T {
  return storage.run(scope, fn);
}

/**
 * Runs `fn` reading the whole catalog whatever the caller, for work done on
 * the platform's behalf inside a request (analytics attribution) whose result
 * is shared with other viewers.
 */
export function runUnscoped<T>(fn: () => T): T {
  return storage.run({ viewerUserId: null, restricted: false }, fn);
}

export function currentCatalogScope(): CatalogScope | undefined {
  return storage.getStore();
}

/**
 * A short tag for keys of caches shared between viewers, so a result computed
 * for one audience is never served to the other. Empty when nothing is
 * restricted, which keeps every existing key unchanged.
 */
export function catalogScopeCacheTag(): string {
  const scope = storage.getStore();
  if (!scope?.restricted) return "";
  return scope.viewerUserId ? `:cv-u:${scope.viewerUserId}` : ":cv-public";
}

export const CATALOG_VISIBILITY_PUBLIC = "public";
export const CATALOG_VISIBILITY_RESTRICTED = "restricted";
export const CATALOG_VISIBILITIES = [CATALOG_VISIBILITY_PUBLIC, CATALOG_VISIBILITY_RESTRICTED] as const;
export type CatalogVisibility = (typeof CATALOG_VISIBILITIES)[number];

/** Artists a viewer without full access may see: public ones, plus their own. */
export function visibleArtistWhere(viewerUserId: string | null): Prisma.ArtistWhereInput {
  if (!viewerUserId) return { catalogVisibility: CATALOG_VISIBILITY_PUBLIC };
  return {
    OR: [
      { catalogVisibility: CATALOG_VISIBILITY_PUBLIC },
      { userId: viewerUserId },
      { managementOwnerUserId: viewerUserId },
    ],
  };
}

/**
 * A release is visible with its artist, or by itself when an operator opened
 * it to everyone (#3163). Opening a release does not show its artist row: the
 * uploading account stays hidden, and so does everything else it uploaded.
 */
export function visibleReleaseWhere(viewerUserId: string | null): Prisma.ReleaseWhereInput {
  return { OR: [{ openToEveryone: true }, { artist: { is: visibleArtistWhere(viewerUserId) } }] };
}

export function visibleTrackWhere(viewerUserId: string | null): Prisma.TrackWhereInput {
  return { release: { is: visibleReleaseWhere(viewerUserId) } };
}

export function visibleStemWhere(viewerUserId: string | null): Prisma.StemWhereInput {
  return { track: { is: visibleTrackWhere(viewerUserId) } };
}

/** The extra condition for one model, or null when the model is not catalog content. */
export function catalogVisibilityFilter(model: string, viewerUserId: string | null): Record<string, unknown> | null {
  switch (model) {
    case "Artist":
      return visibleArtistWhere(viewerUserId);
    case "Release":
      return visibleReleaseWhere(viewerUserId);
    case "Track":
      return visibleTrackWhere(viewerUserId);
    case "Stem":
      return visibleStemWhere(viewerUserId);
    case "StemListing":
      return { OR: [{ stemId: null }, { stem: { is: visibleStemWhere(viewerUserId) } }] };
    case "PunchlineDrop":
      return { artist: { is: visibleArtistWhere(viewerUserId) } };
    case "ShowCampaign":
    case "CommunityRoom":
      return { OR: [{ artistId: null }, { artist: { is: visibleArtistWhere(viewerUserId) } }] };
    default:
      return null;
  }
}

const SCOPED_READS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
]);

/** `where` with the visibility condition ANDed in, keeping every unique key at the top level. */
export function withCatalogVisibility(
  where: Record<string, unknown> | undefined,
  filter: Record<string, unknown>,
): Record<string, unknown> {
  if (!where) return { AND: [filter] };
  const existing = where.AND;
  const and = existing === undefined ? [] : Array.isArray(existing) ? existing : [existing];
  return { ...where, AND: [...and, filter] };
}

/** Narrows `args` for a read when the current request is restricted; otherwise returns them as they are. */
export function scopeCatalogRead(model: string | undefined, operation: string, args: any): any {
  const scope = storage.getStore();
  if (!scope?.restricted || !model || !SCOPED_READS.has(operation)) return args;
  const filter = catalogVisibilityFilter(model, scope.viewerUserId);
  if (!filter) return args;
  return { ...(args ?? {}), where: withCatalogVisibility(args?.where, filter) };
}

export const catalogScopeExtension = Prisma.defineExtension({
  name: "catalog-scope",
  query: {
    $allModels: {
      $allOperations({ model, operation, args, query }) {
        return query(scopeCatalogRead(model, operation, args));
      },
    },
  },
});
