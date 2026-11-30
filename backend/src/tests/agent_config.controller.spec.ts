const findUniqueAgentConfig = jest.fn();
const updateAgentConfig = jest.fn();
const createSession = jest.fn();
const updateSession = jest.fn();
const findFirstWallet = jest.fn();
const updateWallet = jest.fn();
const createLicense = jest.fn();
const findUniqueSession = jest.fn();

jest.mock("../db/prisma", () => ({
  prisma: {
    agentConfig: {
      findUnique: (...args: unknown[]) => findUniqueAgentConfig(...args),
      update: (...args: unknown[]) => updateAgentConfig(...args),
    },
    session: {
      create: (...args: unknown[]) => createSession(...args),
      update: (...args: unknown[]) => updateSession(...args),
      findUnique: (...args: unknown[]) => findUniqueSession(...args),
      // One open session per listener (endOpenSessions): none open here.
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
    },
    wallet: {
      findFirst: (...args: unknown[]) => findFirstWallet(...args),
      update: (...args: unknown[]) => updateWallet(...args),
    },
    license: {
      create: (...args: unknown[]) => createLicense(...args),
      // What the session holds: the picks recorded so far (#2749).
      findMany: async () => createLicense.mock.calls.map(([args]) => ({ trackId: args.data.trackId })),
    },
  },
}));

import { Logger } from "@nestjs/common";
import { AgentConfigController } from "../modules/agents/agent_config.controller";
import { defaultCrateFilters } from "../modules/crates/crate_filters";
import { mergeSessionGenres } from "../modules/agents/agent_session_genres";
import { AnalyticsDomainEventBridgeService } from "../modules/analytics/analytics_domain_event_bridge.service";
import { AnalyticsIngestService } from "../modules/analytics/analytics_ingest.service";
import { EventBus } from "../modules/shared/event_bus";

function makeController(
  overrides: {
    runResult?: unknown;
    identity?: unknown;
    learningService?: unknown;
    parser?: unknown;
    eventBus?: unknown;
  } = {},
) {
  const run = jest.fn().mockResolvedValue(
    overrides.runResult ?? {
      status: "no_pick",
      reason: "empty_catalog",
      latencyMs: 12,
      picks: [],
    },
  );
  return new AgentConfigController(
    {} as any,
    {
      run,
      // The first batch (#2749) is the whole batch when no model refines it.
      runFirstBatch: jest.fn(async (input: unknown) => ({ result: await run(input), refines: false })),
    } as any,
    (overrides.identity ?? {}) as any,
    (overrides.learningService ?? {
      resolveTasteProfile: jest.fn().mockResolvedValue(null),
      mergeLearnedGenres: jest.fn(),
      recordSignal: jest.fn(),
    }) as any,
    (overrides.eventBus ?? { publish: jest.fn() }) as any,
    overrides.parser as any,
  );
}

describe("AgentConfigController", () => {
  describe("the sentence and its artists on session start (#2241)", () => {
    const req = { user: { userId: "user_1" } };

    it("hands the bounded sentence and artists to the runtime, never to the session.started event or the session row", async () => {
      const ctrl = makeController();
      const sentence = "warm music for cooking, like Nadia Okoro";

      await ctrl.startSession(req, {
        preferences: { requestText: `  ${sentence}  `, artists: ["Nadia Okoro", 7, "", "Nadia Okoro"] },
      });
      await jest.advanceTimersByTimeAsync(500);

      const runInput = (ctrl as any).runtimeService.run.mock.calls[0][0];
      expect(runInput.preferences.requestText).toBe(sentence);
      expect(runInput.preferences.artists).toEqual(["Nadia Okoro"]);
      const published = (ctrl as any).eventBus.publish.mock.calls.find(
        ([event]: [{ eventName: string }]) => event.eventName === "session.started",
      )[0];
      expect(JSON.stringify(published)).not.toContain("cooking");
      expect(JSON.stringify(published)).not.toContain("Nadia Okoro");
      expect(JSON.stringify(createSession.mock.calls)).not.toContain("cooking");
      expect(JSON.stringify(createSession.mock.calls)).not.toContain("Nadia");
    });

    it("cuts an over-long sentence at 500 characters and drops a non-string one", async () => {
      const ctrl = makeController();
      await ctrl.startSession(req, { preferences: { requestText: "x".repeat(900) } });
      await ctrl.startSession(req, { preferences: { requestText: { not: "text" } } });
      await jest.advanceTimersByTimeAsync(500);
      const runs = (ctrl as any).runtimeService.run.mock.calls;
      expect(runs[0][0].preferences.requestText).toHaveLength(500);
      expect(runs[1][0].preferences).not.toHaveProperty("requestText");
      expect(runs[1][0].preferences).not.toHaveProperty("artists");
    });
  });

  describe("New artists on session start (#2249)", () => {
    const req = { user: { userId: "user_1" } };

    it("hands the runtime the flag only when it is exactly true", async () => {
      const ctrl = makeController();
      await ctrl.startSession(req, { preferences: { newArtists: true, genres: ["Jazz"] } });
      await ctrl.startSession(req, { preferences: { newArtists: "true" as unknown, genres: ["Jazz"] } as any });
      await ctrl.startSession(req, { preferences: { genres: ["Jazz"] } });
      await jest.advanceTimersByTimeAsync(500);
      const runs = (ctrl as any).runtimeService.run.mock.calls;
      expect(runs[0][0].preferences.newArtists).toBe(true);
      expect(runs[1][0].preferences).not.toHaveProperty("newArtists");
      expect(runs[2][0].preferences).not.toHaveProperty("newArtists");
    });
  });

  describe("Discovery on session start (#2327)", () => {
    const req = { user: { userId: "user_1" } };

    it("hands the runtime a known level only, and nothing for any other value", async () => {
      const ctrl = makeController();
      await ctrl.startSession(req, { preferences: { discovery: "new", genres: ["Jazz"] } });
      await ctrl.startSession(req, { preferences: { discovery: "familiar", genres: ["Jazz"] } });
      await ctrl.startSession(req, { preferences: { discovery: "mixed", genres: ["Jazz"] } });
      await ctrl.startSession(req, { preferences: { discovery: "wild" as unknown, genres: ["Jazz"] } as any });
      await ctrl.startSession(req, { preferences: { genres: ["Jazz"] } });
      await jest.advanceTimersByTimeAsync(500);
      const runs = (ctrl as any).runtimeService.run.mock.calls;
      expect(runs[0][0].preferences.discovery).toBe("new");
      expect(runs[1][0].preferences.discovery).toBe("familiar");
      expect(runs[2][0].preferences.discovery).toBe("mixed");
      expect(runs[3][0].preferences).not.toHaveProperty("discovery");
      expect(runs[4][0].preferences).not.toHaveProperty("discovery");
    });
  });

  describe("the time-of-day bucket on session start (#2245)", () => {
    const req = { user: { userId: "user_1" } };

    it("hands a valid bucket to the runtime only, never to the session.started event or the session row", async () => {
      const ctrl = makeController();

      await ctrl.startSession(req, { preferences: { listeningContext: "evening:weekday" } });
      await jest.advanceTimersByTimeAsync(500);

      const runInput = (ctrl as any).runtimeService.run.mock.calls[0][0];
      expect(runInput.preferences.listeningContext).toBe("evening:weekday");
      // It is not a filter: the saved vibes stay the session's genres, with no request of its own.
      expect(runInput.preferences).not.toHaveProperty("sessionGenres");
      expect(runInput.preferences).not.toHaveProperty("request");
      const published = (ctrl as any).eventBus.publish.mock.calls.find(
        ([event]: [{ eventName: string }]) => event.eventName === "session.started",
      )[0];
      expect(JSON.stringify(published)).not.toContain("evening");
      expect(JSON.stringify(createSession.mock.calls)).not.toContain("evening");
    });

    it("refuses a value that is not one of the eight buckets before anything is written", async () => {
      const ctrl = makeController();
      for (const listeningContext of ["Europe/Paris", "lunch:weekday", "2026-10-24T18:00:00Z", 7, {}]) {
        await expect(ctrl.startSession(req, { preferences: { listeningContext } })).rejects.toMatchObject({
          response: { reason: "invalid_listening_context" },
        });
      }
      expect(createSession).not.toHaveBeenCalled();
      expect((ctrl as any).runtimeService.run).not.toHaveBeenCalled();
    });

    it("sends nothing when the client sent no bucket", async () => {
      const ctrl = makeController();
      await ctrl.startSession(req, { preferences: { mood: "Chill" } });
      await jest.advanceTimersByTimeAsync(500);
      expect((ctrl as any).runtimeService.run.mock.calls[0][0].preferences).not.toHaveProperty("listeningContext");
    });
  });

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    findUniqueAgentConfig.mockResolvedValue({
      id: "agent_1",
      userId: "user_1",
      name: "booba",
      vibes: ["Focus"],
      stemTypes: ["all"],
      monthlyCapUsd: 10,
      sessionMode: "curate",
    });
    updateAgentConfig.mockResolvedValue({});
    createSession.mockResolvedValue({ id: "session_1" });
    updateSession.mockResolvedValue({});
    findFirstWallet.mockResolvedValue(null);
    updateWallet.mockResolvedValue({});
    createLicense.mockResolvedValue({});
    findUniqueSession.mockResolvedValue({ endedAt: null });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe("a fast first track (#2749)", () => {
    const req = { user: { userId: "user_1" } };
    const tracks = (...ids: string[]) => ids.map((trackId) => ({ trackId, pick: { licenseType: "personal" } }));
    const licensedIds = () => createLicense.mock.calls.map(([args]) => args.data.trackId);

    function controllerWith(
      runtime: { runFirstBatch: jest.Mock; run: jest.Mock },
      eventBus = { publish: jest.fn() },
      unmetDemand?: { recordSessionShortfall: jest.Mock },
    ) {
      return new AgentConfigController(
        {} as any,
        runtime as any,
        {} as any,
        { resolveTasteProfile: jest.fn().mockResolvedValue(null), mergeLearnedGenres: jest.fn(), recordSignal: jest.fn() } as any,
        eventBus as any,
        undefined as any,
        unmetDemand as any,
      );
    }

    it("observes unmet demand once, after the refinement, counting the first picks too", async () => {
      const unmetDemand = { recordSessionShortfall: jest.fn().mockResolvedValue(undefined) };
      const runtime = {
        runFirstBatch: jest.fn().mockResolvedValue({ result: { status: "approved", tracks: tracks("a", "b", "c", "d") }, refines: true }),
        run: jest.fn().mockResolvedValue({
          status: "approved",
          picks: ["x"].map((trackId) => ({ trackId, licenseType: "personal", priceUsd: 0 })),
        }),
      };
      await controllerWith(runtime, { publish: jest.fn() }, unmetDemand).startSession(req, {
        preferences: { request: { genres: ["Jazz"], moods: [], energy: null, bpm: null } } as any,
      });
      await jest.advanceTimersByTimeAsync(0);

      expect(unmetDemand.recordSessionShortfall).toHaveBeenCalledTimes(1);
      expect(unmetDemand.recordSessionShortfall.mock.calls[0][0].foundTrackIds).toEqual(["a", "b", "c", "x"]);
    });

    it("waits for a slow taste profile before the model chooses the rest", async () => {
      let resolveProfile!: (value: unknown) => void;
      const learning = {
        resolveTasteProfile: jest.fn(() => new Promise((resolve) => { resolveProfile = resolve; })),
        mergeLearnedGenres: jest.fn(() => ["Learned", "Jazz"]),
        recordSignal: jest.fn(),
      };
      const runtime = {
        runFirstBatch: jest.fn().mockResolvedValue({ result: { status: "approved", tracks: tracks("a", "b", "c", "d") }, refines: true }),
        run: jest.fn().mockResolvedValue({ status: "approved", picks: [] }),
      };
      const ctrl = new AgentConfigController({} as any, runtime as any, {} as any, learning as any, { publish: jest.fn() } as any);
      const pending = ctrl.startSession(req, { preferences: { genres: ["Jazz"] } });
      await jest.advanceTimersByTimeAsync(1_500);
      await pending;
      expect(runtime.runFirstBatch.mock.calls[0][0].preferences.learnedGenreWeights).toEqual({});
      expect(runtime.run).not.toHaveBeenCalled();

      resolveProfile({ favoredGenres: ["Learned"], genreWeights: { Learned: 1 } });
      await jest.advanceTimersByTimeAsync(0);
      expect(runtime.run).toHaveBeenCalledWith(
        expect.objectContaining({ preferences: expect.objectContaining({ genres: ["Learned", "Jazz"], learnedGenreWeights: { Learned: 1 } }) }),
      );
    });

    it("records the selector's batch before replying when no model refines it", async () => {
      const runtime = {
        runFirstBatch: jest.fn().mockResolvedValue({ result: { status: "approved", tracks: tracks("a", "b", "c", "d") }, refines: false }),
        run: jest.fn(),
      };
      const result = await controllerWith(runtime).startSession(req, { preferences: { genres: ["Jazz"] } });

      expect(result).toEqual({ status: "started", sessionId: "session_1", firstTrackIds: ["a", "b", "c", "d"], refining: false });
      expect(licensedIds()).toEqual(["a", "b", "c", "d"]);
      await jest.advanceTimersByTimeAsync(1000);
      expect(runtime.run).not.toHaveBeenCalled();
    });

    it("plays three selector picks at once and lets the model choose the rest in the background", async () => {
      const runtime = {
        runFirstBatch: jest.fn().mockResolvedValue({ result: { status: "approved", tracks: tracks("a", "b", "c", "d", "e") }, refines: true }),
        run: jest.fn().mockResolvedValue({
          status: "approved",
          picks: [
            { trackId: "b", licenseType: "personal", priceUsd: 0 },
            { trackId: "x", licenseType: "personal", priceUsd: 0 },
            { trackId: "y", licenseType: "personal", priceUsd: 0 },
          ],
        }),
      };
      const result = await controllerWith(runtime).startSession(req, { preferences: { genres: ["Jazz"] } });

      expect(result).toMatchObject({ firstTrackIds: ["a", "b", "c"], refining: true });
      await jest.advanceTimersByTimeAsync(0);
      expect(runtime.run).toHaveBeenCalledWith(expect.objectContaining({ recentTrackIds: ["a", "b", "c"] }));
      // A pick the first batch already holds is not recorded twice.
      expect(licensedIds()).toEqual(["a", "b", "c", "x", "y"]);
    });

    it("does not repeat a pick the session gained while the model ran, and announces recorded picks", async () => {
      const eventBus = { publish: jest.fn() };
      let finishModel!: (value: unknown) => void;
      const runtime = {
        runFirstBatch: jest.fn().mockResolvedValue({ result: { status: "approved", tracks: tracks("a", "b", "c", "d") }, refines: true }),
        run: jest.fn(() => new Promise((resolve) => { finishModel = resolve; })),
      };
      await controllerWith(runtime, eventBus).startSession(req, { preferences: { genres: ["Jazz"] } });
      await jest.advanceTimersByTimeAsync(0);
      // A refill recorded "x" while the model was still choosing.
      createLicense({ data: { trackId: "x" } });
      finishModel({
        status: "approved",
        picks: ["x", "y"].map((trackId) => ({ trackId, licenseType: "personal", priceUsd: 0 })),
      });
      await jest.advanceTimersByTimeAsync(0);

      expect(licensedIds()).toEqual(["a", "b", "c", "x", "y"]);
      const recorded = eventBus.publish.mock.calls
        .map(([event]) => event)
        .filter((event) => event.eventName === "agent.picks_recorded");
      expect(recorded).toEqual([
        expect.objectContaining({ sessionId: "session_1", trackCount: 3 }),
        expect.objectContaining({ sessionId: "session_1", trackCount: 1 }),
      ]);
    });

    it("tells a run that found nothing from a failure, and announces no empty batch", async () => {
      const eventBus = { publish: jest.fn() };
      const runtime = {
        runFirstBatch: jest.fn().mockResolvedValue({ result: { status: "no_tracks", tracks: [] }, refines: false }),
        run: jest.fn(),
      };
      const result = await controllerWith(runtime, eventBus).startSession(req, { preferences: { genres: ["Jazz"] } });
      expect(result).toEqual({ status: "started", sessionId: "session_1", firstTrackIds: [], refining: false });
      expect(eventBus.publish.mock.calls.map(([event]) => event.eventName)).not.toContain("agent.picks_recorded");
    });

    it("records nothing more on a session stopped while the model ran", async () => {
      const runtime = {
        runFirstBatch: jest.fn().mockResolvedValue({ result: { status: "approved", tracks: tracks("a", "b", "c", "d") }, refines: true }),
        run: jest.fn().mockResolvedValue({
          status: "approved",
          picks: [{ trackId: "x", licenseType: "personal", priceUsd: 0 }],
        }),
      };
      findUniqueSession.mockResolvedValue({ endedAt: new Date() });
      await controllerWith(runtime).startSession(req, { preferences: { genres: ["Jazz"] } });
      await jest.advanceTimersByTimeAsync(0);
      expect(licensedIds()).toEqual(["a", "b", "c"]);
    });

    it("observes the first picks' demand when the refinement fails", async () => {
      const unmetDemand = { recordSessionShortfall: jest.fn().mockResolvedValue(undefined) };
      const runtime = {
        runFirstBatch: jest.fn().mockResolvedValue({ result: { status: "approved", tracks: tracks("a", "b", "c", "d") }, refines: true }),
        run: jest.fn().mockRejectedValue(new Error("model down")),
      };
      jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
      await controllerWith(runtime, { publish: jest.fn() }, unmetDemand).startSession(req, {
        preferences: { request: { genres: ["Jazz"], moods: [], energy: null, bpm: null } } as any,
      });
      await jest.advanceTimersByTimeAsync(0);
      expect(unmetDemand.recordSessionShortfall).toHaveBeenCalledTimes(1);
      expect(unmetDemand.recordSessionShortfall.mock.calls[0][0].foundTrackIds).toEqual(["a", "b", "c"]);
    });

    it("keeps the first batch and announces an error when the refinement fails", async () => {
      const eventBus = { publish: jest.fn() };
      const runtime = {
        runFirstBatch: jest.fn().mockResolvedValue({ result: { status: "approved", tracks: tracks("a", "b", "c", "d") }, refines: true }),
        run: jest.fn().mockRejectedValue(new Error("model down")),
      };
      jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
      const result = await controllerWith(runtime, eventBus).startSession(req, { preferences: { genres: ["Jazz"] } });
      await jest.advanceTimersByTimeAsync(0);

      expect(result).toMatchObject({ firstTrackIds: ["a", "b", "c"], refining: true });
      expect(licensedIds()).toEqual(["a", "b", "c"]);
      expect(eventBus.publish).toHaveBeenCalledWith(
        expect.objectContaining({ eventName: "agent.decision_made", sessionId: "session_1", reason: "error", trackId: "" }),
      );
    });

    it("replies without picks when the first batch is slow, then records it when it arrives", async () => {
      let resolveFirst!: (value: unknown) => void;
      const runtime = {
        runFirstBatch: jest.fn(() => new Promise((resolve) => { resolveFirst = resolve; })),
        run: jest.fn(),
      };
      const pending = controllerWith(runtime).startSession(req, { preferences: { genres: ["Jazz"] } });
      await jest.advanceTimersByTimeAsync(6_000);
      await expect(pending).resolves.toMatchObject({ firstTrackIds: [], refining: true });
      await expect(pending).resolves.not.toHaveProperty("failed");
      expect(createLicense).not.toHaveBeenCalled();

      resolveFirst({ result: { status: "approved", tracks: tracks("a", "b") }, refines: false });
      await jest.advanceTimersByTimeAsync(0);
      expect(licensedIds()).toEqual(["a", "b"]);
    });

    it("announces an error when even the first batch fails", async () => {
      const eventBus = { publish: jest.fn() };
      const runtime = { runFirstBatch: jest.fn().mockRejectedValue(new Error("db down")), run: jest.fn() };
      jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
      const result = await controllerWith(runtime, eventBus).startSession(req, { preferences: { genres: ["Jazz"] } });

      expect(result).toMatchObject({ status: "started", firstTrackIds: [], refining: false, failed: true });
      expect(eventBus.publish).toHaveBeenCalledWith(expect.objectContaining({ eventName: "agent.decision_made", reason: "error" }));
    });
  });

  it("starts a session with intent preferences and forwards them to events and runtime", async () => {
    const ctrl = makeController();
    const req = { user: { userId: "user_1" } };

    const result = await ctrl.startSession(req, {
      preferences: {
        mood: "Chill",
        energy: "low",
        genres: ["Soul", "Jazz", "Downtempo"],
        licenseType: "personal",
        sessionIntent: "Chill",
        sessionIntentName: "Liquid Sky",
        queueStyle: "Soft transitions",
        source: "agent_session_intent_panel",
      },
    });

    expect(result).toEqual({ status: "started", sessionId: "session_1", firstTrackIds: [], refining: false });
    expect(createSession).toHaveBeenCalledWith({
      data: {
        userId: "user_1",
        budgetCapUsd: 10,
        // #2096: the session's own filters, not the saved vibes.
        filters: {
          presetName: "Liquid Sky",
          genres: ["Soul", "Jazz", "Downtempo"],
          moods: ["Chill"],
          energy: "low",
          explicit: false,
        },
      },
    });

    await jest.advanceTimersByTimeAsync(500);

    const eventBus = (ctrl as any).eventBus;
    const runtimeService = (ctrl as any).runtimeService;
    expect(eventBus.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: "session.started",
        sessionId: "session_1",
        preferences: expect.objectContaining({
          genres: ["Soul", "Jazz", "Downtempo"],
          mood: "Chill",
          energy: "low",
          licenseType: "personal",
          sessionIntent: "Chill",
          sessionIntentName: "Liquid Sky",
          queueStyle: "Soft transitions",
          source: "agent_session_intent_panel",
        }),
      }),
    );
    expect(runtimeService.run).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: "session_1",
        preferences: expect.objectContaining({
          // Saved vibes first, then the session's own genres.
          genres: ["Focus", "Soul", "Jazz", "Downtempo"],
          mood: "Chill",
          energy: "low",
          licenseType: "personal",
          sessionIntent: "Chill",
          sessionIntentName: "Liquid Sky",
          queueStyle: "Soft transitions",
          source: "agent_session_intent_panel",
        }),
      }),
    );
  });
  describe("POST /agents/config/session/parse (#2037)", () => {
    const req = { user: { userId: "user_1" } };
    const SENTENCE = "dark deep house for a late drive, 120-125 bpm, under $20";

    function parserReturning(filters: object = {}) {
      return {
        parse: jest.fn().mockResolvedValue({
          filters: {
            ...defaultCrateFilters(),
            genres: ["Deep House"],
            moods: ["Dark"],
            bpm: { min: 120, max: 125 },
            maxTotalUsd: 20,
            ...filters,
          },
          unparsed: ["late drive"],
          strategy: "deterministic",
        }),
      };
    }

    it("returns the listening filters, unparsed phrases, ignored keys and strategy", async () => {
      const parser = parserReturning();
      const ctrl = makeController({ parser });

      const result = await ctrl.parseSession({ text: `  ${SENTENCE}  ` }, req);

      // The caller's id keys the model-assisted parser's per-user budget (#2241).
      expect(parser.parse).toHaveBeenCalledWith(SENTENCE, { userId: "user_1" });
      expect(result).toEqual({
        request: { genres: ["Deep House"], moods: ["Dark"], energy: null, bpm: { min: 120, max: 125 } },
        artists: [],
        unparsed: ["late drive"],
        ignored: ["maxTotalUsd"],
        strategy: "deterministic",
      });
    });

    it("returns the catalog artists the parser resolved, bounded and de-duplicated (#2241)", async () => {
      const parser = {
        parse: jest.fn().mockResolvedValue({
          filters: defaultCrateFilters(),
          unparsed: [],
          strategy: "deterministic",
          artists: ["Nadia Okoro", "nadia okoro", "A", "B", "C"],
        }),
      };
      const result = await makeController({ parser }).parseSession({ text: "like Nadia Okoro" }, req);
      expect(result.artists).toEqual(["Nadia Okoro", "A", "B"]);
    });

    it("rejects text that is only whitespace with 400", async () => {
      const parser = parserReturning();
      const ctrl = makeController({ parser });
      await expect(ctrl.parseSession({ text: "   \n " })).rejects.toMatchObject({ status: 400 });
      expect(parser.parse).not.toHaveBeenCalled();
    });

    it("never persists, publishes or logs the text", async () => {
      const logSpies = (["log", "warn", "error", "debug", "verbose"] as const).map((level) =>
        jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined),
      );
      const ctrl = makeController({ parser: parserReturning() });

      await ctrl.parseSession({ text: SENTENCE });

      expect((ctrl as any).eventBus.publish).not.toHaveBeenCalled();
      for (const call of [
        findUniqueAgentConfig,
        updateAgentConfig,
        createSession,
        updateSession,
        findFirstWallet,
        updateWallet,
        createLicense,
      ]) {
        expect(call).not.toHaveBeenCalled();
      }
      for (const spy of logSpies) {
        expect(JSON.stringify(spy.mock.calls)).not.toContain("deep house");
        expect(JSON.stringify(spy.mock.calls)).not.toContain(SENTENCE);
        spy.mockRestore();
      }
    });
  });

  describe("session start with a described request (#2037)", () => {
    const req = { user: { userId: "user_1" } };
    const request = {
      genres: ["Deep House"],
      moods: ["Dark", "Moody"],
      energy: "high",
      bpm: { min: 120, max: 125 },
    };

    async function start(ctrl: AgentConfigController, preferences: object) {
      await ctrl.startSession(req, { preferences: preferences as any });
      await jest.advanceTimersByTimeAsync(500);
      await jest.advanceTimersByTimeAsync(0);
    }

    it("joins request genres to the session genres and derives mood, energy, tempo", async () => {
      const ctrl = makeController();

      await start(ctrl, { genres: ["Soul"], request });

      expect((ctrl as any).runtimeService.run).toHaveBeenCalledWith(
        expect.objectContaining({
          preferences: expect.objectContaining({
            genres: ["Focus", "Soul", "Deep House"],
            mood: "Dark",
            moods: ["Dark", "Moody"],
            energy: "high",
            tempoBpm: { min: 120, max: 125 },
            request,
          }),
        }),
      );
      for (const [args] of updateAgentConfig.mock.calls) {
        expect(args.data).toEqual({ isActive: true });
      }
    });

    it("merges request genres after learned favorites and saved vibes", async () => {
      const learningService = {
        resolveTasteProfile: jest.fn().mockResolvedValue({
          favoredGenres: ["Hip Hop"],
          genreWeights: { "Hip Hop": 1 },
        }),
        mergeLearnedGenres: jest.fn((vibes: string[], profile: any, sessionGenres: string[] = []) =>
          mergeSessionGenres({ learnedGenres: profile.favoredGenres, vibes, sessionGenres }),
        ),
        recordSignal: jest.fn(),
      };
      const ctrl = makeController({ learningService });

      await start(ctrl, { request });

      expect((ctrl as any).runtimeService.run).toHaveBeenCalledWith(
        expect.objectContaining({
          preferences: expect.objectContaining({ genres: ["Hip Hop", "Focus", "Deep House"] }),
        }),
      );
    });

    it("keeps the mood as sent and falls back to the energy as sent", async () => {
      const ctrl = makeController();

      await start(ctrl, {
        mood: "Chill",
        energy: "low",
        request: { genres: ["Soul"], moods: ["Dark"], energy: null, bpm: null },
      });

      const preferences = (ctrl as any).runtimeService.run.mock.calls[0][0].preferences;
      expect(preferences.mood).toBe("Chill");
      expect(preferences.energy).toBe("low");
      expect(preferences.moods).toEqual(["Dark"]);
      expect(preferences).not.toHaveProperty("tempoBpm");
    });

    it("drops an invalid request and runs exactly like a start without one", async () => {
      const withGarbage = makeController();
      await start(withGarbage, { genres: ["Soul"], mood: "Chill", request: { genres: "nope", energy: "wild" } });
      const garbageInput = (withGarbage as any).runtimeService.run.mock.calls[0][0];

      jest.clearAllMocks();
      createSession.mockResolvedValue({ id: "session_1" });
      findUniqueAgentConfig.mockResolvedValue({
        id: "agent_1",
        userId: "user_1",
        name: "booba",
        vibes: ["Focus"],
        stemTypes: ["all"],
        monthlyCapUsd: 10,
        sessionMode: "curate",
      });
      updateAgentConfig.mockResolvedValue({});
      findFirstWallet.mockResolvedValue(null);
      const plain = makeController();
      await start(plain, { genres: ["Soul"], mood: "Chill" });
      const plainInput = (plain as any).runtimeService.run.mock.calls[0][0];

      expect(garbageInput).toEqual(plainInput);
      expect(garbageInput.preferences).not.toHaveProperty("request");
      expect(garbageInput.preferences).not.toHaveProperty("moods");
    });
  });

  describe("curate-only sessions (ADR-TE-1.4)", () => {
    const req = { user: { userId: "user_1" } };
    const pick = { licenseType: "personal", priceUsd: 0, reason: "selected" };
    const orchestratorResult = { tracks: [{ trackId: "track_1", mixPlan: {}, pick }] };
    const llmResult = {
      status: "picked",
      reason: "llm",
      latencyMs: 5,
      picks: [{ trackId: "track_1", licenseType: "personal", priceUsd: 2 }],
    };

    function buyConfig() {
      findUniqueAgentConfig.mockResolvedValue({
        id: "agent_1",
        userId: "user_1",
        name: "booba",
        vibes: ["Focus"],
        stemTypes: ["all"],
        monthlyCapUsd: 10,
        sessionMode: "buy",
      });
    }

    async function runSession(ctrl: AgentConfigController) {
      await ctrl.startSession(req, {});
      await jest.advanceTimersByTimeAsync(500);
      await jest.advanceTimersByTimeAsync(0);
    }

    it("records no taste signal when the DJ picks a track (orchestrator path)", async () => {
      const learningService = {
        resolveTasteProfile: jest.fn().mockResolvedValue(null),
        mergeLearnedGenres: jest.fn(),
        recordSignal: jest.fn(),
      };
      const ctrl = makeController({ learningService, runResult: orchestratorResult });

      await runSession(ctrl);

      expect(createLicense).toHaveBeenCalledWith({
        data: {
          sessionId: "session_1",
          trackId: "track_1",
          type: "personal",
          priceUsd: 0,
          durationSeconds: 0,
          // The pick's bounded note rides in the same write (#2299).
          pickNote: {
            create: {
              userId: "user_1",
              explanation: [],
              reasonCode: null,
              curatedBy: "rules",
              requestMatch: null,
            },
          },
        },
      });
      expect(learningService.recordSignal).not.toHaveBeenCalled();
    });

    it("records LLM picks as unpriced pick-log rows and no taste signal (#1456)", async () => {
      const learningService = {
        resolveTasteProfile: jest.fn().mockResolvedValue(null),
        mergeLearnedGenres: jest.fn(),
        recordSignal: jest.fn(),
      };
      const ctrl = makeController({
        learningService,
        runResult: {
          ...llmResult,
          picks: [
            {
              trackId: "track_1",
              licenseType: "remix",
              priceUsd: 1,
              score: 48,
              explanation: ["Selected vibe match"],
              reasonCode: "taste_match",
            },
          ],
        },
      });

      await runSession(ctrl);

      expect(createLicense).toHaveBeenCalledWith({
        data: expect.objectContaining({ trackId: "track_1", priceUsd: 0, durationSeconds: 0 }),
      });
      expect(learningService.recordSignal).not.toHaveBeenCalled();
    });

    it("keeps the preset's genres after merging learned favorites and saved vibes, without writing vibes", async () => {
      const learningService = {
        resolveTasteProfile: jest.fn().mockResolvedValue({
          favoredGenres: ["Hip Hop", "Focus"],
          genreWeights: { "Hip Hop": 1 },
        }),
        mergeLearnedGenres: jest.fn((vibes: string[], profile: any, sessionGenres: string[] = []) =>
          mergeSessionGenres({ learnedGenres: profile.favoredGenres, vibes, sessionGenres }),
        ),
        recordSignal: jest.fn(),
      };
      const ctrl = makeController({ learningService });

      await ctrl.startSession(req, { preferences: { genres: ["Soul", "Jazz"] } });
      await jest.advanceTimersByTimeAsync(500);
      await jest.advanceTimersByTimeAsync(0);

      expect((ctrl as any).runtimeService.run).toHaveBeenCalledWith(
        expect.objectContaining({
          preferences: expect.objectContaining({
            genres: ["Hip Hop", "Focus", "Soul", "Jazz"],
            learnedGenreWeights: { "Hip Hop": 1 },
          }),
        }),
      );
      for (const [args] of updateAgentConfig.mock.calls) {
        expect(args.data).toEqual({ isActive: true });
      }
    });

    it("falls back to saved vibes plus the session's genres when no taste profile resolves", async () => {
      const ctrl = makeController();

      await ctrl.startSession(req, { preferences: { genres: ["Soul"] } });
      await jest.advanceTimersByTimeAsync(500);
      await jest.advanceTimersByTimeAsync(0);

      expect((ctrl as any).runtimeService.run).toHaveBeenCalledWith(
        expect.objectContaining({
          preferences: expect.objectContaining({ genres: ["Focus", "Soul"] }),
        }),
      );
    });

    it("runs a stored buy-mode config as curate: no purchase, no spend (orchestrator path)", async () => {
      buyConfig();
      const ctrl = makeController({ runResult: orchestratorResult });

      await runSession(ctrl);

      expect(createLicense).toHaveBeenCalledTimes(1);
      expect(updateSession).not.toHaveBeenCalled();
    });

    it("runs a stored buy-mode config as curate: no purchase, no spend (LLM path)", async () => {
      buyConfig();
      const ctrl = makeController({ runResult: llmResult });

      await runSession(ctrl);

      expect(createLicense).toHaveBeenCalledTimes(1);
      expect(updateSession).not.toHaveBeenCalled();
      expect((ctrl as any).eventBus.publish).toHaveBeenCalledWith(
        expect.objectContaining({ eventName: "agent.decision_made" }),
      );
      expect((ctrl as any).eventBus.publish).not.toHaveBeenCalledWith(
        expect.objectContaining({ eventName: "agent.decision_made", priceUsd: expect.anything() }),
      );
    });

    describe("decision events of a 12-pick session start (#2317)", () => {
      // Realistic ids: 12 of them comma-joined are about 330 characters, past the
      // 200-character analytics subjectId cap that rejected the single batch event.
      const trackIds = Array.from({ length: 12 }, (_, i) => `cm${String(i).padStart(2, "0")}${"x".repeat(23)}`);
      const twelvePicks = trackIds.map((trackId) => ({
        trackId,
        licenseType: "personal" as const,
        priceUsd: 0,
      }));

      it("emits one single-track decision event per pick and one live-feed batch marker", async () => {
        buyConfig();
        const eventBus = new EventBus();
        const decisions: any[] = [];
        eventBus.subscribe("agent.decision_made", (event) => decisions.push(event));
        const ctrl = makeController({
          eventBus,
          runResult: { status: "picked", reason: "llm", reasoning: "Warm set", latencyMs: 40, picks: twelvePicks },
        });

        await runSession(ctrl);

        expect(decisions).toHaveLength(12);
        expect(decisions.map((event) => event.trackId)).toEqual(trackIds);
        for (const [index, event] of decisions.entries()) {
          expect(event.trackId).not.toContain(",");
          expect(event).toEqual(
            expect.objectContaining({
              sessionId: "session_1",
              licenseType: "personal",
              curatedBy: "llm",
              pickIndex: index,
              pickCount: 12,
            }),
          );
          expect(event).not.toHaveProperty("priceUsd");
        }
        // Batch-level fields ride on the first event only.
        expect(decisions[0]).toEqual(expect.objectContaining({ reasoning: "Warm set", latencyMs: 40 }));
        expect(decisions[1]).not.toHaveProperty("reasoning");
        eventBus.destroy();
      });

      it("bridges all 12 decision events into analytics without a rejected subject", async () => {
        buyConfig();
        const eventBus = new EventBus();
        const ingest = new AnalyticsIngestService();
        const bridge = new AnalyticsDomainEventBridgeService(eventBus, ingest);
        bridge.onModuleInit();
        const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
        const ctrl = makeController({
          eventBus,
          runResult: { status: "picked", reason: "llm", latencyMs: 40, picks: twelvePicks },
        });

        await runSession(ctrl);
        await jest.advanceTimersByTimeAsync(10);

        const bridged = (await ingest.listEvents()).filter((event) => event.eventName === "agent.decision_made");
        expect(bridged).toHaveLength(12);
        expect(bridged.map((event) => event.subjectId)).toEqual(trackIds);
        for (const event of bridged) {
          expect(event.subjectId!.length).toBeLessThanOrEqual(200);
          expect(event.sessionId).toBe("session_1");
        }
        expect(warn.mock.calls.filter(([message]) => String(message).includes("Failed to bridge"))).toEqual([]);
        bridge.onModuleDestroy();
        eventBus.destroy();
        warn.mockRestore();
      });

      it("keeps one bridgeable event with an empty subject when the runtime picked nothing", async () => {
        buyConfig();
        const eventBus = new EventBus();
        const ingest = new AnalyticsIngestService();
        const bridge = new AnalyticsDomainEventBridgeService(eventBus, ingest);
        bridge.onModuleInit();
        const ctrl = makeController({
          eventBus,
          runResult: { status: "no_pick", reason: "empty_catalog", latencyMs: 12, picks: [] },
        });

        await runSession(ctrl);
        await jest.advanceTimersByTimeAsync(10);

        const bridged = (await ingest.listEvents()).filter((event) => event.eventName === "agent.decision_made");
        expect(bridged).toHaveLength(1);
        expect(bridged[0].subjectId).toBeUndefined();
        expect(bridged[0].payload).toEqual(expect.objectContaining({ reason: "empty_catalog" }));
        bridge.onModuleDestroy();
        eventBus.destroy();
      });
    });

    describe("PATCH /agents/config", () => {
      const identity = { enrichConfig: jest.fn(async (c: any) => ({ ...c, enriched: true })) };

      async function expectReason(promise: Promise<unknown>, reason: string) {
        await expect(promise).rejects.toMatchObject({
          status: 400,
          response: { reason },
        });
      }

      it("rejects buy with 400 buy_mode_disabled", async () => {
        const ctrl = makeController({ identity });
        await expectReason(ctrl.update(req, { sessionMode: "buy" }), "buy_mode_disabled");
        expect(updateAgentConfig).not.toHaveBeenCalled();
      });

      it("rejects an unknown mode with 400 invalid_session_mode", async () => {
        const ctrl = makeController({ identity });
        await expectReason(ctrl.update(req, { sessionMode: "auto" }), "invalid_session_mode");
        expect(updateAgentConfig).not.toHaveBeenCalled();
      });

      it("accepts curate and no longer reports buyModeEnabled", async () => {
        updateAgentConfig.mockResolvedValue({ id: "agent_1", sessionMode: "curate" });
        const ctrl = makeController({ identity });
        const result = await ctrl.update(req, { sessionMode: "curate" });
        expect(updateAgentConfig).toHaveBeenCalledWith({
          where: { userId: "user_1" },
          data: { sessionMode: "curate" },
        });
        expect(result).toMatchObject({ sessionMode: "curate" });
        expect(result).not.toHaveProperty("buyModeEnabled");
      });

      it("returns the enriched config on GET without buyModeEnabled and keeps null when unconfigured", async () => {
        const ctrl = makeController({ identity });
        const got = await ctrl.get(req);
        expect(got).toMatchObject({ enriched: true });
        expect(got).not.toHaveProperty("buyModeEnabled");
        findUniqueAgentConfig.mockResolvedValue(null);
        await expect(ctrl.get(req)).resolves.toBeNull();
      });
    });
  });
});
