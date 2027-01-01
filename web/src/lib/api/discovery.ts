import type {
  ConfirmedTasteEdit,
  DiscoveryJournal,
  HomeFeedResponse,
  ManualTasteSignalAction,
  SongRecommendationsResponse,
  TasteEditPreviewResponse,
  TasteMemoryResponse,
  TasteMemorySettings,
  TasteSignalControl,
} from "../../shared/api/types";
import { apiRequest, getReleaseArtworkUrl } from "./core";

/** Multi-rail personalized Home feed (#1454 WS-7). */
export async function fetchHomeFeed(userId: string, token: string): Promise<HomeFeedResponse> {
  return apiRequest<HomeFeedResponse>(
    `/recommendations/${encodeURIComponent(userId)}/home-feed`,
    {},
    token,
  );
}

export async function getSongRecommendations(
  userId: string,
  token: string,
  limit = 6,
  preferences?: {
    mood?: string;
    energy?: "low" | "medium" | "high";
    genres?: string[];
    allowExplicit?: boolean;
  },
): Promise<SongRecommendationsResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (preferences?.mood) params.set("mood", preferences.mood);
  if (preferences?.energy) params.set("energy", preferences.energy);
  if (preferences?.genres?.length) params.set("genres", preferences.genres.join(","));
  if (preferences?.allowExplicit !== undefined) {
    params.set("allowExplicit", String(preferences.allowExplicit));
  }
  return apiRequest<SongRecommendationsResponse>(
    `/recommendations/${encodeURIComponent(userId)}?${params}`,
    {},
    token,
  );
}

/** Source the backend stamps on every control written by a confirmed taste edit. */
export const DECLARED_TEXT_EDIT_SOURCE = "declared_text_edit";

export async function getTasteMemory(token: string): Promise<TasteMemoryResponse> {
  return apiRequest<TasteMemoryResponse>("/recommendations/taste-memory", {}, token);
}

export async function updateTasteMemorySettings(
  token: string,
  input: Partial<Omit<TasteMemorySettings, "resetAt">>,
): Promise<TasteMemorySettings> {
  return apiRequest<TasteMemorySettings>(
    "/recommendations/taste-memory/settings",
    { method: "PATCH", body: JSON.stringify(input) },
    token,
  );
}

export async function resetTasteMemory(token: string): Promise<TasteMemorySettings> {
  return apiRequest<TasteMemorySettings>(
    "/recommendations/taste-memory/reset",
    { method: "POST" },
    token,
  );
}

export async function upsertTasteSignalControl(
  token: string,
  input: Pick<TasteSignalControl, "signalType" | "value"> & { action?: ManualTasteSignalAction; source?: string },
): Promise<TasteSignalControl> {
  return apiRequest<TasteSignalControl>(
    "/recommendations/taste-memory/signals",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

/** Proposes taste edits for free text. Never writes anything (#1961). */
export async function previewTasteEdits(
  token: string,
  text: string,
): Promise<TasteEditPreviewResponse> {
  return apiRequest<TasteEditPreviewResponse>(
    "/recommendations/taste-memory/edits/preview",
    { method: "POST", body: JSON.stringify({ text }) },
    token,
  );
}

/** Applies only the edits the listener confirmed; returns the updated taste memory (#1961). */
export async function applyTasteEdits(
  token: string,
  items: ConfirmedTasteEdit[],
): Promise<TasteMemoryResponse & { edits: { appliedCount: number; ignoredCount: number } }> {
  return apiRequest<TasteMemoryResponse & { edits: { appliedCount: number; ignoredCount: number } }>(
    "/recommendations/taste-memory/edits/apply",
    { method: "POST", body: JSON.stringify({ items }) },
    token,
  );
}

export async function removeTasteSignalControl(
  token: string,
  controlId: string,
): Promise<{ status: string; control: TasteSignalControl }> {
  return apiRequest<{ status: string; control: TasteSignalControl }>(
    `/recommendations/taste-memory/signals/${encodeURIComponent(controlId)}`,
    { method: "DELETE" },
    token,
  );
}

/**
 * The listener's resonant tracks (played to 90%+, then replayed or saved), plus
 * `pending`: tracks played through recently that are not yet replayed or saved.
 */
export async function getDiscoveryJournal(
  token: string,
  options: { windowDays?: number; limit?: number } = {},
): Promise<DiscoveryJournal> {
  const search = new URLSearchParams();
  if (options.windowDays !== undefined) search.set("windowDays", String(options.windowDays));
  if (options.limit !== undefined) search.set("limit", String(options.limit));
  const query = search.toString();
  const journal = await apiRequest<DiscoveryJournal>(
    `/agents/discoveries${query ? `?${query}` : ""}`,
    { cache: "no-store" },
    token,
  );
  return withJournalArtwork(journal);
}

export function withJournalArtwork(journal: DiscoveryJournal): DiscoveryJournal {
  // Resolve artwork the same way getAgentHistory does.
  for (const group of journal.groups) {
    for (const item of group.items) {
      if (!item.artworkUrl && item.hasUploadedArtwork) {
        item.artworkUrl = getReleaseArtworkUrl(item.releaseId, {
          artworkRevision: item.artworkRevision,
        });
      }
    }
  }
  for (const item of [...(journal.pending ?? []), ...(journal.newFromDiscovered ?? [])]) {
    if (!item.artworkUrl && item.hasUploadedArtwork) {
      item.artworkUrl = getReleaseArtworkUrl(item.releaseId, {
        artworkRevision: item.artworkRevision,
      });
    }
  }
  return journal;
}
