import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createPlayerPositionStore } from "./playerPosition";

describe("player position store", () => {
  it("starts at the beginning and keeps what a partial update leaves out", () => {
    const store = createPlayerPositionStore();
    expect(store.get()).toEqual({ progress: 0, currentTime: 0 });
    store.set({ currentTime: 12 });
    store.set({ progress: 5 });
    expect(store.get()).toEqual({ progress: 5, currentTime: 12 });
  });

  it("tells listeners once per change, not for the same position, and not after they leave", () => {
    const store = createPlayerPositionStore();
    const listener = vi.fn();
    const leave = store.subscribe(listener);
    store.set({ progress: 5, currentTime: 12 });
    const seen = store.get();
    store.set({ progress: 5, currentTime: 12 });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.get()).toBe(seen);
    leave();
    store.set({ currentTime: 13 });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("what follows the song", () => {
  // Each of these re-renders four times a second for as long as music plays.
  const ALLOWED = [
    "components/layout/PlayerBar.tsx",
    "components/player/MiniPlayer.tsx",
    "components/player/PlayerScrubber.tsx",
    "components/player/SessionDock.tsx",
    "components/player/SongStage.tsx",
  ];

  it("is only the small components that draw the position", () => {
    const root = path.resolve(__dirname, "..");
    const users = (fs.readdirSync(root, { recursive: true }) as string[])
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && !file.endsWith("playerPosition.ts"))
      .filter((file) => /\busePlayerPosition\(/.test(fs.readFileSync(path.join(root, file), "utf8")))
      .map((file) => file.split(path.sep).join("/"))
      .sort();
    expect(users).toEqual(ALLOWED);
  });
});
