/**
 * The pages a listener opened lately, for "Jump back in" on every device they
 * use. Pure rules: what an entry may hold, and how lists from several devices
 * become one. The web app keeps the same shape (`web/src/lib/recentViews.ts`).
 */
import { RECENT_WINDOW_DAYS } from "./listening_recent.aggregate";

export const RECENT_PAGES_CAP = 30;

const RECENT_PAGES_WINDOW_MS = RECENT_WINDOW_DAYS * 24 * 60 * 60 * 1000;
const KINDS = ["release", "mixer", "artist", "playlist", "show", "stem", "remixDraft"] as const;
const MAX_TEXT = 200;
const MAX_HREF = 500;
const MAX_IMAGE_URL = 2000;

export type RecentPage = {
  kind: (typeof KINDS)[number];
  id: string;
  title: string;
  /** Same-origin path the tile opens. */
  href: string;
  /** Epoch milliseconds. */
  viewedAt: number;
  subtitle?: string;
  imageUrl?: string;
  releaseType?: string;
  isRemix?: boolean;
  artistId?: string;
  profileType?: string;
};

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, MAX_TEXT) : undefined;
}

function isLocalPath(value: string): boolean {
  return /^\/(?![/\\])/.test(value);
}

/** One entry as it may be stored, or null. A time in the future becomes `now`. */
export function normalizeRecentPage(raw: unknown, now: number): RecentPage | null {
  if (!raw || typeof raw !== "object") return null;
  const entry = raw as Record<string, unknown>;
  const kind = KINDS.find((candidate) => candidate === entry.kind);
  const id = text(entry.id);
  const title = text(entry.title);
  const { href, imageUrl, viewedAt } = entry;
  if (!kind || !id || !title) return null;
  if (typeof href !== "string" || href.length > MAX_HREF || !isLocalPath(href)) return null;
  if (typeof viewedAt !== "number" || !Number.isFinite(viewedAt)) return null;

  const page: RecentPage = { kind, id, title, href, viewedAt: Math.min(viewedAt, now) };
  if (
    typeof imageUrl === "string" &&
    imageUrl.length <= MAX_IMAGE_URL &&
    (isLocalPath(imageUrl) || /^https?:\/\//i.test(imageUrl))
  ) {
    page.imageUrl = imageUrl;
  }
  for (const key of ["subtitle", "releaseType", "artistId", "profileType"] as const) {
    const value = text(entry[key]);
    if (value) page[key] = value;
  }
  if (entry.isRemix === true) page.isRemix = true;
  return page;
}

/**
 * One entry per page at its latest opening, newest first. Leaves out what was
 * opened at or before `forgetBefore` (a Clear or a taste reset) and what is
 * too old to show.
 */
export function mergeRecentPages(
  lists: readonly unknown[],
  options: { now: number; forgetBefore?: number },
): RecentPage[] {
  const oldest = Math.max(options.forgetBefore ?? 0, options.now - RECENT_PAGES_WINDOW_MS);
  const byKey = new Map<string, RecentPage>();
  for (const raw of lists.flat()) {
    const page = normalizeRecentPage(raw, options.now);
    if (!page || page.viewedAt <= oldest) continue;
    const key = `${page.kind}:${page.id}`;
    const existing = byKey.get(key);
    if (!existing || page.viewedAt > existing.viewedAt) byKey.set(key, page);
  }
  return [...byKey.values()].sort((a, b) => b.viewedAt - a.viewedAt).slice(0, RECENT_PAGES_CAP);
}
