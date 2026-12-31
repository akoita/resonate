import { describe, expect, it } from "vitest";
import type { AgentSession } from "../../lib/api";
import { replayPlanFor, resumePlanFrom } from "./djResume";
import { testTranslator } from "../../i18n/testTranslator";

const t = testTranslator("Dj");

const session = (id: string, filters: AgentSession["filters"], endedAt: string | null = "2026-11-30T10:00:00Z"): AgentSession => ({
  id, budgetCapUsd: 0, spentUsd: 0, startedAt: "2026-11-30T09:00:00Z", endedAt, filters, licenses: [], agentTransactions: [],
} as unknown as AgentSession);

describe("Resume the last session (#2750)", () => {
  it("restarts a starter by its name", () => {
    const plan = resumePlanFrom([session("s1", { presetName: "Late night", genres: [], moods: [], explicit: false })], t);
    expect(plan?.preset?.name).toBe("Late night");
    expect(plan?.request).toEqual({ genres: [], moods: [], energy: null, bpm: null });
    expect(plan?.label).toContain("Late night");
  });

  it("restarts the stored filters when no starter was used", () => {
    const plan = resumePlanFrom([
      session("s1", { genres: ["Jazz"], moods: ["Warm"], energy: "low", tempoBpm: { min: 90, max: null }, explicit: false }),
    ], t);
    expect(plan?.preset).toBeNull();
    expect(plan?.request).toEqual({ genres: ["Jazz"], moods: ["Warm"], energy: "low", bpm: { min: 90, max: null } });
  });

  it("skips the open session and uses the newest ended one", () => {
    const plan = resumePlanFrom([
      session("open", { genres: ["Rock"], moods: [], explicit: false }, null),
      session("s1", { genres: [], moods: [], explicit: false }),
    ], t);
    expect(plan?.sessionId).toBe("s1");
    expect(plan?.label).toBe("Saved taste");
  });

  it("offers nothing for a seeded or My Mix session, an unknown starter, or no history", () => {
    expect(resumePlanFrom([session("s1", { genres: [], moods: [], explicit: false, seed: { kind: "track", label: "X" } })], t)).toBeNull();
    expect(resumePlanFrom([session("s1", { genres: [], moods: [], explicit: false, myMix: true })], t)).toBeNull();
    expect(resumePlanFrom([session("s1", { presetName: "Gone forever", genres: [], moods: [], explicit: false })], t)).toBeNull();
    expect(resumePlanFrom([session("s1", null)], t)).toBeNull();
    expect(resumePlanFrom([], t)).toBeNull();
  });
});

describe("Play again from Session History (#2751)", () => {
  it("plans any ended or older session with its own filters", () => {
    const plan = replayPlanFor(session("old", { genres: ["House"], moods: ["warm"], energy: "high", explicit: false }), t);
    expect(plan).toMatchObject({
      sessionId: "old",
      preset: null,
      request: { genres: ["House"], moods: ["warm"], energy: "high", bpm: null },
    });
  });

  it("offers nothing for a seeded or My Mix session", () => {
    expect(replayPlanFor(session("seed", { genres: [], moods: [], explicit: false, seed: { kind: "track", label: "X" } } as never), t)).toBeNull();
    expect(replayPlanFor(session("mix", { genres: [], moods: [], explicit: false, myMix: true } as never), t)).toBeNull();
  });
});
