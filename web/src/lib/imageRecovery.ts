/**
 * Pictures that failed to load try again by themselves: a little later, when
 * the connection returns, and when the listener comes back to the window
 * (which is also what happens after the computer wakes). The picture alone is
 * fetched again, so nothing else on the page moves and the music keeps
 * playing. A listener never has to reload the page for a missing cover.
 */

/** Waits before the unprompted retries; later ones need a reason to try. */
export const IMAGE_RETRY_DELAYS_MS = [2_000, 8_000, 30_000];
/** A picture that is really gone stops being asked for. */
export const IMAGE_RETRY_LIMIT = 8;
/** Coming back to the window twice in a row asks once. */
export const IMAGE_RETRY_MIN_GAP_MS = 5_000;

type Failed = { src: string; attempts: number; lastTry: number; timer: ReturnType<typeof setTimeout> | null };

function retryableSrc(img: HTMLImageElement): string | null {
  const src = img.getAttribute("src");
  if (!src || src.startsWith("data:") || src.startsWith("blob:")) return null;
  return src;
}

export function startImageRecovery(win: Window & typeof globalThis = window): () => void {
  const doc = win.document;
  const isImage = (target: unknown): target is HTMLImageElement => target instanceof win.HTMLImageElement;
  const failed = new Map<HTMLImageElement, Failed>();

  const forget = (img: HTMLImageElement) => {
    const entry = failed.get(img);
    if (entry?.timer) clearTimeout(entry.timer);
    failed.delete(img);
  };

  const retry = (img: HTMLImageElement, now: number) => {
    const entry = failed.get(img);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = null;
    const src = retryableSrc(img);
    // Gone from the page, or the page already put another picture there.
    if (!img.isConnected || src !== entry.src) {
      failed.delete(img);
      return;
    }
    if (entry.attempts >= IMAGE_RETRY_LIMIT) return;
    entry.attempts += 1;
    entry.lastTry = now;
    // Setting the same address again makes the browser fetch it again.
    img.setAttribute("src", src);
  };

  const noteFailure = (img: HTMLImageElement) => {
    const src = retryableSrc(img);
    if (!src) return;
    let entry = failed.get(img);
    if (!entry || entry.src !== src) {
      if (entry?.timer) clearTimeout(entry.timer);
      entry = { src, attempts: 0, lastTry: 0, timer: null };
      failed.set(img, entry);
    }
    const delay = IMAGE_RETRY_DELAYS_MS[entry.attempts];
    if (delay === undefined || entry.timer) return;
    entry.timer = setTimeout(() => {
      const current = failed.get(img);
      if (!current) return;
      current.timer = null;
      // Offline: the "online" event tries instead.
      if (win.navigator.onLine === false) return;
      retry(img, Date.now());
    }, delay);
  };

  const onError = (event: Event) => {
    if (isImage(event.target)) noteFailure(event.target);
  };

  const onLoad = (event: Event) => {
    if (isImage(event.target)) forget(event.target);
  };

  const retryAll = () => {
    if (doc.visibilityState === "hidden") return;
    const now = Date.now();
    for (const [img, entry] of [...failed]) {
      if (now - entry.lastTry < IMAGE_RETRY_MIN_GAP_MS) continue;
      retry(img, now);
    }
  };

  // "error" and "load" do not bubble: listen on the way down.
  doc.addEventListener("error", onError, true);
  doc.addEventListener("load", onLoad, true);
  win.addEventListener("online", retryAll);
  win.addEventListener("focus", retryAll);
  win.addEventListener("pageshow", retryAll);
  doc.addEventListener("visibilitychange", retryAll);

  // Pictures in the first HTML can fail before this starts listening.
  for (const img of Array.from(doc.images ?? [])) {
    if (img.complete && img.naturalWidth === 0) noteFailure(img);
  }

  return () => {
    doc.removeEventListener("error", onError, true);
    doc.removeEventListener("load", onLoad, true);
    win.removeEventListener("online", retryAll);
    win.removeEventListener("focus", retryAll);
    win.removeEventListener("pageshow", retryAll);
    doc.removeEventListener("visibilitychange", retryAll);
    for (const img of [...failed.keys()]) forget(img);
  };
}
