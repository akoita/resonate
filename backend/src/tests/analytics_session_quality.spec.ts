import { AnalyticsIngestService } from "../modules/analytics/analytics_ingest.service";
import { AnalyticsService } from "../modules/analytics/analytics.service";
import {
  buildSessionQualityReport,
  EARLY_SKIP_MS,
  median,
  weekStartOf,
} from "../modules/analytics/analytics_session_quality";
import type { AnalyticsFactRow } from "../modules/analytics/analytics_warehouse";

let seq = 0;
function fact(date: string, dimensions: Record<string, unknown>, extra: Partial<AnalyticsFactRow> = {}): AnalyticsFactRow {
  seq += 1;
  return {
    factId: `fact-${seq}`,
    factType: "product_event",
    eventId: `evt-${seq}`,
    occurredAt: `${date}T12:00:00.000Z`,
    occurredDate: date,
    count: 1,
    dimensions,
    ...extra,
  };
}

describe("AI DJ session quality (#2753)", () => {
  it("reports time to first track, early skips and Not this taps per week", () => {
    const facts = [
      // Week of Mon 2026-11-23.
      fact("2026-11-23", { eventName: "agent.session_started" }),
      fact("2026-11-24", { eventName: "agent.session_started" }),
      fact("2026-11-23", { eventName: "agent.first_track_played", msToFirstTrack: 900 }),
      fact("2026-11-24", { eventName: "agent.first_track_played", msToFirstTrack: 4_100 }),
      fact("2026-11-24", { eventName: "agent.first_track_played", msToFirstTrack: 1_500 }),
      fact("2026-11-24", { eventName: "playback.started", agentSessionId: "s1" }),
      fact("2026-11-24", { eventName: "playback.started", agentSessionId: "s1" }),
      fact("2026-11-24", { eventName: "playback.started", agentSessionId: "s1" }),
      fact("2026-11-24", { eventName: "playback.started", agentSessionId: "s1" }),
      fact("2026-11-24", { eventName: "playback.skipped", agentSessionId: "s1", positionMs: 4_000 }),
      // A skip at 30 s or later is not early.
      fact("2026-11-24", { eventName: "playback.skipped", agentSessionId: "s1", positionMs: EARLY_SKIP_MS }),
      fact("2026-11-24", { eventName: "agent.up_next_action", action: "not_this" }),
      fact("2026-11-24", { eventName: "agent.up_next_action", action: "skip" }),
      // Week of Mon 2026-11-30.
      fact("2026-11-30", { eventName: "agent.session_started" }),
      fact("2026-12-01", { eventName: "agent.first_track_played", msToFirstTrack: 700 }),
      fact("2026-12-01", { eventName: "playback.started", agentSessionId: "s2" }),
      fact("2026-12-01", { eventName: "agent.up_next_action", action: "not_this" }),
      fact("2026-12-01", { eventName: "agent.up_next_action", action: "not_this" }),
    ];

    const report = buildSessionQualityReport(facts);

    expect(report.weekly.map((week) => week.weekStart)).toEqual(["2026-11-23", "2026-11-30"]);
    expect(report.weekly[0]).toEqual({
      weekStart: "2026-11-23",
      sessionsStarted: 2,
      firstTrackSamples: 3,
      medianMsToFirstTrack: 1_500,
      djTracksStarted: 4,
      earlySkips: 1,
      earlySkipRate: 0.25,
      notThisTaps: 1,
      notThisPerSession: 0.5,
    });
    expect(report.weekly[1]).toMatchObject({ medianMsToFirstTrack: 700, notThisTaps: 2, earlySkipRate: 0 });
    expect(report.summary).toMatchObject({
      sessionsStarted: 3,
      firstTrackSamples: 4,
      medianMsToFirstTrack: 1_200,
      djTracksStarted: 5,
      earlySkips: 1,
      notThisTaps: 3,
      notThisPerSession: 1,
    });
  });

  it("ignores plays outside the AI DJ, duplicates and unreadable values", () => {
    const duplicate = fact("2026-11-24", { eventName: "agent.up_next_action", action: "not_this" });
    const report = buildSessionQualityReport([
      fact("2026-11-24", { eventName: "playback.started" }),
      fact("2026-11-24", { eventName: "playback.skipped", positionMs: 1_000 }),
      fact("2026-11-24", { eventName: "playback.skipped", agentSessionId: "s1" }),
      fact("2026-11-24", { eventName: "agent.first_track_played", msToFirstTrack: "fast" }),
      fact("2026-11-24", { eventName: "agent.first_track_played", msToFirstTrack: -5 }),
      duplicate,
      { ...duplicate, factId: "fact-copy" },
    ]);
    expect(report.summary).toEqual({
      sessionsStarted: 0,
      firstTrackSamples: 0,
      medianMsToFirstTrack: null,
      djTracksStarted: 0,
      earlySkips: 0,
      earlySkipRate: null,
      notThisTaps: 1,
      notThisPerSession: null,
    });
  });

  it("keeps the result to counts and durations: no ids, tracks or text", () => {
    const report = buildSessionQualityReport([
      fact("2026-11-24", { eventName: "agent.up_next_action", action: "not_this", trackId: "t-secret", actorId: "actor-secret" }),
      fact("2026-11-24", { eventName: "playback.started", agentSessionId: "session-secret" }),
    ]);
    expect(JSON.stringify(report)).not.toMatch(/secret/);
  });

  it("computes medians and ISO week starts", () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(3);
    expect(weekStartOf("2026-11-30")).toBe("2026-11-30");
    expect(weekStartOf("2026-12-06")).toBe("2026-11-30");
    expect(weekStartOf("2026-12-07")).toBe("2026-12-07");
    expect(weekStartOf("not a date")).toBeNull();
  });

  it("appears on the AI DJ quality dashboard for seeded sessions", async () => {
    const ingest = new AnalyticsIngestService();
    const analytics = new AnalyticsService(ingest);
    const base = Date.now() - 60_000;
    const at = (offsetMs: number) => new Date(base + offsetMs).toISOString();
    const session = { sessionId: "dj-session-1", subjectType: "agent_session", subjectId: "dj-session-1" };

    await ingest.ingest({ eventName: "agent.session_started", occurredAt: at(0), ...session, payload: { source: "agent_session_panel" } });
    await ingest.ingest({
      eventName: "agent.first_track_played",
      occurredAt: at(1_000),
      ...session,
      payload: { source: "agent_session_panel", msToFirstTrack: 1_800, fromStartReply: true },
    });
    await ingest.ingest({
      eventName: "playback.started",
      occurredAt: at(2_000),
      subjectType: "track",
      subjectId: "track-1",
      payload: { trackId: "track-1", agentSessionId: "dj-session-1", source: "web_player" },
    });
    await ingest.ingest({
      eventName: "playback.skipped",
      occurredAt: at(3_000),
      subjectType: "track",
      subjectId: "track-1",
      payload: { trackId: "track-1", agentSessionId: "dj-session-1", positionMs: 6_000, source: "web_player" },
    });
    await ingest.ingest({
      eventName: "agent.up_next_action",
      occurredAt: at(4_000),
      ...session,
      payload: { source: "agent_up_next_card", action: "not_this", trackId: "track-2" },
    });

    const result = await analytics.getAgentQualityDashboard(7);

    expect(result.sessionQuality.summary).toMatchObject({
      sessionsStarted: 1,
      firstTrackSamples: 1,
      medianMsToFirstTrack: 1_800,
      djTracksStarted: 1,
      earlySkips: 1,
      earlySkipRate: 1,
      notThisTaps: 1,
    });
    expect(result.sessionQuality.weekly).toHaveLength(1);
  });
});
