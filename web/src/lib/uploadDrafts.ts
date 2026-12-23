/**
 * Unfinished releases, kept in this browser until they are published or
 * deleted. Nothing here is sent anywhere: the details and the audio stay in
 * IndexedDB, under the account that started them.
 *
 * Details and files live in two stores, so typing a title never rewrites
 * hundreds of megabytes of audio.
 */
import localforage from "localforage";
import type { ArtistSearchResult } from "./api";
import type { ReleaseDraft, UploadTrack } from "./releaseUpload";
import type { UploadRightsEvidence } from "./uploadRightsEvidence";

/** Everything the Upload page needs to carry on where the artist left. */
export type UploadDraftContent = {
  release: ReleaseDraft;
  typeChosen: boolean;
  primaryArtist: ArtistSearchResult | null;
  evidence: UploadRightsEvidence;
  tracks: UploadTrack[];
};

type StoredTrack = Pick<UploadTrack, "id" | "name" | "metadata"> & { type: string; fileKey: string; artworkKey?: string };

type StoredDraft = {
  id: string;
  /** The account that started it: another account on this browser never sees it. */
  owner: string;
  savedAt: number;
  release: Omit<ReleaseDraft, "artworkBlob">;
  coverKey?: string;
  typeChosen: boolean;
  primaryArtist: ArtistSearchResult | null;
  evidence: UploadRightsEvidence;
  tracks: StoredTrack[];
};

export type UploadDraftSummary = {
  id: string;
  savedAt: number;
  title: string;
  artist: string;
  trackCount: number;
  cover: Blob | null;
  /** On its way to Resonate right now, from this tab. */
  publishing: boolean;
};

// IndexedDB only: localforage's fallback would squeeze audio into localStorage.
const drafts = localforage.createInstance({ name: "resonate-uploads", storeName: "drafts", driver: localforage.INDEXEDDB });
const files = localforage.createInstance({ name: "resonate-uploads", storeName: "files", driver: localforage.INDEXEDDB });

/** Where a file already is, so it is written once. */
const keys = new WeakMap<Blob, string>();
/** Published or deleted: a save still waiting must not bring them back. */
const discarded = new Set<string>();
const publishing = new Set<string>();
const listeners = new Set<() => void>();

const changed = () => listeners.forEach((listener) => listener());

/** Tells the list that a draft was saved, deleted, or started or stopped publishing. */
export function onUploadDraftsChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

// One change at a time: a save never overlaps a delete or another save.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

function fileKeys(draft: StoredDraft): string[] {
  return [draft.coverKey, ...draft.tracks.flatMap((track) => [track.fileKey, track.artworkKey])]
    .filter((key): key is string => Boolean(key));
}

async function removeFiles(id: string, keep: ReadonlySet<string> = new Set()) {
  const old = (await files.keys()).filter((key) => key.startsWith(`${id}/`) && !keep.has(key));
  await Promise.all(old.map((key) => files.removeItem(key)));
}

/** Saves a draft. Rejects when the browser has no room or no storage for it. */
export function saveUploadDraft(id: string, owner: string, content: UploadDraftContent): Promise<void> {
  return inTurn(async () => {
    if (discarded.has(id)) return;
    try {
      await write(id, owner, content);
    } catch (error) {
      // Half-written files would only take the room that was missing.
      const last = await drafts.getItem<StoredDraft>(id).catch(() => null);
      await removeFiles(id, new Set(last ? fileKeys(last) : [])).catch(() => undefined);
      throw error;
    }
    changed();
  });
}

async function write(id: string, owner: string, content: UploadDraftContent) {
  const present = new Set(await files.keys());
  const used = new Set<string>();
  const keep = async (blob: Blob) => {
    let key = keys.get(blob);
    if (!key?.startsWith(`${id}/`)) key = `${id}/${crypto.randomUUID()}`;
    if (!present.has(key)) {
      await files.setItem(key, blob);
      present.add(key);
    }
    keys.set(blob, key);
    used.add(key);
    return key;
  };

  const { artworkBlob, ...release } = content.release;
  const tracks: StoredTrack[] = [];
  // Files first: a saved draft always finds the files it names.
  for (const track of content.tracks) {
    tracks.push({
      id: track.id,
      name: track.name,
      type: track.file.type,
      metadata: track.metadata,
      fileKey: await keep(track.file),
      artworkKey: track.artworkBlob ? await keep(track.artworkBlob) : undefined,
    });
  }
  await drafts.setItem<StoredDraft>(id, {
    id,
    owner,
    savedAt: Date.now(),
    release,
    coverKey: artworkBlob ? await keep(artworkBlob) : undefined,
    typeChosen: content.typeChosen,
    primaryArtist: content.primaryArtist,
    evidence: content.evidence,
    tracks,
  });
  await removeFiles(id, used);
}

/** This account's drafts, the latest first. */
export async function listUploadDrafts(owner: string): Promise<UploadDraftSummary[]> {
  const mine: StoredDraft[] = [];
  await drafts.iterate<StoredDraft, void>((draft) => {
    if (draft.owner === owner) mine.push(draft);
  });
  mine.sort((a, b) => b.savedAt - a.savedAt);
  return Promise.all(mine.map(async (draft) => {
    const coverKey = draft.coverKey ?? draft.tracks[0]?.artworkKey;
    return {
      id: draft.id,
      savedAt: draft.savedAt,
      title: draft.release.releaseTitle.trim() || draft.tracks[0]?.metadata.title.trim() || "",
      artist: draft.release.primaryArtist.trim(),
      trackCount: draft.tracks.length,
      cover: coverKey ? await files.getItem<Blob>(coverKey) : null,
      publishing: publishing.has(draft.id),
    };
  }));
}

/** A draft with its files, or null when it, or one of its songs, is no longer in this browser. */
export function openUploadDraft(id: string, owner: string): Promise<UploadDraftContent | null> {
  // After any save still running, so it opens as it was last left.
  return inTurn(async () => {
    const draft = await drafts.getItem<StoredDraft>(id);
    if (!draft || draft.owner !== owner) return null;
    const read = async (key: string | undefined) => {
      const blob = key ? await files.getItem<Blob>(key) : null;
      if (blob && key) keys.set(blob, key);
      return blob ?? undefined;
    };
    const tracks: UploadTrack[] = [];
    for (const { id: trackId, name, type, metadata, fileKey, artworkKey } of draft.tracks) {
      const audio = await read(fileKey);
      if (!audio) return null;
      // Some browsers give a plain Blob back, without the name the server needs.
      const file = audio instanceof File ? audio : new File([audio], name, { type });
      keys.set(file, fileKey);
      tracks.push({ id: trackId, name, status: "ready", file, artworkBlob: await read(artworkKey), metadata });
    }
    return {
      release: { ...draft.release, artworkBlob: await read(draft.coverKey) },
      typeChosen: draft.typeChosen,
      primaryArtist: draft.primaryArtist,
      evidence: draft.evidence,
      tracks,
    };
  });
}

/** Removes a draft and its files for good. */
export function deleteUploadDraft(id: string): Promise<void> {
  discarded.add(id);
  return inTurn(async () => {
    await drafts.removeItem(id);
    await removeFiles(id);
    changed();
  });
}

/** While a draft is being published it cannot be opened again, which would publish it twice. */
export function markDraftPublishing(id: string, active: boolean) {
  if (active) publishing.add(id);
  else publishing.delete(id);
  changed();
}
