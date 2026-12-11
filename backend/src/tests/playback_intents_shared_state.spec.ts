import { PlaybackIntentsService } from "../modules/sessions/playback_intents.service";
import { inProcessReplicationGroup } from "../modules/shared/state_replication.service";

/**
 * #2952: two backend instances share open players, commands and capabilities,
 * so a request on either sees what the listener did on the other.
 */
function twoInstances() {
  const member = inProcessReplicationGroup();
  const eventBus = { publish: jest.fn() };
  const make = () => new PlaybackIntentsService(undefined, eventBus as any, member() as any);
  return { a: make(), b: make() };
}

describe("PlaybackIntentsService across instances (#2952)", () => {
  it("sees a player opened on the other instance, and confirms its command there", () => {
    const { a, b } = twoInstances();
    a.registerDevice("user-1", { deviceId: "web-1", label: "Chrome on laptop" });

    expect(b.capabilitiesForOwner("user-1").available).toBe(true);
    // Queue needs no confirmation, so the check of assistant plays is not involved.
    const queued = b.requestQueue("user-1", { trackIds: ["track-1"] });
    expect(queued).toMatchObject({ outcome: "queued", deviceId: "web-1" });

    const confirmed = a.confirmCommand("user-1", {
      commandId: queued.commandId!,
      deviceId: "web-1",
      outcome: "playing",
      currentTrackId: "track-1",
    });
    expect(confirmed).toMatchObject({ outcome: "playing" });
    expect(b.status("user-1", queued.commandId)).toMatchObject({ outcome: "playing", status: "playing" });
    expect(b.capabilitiesForOwner("user-1").activeDevices[0]).toMatchObject({ currentTrackId: "track-1", state: "playing" });
  });

  it("keeps another listener's state apart, and a closed player closes everywhere", () => {
    const { a, b } = twoInstances();
    a.registerDevice("user-1", { deviceId: "web-1" });
    expect(b.capabilitiesForOwner("user-2").available).toBe(false);
    expect(b.confirmCommand("user-2", { commandId: "missing", outcome: "playing" })).toMatchObject({ reason: "command_not_found" });

    b.registerDevice("user-1", { deviceId: "web-1", active: false });
    expect(a.capabilitiesForOwner("user-1").available).toBe(false);
  });

  it("works alone when there is nothing to share with", () => {
    const alone = new PlaybackIntentsService(undefined, { publish: jest.fn() } as any);
    alone.registerDevice("user-1", { deviceId: "web-1" });
    expect(alone.requestQueue("user-1", { trackIds: ["track-1"] }).outcome).toBe("queued");
  });
});
