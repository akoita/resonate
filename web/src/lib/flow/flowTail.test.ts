import { describe, expect, it, vi } from "vitest";
import { FlowTail, type FlowAudio } from "./flowTail";

/** A stand-in audio element whose clock the test moves by hand. */
function fakeAudio(over: Partial<FlowAudio> = {}) {
  const listeners = new Map<string, Set<() => void>>();
  const el = {
    src: "",
    currentTime: 0,
    duration: 100,
    volume: 1,
    muted: false,
    paused: true,
    ended: false,
    readyState: 4,
    error: null,
    playbackRate: 1,
    preload: "",
    play: vi.fn(async () => {
      el.paused = false;
    }),
    pause: vi.fn(() => {
      el.paused = true;
    }),
    load: vi.fn(),
    removeAttribute: vi.fn((name: string) => {
      if (name === "src") el.src = "";
    }),
    addEventListener: vi.fn((type: string, fn: () => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: () => void) => {
      listeners.get(type)?.delete(fn);
    }),
    ...over,
  };
  const emit = (type: string) => listeners.get(type)?.forEach((fn) => fn());
  return { el: el as unknown as FlowAudio & typeof el, emit, listeners };
}

async function armed(mainTime = 90) {
  const main = { src: "https://audio.test/a.mp3", currentTime: mainTime };
  const tail = fakeAudio();
  const flow = new FlowTail(tail.el, main, () => {});
  tail.emit("loadedmetadata");
  await Promise.resolve();
  return { main, tail, flow };
}

describe("FlowTail", () => {
  it("loads the same audio silently and starts at the player's position", async () => {
    const { tail, flow } = await armed(90);
    expect(tail.el.src).toBe("https://audio.test/a.mp3");
    expect(tail.el.muted).toBe(true);
    expect(tail.el.volume).toBe(0);
    expect(tail.el.currentTime).toBe(90);
    expect(tail.el.play).toHaveBeenCalled();
    expect(flow.phase).toBe("armed");
  });

  it("nudges its speed toward the player and reports ready once aligned", async () => {
    const { main, tail, flow } = await armed(90);
    tail.el.currentTime = 90.2;
    flow.follow(main);
    expect(tail.el.playbackRate).toBeLessThan(1);
    expect(flow.ready(main)).toBe(false);
    tail.el.currentTime = 89.8;
    flow.follow(main);
    expect(tail.el.playbackRate).toBeGreaterThan(1);
    tail.el.currentTime = 90.01;
    expect(flow.ready(main)).toBe(true);
  });

  it("jumps instead of drifting when it is far off", async () => {
    const { main, tail, flow } = await armed(90);
    tail.el.currentTime = 80;
    flow.follow(main);
    expect(tail.el.currentTime).toBe(90);
    expect(tail.el.playbackRate).toBe(1);
  });

  it("is not ready while it cannot play", async () => {
    const { main, tail, flow } = await armed(90);
    tail.el.readyState = 1;
    expect(flow.ready(main)).toBe(false);
    tail.el.readyState = 4;
    tail.el.paused = true;
    expect(flow.ready(main)).toBe(false);
  });

  it("is never ready when the browser refuses to start it", async () => {
    const main = { src: "https://audio.test/a.mp3", currentTime: 90 };
    const tail = fakeAudio({ play: vi.fn(async () => { throw new Error("NotAllowedError"); }) });
    const flow = new FlowTail(tail.el, main, () => {});
    tail.emit("loadedmetadata");
    await Promise.resolve();
    await Promise.resolve();
    tail.el.paused = false;
    expect(flow.ready(main)).toBe(false);
  });

  it("unmutes at no level before the handover, and reports a browser that paused it", async () => {
    const { tail, flow } = await armed(92);
    expect(flow.unmute()).toBe(true);
    expect(tail.el.muted).toBe(false);
    expect(tail.el.volume).toBe(0);

    const second = await armed(92);
    Object.defineProperty(second.tail.el, "muted", {
      get: () => false,
      set: () => {
        second.tail.el.paused = true;
      },
    });
    expect(second.flow.unmute()).toBe(false);
  });

  it("takes over at the player's level and fades out to the end of the track", async () => {
    const { tail, flow } = await armed(92);
    tail.el.playbackRate = 1.05;
    flow.takeOver(0.8);
    expect(flow.phase).toBe("fading");
    expect(tail.el.muted).toBe(false);
    expect(tail.el.volume).toBeCloseTo(0.8);
    expect(tail.el.playbackRate).toBe(1);

    tail.el.currentTime = 96; // half of the 8 seconds left
    expect(flow.fade(0.8)).toBe(true);
    expect(tail.el.volume).toBeCloseTo(0.8 * Math.cos(Math.PI / 4));

    tail.el.currentTime = 100;
    expect(flow.fade(0.8)).toBe(false);
    expect(flow.phase).toBe("done");
    expect(tail.el.pause).toHaveBeenCalled();
    expect(tail.el.src).toBe("");
  });

  it("stop is safe to call twice and removes its listeners", async () => {
    const { tail, flow } = await armed();
    flow.stop();
    flow.stop();
    expect(tail.el.pause).toHaveBeenCalledTimes(1);
    expect([...tail.listeners.values()].every((set) => set.size === 0)).toBe(true);
  });
});
