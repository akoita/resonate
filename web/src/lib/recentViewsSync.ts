import { clearRecentListening, getRecentListening, saveRecentPages, type RecentPlayItem } from "./api";
import { JUMP_BACK_IN_LIMIT } from "./jumpBackIn";
import {
  adoptAccountViews,
  clearRecent,
  readRecentAccountState,
  recordRecentView,
  type RecentView,
} from "./recentViews";

/** Smaller differences are network time, not a wrong clock. */
const MIN_CLOCK_OFFSET_MS = 5_000;

/**
 * Keeps "Jump back in" the same on each of a listener's devices. Opened pages
 * are written to this browser first, then to the account. The account keeps
 * them only while the listener lets Resonate remember their plays; otherwise
 * they are not sent at all.
 */

/** Remembers an opened page here and on the account. */
export function rememberRecentView(
  token: string | null | undefined,
  userId: string | null | undefined,
  view: Omit<RecentView, "viewedAt">,
): void {
  const entry = recordRecentView(userId, view);
  // Until the account has said yes, and after a failed save, `syncRecent` sends it.
  if (entry && token && readRecentAccountState(userId)?.recording) void saveRecentPages(token, [entry]).catch(() => {});
}

/**
 * Reads recent plays, brings in pages opened on other devices, and sends the
 * ones only this browser has. Rejects when the account cannot be read.
 */
export async function syncRecent(token: string, userId: string): Promise<RecentPlayItem[]> {
  const recent = await getRecentListening(token, { limit: JUMP_BACK_IN_LIMIT });
  if (recent.pages) {
    const offset = (Date.parse(recent.serverTime ?? "") || Date.now()) - Date.now();
    const missing = adoptAccountViews(userId, {
      pages: recent.pages,
      clearedAt: recent.clearedAt,
      recording: recent.recording,
      clockOffsetMs: Math.abs(offset) < MIN_CLOCK_OFFSET_MS ? 0 : offset,
    });
    if (missing.length > 0) void saveRecentPages(token, missing).catch(() => {});
  }
  return recent.items;
}

/** Clears the account, then this device. Rejects, with nothing cleared, when the account can't be reached. */
export async function clearRecentEverywhere(token: string, userId: string): Promise<void> {
  const { clearedAt } = await clearRecentListening(token);
  clearRecent(userId, Date.parse(clearedAt));
}
