import { clearRecentListening, getRecentListening, saveRecentPages, type RecentPlayItem } from "./api";
import { JUMP_BACK_IN_LIMIT } from "./jumpBackIn";
import { adoptAccountViews, clearRecent, recordRecentView, type RecentView } from "./recentViews";

/**
 * Keeps "Jump back in" the same on each of a listener's devices. Opened pages
 * are written to this browser first, then to the account. The account keeps
 * them only while the listener lets Resonate remember their plays.
 */

/** Remembers an opened page here and on the account. */
export function rememberRecentView(
  token: string | null | undefined,
  userId: string | null | undefined,
  view: Omit<RecentView, "viewedAt">,
): void {
  const entry = recordRecentView(userId, view);
  // A failed save is sent again by the next `syncRecent`.
  if (entry && token) void saveRecentPages(token, [entry]).catch(() => {});
}

/**
 * Reads recent plays, brings in pages opened on other devices, and sends the
 * ones only this browser has. Rejects when the account cannot be read.
 */
export async function syncRecent(token: string, userId: string): Promise<RecentPlayItem[]> {
  const recent = await getRecentListening(token, { limit: JUMP_BACK_IN_LIMIT });
  if (recent.pages) {
    const missing = adoptAccountViews(userId, { pages: recent.pages, clearedAt: recent.clearedAt });
    if (recent.recording && missing.length > 0) void saveRecentPages(token, missing).catch(() => {});
  }
  return recent.items;
}

/** Clears this device at once, then the account. Rejects when only this device was cleared. */
export async function clearRecentEverywhere(token: string, userId: string): Promise<void> {
  clearRecent(userId);
  const { clearedAt } = await clearRecentListening(token);
  adoptAccountViews(userId, { pages: [], clearedAt });
}
