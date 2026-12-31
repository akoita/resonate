import { isCreditedArtistProfile } from "./artistRoutes";

/**
 * Home's "Jump back in" (#2735): the pages a signed-in listener opened lately
 * (artists, releases, mixers, playlists, shows, stems, the listener's own
 * Remix Studio drafts). This is the browser's copy, which shows at once;
 * `recentViewsSync` shares it with the listener's other devices when they let
 * Resonate remember their plays. It is not telemetry. Plays come from the
 * server's consented play history (`getRecentListening`).
 *
 * - One list per account on this device, capped, newest first.
 * - Only catalog pages are recorded, never device files.
 * - "Clear" empties the list and hides everything up to that moment, plays
 *   included, from the row.
 */

export type RecentViewKind = "release" | "mixer" | "artist" | "playlist" | "show" | "stem" | "remixDraft";

export type RecentView = {
  kind: RecentViewKind;
  /** Release, artist, playlist, campaign or stem token id. */
  id: string;
  title: string;
  subtitle?: string;
  /** Absolute http(s) URL or a same-origin path. */
  imageUrl?: string | null;
  /** Same-origin path the tile opens. */
  href: string;
  viewedAt: number;
  /** Release type (album, single, ep) for release and mixer views. */
  releaseType?: string;
  isRemix?: boolean;
  /** For artist views: the profile id, or null when only a name is known. */
  artistId?: string | null;
  /**
   * For artist views: the profile's type. Only credited artist profiles are
   * kept; an account manager's page is never remembered as an artist, and
   * older entries without a type are dropped (#2858).
   */
  profileType?: string;
  /** Opened while Resonate may not remember plays: never sent to the account. */
  localOnly?: boolean;
};

/** What the account last told this browser. */
export type RecentAccountState = {
  /** The listener lets Resonate remember their plays. */
  recording: boolean;
  /** Server time minus this device's time, so a wrong clock can't undo a Clear. */
  clockOffsetMs: number;
};

export const RECENT_VIEWS_STORAGE_PREFIX = "resonate.recentViews.v1.";
export const RECENT_VIEWS_CLEARED_PREFIX = "resonate.recentViews.clearedAt.v1.";
export const RECENT_VIEWS_ACCOUNT_PREFIX = "resonate.recentViews.account.v1.";
export const RECENT_VIEWS_CHANGED_EVENT = "resonate:recent-views-changed";
export const RECENT_VIEWS_CAP = 30;
/** The account's list goes back this far (`RECENT_WINDOW_DAYS` on the backend). */
const RECENT_VIEWS_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;

const KINDS = new Set<RecentViewKind>(["release", "mixer", "artist", "playlist", "show", "stem", "remixDraft"]);
const PREFIXES = [RECENT_VIEWS_STORAGE_PREFIX, RECENT_VIEWS_CLEARED_PREFIX, RECENT_VIEWS_ACCOUNT_PREFIX];
const MAX_TEXT = 200;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function isSafeHref(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") && value.length <= 500;
}

function isSafeImage(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2000) return false;
  if (value.startsWith("/") && !value.startsWith("//")) return true;
  return /^https?:\/\//i.test(value);
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, MAX_TEXT) : undefined;
}

/** Validates one stored entry; anything malformed is dropped. */
export function normalizeRecentView(raw: unknown): RecentView | null {
  if (!raw || typeof raw !== "object") return null;
  const entry = raw as Record<string, unknown>;
  const kind = entry.kind as RecentViewKind;
  const id = text(entry.id);
  const title = text(entry.title);
  if (!KINDS.has(kind) || !id || !title || !isSafeHref(entry.href)) return null;
  const viewedAt = typeof entry.viewedAt === "number" && Number.isFinite(entry.viewedAt) ? entry.viewedAt : null;
  if (viewedAt === null) return null;
  const profileType = text(entry.profileType);
  if (kind === "artist" && !isCreditedArtistProfile({ profileType })) return null;
  const subtitle = text(entry.subtitle);
  const releaseType = text(entry.releaseType);
  return {
    kind,
    id,
    title,
    href: entry.href,
    viewedAt,
    ...(subtitle ? { subtitle } : {}),
    ...(isSafeImage(entry.imageUrl) ? { imageUrl: entry.imageUrl } : {}),
    ...(releaseType ? { releaseType } : {}),
    ...(entry.isRemix === true ? { isRemix: true } : {}),
    ...(kind === "artist" ? { artistId: text(entry.artistId) ?? null, profileType } : {}),
    ...(entry.localOnly === true ? { localOnly: true } : {}),
  };
}

export function recentViewKey(view: Pick<RecentView, "kind" | "id">): string {
  return `${view.kind}:${view.id}`;
}

export function readRecentViews(userId: string | null | undefined): RecentView[] {
  const store = storage();
  if (!store || !userId) return [];
  try {
    const parsed = JSON.parse(store.getItem(RECENT_VIEWS_STORAGE_PREFIX + userId) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeRecentView)
      .filter((view): view is RecentView => view !== null)
      .sort((a, b) => b.viewedAt - a.viewedAt);
  } catch {
    return [];
  }
}

export function readRecentClearedAt(userId: string | null | undefined): number {
  const store = storage();
  if (!store || !userId) return 0;
  try {
    const value = Number(store.getItem(RECENT_VIEWS_CLEARED_PREFIX + userId));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

/** Null until this browser has heard from the account. */
export function readRecentAccountState(userId: string | null | undefined): RecentAccountState | null {
  const store = storage();
  if (!store || !userId) return null;
  try {
    const value = JSON.parse(store.getItem(RECENT_VIEWS_ACCOUNT_PREFIX + userId) ?? "null");
    if (!value || typeof value.recording !== "boolean") return null;
    return { recording: value.recording, clockOffsetMs: Number.isFinite(value.clockOffsetMs) ? value.clockOffsetMs : 0 };
  } catch {
    return null;
  }
}

function notify() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(RECENT_VIEWS_CHANGED_EVENT));
}

/** Remembers that the listener opened a page. Newest first, one entry per page. */
export function recordRecentView(
  userId: string | null | undefined,
  view: Omit<RecentView, "viewedAt"> & { viewedAt?: number },
): RecentView | null {
  const store = storage();
  if (!store || !userId) return null;
  const account = readRecentAccountState(userId);
  const entry = normalizeRecentView({
    ...view,
    viewedAt: view.viewedAt ?? Date.now() + (account?.clockOffsetMs ?? 0),
    localOnly: account?.recording === false,
  });
  if (!entry) return null;
  const key = recentViewKey(entry);
  const next = [entry, ...readRecentViews(userId).filter((existing) => recentViewKey(existing) !== key)].slice(
    0,
    RECENT_VIEWS_CAP,
  );
  try {
    store.setItem(RECENT_VIEWS_STORAGE_PREFIX + userId, JSON.stringify(next));
  } catch {
    // Storage full or blocked: this device shows what the account has.
    return entry;
  }
  notify();
  return entry;
}

/**
 * Brings the account's list into this browser's, one entry per page at its
 * latest opening, and applies a Clear made on another device. Returns the
 * entries the account may have and does not have yet: none while plays are not
 * remembered, and never one opened during such a time.
 */
export function adoptAccountViews(
  userId: string,
  account: { pages: readonly unknown[]; clearedAt?: string | null } & RecentAccountState,
  now: number = Date.now(),
): RecentView[] {
  const store = storage();
  if (!store) return [];
  const { recording, clockOffsetMs } = account;
  const local = readRecentViews(userId);
  const localClearedAt = readRecentClearedAt(userId);
  const clearedAt = Math.max(localClearedAt, Date.parse(account.clearedAt ?? "") || 0);
  const oldest = Math.max(clearedAt, now - RECENT_VIEWS_MAX_AGE_MS);

  const accountViews = new Map<string, RecentView>();
  for (const raw of account.pages) {
    const view = normalizeRecentView(raw);
    if (view) accountViews.set(recentViewKey(view), view);
  }
  const merged = new Map(accountViews);
  for (const view of local) {
    const known = merged.get(recentViewKey(view));
    if (!known || view.viewedAt > known.viewedAt) merged.set(recentViewKey(view), view);
  }
  const next = [...merged.values()]
    .map((view) => (recording ? view : { ...view, localOnly: true }))
    .filter((view) => view.viewedAt > oldest)
    .sort((a, b) => b.viewedAt - a.viewedAt)
    .slice(0, RECENT_VIEWS_CAP);

  try {
    store.setItem(RECENT_VIEWS_ACCOUNT_PREFIX + userId, JSON.stringify({ recording, clockOffsetMs }));
  } catch {
    // Not known at the next opened page, which then waits for the next read.
  }
  if (clearedAt !== localClearedAt || JSON.stringify(next) !== JSON.stringify(local)) {
    try {
      store.setItem(RECENT_VIEWS_STORAGE_PREFIX + userId, JSON.stringify(next));
      if (clearedAt > 0) store.setItem(RECENT_VIEWS_CLEARED_PREFIX + userId, String(clearedAt));
      notify();
    } catch {
      // Storage full or blocked: keep what this browser already has.
    }
  }
  return next.filter((view) => !view.localOnly && (accountViews.get(recentViewKey(view))?.viewedAt ?? -1) < view.viewedAt);
}

/** Empties this device's list and hides everything up to now, plays included. */
export function clearRecent(userId: string | null | undefined, now: number = Date.now()): void {
  const store = storage();
  if (!store || !userId) return;
  try {
    store.removeItem(RECENT_VIEWS_STORAGE_PREFIX + userId);
    store.setItem(RECENT_VIEWS_CLEARED_PREFIX + userId, String(now));
  } catch {
    return;
  }
  notify();
}

/** Every account's list on this device (full local reset). */
export function removeAllRecentViews(): string[] {
  const store = storage();
  if (!store) return [];
  const keys: string[] = [];
  try {
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);
      if (key && PREFIXES.some((prefix) => key.startsWith(prefix))) {
        keys.push(key);
      }
    }
    for (const key of keys) store.removeItem(key);
  } catch {
    return keys;
  }
  return keys;
}
