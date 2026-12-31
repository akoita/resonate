/**
 * Limits for listeners' own uploads. The allowance is counted in hours of
 * music, not megabytes: it means the same thing for every file format, and
 * every copy is stored at the same streaming quality.
 */

/** Hours of their own music one listener can keep online. */
export const DEFAULT_PERSONAL_UPLOAD_HOURS = 10;
/** Hours of listeners' own music this deployment keeps in total. */
export const DEFAULT_PERSONAL_UPLOAD_TOTAL_HOURS = 500;

export const PERSONAL_UPLOAD_MAX_FILE_BYTES = 200 * 1024 * 1024;
export const PERSONAL_UPLOAD_MAX_TRACK_SECONDS = 3 * 60 * 60;
/** Files travel in parts, so a dropped connection never restarts a whole file. */
export const PERSONAL_UPLOAD_PART_BYTES = 8 * 1024 * 1024;
export const PERSONAL_UPLOAD_MAX_ARTWORK_BYTES = 512 * 1024;
/** Unfinished work one listener can have waiting at a time. */
export const PERSONAL_UPLOAD_MAX_OPEN = 5;
export const PERSONAL_UPLOAD_MAX_PENDING_BYTES = 2 * 1024 * 1024 * 1024;
/** An upload that received nothing for this long is dropped. */
export const PERSONAL_UPLOAD_ABANDONED_MS = 24 * 60 * 60 * 1000;
export const PERSONAL_UPLOAD_MAX_ATTEMPTS = 3;
export const PERSONAL_UPLOAD_LEASE_MS = 3 * 60 * 1000;

/** What a file picker should offer. The server checks the content, not the name. */
export const PERSONAL_UPLOAD_EXTENSIONS = [
  ".mp3", ".m4a", ".aac", ".flac", ".wav", ".aif", ".aiff", ".ogg", ".oga", ".opus", ".wma",
] as const;

function hoursFromEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function personalUploadAllowanceSeconds(): number {
  return hoursFromEnv("PERSONAL_UPLOAD_HOURS", DEFAULT_PERSONAL_UPLOAD_HOURS) * 3600;
}

export function personalUploadTotalSeconds(): number {
  return hoursFromEnv("PERSONAL_UPLOAD_TOTAL_HOURS", DEFAULT_PERSONAL_UPLOAD_TOTAL_HOURS) * 3600;
}
