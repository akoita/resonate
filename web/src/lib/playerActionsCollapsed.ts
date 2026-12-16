/**
 * Whether the /player console shows its track actions folded into one row of
 * icons, so the queue gets the room. Remembered on this device only.
 */
import { useSyncExternalStore } from "react";

export const PLAYER_ACTIONS_COLLAPSED_KEY = "resonate.player.actionsCollapsed.v1";
const EVENT = "resonate-player-actions-collapsed";
/** Used only where storage is refused. */
let memory: boolean | null = null;

export function readPlayerActionsCollapsed(): boolean {
  try {
    return window.localStorage.getItem(PLAYER_ACTIONS_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function setPlayerActionsCollapsed(collapsed: boolean) {
  try {
    if (collapsed) window.localStorage.setItem(PLAYER_ACTIONS_COLLAPSED_KEY, "1");
    else window.localStorage.removeItem(PLAYER_ACTIONS_COLLAPSED_KEY);
  } catch {
    // A private window may refuse storage; the choice then lasts this visit.
    memory = collapsed;
  }
  window.dispatchEvent(new Event(EVENT));
}


function snapshot(): boolean {
  return memory ?? readPlayerActionsCollapsed();
}

function subscribe(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === PLAYER_ACTIONS_COLLAPSED_KEY) callback();
  };
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", onStorage);
  };
}

/** The folded state and a toggle; open on the server and on first visit. */
export function usePlayerActionsCollapsed(): [boolean, () => void] {
  const collapsed = useSyncExternalStore(subscribe, snapshot, () => false);
  return [collapsed, () => setPlayerActionsCollapsed(!collapsed)];
}
