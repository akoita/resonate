import {
  type AnalyticsBigQueryQueryClient,
  analyticsBigQueryReportConfigFromEnv,
  analyticsReportSourceFromEnv,
  BigQueryArtistAnalyticsReportSource,
  DisabledArtistAnalyticsReportSource,
} from "../modules/analytics/analytics_bigquery_report";

describe("analytics BigQuery report source", () => {
  it("stays disabled unless explicitly configured", () => {
    expect(analyticsReportSourceFromEnv({})).toBeInstanceOf(DisabledArtistAnalyticsReportSource);
    expect(
      analyticsBigQueryReportConfigFromEnv({
        GCP_PROJECT_ID: "resonate-dev",
        ANALYTICS_WAREHOUSE_DATASET_PREFIX: "analytics_dev",
      }),
    ).toEqual(
      expect.objectContaining({
        source: "warehouse_export",
        projectId: "resonate-dev",
        datasetId: "analytics_dev",
        factsTable: "analytics_facts",
        viewsTable: "analytics_views",
        cacheTtlSeconds: 60,
        maximumBytesBilled: "500000000",
      }),
    );
  });

  it("retains DJ heartbeat/session attribution in bounded quality reads", async () => {
    const client = new FakeBigQueryClient([{ rows: [{ factId: "f", eventId: "e", factType: "playback_event",
      occurredAt: "2026-05-20T10:00:00.000Z", occurredDate: "2026-05-20", count: 1,
      dimensions: JSON.stringify({ eventName: "playback.heartbeat", agentSessionId: "session", sessionSource: "my_mix" }) }],
      totalBytesProcessed: "10", cacheHit: false }]);
    const source = new BigQueryArtistAnalyticsReportSource(analyticsBigQueryReportConfigFromEnv({
      ANALYTICS_REPORT_SOURCE: "bigquery", GCP_PROJECT_ID: "analytics-project", ANALYTICS_WAREHOUSE_DATASET_PREFIX: "analytics_dev",
    }), client);
    const result = await source.listAgentQualityFacts({ from: new Date("2026-05-01T00:00:00Z"), to: new Date("2026-05-22T00:00:00Z") });
    expect(client.requests[0].query).toContain("'playback.heartbeat'");
    expect(client.requests[0].query).toContain("'$.agentSessionId'");
    expect(client.requests[0].query).toContain("LIMIT @limit");
    expect(result.facts[0].dimensions).toMatchObject({ eventName: "playback.heartbeat", agentSessionId: "session" });
  });

  it("queries bounded artist-scoped facts and views with cache metadata", async () => {
    const client = new FakeBigQueryClient([
      {
        rows: [
          {
            factId: "fact_play",
            factType: "playback_event",
            eventId: "evt_play",
            occurredAt: "2026-05-20 10:00:00 UTC",
            occurredDate: "2026-05-20",
            artistId: "artist-1",
            trackId: "track-1",
            canonicalAmountUsd: undefined,
            count: 1,
            dimensions: JSON.stringify({ eventName: "playback.completed", title: "Pulse" }),
          },
        ],
        totalBytesProcessed: "1000",
        cacheHit: false,
      },
      {
        rows: [
          {
            viewName: "daily_event_artist_track",
            grain: "day_event_artist_track",
            date: "2026-05-20",
            eventName: "playback.completed",
            artistId: "artist-1",
            trackId: "track-1",
            eventCount: 1,
            playCount: 1,
            payoutUsd: 0,
          },
        ],
        totalBytesProcessed: "2000",
        cacheHit: false,
      },
    ]);
    const source = new BigQueryArtistAnalyticsReportSource(
      analyticsBigQueryReportConfigFromEnv({
        ANALYTICS_REPORT_SOURCE: "bigquery",
        ANALYTICS_BIGQUERY_PROJECT_ID: "analytics-project",
        ANALYTICS_BIGQUERY_DATASET: "analytics_dev",
        ANALYTICS_BIGQUERY_CACHE_TTL_SECONDS: "120",
        ANALYTICS_BIGQUERY_MAXIMUM_BYTES_BILLED: "123456",
      }),
      client,
      () => new Date("2026-05-22T12:00:00.000Z"),
    );

    const result = await source.listArtistFacts({
      artistId: "artist-1",
      from: new Date("2026-05-01T00:00:00.000Z"),
      to: new Date("2026-05-22T00:00:00.000Z"),
    });
    const cached = await source.listArtistFacts({
      artistId: "artist-1",
      from: new Date("2026-05-01T00:00:00.000Z"),
      to: new Date("2026-05-22T00:00:00.000Z"),
    });

    expect(client.requests).toHaveLength(2);
    expect(client.requests[0].query).toContain("FROM `analytics-project.analytics_dev.analytics_facts`");
    expect(client.requests[0].query).toContain("artistId = @artistId");
    expect(client.requests[0].query).toContain("occurredAt >= TIMESTAMP(@from)");
    // Streaming-insert duplicates (overlapping loads / backfills) must be
    // collapsed by the unique factId, or every +1-per-fact metric over-counts.
    expect(client.requests[0].query).toContain(
      "QUALIFY ROW_NUMBER() OVER (PARTITION BY factId ORDER BY occurredAt) = 1",
    );
    expect(client.requests[0].parameters.artistId).toBe("artist-1");
    expect(client.requests[1].parameters.toExclusiveDate).toBe("2026-05-22");
    expect(client.requests[0].maximumBytesBilled).toBe("123456");
    expect(result.facts[0]).toEqual(
      expect.objectContaining({
        eventId: "evt_play",
        artistId: "artist-1",
        dimensions: expect.objectContaining({ eventName: "playback.completed" }),
      }),
    );
    expect(result.views[0].playCount).toBe(1);
    expect(result.metadata).toEqual(
      expect.objectContaining({
        source: "bigquery",
        isEmpty: false,
        freshness: { asOf: "2026-05-20 10:00:00 UTC", lagSeconds: 180000 },
        cache: { hit: false, ttlSeconds: 120 },
        query: expect.objectContaining({
          projectId: "analytics-project",
          datasetId: "analytics_dev",
          maximumBytesBilled: "123456",
          totalBytesProcessed: "3000",
        }),
      }),
    );
    expect(cached.metadata.cache.hit).toBe(true);
    expect(client.requests).toHaveLength(2);
  });

  it("includes the current day when querying daily view rows for a partial-day window", async () => {
    const client = new FakeBigQueryClient([
      { rows: [], totalBytesProcessed: "0", cacheHit: false },
      { rows: [], totalBytesProcessed: "0", cacheHit: false },
    ]);
    const source = new BigQueryArtistAnalyticsReportSource(
      analyticsBigQueryReportConfigFromEnv({
        ANALYTICS_REPORT_SOURCE: "bigquery",
        ANALYTICS_BIGQUERY_PROJECT_ID: "analytics-project",
        ANALYTICS_BIGQUERY_DATASET: "analytics_dev",
      }),
      client,
      () => new Date("2026-05-25T14:00:00.000Z"),
    );

    await source.listArtistFacts({
      artistId: "artist-1",
      from: new Date("2026-04-25T14:00:00.000Z"),
      to: new Date("2026-05-25T14:00:00.000Z"),
    });

    expect(client.requests[1].parameters).toEqual(
      expect.objectContaining({
        fromDate: "2026-04-25",
        toExclusiveDate: "2026-05-26",
      }),
    );
    expect(client.requests[1].query).toContain("date < DATE(@toExclusiveDate)");
  });

  it("marks empty BigQuery windows as real no-data responses", async () => {
    const client = new FakeBigQueryClient([
      { rows: [], totalBytesProcessed: "0", cacheHit: true },
      { rows: [], totalBytesProcessed: "0", cacheHit: true },
    ]);
    const source = new BigQueryArtistAnalyticsReportSource(
      analyticsBigQueryReportConfigFromEnv({
        ANALYTICS_REPORT_SOURCE: "bigquery",
        ANALYTICS_BIGQUERY_PROJECT_ID: "analytics-project",
      }),
      client,
      () => new Date("2026-05-22T12:00:00.000Z"),
    );

    const result = await source.listArtistFacts({
      artistId: "artist-empty",
      from: new Date("2026-05-01T00:00:00.000Z"),
      to: new Date("2026-05-22T00:00:00.000Z"),
    });

    expect(result.facts).toEqual([]);
    expect(result.views).toEqual([]);
    expect(result.metadata.isEmpty).toBe(true);
    expect(result.metadata.freshness).toEqual({ asOf: null, lagSeconds: null });
    expect(result.metadata.query?.cacheHit).toBe(true);
  });
});

class FakeBigQueryClient implements AnalyticsBigQueryQueryClient {
  readonly requests: Parameters<AnalyticsBigQueryQueryClient["query"]>[0][] = [];

  constructor(private readonly responses: Awaited<ReturnType<AnalyticsBigQueryQueryClient["query"]>>[]) {}

  async query(request: Parameters<AnalyticsBigQueryQueryClient["query"]>[0]) {
    this.requests.push(request);
    const response = this.responses.shift();
    if (!response) {
      throw new Error("unexpected query");
    }
    return response;
  }
}
