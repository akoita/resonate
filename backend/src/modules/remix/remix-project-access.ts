import { prisma } from "../../db/prisma";
import { METERED_WINDOW_HOUR_MS, resolveRateLimit } from "../credits/metered-actions";
import { PART_TAKES_PER_PROJECT_MAX } from "./remix-parts";

/**
 * Full-mix stem types are the complete mixdown, not a layer: auto-adding one
 * next to separated stems would double the audio (the stems already sum to
 * it). Mirrors the player's isMixerStem() exclusion. Tracks whose ONLY stem
 * is a full mix keep it via the explicit selection; hydration just never
 * volunteers one.
 */
const FULL_MIX_STEM_TYPES = new Set(["original", "master"]);

export function isFullMixStemType(type: string | null | undefined): boolean {
  const normalized = type?.trim().toLowerCase();
  return !!normalized && FULL_MIX_STEM_TYPES.has(normalized);
}

/**
 * Shared read shape: stem catalog labels and the public source-track summary
 * (titles, artist credit, rights route, content status) that studio surfaces
 * render without extra round-trips.
 */
export const PROJECT_INCLUDE = {
  stems: {
    orderBy: { stemId: "asc" },
    // audioFeatures: worker-measured tempo/key/energy (#1184) for
    // grounding slices (feature-conditioned prompts, render alignment).
    include: {
      stem: {
        select: { type: true, title: true, audioFeatures: true, trackId: true },
      },
    },
  },
  // AI part takes (#1901): bounded (the per-project cap), newest first.
  partTakes: {
    orderBy: { createdAt: "desc" },
    take: PART_TAKES_PER_PROJECT_MAX,
  },
  sourceTrack: {
    select: {
      title: true,
      artist: true,
      rightsRoute: true,
      contentStatus: true,
      release: {
        select: {
          id: true,
          // Analytics attribution (#1121): remix.project_created facts
          // aggregate under the source artist in the warehouse.
          artistId: true,
          title: true,
          primaryArtist: true,
          rightsRoute: true,
        },
      },
    },
  },
  // Mashups (#2558): the second source, credited and checked like A.
  secondarySourceTrack: {
    select: {
      title: true,
      artist: true,
      rightsRoute: true,
      contentStatus: true,
      release: {
        select: {
          id: true,
          artistId: true,
          title: true,
          primaryArtist: true,
          rightsRoute: true,
        },
      },
    },
  },
} as const;

export function loadProject(projectId: string) {
  return prisma.remixProject.findUnique({
    where: { id: projectId },
    include: PROJECT_INCLUDE,
  });
}

/** How many tracks the mashup picker scans, and returns (#2560). */
export const MASHUP_CANDIDATE_SCAN = 60;
export const MASHUP_CANDIDATE_LIMIT = 20;

/**
 * The project stems of the leading source (#2558). The bar grid, structure,
 * cues, automation, beat and parts all count on A's grid, so B's measured
 * features never move it. Every stem is A's in a single-source project.
 */
export function leadSourceStems<
  T extends { stem: { trackId: string } },
>(project: {
  sourceTrackId: string;
  secondarySourceTrackId?: string | null;
  stems: T[];
}): T[] {
  if (!project.secondarySourceTrackId) return project.stems;
  return project.stems.filter(
    (stem) => stem.stem.trackId === project.sourceTrackId,
  );
}

// The remix generation limit's default, window and env key come from the
// metered-action registry (#1422); project drafting keeps its own limit.
export const RATE_LIMIT_WINDOW_MS =
  resolveRateLimit("remix_draft")?.windowMs ?? METERED_WINDOW_HOUR_MS;

export function rateLimitFromEnv(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
