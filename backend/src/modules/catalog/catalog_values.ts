/**
 * The values a release or track lifecycle field may hold (#2851). These
 * columns are plain strings in the schema, so the lists here are the source
 * of truth: writes check against them, and the published vocabulary
 * (`modules/shared/model_vocabulary.ts`) gives each one a meaning.
 */
import { RELEASE_STATUS_WITHDRAWN } from "./track-availability";

/** `Release.status`. */
export const RELEASE_STATUSES = [
  "draft",
  "processing",
  "ready",
  "published",
  "failed",
  RELEASE_STATUS_WITHDRAWN,
  "duplicate_consolidated",
] as const;
export type ReleaseStatus = (typeof RELEASE_STATUSES)[number];

export function isReleaseStatus(value: unknown): value is ReleaseStatus {
  return typeof value === "string" && (RELEASE_STATUSES as readonly string[]).includes(value);
}

/**
 * The statuses an owner may move a release between with an edit. The others
 * are set by processing, withdrawal or duplicate merging.
 */
export const OWNER_EDITABLE_RELEASE_STATUSES = ["draft", "ready", "published"] as const satisfies readonly ReleaseStatus[];

export function isOwnerEditableReleaseStatus(value: string): boolean {
  return (OWNER_EDITABLE_RELEASE_STATUSES as readonly string[]).includes(value);
}

/** `Track.processingStatus`. */
export const TRACK_PROCESSING_STATUSES = ["pending", "separating", "encrypting", "storing", "complete", "failed"] as const;
export type TrackProcessingStatus = (typeof TRACK_PROCESSING_STATUSES)[number];

/** `Track.contentStatus`. */
export const TRACK_CONTENT_STATUSES = ["clean", "quarantined", "dmca_removed"] as const;
export type TrackContentStatus = (typeof TRACK_CONTENT_STATUSES)[number];
