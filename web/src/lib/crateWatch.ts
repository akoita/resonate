/**
 * Crate watching rules the page shows (#1967). Plain functions, so they are
 * unit tested without rendering. The server decides who may watch
 * (`entitlements.watch`) and what is in effect (`watch.mode`); nothing here
 * hard-codes either.
 */
import { DEFAULT_LOCALE } from "../i18n/config";
import { formatDate } from "../i18n/format";
import type { CrateEntitlementDecision, CrateWatch, CrateWatchMatch } from "./crates";

/** The lengths the page offers; the API accepts any whole number of days 1-365. */
/** Labelled with the `CrateWatch.duration` message. */
export const WATCH_DURATIONS = [30, 90, 180, 365] as const;

export const DEFAULT_WATCH_DAYS = 90;

/** Most match notifications a person gets per day; every match still shows on the crate. */
export const WATCH_NOTIFICATIONS_PER_DAY = 20;

/** `Dec 31, 2026`, in UTC so the date does not move with the viewer's time zone. */
export function formatWatchDate(iso: string | null, locale: string = DEFAULT_LOCALE): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return formatDate(date, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }, locale);
}

/**
 * What the watch control shows. A draft crate cannot watch; a crate whose
 * `watch` entitlement is denied shows a plain Crate Pro note instead of the
 * control (turning watching off stays possible through `watch.mode`).
 */
export type WatchAvailability = "draft" | "denied" | "available";

export function watchAvailability(input: {
  status: string;
  watchEntitlement: CrateEntitlementDecision | undefined;
}): WatchAvailability {
  if (input.status !== "saved") return "draft";
  // A missing decision is treated as not allowed: never guess a permission.
  if (input.watchEntitlement?.allowed !== true) return "denied";
  return "available";
}

/** The translator for the `CrateWatch` messages, from `useTranslations("CrateWatch")`. */
export type CrateWatchTranslator = (
  key: "status" | "summary" | "notifiedNote" | "matchLabel" | "duration",
  values?: Record<string, string | number>,
) => string;

/** The one line that says what is happening now. */
export function watchStatusText(watch: CrateWatch, t: CrateWatchTranslator, locale: string = DEFAULT_LOCALE): string {
  const date = formatWatchDate(watch.expiresAt, locale);
  if (watch.mode === "notify") {
    return date ? t("status", { state: "watchingUntil", date }) : t("status", { state: "watching" });
  }
  return date ? t("status", { state: "endedOn", date }) : t("status", { state: "off" });
}

/** "3 new matches this month". */
export function watchSummaryText(summary: CrateWatch["summary"], t: CrateWatchTranslator): string {
  return t("summary", { matches: Math.max(0, summary.matches) });
}

/** Explains matches that did not send a notification; null when all did. */
export function watchNotifiedNote(summary: CrateWatch["summary"], t: CrateWatchTranslator): string | null {
  if (summary.matches <= summary.notified) return null;
  return t("notifiedNote", { notified: summary.notified, matches: summary.matches, perDay: WATCH_NOTIFICATIONS_PER_DAY });
}

/** `Track by Artist`, or just the title when the artist is unknown. */
export function watchMatchLabel(match: Pick<CrateWatchMatch, "title" | "artistName">, t: CrateWatchTranslator): string {
  const artist = match.artistName?.trim();
  return artist ? t("matchLabel", { title: match.title, artist }) : match.title;
}

/** Where a match leads: its release page, or nothing when that is unknown. */
export function watchMatchHref(match: Pick<CrateWatchMatch, "releaseId">): string | null {
  return match.releaseId ? `/release/${encodeURIComponent(match.releaseId)}` : null;
}
