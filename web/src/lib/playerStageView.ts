/**
 * What full screen shows for a song that has parts to draw: the parts moving
 * as they sound, or the cover. Remembered on this device only.
 */
import { useSyncExternalStore } from "react";

export type PlayerStageView = "parts" | "cover";

export const PLAYER_STAGE_VIEW_KEY = "resonate.player.stageView.v1";
const EVENT = "resonate-player-stage-view";
/** Used only where storage is refused. */
let memory: PlayerStageView | null = null;

export function readPlayerStageView(): PlayerStageView {
  try {
    return window.localStorage.getItem(PLAYER_STAGE_VIEW_KEY) === "cover" ? "cover" : "parts";
  } catch {
    return "parts";
  }
}

export function setPlayerStageView(view: PlayerStageView) {
  try {
    if (view === "cover") window.localStorage.setItem(PLAYER_STAGE_VIEW_KEY, "cover");
    else window.localStorage.removeItem(PLAYER_STAGE_VIEW_KEY);
    memory = null;
  } catch {
    // A private window may refuse storage; the choice then lasts this visit.
    memory = view;
  }
  window.dispatchEvent(new Event(EVENT));
}

function snapshot(): PlayerStageView {
  return memory ?? readPlayerStageView();
}

function subscribe(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === PLAYER_STAGE_VIEW_KEY) callback();
  };
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", onStorage);
  };
}

/** The chosen view and its setter; the parts on the server and on first visit. */
export function usePlayerStageView(): [PlayerStageView, (view: PlayerStageView) => void] {
  return [useSyncExternalStore(subscribe, snapshot, () => "parts"), setPlayerStageView];
}
