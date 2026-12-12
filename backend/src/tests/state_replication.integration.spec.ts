import { StateReplicationService } from "../modules/shared/state_replication.service";

/** #2952: two backend instances share short-lived state over Redis. */
describe("StateReplicationService (integration, Redis)", () => {
  const instances: StateReplicationService[] = [];
  const before = process.env.STATE_REPLICATION_IN_TESTS;
  beforeAll(() => {
    process.env.STATE_REPLICATION_IN_TESTS = "true";
  });
  afterAll(async () => {
    if (before === undefined) delete process.env.STATE_REPLICATION_IN_TESTS;
    else process.env.STATE_REPLICATION_IN_TESTS = before;
    await Promise.all(instances.map((instance) => instance.onModuleDestroy()));
  });

  async function waitFor(check: () => boolean, ms = 5000) {
    const until = Date.now() + ms;
    while (!check()) {
      if (Date.now() > until) throw new Error("timed out waiting for the replicated message");
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }

  it("is off in other test suites, so parallel suites never share players", async () => {
    process.env.STATE_REPLICATION_IN_TESTS = "false";
    try {
      expect(await new StateReplicationService().whenReady()).toBe(false);
    } finally {
      process.env.STATE_REPLICATION_IN_TESTS = "true";
    }
  });

  it("delivers a change to the other instance, never back to the one that made it", async () => {
    const a = new StateReplicationService();
    const b = new StateReplicationService();
    instances.push(a, b);
    const channel = `test-${Date.now()}`;
    const seenByA: unknown[] = [];
    const seenByB: unknown[] = [];
    a.subscribe(channel, (message) => seenByA.push(message));
    b.subscribe(channel, (message) => seenByB.push(message));
    // Both connected and listening before publishing.
    expect(await a.whenReady()).toBe(true);
    expect(await b.whenReady()).toBe(true);

    a.publish(channel, { kind: "device", device: { deviceId: "web-1" } });
    await waitFor(() => seenByB.length === 1);
    expect(seenByB[0]).toEqual({ kind: "device", device: { deviceId: "web-1" } });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(seenByA).toEqual([]);
  });
});
