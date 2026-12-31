import type { DesktopArea } from "./desktopApp";

/** What the page tells the desktop app about itself (components/player/DesktopControls.tsx). */

/** Marks what the taskbar preview may zoom in on: the cover, or the player bar's track. */
export const PREVIEW_ATTRIBUTE = "data-taskbar-preview";

/** The largest marked element that is entirely on screen, or null for the whole window. */
export function previewArea(
  elements: Iterable<Pick<Element, "getBoundingClientRect">>,
  viewport: { width: number; height: number },
): DesktopArea | null {
  let best: DesktopArea | null = null;
  for (const element of elements) {
    const { left, top, width, height } = element.getBoundingClientRect();
    const onScreen =
      width >= 1 && height >= 1 && left >= 0 && top >= 0 && left + width <= viewport.width && top + height <= viewport.height;
    if (onScreen && (!best || width * height > best.width * best.height)) {
      best = { x: left, y: top, width, height };
    }
  }
  return best;
}

/** The shell sends back an encoded path, so compare addresses, not their spelling. */
export function isSamePage(a: string, b: string): boolean {
  const normal = (path: string) => {
    const url = new URL(path, "https://resonate.invalid");
    return url.pathname + url.search;
  };
  return normal(a) === normal(b);
}

/** Settings › Desktop app, kept on this computer. Off until someone turns it on. */
const MINI_ON_MINIMIZE_KEY = "resonate.desktop.miniPlayerOnMinimize";
const listeners = new Set<() => void>();

export function getMiniPlayerOnMinimize(): boolean {
  try {
    return window.localStorage.getItem(MINI_ON_MINIMIZE_KEY) === "on";
  } catch {
    return false;
  }
}

export function setMiniPlayerOnMinimize(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(MINI_ON_MINIMIZE_KEY, "on");
    else window.localStorage.removeItem(MINI_ON_MINIMIZE_KEY);
  } catch {
    // No storage: the choice can't be kept, and the switch shows that.
  }
  listeners.forEach((listener) => listener());
}

export function subscribeMiniPlayerOnMinimize(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
