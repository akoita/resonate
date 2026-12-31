/**
 * "Tell us" (#3034): what a tester's feedback says about where they were, and
 * the rules for the one gentle question the app asks by itself.
 *
 * The page is sent as its route (`/release/[id]`), never the address, so
 * feedback doesn't say which release, person or search was on screen.
 */
import { getAnalyticsConsentState } from "./analyticsConsent";
import type { FeedbackMoment } from "./api";

export const FEEDBACK_MESSAGE_MAX = 1000;

type RouteParams = Record<string, string | string[] | undefined>;

function decode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** The page as a route: every value taken from the address is replaced by its name. */
export function feedbackPage(pathname: string | null, params: RouteParams | null): string {
  const names = new Map<string, string>();
  for (const [name, value] of Object.entries(params ?? {})) {
    for (const part of Array.isArray(value) ? value : [value]) {
      if (part) names.set(decode(part), name);
    }
  }
  const segments = (pathname ?? "/").split("/").filter(Boolean).map(decode);
  const route = segments.map((segment) => {
    const name = names.get(segment);
    if (name) return `[${name}]`;
    // Not a page name we could have written: don't pass it on.
    return /^[a-z][a-z-]{0,39}$/.test(segment) ? segment : "[value]";
  });
  return `/${route.join("/")}`;
}

// ── The question the app asks by itself ────────────────────────────────────

export const FEEDBACK_PROMPT_STORAGE_KEY = "resonate.feedbackPrompt";
/** At most one question a week, whatever happens. */
export const FEEDBACK_PROMPT_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
/** Only a release this new counts as "just went live". */
export const RELEASE_LIVE_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

const MOMENTS: readonly FeedbackMoment[] = ["dj_session", "release_live"];

export interface FeedbackPromptState {
  /** The person turned the questions off. */
  off: boolean;
  /** Moments already asked about in this browser: each is asked once. */
  asked: FeedbackMoment[];
  lastAskedAt: number | null;
}

/** Lenient: anything unrecognised falls back to "never asked". */
export function parseFeedbackPromptState(raw: string | null): FeedbackPromptState {
  let value: Partial<Record<keyof FeedbackPromptState, unknown>> | null = null;
  try {
    value = raw ? JSON.parse(raw) : null;
  } catch {
    // Damaged storage counts as empty.
  }
  return {
    off: value?.off === true,
    asked: Array.isArray(value?.asked) ? MOMENTS.filter((moment) => (value.asked as unknown[]).includes(moment)) : [],
    lastAskedAt: typeof value?.lastAskedAt === "number" && Number.isFinite(value.lastAskedAt) ? value.lastAskedAt : null,
  };
}

export function mayAskFeedback(state: FeedbackPromptState, moment: FeedbackMoment, now: number): boolean {
  if (state.off || state.asked.includes(moment)) return false;
  return state.lastAskedAt === null || now - state.lastAskedAt >= FEEDBACK_PROMPT_COOLDOWN_MS;
}

/** Whether an owner's release page is showing music that just went live. */
export function isNewlyLive(release: { status: string; createdAt: string }, now: number): boolean {
  const age = now - new Date(release.createdAt).getTime();
  return ["ready", "published"].includes(release.status) && age >= 0 && age < RELEASE_LIVE_WINDOW_MS;
}

/** Storage that can't be read: a question that can't be remembered would come back, so none is asked. */
export const FEEDBACK_PROMPT_UNAVAILABLE = "unavailable";

export function getFeedbackPromptSnapshot(): string | null {
  try {
    return globalThis.localStorage.getItem(FEEDBACK_PROMPT_STORAGE_KEY);
  } catch {
    return FEEDBACK_PROMPT_UNAVAILABLE;
  }
}

function write(state: FeedbackPromptState): boolean {
  try {
    globalThis.localStorage.setItem(FEEDBACK_PROMPT_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

let current: FeedbackMoment | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export function subscribeFeedbackPrompt(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The moment the app would like to ask about now, if any. */
export function getFeedbackMoment(): FeedbackMoment | null {
  return current;
}

/** Something worth asking about just happened. Does nothing when the rules say no. */
export function offerFeedbackMoment(moment: FeedbackMoment, now: number = Date.now()): void {
  const raw = getFeedbackPromptSnapshot();
  if (current || raw === FEEDBACK_PROMPT_UNAVAILABLE) return;
  // The usage question comes first, and never two questions in a row.
  const consent = getAnalyticsConsentState();
  if (consent.known && consent.needsDecision) return;
  if (!mayAskFeedback(parseFeedbackPromptState(raw), moment, now)) return;
  current = moment;
  notify();
}

/** The question is on screen: it counts as asked, answered or not. */
export function markFeedbackAsked(moment: FeedbackMoment, now: number = Date.now()): void {
  const state = parseFeedbackPromptState(getFeedbackPromptSnapshot());
  if (state.asked.includes(moment)) return;
  write({ ...state, asked: [...state.asked, moment], lastAskedAt: now });
}

export function closeFeedbackMoment(): void {
  current = null;
  notify();
}

/** Settings › Help & tips, or "Don't ask again" on the question. */
export function setFeedbackPromptOff(off: boolean): boolean {
  const saved = write({ ...parseFeedbackPromptState(getFeedbackPromptSnapshot()), off });
  if (off) current = null;
  notify();
  return saved;
}

// ── The optional picture ───────────────────────────────────────────────────

export const FEEDBACK_PICTURE_ACCEPT = "image/png,image/jpeg,image/webp";
const PICTURE_MAX_SOURCE_BYTES = 40 * 1024 * 1024;
const PICTURE_MAX_SIDE = 1920;

/**
 * Redraws the picture as a JPEG no larger than needed to read it. Drawing it
 * again also drops what the device wrote in the file, such as a location.
 * Null when it can't be read as a picture.
 */
export async function prepareFeedbackPicture(file: File): Promise<File | null> {
  if (file.size > PICTURE_MAX_SOURCE_BYTES) return null;
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!bitmap) return null;
  try {
    const scale = Math.min(1, PICTURE_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.fillStyle = "#090909";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
    return blob && new File([blob], "feedback.jpg", { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}
