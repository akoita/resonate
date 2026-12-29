import { io as connect } from "socket.io-client";
import { ACCOUNT_AREAS, type AccountArea } from "./accountChanges";

/**
 * One signed-in connection per open app that hears "your library changed" /
 * "your playlists changed" from the server and tells this device to read them
 * again.
 *
 * A message can be missed: the computer slept, the network dropped, the app
 * sat in the background. So the same refresh also runs when the connection
 * comes back and when the app is looked at again after a while away. That
 * second path is what makes it dependable; the message is what makes it quick.
 */

/** Changes arriving together (a folder of files being sent) become one refresh. */
export const ACCOUNT_CHANGE_SETTLE_MS = 600;

/** Hidden for less than this, the connection is trusted to have kept up. */
export const AWAY_REFRESH_AFTER_MS = 30_000;

type SocketLike = {
  on(event: string, handler: (...args: never[]) => void): unknown;
  disconnect(): unknown;
};

type DocumentLike = {
  visibilityState?: string;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
};

export type AccountLiveUpdatesOptions = {
  baseUrl: string;
  token: string;
  /** Reads one area again on this device. */
  refresh: (area: AccountArea) => void;
  /** Test seams. */
  io?: (url: string, options: Record<string, unknown>) => SocketLike;
  doc?: DocumentLike | null;
  now?: () => number;
};

function isArea(value: unknown): value is AccountArea {
  return (ACCOUNT_AREAS as readonly unknown[]).includes(value);
}

/** Starts listening; the returned function stops it. */
export function startAccountLiveUpdates({
  baseUrl,
  token,
  refresh,
  io = connect as unknown as NonNullable<AccountLiveUpdatesOptions["io"]>,
  doc = typeof document === "undefined" ? null : document,
  now = Date.now,
}: AccountLiveUpdatesOptions): () => void {
  const timers = new Map<AccountArea, ReturnType<typeof setTimeout>>();
  let stopped = false;

  const refreshSoon = (area: AccountArea) => {
    if (stopped || timers.has(area)) return;
    timers.set(area, setTimeout(() => {
      timers.delete(area);
      if (!stopped) refresh(area);
    }, ACCOUNT_CHANGE_SETTLE_MS));
  };
  const refreshAll = () => ACCOUNT_AREAS.forEach(refreshSoon);

  const socket = io(baseUrl, {
    transports: ["websocket", "polling"],
    // The server delivers these only to the signed-in person's own room.
    auth: { token },
    reconnectionDelay: 1000,
    reconnectionDelayMax: 30_000,
  });

  socket.on("account.changed", ((payload: { area?: unknown } | null | undefined) => {
    if (isArea(payload?.area)) refreshSoon(payload.area);
  }) as never);

  // The first connection follows a page that has just read everything. A
  // later one follows a gap during which messages were lost.
  let connectedBefore = false;
  socket.on("connect", (() => {
    if (connectedBefore) refreshAll();
    connectedBefore = true;
  }) as never);

  let hiddenSince: number | null = doc?.visibilityState === "hidden" ? now() : null;
  const onVisibilityChange = () => {
    if (doc?.visibilityState === "hidden") {
      hiddenSince = now();
      return;
    }
    const away = hiddenSince === null ? 0 : now() - hiddenSince;
    hiddenSince = null;
    if (away >= AWAY_REFRESH_AFTER_MS) refreshAll();
  };
  doc?.addEventListener("visibilitychange", onVisibilityChange);

  return () => {
    stopped = true;
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    doc?.removeEventListener("visibilitychange", onVisibilityChange);
    socket.disconnect();
  };
}
