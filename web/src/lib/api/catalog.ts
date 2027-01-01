import type { TrackLoudness } from "../loudness";
import { isApiStatusError } from "../../shared/api/request";
import { invalidateStoredAuthSession } from "../authSession";
import { postFormWithProgress } from "../uploadWithProgress";
import type {
  AiDisclosure,
  AiDisclosureValidationIssue,
  OfficialStemUploadResponse,
  OfficialStemWithdrawResponse,
  Release,
  ReleaseWithdrawalState,
  Track,
  TrackArtistNote,
  TrackArtistIntro,
  TrackDescriptor,
  TrackDescriptorVocabulary,
  OfficialStemType,
} from "../../shared/api/types";
import { OFFICIAL_STEM_TYPES } from "../../shared/api/constants";
import {
  API_BASE,
  apiRequest,
  getOwnerScopedArtworkObjectUrl,
  getReleaseArtworkUrl,
  isPublicReleaseRoute,
} from "./core";

export function getAiDisclosureValidationIssue(
  disclosure: Pick<AiDisclosure, "level" | "facets">,
): AiDisclosureValidationIssue | null {
  if (disclosure.level === "undeclared") return "declaration_required";
  if (disclosure.level === "partly" && disclosure.facets.length === 0) {
    return "facets_required";
  }
  if (disclosure.level === "none" && disclosure.facets.length > 0) {
    return "facets_not_allowed";
  }
  return null;
}

export const TRACK_AUDIO_MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024;
export const TRACK_AUDIO_SUPPORTED_EXTENSIONS = [
  ".mp3",
  ".wav",
  ".flac",
  ".aif",
  ".aiff",
  ".m4a",
  ".aac",
  ".ogg",
] as const;
export const TRACK_AUDIO_FILE_ACCEPT = TRACK_AUDIO_SUPPORTED_EXTENSIONS.join(",");

export function getTrackAudioFileValidationError(file: Pick<File, "name" | "size">): string | null {
  const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  if (!TRACK_AUDIO_SUPPORTED_EXTENSIONS.includes(extension as (typeof TRACK_AUDIO_SUPPORTED_EXTENSIONS)[number])) {
    return "Choose an MP3, WAV, FLAC, AIFF, M4A, AAC, or OGG audio file.";
  }
  if (file.size > TRACK_AUDIO_MAX_FILE_SIZE_BYTES) {
    return "Audio files must be 100 MiB or smaller.";
  }
  return null;
}

export async function getRelease(releaseId: string, token?: string | null) {
  let release: Release | null = null;
  let usedOwnerScopedEndpoint = false;

  if (token) {
    try {
      release = await apiRequest<Release>(
        `/catalog/me/releases/${releaseId}`,
        {},
        token,
      );
      usedOwnerScopedEndpoint = !!release;
    } catch (error) {
      if (!isApiStatusError(error, [401, 403, 404])) {
        throw error;
      }
    }
  }

  if (!release) {
    release = await apiRequest<Release>(`/catalog/releases/${releaseId}`, {}, token);
  }

  if (release && release.artworkMimeType) {
    if (
      token &&
      usedOwnerScopedEndpoint &&
      !isPublicReleaseRoute(release.rightsRoute)
    ) {
      release.artworkUrl =
        (await getOwnerScopedArtworkObjectUrl(release.id, token, release.artworkRevision)) ||
        undefined;
    } else {
      release.artworkUrl = getReleaseArtworkUrl(release.id, {
        artworkRevision: release.artworkRevision,
      });
    }
  }
  return release;
}

/** #3033: how loud a track is over time, or null while it isn't measured or can't be streamed. */
export async function getTrackLoudness(trackId: string, token?: string | null): Promise<TrackLoudness | null> {
  try {
    return await apiRequest<TrackLoudness>(`/catalog/tracks/${encodeURIComponent(trackId)}/loudness`, { silentErrorCodes: [404] }, token);
  } catch (error) {
    if (isApiStatusError(error, [404])) return null;
    throw error;
  }
}

export async function waitForReleaseAvailability(
  releaseId: string,
  options: {
    token?: string | null;
    timeoutMs?: number;
    intervalMs?: number;
  } = {}
) {
  const timeoutMs = options.timeoutMs ?? 10000;
  const intervalMs = options.intervalMs ?? 500;
  const deadline = Date.now() + timeoutMs;
  let lastError: Error | null = null;

  while (Date.now() < deadline) {
    try {
      return await getRelease(releaseId, options.token);
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith("API 404:")) {
        throw error;
      }
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }

  throw lastError ?? new Error(`Release ${releaseId} is not available yet`);
}

export function uploadStems(
  token: string,
  formData: FormData,
  onProgress?: (sent: number) => void,
) {
  return postFormWithProgress<{ releaseId: string; status: string }>(`${API_BASE}/ingestion/upload`, formData, {
    token,
    onProgress,
    onUnauthorized: () => invalidateStoredAuthSession(),
  });
}

export async function replaceTrackAudio(
  token: string,
  releaseId: string,
  trackId: string,
  file: File,
) {
  const validationError = getTrackAudioFileValidationError(file);
  if (validationError) throw new Error(validationError);

  const formData = new FormData();
  formData.append("file", file);
  return apiRequest<{
    releaseId: string;
    trackId: string;
    audioRevision: string;
    status: "processing" | "complete";
  }>(
    `/ingestion/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/audio`,
    { method: "POST", body: formData },
    token,
  );
}

/** A readable reason when `file` cannot be an official stem (WAV or FLAC only), else null. */
export function getOfficialStemFileValidationError(file: File): string | null {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension !== "wav" && extension !== "flac") {
    return `${file.name} must be a WAV or FLAC file. Official stems are lossless.`;
  }
  if (file.size <= 0) return `${file.name} is empty.`;
  return null;
}

/**
 * Uploads an official stem package (lossless WAV or FLAC) for one track of a
 * release (#1976). The server checks the files against the published mix and
 * answers 400 with a readable reason when they do not line up.
 */
export async function uploadOfficialStems(
  token: string,
  releaseId: string,
  trackId: string,
  files: Partial<Record<OfficialStemType, File>>,
) {
  const formData = new FormData();
  let count = 0;
  for (const type of OFFICIAL_STEM_TYPES) {
    const file = files[type];
    if (!file) continue;
    const validationError = getOfficialStemFileValidationError(file);
    if (validationError) throw new Error(validationError);
    formData.append(type, file);
    count += 1;
  }
  if (count === 0) throw new Error("Choose at least one stem file (WAV or FLAC).");
  return apiRequest<OfficialStemUploadResponse>(
    `/ingestion/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/official-stems`,
    { method: "POST", body: formData },
    token,
  );
}

/**
 * Withdraws one unminted official part of a track (#2379): it comes off sale
 * and the separated stem of the same type, if any, stays. The server answers
 * 409 `official_stems_already_minted` once the part has been minted.
 */
export async function withdrawOfficialStem(
  token: string,
  releaseId: string,
  trackId: string,
  stemType: OfficialStemType,
) {
  return apiRequest<OfficialStemWithdrawResponse>(
    `/ingestion/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/official-stems/${encodeURIComponent(stemType)}`,
    { method: "DELETE" },
    token,
  );
}

export async function updateReleaseArtwork(
  token: string,
  releaseId: string,
  formData: FormData
) {
  return apiRequest<{
    success: boolean;
    artworkUrl?: string;
    artworkRevision?: number | null;
  }>(
    `/catalog/releases/${releaseId}/artwork`,
    { method: "PATCH", body: formData },
    token
  );
}

export async function retryRelease(
  token: string,
  releaseId: string
) {
  return apiRequest<{ success: boolean; releaseId: string }>(
    `/ingestion/retry/${releaseId}`,
    { method: "POST" },
    token
  );
}

export async function cancelProcessing(
  token: string,
  releaseId: string
) {
  return apiRequest<{ success: boolean; message: string }>(
    `/ingestion/cancel/${releaseId}`,
    { method: "POST" },
    token
  );
}

/**
 * Owner-scoped release update (PATCH /catalog/releases/:id). Supports the
 * post-hoc credited-artist correction (#1492): `primaryArtist` is the artist
 * the release is credited to, not the managing account's name.
 */
export async function updateRelease(
  token: string,
  releaseId: string,
  input: { title?: string; status?: string; primaryArtist?: string; moods?: string[] }
) {
  return apiRequest<Release>(
    `/catalog/releases/${releaseId}`,
    { method: "PATCH", body: JSON.stringify(input) },
    token
  );
}

/** Edit display metadata for one track in a managed release. */
export async function updateTrackMetadata(
  token: string,
  releaseId: string,
  trackId: string,
  input: { title?: string; explicit?: boolean },
) {
  return apiRequest<Track>(
    `/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/metadata`,
    { method: "PATCH", body: JSON.stringify(input) },
    token,
  );
}

export async function getTrackDescriptorVocabulary() {
  return apiRequest<TrackDescriptorVocabulary>("/catalog/descriptor-vocabulary");
}

/**
 * Correct a track's genre families and sub-genres (#2292): the complete new
 * set, from the vocabulary only. Owner or a manager with track-metadata rights.
 */
export async function updateTrackDescriptor(
  token: string,
  releaseId: string,
  trackId: string,
  input: { families: string[]; subGenres: string[] },
) {
  return apiRequest<TrackDescriptor>(
    `/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/descriptor`,
    { method: "PUT", body: JSON.stringify(input) },
    token,
  );
}

/** Longest artist note, in characters (mirrors the backend, #2794). */
export const TRACK_ARTIST_NOTE_MAX_LENGTH = 280;

/**
 * Write or replace the artist's note on a track (#2794). Owner or a manager
 * with track-metadata rights. `assisted` marks a draft from the assistant.
 */
export async function setTrackArtistNote(
  token: string,
  releaseId: string,
  trackId: string,
  input: { text: string; assisted?: boolean },
) {
  return apiRequest<TrackArtistNote>(
    `/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/artist-note`,
    { method: "PUT", body: JSON.stringify(input) },
    token,
  );
}

/** A suggested note and mood tags from stored facts (#2798). Nothing is saved. */
export type TrackNoteDraft = {
  note: string;
  moods: string[];
  basis: Array<"release" | "credits" | "measurement" | "descriptor">;
  thin: boolean;
  draftedBy: "rules" | "model";
};

export async function draftTrackArtistNote(token: string, releaseId: string, trackId: string) {
  return apiRequest<TrackNoteDraft>(
    `/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/artist-note/draft`,
    { method: "POST" },
    token,
  );
}

/** The artist removes their note on a track (#2794). */
export async function deleteTrackArtistNote(token: string, releaseId: string, trackId: string) {
  return apiRequest<{ removed: boolean }>(
    `/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/artist-note`,
    { method: "DELETE" },
    token,
  );
}

/** An operator takes an artist's note down after a report (#2794). */
export async function removeTrackArtistNoteAsOperator(token: string, trackId: string) {
  return apiRequest<{ removed: boolean }>(
    `/catalog/admin/tracks/${encodeURIComponent(trackId)}/artist-note`,
    { method: "DELETE" },
    token,
  );
}

/** The intro a listener hears for a track (#2795); 404 unless an active intro of a playable track. */
export function getTrackIntroAudioUrl(trackId: string): string {
  return `${API_BASE}/catalog/tracks/${encodeURIComponent(trackId)}/intro/audio`;
}

/**
 * Save or replace a track's intro (#2795): the recording or file, and the
 * artist's confirmation that it is their own voice.
 */
export async function uploadTrackIntro(
  token: string,
  releaseId: string,
  trackId: string,
  audio: Blob,
  filename: string,
) {
  const form = new FormData();
  form.append("ownVoice", "true");
  form.append("intro", audio, filename);
  return apiRequest<TrackArtistIntro>(
    `/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/intro`,
    { method: "PUT", body: form },
    token,
  );
}

/** The artist removes their intro (#2795). */
export async function deleteTrackIntro(token: string, releaseId: string, trackId: string) {
  return apiRequest<{ removed: boolean }>(
    `/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/intro`,
    { method: "DELETE" },
    token,
  );
}

/** An operator takes an intro down after a report (#2795). */
export async function removeTrackIntroAsOperator(token: string, trackId: string) {
  return apiRequest<{ removed: boolean }>(
    `/catalog/admin/tracks/${encodeURIComponent(trackId)}/intro`,
    { method: "DELETE" },
    token,
  );
}

/** The saved intro as an object URL for the people who manage the release (#2795). */
export async function getOwnerTrackIntroObjectUrl(
  token: string,
  releaseId: string,
  trackId: string,
): Promise<string | undefined> {
  if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") return undefined;
  const response = await fetch(
    `${API_BASE}/catalog/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/intro/audio`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok) return undefined;
  return URL.createObjectURL(await response.blob());
}

/**
 * Take a release out of streaming (#1793).
 *
 * Reversible with {@link restoreRelease}. It stops new streams; it does not
 * touch anything a listener already bought, and the release keeps its place in
 * the libraries and playlists that hold it, marked unavailable.
 */
export async function withdrawRelease(
  token: string,
  releaseId: string,
  reason?: string,
) {
  const trimmed = reason?.trim();
  return apiRequest<ReleaseWithdrawalState>(
    `/catalog/me/releases/${releaseId}/withdraw`,
    { method: "POST", body: JSON.stringify(trimmed ? { reason: trimmed } : {}) },
    token,
  );
}

/** Put a withdrawn release back into streaming (#1793). */
export async function restoreRelease(token: string, releaseId: string) {
  return apiRequest<ReleaseWithdrawalState>(
    `/catalog/me/releases/${releaseId}/restore`,
    { method: "POST", body: JSON.stringify({}) },
    token,
  );
}

export async function deleteRelease(
  token: string,
  releaseId: string
) {
  return apiRequest<{ success: boolean }>(
    `/catalog/releases/${releaseId}`,
    { method: "DELETE" },
    token
  );
}
