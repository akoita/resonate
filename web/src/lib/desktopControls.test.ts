import { afterEach, describe, expect, it, vi } from "vitest";
import { getMiniPlayerOnMinimize, isSamePage, previewArea, setMiniPlayerOnMinimize } from "./desktopControls";

const at = (left: number, top: number, width: number, height: number) => ({
  getBoundingClientRect: () => ({ left, top, width, height }) as DOMRect,
});
const viewport = { width: 1280, height: 800 };

describe("what the taskbar preview shows", () => {
  it("prefers the cover to the player bar's track", () => {
    expect(previewArea([at(16, 730, 300, 60), at(400, 150, 420, 420)], viewport)).toEqual({
      x: 400, y: 150, width: 420, height: 420,
    });
  });

  it("falls back to the player bar when the cover is hidden or scrolled away", () => {
    const bar = at(16, 730, 300, 60);
    expect(previewArea([at(400, -80, 420, 420), at(0, 0, 0, 0), bar], viewport)?.y).toBe(730);
    expect(previewArea([], viewport)).toBeNull();
  });
});

it("recognises a page whose address came back encoded", () => {
  expect(isSamePage("/artist/Mawa Traoré", "/artist/Mawa%20Traor%C3%A9")).toBe(true);
  expect(isSamePage("/library?tab=playlists&playlist=a", "/library?tab=playlists&playlist=b")).toBe(false);
});

describe("the mini player when minimised", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is off until someone turns it on, and stays off without storage", () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => kept.set(key, value),
        removeItem: (key: string) => kept.delete(key),
      },
    });
    expect(getMiniPlayerOnMinimize()).toBe(false);
    setMiniPlayerOnMinimize(true);
    expect(getMiniPlayerOnMinimize()).toBe(true);
    setMiniPlayerOnMinimize(false);
    expect(getMiniPlayerOnMinimize()).toBe(false);
    vi.stubGlobal("window", {});
    setMiniPlayerOnMinimize(true);
    expect(getMiniPlayerOnMinimize()).toBe(false);
  });
});
