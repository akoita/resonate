import { LicenseType } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { withPublicAudioFeatures } from "./track-audio-features";
import { shapeTrackAbout, type TrackAbout } from "./track_about";
import {
  orderForFlow,
  trackFlowFacts,
  type TrackFlowFacts,
  type TrackFlowResponse,
} from "./track_flow";
import { toAiDisclosureRecord } from "./ai-disclosure.policy";
import {
  ABOUT_RELEASE_STATUSES,
  AI_DISCLOSURE_SELECT,
  PLAYER_ACTION_LABELS,
  RELEASE_ARTIST_CREDITS_SELECT,
  publicArtistCreditName,
  sanitizeRecommendationReasons,
  withNormalizedAiDisclosure,
} from "./catalog-release-fields";
import type { PlayerTrackActionsResponse } from "./catalog.types";
import {
  pledgeOpenCampaignWhere,
  getMostRestrictiveRoute,
  isPubliclyVisible,
} from "./catalog-visibility";

/** What the player and the track pages show about one track. */
export class CatalogTrackDetails {
  async getTrack(trackId: string) {
    const track = await prisma.track.findUnique({
      where: { id: trackId },
      select: {
        id: true,
        releaseId: true,
        title: true,
        // The credited artist (#1492): the track's own credit and the release credits.
        artist: true,
        position: true,
        explicit: true,
        isrc: true,
        createdAt: true,
        processingStatus: true,
        processingError: true,
        contentStatus: true,
        ...AI_DISCLOSURE_SELECT,
        rightsRoute: true,
        rightsFlags: true,
        rightsReason: true,
        rightsPolicyVersion: true,
        rightsEvaluatedAt: true,
        stems: {
          where: { isCurrent: true },
          select: {
            id: true,
            type: true,
            uri: true,
            ipnftId: true,
            durationSeconds: true,
            isEncrypted: true,
            encryptionMetadata: true,
            // Exclude data
            audioFeatures: true, // #1960: reduced to track-level measured features
          }
        },
        release: {
          select: {
            id: true,
            title: true,
            primaryArtist: true,
            processingError: true,
            rightsRoute: true,
            rightsFlags: true,
            rightsReason: true,
            rightsPolicyVersion: true,
            rightsSourceType: true,
            rightsEvaluatedAt: true,
            artworkMimeType: true,
            artworkRevision: true,
            artist: { select: { id: true, displayName: true, userId: true } },
            artistCredits: RELEASE_ARTIST_CREDITS_SELECT,
          }
        },
        artistIntro: { select: { durationMs: true, status: true } },
      }
    });

    if (!track) {
      return null;
    }

    const effectiveRoute = getMostRestrictiveRoute(
      track.rightsRoute,
      track.release.rightsRoute,
    );
    if (!isPubliclyVisible(effectiveRoute)) {
      return null;
    }

    // Only the length of an active intro is public (#2796): the AI DJ uses it
    // to know there is one to play. Removed intros, and who recorded them, stay out.
    const { artistIntro, ...rest } = track;
    const introDurationMs = artistIntro?.status === "active" ? artistIntro.durationMs : null;
    return { ...withNormalizedAiDisclosure(withPublicAudioFeatures(rest)), introDurationMs };
  }

  /**
   * Flow facts for a list of tracks: measured tempo, key and energy, plus the
   * same ids ordered so the list flows. Only public, playable tracks have
   * facts; any other id is still kept in `order`, as unknown.
   */
  async getTrackFlow(trackIds: readonly string[]): Promise<TrackFlowResponse> {
    const rows = await prisma.track.findMany({
      where: {
        id: { in: [...trackIds] },
        contentStatus: "clean",
        release: { status: "published", withdrawnAt: null },
      },
      select: {
        id: true,
        rightsRoute: true,
        release: { select: { rightsRoute: true } },
        stems: {
          where: { isCurrent: true, type: "original" },
          select: { audioFeatures: true },
          take: 1,
        },
      },
    });
    const factsById = new Map<string, TrackFlowFacts>();
    for (const row of rows) {
      // The same rule as public playback: nothing about a track the public cannot hear.
      if (!isPubliclyVisible(getMostRestrictiveRoute(row.rightsRoute, row.release.rightsRoute))) continue;
      factsById.set(row.id, trackFlowFacts(row.id, row.stems[0]?.audioFeatures));
    }
    return {
      tracks: trackIds.flatMap((trackId) => factsById.get(trackId) ?? []),
      order: orderForFlow(trackIds, factsById),
    };
  }

  /**
   * "About this track" (#2771): grounded facts with their source. `null` when
   * the track is missing or not publicly visible (same rule as the player
   * actions). The pick note is read only for the signed-in listener it was
   * recorded for, and only for this track (optionally one session).
   */
  async getTrackAbout(
    trackId: string,
    options?: { userId?: string; sessionId?: string },
  ): Promise<TrackAbout | null> {
    const track = await prisma.track.findUnique({
      where: { id: trackId },
      select: {
        id: true,
        title: true,
        artist: true,
        aiDisclosureLevel: true,
        rightsRoute: true,
        artistNote: { select: { text: true, status: true } },
        artistIntro: { select: { durationMs: true, status: true } },
        stems: {
          where: { isCurrent: true, type: "original" },
          select: { audioFeatures: true },
          take: 1,
        },
        release: {
          select: {
            id: true,
            title: true,
            artistId: true,
            primaryArtist: true,
            featuredArtists: true,
            genre: true,
            label: true,
            releaseDate: true,
            rightsRoute: true,
            status: true,
            artist: { select: { displayName: true, summary: true } },
            artistCredits: RELEASE_ARTIST_CREDITS_SELECT,
          },
        },
      },
    });
    if (!track) return null;
    // Only released music (live or withdrawn by its artist) has public facts;
    // a release still being prepared answers like a missing one.
    if (!ABOUT_RELEASE_STATUSES.has(track.release.status)) return null;
    if (!isPubliclyVisible(getMostRestrictiveRoute(track.rightsRoute, track.release.rightsRoute))) {
      return null;
    }

    const showWhere = pledgeOpenCampaignWhere(track.release.artistCredits, track.release.artistId);
    // A pick note belongs to one DJ session: without the session the track was
    // picked in, the panel does not claim the DJ picked it.
    const [pickNote, liveShow] = await Promise.all([
      options?.userId && options.sessionId
        ? prisma.agentPickNote.findFirst({
            where: {
              userId: options.userId,
              license: { trackId: track.id, sessionId: options.sessionId },
            },
            orderBy: { createdAt: "desc" },
            select: { explanation: true, curatedBy: true },
          })
        : Promise.resolve(null),
      showWhere
        ? prisma.showCampaign.findFirst({
            where: { ...showWhere, deadline: { gt: new Date() } },
            orderBy: { createdAt: "desc" },
            select: { id: true, slug: true, title: true, city: true, country: true },
          })
        : Promise.resolve(null),
    ]);

    return shapeTrackAbout({
      id: track.id,
      title: track.title,
      trackArtist: track.artist,
      aiDisclosureLevel: track.aiDisclosureLevel,
      release: {
        id: track.release.id,
        title: track.release.title,
        artistId: track.release.artistId,
        primaryArtist: track.release.primaryArtist,
        featuredArtists: track.release.featuredArtists,
        genre: track.release.genre,
        label: track.release.label,
        releaseDate: track.release.releaseDate,
        artistDisplayName: track.release.artist?.displayName ?? null,
        artistSummary: track.release.artist?.summary ?? null,
        credits: track.release.artistCredits.map((credit) => ({
          role: credit.role,
          displayName: credit.displayName,
          artistId: credit.artistId,
          identityStatus: credit.identityStatus,
          artistSummary: credit.artist?.summary ?? null,
        })),
      },
      originalStemAudioFeatures: track.stems[0]?.audioFeatures ?? null,
      pickNote,
      liveShow,
      trackNote: track.artistNote?.status === "active" ? track.artistNote.text : null,
      introDurationMs: track.artistIntro?.status === "active" ? track.artistIntro.durationMs : null,
    });
  }

  async getPlayerTrackActions(
    trackId: string,
    options?: { recommendationReasons?: string[]; userId?: string },
  ): Promise<PlayerTrackActionsResponse | null> {
    const track = await prisma.track.findUnique({
      where: { id: trackId },
      select: {
        id: true,
        title: true,
        explicit: true,
        processingStatus: true,
        contentStatus: true,
        ...AI_DISCLOSURE_SELECT,
        rightsRoute: true,
        stems: {
          where: { isCurrent: true },
          select: {
            id: true,
            type: true,
            nftMint: {
              select: {
                tokenId: true,
                chainId: true,
                remixable: true,
              },
            },
          },
        },
        release: {
          select: {
            id: true,
            title: true,
            artistId: true,
            primaryArtist: true,
            genre: true,
            moods: true,
            status: true,
            rightsRoute: true,
            artist: { select: { displayName: true } },
            artistCredits: RELEASE_ARTIST_CREDITS_SELECT,
          },
        },
      },
    });

    if (!track) {
      return null;
    }

    const effectiveRoute = getMostRestrictiveRoute(
      track.rightsRoute,
      track.release.rightsRoute,
    );
    if (!isPubliclyVisible(effectiveRoute)) {
      return null;
    }

    const now = new Date();
    const activeListings = await prisma.stemListing.findMany({
      where: {
        stem: { trackId: track.id },
        status: "active",
        amount: { gt: 0 },
        expiresAt: { gt: now },
        licenseType: { in: [LicenseType.personal, LicenseType.remix, LicenseType.commercial] },
      },
      select: {
        listingId: true,
        chainId: true,
        tokenId: true,
        stemId: true,
        licenseType: true,
      },
      orderBy: { listedAt: "desc" },
    });

    const publicStemCount = track.stems.length;
    const mintedStems = track.stems.filter((stem) => stem.nftMint);
    const licenseTypes = Array.from(new Set(activeListings.map((listing) => listing.licenseType)));
    const hasRemixListing = activeListings.some((listing) => listing.licenseType === LicenseType.remix);
    const hasRemixableMint = track.stems.some((stem) => stem.nftMint?.remixable);
    const safeRecommendationReasons = sanitizeRecommendationReasons(options?.recommendationReasons);
    const savedLibraryTrack = options?.userId
      ? await prisma.libraryTrack.findUnique({
          where: {
            userId_catalogTrackId: {
              userId: options.userId,
              catalogTrackId: track.id,
            },
          },
          select: { id: true },
        })
      : null;
    const campaignWhere = pledgeOpenCampaignWhere(track.release.artistCredits, track.release.artistId);
    const activeCampaign = campaignWhere
      ? await prisma.showCampaign.findFirst({
          where: campaignWhere,
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            slug: true,
            title: true,
            city: true,
            goalAmountUnits: true,
            raisedAmountUnits: true,
            confirmedPledgeCount: true,
          },
        })
      : null;
    const campaignGoal = Number(activeCampaign?.goalAmountUnits ?? 0);
    const campaignRaised = Number(activeCampaign?.raisedAmountUnits ?? 0);
    const campaignProgressPct =
      Number.isFinite(campaignGoal) && campaignGoal > 0 && Number.isFinite(campaignRaised)
        ? Math.min(100, Math.round((campaignRaised / campaignGoal) * 100))
        : 0;

    return {
      track: {
        id: track.id,
        title: track.title,
        releaseId: track.release.id,
        releaseTitle: track.release.title,
        artistId: track.release.artistId,
        artistName: publicArtistCreditName(track.release),
        genre: track.release.genre,
        moods: track.release.moods,
        aiDisclosure: toAiDisclosureRecord(track),
      },
      ...(safeRecommendationReasons.length
        ? {
            recommendation: {
              summary: safeRecommendationReasons.join(" · "),
              reasons: safeRecommendationReasons,
            },
          }
        : {}),
      library: options?.userId
        ? { saved: Boolean(savedLibraryTrack), libraryTrackId: savedLibraryTrack?.id ?? null }
        : null,
      actions: [
        {
          key: "save",
          label: PLAYER_ACTION_LABELS.save,
          status: "available",
          metadata: { trackId: track.id, releaseId: track.release.id },
        },
        {
          key: "add_to_playlist",
          label: PLAYER_ACTION_LABELS.add_to_playlist,
          status: "available",
          metadata: { trackId: track.id, releaseId: track.release.id },
        },
        publicStemCount > 0
          ? {
              key: "inspect_stems",
              label: PLAYER_ACTION_LABELS.inspect_stems,
              status: "available",
              // The release page lists every stem of the track; a single
              // `/stem/<tokenId>` page leads with Remix Studio instead, which
              // is the Remix action's job, not "Inspect stems".
              href: `/release/${track.release.id}`,
              metadata: {
                stemCount: publicStemCount,
                mintedStemCount: mintedStems.length,
                stemTypes: Array.from(new Set(track.stems.map((stem) => stem.type))).slice(0, 12),
              },
            }
          : {
              key: "inspect_stems",
              label: PLAYER_ACTION_LABELS.inspect_stems,
              status: "disabled",
              reason: "No public stems are available for this track.",
            },
        activeListings.length > 0 && track.aiDisclosureLevel !== "ALL"
          ? {
              key: "buy_license",
              label: PLAYER_ACTION_LABELS.buy_license,
              status: "available",
              href: "/crates?tab=stems",
              metadata: {
                listingCount: activeListings.length,
                licenseTypes,
                firstListingId: activeListings[0].listingId.toString(),
                chainId: activeListings[0].chainId,
              },
            }
          : {
              key: "buy_license",
              label: PLAYER_ACTION_LABELS.buy_license,
              status: "disabled",
              // Fully AI-generated music is never sold or licensed (ADR-BM-4
              // AI policy), so say that rather than "no licence yet".
              reason: track.aiDisclosureLevel === "ALL"
                ? "Fully AI-generated music is free to play and share, and never sold or licensed."
                : "No active stem license is available.",
            },
        hasRemixListing || hasRemixableMint
          ? {
              key: "remix",
              label: PLAYER_ACTION_LABELS.remix,
              status: "available",
              href: hasRemixListing ? "/crates?tab=stems" : `/release/${track.release.id}`,
              metadata: {
                source: hasRemixListing ? "marketplace_listing" : "stem_nft_metadata",
                hasRemixListing,
              },
            }
          : {
              key: "remix",
              label: PLAYER_ACTION_LABELS.remix,
              status: "disabled",
              reason: "Remix rights are not available for this track.",
            },
        {
          key: "artist_room",
          label: PLAYER_ACTION_LABELS.artist_room,
          status: "planned",
          reason: "Artist rooms are not open for this track yet.",
        },
        {
          key: "shows_campaign",
          label: PLAYER_ACTION_LABELS.shows_campaign,
          ...(activeCampaign
            ? {
                status: "available" as const,
                href: `/shows/${activeCampaign.slug}`,
                metadata: {
                  campaignId: activeCampaign.id,
                  slug: activeCampaign.slug,
                  title: activeCampaign.title,
                  city: activeCampaign.city,
                  progressPct: campaignProgressPct,
                  backerCount: activeCampaign.confirmedPledgeCount,
                },
              }
            : {
                status: "disabled" as const,
                reason: "No live campaign for this artist right now.",
              }),
        },
        {
          key: "collect_drop",
          label: PLAYER_ACTION_LABELS.collect_drop,
          status: "planned",
          reason: "No active drop is available for this track.",
        },
      ],
    };
  }
}
