import { genreFamilyById } from "../recommendations/genre_families";

/**
 * Catalog genre coverage (#2777): how much of the playable catalog the AI DJ
 * can place in a genre family from its stored descriptor.
 *
 * The audio-embedding spike (docs/research/2026-10-24-audio-embedding-spike.md)
 * found that audio evidence helps only where text gives no family, or only a
 * generic one ("World", "African"), and asked for the real share of such tracks
 * before re-opening. This module is pure: the service loads one row per
 * playable track and this turns the rows into counts and shares, by catalog
 * source (the release's `rightsSourceType`). Only counts leave it, never titles
 * or genre text.
 */

export type DescriptorCoverageBucket =
  /** No stored descriptor yet: the tagger has not run for this track. */
  | "untagged"
  /** A descriptor with no genre family at all. */
  | "noFamily"
  /** Only broad families (world, african, electronic, latin). */
  | "genericOnly"
  /** At least one narrow family (hip-hop, jazz, afrobeats…). */
  | "knownFamily";

export const DESCRIPTOR_COVERAGE_BUCKETS: readonly DescriptorCoverageBucket[] = [
  "untagged",
  "noFamily",
  "genericOnly",
  "knownFamily",
];

/**
 * The spike's trigger (a): "more than a few percent of tracks end with no
 * descriptor family". Read here as more than 5% of tagged playable tracks.
 */
export const DESCRIPTOR_COVERAGE_REOPEN_SHARE = 0.05;

/** Label for releases with no recorded source. */
export const UNKNOWN_CATALOG_SOURCE = "unknown";

export interface DescriptorCoverageRow {
  /** The release's `rightsSourceType`, or null. */
  source: string | null;
  /** The stored descriptor's families, or null when the track has none. */
  families: readonly string[] | null;
}

export interface DescriptorCoverageCounts {
  tracks: number;
  untagged: number;
  noFamily: number;
  genericOnly: number;
  knownFamily: number;
  /** Tagged tracks with no family, out of tagged tracks; null with none tagged. */
  noFamilyShare: number | null;
  /** Tagged tracks with no family or a generic one only; null with none tagged. */
  noOrGenericShare: number | null;
}

export interface DescriptorCoverageReport {
  schemaVersion: "descriptor-coverage/v1";
  generatedAt: string;
  total: DescriptorCoverageCounts;
  /** Sorted by track count, largest first. */
  bySource: Array<{ source: string } & DescriptorCoverageCounts>;
  trigger: {
    /** The share the spike's trigger (a) is read against. */
    threshold: number;
    /** True when tagged playable tracks with no family pass the threshold. */
    noFamilyAboveThreshold: boolean;
    /** The same test counting generic-only tracks as well, for context. */
    noOrGenericAboveThreshold: boolean;
  };
}

/** Which bucket one track's stored families fall in. Unknown ids are ignored. */
export function descriptorCoverageBucket(families: readonly string[] | null): DescriptorCoverageBucket {
  if (families === null) return "untagged";
  const known = families.map((id) => genreFamilyById(id)).filter((family) => family !== undefined);
  if (known.length === 0) return "noFamily";
  return known.some((family) => !family.broad) ? "knownFamily" : "genericOnly";
}

function emptyCounts(): DescriptorCoverageCounts {
  return { tracks: 0, untagged: 0, noFamily: 0, genericOnly: 0, knownFamily: 0, noFamilyShare: null, noOrGenericShare: null };
}

function withShares(counts: DescriptorCoverageCounts): DescriptorCoverageCounts {
  const tagged = counts.tracks - counts.untagged;
  return {
    ...counts,
    noFamilyShare: tagged > 0 ? counts.noFamily / tagged : null,
    noOrGenericShare: tagged > 0 ? (counts.noFamily + counts.genericOnly) / tagged : null,
  };
}

export function buildDescriptorCoverageReport(
  rows: Iterable<DescriptorCoverageRow>,
  now: Date = new Date(),
): DescriptorCoverageReport {
  const total = emptyCounts();
  const bySource = new Map<string, DescriptorCoverageCounts>();
  for (const row of rows) {
    const source = row.source?.trim() || UNKNOWN_CATALOG_SOURCE;
    const bucket = descriptorCoverageBucket(row.families);
    const forSource = bySource.get(source) ?? emptyCounts();
    bySource.set(source, forSource);
    for (const counts of [total, forSource]) {
      counts.tracks += 1;
      counts[bucket] += 1;
    }
  }
  const totalWithShares = withShares(total);
  return {
    schemaVersion: "descriptor-coverage/v1",
    generatedAt: now.toISOString(),
    total: totalWithShares,
    bySource: [...bySource.entries()]
      .map(([source, counts]) => ({ source, ...withShares(counts) }))
      .sort((a, b) => b.tracks - a.tracks || a.source.localeCompare(b.source)),
    trigger: {
      threshold: DESCRIPTOR_COVERAGE_REOPEN_SHARE,
      noFamilyAboveThreshold: (totalWithShares.noFamilyShare ?? 0) > DESCRIPTOR_COVERAGE_REOPEN_SHARE,
      noOrGenericAboveThreshold: (totalWithShares.noOrGenericShare ?? 0) > DESCRIPTOR_COVERAGE_REOPEN_SHARE,
    },
  };
}
