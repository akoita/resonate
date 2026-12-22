/**
 * The Resonate desktop app (desktop/, #3046) loads this same web app and adds
 * one object to the page: `window.resonateDesktop`. Everything here is a no-op
 * in a normal browser.
 */

export type DesktopFeature = "title-bar" | "mini-player" | "commands";
export type DesktopCommand = "toggle-play" | "next" | "previous" | "mini-player";

export interface DesktopBridge {
  platform: string;
  features?: readonly string[];
  showMainWindow?: () => Promise<void>;
  onCommand?: (listener: (command: string) => void) => () => void;
}

declare global {
  interface Window {
    resonateDesktop?: DesktopBridge;
  }
}

export function desktopBridge(): DesktopBridge | null {
  return typeof window === "undefined" ? null : (window.resonateDesktop ?? null);
}

/** An installed shell may be older than the web app, so ask for each feature. */
export function desktopHas(feature: DesktopFeature): boolean {
  return desktopBridge()?.features?.includes(feature) ?? false;
}

/**
 * Runs before first paint: marks the document so the top bar becomes the
 * window's title bar (styles/desktop-app.css) without a jump.
 */
export const DESKTOP_FIRST_PAINT_SCRIPT =
  `try{var d=window.resonateDesktop;if(d&&d.features&&d.features.indexOf("title-bar")>-1)` +
  `document.documentElement.setAttribute("data-desktop",d.platform)}catch(e){}`;
