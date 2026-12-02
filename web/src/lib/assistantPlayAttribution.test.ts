import { afterEach, describe, expect, it } from "vitest";
import { getAssistantPlayAttribution, markAssistantPlay, resetAssistantPlayAttribution } from "./assistantPlayAttribution";

describe("assistant play attribution (#2812)", () => {
  afterEach(() => resetAssistantPlayAttribution());

  it("marks the tracks an assistant started with its command", () => {
    markAssistantPlay("cmd-1", ["t1", "t2"], 1_000);
    expect(getAssistantPlayAttribution("t2", 2_000)).toEqual({
      initiator: "external_agent",
      agentOriginated: true,
      playbackCommandId: "cmd-1",
    });
    expect(getAssistantPlayAttribution("t3", 2_000)).toEqual({});
    expect(getAssistantPlayAttribution(undefined)).toEqual({});
  });

  it("forgets a mark after six hours", () => {
    markAssistantPlay("cmd-1", ["t1"], 0);
    expect(getAssistantPlayAttribution("t1", 6 * 60 * 60 * 1000 + 1)).toEqual({});
  });

  it("keeps at most 200 tracks", () => {
    markAssistantPlay("cmd-1", Array.from({ length: 205 }, (_, i) => `t${i}`), 0);
    expect(getAssistantPlayAttribution("t0", 1)).toEqual({});
    expect(getAssistantPlayAttribution("t204", 1)).toMatchObject({ playbackCommandId: "cmd-1" });
  });
});
