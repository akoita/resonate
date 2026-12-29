import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACCOUNT_CHANGE_SETTLE_MS,
  AWAY_REFRESH_AFTER_MS,
  startAccountLiveUpdates,
} from "./accountLiveUpdates";

type Handler = (...args: unknown[]) => void;

function setup(initialVisibility = "visible") {
  const handlers: Record<string, Handler> = {};
  const socket = {
    on: vi.fn((event: string, handler: Handler) => {
      handlers[event] = handler;
    }),
    disconnect: vi.fn(),
  };
  const io = vi.fn(() => socket);
  const listeners = new Set<() => void>();
  const doc = {
    visibilityState: initialVisibility,
    addEventListener: (_type: "visibilitychange", listener: () => void) => void listeners.add(listener),
    removeEventListener: (_type: "visibilitychange", listener: () => void) => void listeners.delete(listener),
  };
  let clock = 1_000_000;
  const refresh = vi.fn();
  const stop = startAccountLiveUpdates({
    baseUrl: "http://api.test",
    token: "token-1",
    refresh,
    io: io as never,
    doc,
    now: () => clock,
  });
  return {
    io,
    socket,
    handlers,
    refresh,
    stop,
    listeners,
    setVisibility(state: string, afterMs = 0) {
      clock += afterMs;
      doc.visibilityState = state;
      listeners.forEach((listener) => listener());
    },
    settle: () => vi.advanceTimersByTime(ACCOUNT_CHANGE_SETTLE_MS),
  };
}

describe("startAccountLiveUpdates", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("connects signed in, so the server can deliver to this person only", () => {
    const { io } = setup();
    expect(io).toHaveBeenCalledWith("http://api.test", expect.objectContaining({ auth: { token: "token-1" } }));
  });

  it("reads an area again when the server says it changed", () => {
    const { handlers, refresh, settle } = setup();
    handlers["account.changed"]({ area: "library" });
    expect(refresh).not.toHaveBeenCalled();
    settle();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith("library");
  });

  it("turns a burst of changes into one refresh per area", () => {
    const { handlers, refresh, settle } = setup();
    for (let i = 0; i < 20; i++) handlers["account.changed"]({ area: "library" });
    handlers["account.changed"]({ area: "playlists" });
    settle();
    expect(refresh.mock.calls.map(([area]) => area).sort()).toEqual(["library", "playlists"]);
    // A change after the refresh is a new one.
    handlers["account.changed"]({ area: "library" });
    settle();
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it("ignores messages it does not understand", () => {
    const { handlers, refresh, settle } = setup();
    handlers["account.changed"]({ area: "wallet" });
    handlers["account.changed"](null);
    handlers["account.changed"]("library");
    settle();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("reads everything again after the connection was lost, not on the first connection", () => {
    const { handlers, refresh, settle } = setup();
    handlers.connect();
    settle();
    expect(refresh).not.toHaveBeenCalled();
    handlers.connect();
    settle();
    expect(refresh.mock.calls.map(([area]) => area).sort()).toEqual(["library", "playlists"]);
  });

  it("reads everything again when the app is looked at after a while away", () => {
    const { refresh, settle, setVisibility } = setup();
    setVisibility("hidden");
    setVisibility("visible", AWAY_REFRESH_AFTER_MS - 1);
    settle();
    expect(refresh).not.toHaveBeenCalled();
    setVisibility("hidden");
    setVisibility("visible", AWAY_REFRESH_AFTER_MS);
    settle();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("stops: no refresh after, connection closed, nothing left listening", () => {
    const { handlers, refresh, settle, stop, socket, listeners } = setup();
    handlers["account.changed"]({ area: "library" });
    stop();
    settle();
    handlers["account.changed"]({ area: "playlists" });
    settle();
    expect(refresh).not.toHaveBeenCalled();
    expect(socket.disconnect).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(0);
  });
});
