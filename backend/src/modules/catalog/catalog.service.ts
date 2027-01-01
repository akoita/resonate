import { ARTIST_ACCOUNT_WHERE } from "../artist/creator-profile";
import {
  BadRequestException, ForbiddenException,
  Injectable,
  type OnModuleInit,
  NotFoundException
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { EventBus } from "../shared/event_bus";
import { validateArtworkUpload } from "../shared/artwork-validation";
import { prisma } from "../../db/prisma";
import { toPrismaBytes } from "../../db/bytes";
import { hasReleaseManagementAccess } from "../management/management-access";
import { EncryptionService } from "../encryption/encryption.service";
import { StorageProvider } from "../storage/storage_provider";
import { UploadRightsRoutingService } from "../rights/upload-rights-routing.service";
import { withPublicAudioFeatures } from "./track-audio-features";
import { shapeTrackAbout } from "./track_about";
import { TrackNoteAssistant } from "./track_note_assistant";
import type { TrackNoteDraft } from "./track_note_assist";
import {
  checkTrackArtistNote,
  ownerTrackArtistNoteView,
  type OwnerTrackArtistNote,
} from "./track_artist_note";
import { ownerTrackIntroView } from "./track_artist_intro";
import {
  artistDescriptorContentHash,
  buildDescriptorInput,
  deterministicDescriptor,
  ownerDescriptorView,
  TRACK_DESCRIPTOR_VERSION,
  validateDescriptorCorrection,
} from "../descriptors/track_descriptor";
import {
  normalizeCreditName
} from "../shared/artist_attribution";
import {
  isOwnerEditableReleaseStatus,
  isReleaseStatus,
  OWNER_EDITABLE_RELEASE_STATUSES,
  RELEASE_STATUSES,
} from "./catalog_values";
import {
  AI_DISCLOSURE_VERSION,
  AI_BROWSE_DEFAULT_WHERE,
  AiDisclosureValidationError, normalizeAiDisclosureInput, type AiDisclosureInput
} from "./ai-disclosure.policy";
import { catalogScopeCacheTag } from "../../db/catalog_scope";
import {
  AI_DISCLOSURE_SELECT, PUBLIC_RELEASE_ROUTES, RELEASE_ARTIST_CREDITS_SELECT, normalizeMoodTags,
  normalizeTrackMetadataInput, withReleaseAiDisclosure
} from "./catalog-release-fields";
import type {
  ReleaseArtistCreditInput, RemixReleaseProvenance,
  RemixReleaseSource
} from "./catalog.types";
import {
  viewerShowsAiGeneratedMusic, getMostRestrictiveRoute,
  isPubliclyVisible
} from "./catalog-visibility";
import { syncReleaseArtistCredits } from "./catalog-artist-credits";
import { CatalogMcpSearch } from "./catalog-mcp-search";
import { CatalogAudio } from "./catalog-audio";
import { releaseHasOnlySourceAudio, lockManagedRelease } from "./catalog-release-access";
import { CatalogTrackDetails } from "./catalog-track-details";
import { CatalogReleaseRemoval } from "./catalog-release-removal";
import { CatalogUploadEvents } from "./catalog-upload-events";

@Injectable()
export class CatalogService implements OnModuleInit {
  private searchCache = new Map<
    string,
    { items: unknown[]; cachedAt: number }
  >();
  private readonly cacheTtlMs = 30_000;

  async reviewCreditIdentity(
    creditId: string,
    reviewerUserId: string,
    reviewerRole: string | undefined,
    artistId: unknown,
    note: unknown,
  ) {
    if (reviewerRole !== "admin" && reviewerRole !== "operator") {
      throw new ForbiddenException("Operator review is required");
    }
    if (typeof artistId !== "string" || !artistId.trim()) {
      throw new BadRequestException("An exact artist profile ID is required");
    }
    if (typeof note !== "string" || note.trim().length < 20 || note.trim().length > 1000) {
      throw new BadRequestException("Review note must be 20–1000 characters");
    }

    return prisma.$transaction(async (tx) => {
      const credit = await tx.releaseArtistCredit.findUnique({
        where: { id: creditId },
        select: { id: true, identityStatus: true },
      });
      if (!credit) {
        throw new NotFoundException("Release artist credit was not found");
      }
      if (credit.identityStatus !== "ambiguous") {
        throw new BadRequestException("Only ambiguous credits can be reviewed");
      }
      const artist = await tx.artist.findUnique({
        where: { id: artistId.trim() },
        select: { id: true, profileType: true, userId: true },
      });
      if (!artist) {
        throw new BadRequestException("Artist profile was not found");
      }
      if (artist.profileType !== "public_artist" || artist.userId !== null) {
        throw new BadRequestException("Credit identity must be a public artist profile");
      }
      const result = await tx.releaseArtistCredit.updateMany({
        where: { id: creditId, identityStatus: "ambiguous" },
        data: {
          artistId: artist.id,
          identityStatus: "reviewed",
          identityReviewedAt: new Date(),
          identityReviewerUserId: reviewerUserId,
          identityReviewNote: note.trim(),
        },
      });
      if (result.count !== 1) {
        throw new BadRequestException("Credit identity changed during review");
      }
      return tx.releaseArtistCredit.findUniqueOrThrow({
        where: { id: creditId },
        select: {
          id: true,
          releaseId: true,
          artistId: true,
          role: true,
          displayName: true,
          identityStatus: true,
          sortOrder: true,
        },
      });
    });
  }

  /** The drafting assistant (#2798); replaceable in tests. */
  trackNoteAssistant = new TrackNoteAssistant();

  private readonly mcpSearch: CatalogMcpSearch;

  private readonly audio: CatalogAudio;

  private readonly trackDetails: CatalogTrackDetails;

  private readonly releaseRemoval: CatalogReleaseRemoval;

  private readonly uploadEvents: CatalogUploadEvents;

  constructor(
    private readonly eventBus: EventBus,
    private readonly encryptionService: EncryptionService,
    private readonly storageProvider: StorageProvider,
    private readonly uploadRightsRoutingService: UploadRightsRoutingService,
  ) {
    this.mcpSearch = new CatalogMcpSearch();
    this.audio = new CatalogAudio(
      this.encryptionService,
      this.storageProvider,
    );
    this.trackDetails = new CatalogTrackDetails();
    this.releaseRemoval = new CatalogReleaseRemoval(
      () => this.clearCache(),
      this.eventBus,
      this.storageProvider,
    );
    this.uploadEvents = new CatalogUploadEvents(
      () => this.clearCache(),
      this.eventBus,
      (...args) => this.reconcileRemixSourceHolds(...args),
      this.uploadRightsRoutingService,
    );
  }

  activateAudioReplacement(...args: Parameters<CatalogUploadEvents["activateAudioReplacement"]>) {
    return this.uploadEvents.activateAudioReplacement(...args);
  }

  onModuleInit(...args: Parameters<CatalogUploadEvents["onModuleInit"]>) {
    return this.uploadEvents.onModuleInit(...args);
  }

  /**
   * The newest public releases (Home, the catalog). Fully AI-generated releases
   * are left out unless the caller opted in; one artist's releases
   * (`primaryArtist`) are always complete, because the listener went to them,
   * and management forms ask for everything with `includeAiGenerated`.
   */
  async listPublished(
    limit = 20,
    primaryArtist?: string,
    options: { includeAiGenerated?: boolean } = {},
  ): Promise<any[]> {
    const hideAiGenerated =
      !primaryArtist && !options.includeAiGenerated && !(await viewerShowsAiGeneratedMusic());
    const releases = await prisma.release.findMany({
      where: {
        status: { in: ['ready', 'published'] },
        AND: [
          {
            OR: [
              { rightsRoute: null },
              { rightsRoute: { in: PUBLIC_RELEASE_ROUTES } },
            ],
          },
          ...(hideAiGenerated ? [AI_BROWSE_DEFAULT_WHERE] : []),
          ...(primaryArtist
            ? [{
                OR: [
                  { primaryArtist: { equals: primaryArtist, mode: 'insensitive' as const } },
                  {
                    artistCredits: {
                      some: {
                        displayName: { equals: primaryArtist, mode: 'insensitive' as const },
                        role: { in: ["main", "primary"] },
                      },
                    },
                  },
                ],
              }]
            : []),
        ],
      },
      select: {
        id: true,
        artistId: true,
        title: true,
        status: true,
        processingError: true,
        type: true,
        primaryArtist: true,
        featuredArtists: true,
        genre: true,
        moods: true,
        label: true,
        releaseDate: true,
        explicit: true,
        createdAt: true,
        rightsRoute: true,
        rightsFlags: true,
        rightsReason: true,
        rightsPolicyVersion: true,
        rightsSourceType: true,
        rightsEvaluatedAt: true,
        artworkMimeType: true, // Useful for frontend to know, but DATA must be excluded
        artworkRevision: true,
        artist: {
          select: { id: true, displayName: true, userId: true, payoutAddress: true }
        },
        artistCredits: RELEASE_ARTIST_CREDITS_SELECT,
        tracks: {
          orderBy: { position: "asc" },
          select: {
            id: true,
            title: true,
            artist: true,
            position: true,
            explicit: true,
            isrc: true,
            createdAt: true,
            processingStatus: true,
            processingError: true,
            activeAudioRevision: true,
            pendingAudioRevision: true,
            audioReplacementStatus: true,
            audioReplacementError: true,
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
                checksum: true,
                durationSeconds: true,
                isEncrypted: true,
                encryptionMetadata: true,
                // Exclude data and mimeType (huge blobs)
                audioFeatures: true, // #1960: reduced to track-level measured features
              }
            }
          }
        }
      },
      orderBy: { createdAt: "desc" },
      take: limit,
    });

    const consolidated = await Promise.all(
      releases
        .filter((release) => release.type === "ai_generated" && releaseHasOnlySourceAudio(release))
        .map((release) => this.uploadEvents.consolidateAiDemucsDuplicate(release.id)),
    );

    if (consolidated.some(Boolean)) {
      return this.listPublished(limit, primaryArtist, options);
    }

    return releases
      .map((release) => ({
        ...release,
        tracks: release.tracks.map(withPublicAudioFeatures),
      }))
      .map(withReleaseAiDisclosure);
  }

  async createRelease(input: {
    userId: string;
    title: string;
    type?: string;
    primaryArtist?: string;
    featuredArtists?: string[];
    artistCredits?: ReleaseArtistCreditInput[];
    genre?: string;
    moods?: string[];
    label?: string;
    releaseDate?: string;
    explicit?: boolean;
    tracks?: Array<{
      title: string;
      position: number;
      explicit?: boolean;
      aiDisclosure: AiDisclosureInput;
    }>;
  }) {
    const artist = await prisma.artist.findFirst({
      where: { userId: input.userId, ...ARTIST_ACCOUNT_WHERE },
    });

    if (!artist) {
      throw new BadRequestException("User is not a registered artist");
    }

    const primaryArtist = input.primaryArtist?.trim() || artist.displayName;
    let normalizedTracks: Array<{
      title: string;
      position: number;
      explicit?: boolean;
      disclosure: ReturnType<typeof normalizeAiDisclosureInput>;
    }>;
    try {
      normalizedTracks = (input.tracks ?? []).map((track) => ({
        ...track,
        disclosure: normalizeAiDisclosureInput(track.aiDisclosure),
      }));
    } catch (error) {
      if (error instanceof AiDisclosureValidationError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }

    this.clearCache();
    const created = await prisma.$transaction(async (tx) => {
      const release = await tx.release.create({
        data: {
          artistId: artist.id,
          title: input.title,
          status: "draft",
          type: input.type ?? "single",
          primaryArtist,
          featuredArtists: input.featuredArtists?.join(", "),
          genre: input.genre,
          moods: normalizeMoodTags(input.moods),
          label: input.label,
          releaseDate: input.releaseDate ? new Date(input.releaseDate) : undefined,
          explicit: input.explicit ?? false,
          tracks: {
            create: normalizedTracks.map(t => ({
              title: t.title,
              position: t.position,
              explicit: t.explicit ?? false,
              artist: primaryArtist,
              aiDisclosureLevel: t.disclosure.level,
              aiContributionFacets: t.disclosure.facets,
              aiDisclosureSource: "artist",
              aiDisclosureVersion: AI_DISCLOSURE_VERSION,
              aiDeclaredAt: new Date(),
            }))
          }
        },
        select: {
          id: true,
          title: true,
          status: true,
          artworkRevision: true,
          tracks: {
            select: {
              id: true,
              title: true,
              position: true,
              ...AI_DISCLOSURE_SELECT,
            }
          }
        }
      });
      await syncReleaseArtistCredits(tx, {
        releaseId: release.id,
        managerArtistId: artist.id,
        primaryArtist,
        featuredArtists: input.featuredArtists,
        artistCredits: input.artistCredits,
      });
      return release;
    });
    for (const track of created.tracks) {
      this.eventBus.publish({
        eventName: "catalog.ai_disclosure_recorded",
        eventVersion: 1,
        occurredAt: track.aiDeclaredAt?.toISOString() ?? new Date().toISOString(),
        releaseId: created.id,
        trackId: track.id,
        level: track.aiDisclosureLevel as "NONE" | "PARTLY" | "ALL",
        source: "artist",
        facets: track.aiContributionFacets,
      });
    }
    return withReleaseAiDisclosure(created);
  }

  getTrack(...args: Parameters<CatalogTrackDetails["getTrack"]>) {
    return this.trackDetails.getTrack(...args);
  }

  /**
   * Flow facts for a list of tracks: measured tempo, key and energy, plus the
   * same ids ordered so the list flows. Only public, playable tracks have
   * facts; any other id is still kept in `order`, as unknown.
   */
  getTrackFlow(...args: Parameters<CatalogTrackDetails["getTrackFlow"]>) {
    return this.trackDetails.getTrackFlow(...args);
  }

  /**
   * "About this track" (#2771): grounded facts with their source. `null` when
   * the track is missing or not publicly visible (same rule as the player
   * actions). The pick note is read only for the signed-in listener it was
   * recorded for, and only for this track (optionally one session).
   */
  getTrackAbout(...args: Parameters<CatalogTrackDetails["getTrackAbout"]>) {
    return this.trackDetails.getTrackAbout(...args);
  }

  /**
   * The drafting assistant (#2798): a suggested note and mood tags for a track
   * of a release this user manages, from stored facts only. Nothing is saved;
   * the artist edits or accepts the draft in their editor.
   */
  async draftTrackArtistNote(releaseId: string, trackId: string, userId: string): Promise<TrackNoteDraft> {
    if (!(await hasReleaseManagementAccess(userId, releaseId, "track_metadata"))) {
      throw new ForbiddenException("Not authorized to edit this release");
    }
    const track = await prisma.track.findFirst({
      where: { id: trackId, releaseId },
      select: {
        id: true,
        title: true,
        artist: true,
        aiDisclosureLevel: true,
        descriptor: { select: { families: true, energyBand: true, vocal: true } },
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
            moods: true,
            artist: { select: { displayName: true } },
            artistCredits: RELEASE_ARTIST_CREDITS_SELECT,
          },
        },
      },
    });
    if (!track) throw new NotFoundException("Track not found for this release.");
    const about = shapeTrackAbout({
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
        artistSummary: null,
        credits: track.release.artistCredits.map((credit) => ({
          role: credit.role,
          displayName: credit.displayName,
          artistId: credit.artistId,
          identityStatus: credit.identityStatus,
        })),
      },
      originalStemAudioFeatures: track.stems[0]?.audioFeatures ?? null,
      pickNote: null,
      liveShow: null,
    });
    const descriptorEnergy = track.descriptor?.energyBand;
    const energy = about.energy.value
      ?? (descriptorEnergy === "low" || descriptorEnergy === "medium" || descriptorEnergy === "high" ? descriptorEnergy : null);
    return this.trackNoteAssistant.draft({
      title: track.title,
      releaseTitle: track.release.title,
      year: about.year.value,
      genre: about.genre.value,
      label: about.label.value,
      featuring: (about.artists.value ?? []).filter((artist) => artist.role === "featured").map((artist) => artist.name),
      tempoBpm: about.tempoBpm.value,
      key: about.key.value,
      energy,
      families: track.descriptor?.families ?? [],
      vocal: track.descriptor?.vocal ?? null,
      releaseMoods: track.release.moods,
    }, userId);
  }

  getPlayerTrackActions(...args: Parameters<CatalogTrackDetails["getPlayerTrackActions"]>) {
    return this.trackDetails.getPlayerTrackActions(...args);
  }

  async getRelease(releaseId: string, options?: { includeRestricted?: boolean }) {
    let release = await prisma.release.findUnique({
      where: { id: releaseId },
      select: {
        id: true,
        artistId: true,
        title: true,
        status: true,
        // #1793: surfaced so an artist (and a listener-facing read model) sees a
        // withdrawal rather than an opaque status string.
        withdrawnAt: true,
        withdrawalReason: true,
        sourceHoldReason: true,
        processingError: true,
        type: true,
        primaryArtist: true,
        featuredArtists: true,
        genre: true,
        moods: true,
        label: true,
        releaseDate: true,
        explicit: true,
        createdAt: true,
        rightsRoute: true,
        rightsFlags: true,
        rightsReason: true,
        rightsPolicyVersion: true,
        rightsSourceType: true,
        rightsEvaluatedAt: true,
        artworkMimeType: true,
        artworkRevision: true,
        artist: {
          // #2666: stemListing tells the release page whether the artist
          // chose to offer stems as collectibles.
          // #3163: catalogVisibility, with openToEveryone, lets the owner's
          // page say truthfully who can listen.
          select: { id: true, displayName: true, userId: true, stemListing: true, catalogVisibility: true }
        },
        openToEveryone: true,
        artistCredits: RELEASE_ARTIST_CREDITS_SELECT,
        tracks: {
          orderBy: { position: "asc" },
          select: {
            id: true,
            title: true,
            artist: true,
            position: true,
            explicit: true,
            isrc: true,
            createdAt: true,
            processingStatus: true,
            processingError: true,
            contentStatus: true,
            ...AI_DISCLOSURE_SELECT,
            // Remix lineage (#1196): source attribution + AI-provenance
            activeAudioRevision: true,
            pendingAudioRevision: true,
            audioReplacementStatus: true,
            audioReplacementError: true,
            // label for published remix releases.
            generationMetadata: true,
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
                storageProvider: true,
                // Exclude data
                audioFeatures: true, // #1960: reduced to track-level measured features
              }
            }
          }
        }
      }
    });

    if (!release) {
      return null;
    }

    if (release.type === "ai_generated" && releaseHasOnlySourceAudio(release)) {
      const consolidated = await this.uploadEvents.consolidateAiDemucsDuplicate(release.id);
      if (consolidated) {
        release = await prisma.release.findUnique({
          where: { id: releaseId },
          select: {
            id: true,
            artistId: true,
            title: true,
            status: true,
            withdrawnAt: true,
            withdrawalReason: true,
            sourceHoldReason: true,
            processingError: true,
            type: true,
            primaryArtist: true,
            featuredArtists: true,
            genre: true,
            moods: true,
            label: true,
            releaseDate: true,
            explicit: true,
            createdAt: true,
            rightsRoute: true,
            rightsFlags: true,
            rightsReason: true,
            rightsPolicyVersion: true,
            rightsSourceType: true,
            rightsEvaluatedAt: true,
            artworkMimeType: true,
            artworkRevision: true,
            artist: {
              select: { id: true, displayName: true, userId: true, stemListing: true, catalogVisibility: true }
            },
            openToEveryone: true,
            artistCredits: RELEASE_ARTIST_CREDITS_SELECT,
            tracks: {
              orderBy: { position: "asc" },
              select: {
                id: true,
                title: true,
                artist: true,
                position: true,
                explicit: true,
                isrc: true,
                createdAt: true,
                processingStatus: true,
                processingError: true,
                contentStatus: true,
                ...AI_DISCLOSURE_SELECT,
                // Remix lineage (#1196): keep parity with the primary select.
                activeAudioRevision: true,
                pendingAudioRevision: true,
                audioReplacementStatus: true,
                audioReplacementError: true,
                generationMetadata: true,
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
                    storageProvider: true,
                    audioFeatures: true,
                  }
                }
              }
            }
          }
        });
        if (!release) {
          return null;
        }
      }
    }

    if (!options?.includeRestricted && !isPubliclyVisible(release.rightsRoute)) {
      return null;
    }

    // Remix releases (#1196) carry source attribution + AI provenance from the
    // published track's lineage metadata, surfaced as a focused summary. The
    // raw generationMetadata blob is read only to derive that summary and is
    // then stripped — it holds internal fields (generation cost, prompts,
    // seed) that must never reach this unauthenticated public read.
    const remix = this.deriveRemixProvenance(release);
    const { tracks, ...rest } = release;
    const safeRelease = {
      ...rest,
      tracks: tracks.map(({ generationMetadata: _omit, ...track }) =>
        withPublicAudioFeatures(track),
      ),
    };
    return {
      ...withReleaseAiDisclosure(safeRelease),
      remix,
    };
  }

  private deriveRemixProvenance(release: {
    type: string;
    tracks?: Array<{ generationMetadata?: unknown }>;
  }): RemixReleaseProvenance | null {
    if (release.type !== "remix") return null;
    const lineage = release.tracks
      ?.map((track) => track.generationMetadata)
      .find(
        (metadata): metadata is Record<string, unknown> =>
          !!metadata &&
          typeof metadata === "object" &&
          (metadata as { kind?: unknown }).kind === "remix_publish",
      );
    if (!lineage) return null;
    const str = (key: string): string | null => {
      const value = lineage[key];
      return typeof value === "string" && value ? value : null;
    };
    const text = (value: unknown): string | null =>
      typeof value === "string" && value ? value : null;
    const sources: RemixReleaseSource[] = Array.isArray(lineage.sources)
      ? lineage.sources.flatMap((entry): RemixReleaseSource[] => {
          if (!entry || typeof entry !== "object") return [];
          const source = entry as Record<string, unknown>;
          const trackId = text(source.trackId);
          const role = source.role;
          if (!trackId || (role !== "lead" && role !== "secondary")) return [];
          return [
            {
              role,
              trackId,
              releaseId: text(source.releaseId),
              trackTitle: text(source.trackTitle),
              artistName: text(source.artistName),
            },
          ];
        })
      : [];
    return {
      attribution:
        str("attribution") ??
        `Remix of "${str("sourceTrackTitle") ?? "a track"}"${
          str("sourceArtistName") ? ` by ${str("sourceArtistName")}` : ""
        }`,
      sourceTrackId: str("sourceTrackId"),
      sourceReleaseId: str("sourceReleaseId"),
      sourceTrackTitle: str("sourceTrackTitle"),
      sourceArtistName: str("sourceArtistName"),
      grounding: str("grounding"),
      aiGenerated: lineage.aiGenerated === true,
      remixProjectId: str("remixProjectId"),
      ...(sources.length === 2 ? { sources } : {}),
    };
  }

  async getReleaseForUser(releaseId: string, userId: string) {
    if (!(await hasReleaseManagementAccess(userId, releaseId, "catalog_read"))) {
      return null;
    }
    const release = await this.getRelease(releaseId, { includeRestricted: true });
    if (!release) {
      return null;
    }

    // #2240: the generated descriptor tags are shown read-only to the people
    // who manage the release. This owner-scoped route is the only reader; the
    // public release responses never carry them.
    const descriptors = await prisma.trackDescriptor.findMany({
      where: { trackId: { in: (release.tracks ?? []).map((track) => track.id) } },
      select: {
        trackId: true,
        families: true,
        subGenres: true,
        tempoBand: true,
        energyBand: true,
        vocal: true,
        source: true,
      },
    });
    const byTrack = new Map(descriptors.map((row) => [row.trackId, ownerDescriptorView(row)]));
    // #2794: the artist's notes, with their status, for the note editor.
    const notes = await prisma.trackArtistNote.findMany({
      where: { trackId: { in: (release.tracks ?? []).map((track) => track.id) } },
      select: { trackId: true, text: true, status: true, updatedAt: true },
    });
    const noteByTrack = new Map(notes.map((row) => [row.trackId, ownerTrackArtistNoteView(row)]));
    // #2795: the artist's recorded intros, with their status.
    const intros = await prisma.trackArtistIntro.findMany({
      where: { trackId: { in: (release.tracks ?? []).map((track) => track.id) } },
      select: { trackId: true, status: true, durationMs: true, updatedAt: true },
    });
    const introByTrack = new Map(intros.map((row) => [row.trackId, ownerTrackIntroView(row)]));
    return {
      ...release,
      tracks: (release.tracks ?? []).map((track) => ({
        ...track,
        descriptor: byTrack.get(track.id) ?? null,
        artistNote: noteByTrack.get(track.id) ?? null,
        artistIntro: introByTrack.get(track.id) ?? null,
      })),
    };
  }

  async listByArtist(
    artistId: string,
    options?: { includeRestricted?: boolean; includeManagedCredits?: boolean },
  ) {
    const artist = await prisma.artist.findUnique({
      where: { id: artistId },
      select: { id: true },
    });

    if (!artist) {
      return [];
    }

    const andFilters: Prisma.ReleaseWhereInput[] = [];
    if (!options?.includeRestricted) {
      andFilters.push({ status: { in: ["ready", "published"] } });
      andFilters.push({
        OR: [
          { rightsRoute: null },
          { rightsRoute: { in: PUBLIC_RELEASE_ROUTES } },
        ],
      });
    }
    const ownershipFilter: Prisma.ReleaseWhereInput = options?.includeManagedCredits
      ? { artistId }
      : {
          artistCredits: {
            some: {
              artistId,
              role: { in: ["main", "primary"] },
              identityStatus: { not: "ambiguous" },
            },
          },
        };

    return this.listManagedReleaseRows({
      ...ownershipFilter,
      ...(andFilters.length > 0 ? { AND: andFilters } : {}),
    });
  }

  private async listManagedReleaseRows(where: Prisma.ReleaseWhereInput) {
    const releases = await prisma.release.findMany({
      where,
      select: {
        id: true,
        artistId: true,
        artist: {
          select: { id: true, displayName: true, userId: true }
        },
        artistCredits: RELEASE_ARTIST_CREDITS_SELECT,
        title: true,
        status: true,
        // #1793: surfaced so an artist (and a listener-facing read model) sees a
        // withdrawal rather than an opaque status string.
        withdrawnAt: true,
        withdrawalReason: true,
        sourceHoldReason: true,
        processingError: true,
        type: true,
        primaryArtist: true,
        featuredArtists: true,
        genre: true,
        moods: true,
        label: true,
        releaseDate: true,
        explicit: true,
        createdAt: true,
        rightsRoute: true,
        rightsFlags: true,
        rightsReason: true,
        rightsPolicyVersion: true,
        rightsSourceType: true,
        rightsEvaluatedAt: true,
        artworkMimeType: true,
        artworkRevision: true,
        tracks: {
          orderBy: { position: "asc" },
          select: {
            id: true,
            title: true,
            position: true,
            explicit: true,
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
                durationSeconds: true,
                isEncrypted: true,
                encryptionMetadata: true,
              }
            }
          }
        }
      },
      orderBy: { createdAt: "desc" },
    });
    return releases.map(withReleaseAiDisclosure);
  }

  async listByUserId(userId: string) {
    const now = new Date();
    return this.listManagedReleaseRows({
      OR: [
        { managementOwnerUserId: userId },
        {
          managementOwnerUserId: null,
          artist: { userId: { equals: userId, mode: "insensitive" } },
        },
        {
          managementGrants: {
            some: {
              granteeUserId: userId,
              status: "active",
              OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
              scopes: { hasSome: ["CATALOG_READ", "CATALOG_METADATA", "CATALOG_MEDIA", "TRACK_METADATA", "TRACK_AUDIO"] },
            },
          },
        },
      ],
    });
  }

  async updateRelease(
    releaseId: string,
    userId: string,
    input: Partial<{
      title: string;
      status: string;
      /** Post-hoc credited-artist correction (#1492). */
      primaryArtist: string;
      tracks: Array<{ id: string; aiDisclosure: AiDisclosureInput }>;
      /** Mood tags, for example the ones the drafting assistant suggested (#2798). */
      moods: string[];
    }>,
  ) {
    // Ownership check (same pattern as deleteRelease): only the release's
    // managing artist account can update it.
    const release = await prisma.release.findUnique({
      where: { id: releaseId },
      include: {
        artist: { select: { userId: true } },
        tracks: { select: { id: true } },
      },
    });
    if (!release) {
      throw new NotFoundException("Release not found");
    }
    const protectedCorrection = input.status !== undefined
      || input.primaryArtist !== undefined
      || (input.tracks?.length ?? 0) > 0;
    if (!(await hasReleaseManagementAccess(
      userId,
      releaseId,
      protectedCorrection ? "catalog_owner" : "catalog_metadata",
    ))) {
      throw new ForbiddenException("Not authorized to update this release");
    }

    if (input.status !== undefined && input.status !== release.status) {
      // The service is also called directly, so it checks the value itself (#2851).
      if (!isReleaseStatus(input.status)) {
        throw new BadRequestException(`status must be one of: ${RELEASE_STATUSES.join(", ")}.`);
      }
      // Processing, failure, withdrawal and merging are set by their own flows,
      // never by an edit: withdraw and restore have their own routes.
      if (!isOwnerEditableReleaseStatus(release.status) || !isOwnerEditableReleaseStatus(input.status)) {
        throw new BadRequestException(
          `An edit can only move a release between ${OWNER_EDITABLE_RELEASE_STATUSES.join(", ")}.`,
        );
      }
    }

    if (
      input.status !== undefined &&
      input.status !== release.status &&
      (release.status === "published" ||
        (release.status === "ready" && input.status !== "published"))
    ) {
      throw new BadRequestException(
        "Ready or published releases cannot return to an editable lifecycle state.",
      );
    }

    let disclosureCorrections: Array<{
      id: string;
      disclosure: ReturnType<typeof normalizeAiDisclosureInput>;
    }> = [];
    try {
      disclosureCorrections = (input.tracks ?? []).map((track) => ({
        id: track.id,
        disclosure: normalizeAiDisclosureInput(track.aiDisclosure),
      }));
    } catch (error) {
      if (error instanceof AiDisclosureValidationError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
    if (
      disclosureCorrections.length > 0 &&
      ["ready", "published"].includes(release.status)
    ) {
      throw new BadRequestException(
        "Published AI disclosures cannot be silently replaced; use the audited correction workflow.",
      );
    }
    const releaseTrackIds = new Set(release.tracks.map((track) => track.id));
    const unknownTrack = disclosureCorrections.find(
      (track) => !releaseTrackIds.has(track.id),
    );
    if (unknownTrack) {
      throw new BadRequestException(
        `Track ${unknownTrack.id} does not belong to this release.`,
      );
    }

    const data: { title?: string; status?: string; primaryArtist?: string; moods?: string[] } = {};
    if (input.title !== undefined) data.title = input.title;
    if (input.moods !== undefined) {
      if (!Array.isArray(input.moods) || input.moods.some((mood) => typeof mood !== "string" || mood.length > 40)) {
        throw new BadRequestException("moods must be a list of short tags.");
      }
      data.moods = normalizeMoodTags(input.moods);
    }
    if (input.status !== undefined) data.status = input.status;
    if (input.primaryArtist !== undefined) {
      if (typeof input.primaryArtist !== "string") {
        throw new BadRequestException("primaryArtist must be a string.");
      }
      const primaryArtist = normalizeCreditName(input.primaryArtist);
      if (!primaryArtist) {
        throw new BadRequestException(
          "primaryArtist must be a non-empty string.",
        );
      }
      if (primaryArtist.length > 200) {
        throw new BadRequestException(
          "primaryArtist must be at most 200 characters.",
        );
      }
      data.primaryArtist = primaryArtist;
    }

    this.clearCache();
    const declaredAt = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      await lockManagedRelease(tx, releaseId, userId, protectedCorrection ? "catalog_owner" : "catalog_metadata");
      for (const correction of disclosureCorrections) {
        await tx.track.update({
          where: { id: correction.id },
          data: {
            aiDisclosureLevel: correction.disclosure.level,
            aiContributionFacets: correction.disclosure.facets,
            aiDisclosureSource: "artist",
            aiDisclosureVersion: AI_DISCLOSURE_VERSION,
            aiDeclaredAt: declaredAt,
          },
        });
      }
      return tx.release.update({
        where: { id: releaseId },
        data,
        include: { tracks: true },
      });
    });
    for (const correction of disclosureCorrections) {
      this.eventBus.publish({
        eventName: "catalog.ai_disclosure_recorded",
        eventVersion: 1,
        occurredAt: declaredAt.toISOString(),
        releaseId,
        trackId: correction.id,
        level: correction.disclosure.level as "NONE" | "PARTLY" | "ALL",
        source: "artist",
        facets: correction.disclosure.facets,
      });
    }
    return withReleaseAiDisclosure(updated);
  }

  /** Update only the editable title and explicit flag on one managed track. */
  async updateTrackMetadata(
    releaseId: string,
    trackId: string,
    userId: string,
    input: unknown,
  ) {
    const data = normalizeTrackMetadataInput(input);
    const updated = await prisma.$transaction(async (tx) => {
      await lockManagedRelease(tx, releaseId, userId, "track_metadata");
      const track = await tx.track.findFirst({
        where: { id: trackId, releaseId },
        select: { id: true },
      });
      if (!track) throw new NotFoundException("Track not found for this release.");
      return tx.track.update({ where: { id: track.id }, data });
    });
    this.clearCache();
    return updated;
  }

  /**
   * Correct a track's generated descriptor tags (#2292): the release owner, or
   * a manager holding the track-metadata scope, replaces the track's genre
   * families and sub-genres, from the controlled vocabulary only. Tempo,
   * energy and vocal bands are measured and are kept as they are. The row is
   * stored with `source: "artist"`, which the tagger and the backfill never
   * overwrite, and `catalog.updated` re-embeds the track so the correction
   * reaches retrieval.
   */
  async updateTrackDescriptor(
    releaseId: string,
    trackId: string,
    userId: string,
    input: { families?: unknown; subGenres?: unknown },
  ) {
    const row = await prisma.$transaction(async (tx) => {
      await lockManagedRelease(tx, releaseId, userId, "track_metadata");
      const track = await tx.track.findFirst({
        where: { id: trackId, releaseId },
        select: {
          title: true,
          release: { select: { genre: true, title: true } },
          stems: {
            where: { isCurrent: true, type: "original" },
            select: { audioFeatures: true },
            take: 1,
          },
          descriptor: true,
        },
      });
      if (!track) throw new NotFoundException("Track not found for this release.");
      const checked = validateDescriptorCorrection(input ?? {}, track.descriptor?.subGenres ?? []);
      if (!checked.ok) throw new BadRequestException(checked.errors);
      // A track never tagged has no stored bands yet: take the measured ones.
      const base = track.descriptor ?? deterministicDescriptor(
        buildDescriptorInput({
          title: track.title,
          genre: track.release.genre,
          releaseTitle: track.release.title,
          audioFeatures: track.stems[0]?.audioFeatures,
        }),
      );
      const data = {
        version: TRACK_DESCRIPTOR_VERSION,
        families: checked.value.families,
        subGenres: checked.value.subGenres,
        tempoBand: base.tempoBand,
        energyBand: base.energyBand,
        vocal: base.vocal,
        source: "artist",
        model: null,
        contentHash: artistDescriptorContentHash(checked.value),
      };
      return tx.trackDescriptor.upsert({
        where: { trackId },
        create: { trackId, ...data },
        update: data,
      });
    });
    this.eventBus.publish({
      eventName: "catalog.updated",
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      trackId,
      status: "descriptor_corrected",
      version: TRACK_DESCRIPTOR_VERSION,
    });
    return ownerDescriptorView(row);
  }

  /**
   * Withdraw a release from streaming (#1793).
   *
   * Withdrawal removes a licence to stream, not a purchase. The release row and
   * every reference to it survive: buyers keep downloading stems they bought
   * (that path authorizes against StemPurchase and never reads release status),
   * and libraries and playlists keep their entries, shown as unavailable.
   *
   * The pre-withdrawal status is recorded so restore puts the release back where
   * it was — restoring a published release to "ready" would silently unpublish it.
   */
  withdrawRelease(...args: Parameters<CatalogReleaseRemoval["withdrawRelease"]>) {
    return this.releaseRemoval.withdrawRelease(...args);
  }

  /**
   * Restore a withdrawn release (#1793).
   *
   * Every library and playlist reference lights back up automatically because
   * nothing was ever repointed or deleted — the status flip is the whole
   * mechanism. The release returns to the status it held before withdrawal.
   */
  restoreRelease(...args: Parameters<CatalogReleaseRemoval["restoreRelease"]>) {
    return this.releaseRemoval.restoreRelease(...args);
  }

  /**
   * Hold or restore the published remixes of sources whose state changed
   * (#2601). Announces each change and drops the catalogue caches.
   */
  reconcileRemixSourceHolds(...args: Parameters<CatalogReleaseRemoval["reconcileRemixSourceHolds"]>) {
    return this.releaseRemoval.reconcileRemixSourceHolds(...args);
  }

  /** Serialize catalog edits with management transfers before rechecking authority. */
  /**
   * Write or replace the artist's note on one track (#2794): the release
   * owner, or a manager holding the track-metadata scope. A note an operator
   * removed is replaced by the new one, which is active again.
   */
  async setTrackArtistNote(
    releaseId: string,
    trackId: string,
    userId: string,
    input: { text?: unknown; assisted?: unknown },
  ): Promise<OwnerTrackArtistNote> {
    const row = await prisma.$transaction(async (tx) => {
      await lockManagedRelease(tx, releaseId, userId, "track_metadata");
      const track = await tx.track.findFirst({ where: { id: trackId, releaseId }, select: { id: true } });
      if (!track) throw new NotFoundException("Track not found for this release.");
      const checked = checkTrackArtistNote(input?.text);
      if (!checked.ok) throw new BadRequestException(checked.error);
      const data = {
        text: checked.text,
        authorUserId: userId,
        assisted: input?.assisted === true,
        status: "active",
        removedAt: null,
      };
      return tx.trackArtistNote.upsert({
        where: { trackId: track.id },
        create: { trackId: track.id, ...data },
        update: data,
        select: { text: true, status: true, updatedAt: true },
      });
    });
    return ownerTrackArtistNoteView(row);
  }

  /** The artist removes their own note (#2794). Removing no note is a no-op. */
  async deleteTrackArtistNote(releaseId: string, trackId: string, userId: string): Promise<{ removed: boolean }> {
    return prisma.$transaction(async (tx) => {
      await lockManagedRelease(tx, releaseId, userId, "track_metadata");
      const track = await tx.track.findFirst({ where: { id: trackId, releaseId }, select: { id: true } });
      if (!track) throw new NotFoundException("Track not found for this release.");
      const { count } = await tx.trackArtistNote.deleteMany({ where: { trackId: track.id } });
      return { removed: count > 0 };
    });
  }

  /**
   * An operator takes an artist note down after a report (#2794). The note
   * stops showing everywhere at once; the artist sees it as removed and can
   * write a new one.
   */
  async removeTrackArtistNoteByOperator(trackId: string): Promise<{ removed: boolean }> {
    // Who removed it is recorded by the route's admin audit event.
    const { count } = await prisma.trackArtistNote.updateMany({
      where: { trackId, status: "active" },
      data: { status: "removed", removedAt: new Date() },
    });
    return { removed: count > 0 };
  }

  deleteRelease(...args: Parameters<CatalogReleaseRemoval["deleteRelease"]>) {
    return this.releaseRemoval.deleteRelease(...args);
  }

  async updateReleaseArtwork(releaseId: string, userId: string, artwork: { buffer: Buffer, mimetype: string }) {
    const release = await prisma.release.findUnique({
      where: { id: releaseId },
      include: { artist: true }
    });

    if (!release) throw new BadRequestException("Release not found");
    if (!(await hasReleaseManagementAccess(userId, releaseId, "catalog_media"))) {
      throw new BadRequestException("Not authorized to update this release");
    }

    const validatedArtwork = validateArtworkUpload(artwork, { field: "Artwork" });

    const updated = await prisma.$transaction(async (tx) => {
      await lockManagedRelease(tx, releaseId, userId, "catalog_media");
      return tx.release.update({
        where: { id: releaseId },
        data: {
          artworkData: toPrismaBytes(artwork.buffer),
          artworkMimeType: validatedArtwork.mimeType,
          artworkRevision: { increment: 1 },
        },
        select: { id: true, artworkMimeType: true, artworkRevision: true },
      });
    });

    this.clearCache();
    return {
      success: true,
      id: updated.id,
      artworkRevision: updated.artworkRevision,
      artworkUrl: `/catalog/releases/${releaseId}/artwork/v${updated.artworkRevision}`,
    };
  }

  async search(
    query: string,
    filters?: { stemType?: string; hasIpnft?: boolean; limit?: number }
  ) {
    const cacheKey = JSON.stringify({
      query,
      scope: catalogScopeCacheTag(),
      stemType: filters?.stemType ?? null,
      hasIpnft: filters?.hasIpnft ?? null,
      limit: filters?.limit ?? null,
    });
    const cached = this.searchCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < this.cacheTtlMs) {
      return { items: cached.items };
    }
    const cappedLimit = Math.min(Math.max(filters?.limit ?? 50, 1), 100);

    // Search releases by title OR tracks by title
    const items = await prisma.release.findMany({
      where: {
        AND: [
          {
            OR: [
              { title: { contains: query, mode: "insensitive" } },
              { primaryArtist: { contains: query, mode: "insensitive" } },
              { featuredArtists: { contains: query, mode: "insensitive" } },
              { artistCredits: { some: { displayName: { contains: query, mode: "insensitive" } } } },
              { tracks: { some: { title: { contains: query, mode: "insensitive" } } } },
              { tracks: { some: { artist: { contains: query, mode: "insensitive" } } } }
            ],
          },
          {
            OR: [
              { rightsRoute: null },
              { rightsRoute: { in: PUBLIC_RELEASE_ROUTES } },
            ],
          },
        ],
        status: "ready",
      },
      select: {
        id: true,
        artistId: true,
        title: true,
        status: true,
        type: true,
        primaryArtist: true,
        featuredArtists: true,
        genre: true,
        moods: true,
        label: true,
        releaseDate: true,
        explicit: true,
        createdAt: true,
        artworkMimeType: true,
        artworkRevision: true,
        artist: {
          select: { id: true, displayName: true }
        },
        artistCredits: RELEASE_ARTIST_CREDITS_SELECT,
        tracks: {
          orderBy: { position: "asc" },
          select: {
            id: true,
            title: true,
            position: true,
            explicit: true,
            ...AI_DISCLOSURE_SELECT,
            stems: {
              where: { isCurrent: true },
              select: {
                id: true,
                type: true,
                uri: true,
                durationSeconds: true,
                isEncrypted: true,
                encryptionMetadata: true,
              }
            }
          }
        }
      },
      take: cappedLimit,
    });

    const normalizedItems = items.map(withReleaseAiDisclosure);
    this.searchCache.set(cacheKey, { items: normalizedItems, cachedAt: Date.now() });
    return { items: normalizedItems };
  }

  searchMcpCatalog(...args: Parameters<CatalogMcpSearch["searchMcpCatalog"]>) {
    return this.mcpSearch.searchMcpCatalog(...args);
  }

  /** Absolute URL of the artist's public page, for MCP cards (#2809). */
  buildMcpArtistDeeplink(...args: Parameters<CatalogMcpSearch["buildMcpArtistDeeplink"]>) {
    return this.mcpSearch.buildMcpArtistDeeplink(...args);
  }

  /**
   * Absolute URL of the catalog page for a credited artist name, for MCP cards
   * when no single artist profile stands behind the credit (web `catalogArtistHref`).
   */
  buildMcpArtistCreditDeeplink(...args: Parameters<CatalogMcpSearch["buildMcpArtistCreditDeeplink"]>) {
    return this.mcpSearch.buildMcpArtistCreditDeeplink(...args);
  }

  /** Absolute URL of the listener's Resonance (year in review) page, for MCP cards. */
  buildMcpResonanceDeeplink(...args: Parameters<CatalogMcpSearch["buildMcpResonanceDeeplink"]>) {
    return this.mcpSearch.buildMcpResonanceDeeplink(...args);
  }

  /** Absolute URL of a listener's playlist page, for MCP cards. */
  buildMcpPlaylistDeeplink(...args: Parameters<CatalogMcpSearch["buildMcpPlaylistDeeplink"]>) {
    return this.mcpSearch.buildMcpPlaylistDeeplink(...args);
  }

  /**
   * Artwork served by this API from stored bytes, as an absolute URL, or null
   * when the release has none. MCP cards load images only from this origin.
   */
  buildMcpStoredArtworkUrl(...args: Parameters<CatalogMcpSearch["buildMcpStoredArtworkUrl"]>) {
    return this.mcpSearch.buildMcpStoredArtworkUrl(...args);
  }

  /** Origin MCP card artwork is served from. */
  mcpApiOrigin(...args: Parameters<CatalogMcpSearch["mcpApiOrigin"]>) {
    return this.mcpSearch.mcpApiOrigin(...args);
  }

  buildMcpReleaseDeeplink(...args: Parameters<CatalogMcpSearch["buildMcpReleaseDeeplink"]>) {
    return this.mcpSearch.buildMcpReleaseDeeplink(...args);
  }

  async getReleaseArtwork(releaseId: string, _artworkRevision?: string) {
    const release = await prisma.release.findUnique({
      where: { id: releaseId },
      select: { artworkData: true, artworkMimeType: true, artworkRevision: true, rightsRoute: true },
    });
    if (!release || !release.artworkData || !isPubliclyVisible(release.rightsRoute)) {
      return null;
    }
    if (!this.isReadableArtworkRevision(_artworkRevision, release.artworkRevision)) {
      return null;
    }
    return { data: release.artworkData, mimeType: release.artworkMimeType || "image/jpeg" };
  }

  async getReleaseArtworkForUser(releaseId: string, userId: string, _artworkRevision?: string) {
    const release = await prisma.release.findUnique({
      where: { id: releaseId },
      select: {
        artworkData: true,
        artworkMimeType: true,
        artworkRevision: true,
        artist: {
          select: { userId: true },
        },
      },
    });

    if (!release || !release.artworkData || !(await hasReleaseManagementAccess(userId, releaseId, "catalog_read"))) {
      return null;
    }

    if (!this.isReadableArtworkRevision(_artworkRevision, release.artworkRevision)) {
      return null;
    }

    return {
      data: release.artworkData,
      mimeType: release.artworkMimeType || "image/jpeg",
    };
  }

  private isReadableArtworkRevision(requested: string | undefined, current: number): boolean {
    if (requested === undefined) return true;
    if (!/^[1-9]\d*$/.test(requested)) return false;
    const parsed = Number(requested);
    return Number.isSafeInteger(parsed) && parsed <= current;
  }

  getTrackStreamForUser(...args: Parameters<CatalogAudio["getTrackStreamForUser"]>) {
    return this.audio.getTrackStreamForUser(...args);
  }

  /** The owner's track rendition (#2661), when one exists and they manage the release. */
  resolveOwnerTrackRendition(...args: Parameters<CatalogAudio["resolveOwnerTrackRendition"]>) {
    return this.audio.resolveOwnerTrackRendition(...args);
  }

  getTrackStream(...args: Parameters<CatalogAudio["getTrackStream"]>) {
    return this.audio.getTrackStream(...args);
  }

  /**
   * The stem whose streaming rendition plays for a track (#2661), with the
   * same withdrawal and rights gating as the original stream path. The
   * preference order is unchanged: original, master, first unencrypted.
   */
  resolveTrackStreamStem(...args: Parameters<CatalogAudio["resolveTrackStreamStem"]>) {
    return this.audio.resolveTrackStreamStem(...args);
  }

  /**
   * A stem the public blob and preview routes may play (#2661): current, not
   * withdrawn, streaming allowed. Callers serve its rendition only.
   */
  resolvePublicStreamStem(...args: Parameters<CatalogAudio["resolvePublicStreamStem"]>) {
    return this.audio.resolvePublicStreamStem(...args);
  }

  getStemBlob(...args: Parameters<CatalogAudio["getStemBlob"]>) {
    return this.audio.getStemBlob(...args);
  }

  /**
   * The archive audio of a stem, decrypted when needed, for internal work only
   * (the streaming rendition transcode, #2661). Never send it to a listener.
   */
  loadStemArchiveAudio(...args: Parameters<CatalogAudio["loadStemArchiveAudio"]>) {
    return this.audio.loadStemArchiveAudio(...args);
  }

  getStemPreview(...args: Parameters<CatalogAudio["getStemPreview"]>) {
    return this.audio.getStemPreview(...args);
  }

  private clearCache() {
    this.searchCache.clear();
  }

  /** Drops cached search results after a change made outside this service (#1976). */
  invalidateCache() {
    this.clearCache();
  }

  /**
   * Whether a track may be heard by anyone (#2795): its release is published,
   * the track is not quarantined or removed, and its rights route is publicly
   * visible. Used to serve artist intros.
   */
  async isTrackPubliclyPlayable(trackId: string): Promise<boolean> {
    const track = await prisma.track.findUnique({
      where: { id: trackId },
      select: { contentStatus: true, rightsRoute: true, release: { select: { status: true, rightsRoute: true } } },
    });
    if (!track || track.release.status !== "published" || track.contentStatus !== "clean") return false;
    return isPubliclyVisible(getMostRestrictiveRoute(track.rightsRoute, track.release.rightsRoute));
  }
}
