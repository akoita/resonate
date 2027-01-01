import { createContext, useContext, useSyncExternalStore } from "react";

/**
 * Where the playing song is. It changes about four times a second, so it lives
 * outside the player context: a component that reads it with
 * `usePlayerPosition` re-renders on each change, and nothing else does. Read it
 * in the smallest component that draws it, never in a page or a list.
 */
export interface PlayerPosition {
  /** 0 to 100. */
  readonly progress: number;
  /** In seconds. */
  readonly currentTime: number;
}

export interface PlayerPositionStore {
  get: () => PlayerPosition;
  set: (next: Partial<PlayerPosition>) => void;
  subscribe: (listener: () => void) => () => void;
}

const START: PlayerPosition = { progress: 0, currentTime: 0 };

export function createPlayerPositionStore(): PlayerPositionStore {
  let position = START;
  const listeners = new Set<() => void>();
  return {
    get: () => position,
    set: (next) => {
      const merged = { ...position, ...next };
      if (merged.progress === position.progress && merged.currentTime === position.currentTime) return;
      position = merged;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Filled by PlayerProvider. The default stays at the start, for a component rendered without a player. */
export const PlayerPositionContext = createContext<PlayerPositionStore>(createPlayerPositionStore());

export function usePlayerPosition(): PlayerPosition {
  const store = useContext(PlayerPositionContext);
  return useSyncExternalStore(store.subscribe, store.get, () => START);
}

/** The store itself, to read the position in an event handler without re-rendering as it moves. */
export function usePlayerPositionStore(): PlayerPositionStore {
  return useContext(PlayerPositionContext);
}
