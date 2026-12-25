import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A window the mini player can open; `leave` is the person closing it. */
function fakeWindow() {
  let onPageHide = () => {};
  const opened = {
    closed: false,
    focus: vi.fn(),
    close: vi.fn(),
    addEventListener: (_type: string, listener: () => void) => {
      onPageHide = listener;
    },
  };
  return { opened, leave: () => onPageHide() };
}

const CHROME = "Mozilla/5.0 Chrome/150.0.0.0 Safari/537.36";
const ELECTRON = "Mozilla/5.0 Chrome/150.0.0.0 Electron/45.7.0 Safari/537.36";

async function load(globals: { window: object; userAgent?: string }) {
  vi.stubGlobal("window", globals.window);
  vi.stubGlobal("navigator", { userAgent: globals.userAgent ?? CHROME });
  return import("./miniPlayer");
}

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe("mini player window", () => {
  it("is not offered where no window can stay on top", async () => {
    const mini = await load({ window: {} });
    expect(mini.miniPlayerSupported()).toBe(false);
  });

  it("ignores Electron's Picture-in-Picture, which closes at once", async () => {
    const mini = await load({ window: { documentPictureInPicture: {} }, userAgent: ELECTRON });
    expect(mini.miniPlayerSupported()).toBe(false);
  });

  it("opens the browser's window once, and follows it when the person closes it", async () => {
    const { opened, leave } = fakeWindow();
    const requestWindow = vi.fn(async () => opened);
    const mini = await load({ window: { documentPictureInPicture: { requestWindow } } });
    const changed = vi.fn();
    mini.subscribeMiniPlayer(changed);

    await Promise.all([mini.openMiniPlayer(), mini.openMiniPlayer()]);
    expect(requestWindow).toHaveBeenCalledTimes(1);
    expect(mini.getMiniPlayerWindow()).toBe(opened);

    await mini.openMiniPlayer();
    expect(opened.focus).toHaveBeenCalled();

    leave();
    expect(mini.getMiniPlayerWindow()).toBeNull();
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("asks the desktop app by the window name its shell knows", async () => {
    const { opened } = fakeWindow();
    const open = vi.fn(() => opened);
    const mini = await load({
      window: { open, resonateDesktop: { platform: "linux", features: ["mini-player"] } },
      userAgent: ELECTRON,
    });
    mini.toggleMiniPlayer();
    expect(open).toHaveBeenCalledWith("about:blank", "resonate-mini-player");
    mini.toggleMiniPlayer();
    expect(opened.close).toHaveBeenCalled();
    expect(mini.getMiniPlayerWindow()).toBeNull();
  });

  it("stays closed when the browser refuses", async () => {
    const requestWindow = vi.fn(async () => Promise.reject(new Error("NotAllowedError")));
    const mini = await load({ window: { documentPictureInPicture: { requestWindow } } });
    await mini.openMiniPlayer();
    expect(mini.getMiniPlayerWindow()).toBeNull();
  });
});

describe("fontFacesFor", () => {
  it("copies the family's faces with absolute addresses and skips closed sheets", async () => {
    const { fontFacesFor } = await load({ window: {} });
    const face = (family: string) => ({
      cssText: `@font-face { font-family: "${family}"; src: url("../media/a.woff2") format("woff2"); }`,
    });
    const sheet = {
      href: "https://app.example/_next/static/css/x.css",
      cssRules: [face("Be Vietnam Pro"), face("Other"), { cssText: ".a { color: red; }" }],
    };
    const closed = { get cssRules(): never { throw new Error("SecurityError"); } };
    const css = fontFacesFor("Be Vietnam Pro", [closed, sheet] as unknown as CSSStyleSheet[]);
    expect(css).toContain('url("https://app.example/_next/static/media/a.woff2")');
    expect(css).not.toContain("Other");
    expect(css.match(/@font-face/g)).toHaveLength(1);
  });
});
