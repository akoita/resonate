import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IMAGE_RETRY_LIMIT, startImageRecovery } from "./imageRecovery";

class FakeImage {
  isConnected = true;
  complete = false;
  naturalWidth = 0;
  sets: string[] = [];
  constructor(private src: string | null) {}
  getAttribute(name: string) {
    return name === "src" ? this.src : null;
  }
  setAttribute(name: string, value: string) {
    if (name !== "src") return;
    this.src = value;
    this.sets.push(value);
  }
}

function fakeWindow(images: FakeImage[] = []) {
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const target = () => ({
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: (event: unknown) => void) => listeners.get(type)?.delete(fn),
  });
  const document = { ...target(), visibilityState: "visible", images };
  const win = { ...target(), document, navigator: { onLine: true }, HTMLImageElement: FakeImage };
  const emit = (type: string, eventTarget?: unknown) =>
    [...(listeners.get(type) ?? [])].forEach((fn) => fn({ target: eventTarget }));
  return { win: win as unknown as Window & typeof globalThis, raw: win, emit, count: () => [...listeners.values()].reduce((n, s) => n + s.size, 0) };
}

describe("startImageRecovery", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("asks again a little later for a cover that failed, then stops once it loads", () => {
    const { win, emit } = fakeWindow();
    startImageRecovery(win);
    const img = new FakeImage("/catalog/releases/r1/artwork");
    emit("error", img);
    vi.advanceTimersByTime(1_999);
    expect(img.sets).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(img.sets).toEqual(["/catalog/releases/r1/artwork"]);
    emit("load", img);
    emit("focus");
    vi.advanceTimersByTime(60_000);
    expect(img.sets).toHaveLength(1);
  });

  it("waits for the connection when offline, then tries as soon as it returns", () => {
    const { win, raw, emit } = fakeWindow();
    startImageRecovery(win);
    const img = new FakeImage("https://cdn.example/a.jpg");
    raw.navigator.onLine = false;
    emit("error", img);
    vi.advanceTimersByTime(10_000);
    expect(img.sets).toEqual([]);
    raw.navigator.onLine = true;
    emit("online");
    expect(img.sets).toHaveLength(1);
  });

  it("tries when the listener comes back to the window, but not twice in a row", () => {
    const { win, raw, emit } = fakeWindow();
    startImageRecovery(win);
    const img = new FakeImage("https://cdn.example/a.jpg");
    raw.navigator.onLine = false;
    emit("error", img);
    raw.document.visibilityState = "hidden";
    emit("visibilitychange");
    expect(img.sets).toHaveLength(0);
    raw.document.visibilityState = "visible";
    emit("visibilitychange");
    emit("focus");
    expect(img.sets).toHaveLength(1);
  });

  it("gives up on a picture that is really gone", () => {
    const { win, emit } = fakeWindow();
    startImageRecovery(win);
    const img = new FakeImage("https://cdn.example/gone.jpg");
    for (let round = 0; round < 30; round += 1) {
      emit("error", img);
      vi.advanceTimersByTime(60_000);
      emit("focus");
    }
    expect(img.sets).toHaveLength(IMAGE_RETRY_LIMIT);
  });

  it("leaves alone pictures made in the page, replaced by the page, or gone from it", () => {
    const { win, emit } = fakeWindow();
    startImageRecovery(win);
    const inline = new FakeImage("data:image/png;base64,AAAA");
    const replaced = new FakeImage("https://cdn.example/a.jpg");
    const removed = new FakeImage("https://cdn.example/b.jpg");
    [inline, replaced, removed].forEach((img) => emit("error", img));
    replaced.setAttribute("src", "https://cdn.example/fallback.jpg");
    replaced.sets = [];
    removed.isConnected = false;
    vi.advanceTimersByTime(60_000);
    emit("online");
    expect([inline.sets, replaced.sets, removed.sets]).toEqual([[], [], []]);
  });

  it("also tries a cover that failed before the page started listening", () => {
    const broken = new FakeImage("/catalog/releases/r1/artwork");
    broken.complete = true;
    const stillLoading = new FakeImage("/catalog/releases/r2/artwork");
    const { win } = fakeWindow([broken, stillLoading]);
    startImageRecovery(win);
    vi.advanceTimersByTime(2_000);
    expect([broken.sets.length, stillLoading.sets.length]).toEqual([1, 0]);
  });

  it("removes every listener when stopped", () => {
    const { win, emit, count } = fakeWindow();
    const stop = startImageRecovery(win);
    const img = new FakeImage("https://cdn.example/a.jpg");
    emit("error", img);
    stop();
    vi.advanceTimersByTime(60_000);
    expect(count()).toBe(0);
    expect(img.sets).toEqual([]);
  });
});
