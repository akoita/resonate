import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  stores: {} as Record<string, Map<string, unknown>>,
  writes: [] as string[],
  full: false,
}));

vi.mock("localforage", () => ({
  default: {
    INDEXEDDB: "asyncStorage",
    createInstance: ({ storeName }: { storeName: string }) => {
      const data = (mocks.stores[storeName] = new Map<string, unknown>());
      return {
        getItem: async (key: string) => data.get(key) ?? null,
        setItem: async (key: string, value: unknown) => {
          if (mocks.full && storeName === "drafts") throw new DOMException("full", "QuotaExceededError");
          mocks.writes.push(storeName);
          data.set(key, value);
        },
        removeItem: async (key: string) => void data.delete(key),
        keys: async () => [...data.keys()],
        iterate: async (each: (value: unknown) => void) => data.forEach((value) => each(value)),
      };
    },
  },
}));

import { emptyReleaseDraft, type UploadTrack } from "./releaseUpload";
import {
  deleteUploadDraft,
  listUploadDrafts,
  markDraftPublishing,
  onUploadDraftsChanged,
  openUploadDraft,
  saveUploadDraft,
  type UploadDraftContent,
} from "./uploadDrafts";
import { EMPTY_UPLOAD_RIGHTS_EVIDENCE } from "./uploadRightsEvidence";

const cover = () => new Blob(["cover"], { type: "image/png" });
const song = (id: string, artworkBlob?: Blob): UploadTrack => ({
  id,
  name: `${id}.mp3`,
  status: "ready",
  file: new File([`audio ${id}`], `${id}.mp3`, { type: "audio/mpeg" }),
  artworkBlob,
  metadata: { title: id, artist: "", isrc: "", explicit: false, featuredArtists: "", aiDisclosure: { level: "none", facets: [] } },
});
const content = (tracks: UploadTrack[], title = "Night Tides", artworkBlob?: Blob): UploadDraftContent => ({
  release: { ...emptyReleaseDraft("Aya Lune"), releaseTitle: title, artworkBlob },
  typeChosen: true,
  primaryArtist: null,
  evidence: EMPTY_UPLOAD_RIGHTS_EVIDENCE,
  tracks,
});
const files = () => [...mocks.stores.files.keys()];

beforeEach(() => {
  Object.values(mocks.stores).forEach((store) => store.clear());
  mocks.writes.length = 0;
  mocks.full = false;
});

describe("unfinished releases", () => {
  it("come back with every detail and file", async () => {
    const picture = cover();
    await saveUploadDraft("back", "aya", content([song("a", picture), song("b")], "Night Tides", picture));
    // The cover read from the first song is the release's: kept once.
    expect(files()).toHaveLength(3);

    const opened = await openUploadDraft("back", "aya");
    expect(opened?.release).toMatchObject({ releaseTitle: "Night Tides", primaryArtist: "Aya Lune" });
    expect(await opened?.release.artworkBlob?.text()).toBe("cover");
    expect(opened?.tracks.map((track) => [track.id, track.name, track.status, track.file.name, track.file.type])).toEqual([
      ["a", "a.mp3", "ready", "a.mp3", "audio/mpeg"],
      ["b", "b.mp3", "ready", "b.mp3", "audio/mpeg"],
    ]);
    expect(await opened?.tracks[1].file.text()).toBe("audio b");
  });

  it("write the audio once, however often the details change", async () => {
    const tracks = [song("a")];
    await saveUploadDraft("once", "aya", content(tracks));
    await saveUploadDraft("once", "aya", content(tracks, "Night Tides II"));
    const opened = await openUploadDraft("once", "aya");
    await saveUploadDraft("once", "aya", { ...opened!, typeChosen: false });
    expect(mocks.writes.filter((store) => store === "files")).toHaveLength(1);
  });

  it("drop the files of a removed track or a replaced cover, and find a cover chosen again", async () => {
    const [first, second] = [cover(), new Blob(["second"])];
    const [a, b] = [song("a"), song("b")];
    await saveUploadDraft("drop", "aya", content([a, b], "T", first));
    await saveUploadDraft("drop", "aya", content([a], "T", second));
    expect(files()).toHaveLength(2);
    await saveUploadDraft("drop", "aya", content([a], "T", first));
    expect(await (await openUploadDraft("drop", "aya"))?.release.artworkBlob?.text()).toBe("cover");
  });

  it("belong to the account that started them", async () => {
    await saveUploadDraft("mine", "aya", content([song("a")]));
    expect(await listUploadDrafts("someone-else")).toEqual([]);
    expect(await openUploadDraft("mine", "someone-else")).toBeNull();
    expect(await listUploadDrafts("aya")).toMatchObject([{ id: "mine", title: "Night Tides", artist: "Aya Lune", trackCount: 1, publishing: false }]);
  });

  it("are gone once published or deleted, even with a save still waiting", async () => {
    await saveUploadDraft("gone", "aya", content([song("a")]));
    const late = saveUploadDraft("gone", "aya", content([song("a")]));
    await deleteUploadDraft("gone");
    await late;
    await saveUploadDraft("gone", "aya", content([song("a")]));
    expect(await listUploadDrafts("aya")).toEqual([]);
    expect(files()).toEqual([]);
  });

  it("say when there is no room, and leave no half-saved files", async () => {
    mocks.full = true;
    await expect(saveUploadDraft("full", "aya", content([song("a")]))).rejects.toThrow("full");
    expect(files()).toEqual([]);
  });

  it("are not opened when a song is missing", async () => {
    await saveUploadDraft("missing", "aya", content([song("a")]));
    mocks.stores.files.clear();
    expect(await openUploadDraft("missing", "aya")).toBeNull();
  });

  it("show that they are being published", async () => {
    await saveUploadDraft("busy", "aya", content([song("a")]));
    const changed = vi.fn();
    const stop = onUploadDraftsChanged(changed);
    markDraftPublishing("busy", true);
    expect((await listUploadDrafts("aya"))[0].publishing).toBe(true);
    markDraftPublishing("busy", false);
    stop();
    expect((await listUploadDrafts("aya"))[0].publishing).toBe(false);
    expect(changed).toHaveBeenCalledTimes(2);
  });
});
