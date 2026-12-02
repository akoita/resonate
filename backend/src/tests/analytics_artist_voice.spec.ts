import { buildArtistVoiceQualityReport } from "../modules/analytics/analytics_artist_voice";
import { AnalyticsIngestService } from "../modules/analytics/analytics_ingest.service";
import { AnalyticsInstrumentationService } from "../modules/analytics/analytics_instrumentation.service";
import { buildAnalyticsWarehouseExport, type AnalyticsFactRow } from "../modules/analytics/analytics_warehouse";

let seq = 0;
function intro(action: string, sessionId?: string, count = 1): AnalyticsFactRow {
  seq += 1;
  const at = new Date(Date.UTC(2026, 11, 1, 12, seq)).toISOString();
  return {
    factId: `fact-${seq}`,
    factType: "product_event",
    eventId: `evt-${seq}`,
    occurredAt: at,
    occurredDate: at.slice(0, 10),
    count,
    dimensions: { eventName: "agent.artist_intro", action, ...(sessionId ? { sessionId } : {}) },
  };
}

const CATALOG = { playableTracks: 40, withNote: 10, withIntro: 4, notesAssisted: 3, notesByHand: 7 };

describe("Artists inside the DJ: dashboard counts (#2799)", () => {
  it("adds up intro outcomes, the skip rate and the share of sessions that turned intros off", () => {
    const report = buildArtistVoiceQualityReport(
      [
        intro("finished", "s1"),
        intro("finished", "s2", 2),
        intro("skipped", "s2"),
        intro("failed", "s3"),
        intro("turned_off", "s2"),
        intro("turned_on", "s4"),
        intro("made_up", "s5"),
        { ...intro("finished", "s6"), dimensions: { eventName: "agent.ask_dj", action: "finished", sessionId: "s6" } },
      ],
      CATALOG,
    );
    expect(report.status).toBe("ok");
    expect(report.catalog).toMatchObject({ ...CATALOG, noteShare: 0.25, introShare: 0.1 });
    expect(report.intros).toEqual({
      finished: 3,
      skipped: 1,
      failed: 1,
      skipRate: 0.25,
      sessionsWithIntro: 3,
      turnedOff: 1,
      turnedOn: 1,
      turnedOffShare: 1 / 3,
    });
  });

  it("shows empty states: no data, and unavailable when the catalog counts failed", () => {
    const empty = { playableTracks: 0, withNote: 0, withIntro: 0, notesAssisted: 0, notesByHand: 0 };
    const none = buildArtistVoiceQualityReport([], empty);
    expect(none.status).toBe("no_data");
    expect(none.catalog.noteShare).toBeNull();
    expect(none.intros.skipRate).toBeNull();
    expect(none.intros.turnedOffShare).toBeNull();
    expect(buildArtistVoiceQualityReport([intro("finished", "s1")], null).status).toBe("unavailable");
  });

  it("reads the action from a stored fact and keeps no track id in the report", async () => {
    const ingest = new AnalyticsIngestService();
    const instrumentation = new AnalyticsInstrumentationService(ingest);
    await instrumentation.recordProductEvent({
      eventName: "agent.artist_intro",
      source: "web",
      sessionId: "browser-1",
      subjectType: "track",
      subjectId: "track-secret-id",
      payload: { action: "skipped", trackId: "track-secret-id" },
    });
    const facts = buildAnalyticsWarehouseExport(await ingest.listEvents()).analyticsFacts;
    const report = buildArtistVoiceQualityReport(facts, CATALOG);
    expect(report.intros).toMatchObject({ skipped: 1, sessionsWithIntro: 1 });
    expect(JSON.stringify(report)).not.toContain("track-secret-id");
    expect(JSON.stringify(report)).not.toContain("browser-1");
  });
});
