import { describe, expect, it, vi } from "vitest";
import type { PlaybackIntentCommand, Track } from "../../lib/api";
import {
  applyCommandLoop,
  describePendingPlay,
  playbackDeviceLabel,
  mapCatalogTrackToLocalTrack,
  selectPendingPlaybackCommand,
} from "./PlaybackIntentBridge";
import { testTranslator } from "../../i18n/testTranslator";

const baseCommand: PlaybackIntentCommand = {
  commandId: "cmd-1",
  ownerUserId: "user-1",
  action: "play",
  status: "pending_confirmation",
  outcome: "confirmation_required",
  trackIds: ["track-1"],
  capabilityId: "cap-1",
  requiresConfirmation: true,
  initiator: "external_agent",
  agentOriginated: true,
  createdAt: "2026-05-31T00:00:00.000Z",
  updatedAt: "2026-05-31T00:00:00.000Z",
};

const catalogTrack: Track = {
  id: "track-1",
  releaseId: "release-1",
  title: "Signal Bloom",
  position: 1,
  explicit: false,
  artist: "Ada Mix",
  createdAt: "2026-05-31T00:00:00.000Z",
  stems: [
    {
      id: "stem-original",
      trackId: "track-1",
      type: "ORIGINAL",
      uri: "https://storage.example/original.wav",
      isEncrypted: false,
      encryptionMetadata: null,
    },
    {
      id: "stem-vocals",
      trackId: "track-1",
      type: "Vocals",
      uri: "gs://private/vocals.wav",
      isEncrypted: true,
      encryptionMetadata: "secret-envelope",
    },
  ],
  release: {
    id: "release-1",
    artistId: "artist-1",
    title: "Signals",
    status: "published",
    type: "SINGLE",
    primaryArtist: "Ada Mix",
    genre: "Electronic",
    explicit: false,
    createdAt: "2026-05-31T00:00:00.000Z",
    artworkMimeType: "image/jpeg",
    artist: {
      id: "artist-1",
      displayName: "Ada Mix",
      userId: "artist-user-1",
    },
  },
};

describe("PlaybackIntentBridge helpers", () => {
  it("selects unconfirmed playback commands that need listener confirmation", () => {
    const processed = new Set<string>();

    expect(
      selectPendingPlaybackCommand(
        {
          ownerUserId: "user-1",
          commands: [
            { ...baseCommand, commandId: "old", confirmedAt: "2026-05-31T00:01:00.000Z" },
            baseCommand,
          ],
        },
        processed,
      )?.commandId,
    ).toBe("cmd-1");
  });

  it("ignores commands that were already processed locally", () => {
    const processed = new Set<string>(["cmd-1"]);

    expect(
      selectPendingPlaybackCommand({ ownerUserId: "user-1", commands: [baseCommand] }, processed),
    ).toBeNull();
  });

  it("keeps the AI declaration the player labels the track from (#3030)", () => {
    const aiDisclosure = { level: "none" } as NonNullable<typeof catalogTrack.aiDisclosure>;
    expect(mapCatalogTrackToLocalTrack({ ...catalogTrack, aiDisclosure }).aiDisclosure).toEqual(aiDisclosure);
  });

  it("maps catalog tracks into browser-playable player tracks", () => {
    const track = mapCatalogTrackToLocalTrack(catalogTrack);

    expect(track).toMatchObject({
      id: "track-1",
      title: "Signal Bloom",
      artist: "Ada Mix",
      album: "Signals",
      source: "remote",
      catalogTrackId: "track-1",
      // No artist credit: no profile link, never the uploading account's.
      artistId: null,
      releaseId: "release-1",
      remoteUrl: "http://localhost:3000/catalog/releases/release-1/tracks/track-1/stream",
      remoteArtworkUrl: "http://localhost:3000/catalog/releases/release-1/artwork",
    });
    expect(track.stems?.find((stem) => stem.type === "Vocals")).toMatchObject({
      uri: "http://localhost:3000/catalog/stems/stem-vocals/preview",
      isEncrypted: false,
      encryptionMetadata: null,
    });
  });
});

describe("credited artist in the play prompt", () => {
  it("names the credited artist, not the account that uploaded the release", () => {
    const track = mapCatalogTrackToLocalTrack({
      ...catalogTrack,
      artist: null,
      release: {
        ...catalogTrack.release!,
        primaryArtist: "Booba",
        artist: { id: "uploader-1", displayName: "Bouba", userId: "manager-user" },
        artistCredits: [
          { id: "c1", releaseId: "release-1", artistId: "booba-1", role: "main", displayName: "Booba", identityStatus: "selected", sortOrder: 0 },
        ],
      },
    } as typeof catalogTrack);

    expect(track.artist).toBe("Booba");
    expect(track.albumArtist).toBe("Booba");
    expect(track.artistId).toBe("booba-1");
  });
});

describe("describePendingPlay", () => {
  const t = testTranslator("AssistantPlayback");

  it("names the assistant and the track the listener is asked to confirm", () => {
    expect(
      describePendingPlay({ ...baseCommand, requesterName: "Claude" }, [{ title: "Lunatic", artist: "Bouba" }], t),
    ).toEqual({
      title: "Play this track?",
      message: 'Claude wants to play "Lunatic" by Bouba on this browser. Nothing plays unless you choose Play.',
    });
  });

  it("counts the rest of a release", () => {
    const prompt = describePendingPlay(
      { ...baseCommand, requesterName: "ChatGPT", trackIds: ["a", "b", "c"] },
      [{ title: "One", artist: "Ada Mix" }, { title: "Two", artist: "Ada Mix" }, { title: "Three", artist: "Ada Mix" }],
      t,
    );
    expect(prompt.title).toBe("Play 3 tracks?");
    expect(prompt.message).toContain('ChatGPT wants to play "One" by Ada Mix and 2 more');
  });

  it("falls back when the assistant has no name or the tracks did not load", () => {
    expect(describePendingPlay(baseCommand, [], t).message).toBe(
      "An assistant you connected wants to play a track on this browser. Nothing plays unless you choose Play.",
    );
  });
});

describe("playbackDeviceLabel", () => {
  it("names the browser and the kind of device", () => {
    expect(playbackDeviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")).toBe("Chrome on Windows");
    expect(playbackDeviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")).toBe("Safari on iPhone");
    expect(playbackDeviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0")).toBe("Edge on Mac");
    expect(playbackDeviceLabel("")).toBe("Browser");
  });
});

describe("applyCommandLoop", () => {
  const player = () => ({ setRepeatMode: vi.fn(), setSegmentLoop: vi.fn() });

  it("switches repeat on and loops part of the single track once its length is known", () => {
    const p = player();
    p.setSegmentLoop.mockReturnValueOnce(false).mockReturnValueOnce(true);
    const retries: Array<() => void> = [];
    applyCommandLoop({ repeat: "one", loopStartMs: 65_000, loopEndMs: 90_000, trackIds: ["t1"] }, p, (fn) => retries.push(fn));
    expect(p.setRepeatMode).toHaveBeenCalledWith("one");
    expect(p.setSegmentLoop).toHaveBeenCalledWith(65, 90);
    retries.shift()?.();
    expect(p.setSegmentLoop).toHaveBeenCalledTimes(2);
    expect(retries).toHaveLength(0);
  });

  it("gives up after a few tries and ignores a loop over several tracks", () => {
    const p = player();
    p.setSegmentLoop.mockReturnValue(false);
    const retries: Array<() => void> = [];
    applyCommandLoop({ loopStartMs: 0, loopEndMs: 1000, trackIds: ["t1"] }, p, (fn) => retries.push(fn));
    while (retries.length) retries.shift()?.();
    expect(p.setSegmentLoop).toHaveBeenCalledTimes(10);
    expect(p.setRepeatMode).not.toHaveBeenCalled();

    const q = player();
    applyCommandLoop({ repeat: "all", loopStartMs: 0, loopEndMs: 1000, trackIds: ["t1", "t2"] }, q);
    expect(q.setRepeatMode).toHaveBeenCalledWith("all");
    expect(q.setSegmentLoop).not.toHaveBeenCalled();
  });
});
