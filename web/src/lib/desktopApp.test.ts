import { afterEach, describe, expect, it, vi } from "vitest";
import { DESKTOP_FIRST_PAINT_SCRIPT, desktopBridge, desktopHas } from "./desktopApp";

afterEach(() => vi.unstubAllGlobals());

describe("desktop app bridge", () => {
  it("offers nothing on the server or in a browser", () => {
    expect(desktopBridge()).toBeNull();
    vi.stubGlobal("window", {});
    expect(desktopHas("mini-player")).toBe(false);
  });

  it("asks an installed shell for each feature", () => {
    vi.stubGlobal("window", { resonateDesktop: { platform: "win32", features: ["title-bar"] } });
    expect(desktopHas("title-bar")).toBe(true);
    expect(desktopHas("mini-player")).toBe(false);
  });

  it("accepts a shell from before features existed", () => {
    vi.stubGlobal("window", { resonateDesktop: { platform: "linux" } });
    expect(desktopHas("title-bar")).toBe(false);
  });
});

describe("DESKTOP_FIRST_PAINT_SCRIPT", () => {
  function run(bridge: unknown) {
    const setAttribute = vi.fn();
    new Function("window", "document", DESKTOP_FIRST_PAINT_SCRIPT)(
      { resonateDesktop: bridge },
      { documentElement: { setAttribute } },
    );
    return setAttribute;
  }

  it("marks the document only in a window without a system title bar", () => {
    expect(run({ platform: "darwin", features: ["title-bar"] })).toHaveBeenCalledWith("data-desktop", "darwin");
    expect(run({ platform: "darwin" })).not.toHaveBeenCalled();
    expect(run(undefined)).not.toHaveBeenCalled();
  });
});
