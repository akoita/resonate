import { ARTIST_ACCOUNT_WHERE } from "../artist/creator-profile";
import { randomBytes } from "node:crypto";
import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { runUnscoped } from "../../db/catalog_scope";
import { prisma } from "../../db/prisma";
import { resolveCreditedArtistName } from "../shared/artist_attribution";
import { classifyTrackAvailability } from "../catalog/track-availability";
import { catalogPathsFor, RESONANCE_PLAYLIST_KIND } from "../playlist/playlist.service";
import { aggregateListeningStats, PLAY_ACTIONS, type ListeningStatsWindow } from "./listening_stats.aggregate";
import { PLAY_READ_CAP, EARLIER_TRACKS_CAP, readListeningMemory, toTrackInfo, trackSelect } from "./listening_stats.service";
import {
  aggregateArtistPlays,
  ARTIST_YEAR_RECAP_SCHEMA_VERSION,
  type ArtistRecapTrack,
  type ArtistYearRecap,
  distinctNames,
  EARLY_EAR_PICKS,
  hideSmallCount,
  pickSoundtrackStems,
  recapYearBounds,
  recapYears,
  type RecapSoundtrack,
  SHARE_TOKEN_PATTERN,
  toPublicRecap,
  withShares,
  YEAR_RECAP_SCHEMA_VERSION,
  type YearRecap,
} from "./year_recap.aggregate";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Songs in a Resonance year playlist: the year's most played that can still be streamed. */
export const YEAR_PLAYLIST_LIMIT = 50;

export interface ResonancePlaylistLink {
  playlistId: string;
  name: string;
  trackCount: number;
}

/** How long a public recap is kept in memory before it is computed again. */
export const PUBLIC_RECAP_CACHE_MS = 2 * 60 * 1000;
const PUBLIC_RECAP_CACHE_LIMIT = 500;

export interface ResonanceShareLink {
  token: string;
  year: number;
  createdAt: string;
}
/** Show pledges that went through (or are on their way); intents and failures are left out. */
const BACKED_PLEDGE_STATUSES = ["submitted", "confirmed", "released"] as const;
/** Hard cap on play rows read for one artist recap. */
export const ARTIST_PLAY_READ_CAP = 50_000;

const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;

const releaseNameSelect = {
  primaryArtist: true,
  artist: { select: { displayName: true } },
} as const;

function releaseArtistName(release: { primaryArtist: string | null; artist: { displayName: string } | null }, trackArtist?: string | null) {
  return (
    resolveCreditedArtistName({
      trackArtist: trackArtist ?? null,
      credits: [],
      primaryArtist: release.primaryArtist,
      accountDisplayName: release.artist?.displayName,
    }) ?? "Unknown Artist"
  );
}

/**
 * Resonance, the year in review. The listener recap reads only the signed-in
 * listener's own rows; the artist recap returns counts across listeners for
 * an artist profile the signed-in account runs, never who those listeners are.
 */
@Injectable()
export class YearRecapService {
  async getRecap(userId: string, options: { year: number; now?: Date }): Promise<YearRecap> {
    const realNow = options.now ?? new Date();
    const { from, to } = recapYearBounds(options.year, realNow);
    const { recording, resetAt } = await readListeningMemory(userId);
    // Inside the year and never at or before a taste reset.
    const inYear: Prisma.DateTimeFilter =
      resetAt && resetAt >= from ? { gt: resetAt, lt: to } : { gte: from, lt: to };

    const [plays, saves, firstRow, artistProfiles] = await Promise.all([
      prisma.agentSignal.findMany({
        where: { userId, action: { in: [...PLAY_ACTIONS] }, createdAt: inYear },
        orderBy: { createdAt: "desc" },
        take: PLAY_READ_CAP,
        select: { trackId: true, action: true, createdAt: true, metadata: true, sessionId: true },
      }),
      prisma.agentSignal.count({ where: { userId, action: "save", createdAt: inYear } }),
      prisma.agentSignal.findFirst({
        where: { userId, action: { in: [...PLAY_ACTIONS] }, createdAt: inYear },
        orderBy: { createdAt: "asc" },
        select: { trackId: true, createdAt: true },
      }),
      prisma.artist.count({ where: { OR: [{ userId }, { managementOwnerUserId: userId }], ...ARTIST_ACCOUNT_WHERE } }),
    ]);

    const yearTrackIds = [...new Set(plays.map((row) => row.trackId))];
    const before: Prisma.DateTimeFilter = { lt: from, ...(resetAt ? { gt: resetAt } : {}) };
    const [earlier, playedBeforeInYear] = await Promise.all([
      // Other tracks from before the year, capped: enough to tell old artists from new.
      prisma.agentSignal.findMany({
        where: { userId, trackId: { notIn: yearTrackIds }, createdAt: before },
        distinct: ["trackId"],
        orderBy: { trackId: "asc" },
        take: EARLIER_TRACKS_CAP,
        select: { trackId: true },
      }),
      // This year's tracks that were also played before it, uncapped, so the
      // cap can never make a long-loved artist look new.
      yearTrackIds.length === 0
        ? Promise.resolve([])
        : prisma.agentSignal.findMany({
            where: { userId, trackId: { in: yearTrackIds }, createdAt: before },
            distinct: ["trackId"],
            select: { trackId: true },
          }),
    ]);
    const earlierIds = [...new Set([...earlier, ...playedBeforeInYear].map((row) => row.trackId))];
    const trackRows = await prisma.track.findMany({
      where: { id: { in: [...new Set([...yearTrackIds, ...earlierIds, ...(firstRow ? [firstRow.trackId] : [])])] } },
      select: trackSelect,
    });
    const infoById = new Map(trackRows.map((row) => [row.id, toTrackInfo(row)]));
    const yearTracks = new Map(
      yearTrackIds.filter((id) => infoById.has(id)).map((id) => [id, infoById.get(id)!]),
    );
    const artistKeysBefore = new Set(
      earlierIds.map((id) => infoById.get(id)?.artistKey).filter((key): key is string => Boolean(key)),
    );

    // The aggregation counts a window ending at `to`; sized to reach back past
    // 1 January, every play read (all inside the year) lands in it.
    const windowDays = Math.max(1, Math.ceil((to.getTime() - from.getTime()) / DAY_MS));
    const stats = aggregateListeningStats({
      windowDays: windowDays as ListeningStatsWindow,
      now: to,
      recording,
      truncated: plays.length >= PLAY_READ_CAP,
      plays,
      saves,
      tracks: yearTracks,
      artistKeysBefore,
    });

    const firstInfo = firstRow ? infoById.get(firstRow.trackId) : undefined;
    const [soundtrack, support, making, earlyEar, djSessions] = await Promise.all([
      this.soundtrack(stats.topTracks),
      this.support(userId, inYear),
      this.making(userId, inYear),
      this.earlyEar(userId, inYear, new Set([...yearTracks.values()].map((track) => track.releaseId))),
      prisma.session.count({ where: { userId, startedAt: inYear } }),
    ]);

    return {
      schemaVersion: YEAR_RECAP_SCHEMA_VERSION,
      year: options.year,
      years: recapYears(realNow),
      from: from.toISOString(),
      to: to.toISOString(),
      recording,
      truncated: stats.truncated,
      hasArtistProfile: artistProfiles > 0,
      listening: {
        plays: stats.summary.plays,
        minutes: stats.summary.minutes,
        tracks: stats.summary.tracks,
        artists: stats.summary.artists,
        newArtists: stats.summary.newArtists,
        playedThroughRate: stats.summary.playedThroughRate,
        saves: stats.summary.saves,
        activity: stats.activity,
        topArtists: withShares(stats.topArtists, stats.summary.minutes),
        topTracks: stats.topTracks,
        genres: stats.genres,
        moods: stats.moods,
        moments: stats.moments,
      },
      firstPlay:
        firstRow && firstInfo
          ? {
              trackId: firstInfo.trackId,
              title: firstInfo.title,
              artistName: firstInfo.artistName,
              releaseId: firstInfo.releaseId,
              artworkUrl: firstInfo.artworkUrl,
              hasUploadedArtwork: firstInfo.hasUploadedArtwork,
              artworkRevision: firstInfo.artworkRevision,
              playedAt: firstRow.createdAt.toISOString(),
            }
          : null,
      soundtrack,
      support,
      making,
      earlyEar,
      dj: { sessions: djSessions, plays: plays.filter(isDjPlay).length },
    };
  }

  /** The most played track that can still be streamed, with up to four of its stems. */
  private async soundtrack(topTracks: YearRecap["listening"]["topTracks"]): Promise<RecapSoundtrack | null> {
    const top = topTracks.find((track) => track.available);
    if (!top) return null;
    const stems = await prisma.stem.findMany({
      where: { trackId: top.trackId, isCurrent: true },
      select: { id: true, type: true },
      orderBy: { id: "asc" },
    });
    return {
      trackId: top.trackId,
      title: top.title,
      artistName: top.artistName,
      releaseId: top.releaseId,
      artworkUrl: top.artworkUrl,
      hasUploadedArtwork: top.hasUploadedArtwork,
      artworkRevision: top.artworkRevision,
      stems: pickSoundtrackStems(stems),
    };
  }

  private async support(userId: string, range: Prisma.DateTimeFilter): Promise<YearRecap["support"]> {
    const wallet = await prisma.wallet.findUnique({
      where: { userId },
      select: { address: true, ownerAddress: true },
    });
    const addresses = [...new Set(
      [wallet?.address, wallet?.ownerAddress, userId]
        .filter((value): value is string => typeof value === "string" && ADDRESS_PATTERN.test(value))
        .map((value) => value.toLowerCase()),
    )];
    const [follows, purchases, showsBacked] = await Promise.all([
      prisma.artistFollow.findMany({
        where: { userId, createdAt: range },
        orderBy: { createdAt: "asc" },
        select: { artist: { select: { displayName: true } } },
      }),
      addresses.length === 0
        ? Promise.resolve([])
        : prisma.stemPurchase.findMany({
            where: {
              purchasedAt: range,
              OR: addresses.map((address) => ({
                buyerAddress: { equals: address, mode: Prisma.QueryMode.insensitive },
              })),
            },
            select: { listing: { select: { stem: { select: { track: { select: { release: { select: { artistId: true } } } } } } } } },
          }),
      prisma.showPledge.count({
        where: { userId, createdAt: range, status: { in: [...BACKED_PLEDGE_STATUSES] } },
      }),
    ]);
    const stemArtists = new Set(
      purchases
        .map((purchase) => purchase.listing.stem?.track.release.artistId)
        .filter((id): id is string => Boolean(id)),
    );
    return {
      followed: follows.length,
      followedArtists: distinctNames(follows.map((follow) => follow.artist.displayName)),
      stemsBought: purchases.length,
      stemArtists: stemArtists.size,
      showsBacked,
    };
  }

  private async making(userId: string, range: Prisma.DateTimeFilter): Promise<YearRecap["making"]> {
    const remixes = await prisma.remixProject.findMany({
      where: { creatorUserId: userId, createdAt: range },
      orderBy: { createdAt: "asc" },
      select: {
        status: true,
        publishedReleaseId: true,
        sourceTrack: { select: { artist: true, release: { select: releaseNameSelect } } },
      },
    });
    return {
      remixesStarted: remixes.length,
      remixesPublished: remixes.filter((remix) => remix.status === "published" || remix.publishedReleaseId).length,
      remixedArtists: distinctNames(
        remixes.map((remix) => releaseArtistName(remix.sourceTrack.release, remix.sourceTrack.artist)),
      ),
    };
  }

  /** New releases Resonate placed in front of this listener early, and that they then played. */
  private async earlyEar(
    userId: string,
    range: Prisma.DateTimeFilter,
    playedReleaseIds: Set<string>,
  ): Promise<YearRecap["earlyEar"]> {
    const exposures = await prisma.firstListenerExposure.findMany({
      where: { userId, placedAt: range },
      orderBy: { placedAt: "asc" },
      select: { releaseId: true },
    });
    const heard = exposures.map((row) => row.releaseId).filter((id) => playedReleaseIds.has(id));
    if (heard.length === 0) return { releases: 0, picks: [] };
    const releases = await prisma.release.findMany({
      where: { id: { in: heard.slice(0, EARLY_EAR_PICKS) } },
      select: {
        id: true,
        title: true,
        artworkUrl: true,
        artworkMimeType: true,
        artworkRevision: true,
        ...releaseNameSelect,
      },
    });
    const byId = new Map(releases.map((release) => [release.id, release]));
    return {
      releases: heard.length,
      picks: heard
        .slice(0, EARLY_EAR_PICKS)
        .map((id) => byId.get(id))
        .filter((release): release is NonNullable<typeof release> => Boolean(release))
        .map((release) => ({
          releaseId: release.id,
          releaseTitle: release.title,
          artistName: releaseArtistName(release),
          artworkUrl: release.artworkUrl,
          hasUploadedArtwork: Boolean(release.artworkMimeType),
          artworkRevision: release.artworkRevision,
        })),
    };
  }

  async getArtistRecap(
    userId: string,
    options: { year: number; artistId?: string; now?: Date },
  ): Promise<ArtistYearRecap> {
    const realNow = options.now ?? new Date();
    const artists = await prisma.artist.findMany({
      where: { OR: [{ userId }, { managementOwnerUserId: userId }] },
      orderBy: { displayName: "asc" },
      select: { id: true, displayName: true, imageUrl: true, userId: true },
    });
    const artist = options.artistId ? artists.find((row) => row.id === options.artistId) : artists[0];
    if (!artist) throw new NotFoundException("No artist profile on this account");

    const { from, to } = recapYearBounds(options.year, realNow);
    const range: Prisma.DateTimeFilter = { gte: from, lt: to };
    const tracks = await prisma.track.findMany({
      where: { release: { artistId: artist.id } },
      select: {
        id: true,
        title: true,
        release: {
          select: { id: true, title: true, artworkUrl: true, artworkMimeType: true, artworkRevision: true },
        },
      },
    });
    const trackIds = tracks.map((track) => track.id);
    const trackInfo = new Map<string, ArtistRecapTrack>(
      tracks.map((track) => [
        track.id,
        {
          trackId: track.id,
          title: track.title,
          releaseId: track.release.id,
          releaseTitle: track.release.title,
          artworkUrl: track.release.artworkUrl,
          hasUploadedArtwork: Boolean(track.release.artworkMimeType),
          artworkRevision: track.release.artworkRevision,
        },
      ]),
    );
    // The artist's own plays (and their manager's) are not listeners.
    const self = [...new Set([userId, artist.userId].filter((id): id is string => Boolean(id)))];
    const listenerWhere: Prisma.AgentSignalWhereInput = {
      trackId: { in: trackIds },
      userId: { notIn: self },
      createdAt: range,
    };

    const [rows, saves, releases, gained, total, stemsSold, remixes, firstListeners] = await Promise.all([
      trackIds.length === 0
        ? Promise.resolve([])
        : prisma.agentSignal.findMany({
            where: { ...listenerWhere, action: { in: [...PLAY_ACTIONS] } },
            orderBy: { createdAt: "desc" },
            take: ARTIST_PLAY_READ_CAP,
            select: { trackId: true, userId: true, action: true, metadata: true },
          }),
      trackIds.length === 0 ? Promise.resolve(0) : prisma.agentSignal.count({ where: { ...listenerWhere, action: "save" } }),
      prisma.release.count({ where: { artistId: artist.id, createdAt: range } }),
      prisma.artistFollow.count({ where: { artistId: artist.id, createdAt: range } }),
      prisma.artistFollow.count({ where: { artistId: artist.id, createdAt: { lt: to } } }),
      prisma.stemPurchase.count({
        where: { purchasedAt: range, listing: { stem: { track: { release: { artistId: artist.id } } } } },
      }),
      prisma.remixProject.findMany({
        where: {
          createdAt: range,
          creatorUserId: { notIn: self },
          OR: [
            { sourceTrack: { release: { artistId: artist.id } } },
            { secondarySourceTrack: { release: { artistId: artist.id } } },
          ],
        },
        select: { status: true, publishedReleaseId: true },
      }),
      prisma.firstListenerExposure.findMany({
        where: { placedAt: range, release: { artistId: artist.id }, userId: { notIn: self } },
        distinct: ["userId"],
        select: { userId: true },
      }),
    ]);

    const played = aggregateArtistPlays(rows, trackInfo);
    return {
      schemaVersion: ARTIST_YEAR_RECAP_SCHEMA_VERSION,
      year: options.year,
      years: recapYears(realNow),
      from: from.toISOString(),
      to: to.toISOString(),
      truncated: rows.length >= ARTIST_PLAY_READ_CAP,
      artist: { id: artist.id, name: artist.displayName, imageUrl: artist.imageUrl },
      artists: artists.map((row) => ({ id: row.id, name: row.displayName })),
      ...played,
      saves,
      releases,
      followers: { gained, total },
      stemsSold,
      remixes: {
        started: remixes.length,
        published: remixes.filter((remix) => remix.status === "published" || remix.publishedReleaseId).length,
      },
      firstListeners: hideSmallCount(firstListeners.length),
    };
  }

  // --- Year playlist ---------------------------------------------------------

  /** The listener's Resonance playlist for a year, if they saved it. */
  async getYearPlaylist(userId: string, year: number): Promise<ResonancePlaylistLink | null> {
    const row = await prisma.playlist.findUnique({ where: { userId_recapYear: { userId, recapYear: year } } });
    return row ? { playlistId: row.id, name: row.name, trackCount: row.trackIds.length } : null;
  }

  /**
   * Saves the year's most played songs as a playlist Resonate owns the content
   * of: "Resonance <year>", the listener's most played songs that can still be
   * streamed, most played first. Saving again refreshes it. The listener can't
   * rename it or change its songs (`assertEditablePlaylist`), but can move,
   * share or delete it.
   */
  async saveYearPlaylist(userId: string, year: number, now: Date = new Date()): Promise<ResonancePlaylistLink> {
    const { from, to } = recapYearBounds(year, now);
    const { resetAt } = await readListeningMemory(userId);
    const inYear: Prisma.DateTimeFilter =
      resetAt && resetAt >= from ? { gt: resetAt, lt: to } : { gte: from, lt: to };
    const counts = await prisma.agentSignal.groupBy({
      by: ["trackId"],
      where: { userId, action: { in: [...PLAY_ACTIONS] }, createdAt: inYear },
      _count: { trackId: true },
      orderBy: [{ _count: { trackId: "desc" } }, { trackId: "asc" }],
      take: YEAR_PLAYLIST_LIMIT * 3,
    });
    const tracks = await prisma.track.findMany({
      where: { id: { in: counts.map((row) => row.trackId) } },
      include: { release: { include: { artist: true, artistCredits: { select: { role: true, displayName: true }, orderBy: { sortOrder: "asc" } } } } },
    });
    const byId = new Map(tracks.map((track) => [track.id, track]));
    const playable = counts
      .map((row) => byId.get(row.trackId))
      .filter((track): track is NonNullable<typeof track> => Boolean(track))
      .filter((track) => classifyTrackAvailability(track).state === "available")
      .slice(0, YEAR_PLAYLIST_LIMIT);
    if (playable.length === 0) throw new NotFoundException("No songs from this year can be saved yet.");

    const name = `Resonance ${year}`;
    const trackIds = playable.map((track) => track.id);
    const playlist = await prisma.$transaction(async (tx) => {
      for (const track of playable) {
        const paths = catalogPathsFor({ releaseId: track.releaseId, trackId: track.id });
        await tx.libraryTrack.upsert({
          where: { userId_catalogTrackId: { userId, catalogTrackId: track.id } },
          create: {
            userId,
            catalogTrackId: track.id,
            source: "remote",
            title: track.title,
            artist: resolveCreditedArtistName({
              trackArtist: track.artist,
              credits: track.release.artistCredits,
              primaryArtist: track.release.primaryArtist,
              accountDisplayName: track.release.artist.displayName,
            }),
            album: track.release.title,
            remoteUrl: paths.streamPath,
            remoteArtworkUrl: paths.artworkPath,
          },
          update: {},
        });
      }
      return tx.playlist.upsert({
        where: { userId_recapYear: { userId, recapYear: year } },
        create: { userId, name, trackIds, kind: RESONANCE_PLAYLIST_KIND, recapYear: year },
        update: { name, trackIds },
      });
    });
    return { playlistId: playlist.id, name: playlist.name, trackCount: playlist.trackIds.length };
  }

  // --- Public links ---------------------------------------------------------

  private readonly publicCache = new Map<string, { at: number; recap: YearRecap }>();

  /** The listener's public link for a year, made on first ask and reused after. */
  async createShare(userId: string, year: number): Promise<ResonanceShareLink> {
    const existing = await prisma.resonanceShare.findUnique({ where: { userId_year: { userId, year } } });
    if (existing) return toShareLink(existing);
    try {
      const created = await prisma.resonanceShare.create({
        data: { userId, year, token: randomBytes(16).toString("base64url") },
      });
      return toShareLink(created);
    } catch (error) {
      // Two clicks at once: the other request made it, so return that one.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const row = await prisma.resonanceShare.findUnique({ where: { userId_year: { userId, year } } });
        if (row) return toShareLink(row);
      }
      throw error;
    }
  }

  async getShare(userId: string, year: number): Promise<ResonanceShareLink | null> {
    const row = await prisma.resonanceShare.findUnique({ where: { userId_year: { userId, year } } });
    return row ? toShareLink(row) : null;
  }

  /** Stops sharing: the link stops working at once on this instance. */
  async revokeShare(userId: string, year: number): Promise<{ revoked: boolean }> {
    const row = await prisma.resonanceShare.findUnique({ where: { userId_year: { userId, year } } });
    if (!row) return { revoked: false };
    await prisma.resonanceShare.delete({ where: { id: row.id } });
    this.publicCache.delete(row.token);
    return { revoked: true };
  }

  /**
   * What anyone holding a public link sees: the listener's year with the
   * personal details taken out (see `toPublicRecap`), and nothing that says
   * who the listener is.
   */
  async getPublicShare(token: string, now: Date = new Date()): Promise<YearRecap> {
    if (!SHARE_TOKEN_PATTERN.test(token)) throw new NotFoundException("This Resonance link doesn't exist.");
    const cached = this.publicCache.get(token);
    if (cached && now.getTime() - cached.at < PUBLIC_RECAP_CACHE_MS) return cached.recap;
    const row = await prisma.resonanceShare.findUnique({ where: { token } });
    if (!row) {
      this.publicCache.delete(token);
      throw new NotFoundException("This Resonance link doesn't exist.");
    }
    // Read as the listener lived it, not as the signed-out visitor: with a
    // restricted catalog the visitor's scope would drop every restricted
    // artist the listener played, and their counts and top lists with it.
    // Only tracks the listener actually played are read, and the public copy
    // keeps names and numbers only (no artwork, no audio).
    const recap = toPublicRecap(await runUnscoped(() => this.getRecap(row.userId, { year: row.year, now })));
    if (this.publicCache.size >= PUBLIC_RECAP_CACHE_LIMIT) {
      const oldest = this.publicCache.keys().next().value;
      if (oldest !== undefined) this.publicCache.delete(oldest);
    }
    this.publicCache.set(token, { at: now.getTime(), recap });
    return recap;
  }
}

function toShareLink(row: { token: string; year: number; createdAt: Date }): ResonanceShareLink {
  return { token: row.token, year: row.year, createdAt: row.createdAt.toISOString() };
}

/**
 * A play inside an AI DJ set. Browser playback signals never carry a `sessionId` (browser
 * sessions are analytics context, not Session rows), so the DJ set rides in the metadata's
 * `agentSessionId`; older or agent-side signals may still set `sessionId`.
 */
function isDjPlay(row: { sessionId: string | null; metadata: Prisma.JsonValue }): boolean {
  if (row.sessionId) return true;
  const metadata = row.metadata;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return false;
  const id = (metadata as Record<string, unknown>).agentSessionId;
  return typeof id === "string" && id.trim().length > 0;
}
