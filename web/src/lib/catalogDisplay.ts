// Catalog display helpers live in shared client code; this file binds the web API origin.
import { getReleaseArtworkUrl, type Release } from "./api";
import {
  flattenCatalogStems as flattenStems,
  getCatalogReleaseArtworkUrl as artworkUrlFor,
  type CatalogStemSummary,
} from "../shared/catalog/catalogDisplay";

export * from "../shared/catalog/catalogDisplay";

/** Cover URL for a public catalog release: the explicit artwork URL, else the
 *  canonical (revisioned) artwork endpoint when the release stores artwork. */
export function getCatalogReleaseArtworkUrl(release: Release): string | undefined {
  return artworkUrlFor(release, getReleaseArtworkUrl);
}

export function flattenCatalogStems(releases: Release[]): CatalogStemSummary[] {
  return flattenStems(releases, getReleaseArtworkUrl);
}
