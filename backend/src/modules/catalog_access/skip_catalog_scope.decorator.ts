import { SetMetadata } from "@nestjs/common";

export const SKIP_CATALOG_SCOPE_KEY = "catalog:skipScope";

/**
 * Serves this route (or every route of a controller) without catalog
 * visibility scoping (#2836). For machine callers that act on the whole
 * catalog (payment webhooks, internal service callbacks) and for media byte
 * routes that browsers fetch without a token (`<audio>`, `<img>`): those are
 * addressed by unguessable ids that only a scoped listing hands out.
 */
export const SkipCatalogScope = () => SetMetadata(SKIP_CATALOG_SCOPE_KEY, true);
