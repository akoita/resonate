import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  LYRIA_REALTIME_RETIRED_REASON,
  LYRIA_REALTIME_UNAVAILABLE_CODE,
  LYRIA_REALTIME_UNAVAILABLE_MESSAGE,
  type UseLyriaRealtimeOptions,
  type UseLyriaRealtimeReturn,
} from "./useLyriaRealtime";

type Effect = { fn: () => void | (() => void); deps?: unknown[] };
let slots: unknown[] = [];
let slotIndex = 0;
let pendingEffects: Effect[] = [];
let mounted: Array<{ deps?: unknown[]; cleanup?: void | (() => void) }> = [];

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useCallback: <T extends (...args: never[]) => unknown>(fn: T, deps?: unknown[]) => {
      const index = slotIndex++;
      const prev = slots[index] as { fn: T; deps?: unknown[] } | undefined;
      const changed =
        !prev ||
        !deps ||
        !prev.deps ||
        deps.some((dep, depIndex) => !Object.is(dep, prev.deps?.[depIndex]));
      if (changed) {
        slots[index] = { fn, deps };
      }
      return (slots[index] as { fn: T }).fn;
    },
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
      pendingEffects.push({ fn, deps });
    },
    useState: <T,>(initial: T | (() => T)) => {
      const index = slotIndex++;
      if (!(index in slots)) {
        slots[index] = typeof initial === "function" ? (initial as () => T)() : initial;
      }
      const setState = (next: T | ((previous: T) => T)) => {
        slots[index] = typeof next === "function" ? (next as (previous: T) => T)(slots[index] as T) : next;
      };
      return [slots[index] as T, setState] as const;
    },
    useRef: <T,>(initial: T) => {
      const index = slotIndex++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index] as { current: T };
    },
  };
});

let authToken: string | null = "jwt-user-1";
vi.mock("../components/auth/AuthProvider", () => ({
  useAuth: () => ({ token: authToken }),
}));
vi.mock("../lib/api", () => ({ API_BASE: "http://api.test" }));

type FakeSocket = {
  connected: boolean;
  handlers: Record<string, (...args: unknown[]) => void>;
  on: ReturnType<typeof vi.fn>;
  emit: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
};
const sockets: FakeSocket[] = [];
const ioMock = vi.fn((...args: [string, Record<string, unknown>]) => {
  void args;
  const socket: FakeSocket = {
    connected: true,
    handlers: {},
    on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      socket.handlers[event] = handler;
    }),
    emit: vi.fn(),
    disconnect: vi.fn(() => {
      socket.connected = false;
      socket.handlers["disconnect"]?.();
    }),
  };
  sockets.push(socket);
  return socket;
});
vi.mock("socket.io-client", () => ({
  io: (url: string, options: Record<string, unknown>) => ioMock(url, options),
}));

import { useLyriaRealtime } from "./useLyriaRealtime";

const runHook = <T,>(hook: () => T): T => hook();

function renderPass(options?: UseLyriaRealtimeOptions): UseLyriaRealtimeReturn {
  slotIndex = 0;
  pendingEffects = [];
  const state = runHook(() => useLyriaRealtime(options));
  pendingEffects.forEach((effect, index) => {
    const previous = mounted[index];
    const changed =
      !previous ||
      !effect.deps ||
      !previous.deps ||
      effect.deps.some((dep, depIndex) => !Object.is(dep, previous.deps?.[depIndex]));
    if (!changed) return;
    if (typeof previous?.cleanup === "function") previous.cleanup();
    mounted[index] = { deps: effect.deps, cleanup: effect.fn() };
  });
  return state;
}

describe("useLyriaRealtime (#2977)", () => {
  const audioContextSpy = vi.fn(function () {
    return {
      state: "running",
      currentTime: 0,
      destination: {},
      resume: vi.fn(),
      close: vi.fn(),
      createGain: () => ({ gain: { value: 0.8 }, connect: vi.fn() }),
      createBuffer: () => ({ duration: 0, getChannelData: () => new Float32Array(0) }),
      createBufferSource: () => ({ buffer: null, connect: vi.fn(), start: vi.fn() }),
    };
  });

  beforeEach(() => {
    slots = [];
    slotIndex = 0;
    pendingEffects = [];
    mounted = [];
    sockets.length = 0;
    authToken = "jwt-user-1";
    ioMock.mockClear();
    audioContextSpy.mockClear();
    (globalThis as unknown as { window?: unknown }).window = {
      AudioContext: audioContextSpy,
    };
  });

  it("defaults to retired without opening a socket or AudioContext, while preserving local controls", () => {
    let hook = renderPass();
    expect(hook.isAvailable).toBe(false);
    expect(hook.unavailableReason).toBe(LYRIA_REALTIME_RETIRED_REASON);
    expect(hook.isStreaming).toBe(false);
    expect(hook.error).toBeNull();

    hook.start("track-1");
    hook = renderPass();

    expect(hook.isAvailable).toBe(false);
    expect(hook.unavailableReason).toBe(LYRIA_REALTIME_RETIRED_REASON);
    expect(hook.isStreaming).toBe(false);
    expect(hook.error).toBe(LYRIA_REALTIME_UNAVAILABLE_MESSAGE);
    expect(ioMock).not.toHaveBeenCalled();
    expect(audioContextSpy).not.toHaveBeenCalled();

    hook.updateControls({ bpm: 132, density: 75 });
    hook = renderPass();
    expect(hook.controls).toEqual({
      bpm: 132,
      key: "C major",
      density: 75,
      brightness: 50,
    });
    expect(ioMock).not.toHaveBeenCalled();
  });

  it("handles server REALTIME_UNAVAILABLE for stale clients and preserves recordings across reconnects", () => {
    let hook = renderPass({ allowSocketConnect: true });
    expect(hook.isAvailable).toBe(true);

    hook.start("track-1");
    expect(ioMock).toHaveBeenCalledTimes(1);
    const socket = sockets[0];
    expect(socket.emit).toHaveBeenCalledWith("realtime:start", expect.objectContaining({ trackId: "track-1" }));

    socket.handlers["realtime:started"]({ sessionId: "rt_stale", available: true });
    socket.handlers["realtime:recording"]({ sessionId: "rt_stale", isRecording: true });
    socket.handlers["realtime:recorded"]({ sessionId: "rt_stale", audio: "UklGRg==" });
    hook = renderPass({ allowSocketConnect: true });
    expect(hook.isStreaming).toBe(true);
    expect(hook.recordedAudio).toBe("UklGRg==");

    socket.handlers["realtime:error"]({
      code: LYRIA_REALTIME_UNAVAILABLE_CODE,
      reason: LYRIA_REALTIME_RETIRED_REASON,
      retired: true,
      message: "Endpoint retired on server",
    });
    hook = renderPass({ allowSocketConnect: true });
    expect(hook.isStreaming).toBe(false);
    expect(hook.isRecording).toBe(false);
    expect(hook.isAvailable).toBe(false);
    expect(hook.unavailableReason).toBe(LYRIA_REALTIME_RETIRED_REASON);
    expect(hook.error).toBe("Endpoint retired on server");
    expect(hook.recordedAudio).toBe("UklGRg==");

    // Simulate disconnect + reconnect on the stale socket.
    socket.connected = false;
    socket.handlers["disconnect"]();
    hook = renderPass({ allowSocketConnect: true });
    expect(hook.error).toBe("Endpoint retired on server");
    expect(hook.recordedAudio).toBe("UklGRg==");

    socket.connected = true;
    socket.handlers["connect"]();
    hook = renderPass({ allowSocketConnect: true });
    expect(hook.isAvailable).toBe(false);
    expect(hook.isStreaming).toBe(false);
    expect(hook.error).toBe("Endpoint retired on server");
    expect(socket.emit).toHaveBeenCalledTimes(1);

    // Retrying start after retirement does not emit or open another socket.
    hook.start("track-1");
    hook = renderPass({ allowSocketConnect: true });
    expect(ioMock).toHaveBeenCalledTimes(1);
    expect(socket.emit).toHaveBeenCalledTimes(1);
    expect(hook.error).toBe("Endpoint retired on server");

    // Token refresh after retirement does not reconnect a socket.
    authToken = "jwt-user-2";
    renderPass({ allowSocketConnect: true });
    expect(socket.disconnect).toHaveBeenCalledTimes(1);
    expect(ioMock).toHaveBeenCalledTimes(1);
  });
});
