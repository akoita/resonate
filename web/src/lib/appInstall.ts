import { desktopBridge } from "./desktopApp";
import { detectDesktopSystem, type DesktopSystem } from "./desktopDownloads";

/**
 * Offering Resonate as an app (#3117): the desktop app on a computer, the
 * home screen on a phone or tablet.
 *
 * A web page cannot ask whether the desktop app is installed. So the offer is
 * a plain "Install app" entry that stays in the browser and is never shown
 * inside the app itself.
 */

/** Chrome and Edge's install question, kept until a button asks it. */
type InstallQuestion = Event & {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export type AppOffer =
  /** A computer: the desktop app's installer. */
  | { kind: "desktop"; system: DesktopSystem }
  /** A phone or tablet whose browser can add the app itself. */
  | { kind: "install" }
  /** A phone or tablet where the person adds it from the browser's menu. */
  | { kind: "homeScreen"; device: "ios" | "android" };

/** An iPhone or iPad (which calls itself a Mac), an Android device, or neither. */
export function detectTouchDevice(userAgent: string, maxTouchPoints = 0): "ios" | "android" | null {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "ios";
  if (/Macintosh/i.test(userAgent) && maxTouchPoints > 1) return "ios";
  if (/Android/i.test(userAgent)) return "android";
  return null;
}

/** What to offer this visitor, or null when they already run Resonate as an app. */
export function appOfferFor(input: {
  userAgent: string;
  maxTouchPoints: number;
  insideApp: boolean;
  canInstall: boolean;
}): AppOffer | null {
  if (input.insideApp) return null;
  const device = detectTouchDevice(input.userAgent, input.maxTouchPoints);
  if (device) return input.canInstall ? { kind: "install" } : { kind: "homeScreen", device };
  const system = detectDesktopSystem(input.userAgent, input.maxTouchPoints);
  return system ? { kind: "desktop", system } : null;
}

let question: InstallQuestion | null = null;
let snapshot: AppOffer | null | undefined;
let listening = false;
const listeners = new Set<() => void>();

function changed() {
  snapshot = undefined;
  for (const listener of listeners) listener();
}

/** The desktop app's window, or the web app opened from a home screen. */
function insideApp(): boolean {
  if (desktopBridge() !== null) return true;
  if ((navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  return typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches;
}

function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    // Keeps the browser's own banner away: the offer is ours to time.
    event.preventDefault();
    question = event as InstallQuestion;
    changed();
  });
  window.addEventListener("appinstalled", () => {
    question = null;
    changed();
  });
}

// The browser asks early, often before any component mounts.
listen();

export function subscribeAppOffer(listener: () => void): () => void {
  listen();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The offer for this visitor. */
export function currentAppOffer(): AppOffer | null {
  if (snapshot === undefined) {
    snapshot = appOfferFor({
      userAgent: navigator.userAgent,
      maxTouchPoints: navigator.maxTouchPoints,
      insideApp: insideApp(),
      canInstall: question !== null,
    });
  }
  return snapshot;
}

/** Asks the browser's install question. True when the person said yes. */
export async function installToHomeScreen(): Promise<boolean> {
  const asked = question;
  if (!asked) return false;
  question = null;
  await asked.prompt();
  const { outcome } = await asked.userChoice;
  changed();
  return outcome === "accepted";
}

/** Test seam: forget everything this module remembers. */
export function resetAppOfferForTests() {
  question = null;
  snapshot = undefined;
}
