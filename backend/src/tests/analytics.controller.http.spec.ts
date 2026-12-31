import { ForbiddenException, type INestApplication } from "@nestjs/common";
import request from "supertest";
import { AnalyticsAuthorizationService } from "../modules/analytics/analytics_authorization.service";
import { AnalyticsConsentService } from "../modules/analytics/analytics_consent.service";
import { AnalyticsController } from "../modules/analytics/analytics.controller";
import { AnalyticsIngestService } from "../modules/analytics/analytics_ingest.service";
import { AnalyticsInstrumentationService } from "../modules/analytics/analytics_instrumentation.service";
import { AnalyticsService } from "../modules/analytics/analytics.service";
import { AnalyticsWarehouseExportService } from "../modules/analytics/analytics_warehouse";
import { authToken, createControllerTestApp } from "./e2e-helpers";

const analyticsService = {
  getArtistStats: jest.fn(),
  getArtistDashboard: jest.fn(),
  getAgentQualityDashboard: jest.fn(),
};

const authorizationService = {
  assertCanReadArtistMetrics: jest.fn(),
  assertCanReadAgentQualityDashboard: jest.fn(),
};

const ingestService = {
  ingest: jest.fn(),
  dailyRollup: jest.fn(),
};

const warehouseExportService = {
  exportLayers: jest.fn(),
};

const instrumentationService = {
  recordPlaybackCompleted: jest.fn(),
  recordPlaybackLifecycle: jest.fn(),
  recordProductEvent: jest.fn(),
};

// #1772: these cases cover request shaping, not the consent gate, so consent is
// granted throughout. The gate itself is covered by
// analytics_consent.controller.http.spec.ts.
const consentService = {
  isProductAnalyticsAllowed: jest.fn(),
  getDecision: jest.fn(),
  record: jest.fn(),
};

describe("AnalyticsController (HTTP)", () => {
  let app: INestApplication;
  let warnSpy: jest.SpyInstance;

  beforeAll(async () => {
    warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    app = await createControllerTestApp(AnalyticsController, [
      { provide: AnalyticsService, useValue: analyticsService },
      { provide: AnalyticsAuthorizationService, useValue: authorizationService },
      { provide: AnalyticsIngestService, useValue: ingestService },
      { provide: AnalyticsWarehouseExportService, useValue: warehouseExportService },
      { provide: AnalyticsInstrumentationService, useValue: instrumentationService },
      { provide: AnalyticsConsentService, useValue: consentService },
    ]);
  });

  afterAll(async () => {
    await app.close();
    warnSpy.mockRestore();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    consentService.isProductAnalyticsAllowed.mockResolvedValue(true);
    analyticsService.getArtistStats.mockResolvedValue({ summary: { totalPlays: 0 }, tracks: [] });
    analyticsService.getArtistDashboard.mockResolvedValue({
      summary: { totalPlays: 0 },
      tracks: [],
      meta: { isEmpty: true },
    });
    analyticsService.getAgentQualityDashboard.mockResolvedValue({
      summary: { sessionsStarted: 0, acceptanceRate: 0 },
      intentBreakdown: [],
      meta: { isEmpty: true },
    });
    authorizationService.assertCanReadArtistMetrics.mockResolvedValue(undefined);
    authorizationService.assertCanReadAgentQualityDashboard.mockReturnValue(undefined);
    instrumentationService.recordPlaybackCompleted.mockResolvedValue({
      status: "ok",
      eventId: "evt_playback_completed",
      ingested: 1,
    });
    instrumentationService.recordPlaybackLifecycle.mockResolvedValue({
      status: "ok",
      eventId: "evt_playback_lifecycle",
      ingested: 1,
    });
    instrumentationService.recordProductEvent.mockResolvedValue({
      status: "ok",
      eventId: "evt_product_event",
      ingested: 1,
    });
  });

  it("GET /analytics/artist/:id/v1 requires JWT auth", async () => {
    await request(app.getHttpServer()).get("/analytics/artist/artist-1/v1").expect(401);
  });

  it("authorizes artist dashboard access before returning metrics", async () => {
    await request(app.getHttpServer())
      .get("/analytics/artist/artist-1/v1?days=14")
      .set("Authorization", `Bearer ${authToken("user-1", "artist")}`)
      .expect(200);

    expect(authorizationService.assertCanReadArtistMetrics).toHaveBeenCalledWith("artist-1", {
      userId: "user-1",
      role: "artist",
    });
    expect(analyticsService.getArtistDashboard).toHaveBeenCalledWith("artist-1", 14);
  });

  it("rejects artist dashboard access when the authorization check fails", async () => {
    authorizationService.assertCanReadArtistMetrics.mockRejectedValue(
      new ForbiddenException("Artist analytics are restricted to the artist owner"),
    );

    await request(app.getHttpServer())
      .get("/analytics/artist/artist-2/v1")
      .set("Authorization", `Bearer ${authToken("user-1", "artist")}`)
      .expect(403);

    expect(analyticsService.getArtistDashboard).not.toHaveBeenCalled();
  });

  it("authorizes the legacy artist stats endpoint too", async () => {
    await request(app.getHttpServer())
      .get("/analytics/artist/artist-1?days=7")
      .set("Authorization", `Bearer ${authToken("admin-1", "admin")}`)
      .expect(200);

    expect(authorizationService.assertCanReadArtistMetrics).toHaveBeenCalledWith("artist-1", {
      userId: "admin-1",
      role: "admin",
    });
    expect(analyticsService.getArtistStats).toHaveBeenCalledWith("artist-1", 7);
  });

  it("GET /analytics/agent/quality requires JWT auth", async () => {
    await request(app.getHttpServer()).get("/analytics/agent/quality").expect(401);
  });

  it("authorizes aggregate AI DJ quality metrics for operators", async () => {
    await request(app.getHttpServer())
      .get("/analytics/agent/quality?days=90")
      .set("Authorization", `Bearer ${authToken("operator-1", "operator")}`)
      .expect(200);

    expect(authorizationService.assertCanReadAgentQualityDashboard).toHaveBeenCalledWith({
      userId: "operator-1",
      role: "operator",
    });
    expect(analyticsService.getAgentQualityDashboard).toHaveBeenCalledWith(90);
  });

  it("rejects AI DJ quality metrics when the role gate fails", async () => {
    authorizationService.assertCanReadAgentQualityDashboard.mockImplementation(() => {
      throw new ForbiddenException("AI DJ quality analytics are restricted to operators");
    });

    await request(app.getHttpServer())
      .get("/analytics/agent/quality")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .expect(403);

    expect(analyticsService.getAgentQualityDashboard).not.toHaveBeenCalled();
  });

  it("records playback completion through the instrumentation service", async () => {
    await request(app.getHttpServer())
      .post("/analytics/playback/completed")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({
        trackId: "track-1",
        artistId: "artist-1",
        releaseId: "release-1",
        sessionId: "playback-session-1",
        source: "web_player",
        completionRatio: 0.82,
        durationMs: 31000,
      })
      .expect(201);

    expect(instrumentationService.recordPlaybackCompleted).toHaveBeenCalledWith(expect.objectContaining({
      trackId: "track-1",
      artistId: "artist-1",
      releaseId: "release-1",
      sessionId: "playback-session-1",
      source: "web_player",
      completionRatio: 0.82,
      durationMs: 31000,
      actorId: expect.stringMatching(/^user_[0-9a-f]{32}$/),
      actorUserId: "listener-1",
    }));
  });

  it("accepts playback completion without artist id for backend catalog enrichment", async () => {
    await request(app.getHttpServer())
      .post("/analytics/playback/completed")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({
        trackId: "track-1",
        sessionId: "playback-session-1",
        source: "web_player",
        completionRatio: 0.82,
        durationMs: 31000,
      })
      .expect(201);

    expect(instrumentationService.recordPlaybackCompleted).toHaveBeenCalledWith(expect.objectContaining({
      trackId: "track-1",
      artistId: undefined,
      releaseId: undefined,
      sessionId: "playback-session-1",
      source: "web_player",
      completionRatio: 0.82,
      durationMs: 31000,
      actorId: expect.stringMatching(/^user_[0-9a-f]{32}$/),
      actorUserId: "listener-1",
    }));
  });

  it("rejects listener-supplied server-owned habit impressions through generic ingest", async () => {
    authorizationService.assertCanReadAgentQualityDashboard.mockImplementation(() => { throw new ForbiddenException(); });
    await request(app.getHttpServer()).post("/analytics/ingest")
      .set("Authorization", `Bearer ${authToken("listener", "listener")}`)
      .send({ event_name: "recommendation.generated", payload: { sessionSource: "my_mix", rankerVariant: "my_mix_habits" } })
      .expect(403);
    expect(ingestService.ingest).not.toHaveBeenCalled();
  });

  it("returns aggregate habit session sources and promotion evidence only to authorized operators", async () => {
    const report = { sessionSourceBreakdown: ["my_mix", "preset", "described"].map((sessionSource) => ({
      sessionSource, plays: 2, skipRate: 0.5, completionRate: 0.5, resonanceRate: 0,
    })), sessionVariantBreakdown: [], habitMixPromotion: { automaticActivation: false, comparisons: [] } };
    analyticsService.getAgentQualityDashboard.mockResolvedValue(report);
    const response = await request(app.getHttpServer()).get("/analytics/agent/quality")
      .set("Authorization", `Bearer ${authToken("operator", "admin")}`).expect(200);
    expect(response.body).toEqual(report);
    expect(authorizationService.assertCanReadAgentQualityDashboard).toHaveBeenCalledWith({ userId: "operator", role: "admin" });
    authorizationService.assertCanReadAgentQualityDashboard.mockImplementation(() => { throw new ForbiddenException(); });
    await request(app.getHttpServer()).get("/analytics/agent/quality")
      .set("Authorization", `Bearer ${authToken("listener", "listener")}`).expect(403);
  });

  it("returns the Home surface, variant, comparison and resonant sections unchanged", async () => {
    const dashboard = {
      summary: { sessionsStarted: 0 },
      surfaceBreakdown: [{ surface: "home:because_genre", impressions: 8, skipRate: 0.25 }],
      variantBreakdown: [{ experimentKey: "exp", surface: "home:because_genre", variant: "baseline" }],
      variantExposure: [],
      comparison: { baselineVariant: "baseline", note: "n", rows: [] },
      resonantDiscoveries: { total: 2, distinctNewArtists: 2, perActiveListener: 0.5, status: "ok" },
      meta: { isEmpty: false },
    };
    analyticsService.getAgentQualityDashboard.mockResolvedValue(dashboard);

    const response = await request(app.getHttpServer())
      .get("/analytics/agent/quality")
      .set("Authorization", `Bearer ${authToken("operator-1", "operator")}`)
      .expect(200);

    expect(response.body).toEqual(dashboard);
  });

  it("accepts rail-attributed skipped playback events with a reason", async () => {
    await request(app.getHttpServer())
      .post("/analytics/playback/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({
        action: "skipped",
        trackId: "track-1",
        artistId: "artist-1",
        source: "web_player",
        reason: "next_clicked",
        railId: "because_genre",
        rankerVariant: "candidate",
      })
      .expect(201);

    expect(instrumentationService.recordPlaybackLifecycle).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "skipped",
        reason: "next_clicked",
        railId: "because_genre",
        rankerVariant: "candidate",
      }),
    );
  });

  it("accepts the played-through milestone with its position and duration (#2097)", async () => {
    await request(app.getHttpServer())
      .post("/analytics/playback/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({
        action: "played_through",
        trackId: "track-1",
        artistId: "artist-1",
        playbackInstanceId: "playback-instance-1",
        source: "web_player",
        positionMs: 108000,
        durationMs: 120000,
      })
      .expect(201);

    expect(instrumentationService.recordPlaybackLifecycle).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "played_through",
        playbackInstanceId: "playback-instance-1",
        positionMs: 108000,
        durationMs: 120000,
        actorUserId: "listener-1",
      }),
    );
  });

  it("rejects a played-through milestone with an invalid duration or an unknown action (#2097)", async () => {
    for (const durationMs of [-1, "long"]) {
      await request(app.getHttpServer())
        .post("/analytics/playback/event")
        .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
        .send({ action: "played_through", trackId: "track-1", positionMs: 1000, durationMs })
        .expect(400);
    }
    await request(app.getHttpServer())
      .post("/analytics/playback/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({ action: "finished", trackId: "track-1" })
      .expect(400);
  });

  it("accepts AI DJ attribution on playback events and rejects other surfaces (#2005)", async () => {
    await request(app.getHttpServer())
      .post("/analytics/playback/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({
        action: "started",
        trackId: "track-1",
        source: "web_player",
        surface: "dj",
        rankerVariant: "candidate",
        experimentKey: "ranker_v2",
      })
      .expect(201);
    expect(instrumentationService.recordPlaybackLifecycle).toHaveBeenCalledWith(
      expect.objectContaining({
        surface: "dj",
        rankerVariant: "candidate",
        experimentKey: "ranker_v2",
      }),
    );

    await request(app.getHttpServer())
      .post("/analytics/playback/completed")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({ trackId: "track-1", completionRatio: 1, surface: "dj", rankerVariant: "candidate" })
      .expect(201);
    expect(instrumentationService.recordPlaybackCompleted).toHaveBeenCalledWith(
      expect.objectContaining({ surface: "dj", rankerVariant: "candidate" }),
    );

    await request(app.getHttpServer())
      .post("/analytics/playback/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({ action: "started", trackId: "track-1", surface: "home" })
      .expect(400);
  });

  it("rejects rail and variant labels that are not short labels", async () => {
    await request(app.getHttpServer())
      .post("/analytics/playback/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({ action: "started", trackId: "track-1", railId: "a free text sentence with spaces" })
      .expect(400);
    await request(app.getHttpServer())
      .post("/analytics/playback/completed")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({ trackId: "track-1", completionRatio: 1, rankerVariant: "x".repeat(200) })
      .expect(400);
  });

  it("records playback lifecycle events with the pseudonymous user actor", async () => {
    await request(app.getHttpServer())
      .post("/analytics/playback/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({
        action: "heartbeat",
        trackId: "track-1",
        artistId: "artist-1",
        releaseId: "release-1",
        sessionId: "playback-session-1",
        playbackInstanceId: "playback-instance-1",
        source: "web_player",
        positionMs: 30000,
        durationMs: 120000,
        heartbeatIntervalMs: 30000,
        queueIndex: 2,
        queueLength: 8,
        repeatMode: "all",
        shuffle: true,
      })
      .expect(201);

    expect(instrumentationService.recordPlaybackLifecycle).toHaveBeenCalledWith(expect.objectContaining({
      action: "heartbeat",
      trackId: "track-1",
      artistId: "artist-1",
      releaseId: "release-1",
      sessionId: "playback-session-1",
      playbackInstanceId: "playback-instance-1",
      source: "web_player",
      positionMs: 30000,
      durationMs: 120000,
      heartbeatIntervalMs: 30000,
      queueIndex: 2,
      queueLength: 8,
      repeatMode: "all",
      shuffle: true,
      actorId: expect.stringMatching(/^user_[0-9a-f]{32}$/),
      actorUserId: "listener-1",
    }));
  });

  describe("coarse playback context (#2062)", () => {
    const routes = ["/analytics/playback/event", "/analytics/playback/completed"];
    const validBody = (route: string) => route.endsWith("completed")
      ? { trackId: "track-1", completionRatio: 1 }
      : { action: "started", trackId: "track-1" };

    it.each(routes)("forwards only coarse context on %s", async (route) => {
      await request(app.getHttpServer()).post(route)
        .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
        .send({ ...validBody(route), localHourBucket: "evening", weekdayKind: "weekend",
          playlistId: "playlist-1", playbackInstanceId: "instance-1", repeatMode: "one",
          timeZone: "Europe/Paris", localTime: "22:14:35", actorUserId: "other-user" })
        .expect(201);
      const method = route.endsWith("completed")
        ? instrumentationService.recordPlaybackCompleted : instrumentationService.recordPlaybackLifecycle;
      expect(method).toHaveBeenCalledWith(expect.objectContaining({ localHourBucket: "evening",
        weekdayKind: "weekend", playlistId: "playlist-1", playbackInstanceId: "instance-1",
        repeatMode: "one", actorUserId: "listener-1", consentBasis: "consent" }));
      expect(method.mock.calls[0][0]).not.toHaveProperty("timeZone");
      expect(method.mock.calls[0][0]).not.toHaveProperty("localTime");
    });

    it.each(routes.flatMap(route => [
      [route, "localHourBucket", "midnight"], [route, "localHourBucket", 23],
      [route, "localHourBucket", null], [route, "localHourBucket", " evening "],
      [route, "weekdayKind", "Friday"], [route, "weekdayKind", ["weekday"]],
      [route, "weekdayKind", null], [route, "weekdayKind", ""],
    ]))("rejects invalid context on %s: %s=%j", async (route, field, value) => {
      await request(app.getHttpServer()).post(route as string)
        .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
        .send({ ...validBody(route as string), [field as string]: value }).expect(400);
      expect(instrumentationService.recordPlaybackCompleted).not.toHaveBeenCalled();
      expect(instrumentationService.recordPlaybackLifecycle).not.toHaveBeenCalled();
    });

    it.each(["night", "morning", "afternoon", "evening"])("accepts hour bucket %s", async (localHourBucket) => {
      for (const weekdayKind of ["weekday", "weekend"]) {
        await request(app.getHttpServer()).post("/analytics/playback/event")
          .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
          .send({ action: "heartbeat", trackId: "track-1", localHourBucket, weekdayKind }).expect(201);
      }
    });

    it("rejects invalid completion repeat mode", async () => {
      await request(app.getHttpServer()).post("/analytics/playback/completed")
        .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
        .send({ trackId: "track-1", completionRatio: 1, repeatMode: "forever" }).expect(400);
      expect(instrumentationService.recordPlaybackCompleted).not.toHaveBeenCalled();
    });
  });

  it("rejects malformed playback completion payloads", async () => {
    await request(app.getHttpServer())
      .post("/analytics/playback/completed")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({
        trackId: "track-1",
        artistId: "artist-1",
        completionRatio: 2,
      })
      .expect(400);

    expect(instrumentationService.recordPlaybackCompleted).not.toHaveBeenCalled();
  });

  it("records allowed product analytics events with sanitized payload and pseudonymous actor", async () => {
    await request(app.getHttpServer())
      .post("/analytics/product/event")
      .set("Authorization", `Bearer ${authToken("artist-1", "artist")}`)
      .send({
        eventName: "artist.upload_step_completed",
        sessionId: "onboarding-session-1",
        subjectType: "release",
        subjectId: "release-1",
        clientEventId: "client-event-1",
        geo: {
          countryCode: "fr",
          regionCode: "idf",
          citySlug: "Paris",
          source: "user_declared",
          precision: "city",
          rawIp: "203.0.113.1",
        },
        payload: {
          step: "stems",
          fileCount: 8,
          completed: true,
          nested: { should: "drop" },
          rawIp: "203.0.113.1",
          reallyLong: "x".repeat(300),
        },
      })
      .expect(201);

    expect(instrumentationService.recordProductEvent).toHaveBeenCalledWith(expect.objectContaining({
      eventName: "artist.upload_step_completed",
      sessionId: "onboarding-session-1",
      traceId: undefined,
      subjectType: "release",
      subjectId: "release-1",
      source: "web_app",
      geo: {
        countryCode: "FR",
        regionCode: "IDF",
        citySlug: "paris",
        source: "user_declared",
        precision: "city",
      },
      payload: {
        step: "stems",
        fileCount: 8,
        completed: true,
        reallyLong: "x".repeat(240),
      },
      sourceRefs: { clientEventId: "client-event-1" },
      actorId: expect.stringMatching(/^user_[0-9a-f]{32}$/),
      actorUserId: "artist-1",
    }));
  });

  it.each(["wallet.connected", "wallet.faucet_requested"])(
    "derives a privacy-safe wallet subject for %s",
    async (eventName) => {
      await request(app.getHttpServer())
        .post("/analytics/product/event")
        .set("Authorization", `Bearer ${authToken("wallet-user-1", "artist")}`)
        .send({
          eventName,
          sessionId: "wallet-session-1",
          payload: { chainId: 84532 },
        })
        .expect(201);

      expect(instrumentationService.recordProductEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          eventName,
          subjectType: "user_wallet",
          subjectId: expect.stringMatching(/^user_[0-9a-f]{32}$/),
          actorId: expect.stringMatching(/^user_[0-9a-f]{32}$/),
          actorUserId: "wallet-user-1",
        }),
      );
      const recorded = instrumentationService.recordProductEvent.mock.calls.at(-1)?.[0];
      expect(recorded?.subjectId).toBe(recorded?.actorId);
      expect(JSON.stringify(recorded)).not.toContain("0xA5369569");
    },
  );

  it("accepts Session Intent product analytics events emitted by the AI DJ UI", async () => {
    await request(app.getHttpServer())
      .post("/analytics/product/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({
        eventName: "agent.intent_selected",
        sessionId: "product-session-1",
        subjectType: "agent_session",
        subjectId: "agent-session-1",
        clientEventId: "client-event-2",
        payload: {
          intent: "focus",
          intentName: "Neural Flow",
          mood: "Focus",
          energy: "low",
          queueStyle: "stable",
          commercePosture: "curate",
        },
      })
      .expect(201);

    expect(instrumentationService.recordProductEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: "agent.intent_selected",
        sessionId: "product-session-1",
        subjectType: "agent_session",
        subjectId: "agent-session-1",
        payload: expect.objectContaining({
          intent: "focus",
          intentName: "Neural Flow",
          mood: "Focus",
          energy: "low",
        }),
        actorId: expect.stringMatching(/^user_[0-9a-f]{32}$/),
      }),
    );
  });

  it("accepts the AI DJ Now & Up next action event with ids and an action only (#2243)", async () => {
    await request(app.getHttpServer())
      .post("/analytics/product/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({
        eventName: "agent.up_next_action",
        sessionId: "product-session-1",
        subjectType: "agent_session",
        subjectId: "agent-session-1",
        clientEventId: "client-event-3",
        payload: { surface: "home", action: "more_like_this", trackId: "track-1", position: 2 },
      })
      .expect(201);

    expect(instrumentationService.recordProductEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: "agent.up_next_action",
        subjectType: "agent_session",
        subjectId: "agent-session-1",
        payload: expect.objectContaining({ action: "more_like_this", trackId: "track-1", position: 2 }),
      }),
    );
  });

  it("accepts artist community product analytics events", async () => {
    await request(app.getHttpServer())
      .post("/analytics/product/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({
        eventName: "community.room_join_clicked",
        sessionId: "product-session-community",
        subjectType: "community_room",
        subjectId: "room-1",
        clientEventId: "client-event-community-1",
        payload: {
          artistId: "artist-1",
          roomId: "room-1",
          roomType: "artist_holder",
        },
      })
      .expect(201);

    expect(instrumentationService.recordProductEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: "community.room_join_clicked",
        sessionId: "product-session-community",
        subjectType: "community_room",
        subjectId: "room-1",
        payload: expect.objectContaining({
          artistId: "artist-1",
          roomId: "room-1",
          roomType: "artist_holder",
        }),
        actorId: expect.stringMatching(/^user_[0-9a-f]{32}$/),
      }),
    );
  });

  it.each([
    ["player.action_impression", { actionKeys: ["save", "buy_license", "artist_room"], actionStatuses: ["available", "disabled", "planned"] }],
    ["player.action_selected", { actionKey: "save", actionStatus: "available" }],
  ])("accepts authenticated %s with only bounded action metadata", async (eventName, payload) => {
    await request(app.getHttpServer()).post("/analytics/product/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({ eventName, subjectType: "track", subjectId: "track-1", clientEventId: "action-1",
        actorId: "spoofed", source: "private source text",
        payload: { ...(payload as object), title: "private title", wallet: "private wallet", reason: "private reason", href: "/private", source: "private source" } })
      .expect(201);
    expect(instrumentationService.recordProductEvent).toHaveBeenCalledWith(expect.objectContaining({
      eventName, subjectType: "track", subjectId: "track-1", source: "player",
      actorId: expect.stringMatching(/^user_[0-9a-f]{32}$/), actorUserId: "listener-1",
      sourceRefs: { clientEventId: "action-1" }, payload: { ...(payload as object), source: "player" },
    }));
  });

  it.each(["player.action_impression", "player.action_selected"])("requires authentication for %s", async (eventName) => {
    await request(app.getHttpServer()).post("/analytics/product/event").send({ eventName }).expect(401);
    expect(instrumentationService.recordProductEvent).not.toHaveBeenCalled();
  });

  it.each([
    ["player.action_impression", {}],
    ["player.action_impression", { actionKeys: [], actionStatuses: [] }],
    ["player.action_impression", { actionKeys: ["save"], actionStatuses: [] }],
    ["player.action_impression", { actionKeys: ["save", "save"], actionStatuses: ["available", "available"] }],
    ["player.action_impression", { actionKeys: ["private text"], actionStatuses: ["available"] }],
    ["player.action_impression", { actionKeys: ["save"], actionStatuses: ["private text"] }],
    ["player.action_impression", { actionKeys: [["save"]], actionStatuses: ["available"] }],
    ["player.action_selected", { actionKey: "save", actionStatus: "disabled" }],
    ["player.action_selected", { actionKey: "private text", actionStatus: "available" }],
  ])("rejects malformed %s before instrumentation (%j)", async (eventName, payload) => {
    await request(app.getHttpServer()).post("/analytics/product/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({ eventName, subjectType: "track", subjectId: "track-1", payload }).expect(400);
    expect(instrumentationService.recordProductEvent).not.toHaveBeenCalled();
  });

  it.each([{}, { subjectType: "playlist", subjectId: "playlist-1" }])("requires a track subject for player actions (%j)", async (subject) => {
    await request(app.getHttpServer()).post("/analytics/product/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({ eventName: "player.action_selected", ...subject, payload: { actionKey: "save", actionStatus: "available" } }).expect(400);
    expect(instrumentationService.recordProductEvent).not.toHaveBeenCalled();
  });

  it("stores a retried player impression once through HTTP and the real ingestion path", async () => {
    const ingest = new AnalyticsIngestService();
    const instrumentation = new AnalyticsInstrumentationService(ingest);
    instrumentationService.recordProductEvent.mockImplementation((input) => instrumentation.recordProductEvent(input));
    const event = { eventName: "player.action_impression", subjectType: "track", subjectId: "track-1",
      sessionId: "session-1", clientEventId: "impression-retry-1",
      payload: { actionKeys: ["save"], actionStatuses: ["available"] } };
    const post = () => request(app.getHttpServer()).post("/analytics/product/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`).send(event).expect(201);
    const first = await post();
    const retry = await post();
    expect(retry.body.eventId).toBe(first.body.eventId);
    expect(await ingest.listEvents()).toEqual([expect.objectContaining({
      eventName: event.eventName, privacyTier: "pseudonymous",
      payload: { ...event.payload, source: "player" },
    })]);
  });

  it.each(['enabled', 'updated', 'disabled'])('accepts segment loop %s actions and drops free-form fields', async action => {
    await request(app.getHttpServer()).post('/analytics/product/event')
      .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
      .send({ eventName: `player.segment_loop_${action}`, payload: { startMs: 1000, endMs: 5000, segmentDurationMs: 4000, title: 'private title' } }).expect(201);
    expect(instrumentationService.recordProductEvent).toHaveBeenCalledWith(expect.objectContaining({ payload: { startMs: 1000, endMs: 5000, segmentDurationMs: 4000 } }));
  });
  it('accepts track shares with an enum channel and drops free-form fields', async () => {
    await request(app.getHttpServer()).post('/analytics/product/event')
      .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
      .send({ eventName: 'player.track_shared', source: 'player', subjectType: 'track', subjectId: 'track-1',
        payload: { channel: 'x', trackId: 'track-1', releaseId: 'release-1', text: 'private message', artistId: 'spoofed' } }).expect(201);
    expect(instrumentationService.recordProductEvent).toHaveBeenCalledWith(expect.objectContaining({
      eventName: 'player.track_shared', source: 'player',
      payload: { channel: 'x', trackId: 'track-1', releaseId: 'release-1' },
    }));
  });
  it.each([{}, { channel: 'email' }, { channel: 7 }])('rejects track shares with an invalid channel (%j)', async payload => {
    await request(app.getHttpServer()).post('/analytics/product/event')
      .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
      .send({ eventName: 'player.track_shared', subjectType: 'track', subjectId: 'track-1', payload }).expect(400);
    expect(instrumentationService.recordProductEvent).not.toHaveBeenCalled();
  });
  it.each(['set', 'updated', 'cleared'])('accepts finite repeat %s actions', async action => {
    await request(app.getHttpServer()).post('/analytics/product/event')
      .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
      .send({ eventName: `player.repeat_count_${action}`, payload: { target: 'queue', configured: 3, remaining: 2 } }).expect(201);
  });
  it('rejects invalid player controls and unauthenticated analytics', async () => {
    for (const payload of [{ startMs: 5, endMs: 1, segmentDurationMs: 4 }, { startMs: 1, endMs: 5 }]) {
      await request(app.getHttpServer()).post('/analytics/product/event')
        .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
        .send({ eventName: 'player.segment_loop_enabled', payload }).expect(400);
    }
    await request(app.getHttpServer()).post('/analytics/product/event').send({ eventName: 'player.repeat_count_set', payload: { target: 'track', configured: 1, remaining: 1 } }).expect(401);
  });
  it('keeps only labels, flags and a track id on Ask the DJ events, never the sentence (#2776)', async () => {
    await request(app.getHttpServer()).post('/analytics/product/event')
      .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
      .send({ eventName: 'agent.ask_dj', source: 'ask_dj', subjectType: 'agent_session', subjectId: 'sess-1',
        payload: {
          surface: 'ai_dj', trackId: 'trk-1', intent: 'ask', routedBy: 'model', routeOutcome: 'cache',
          topics: ['who', 'gossip', 'who'], answered: true, grounded: true,
          text: 'play something like purple rain', sentence: 'purple rain', note: 'purple',
        } }).expect(201);
    const recorded = instrumentationService.recordProductEvent.mock.calls[0][0];
    expect(recorded.payload).toEqual({
      surface: 'ai_dj', trackId: 'trk-1', intent: 'ask', routedBy: 'model', routeOutcome: 'cache',
      topics: ['who'], answered: true, grounded: true,
    });
    expect(JSON.stringify(recorded)).not.toContain('purple');
  });

  it('drops unknown Ask the DJ labels and a track id that is not an id', async () => {
    await request(app.getHttpServer()).post('/analytics/product/event')
      .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
      .send({ eventName: 'agent.ask_dj', payload: { intent: 'tell me a story', routeOutcome: 'magic', trackId: 'who is this artist really', surface: 'elsewhere' } })
      .expect(201);
    expect(instrumentationService.recordProductEvent.mock.calls[0][0].payload).toEqual({});
  });

  it('keeps only the action and track id of an artist intro event (#2799)', async () => {
    await request(app.getHttpServer()).post('/analytics/product/event')
      .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
      .send({ eventName: 'agent.artist_intro', subjectType: 'track', subjectId: 'trk-1',
        payload: { action: 'skipped', trackId: 'trk-1', note: 'my favourite intro', artist: 'Ama' } })
      .expect(201);
    expect(instrumentationService.recordProductEvent.mock.calls[0][0].payload).toEqual({ action: 'skipped', trackId: 'trk-1' });
  });

  it.each([{ action: 'loved' }, {}, { action: ['finished'] }])('rejects an artist intro event without a known action (%j)', async payload => {
    await request(app.getHttpServer()).post('/analytics/product/event')
      .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
      .send({ eventName: 'agent.artist_intro', payload })
      .expect(400);
    expect(instrumentationService.recordProductEvent).not.toHaveBeenCalled();
  });

  it.each(['playlist_share_control', 'public_playlist_view'])('accepts playlist shares from %s and keeps only playlistId and channel', async source => {
    await request(app.getHttpServer()).post('/analytics/product/event')
      .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
      .send({ eventName: 'playlist.shared', source, subjectType: 'playlist', subjectId: 'playlist-1',
        payload: { playlistId: 'playlist-1', channel: 'copy_link', title: 'private title', url: 'https://example.test/p', trackIds: ['t1'] } }).expect(201);
    expect(instrumentationService.recordProductEvent).toHaveBeenCalledWith(expect.objectContaining({
      eventName: 'playlist.shared', source, subjectType: 'playlist', subjectId: 'playlist-1',
      payload: { playlistId: 'playlist-1', channel: 'copy_link' },
    }));
  });
  it.each([
    { playlistId: 'playlist-1' },
    { playlistId: 'playlist-1', channel: 'email' },
    { playlistId: 'playlist-1', channel: 7 },
    { channel: 'copy_link' },
    { playlistId: '   ', channel: 'copy_link' },
    { playlistId: ['playlist-1'], channel: 'copy_link' },
    { playlistId: 'my secret playlist about my ex', channel: 'copy_link' },
    { playlistId: 'p'.repeat(65), channel: 'copy_link' },
  ])('rejects playlist shares with an invalid payload (%j)', async payload => {
    await request(app.getHttpServer()).post('/analytics/product/event')
      .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
      .send({ eventName: 'playlist.shared', subjectType: 'playlist', subjectId: 'playlist-1', payload }).expect(400);
    expect(instrumentationService.recordProductEvent).not.toHaveBeenCalled();
  });

  it.each(['page', 'after_signal', 'after_pledge'])('accepts campaign shares (%s) and keeps only campaignId, channel and trigger', async trigger => {
    await request(app.getHttpServer()).post('/analytics/product/event')
      .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
      .send({ eventName: 'shows.campaign_shared', source: 'shows_campaign_page', subjectType: 'show_campaign', subjectId: 'cmp_1',
        payload: { campaignId: 'cmp_1', channel: 'x', trigger, amountUnits: '25000000', walletAddress: '0xabc', tierId: 'patron', text: 'I backed it' } }).expect(201);
    expect(instrumentationService.recordProductEvent).toHaveBeenCalledWith(expect.objectContaining({
      eventName: 'shows.campaign_shared', source: 'shows_campaign_page', subjectType: 'show_campaign', subjectId: 'cmp_1',
      payload: { campaignId: 'cmp_1', channel: 'x', trigger },
    }));
  });
  it.each([
    { campaignId: 'cmp_1', trigger: 'page' },
    { campaignId: 'cmp_1', channel: 'email', trigger: 'page' },
    { campaignId: 'cmp_1', channel: 'x' },
    { campaignId: 'cmp_1', channel: 'x', trigger: 'after_refund' },
    { channel: 'x', trigger: 'page' },
    { campaignId: 'my favourite show in paris', channel: 'x', trigger: 'page' },
  ])('rejects campaign shares with an invalid payload (%j)', async payload => {
    await request(app.getHttpServer()).post('/analytics/product/event')
      .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
      .send({ eventName: 'shows.campaign_shared', subjectType: 'show_campaign', subjectId: 'cmp_1', payload }).expect(400);
    expect(instrumentationService.recordProductEvent).not.toHaveBeenCalled();
  });

  it('accepts license shares and keeps only tokenId, listingId, channel and trigger (#1915)', async () => {
    await request(app.getHttpServer()).post('/analytics/product/event')
      .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
      .send({ eventName: 'marketplace.license_shared', source: 'buy_modal', subjectType: 'stem_token', subjectId: '42',
        payload: { tokenId: '42', listingId: '7', channel: 'reddit', trigger: 'after_purchase', priceUsd: '4.99', txHash: '0xdead', walletAddress: '0xabc', text: 'I licensed it' } }).expect(201);
    expect(instrumentationService.recordProductEvent).toHaveBeenCalledWith(expect.objectContaining({
      eventName: 'marketplace.license_shared', source: 'buy_modal', subjectType: 'stem_token', subjectId: '42',
      payload: { tokenId: '42', listingId: '7', channel: 'reddit', trigger: 'after_purchase' },
    }));
  });
  it.each([
    { tokenId: '42', trigger: 'after_purchase' },
    { tokenId: '42', channel: 'email', trigger: 'after_purchase' },
    { tokenId: '42', channel: 'x', trigger: 'page' },
    { channel: 'x', trigger: 'after_purchase' },
    { tokenId: 'vocals of my track', channel: 'x', trigger: 'after_purchase' },
    { tokenId: '42', listingId: '0xabc', channel: 'x', trigger: 'after_purchase' },
  ])('rejects license shares with an invalid payload (%j)', async payload => {
    await request(app.getHttpServer()).post('/analytics/product/event')
      .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
      .send({ eventName: 'marketplace.license_shared', subjectType: 'stem_token', subjectId: '42', payload }).expect(400);
    expect(instrumentationService.recordProductEvent).not.toHaveBeenCalled();
  });

  it('accepts remix publish shares and keeps only releaseId, projectId, channel and trigger (#1915)', async () => {
    await request(app.getHttpServer()).post('/analytics/product/event')
      .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
      .send({ eventName: 'remix.published_shared', source: 'remix_studio', subjectType: 'release', subjectId: 'rel_1',
        payload: { releaseId: 'rel_1', projectId: 'prj_1', channel: 'copy', trigger: 'after_publish', title: 'My remix', prompt: 'darker' } }).expect(201);
    expect(instrumentationService.recordProductEvent).toHaveBeenCalledWith(expect.objectContaining({
      eventName: 'remix.published_shared', subjectType: 'release', subjectId: 'rel_1',
      payload: { releaseId: 'rel_1', projectId: 'prj_1', channel: 'copy', trigger: 'after_publish' },
    }));
  });
  it.each([
    { releaseId: 'rel_1', trigger: 'after_publish' },
    { releaseId: 'rel_1', channel: 'x', trigger: 'after_purchase' },
    { channel: 'x', trigger: 'after_publish' },
    { releaseId: 'my remix title', channel: 'x', trigger: 'after_publish' },
  ])('rejects remix publish shares with an invalid payload (%j)', async payload => {
    await request(app.getHttpServer()).post('/analytics/product/event')
      .set('Authorization', `Bearer ${authToken('listener-1', 'listener')}`)
      .send({ eventName: 'remix.published_shared', subjectType: 'release', subjectId: 'rel_1', payload }).expect(400);
    expect(instrumentationService.recordProductEvent).not.toHaveBeenCalled();
  });

  it("accepts artist action cockpit product analytics events", async () => {
    await request(app.getHttpServer())
      .post("/analytics/product/event")
      .set("Authorization", `Bearer ${authToken("artist-1", "artist")}`)
      .send({
        eventName: "artist.action_card_clicked",
        sessionId: "product-session-actions",
        subjectType: "artist",
        subjectId: "artist-1",
        clientEventId: "client-event-action-1",
        payload: {
          cardId: "promote_top_track:track-1",
          cardType: "promote_top_track",
          priority: "medium",
          sourceCategory: "playback",
          disabled: false,
        },
      })
      .expect(201);

    expect(instrumentationService.recordProductEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: "artist.action_card_clicked",
        sessionId: "product-session-actions",
        subjectType: "artist",
        subjectId: "artist-1",
        payload: expect.objectContaining({
          cardId: "promote_top_track:track-1",
          cardType: "promote_top_track",
          priority: "medium",
          sourceCategory: "playback",
          disabled: false,
        }),
        actorId: expect.stringMatching(/^user_[0-9a-f]{32}$/),
      }),
    );
  });

  it("accepts marketplace owner inventory product analytics events", async () => {
    await request(app.getHttpServer())
      .post("/analytics/product/event")
      .set("Authorization", `Bearer ${authToken("artist-1", "artist")}`)
      .send({
        eventName: "marketplace.owner_inventory_viewed",
        sessionId: "product-session-marketplace-owner",
        subjectType: "artist",
        subjectId: "artist-1",
        clientEventId: "client-event-marketplace-owner-1",
        payload: {
          artistId: "artist-1",
          statusFilter: "all",
          activeCount: 2,
          expiredCount: 3,
          expiringSoonCount: 1,
          relistableCount: 3,
          totalListings: 6,
        },
      })
      .expect(201);

    expect(instrumentationService.recordProductEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: "marketplace.owner_inventory_viewed",
        sessionId: "product-session-marketplace-owner",
        subjectType: "artist",
        subjectId: "artist-1",
        payload: expect.objectContaining({
          artistId: "artist-1",
          relistableCount: 3,
          totalListings: 6,
        }),
        actorId: expect.stringMatching(/^user_[0-9a-f]{32}$/),
      }),
    );
  });

  it("accepts remix funnel product analytics events", async () => {
    await request(app.getHttpServer())
      .post("/analytics/product/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({
        eventName: "remix.cta_impression",
        sessionId: "product-session-remix",
        subjectType: "track",
        subjectId: "track-1",
        clientEventId: "client-event-remix-1",
        payload: {
          trackId: "track-1",
          stemIds: ["stem-1", "stem-2"],
          state: "license_required",
          variant: "button",
          licensePathAvailable: true,
        },
      })
      .expect(201);

    await request(app.getHttpServer())
      .post("/analytics/product/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({
        eventName: "remix.studio_action_unavailable",
        sessionId: "product-session-remix",
        subjectType: "remix_project",
        subjectId: "project-1",
        clientEventId: "client-event-remix-2",
        payload: {
          projectId: "project-1",
          action: "export",
          reasonCode: "export_rights_required",
        },
      })
      .expect(201);

    expect(instrumentationService.recordProductEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: "remix.cta_impression",
        subjectType: "track",
        subjectId: "track-1",
        payload: expect.objectContaining({
          state: "license_required",
          variant: "button",
        }),
        actorId: expect.stringMatching(/^user_[0-9a-f]{32}$/),
      }),
    );
    expect(instrumentationService.recordProductEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: "remix.studio_action_unavailable",
        payload: expect.objectContaining({ reasonCode: "export_rights_required" }),
      }),
    );
  });

  it("rejects non-allow-listed remix event names", async () => {
    await request(app.getHttpServer())
      .post("/analytics/product/event")
      .set("Authorization", `Bearer ${authToken("listener-1", "listener")}`)
      .send({
        eventName: "remix.prompt_typed",
        payload: { prompt: "should never be accepted" },
      })
      .expect(400);

    expect(instrumentationService.recordProductEvent).not.toHaveBeenCalled();
  });

  it("rejects unsupported product analytics event names", async () => {
    await request(app.getHttpServer())
      .post("/analytics/product/event")
      .set("Authorization", `Bearer ${authToken("artist-1", "artist")}`)
      .send({
        eventName: "freeform.everything",
        payload: { step: "anything" },
      })
      .expect(400);

    expect(instrumentationService.recordProductEvent).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("analytics_product_event_rejected"));
  });
});
