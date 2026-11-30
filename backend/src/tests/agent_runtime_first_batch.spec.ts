import { AgentRuntimeService } from "../modules/agents/agent_runtime.service";
import {
  firstBatchOf,
  runResultTrackIds,
  settleWithin,
  withoutRunTracks,
} from "../modules/agents/agent_session_first_batch";

/** A fast first track (#2749): the session's first batch and how the rest follows it. */
describe("AgentRuntimeService.runFirstBatch (#2749)", () => {
  const input = { sessionId: "s1", userId: "u1", recentTrackIds: [], budgetRemainingUsd: 0, preferences: { genres: ["Jazz"] } };
  const orchestrated = { status: "approved", tracks: [{ trackId: "a" }, { trackId: "b" }] };
  const originalRuntime = process.env.AGENT_RUNTIME;

  function service(remoteEnabled = false) {
    const executor = {
      run: jest.fn().mockResolvedValue({ status: "approved", picks: [{ trackId: "m", licenseType: "personal", priceUsd: 0 }] }),
      runDeterministic: jest.fn().mockResolvedValue(orchestrated),
      runWithSingleProfile: jest.fn(),
      runWithMyMix: jest.fn(),
    };
    const remote = { enabled: remoteEnabled, required: false, run: jest.fn().mockResolvedValue({ status: "approved", picks: [] }) };
    return { executor, remote, runtime: new AgentRuntimeService(executor as any, remote as any) };
  }

  afterEach(() => {
    if (originalRuntime === undefined) delete process.env.AGENT_RUNTIME;
    else process.env.AGENT_RUNTIME = originalRuntime;
  });

  it("serves a model-chosen batch from the selector and says the model refines the rest", async () => {
    delete process.env.AGENT_RUNTIME; // the default runtime is a model
    const { executor, runtime } = service();
    await expect(runtime.runFirstBatch(input)).resolves.toEqual({ result: orchestrated, refines: true });
    expect(executor.runDeterministic).toHaveBeenCalled();
    expect(executor.run).not.toHaveBeenCalled();
  });

  it("treats the remote worker as a model route", async () => {
    process.env.AGENT_RUNTIME = "local";
    const { remote, runtime } = service(true);
    await expect(runtime.runFirstBatch(input)).resolves.toMatchObject({ refines: true });
    expect(remote.run).not.toHaveBeenCalled();
  });

  it("runs the normal route, with nothing to refine, when no model is configured", async () => {
    process.env.AGENT_RUNTIME = "local";
    const { executor, runtime } = service();
    const outcome = await runtime.runFirstBatch(input);
    expect(outcome.refines).toBe(false);
    expect(executor.run).toHaveBeenCalled();
  });

  it("keeps the full run on the model route", async () => {
    delete process.env.AGENT_RUNTIME;
    const { executor, runtime } = service();
    await runtime.run(input);
    expect(executor.run).toHaveBeenCalled();
    expect(executor.runDeterministic).not.toHaveBeenCalled();
  });
});

describe("first batch helpers (#2749)", () => {
  const tracks = { status: "approved", tracks: ["a", "b", "c", "d"].map((trackId) => ({ trackId })) } as any;
  const picks = { status: "approved", picks: ["a", "b", "c"].map((trackId) => ({ trackId, licenseType: "personal", priceUsd: 0 })) } as any;

  it("reads and trims either result shape", () => {
    expect(runResultTrackIds(firstBatchOf(tracks, 3))).toEqual(["a", "b", "c"]);
    expect(runResultTrackIds(firstBatchOf(picks, 2))).toEqual(["a", "b"]);
    expect(runResultTrackIds({ status: "approved", trackId: "z" } as any)).toEqual(["z"]);
    expect(runResultTrackIds({ status: "rejected" } as any)).toEqual([]);
  });

  it("drops tracks the session already holds", () => {
    expect(runResultTrackIds(withoutRunTracks(tracks, ["b", "d"]))).toEqual(["a", "c"]);
    expect(runResultTrackIds(withoutRunTracks(picks, ["a"]))).toEqual(["b", "c"]);
    expect(runResultTrackIds(withoutRunTracks({ status: "approved", trackId: "a" } as any, ["a"]))).toEqual([]);
    expect(withoutRunTracks(tracks, [])).toBe(tracks);
  });

  it("settles a promise within the budget, or reports it still pending", async () => {
    await expect(settleWithin(Promise.resolve(1), 50)).resolves.toEqual({ kind: "done", value: 1 });
    const error = new Error("no");
    await expect(settleWithin(Promise.reject(error), 50)).resolves.toEqual({ kind: "failed", error });
    await expect(settleWithin(new Promise(() => undefined), 10)).resolves.toEqual({ kind: "pending" });
  });
});
