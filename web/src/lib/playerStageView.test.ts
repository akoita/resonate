import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAYER_STAGE_VIEW_KEY, readPlayerStageView, setPlayerStageView } from "./playerStageView";

function browser(storage: Pick<Storage, "getItem" | "setItem" | "removeItem">) {
  const window = Object.assign(new EventTarget(), { localStorage: storage });
  vi.stubGlobal("window", window);
  return window;
}

function memoryStorage() {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
}

beforeEach(() => {
  browser(memoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("full screen view choice", () => {
  it("starts on the parts and remembers the cover", () => {
    expect(readPlayerStageView()).toBe("parts");
    setPlayerStageView("cover");
    expect(window.localStorage.getItem(PLAYER_STAGE_VIEW_KEY)).toBe("cover");
    expect(readPlayerStageView()).toBe("cover");
    setPlayerStageView("parts");
    expect(readPlayerStageView()).toBe("parts");
  });

  it("reads an unknown stored value as the parts", () => {
    window.localStorage.setItem(PLAYER_STAGE_VIEW_KEY, "lasers");
    expect(readPlayerStageView()).toBe("parts");
  });

  it("tells the page when the choice changes", () => {
    const heard = vi.fn();
    window.addEventListener("resonate-player-stage-view", heard);
    setPlayerStageView("cover");
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("still tells the page where storage is refused", () => {
    const refused = () => {
      throw new Error("refused");
    };
    const window = browser({ getItem: refused, setItem: refused, removeItem: refused });
    const heard = vi.fn();
    window.addEventListener("resonate-player-stage-view", heard);
    setPlayerStageView("cover");
    expect(heard).toHaveBeenCalledTimes(1);
    expect(readPlayerStageView()).toBe("parts");
  });
});
