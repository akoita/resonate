import { orderSet, type SetOrderFacts, tieBreakRank } from "../modules/agents/agent_set_order";

type Track = SetOrderFacts & { id: string };
const track = (id: string, artistKey: string, extra: Partial<Track> = {}): Track => ({ id, artistKey, ...extra });
const order = (tracks: Track[], flow = false) => orderSet(tracks, (entry) => entry, { flow }).map((entry) => entry.id);
const artistRuns = (tracks: Track[], ids: string[]) => {
  const artistOf = new Map(tracks.map((entry) => [entry.id, entry.artistKey]));
  return ids.filter((id, index) => index > 0 && artistOf.get(id) === artistOf.get(ids[index - 1])).length;
};

describe("orderSet", () => {
  it("spaces an artist's tracks, keeping the first track and the rest of the rank order", () => {
    expect(order([track("a1", "a"), track("a2", "a"), track("b1", "b"), track("c1", "c")])).toEqual(["a1", "b1", "a2", "c1"]);
  });

  it("never leaves the same artist back to back when the batch allows spacing", () => {
    // The repeated artist sits at the end, where a simple swap would run out of room.
    const tracks = [track("a", "a"), track("b", "b"), track("c", "c"), track("x1", "x"), track("x2", "x"), track("x3", "x")];
    for (const flow of [false, true]) {
      const ids = order(tracks, flow);
      expect(artistRuns(tracks, ids)).toBe(0);
      expect([...ids].sort()).toEqual(tracks.map((entry) => entry.id).sort());
    }
  });

  it("keeps every track when one artist fills the batch", () => {
    expect(order([track("a1", "a"), track("a2", "a"), track("a3", "a")])).toEqual(["a1", "a2", "a3"]);
  });

  it("takes the smoothest step in energy and measured tempo among the next few", () => {
    const tracks = [
      track("calm", "a", { energyBand: "low", tempoBpm: 80 }),
      track("loud", "b", { energyBand: "high", tempoBpm: 160 }),
      track("middle", "c", { energyBand: "medium", tempoBpm: 100 }),
      track("soft", "d", { energyBand: "low", tempoBpm: 84 }),
    ];
    expect(order(tracks, true)).toEqual(["calm", "soft", "middle", "loud"]);
    expect(order(tracks, false)).toEqual(["calm", "loud", "middle", "soft"]);
  });

  it("keeps marked off-request tracks after the matches", () => {
    const tracks = [
      track("a1", "a", { group: 0 }),
      track("a2", "a", { group: 0 }),
      track("off", "b", { group: 2 }),
    ];
    expect(order(tracks, true)).toEqual(["a1", "a2", "off"]);
  });
});

describe("tieBreakRank", () => {
  it("is stable for one session and different between sessions", () => {
    const ids = Array.from({ length: 12 }, (_, index) => `track-${index}`);
    const sorted = (seed: string) => [...ids].sort((a, b) => tieBreakRank(seed, a) - tieBreakRank(seed, b));
    expect(sorted("session-1")).toEqual(sorted("session-1"));
    expect(sorted("session-1")).not.toEqual(sorted("session-2"));
    expect(sorted("session-1")).not.toEqual(ids);
  });
});
