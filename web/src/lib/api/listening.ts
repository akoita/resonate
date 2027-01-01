import type {
  ListeningRecent,
  RecentArtwork,
  ListeningStats,
  ListeningStatsArtwork,
  ListeningStatsWindow,
  ArtistYearRecap,
  YearRecap,
} from "../../shared/api/types";
import { apiRequest, getReleaseArtworkUrl } from "./core";

// ---------------------------------------------------------------------------
// Your listening: the signed-in listener's own stats, from the plays they let
// Resonate remember. Local files send no play events, so they never count.
// ---------------------------------------------------------------------------

function resolveStatsArtwork<T extends ListeningStatsArtwork>(item: T): T {
  if (!item.artworkUrl && item.hasUploadedArtwork) {
    return { ...item, artworkUrl: getReleaseArtworkUrl(item.releaseId, { artworkRevision: item.artworkRevision }) };
  }
  return item;
}

export async function getListeningStats(
  token: string,
  options: { days: ListeningStatsWindow },
): Promise<ListeningStats> {
  const stats = await apiRequest<ListeningStats>(`/listening/stats?days=${options.days}`, { cache: "no-store" }, token);
  return {
    ...stats,
    topArtists: stats.topArtists.map(resolveStatsArtwork),
    topTracks: stats.topTracks.map(resolveStatsArtwork),
  };
}

/** Resonance: the signed-in listener's year in review. */
export async function getYearRecap(token: string, options: { year?: number } = {}): Promise<YearRecap> {
  const query = options.year ? `?year=${options.year}` : "";
  const recap = await apiRequest<YearRecap>(`/listening/recap${query}`, { cache: "no-store" }, token);
  return {
    ...recap,
    listening: {
      ...recap.listening,
      topArtists: recap.listening.topArtists.map(resolveStatsArtwork),
      topTracks: recap.listening.topTracks.map(resolveStatsArtwork),
    },
    soundtrack: recap.soundtrack ? resolveStatsArtwork(recap.soundtrack) : null,
    firstPlay: recap.firstPlay
      ? resolveStatsArtwork({
          ...recap.firstPlay,
          artworkUrl: recap.firstPlay.artworkUrl ?? null,
          hasUploadedArtwork: recap.firstPlay.hasUploadedArtwork ?? false,
          artworkRevision: recap.firstPlay.artworkRevision ?? 0,
        })
      : null,
    earlyEar: { ...recap.earlyEar, picks: recap.earlyEar.picks.map(resolveStatsArtwork) },
  };
}

/** A listener's public link to one year of Resonance. */
export interface ResonanceShareLink {
  token: string;
  year: number;
  createdAt: string;
}

/** Makes (or returns) the public link to this listener's year. */
export function createResonanceShare(token: string, year: number): Promise<ResonanceShareLink> {
  return apiRequest<ResonanceShareLink>(`/listening/recap/share?year=${year}`, { method: "POST" }, token);
}

export async function getResonanceShare(token: string, year: number): Promise<ResonanceShareLink | null> {
  const result = await apiRequest<{ share: ResonanceShareLink | null }>(
    `/listening/recap/share?year=${year}`,
    { cache: "no-store" },
    token,
  );
  return result.share;
}

/** Stops sharing: the link stops working. */
export function revokeResonanceShare(token: string, year: number): Promise<{ revoked: boolean }> {
  return apiRequest<{ revoked: boolean }>(`/listening/recap/share?year=${year}`, { method: "DELETE" }, token);
}

/** The "Resonance <year>" playlist: the year's top songs, kept by Resonance. */
export interface ResonancePlaylistLink {
  playlistId: string;
  name: string;
  trackCount: number;
}

export async function getResonancePlaylist(token: string, year: number): Promise<ResonancePlaylistLink | null> {
  const result = await apiRequest<{ playlist: ResonancePlaylistLink | null }>(
    `/listening/recap/playlist?year=${year}`,
    { cache: "no-store" },
    token,
  );
  return result.playlist;
}

/** Saves (or refreshes) the year's top songs as a playlist the listener can't rename or edit. */
export function saveResonancePlaylist(token: string, year: number): Promise<ResonancePlaylistLink> {
  return apiRequest<ResonancePlaylistLink>(`/listening/recap/playlist?year=${year}`, { method: "POST" }, token);
}

/** Resonance for artists: how listeners met an artist profile this account runs. */
export async function getArtistYearRecap(
  token: string,
  options: { year?: number; artistId?: string } = {},
): Promise<ArtistYearRecap> {
  const params = new URLSearchParams();
  if (options.year) params.set("year", String(options.year));
  if (options.artistId) params.set("artistId", options.artistId);
  const query = params.toString() ? `?${params}` : "";
  const recap = await apiRequest<ArtistYearRecap>(`/listening/recap/artist${query}`, { cache: "no-store", silentErrorCodes: [404] }, token);
  return { ...recap, topTracks: recap.topTracks.map(resolveStatsArtwork) };
}

/** A recent item's cover URL: the explicit artwork, else the canonical artwork endpoint. */
export function recentArtworkUrl(art: RecentArtwork): string | null {
  if (art.artworkUrl) return art.artworkUrl;
  return art.hasUploadedArtwork ? getReleaseArtworkUrl(art.releaseId, { artworkRevision: art.artworkRevision }) : null;
}

/** What the signed-in listener played and opened most recently, on any device (newest first). */
export async function getRecentListening(token: string, options: { limit?: number } = {}): Promise<ListeningRecent> {
  const query = options.limit ? `?limit=${options.limit}` : "";
  return apiRequest<ListeningRecent>(`/listening/recent${query}`, { cache: "no-store" }, token);
}

/** Adds opened pages to the account's "Jump back in". `saved` is false when plays are not remembered. */
export async function saveRecentPages(token: string, pages: readonly object[]): Promise<{ saved: boolean }> {
  return apiRequest<{ saved: boolean }>("/listening/recent/pages", { method: "PUT", body: JSON.stringify({ pages }) }, token);
}

/** Empties "Jump back in" on every device. Play history is not touched. */
export async function clearRecentListening(token: string): Promise<{ clearedAt: string }> {
  return apiRequest<{ clearedAt: string }>("/listening/recent", { method: "DELETE" }, token);
}
