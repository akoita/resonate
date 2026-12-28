import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentNextPickResponse, AgentSessionSteer, AgentSteerResponse } from "../../lib/api";
import type { DjSet } from "../../lib/agentDjSet";
import type { LocalTrack } from "../../lib/localLibrary";

const { FakeApiError } = vi.hoisted(() => ({
  FakeApiError: class FakeApiError extends Error {
    constructor(message: string, readonly status: number) {
      super(message);
    }
  },
}));

const track = (id: string): LocalTrack =>
  ({ id, catalogTrackId: id, title: `Title ${id}`, artist: `Artist ${id}`, remoteUrl: `https://cdn.test/${id}.mp3` }) as unknown as LocalTrack;

const player = {
  queue: [] as LocalTrack[],
  currentIndex: 0,
  nextTrack: vi.fn(),
  continueAfterEnd: vi.fn(() => null),
  removeFromQueue: vi.fn((index: number) => {
    player.queue = player.queue.filter((_, i) => i !== index);
  }),
  insertTracksAt: vi.fn((tracks: LocalTrack[], gap: number) => {
    player.queue = [...player.queue.slice(0, gap), ...tracks, ...player.queue.slice(gap)];
    return { queue: player.queue, added: tracks, skipped: [] };
  }),
  addTracksToQueue: vi.fn((tracks: LocalTrack[]) => {
    player.queue = [...player.queue, ...tracks];
    return { queue: player.queue, added: tracks, skipped: [] };
  }),
};
let currentSet: DjSet | null = null;
const getAgentNextPick = vi.fn<(...args: unknown[]) => Promise<AgentNextPickResponse>>(async () => ({ status: "no_tracks" }));
const recordAgentSignal = vi.fn<(...args: unknown[]) => Promise<{ status: string }>>(async () => ({ status: "recorded" }));
const steerAgentSession = vi.fn<(...args: unknown[]) => Promise<AgentSteerResponse>>(async () => ({ status: "not_understood" }));
const recordProductAnalytics = vi.fn<(...args: unknown[]) => Promise<null>>(async () => null);
const resolveDjQueue = vi.fn(async (ids: string[]) => ids.map(track));
const saveTracksMetadata = vi.fn(async (tracks: unknown[]) => tracks);

vi.mock("../../lib/playerContext", () => ({ usePlayer: () => player }));
vi.mock("../../lib/agentDjSet", () => ({
  getDjSet: () => currentSet,
  setDjSet: (set: DjSet | null) => {
    currentSet = set;
  },
  useDjSet: () => currentSet,
  replaceDjSetTracks: (remove: string[], add: string[], notes: DjSet["picks"] = {}) => {
    if (!currentSet) return;
    const kept = currentSet.trackIds.filter((id) => !remove.includes(id));
    currentSet = {
      ...currentSet,
      trackIds: [...kept, ...add.filter((id) => !kept.includes(id))],
      picks: { ...(currentSet.picks ?? {}), ...notes },
    };
  },
}));
vi.mock("../../lib/api", () => ({
  ApiRequestError: FakeApiError,
  getAgentNextPick: (...args: unknown[]) => getAgentNextPick(...args),
  recordAgentSignal: (...args: unknown[]) => recordAgentSignal(...args),
  steerAgentSession: (...args: unknown[]) => steerAgentSession(...args),
}));
vi.mock("../../lib/productAnalytics", () => ({
  recordProductAnalytics: (...args: unknown[]) => recordProductAnalytics(...args),
}));
vi.mock("../../lib/agentDjPlayback", () => ({
  resolveDjQueue: (ids: string[]) => resolveDjQueue(ids),
}));
vi.mock("../../lib/localLibrary", () => ({
  saveTracksMetadata: (tracks: unknown[]) => saveTracksMetadata(tracks),
}));
vi.mock("./AgentDjContinuation", () => ({
  pickNewIds: (ids: Array<string | null | undefined>, queue: readonly LocalTrack[]) => {
    const queued = new Set(queue.flatMap((entry) => [entry.id, entry.catalogTrackId ?? ""]));
    return Array.from(new Set(ids.filter((id): id is string => Boolean(id) && !queued.has(id as string))));
  },
}));

import { getDjRefillNotice, setDjRefillNotice } from "../../lib/agentDjRefill";
import { useDjUpNext } from "./useDjUpNext";

type Hook = ReturnType<typeof useDjUpNext>;
const buildPreferences = vi.fn(() => ({ genres: ["Soul"] }));
const onPicks = vi.fn();

const onSteerChange = vi.fn();

function mount(sessionId: string | null = "s-1", steer: AgentSessionSteer | null = null): Hook {
  const seen: Hook[] = [];
  function Host({ onHook }: { onHook: (hook: Hook) => void }) {
    onHook(useDjUpNext({ token: "tok", sessionId, buildPreferences, surface: "home", intent: "Focus", intentName: "Neural Flow", onPicks, steer, onSteerChange }));
    return null;
  }
  renderToStaticMarkup(<Host onHook={(hook) => seen.push(hook)} />);
  return seen[0];
}

function setUp() {
  player.queue = ["played", "now", "n1", "n2", "n3"].map(track);
  player.currentIndex = 1;
  currentSet = {
    sessionId: "s-1",
    preferences: { genres: ["Soul"] },
    trackIds: ["played", "now", "n1", "n2", "n3"],
    picks: { n1: { reason: "Selected vibe match", source: "rules" } },
  };
}

function okPick(ids: string[], extra: Partial<AgentNextPickResponse> = {}): AgentNextPickResponse {
  return {
    status: "ok",
    track: { id: ids[0], title: ids[0], artistId: "a" },
    explanation: ["Sounds close to your taste"],
    tracks: ids.slice(1).map((trackId) => ({ trackId, licenseType: "personal" as const, priceUsd: 0, explanation: ["Nearby vibe match"] })),
    curatedBy: "llm",
    ...extra,
  };
}

const nextPickEvents = () =>
  recordProductAnalytics.mock.calls.filter((call) => call[1] === "agent.next_pick_requested");

const queueIds = () => player.queue.map((entry) => entry.id);

describe("useDjUpNext (#2243)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAgentNextPick.mockResolvedValue({ status: "no_tracks" });
    resolveDjQueue.mockImplementation(async (ids: string[]) => ids.map(track));
    setUp();
  });

  it("exposes the playing DJ track and the next picks with their reasons", () => {
    const hook = mount();
    expect(hook.view.now?.id).toBe("now");
    expect(hook.view.upNext.map((entry) => [entry.id, entry.reason])).toEqual([
      ["n1", "Matches the vibes you chose"],
      ["n2", null],
      ["n3", null],
    ]);
  });

  it("has nothing to show without an open session", () => {
    expect(mount(null).view).toEqual({ now: null, upNext: [] });
  });

  it("Skip plays the next track through the player and reports ids only", async () => {
    await mount().skip();
    expect(player.nextTrack).toHaveBeenCalledTimes(1);
    expect(recordProductAnalytics).toHaveBeenCalledWith("tok", "agent.up_next_action", {
      source: "agent_up_next_card",
      subjectType: "agent_session",
      subjectId: "s-1",
      payload: { surface: "home", action: "skip", trackId: "now", intent: "Focus" },
    });
    expect(getAgentNextPick).not.toHaveBeenCalled();
    expect(nextPickEvents()).toHaveLength(0);
  });

  it("Not this writes the existing skip signal, and puts one new track in the rejected one's place", async () => {
    getAgentNextPick.mockResolvedValueOnce(
      okPick(["r1", "r2"], { runtimeStatus: "approved", score: 42, rankerVariant: "v2", experimentKey: "exp-1" }),
    );
    const hook = mount();
    await hook.notThis(hook.view.upNext[1]);

    expect(recordAgentSignal).toHaveBeenCalledWith("tok", {
      trackId: "n2",
      action: "skip",
      sessionId: "s-1",
      metadata: { source: "ai_dj_up_next", agentSessionId: "s-1" },
    });
    expect(queueIds()).not.toContain("n2");
    expect(currentSet?.trackIds).not.toContain("n2");
    // One pick, with the DJ's filters and no seed.
    expect(getAgentNextPick).toHaveBeenCalledWith("tok", { sessionId: "s-1", preferences: { genres: ["Soul"] }, count: 1 });
    // A server that still answers with a full batch does not flood the queue.
    expect(queueIds()).toEqual(["played", "now", "n1", "r1", "n3"]);
    expect(currentSet?.trackIds).toContain("r1");
    expect(currentSet?.trackIds).not.toContain("r2");
    expect(currentSet?.picks?.r1).toEqual({ reason: "Sounds close to your taste", source: "ai" });
    expect(onPicks).toHaveBeenCalledTimes(1);
    expect(recordProductAnalytics).toHaveBeenCalledWith(
      "tok",
      "agent.up_next_action",
      expect.objectContaining({ payload: expect.objectContaining({ action: "not_this", trackId: "n2" }) }),
    );
    // The DJ added picks from a next-pick response: the DJ-impression event is
    // sent with the shape the retired Next AI Pick button used (#2242 metrics).
    expect(recordProductAnalytics).toHaveBeenCalledWith("tok", "agent.next_pick_requested", {
      source: "agent_next_pick_card",
      subjectType: "agent_session",
      subjectId: "s-1",
      payload: {
        surface: "home",
        intent: "Focus",
        intentName: "Neural Flow",
        status: "ok",
        trackId: "r1",
        runtimeStatus: "approved",
        score: 42,
        rankerVariant: "v2",
        experimentKey: "exp-1",
      },
    });
    expect(nextPickEvents()).toHaveLength(1);
    // Playing is not saving: the replacement stays out of the library.
    expect(saveTracksMetadata).not.toHaveBeenCalled();
  });

  it("Not this reports a swap, so the match line keeps describing the batch", async () => {
    getAgentNextPick.mockResolvedValueOnce(okPick(["r1"]));
    const hook = mount();
    await hook.notThis(hook.view.upNext[0]);
    expect(onPicks).toHaveBeenLastCalledWith(expect.objectContaining({ status: "ok" }), { swap: true });
    await hook.moreLikeThis(hook.view.upNext[1]);
    expect(onPicks).toHaveBeenLastCalledWith(expect.anything(), { swap: false });
  });

  it("new picks clear an earlier refill notice", async () => {
    setDjRefillNotice({ sessionId: "s-1", message: "Trying again" });
    getAgentNextPick.mockResolvedValueOnce(okPick(["r1"]));
    const hook = mount();
    await hook.notThis(hook.view.upNext[0]);
    expect(getDjRefillNotice()).toBeNull();
  });

  it("Not this keeps the queue the same length, tap after tap", async () => {
    for (const [index, id] of ["r1", "r2", "r3"].entries()) {
      getAgentNextPick.mockResolvedValueOnce(okPick([id, `extra-${index}`]));
      const hook = mount();
      await hook.notThis(hook.view.upNext[0]);
    }
    expect(queueIds()).toEqual(["played", "now", "r3", "n2", "n3"]);
  });

  it("Not this on the last track adds the replacement at the end", async () => {
    getAgentNextPick.mockResolvedValueOnce(okPick(["r1"]));
    const hook = mount();
    await hook.notThis(hook.view.upNext[2]);
    expect(queueIds()).toEqual(["played", "now", "n1", "n2", "r1"]);
  });

  it("Not this never queues the rejected track again, even if the DJ returns it", async () => {
    getAgentNextPick.mockResolvedValueOnce(okPick(["n2", "r1"]));
    const hook = mount();
    await hook.notThis(hook.view.upNext[1]);
    expect(queueIds()).not.toContain("n2");
    expect(queueIds()).toContain("r1");
  });

  it("Not this on the playing track moves past it with the player", async () => {
    getAgentNextPick.mockResolvedValueOnce(okPick(["r1"]));
    const hook = mount();
    await hook.notThis(hook.view.now!);
    expect(recordAgentSignal).toHaveBeenCalledWith("tok", expect.objectContaining({ trackId: "now", action: "skip" }));
    expect(player.nextTrack).toHaveBeenCalledTimes(1);
    expect(player.removeFromQueue).not.toHaveBeenCalled();
    expect(queueIds()).toContain("r1");
  });

  it("More like this sends the track as the seed and swaps the other upcoming picks for its neighbours", async () => {
    getAgentNextPick.mockResolvedValueOnce(okPick(["m1", "m2"], { curatedBy: "rules" }));
    const hook = mount();
    await hook.moreLikeThis(hook.view.upNext[0]);

    expect(getAgentNextPick).toHaveBeenCalledWith("tok", {
      sessionId: "s-1",
      preferences: { genres: ["Soul"], seedTrackId: "n1" },
    });
    // The seed stays; the other upcoming DJ picks make room for its neighbours.
    expect(queueIds()).toEqual(["played", "now", "n1", "m1", "m2"]);
    // The seed is never stored with the set's preferences.
    expect(currentSet?.preferences).toEqual({ genres: ["Soul"] });
    expect(currentSet?.picks?.m1).toEqual({ reason: "Sounds close to your taste", source: "rules" });
    expect(recordAgentSignal).not.toHaveBeenCalled();
    expect(recordProductAnalytics).toHaveBeenCalledWith(
      "tok",
      "agent.up_next_action",
      expect.objectContaining({ payload: expect.objectContaining({ action: "more_like_this", trackId: "n1", added: 2 }) }),
    );
    expect(nextPickEvents()).toHaveLength(1);
    expect(nextPickEvents()[0][2]).toMatchObject({ payload: { status: "ok", trackId: "m1" } });
  });

  it("More like this leaves the queue alone and says so when nothing closer is found", async () => {
    const hook = mount();
    await hook.moreLikeThis(hook.view.upNext[0]);
    expect(queueIds()).toEqual(["played", "now", "n1", "n2", "n3"]);
    expect(player.removeFromQueue).not.toHaveBeenCalled();
    // Nothing was added to the queue, so no DJ pick is counted.
    expect(nextPickEvents()).toHaveLength(0);
  });

  it("keeps the queue playing on a rate limit", async () => {
    getAgentNextPick.mockRejectedValueOnce(new FakeApiError("too quick", 429));
    const hook = mount();
    await hook.moreLikeThis(hook.view.upNext[0]);
    expect(queueIds()).toEqual(["played", "now", "n1", "n2", "n3"]);
    expect(player.nextTrack).not.toHaveBeenCalled();
  });

  it("ignores a second action while one is in flight", async () => {
    let release: (value: AgentNextPickResponse) => void = () => undefined;
    getAgentNextPick.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const hook = mount();
    const first = hook.moreLikeThis(hook.view.upNext[0]);
    await hook.moreLikeThis(hook.view.upNext[1]);
    expect(getAgentNextPick).toHaveBeenCalledTimes(1);
    release({ status: "no_tracks" });
    await first;
  });

  describe("Steer the DJ (#2772)", () => {
    const SENTENCE = "a bit slower, no more drill";
    const slower: AgentSessionSteer = { kinds: ["tempo_down", "drop_genre"], tempoBpm: { min: null, max: 118 }, excludeGenres: ["drill"] };

    it("swaps the upcoming picks for ones that follow the steer, and keeps the steer for later picks", async () => {
      steerAgentSession.mockResolvedValue({ status: "ok", steer: slower, label: "Slower, no drill", kinds: ["tempo_down", "drop_genre"], notes: [] });
      getAgentNextPick.mockResolvedValue(okPick(["s1", "s2", "n3"]));
      await mount().steerWith(SENTENCE);

      expect(steerAgentSession).toHaveBeenCalledWith("tok", { sessionId: "s-1", text: SENTENCE, currentTrackId: "now", steer: null });
      expect(getAgentNextPick).toHaveBeenCalledWith("tok", { sessionId: "s-1", preferences: { genres: ["Soul"], steer: slower } });
      expect(queueIds()).toEqual(["played", "now", "s1", "s2"]);
      expect(onSteerChange).toHaveBeenCalledWith(slower);
      expect(currentSet?.preferences.steer).toEqual(slower);
      // The steer event carries kinds and counts, never the sentence.
      const steerEvents = recordProductAnalytics.mock.calls.filter(
        (call) => call[1] === "agent.up_next_action" && (call[2] as { payload: { action: string } }).payload.action === "steer",
      );
      expect(steerEvents).toHaveLength(1);
      expect(steerEvents[0][2]).toMatchObject({ payload: { steerKinds: ["tempo_down", "drop_genre"], steerStatus: "ok", added: 2 } });
      expect(JSON.stringify(recordProductAnalytics.mock.calls)).not.toContain("slower,");
      expect(JSON.stringify(recordProductAnalytics.mock.calls)).not.toContain("no more drill");
    });

    it("undo restores the previous Up next and the previous steer", async () => {
      steerAgentSession.mockResolvedValue({ status: "ok", steer: slower, label: "Slower, no drill", notes: [] });
      getAgentNextPick.mockResolvedValue(okPick(["s1", "s2"]));
      const hook = mount();
      await hook.steerWith(SENTENCE);
      expect(queueIds()).toEqual(["played", "now", "s1", "s2"]);

      hook.undoSteer();
      expect(queueIds()).toEqual(["played", "now", "n1", "n2", "n3"]);
      expect(currentSet?.trackIds).toEqual(expect.arrayContaining(["n1", "n2", "n3"]));
      expect(currentSet?.trackIds).not.toContain("s1");
      expect(onSteerChange).toHaveBeenLastCalledWith(null);
      expect(currentSet?.preferences.steer).toBeUndefined();
    });

    it("undo keeps a steer pick that already started in the set, so the DJ refills after it", async () => {
      steerAgentSession.mockResolvedValue({ status: "ok", steer: slower, label: "Slower, no drill", notes: [] });
      getAgentNextPick.mockResolvedValue(okPick(["s1", "s2"]));
      const hook = mount();
      await hook.steerWith(SENTENCE);
      player.currentIndex = queueIds().indexOf("s1");

      hook.undoSteer();
      expect(queueIds()).not.toContain("s2");
      expect(currentSet?.trackIds).toContain("s1");
      expect(currentSet?.trackIds).not.toContain("s2");
    });

    it("keeps Up next as it was when nothing fits or nothing was understood", async () => {
      steerAgentSession.mockResolvedValue({ status: "not_understood", steer: null, notes: [] });
      await mount().steerWith("purple elephants");
      expect(getAgentNextPick).not.toHaveBeenCalled();

      steerAgentSession.mockResolvedValue({ status: "ok", steer: slower, label: "Slower, no drill", notes: [] });
      getAgentNextPick.mockResolvedValue({ status: "no_tracks" });
      await mount().steerWith(SENTENCE);
      expect(queueIds()).toEqual(["played", "now", "n1", "n2", "n3"]);
      expect(onSteerChange).not.toHaveBeenCalled();
    });

    it("takes a dropped artist's upcoming picks out even when nothing new can be added", async () => {
      const noFab: AgentSessionSteer = { kinds: ["drop_artist"], excludeArtistKeys: ["fab"], excludeArtistNames: ["Fabolous"] };
      player.queue = player.queue.map((entry) => (entry.id === "n1" || entry.id === "n3" ? { ...entry, artist: "fabolous " } : entry));
      steerAgentSession.mockResolvedValue({ status: "ok", steer: noFab, label: "No Fabolous", notes: [] });
      // The catalog has nothing new: the server answers with picks already queued.
      getAgentNextPick.mockResolvedValue(okPick(["n2"]));
      const hook = mount();
      await hook.steerWith("no more Fabolous");
      expect(queueIds()).toEqual(["played", "now", "n2"]);
      expect(currentSet?.trackIds).toEqual(["played", "now", "n2"]);
      expect(onSteerChange).toHaveBeenCalledWith(noFab);
      hook.undoSteer();
      expect(queueIds().sort()).toEqual(["n1", "n2", "n3", "now", "played"]);
    });

    it("sends the steer in force with a new sentence, and removing the chip drops it", async () => {
      steerAgentSession.mockResolvedValue({ status: "not_applied", steer: slower, notes: ["I couldn't find it."] });
      const hook = mount("s-1", slower);
      expect(hook.steer.label).toBe("Slower, no drill");
      await hook.steerWith("no more nobody");
      expect(steerAgentSession).toHaveBeenCalledWith("tok", expect.objectContaining({ steer: slower }));

      currentSet = { ...currentSet!, preferences: { genres: ["Soul"], steer: slower } };
      hook.clearSteer();
      expect(onSteerChange).toHaveBeenCalledWith(null);
      expect(currentSet?.preferences).toEqual({ genres: ["Soul"] });
    });
  });
});
