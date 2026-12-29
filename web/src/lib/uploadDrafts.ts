/**
 * Unfinished releases, kept in this browser until they are published or
 * deleted. Nothing here is sent anywhere: the details and the audio stay in
 * IndexedDB, under the account that started them.
 *
 * Details and files live in two stores, so typing a title never rewrites
 * hundreds of megabytes of audio.
 */
import localforage from "localforage";
import { OFFICIAL_STEM_TYPES, type ArtistSearchResult, type OfficialStemType } from "./api";
import type { OfficialParts } from "./officialStems";
import type { ReleaseDraft, UploadTrack } from "./releaseUpload";
import type { UploadRightsEvidence } from "./uploadRightsEvidence";

/** Everything the Upload page needs to carry on where the artist left. */
export type UploadDraftContent = {
  release: ReleaseDraft;
  typeChosen: boolean;
  /** Read from the file or picked. Otherwise the date is the day it is published. */
  dateChosen: boolean;
  primaryArtist: ArtistSearchResult | null;
  evidence: UploadRightsEvidence;
  tracks: UploadTrack[];
};

type StoredPart = { part: OfficialStemType; name: string; type: string; key: string };
type StoredTrack = Pick<UploadTrack, "id" | "name" | "status" | "metadata"> & {
  type: string;
  fileKey: string;
  artworkKey?: string;
  /** The artist's own parts of the track. Absent in drafts saved before parts could be added. */
  parts?: StoredPart[];
};

type StoredDraft = {
  id: string;
  /** The account that started it: another account on this browser never sees it. */
  owner: string;
  savedAt: number;
  release: Omit<ReleaseDraft, "artworkBlob">;
  coverKey?: string;
  typeChosen: boolean;
  dateChosen: boolean;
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
  /** On its way to Resonate right now, from this tab or another. */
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

const channel = typeof window !== "undefined" && "BroadcastChannel" in window ? new BroadcastChannel("resonate-uploads") : null;
const tell = () => listeners.forEach((listener) => listener());
if (channel) channel.onmessage = tell;
/** Tells the lists in this tab and in the others. */
const changed = () => {
  tell();
  channel?.postMessage("changed");
};

// Every tab must know what was published, or it could publish it again.
const PUBLISHED_KEY = "resonate.uploads.published";
function publishedIds(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(PUBLISHED_KEY) ?? "[]");
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
}
const isPublished = (id: string) => publishedIds().includes(id);

const LOCK_PREFIX = "resonate-upload:";
const locks = () => (typeof navigator !== "undefined" ? navigator.locks : undefined);

async function publishingIds(): Promise<Set<string>> {
  const held = (await locks()?.query().catch(() => null))?.held ?? [];
  return new Set([
    ...publishing,
    ...held.flatMap(({ name }) => (name?.startsWith(LOCK_PREFIX) ? [name.slice(LOCK_PREFIX.length)] : [])),
  ]);
}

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
  return [draft.coverKey, ...draft.tracks.flatMap((track) => [track.fileKey, track.artworkKey, ...(track.parts ?? []).map((part) => part.key)])]
    .filter((key): key is string => Boolean(key));
}

async function removeFiles(id: string, keep: ReadonlySet<string> = new Set()) {
  const old = (await files.keys()).filter((key) => key.startsWith(`${id}/`) && !keep.has(key));
  await Promise.all(old.map((key) => files.removeItem(key)));
}

/** Saves a draft. Rejects when the browser has no room or no storage for it. */
export function saveUploadDraft(id: string, owner: string, content: UploadDraftContent): Promise<void> {
  return inTurn(async () => {
    if (discarded.has(id) || isPublished(id)) return;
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
    const parts: StoredPart[] = [];
    for (const part of OFFICIAL_STEM_TYPES) {
      const file = track.parts?.[part];
      if (file) parts.push({ part, name: file.name, type: file.type, key: await keep(file) });
    }
    tracks.push({
      id: track.id,
      name: track.name,
      status: track.status,
      type: track.file.type,
      metadata: track.metadata,
      fileKey: await keep(track.file),
      artworkKey: track.artworkBlob ? await keep(track.artworkBlob) : undefined,
      parts: parts.length > 0 ? parts : undefined,
    });
  }
  await drafts.setItem<StoredDraft>(id, {
    id,
    owner,
    savedAt: Date.now(),
    release,
    coverKey: artworkBlob ? await keep(artworkBlob) : undefined,
    typeChosen: content.typeChosen,
    dateChosen: content.dateChosen,
    primaryArtist: content.primaryArtist,
    evidence: content.evidence,
    tracks,
  });
  await removeFiles(id, used);
}

/** This account's drafts, the latest first. */
export async function listUploadDrafts(owner: string): Promise<UploadDraftSummary[]> {
  const published = new Set(publishedIds());
  const busy = await publishingIds();
  const mine: StoredDraft[] = [];
  const leftBehind: string[] = [];
  await drafts.iterate<StoredDraft, void>((draft) => {
    if (draft.owner === owner && !published.has(draft.id)) mine.push(draft);
    // Published, and no tab is still sending from it (a tab that closed
    // before it could tidy up): its files are only lost room now.
    else if (published.has(draft.id) && !busy.has(draft.id) && locks()) leftBehind.push(draft.id);
  });
  for (const id of leftBehind) void deleteUploadDraft(id).catch(() => undefined);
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
      publishing: busy.has(draft.id),
    };
  }));
}

/** A draft with its files, or null when it, or one of its songs, is no longer in this browser. */
export function openUploadDraft(id: string, owner: string): Promise<UploadDraftContent | null> {
  // After any save still running, so it opens as it was last left.
  return inTurn(async () => {
    const draft = await drafts.getItem<StoredDraft>(id);
    if (!draft || draft.owner !== owner || isPublished(id)) return null;
    const read = async (key: string | undefined) => {
      const blob = key ? await files.getItem<Blob>(key) : null;
      if (blob && key) keys.set(blob, key);
      return blob ?? undefined;
    };
    const tracks: UploadTrack[] = [];
    for (const { id: trackId, name, status, type, metadata, fileKey, artworkKey, parts: storedParts } of draft.tracks) {
      const audio = await read(fileKey);
      if (!audio) return null;
      // Some browsers give a plain Blob back, without the name the server needs.
      const file = audio instanceof File ? audio : new File([audio], name, { type });
      keys.set(file, fileKey);
      // A part that is gone is simply not offered again: the song itself is what a draft needs.
      const parts: OfficialParts = {};
      for (const stored of storedParts ?? []) {
        const blob = await read(stored.key);
        if (!blob) continue;
        const part = blob instanceof File ? blob : new File([blob], stored.name, { type: stored.type });
        keys.set(part, stored.key);
        parts[stored.part] = part;
      }
      tracks.push({
        id: trackId,
        name,
        status,
        file,
        artworkBlob: await read(artworkKey),
        ...(Object.keys(parts).length > 0 ? { parts } : {}),
        metadata,
      });
    }
    return {
      release: { ...draft.release, artworkBlob: await read(draft.coverKey) },
      typeChosen: draft.typeChosen,
      dateChosen: draft.dateChosen,
      primaryArtist: draft.primaryArtist,
      evidence: draft.evidence,
      tracks,
    };
  });
}

/** Removes a draft and its files for good. Rejects, with the draft still usable, when the browser refuses. */
export function deleteUploadDraft(id: string): Promise<void> {
  discarded.add(id);
  return inTurn(async () => {
    try {
      await drafts.removeItem(id);
    } catch (error) {
      discarded.delete(id);
      throw error;
    }
    // Without its draft, a file left behind is only lost room.
    await removeFiles(id).catch(() => undefined);
    changed();
  });
}

/**
 * Published: no tab offers, saves or publishes it again. Its files stay until
 * `markDraftPublished`, for what is still to be sent from them.
 */
export function rememberDraftPublished(id: string): void {
  discarded.add(id);
  try {
    localStorage.setItem(PUBLISHED_KEY, JSON.stringify([...publishedIds().filter((known) => known !== id), id].slice(-200)));
  } catch {
    // Storage is full or off: this tab still knows.
  }
  changed();
}

/** Published: no tab offers, saves or publishes it again, even if its removal fails. */
export function markDraftPublished(id: string): Promise<void> {
  rememberDraftPublished(id);
  return deleteUploadDraft(id);
}

/**
 * Holds a draft while it is published, in every tab, and gives the function
 * that lets it go. "busy" when it is already on its way, "published" when it
 * has already arrived. The browser lets go by itself when the tab closes.
 */
export async function holdDraftForPublishing(id: string): Promise<(() => void) | "busy" | "published"> {
  if (publishing.has(id)) return "busy";
  publishing.add(id);
  let letGo: () => void = () => undefined;
  const manager = locks();
  if (manager) {
    const held = await new Promise<boolean>((resolve) => {
      manager.request(`${LOCK_PREFIX}${id}`, { ifAvailable: true }, (lock) => {
        resolve(Boolean(lock));
        return lock ? new Promise<void>((done) => { letGo = done; }) : undefined;
      })
        // Only now do the other tabs, and this one's list, see it free again.
        .then(changed)
        .catch(() => resolve(true)); // Locks are refused here: this tab's own list still protects it.
    });
    if (!held) {
      publishing.delete(id);
      return "busy";
    }
  }
  const release = () => {
    publishing.delete(id);
    letGo();
    changed();
  };
  // Asked once it is held: another tab may have just finished.
  if (isPublished(id)) {
    release();
    return "published";
  }
  changed();
  return release;
}
