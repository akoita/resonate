import { beforeEach, describe, expect, it, vi } from "vitest";
import { CountedPlayTracker } from "./countedPlay";
import { markAssistantPlay, resetAssistantPlayAttribution } from "./assistantPlayAttribution";
import type { LocalTrack } from "./localLibrary";

const remote = { id: "t1", catalogTrackId: "t1", source: "remote", title: "Song" } as unknown as LocalTrack;
const local = { id: "local-1", source: "local", title: "Local" } as unknown as LocalTrack;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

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
    tracker.progress("jwt", "i1", 12);
    await flush();
    expect(api.finish).not.toHaveBeenCalled();
    tracker.progress("jwt", "i1", 31);
    await flush();
    tracker.progress("jwt", "i1", 45);
    await flush();
    expect(api.finish).toHaveBeenCalledTimes(1);
    expect(api.finish).toHaveBeenCalledWith("jwt", { playToken: "tok", listenedSeconds: 31 });
  });

  it("ignores progress from an older playback instance", async () => {
    tracker.begin("jwt", remote, "i1");
    tracker.begin("jwt", remote, "i2");
    tracker.progress("jwt", "i1", 40);
    await flush();
    expect(api.finish).not.toHaveBeenCalled();
  });

  it("does nothing more when the server says the track cannot count", async () => {
    api.start.mockResolvedValue({ playToken: null });
    tracker.begin("jwt", remote, "i1");
    tracker.progress("jwt", "i1", 40);
    await flush();
    tracker.progress("jwt", "i1", 50);
    await flush();
    expect(api.finish).not.toHaveBeenCalled();
  });

  it("marks plays an outside assistant started", () => {
    markAssistantPlay("cmd-1", ["t1"]);
    tracker.begin("jwt", remote, "i1");
    expect(api.start).toHaveBeenCalledWith("jwt", { trackId: "t1", initiator: "external_agent", playbackCommandId: "cmd-1" });
  });
});
