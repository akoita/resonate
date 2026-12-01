import { buildDjConversationQualityReport } from "../modules/analytics/analytics_dj_conversation_quality";
import { AnalyticsIngestService } from "../modules/analytics/analytics_ingest.service";
import { AnalyticsInstrumentationService } from "../modules/analytics/analytics_instrumentation.service";
import { buildAnalyticsWarehouseExport } from "../modules/analytics/analytics_warehouse";
import type { AnalyticsFactRow } from "../modules/analytics/analytics_warehouse";

let seq = 0;
function fact(minute: number, dimensions: Record<string, unknown>, extra: Partial<AnalyticsFactRow> = {}): AnalyticsFactRow {
  seq += 1;
  const at = new Date(Date.UTC(2026, 11, 1, 12, minute)).toISOString();
  return {
    factId: `fact-${seq}`,
    factType: "product_event",
    eventId: `evt-${seq}`,
    occurredAt: at,
    occurredDate: at.slice(0, 10),
    count: 1,
    dimensions,
    ...extra,
  };
}

const steer = (minute: number, sessionId: string, steerStatus = "ok") =>
  fact(minute, { eventName: "agent.up_next_action", action: "steer", steerStatus }, { subjectType: "agent_session", subjectId: sessionId });
const started = (minute: number, sessionId: string, trackId: string) =>
  fact(minute, { eventName: "playback.started", agentSessionId: sessionId }, { trackId });
const completed = (minute: number, sessionId: string, trackId: string) =>
  fact(minute, { eventName: "playback.played_through", agentSessionId: sessionId }, { trackId });
const saved = (minute: number, sessionId: string, trackId: string) =>
  fact(minute, { eventName: "library.saved", agentSessionId: sessionId, trackId });
const asked = (dimensions: Record<string, unknown>) => fact(0, { eventName: "agent.ask_dj", ...dimensions });

describe("Talking to the AI DJ: dashboard numbers (#2776)", () => {
  it("counts a steer as a success when one of the next three DJ tracks is played in full or saved", () => {
    const report = buildDjConversationQualityReport([
      // s1: the second track after the steer plays through.
      started(0, "s1", "a"),
      completed(1, "s1", "a"), // before the steer: does not count
      steer(2, "s1"),
      started(3, "s1", "b"),
      started(4, "s1", "c"),
      completed(5, "s1", "c"),
      // s2: only the fourth track after the steer is saved: a miss.
      steer(0, "s2"),
      started(1, "s2", "d"),
      started(2, "s2", "e"),
      started(3, "s2", "f"),
      started(4, "s2", "g"),
      saved(5, "s2", "g"),
      // s3: a save of the first pick counts.
      steer(0, "s3"),
      started(1, "s3", "h"),
      saved(2, "s3", "h"),
      // s4: a played-through milestone after the next track started belongs to another play.
      steer(0, "s4"),
      started(1, "s4", "i"),
      started(2, "s4", "x"),
      started(3, "s4", "y"),
      started(4, "s4", "i"),
      completed(5, "s4", "i"),
      // s5: nothing played after the steer: not counted either way.
      steer(0, "s5"),
      // Outcomes in another session never count.
      steer(0, "s6"),
      started(1, "s6", "j"),
      completed(2, "s7", "j"),
    ]);
    expect(report.steer).toMatchObject({ applied: 6, withPlays: 5, succeeded: 2 });
    expect(report.steer.successRate).toBeCloseTo(2 / 5);
  });

  it("closes a steer's window at the next steer, so one outcome is not credited twice", () => {
    const report = buildDjConversationQualityReport([
      steer(0, "s1"),
      steer(1, "s1"),
      started(2, "s1", "a"),
      saved(3, "s1", "a"),
    ]);
    // The first steer was replaced before anything played.
    expect(report.steer).toMatchObject({ applied: 2, withPlays: 1, succeeded: 1 });
  });

  it("closes a steer's window at Undo or More like this, so restored picks are not credited", () => {
    const report = buildDjConversationQualityReport([
      steer(0, "s1"),
      fact(1, { eventName: "agent.up_next_action", action: "steer_undo" }, { subjectId: "s1" }),
      started(2, "s1", "a"),
      completed(3, "s1", "a"),
      steer(0, "s2"),
      started(1, "s2", "b"),
      fact(2, { eventName: "agent.up_next_action", action: "more_like_this" }, { subjectId: "s2" }),
      started(3, "s2", "c"),
      saved(4, "s2", "c"),
    ]);
    // s1: undone before anything played. s2: only "b" was the steer's pick, and it was not kept.
    expect(report.steer).toMatchObject({ applied: 2, undone: 1, withPlays: 1, succeeded: 0 });
  });

  it("counts a pre-aggregated steer in the same unit everywhere", () => {
    const report = buildDjConversationQualityReport([
      { ...steer(0, "s1"), count: 3 },
      started(1, "s1", "a"),
      saved(2, "s1", "a"),
    ]);
    expect(report.steer).toMatchObject({ applied: 3, withPlays: 3, succeeded: 3, successRate: 1 });
  });

  it("counts steers that did not change Up next, and undos, apart", () => {
    const report = buildDjConversationQualityReport([
      steer(0, "s1", "unclear"),
      steer(1, "s1", "nothing_fits"),
      fact(2, { eventName: "agent.up_next_action", action: "steer_undo" }, { subjectId: "s1" }),
      fact(3, { eventName: "agent.up_next_action", action: "not_this" }, { subjectId: "s1" }),
    ]);
    expect(report.steer).toEqual({
      applied: 0,
      notUnderstood: 1,
      nothingFits: 1,
      undone: 1,
      withPlays: 0,
      succeeded: 0,
      successRate: null,
    });
  });

  it("reports Ask the DJ routing, fallbacks, limits and grounding", () => {
    const report = buildDjConversationQualityReport([
      asked({ intent: "ask", routedBy: "rules", routeOutcome: "rules", answered: true, grounded: true }),
      asked({ intent: "ask", routedBy: "model", routeOutcome: "model", answered: true, grounded: true }),
      asked({ intent: "ask", routedBy: "model", routeOutcome: "cache", answered: true, grounded: false }),
      asked({ intent: "steer", routedBy: "rules", routeOutcome: "rules" }),
      asked({ intent: "unclear", routedBy: "rules", routeOutcome: "fallback" }),
      asked({ intent: "unclear", routedBy: "rules", routeOutcome: "limit" }),
      asked({ intent: "start", routedBy: "rules", routeOutcome: "off" }),
      // Unknown labels are not counted under any bucket.
      asked({ intent: "gossip", routeOutcome: "teleport" }),
    ]);
    expect(report.askDj).toMatchObject({
      sentences: 8,
      byIntent: { start: 1, steer: 1, ask: 3, playlist: 0, remember: 0, unclear: 2 },
      byRouteOutcome: { rules: 2, off: 1, model: 1, cache: 1, limit: 1, fallback: 1 },
      modelAttempts: 2,
      fallbackShare: 0.5,
      limitHits: 1,
      answers: 3,
      groundedAnswers: 2,
    });
    expect(report.askDj.groundedRate).toBeCloseTo(2 / 3);
  });

  it("counts a duplicated event once and reports nulls with no data", () => {
    const one = asked({ intent: "ask", routeOutcome: "rules", grounded: true });
    const report = buildDjConversationQualityReport([one, { ...one }]);
    expect(report.askDj.sentences).toBe(1);
    const empty = buildDjConversationQualityReport([]);
    expect(empty.steer.successRate).toBeNull();
    expect(empty.askDj.fallbackShare).toBeNull();
    expect(empty.askDj.groundedRate).toBeNull();
  });

  it("keeps no listener text in the facts or the report", async () => {
    const ingest = new AnalyticsIngestService();
    const instrumentation = new AnalyticsInstrumentationService(ingest);
    await instrumentation.recordProductEvent({
      eventName: "agent.ask_dj",
      source: "ask_dj",
      subjectType: "agent_session",
      subjectId: "s1",
      // The product route drops free text first (analytics.controller.http.spec); even an
      // event that carried it would not get it into a fact.
      payload: { intent: "ask", routedBy: "rules", routeOutcome: "rules", answered: true, grounded: true, text: "purple rain", sentence: "purple rain" },
    });
    const [askRow] = buildAnalyticsWarehouseExport(await ingest.listEvents()).analyticsFacts;
    expect(askRow.dimensions).toMatchObject({ eventName: "agent.ask_dj", intent: "ask", routeOutcome: "rules", grounded: true });
    expect(JSON.stringify(askRow)).not.toContain("purple");
    const report = buildDjConversationQualityReport([askRow]);
    expect(report.askDj).toMatchObject({ sentences: 1, answers: 1, groundedAnswers: 1 });
    expect(JSON.stringify(report)).not.toContain("purple");
  });
});
