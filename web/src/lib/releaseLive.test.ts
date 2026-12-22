import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasSeenReleaseLive, markReleaseLiveSeen } from "./releaseLive";

describe("the live screen is shown once (#3033)", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("remembers each release, and only the latest 50", () => {
    expect(hasSeenReleaseLive("r-0")).toBe(false);
    for (let index = 0; index < 51; index += 1) markReleaseLiveSeen(`r-${index}`);
    expect(hasSeenReleaseLive("r-0")).toBe(false);
    expect(hasSeenReleaseLive("r-1")).toBe(true);
    expect(hasSeenReleaseLive("r-50")).toBe(true);
  });

  it("stays closed when storage can't be read, and survives broken storage", () => {
    localStorage.setItem("resonate.releaseLiveSeen", "{oops");
    expect(hasSeenReleaseLive("r-1")).toBe(true);
    markReleaseLiveSeen("r-1");
    expect(hasSeenReleaseLive("r-2")).toBe(false);
  });
});
