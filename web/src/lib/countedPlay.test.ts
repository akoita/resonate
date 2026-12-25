import { beforeEach, describe, expect, it, vi } from "vitest";
import { CountedPlayTracker } from "./countedPlay";
import { markAssistantPlay, resetAssistantPlayAttribution } from "./assistantPlayAttribution";
import type { LocalTrack } from "./localLibrary";

const remote = { id: "t1", catalogTrackId: "t1", source: "remote", title: "Song" } as unknown as LocalTrack;
const local = { id: "local-1", source: "local", title: "Local" } as unknown as LocalTrack;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
/** Simulates normal playback updates every quarter second from `from` to `to`. */
const play = (tracker: CountedPlayTracker, instanceId: string, from: number, to: number) => {
  for (let t = from; t <= to; t += 0.25) tracker.progress("jwt", instanceId, t);
};

describe("counted plays (#3012)", () => {
  const api = { start: vi.fn(), finish: vi.fn() };
  let tracker: CountedPlayTracker;

  beforeEach(() => {
    vi.resetAllMocks();
    resetAssistantPlayAttribution();
    api.start.mockResolvedValue({ playToken: "tok", requiredSeconds: 30 });
    api.finish.mockResolvedValue({ counted: true });
    tracker = new CountedPlayTracker(api);
  });

  it("starts one play per playback instance of a catalog track", () => {
    tracker.begin("jwt", remote, "i1");
    tracker.begin("jwt", remote, "i1");
    expect(api.start).toHaveBeenCalledTimes(1);
    expect(api.start).toHaveBeenCalledWith("jwt", { trackId: "t1" });
  });

  it("never counts local files or signed-out listening", () => {
    tracker.begin("jwt", local, "i1");
    tracker.begin(null, remote, "i2");
    expect(api.start).not.toHaveBeenCalled();
  });

  it("finishes once the required seconds were heard, and only once", async () => {
    tracker.begin("jwt", remote, "i1");
    play(tracker, "i1", 0, 12);
    await flush();
    expect(api.finish).not.toHaveBeenCalled();
    play(tracker, "i1", 12.25, 31);
    await flush();
    play(tracker, "i1", 31.25, 45);
    await flush();
    expect(api.finish).toHaveBeenCalledTimes(1);
    expect(api.finish).toHaveBeenCalledWith("jwt", { playToken: "tok", listenedSeconds: 31 });
  });

  it("does not count a resumed position or a seek forward as time heard", async () => {
    tracker.begin("jwt", remote, "i1");
    tracker.progress("jwt", "i1", 95);
    play(tracker, "i1", 95.25, 100);
    tracker.progress("jwt", "i1", 180);
    await flush();
    expect(api.finish).not.toHaveBeenCalled();
    play(tracker, "i1", 180.25, 206);
    await flush();
    expect(api.finish).toHaveBeenCalledTimes(1);
  });

  it("ignores progress from an older playback instance", async () => {
    tracker.begin("jwt", remote, "i1");
    tracker.begin("jwt", remote, "i2");
    play(tracker, "i1", 0, 40);
    await flush();
    expect(api.finish).not.toHaveBeenCalled();
  });

  it("does nothing more when the server says the track cannot count", async () => {
    api.start.mockResolvedValue({ playToken: null });
    tracker.begin("jwt", remote, "i1");
    play(tracker, "i1", 0, 40);
    await flush();
    play(tracker, "i1", 40.25, 50);
    await flush();
    expect(api.finish).not.toHaveBeenCalled();
  });

  it("marks plays an outside assistant started", () => {
    markAssistantPlay("cmd-1", ["t1"]);
    tracker.begin("jwt", remote, "i1");
    expect(api.start).toHaveBeenCalledWith("jwt", { trackId: "t1", initiator: "external_agent", playbackCommandId: "cmd-1" });
  });
});
