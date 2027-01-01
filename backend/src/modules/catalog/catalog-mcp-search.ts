import {
  MCP_ENERGY_MOODS,
  mcpEnergyAsk,
  mcpFitsAWholeWord,
  mcpSearchTerms,
  mcpTermScore,
} from "./mcp_search_terms";
import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { resolveCreditedArtistId, resolveCreditedArtistName } from "../shared/artist_attribution";
import { PLAYABLE_TRACK_WHERE } from "./track-availability";
import { deriveReleaseAiDisclosureSummary } from "./ai-disclosure.policy";
import {
  AI_DISCLOSURE_SELECT,
  MCP_SEARCH_TRACKS_PER_RELEASE,
  MCP_TERM_CANDIDATES_MAX,
  PUBLIC_RELEASE_WHERE,
  RELEASE_ARTIST_CREDITS_SELECT,
  mcpTextMatch,
  publicArtistCreditName,
} from "./catalog-release-fields";
import type { McpCatalogSearchItem } from "./catalog.types";

/** The catalog as assistants see it: search results and links back to the site. */
export class CatalogMcpSearch {
  async searchMcpCatalog(
    query: string,
    limit = 10,
  ): Promise<{ items: McpCatalogSearchItem[]; matchedBy?: string }> {
    const trimmedQuery = query.trim();
    const cappedLimit = Math.min(Math.max(limit, 1), 25);
    const now = new Date();
    const publicReleaseWhere: Prisma.ReleaseWhereInput = PUBLIC_RELEASE_WHERE;
    const mcpSelect = {
      id: true,
      title: true,
      primaryArtist: true,
      genre: true,
      moods: true,
      releaseDate: true,
      artworkUrl: true,
      artworkMimeType: true,
      artworkRevision: true,
      artist: {
        select: { displayName: true },
      },
      artistCredits: RELEASE_ARTIST_CREDITS_SELECT,
      tracks: {
        select: {
          id: true,
          title: true,
          artist: true,
          ...AI_DISCLOSURE_SELECT,
          stems: {
            where: { isCurrent: true },
            select: {
              listings: {
                where: {
                  status: "active",
                  amount: { gt: 0n },
                  expiresAt: { gt: now },
                },
                select: { id: true },
                take: 1,
              },
            },
          },
        },
      },
    } satisfies Prisma.ReleaseSelect;

    // The whole phrase first, as typed.
    const releases = await prisma.release.findMany({
      where: {
        ...publicReleaseWhere,
        ...(trimmedQuery ? { AND: [mcpTextMatch(trimmedQuery)] } : {}),
      },
      select: mcpSelect,
      orderBy: { createdAt: "desc" },
      take: cappedLimit,
    });

    // When the phrase finds nothing, each meaningful word, ranked by how many
    // words a release fits (#2853): "find some calm electronic music" finds
    // releases tagged calm and electronic. A phrase that matches stays exact.
    const terms = mcpSearchTerms(trimmedQuery);
    const phraseIsOneTerm = terms.length === 1 && terms[0] === mcpSearchTerms(trimmedQuery.replace(/\s+/g, ""))[0];
    if (releases.length === 0 && terms.length > 0 && !phraseIsOneTerm) {
      // Releases that fit every word come first, however old; then any word, ranked.
      const allTerms = terms.length > 1
        ? await prisma.release.findMany({
            where: { ...publicReleaseWhere, AND: terms.map((term) => mcpTextMatch(term)) },
            select: mcpSelect,
            orderBy: { createdAt: "desc" },
            take: cappedLimit,
          })
        : [];
      const anyTerm = allTerms.length < cappedLimit
        ? await prisma.release.findMany({
            where: {
              ...publicReleaseWhere,
              id: { notIn: allTerms.map((release) => release.id) },
              AND: [{ OR: terms.map((term) => mcpTextMatch(term)) }],
            },
            select: mcpSelect,
            orderBy: { createdAt: "desc" },
            take: MCP_TERM_CANDIDATES_MAX,
          })
        : [];
      // A request for a feel ("something calm for a late evening") keeps only
      // releases that carry one of its words whole, so "late" inside
      // "Chocolate" does not stand in for the measured answer below.
      const feelAsked = mcpEnergyAsk(trimmedQuery) !== null;
      const candidates = [...allTerms, ...anyTerm].filter((release) =>
        !feelAsked ||
        mcpFitsAWholeWord(
          [
            release.title,
            release.genre ?? "",
            ...release.moods,
            release.primaryArtist ?? "",
            ...release.artistCredits.map((credit) => credit.displayName ?? ""),
            ...release.tracks.flatMap((track) => [track.title, track.artist ?? ""]),
          ],
          terms,
        ),
      );
      const ranked = candidates
        .map((release, order) => ({
          release,
          order,
          score: mcpTermScore(
            {
              title: release.title,
              genre: release.genre,
              moods: release.moods,
              names: [
                release.primaryArtist ?? "",
                ...release.artistCredits.map((credit) => credit.displayName ?? ""),
              ],
            },
            terms,
          ),
        }))
        .sort((a, b) => b.score - a.score || a.order - b.order);
      releases.push(...ranked.slice(0, cappedLimit).map((entry) => entry.release));
    }

    // Still nothing: a word about how the music should feel ("calm", "for the
    // gym") is answered from the moods artists chose that say the same, then
    // from each track's measured energy. Music generated from a prompt is left
    // out, as in recommendations.
    const energyAsk = releases.length === 0 ? mcpEnergyAsk(trimmedQuery) : null;
    const energyMoods = energyAsk ? [...MCP_ENERGY_MOODS[energyAsk.band]] : [];
    const notGenerated: Prisma.TrackWhereInput = { aiDisclosureLevel: { not: "ALL" } };
    const energyTrackWhere: Prisma.TrackWhereInput | null = energyAsk
      ? { descriptor: { is: { energyBand: energyAsk.band } }, ...notGenerated }
      : null;
    if (energyAsk && energyTrackWhere) {
      const tagged = energyMoods.length
        ? await prisma.release.findMany({
            where: {
              ...publicReleaseWhere,
              moods: { hasSome: energyMoods },
              tracks: { some: { AND: [PLAYABLE_TRACK_WHERE, notGenerated] } },
            },
            select: mcpSelect,
            orderBy: { createdAt: "desc" },
            take: cappedLimit,
          })
        : [];
      const measured = tagged.length < cappedLimit
        ? await prisma.release.findMany({
            where: {
              ...publicReleaseWhere,
              id: { notIn: tagged.map((release) => release.id) },
              tracks: { some: { AND: [PLAYABLE_TRACK_WHERE, energyTrackWhere] } },
            },
            select: mcpSelect,
            orderBy: { createdAt: "desc" },
            take: cappedLimit - tagged.length,
          })
        : [];
      releases.push(...tagged, ...measured);
    }
    const byEnergy = energyAsk !== null && releases.length > 0;
    /** The artist's mood that put a release in an energy answer, when one did. */
    const energyMoodOf = (release: { moods: string[] }) =>
      byEnergy ? release.moods.find((mood) => energyMoods.includes(mood)) ?? null : null;
    const taggedIds = releases.filter((release) => energyMoodOf(release)).map((release) => release.id);

    const playable = releases.length
      ? await prisma.track.findMany({
          where: {
            AND: [
              PLAYABLE_TRACK_WHERE,
              { releaseId: { in: releases.map((r) => r.id) } },
              // An energy answer lists a tagged release whole, and otherwise
              // only the tracks measured at that level.
              ...(byEnergy && energyTrackWhere
                ? [{ OR: [{ releaseId: { in: taggedIds }, ...notGenerated }, energyTrackWhere] }]
                : []),
            ],
          },
          orderBy: [{ releaseId: "asc" }, { position: "asc" }],
          select: { id: true, title: true, artist: true, releaseId: true },
        })
      : [];
    const tracksByRelease = new Map<string, typeof playable>();
    for (const track of playable) {
      const list = tracksByRelease.get(track.releaseId) ?? [];
      if (list.length < MCP_SEARCH_TRACKS_PER_RELEASE) list.push(track);
      tracksByRelease.set(track.releaseId, list);
    }

    const energyReason = (release: { moods: string[] }) => {
      if (!byEnergy || !energyAsk) return null;
      const mood = energyMoodOf(release);
      return mood
        ? `The artist tagged it ${mood}; you asked for "${energyAsk.word}".`
        : `Measured as ${energyAsk.band} energy; you asked for "${energyAsk.word}".`;
    };

    return {
      ...(byEnergy && energyAsk ? { matchedBy: `measured_energy:${energyAsk.band}` } : {}),
      items: releases.map((release) => ({
        ...(energyReason(release) ? { reason: energyReason(release) as string } : {}),
        id: release.id,
        title: release.title,
        artist: publicArtistCreditName(release),
        artistId: resolveCreditedArtistId({
          credits: release.artistCredits,
          primaryArtist: release.primaryArtist,
          accountDisplayName: release.artist?.displayName,
        }),
        genre: release.genre,
        moods: release.moods,
        releaseDate: release.releaseDate?.toISOString() ?? null,
        artworkUrl: this.buildMcpArtworkUrl(release),
        artworkRevision: release.artworkRevision,
        trackCount: release.tracks.length,
        licensable: release.tracks.some((track) =>
          track.stems.some((stem) => stem.listings.length > 0),
        ),
        aiDisclosure: deriveReleaseAiDisclosureSummary(release.tracks),
        deeplink: this.buildMcpReleaseDeeplink(release.id),
        tracks: (tracksByRelease.get(release.id) ?? []).map((track) => ({
          id: track.id,
          title: track.title,
          // The credited artist (#1492): the track's own credit, else the release's.
          artist:
            resolveCreditedArtistName({
              trackArtist: track.artist,
              credits: release.artistCredits,
              primaryArtist: release.primaryArtist,
              accountDisplayName: release.artist?.displayName,
            }) || "Unknown Artist",
        })),
      })),
    };
  }

  private buildMcpArtworkUrl(release: {
    id: string;
    artworkUrl: string | null;
    artworkMimeType: string | null;
  }): string | null {
    if (release.artworkUrl) {
      return this.toAbsoluteUrl(
        release.artworkUrl,
        process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 3000}`,
      );
    }

    if (!release.artworkMimeType) {
      return null;
    }

    return this.toAbsoluteUrl(
      `/catalog/releases/${encodeURIComponent(release.id)}/artwork`,
      process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 3000}`,
    );
  }

  /** Absolute URL of the artist's public page, for MCP cards (#2809). */
  buildMcpArtistDeeplink(artistId: string): string {
    return this.toAbsoluteUrl(
      `/artist/${encodeURIComponent(artistId)}`,
      process.env.FRONTEND_URL || "http://localhost:3001",
    );
  }

  /**
   * Absolute URL of the catalog page for a credited artist name, for MCP cards
   * when no single artist profile stands behind the credit (web `catalogArtistHref`).
   */
  buildMcpArtistCreditDeeplink(name: string): string {
    return this.toAbsoluteUrl(
      `/catalog/artists/${encodeURIComponent(name)}`,
      process.env.FRONTEND_URL || "http://localhost:3001",
    );
  }

  /** Absolute URL of the listener's Resonance (year in review) page, for MCP cards. */
  buildMcpResonanceDeeplink(year: number): string {
    return this.toAbsoluteUrl(`/resonance?year=${year}`, process.env.FRONTEND_URL || "http://localhost:3001");
  }

  /** Absolute URL of a listener's playlist page, for MCP cards. */
  buildMcpPlaylistDeeplink(playlistId: string): string {
    return this.toAbsoluteUrl(
      `/playlist/${encodeURIComponent(playlistId)}`,
      process.env.FRONTEND_URL || "http://localhost:3001",
    );
  }

  /**
   * Artwork served by this API from stored bytes, as an absolute URL, or null
   * when the release has none. MCP cards load images only from this origin.
   */
  buildMcpStoredArtworkUrl(release: { id: string; artworkMimeType: string | null }): string | null {
    if (!release.artworkMimeType) return null;
    return this.toAbsoluteUrl(`/catalog/releases/${encodeURIComponent(release.id)}/artwork`, this.mcpApiOrigin());
  }

  /** Origin MCP card artwork is served from. */
  mcpApiOrigin(): string {
    const base = process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 3000}`;
    try {
      return new URL(base).origin;
    } catch {
      return base;
    }
  }

  buildMcpReleaseDeeplink(releaseId: string): string {
    return this.toAbsoluteUrl(
      `/release/${encodeURIComponent(releaseId)}`,
      process.env.FRONTEND_URL || "http://localhost:3001",
    );
  }

  private toAbsoluteUrl(pathOrUrl: string, baseUrl: string): string {
    try {
      return new URL(pathOrUrl, baseUrl).toString();
    } catch {
      return pathOrUrl;
    }
  }
}
