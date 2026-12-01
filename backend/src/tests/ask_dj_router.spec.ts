import { AskDjRouter, askDjGuardLimits, askDjRouterStrategy, type AskDjModelClient } from "../modules/agents/ask_dj_router";
import { ModelCallGuard } from "../modules/agents/agent_session_parser_guard";
import type { AskDjRoute } from "../modules/agents/ask_dj";

const UNCLEAR = "purple elephants dancing";
const LIVE = { sessionLive: true, hasCurrentTrack: true };

function client(reply: string | (() => Promise<string>)) {
  const route = jest.fn(typeof reply === "string" ? async () => reply : reply);
  return { client: { route } as AskDjModelClient, route };
}

function router(env: Record<string, string>, fake: AskDjModelClient, limits = { userDaily: 5, userBurst: 5, globalDaily: 100 }) {
  const warn = jest.fn();
  const instance = new AskDjRouter({
    env: { GOOGLE_AI_API_KEY: "test-key", ...env },
    createClient: () => fake,
    guard: new ModelCallGuard<AskDjRoute>(limits),
    logger: { warn },
  });
  return { instance, warn };
}

describe("AskDjRouter (#2773)", () => {
  it("is off by default: rules only, no model call", async () => {
    expect(askDjRouterStrategy({})).toBe("rules");
    const fake = client(JSON.stringify({ intent: "ask", topics: ["who"] }));
    const { instance } = router({}, fake.client);
    await expect(instance.route(UNCLEAR, LIVE, "u1")).resolves.toEqual({ intent: "unclear", topics: [], routedBy: "rules", routeOutcome: "off" });
    expect(fake.route).not.toHaveBeenCalled();
  });

  it("never calls the model for a sentence the rules route", async () => {
    const fake = client(JSON.stringify({ intent: "playlist", topics: [] }));
    const { instance } = router({ AGENT_ASK_DJ_ROUTER_STRATEGY: "model" }, fake.client);
    await expect(instance.route("who is this?", LIVE, "u1")).resolves.toMatchObject({ intent: "ask", routedBy: "rules", routeOutcome: "rules" });
    expect(fake.route).not.toHaveBeenCalled();
  });

  it("routes what the rules leave unclear, validated, and caches the route", async () => {
    const fake = client(JSON.stringify({ intent: "ask", topics: ["who", "gossip"] }));
    const { instance } = router({ AGENT_ASK_DJ_ROUTER_STRATEGY: "model" }, fake.client);
    await expect(instance.route(UNCLEAR, LIVE, "u1")).resolves.toEqual({ intent: "ask", topics: ["who"], routedBy: "model", routeOutcome: "model" });
    await expect(instance.route(`  ${UNCLEAR.toUpperCase()} `, LIVE, "u2")).resolves.toMatchObject({ intent: "ask", routeOutcome: "cache" });
    expect(fake.route).toHaveBeenCalledTimes(1);
  });

  it("turns a model steer into a start when no session is live", async () => {
    const fake = client(JSON.stringify({ intent: "steer", topics: [] }));
    const { instance } = router({ AGENT_ASK_DJ_ROUTER_STRATEGY: "model" }, fake.client);
    await expect(instance.route(UNCLEAR, { sessionLive: false, hasCurrentTrack: false }, "u1")).resolves.toMatchObject({
      intent: "start",
    });
  });

  it.each([
    ["invalid output", client("not json").client, "invalid_output"],
    ["unknown intent", client(JSON.stringify({ intent: "buy_now", topics: [] })).client, "invalid_output"],
    ["provider error", client(async () => { throw new Error(`boom ${UNCLEAR}`); }).client, "provider_error"],
  ])("falls back to the rules on %s, logging a reason code only", async (_name, fake, reason) => {
    const { instance, warn } = router({ AGENT_ASK_DJ_ROUTER_STRATEGY: "model" }, fake);
    await expect(instance.route(UNCLEAR, LIVE, "u1")).resolves.toEqual({
      intent: "unclear",
      topics: [],
      routedBy: "rules",
      routeOutcome: "fallback",
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(reason));
    expect(JSON.stringify(warn.mock.calls)).not.toContain("purple");
  });

  it("falls back to the rules when the model is slow", async () => {
    // A provider that only answers when the router gives up on it.
    const slow: AskDjModelClient = {
      route: ({ signal }) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    };
    const { instance, warn } = router({ AGENT_ASK_DJ_ROUTER_STRATEGY: "model", AGENT_ASK_DJ_ROUTER_TIMEOUT_MS: "500" }, slow);
    await expect(instance.route(UNCLEAR, LIVE, "u1")).resolves.toMatchObject({ routedBy: "rules", routeOutcome: "fallback" });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("timeout"));
  });

  it("stops calling the model at the listener's daily limit", async () => {
    const fake = client(JSON.stringify({ intent: "start", topics: [] }));
    const { instance } = router({ AGENT_ASK_DJ_ROUTER_STRATEGY: "model" }, fake.client, { userDaily: 2, userBurst: 10, globalDaily: 100 });
    for (const n of [1, 2]) {
      await expect(instance.route(`${UNCLEAR} ${n}`, LIVE, "u1")).resolves.toMatchObject({ routedBy: "model" });
    }
    await expect(instance.route(`${UNCLEAR} 3`, LIVE, "u1")).resolves.toMatchObject({ intent: "unclear", routedBy: "rules", routeOutcome: "limit" });
    // Another listener still has budget.
    await expect(instance.route(`${UNCLEAR} 4`, LIVE, "u2")).resolves.toMatchObject({ routedBy: "model" });
    expect(fake.route).toHaveBeenCalledTimes(3);
  });

  it("reads its limits from the environment", () => {
    expect(askDjGuardLimits({ AGENT_ASK_DJ_USER_DAILY_LIMIT: "0" }).userDaily).toBe(0);
    expect(askDjGuardLimits({}).userDaily).toBe(40);
  });

  it("does nothing with no API key", async () => {
    const fake = client(JSON.stringify({ intent: "start", topics: [] }));
    const instance = new AskDjRouter({
      env: { AGENT_ASK_DJ_ROUTER_STRATEGY: "model" },
      createClient: () => fake.client,
      logger: { warn: jest.fn() },
    });
    await expect(instance.route(UNCLEAR, LIVE, "u1")).resolves.toMatchObject({ routedBy: "rules", routeOutcome: "off" });
    expect(fake.route).not.toHaveBeenCalled();
  });
});
