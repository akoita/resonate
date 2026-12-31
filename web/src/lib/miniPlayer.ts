import { desktopHas } from "./desktopApp";

/**
 * The mini player's window: a small one that stays on top of other apps.
 *
 * In the desktop app it is a child window the shell makes frameless and always
 * on top. In a browser it is a Document Picture-in-Picture window, where the
 * browser has it (Chrome and Edge today); elsewhere the mini player is not
 * offered. Either way the page keeps its playback and React renders into the
 * window's document, so there is one player and nothing to keep in step.
 *
 * Electron exposes the Picture-in-Picture API but closes its window at once
 * (electron/electron#39633), so the desktop app never uses it.
 */

/** The shell recognises the window by this name (desktop/src/window-policy.cjs). */
export const MINI_PLAYER_WINDOW = "resonate-mini-player";
export const MINI_PLAYER_SIZE = { width: 360, height: 120 } as const;

interface DocumentPictureInPicture {
  requestWindow(options: { width: number; height: number }): Promise<Window>;
}

function pictureInPicture(): DocumentPictureInPicture | null {
  if (typeof window === "undefined" || /\bElectron\//.test(navigator.userAgent)) return null;
  return (window as { documentPictureInPicture?: DocumentPictureInPicture }).documentPictureInPicture ?? null;
}

export function miniPlayerSupported(): boolean {
  return desktopHas("mini-player") || pictureInPicture() !== null;
}

let current: Window | null = null;
let opening = false;
const listeners = new Set<() => void>();

function set(next: Window | null) {
  if (current === next) return;
  current = next;
  listeners.forEach((listener) => listener());
}

export function getMiniPlayerWindow(): Window | null {
  return current;
}

export function getServerMiniPlayerWindow(): null {
  return null;
}

export function subscribeMiniPlayer(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Call from a click: browsers only open the window for a user action. */
export async function openMiniPlayer(): Promise<void> {
  if (current && !current.closed) {
    current.focus();
    return;
  }
  if (opening) return;
  opening = true;
  try {
    const opened = desktopHas("mini-player")
      ? window.open("about:blank", MINI_PLAYER_WINDOW)
      : ((await pictureInPicture()?.requestWindow({ ...MINI_PLAYER_SIZE })) ?? null);
    if (!opened) return;
    opened.addEventListener("pagehide", () => {
      if (current === opened) set(null);
    });
    set(opened);
  } catch {
    // Refused (no user action, or another window took its place): stay as we are.
  } finally {
    opening = false;
  }
}

export function closeMiniPlayer(): void {
  const open = current;
  set(null);
  open?.close();
}

export function toggleMiniPlayer(): void {
  if (current) closeMiniPlayer();
  else void openMiniPlayer();
}

/**
 * The page's own @font-face rules, with absolute file addresses, so the brand
 * typeface also loads in the mini player's separate document.
 */
export function fontFacesFor(family: string, sheets: Iterable<CSSStyleSheet>): string {
  const faces: string[] = [];
  for (const sheet of sheets) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // A stylesheet from another origin.
    }
    for (const rule of Array.from(rules)) {
      if (!rule.cssText.startsWith("@font-face") || !rule.cssText.includes(family)) continue;
      faces.push(
        rule.cssText.replace(/url\(["']?([^"')]+)["']?\)/g, (_match, file: string) => {
          return `url("${new URL(file, sheet.href ?? undefined).href}")`;
        }),
      );
    }
  }
  return faces.join("\n");
}
