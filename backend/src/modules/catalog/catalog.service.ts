import { ARTIST_ACCOUNT_WHERE } from "../artist/creator-profile";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, type OnModuleInit, NotFoundException } from "@nestjs/common";
import { MCP_ENERGY_MOODS, mcpEnergyAsk, mcpFitsAWholeWord, mcpSearchTerms, mcpTermScore, moodSpellings } from "./mcp_search_terms";
import { LicenseType, Prisma, type AiDisclosureLevel, type Artist, type ShowArtistAuthorityStatus } from "@prisma/client";
import { EventBus } from "../shared/event_bus";
import { validateArtworkUpload } from "../shared/artwork-validation";
import { prisma } from "../../db/prisma";
import { bytesToBuffer, toPrismaBytes } from "../../db/bytes";
import { hasReleaseManagementAccess } from "../management/management-access";
import { EncryptionService } from "../encryption/encryption.service";
import { StorageProvider } from "../storage/storage_provider";
import {
  assertSafeLocalFilename,
  resolveLocalStorageUri,
} from "../storage/storage_uri_policy";
import {
  type CatalogTrackStatusEvent,
  type IpNftMintedEvent,
  type StemsFailedEvent,
  type StemsProcessedEvent,
  type StemsUploadedEvent,
} from "../../events/event_types";
import { UploadRightsRoutingService } from "../rights/upload-rights-routing.service";
import { withPublicAudioFeatures } from "./track-audio-features";
import { shapeTrackAbout, type TrackAbout } from "./track_about";
import { orderForFlow, trackFlowFacts, type TrackFlowFacts, type TrackFlowResponse } from "./track_flow";
import { TrackNoteAssistant } from "./track_note_assistant";
import type { TrackNoteDraft } from "./track_note_assist";
import { checkTrackArtistNote, ownerTrackArtistNoteView, type OwnerTrackArtistNote } from "./track_artist_note";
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
  compareRouteSeverity,
  getUploadRightsActions,
  type UploadRightsRoute,
} from "../rights/upload-rights-policy";
import {
  normalizeCreditName,
  resolveCreditedArtistId,
  resolveCreditedArtistName,
} from "../shared/artist_attribution";
import {
  PLAYABLE_TRACK_WHERE,
  RELEASE_STATUS_WITHDRAWN,
  WITHDRAWABLE_RELEASE_STATUSES,
} from "./track-availability";
import {
  isOwnerEditableReleaseStatus,
  isReleaseStatus,
  OWNER_EDITABLE_RELEASE_STATUSES,
  RELEASE_STATUSES,
} from "./catalog_values";
import {
  AI_DISCLOSURE_VERSION,
  AI_BROWSE_DEFAULT_WHERE,
  AiDisclosureValidationError,
  deriveReleaseAiDisclosureSummary,
  normalizeAiDisclosureInput,
  toAiDisclosureRecord,
  type AiDisclosureInput,
} from "./ai-disclosure.policy";
import { DEFAULT_SEPARATION_MODEL, isPaidLosslessStem } from "../shared/stem-source";
import type { ArtistRemixConsentUpdatedEvent } from "../../events/event_types";
import {
  currentSourceHoldReason,
  reconcileAndAnnounceRemixSourceHolds,
  type RemixSourceHoldReason,
  type RemixSourceHoldScope,
} from "./remix-source-hold";

const SOURCE_HOLD_RESTORE_MESSAGES: Record<RemixSourceHoldReason, string> = {
  source_removed: "The original track was taken down, so this remix can't be restored.",
  source_under_review: "The original track is under review, so this remix can't be restored yet.",
  source_consent_revoked: "The original artist has switched off remixing, so this remix can't be restored for now.",
  source_withdrawn: "The original release is withdrawn from streaming, so this remix can't be restored for now.",
};
import { remixDraftStorageUris } from "../remix/remix-draft-storage";
import type { RemixDraftSourceRemovedEvent } from "../../events/event_types";

/** An unpublished remix project removed with its source release (#2600). */
type RemovedRemixDraft = Pick<
  RemixDraftSourceRemovedEvent,
  "remixProjectId" | "creatorId" | "sourceTrackId" | "projectTitle" | "sourceTrackTitle"
>;

const RELEASE_HAS_PUBLISHED_REMIXES = {
  code: "release_has_remixes",
  message: "Published remixes are built on this release, so it can't be deleted.",
} as const;
import { lossyPreviewFor } from "../shared/stem-preview";
import { catalogScopeCacheTag, currentCatalogScope } from "../../db/catalog_scope";

export const PUBLIC_RELEASE_ROUTES: UploadRightsRoute[] = [
  "LIMITED_MONITORING",
  "STANDARD_ESCROW",
  "TRUSTED_FAST_PATH",
];
const SOURCE_STEM_TYPES = new Set(["original", "master"]);

/**
 * The `source` columns of a stem the ingestion worker produced (#1976): a
 * separated stem names its model; the full-mix rows (`original`, `master`) have
 * no source. Official stems are written by OfficialStemsService, never here.
 */
function workerStemSourceColumns(stemType: string, modelVersion: string | null | undefined) {
  if (SOURCE_STEM_TYPES.has(String(stemType || "").toLowerCase())) {
    return { source: null, separationModel: null };
  }
  return {
    source: "separated" as const,
    separationModel: modelVersion?.trim() || DEFAULT_SEPARATION_MODEL,
  };
}
// Mirrors AUTHORIZED_STATUSES in ../shows/shows.service.ts; keep local to avoid importing service internals.
const PLEDGE_OPEN_ARTIST_AUTHORITY_STATUSES: ShowArtistAuthorityStatus[] = [
  "artist_authorized",
  "trusted_source_authorized",
];

/** Source attribution + AI provenance for a published remix release (#1196). */
export type RemixReleaseProvenance = {
  attribution: string;
  sourceTrackId: string | null;
  sourceReleaseId: string | null;
  sourceTrackTitle: string | null;
  sourceArtistName: string | null;
  grounding: string | null;
  aiGenerated: boolean;
  remixProjectId: string | null;
  /**
   * Mashups (#2560): both sources, the leading track first, so the release
   * page credits and links both artists. Absent for a single-source remix.
   */
  sources?: RemixReleaseSource[];
};

/** One source of a published mashup (#2560). */
export type RemixReleaseSource = {
  role: "lead" | "secondary";
  trackId: string;
  releaseId: string | null;
  trackTitle: string | null;
  artistName: string | null;
};

type AudioRange = { start: number; end: number; total: number };
type AudioPayload = { data: Buffer; mimeType?: string | null; range?: AudioRange };
type AudioRequestOptions = { includeRestricted?: boolean; range?: string };

const STREAMABLE_STEM_SELECT = {
  id: true,
  type: true,
  source: true,
  isEncrypted: true,
  storageProvider: true,
  streamUri: true,
  streamMimeType: true,
} as const;

export type StreamableStemRecord = {
  id: string;
  type: string;
  source: "separated" | "official" | null;
  isEncrypted: boolean;
  storageProvider: string;
  streamUri: string | null;
  streamMimeType: string | null;
};
type ReleaseArtistCreditInput = {
  artistId?: string | null;
  displayName?: string | null;
  role: string;
  sortOrder?: number;
};

type AiDisclosureDbFields = {
  aiDisclosureLevel: AiDisclosureLevel;
  aiContributionFacets: string[];
  aiDisclosureSource: string;
  aiDisclosureVersion: string | null;
  aiDeclaredAt: Date | null;
};

function withNormalizedAiDisclosure<T extends AiDisclosureDbFields>(track: T) {
  const {
    aiDisclosureLevel: _level,
    aiContributionFacets: _facets,
    aiDisclosureSource: _source,
    aiDisclosureVersion: _version,
    aiDeclaredAt: _declaredAt,
    ...rest
  } = track;
  return { ...rest, aiDisclosure: toAiDisclosureRecord(track) };
}

function withReleaseAiDisclosure<
  T extends { tracks: Array<AiDisclosureDbFields> },
>(release: T) {
  return {
    ...release,
    tracks: release.tracks.map(withNormalizedAiDisclosure),
    aiDisclosure: deriveReleaseAiDisclosureSummary(release.tracks),
  };
}

const RELEASE_ARTIST_CREDITS_SELECT = {
  orderBy: [{ sortOrder: "asc" as const }, { role: "asc" as const }],
  select: {
    id: true,
    releaseId: true,
    artistId: true,
    role: true,
    displayName: true,
    identityStatus: true,
    sortOrder: true,
    artist: {
      select: {
        id: true,
        displayName: true,
        profileType: true,
        claimStatus: true,
        imageUrl: true,
        summary: true,
      },
    },
  },
};

const AI_DISCLOSURE_SELECT = {
  aiDisclosureLevel: true,
  aiContributionFacets: true,
  aiDisclosureSource: true,
  aiDisclosureVersion: true,
  aiDeclaredAt: true,
} as const;

/** Fields describing where a release sits in the #1793 withdrawal lifecycle. */
const RELEASE_WITHDRAWAL_SELECT = {
  id: true,
  title: true,
  status: true,
  statusBeforeWithdrawal: true,
  withdrawnAt: true,
  withdrawalReason: true,
  sourceHoldReason: true,
} as const;

/** Response of the withdraw/restore routes. */
export type ReleaseWithdrawalState = {
  releaseId: string;
  title: string;
  status: string;
  /** Where restore will put it back; null once restored. */
  statusBeforeWithdrawal: string | null;
  withdrawnAt: Date | null;
  withdrawalReason: string | null;
  /**
   * Set when the platform holds a published remix because its source stopped
   * being remixable (#2601). The owner cannot restore it while it is set.
   */
  sourceHoldReason: string | null;
  /** True when the release was already in the requested state (no-op call). */
  alreadyInState: boolean;
};

function toWithdrawalState(
  release: {
    id: string;
    title: string;
    status: string;
    statusBeforeWithdrawal: string | null;
    withdrawnAt: Date | null;
    withdrawalReason: string | null;
    sourceHoldReason: string | null;
  },
  options: { alreadyInState: boolean },
): ReleaseWithdrawalState {
  return {
    releaseId: release.id,
    title: release.title,
    status: release.status,
    statusBeforeWithdrawal: release.statusBeforeWithdrawal,
    withdrawnAt: release.withdrawnAt,
    withdrawalReason: release.withdrawalReason,
    sourceHoldReason: release.sourceHoldReason,
    alreadyInState: options.alreadyInState,
  };
}

const WITHDRAWAL_REASON_MAX_LENGTH = 1000;
const TRACK_TITLE_MAX_LENGTH = 200;

function normalizeTrackMetadataInput(value: unknown): { title?: string; explicit?: boolean } {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new BadRequestException("Track metadata must be an object containing title and/or explicit only.");
  }

  const input = value as Record<string, unknown>;
  const keys = Object.keys(input);
  if (keys.length === 0 || keys.some((key) => key !== "title" && key !== "explicit")) {
    throw new BadRequestException("Track metadata must contain title and/or explicit only.");
  }

  const normalized: { title?: string; explicit?: boolean } = {};
  if (Object.prototype.hasOwnProperty.call(input, "title")) {
    if (typeof input.title !== "string") {
      throw new BadRequestException("title must be a non-empty string.");
    }
    const title = input.title.trim();
    if (!title) throw new BadRequestException("title must be a non-empty string.");
    if (title.length > TRACK_TITLE_MAX_LENGTH) {
      throw new BadRequestException(`title must be at most ${TRACK_TITLE_MAX_LENGTH} characters.`);
    }
    normalized.title = title;
  }
  if (Object.prototype.hasOwnProperty.call(input, "explicit")) {
    if (typeof input.explicit !== "boolean") {
      throw new BadRequestException("explicit must be a boolean.");
    }
    normalized.explicit = input.explicit;
  }

  return normalized;
}

function normalizeWithdrawalReason(value?: string | null): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    throw new BadRequestException("reason must be a string.");
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > WITHDRAWAL_REASON_MAX_LENGTH) {
    throw new BadRequestException(
      `reason must be at most ${WITHDRAWAL_REASON_MAX_LENGTH} characters.`,
    );
  }
  return trimmed;
}

function normalizeMoodTags(value?: string[] | null) {
  const normalized = (value || [])
    .map((entry) => entry.trim())
    .filter(Boolean);
  return Array.from(new Set(normalized)).slice(0, 8);
}

function splitFeaturedArtists(value?: string[] | string | null) {
  const entries = Array.isArray(value) ? value : (value || "").split(",");
  return entries.map(normalizeCreditName).filter(Boolean).slice(0, 20);
}

function publicArtistCreditName(
  release: {
    primaryArtist?: string | null;
    artist?: { displayName?: string | null } | null;
    artistCredits?: Array<{ role: string; displayName: string }> | null;
  },
) {
  // Canonical credited-artist rule (#1492): delegate to the shared helper. This
  // caller has no per-track `artist` scalar, so behavior is identical to before;
  // the local "Unknown Artist" fallback stays here.
  return (
    resolveCreditedArtistName({
      credits: release.artistCredits,
      primaryArtist: release.primaryArtist,
      accountDisplayName: release.artist?.displayName,
    }) || "Unknown Artist"
  );
}

function sanitizeRecommendationReasons(value?: string[] | null) {
  return (value || [])
    .map((entry) => entry.trim())
    .filter(Boolean)
    .flatMap((entry) => entry.split(","))
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [kind, rawValue] = entry.split(":");
      const safeValue = rawValue?.trim().slice(0, 40);
      if (kind === "genre" && safeValue) {
        return `Matches your ${safeValue} preference`;
      }
      if (kind === "mood" && safeValue) {
        return `Fits your ${safeValue} mood`;
      }
      if (entry === "fresh_release") {
        return "Recent catalog addition";
      }
      if (entry === "agent_pick") {
        return "Recommended by your session";
      }
      return null;
    })
    .filter((entry): entry is string => Boolean(entry))
    .slice(0, 3);
}

export type McpCatalogSearchItem = {
  id: string;
  title: string;
  artist: string;
  /** The one credited artist profile, for artist.about (#2853); null when no single profile stands behind the name. */
  artistId: string | null;
  genre: string | null;
  moods: string[];
  releaseDate: string | null;
  artworkUrl: string | null;
  artworkRevision: number;
  trackCount: number;
  licensable: boolean;
  aiDisclosure: ReturnType<typeof deriveReleaseAiDisclosureSummary>;
  deeplink: string;
  /** Public, playable tracks in release order, so an assistant can play or seed one. */
  tracks: Array<{ id: string; title: string; artist: string }>;
  /** Why the release is in the answer when no title, genre or mood tag matched: its measured energy. */
  reason?: string;
};

/** Release statuses whose tracks have public "About this track" facts. */
const ABOUT_RELEASE_STATUSES = new Set<string>([...WITHDRAWABLE_RELEASE_STATUSES, RELEASE_STATUS_WITHDRAWN]);

/** Tracks listed per release in an MCP search result. */
const MCP_SEARCH_TRACKS_PER_RELEASE = 25;
/** Releases anyone may find: finished, and not held back by their rights route. */
export const PUBLIC_RELEASE_WHERE = {
  status: { in: ["ready", "published"] },
  OR: [{ rightsRoute: null }, { rightsRoute: { in: PUBLIC_RELEASE_ROUTES } }],
} satisfies Prisma.ReleaseWhereInput;

/** How many releases the word-by-word search ranks before keeping the best (#2853). */
const MCP_TERM_CANDIDATES_MAX = 100;

/** Releases whose title, credited names, genre, mood or track titles match the text. */
function mcpTextMatch(text: string): Prisma.ReleaseWhereInput {
  const contains = { contains: text, mode: "insensitive" as const };
  return {
    OR: [
      { title: contains },
      { primaryArtist: contains },
      { featuredArtists: contains },
      { artistCredits: { some: { displayName: contains } } },
      { genre: contains },
      { moods: { hasSome: moodSpellings(text) } },
      { tracks: { some: { title: contains } } },
      { tracks: { some: { artist: contains } } },
    ],
  };
}

export type PlayerActionKey =
  | "save"
  | "add_to_playlist"
  | "inspect_stems"
  | "buy_license"
  | "remix"
  | "artist_room"
  | "shows_campaign"
  | "collect_drop";

export type PlayerActionStatus = "available" | "disabled" | "planned";

export type PlayerTrackAction = {
  key: PlayerActionKey;
  label: string;
  status: PlayerActionStatus;
  href?: string;
  reason?: string;
  metadata?: Record<string, string | number | boolean | string[] | null>;
};

export type PlayerTrackActionsResponse = {
  track: {
    id: string;
    title: string;
    releaseId: string;
    releaseTitle: string;
    artistId: string;
    artistName: string | null;
    genre: string | null;
    moods: string[];
    aiDisclosure: ReturnType<typeof toAiDisclosureRecord>;
  };
  recommendation?: {
    summary: string;
    reasons: string[];
  };
  library: {
    saved: boolean;
    libraryTrackId: string | null;
  } | null;
  actions: PlayerTrackAction[];
};

const PLAYER_ACTION_LABELS: Record<PlayerActionKey, string> = {
  save: "Save",
  add_to_playlist: "Add to playlist",
  inspect_stems: "Inspect stems",
  buy_license: "Buy or license",
  remix: "Remix",
  artist_room: "Artist room",
  shows_campaign: "Support a show",
  collect_drop: "Collect",
};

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
    reviewerRole: string,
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

  private async deleteLegacyStemQualityRatings(
    tx: Prisma.TransactionClient,
    stemIds: string[],
  ) {
    if (stemIds.length === 0) {
      return;
    }

    const rows = await tx.$queryRaw<Array<{ exists: boolean }>>`
      SELECT to_regclass('"public"."StemQualityRating"') IS NOT NULL AS "exists"
    `;

    if (!rows[0]?.exists) {
      return;
    }

    await tx.$executeRaw`
      DELETE FROM "StemQualityRating"
      WHERE "stemId" IN (${Prisma.join(stemIds)})
    `;
  }

  private async fetchStemSourceBuffer(uri: string): Promise<Buffer> {
    if (typeof uri !== "string" || !uri.trim()) {
      throw new BadRequestException("Stem has no source URI");
    }

    // All complete source reads go through EncryptionService so provider
    // selection, URI policy, redirects, response limits, and local
    // compatibility handling stay in one boundary.  In particular, do not
    // fall back to a generic fetch after a provider rejection.
    return this.encryptionService.loadSourceBuffer(uri);
  }

  private getLocalStemFilename(stem: { id: string; uri: string }) {
    const trimmedUri = stem.uri.trim();
    if (!trimmedUri.includes("/")) {
      return assertSafeLocalFilename(trimmedUri || stem.id);
    }

    const backendOrigin = `http://localhost:${process.env.PORT || 3000}`;
    return resolveLocalStorageUri(trimmedUri, { backendOrigin }).filename;
  }

  /** The drafting assistant (#2798); replaceable in tests. */
  trackNoteAssistant = new TrackNoteAssistant();

  constructor(
    private readonly eventBus: EventBus,
    private readonly encryptionService: EncryptionService,
    private readonly storageProvider: StorageProvider,
    private readonly uploadRightsRoutingService: UploadRightsRoutingService,
  ) { }

  private hasSeparatedStems(
    release: { tracks?: Array<{ stems?: Array<{ type?: string | null }> }> },
  ) {
    return release.tracks?.some((track) =>
      track.stems?.some((stem) => !SOURCE_STEM_TYPES.has(String(stem.type || "").toLowerCase())),
    ) ?? false;
  }

  private releaseHasOnlySourceAudio(
    release: { tracks?: Array<{ stems?: Array<{ type?: string | null }> }> },
  ) {
    const stems = release.tracks?.flatMap((track) => track.stems ?? []) ?? [];
    return stems.length > 0 && stems.every((stem) =>
      SOURCE_STEM_TYPES.has(String(stem.type || "").toLowerCase()),
    );
  }

  private async consolidateAiDemucsDuplicate(releaseId: string) {
    const canonical = await prisma.release.findUnique({
      where: { id: releaseId },
      include: {
        tracks: {
          orderBy: { position: "asc" },
          include: { stems: { where: { isCurrent: true } } },
        },
      },
    });

    if (
      !canonical ||
      canonical.type !== "ai_generated" ||
      !this.releaseHasOnlySourceAudio(canonical)
    ) {
      return false;
    }

    const duplicate = await prisma.release.findFirst({
      where: {
        id: { not: canonical.id },
        artistId: canonical.artistId,
        title: { equals: canonical.title, mode: "insensitive" },
        status: { in: ["ready", "published"] },
        rightsSourceType: "ai_generated",
        tracks: {
          some: {
            stems: {
              some: {
                isCurrent: true,
                type: { notIn: ["original", "ORIGINAL", "master", "MASTER"] },
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      include: {
        tracks: {
          orderBy: { position: "asc" },
          include: { stems: { where: { isCurrent: true } } },
        },
      },
    });

    if (!duplicate) {
      return false;
    }

    const canonicalTrack = canonical.tracks[0];
    if (!canonicalTrack) {
      return false;
    }

    const separatedStemIds = duplicate.tracks
      .flatMap((track) => track.stems)
      .filter((stem) => !SOURCE_STEM_TYPES.has(stem.type.toLowerCase()))
      .map((stem) => stem.id);

    if (separatedStemIds.length === 0) {
      return false;
    }

    const canonicalRightsUpdate = {
      status: "ready",
      processingError: null,
      rightsRoute: duplicate.rightsRoute ?? canonical.rightsRoute,
      rightsFlags: (duplicate.rightsFlags ?? canonical.rightsFlags ?? undefined) as Prisma.InputJsonValue | undefined,
      rightsReason: duplicate.rightsReason ?? canonical.rightsReason,
      rightsPolicyVersion: duplicate.rightsPolicyVersion ?? canonical.rightsPolicyVersion,
      rightsSourceType: duplicate.rightsSourceType ?? canonical.rightsSourceType ?? "ai_generated",
      rightsEvaluatedAt: duplicate.rightsEvaluatedAt ?? canonical.rightsEvaluatedAt,
    };

    try {
      await prisma.$transaction(async (tx) => {
        await tx.release.update({
          where: { id: canonical.id },
          data: canonicalRightsUpdate,
        });
        await tx.track.update({
          where: { id: canonicalTrack.id },
          data: {
            processingStatus: "complete",
            processingError: null,
            rightsRoute: canonicalRightsUpdate.rightsRoute,
            rightsFlags: canonicalRightsUpdate.rightsFlags,
            rightsReason: canonicalRightsUpdate.rightsReason,
            rightsPolicyVersion: canonicalRightsUpdate.rightsPolicyVersion,
            rightsEvaluatedAt: canonicalRightsUpdate.rightsEvaluatedAt,
          },
        });
        await tx.stem.updateMany({
          where: { id: { in: separatedStemIds } },
          data: { trackId: canonicalTrack.id },
        });
        await tx.stem.deleteMany({
          where: { track: { releaseId: duplicate.id } },
        });
        await tx.track.deleteMany({
          where: { releaseId: duplicate.id },
        });
        await tx.release.delete({
          where: { id: duplicate.id },
        });
      });
    } catch (error) {
      console.warn(
        `[Catalog] Could not delete duplicate release ${duplicate.id}; hiding it after consolidation:`,
        error,
      );
      await prisma.stem.updateMany({
        where: { id: { in: separatedStemIds } },
        data: { trackId: canonicalTrack.id },
      });
      await prisma.track.update({
        where: { id: canonicalTrack.id },
        data: { processingStatus: "complete", processingError: null },
      });
      await prisma.release.update({
        where: { id: canonical.id },
        data: canonicalRightsUpdate,
      });
      await prisma.release.update({
        where: { id: duplicate.id },
        data: {
          status: "duplicate_consolidated",
          processingError: `Consolidated into ${canonical.id}`,
        },
      });
    }

    this.clearCache();
    console.log(`[Catalog] Consolidated duplicate Demucs release ${duplicate.id} into AI release ${canonical.id}`);
    return true;
  }

  async activateAudioReplacement(
    event: StemsProcessedEvent,
  ): Promise<{ applied: boolean; reason?: string }> {
    const audioRevision = event.audioRevision;
    if (!audioRevision) {
      return { applied: false, reason: "audio_revision_required" };
    }

    const tracks = event.tracks ?? [];
    if (tracks.length !== 1) {
      return { applied: false, reason: "replacement_requires_one_track" };
    }
    const trackData = tracks[0];

    const result = await prisma.$transaction(async (tx) => {
      const lockedRelease = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Release" WHERE "id" = ${event.releaseId} FOR UPDATE
      `;
      if (lockedRelease.length === 0) {
        return { applied: false, reason: "release_not_found" };
      }

      const release = await tx.release.findUnique({
        where: { id: event.releaseId },
        select: { status: true },
      });
      if (!release) {
        return { applied: false, reason: "release_not_found" };
      }

      const lockedTrack = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Track" WHERE "id" = ${trackData.id} FOR UPDATE
      `;
      if (lockedTrack.length === 0) {
        return { applied: false, reason: "track_not_found" };
      }

      const track = await tx.track.findUnique({
        where: { id: trackData.id },
        select: {
          releaseId: true,
          pendingAudioRevision: true,
          activeAudioRevision: true,
          pendingAudioFingerprint: true,
          pendingAudioFingerprintHash: true,
          pendingAudioFingerprintDuration: true,
        },
      });
      if (!track) {
        return { applied: false, reason: "track_not_found" };
      }
      if (track.releaseId !== event.releaseId) {
        return { applied: false, reason: "track_release_mismatch" };
      }
      if (track.pendingAudioRevision !== audioRevision) {
        return {
          applied: false,
          reason: track.activeAudioRevision === audioRevision
            ? "duplicate_audio_revision"
            : "stale_audio_revision",
        };
      }

      const failPendingAttempt = async (reason: string) => {
        await tx.track.update({
          where: { id: trackData.id },
          data: {
            pendingAudioRevision: null,
            audioReplacementStatus: "failed",
            audioReplacementError: "The replacement could not be activated. The existing audio remains available.",
            pendingAudioFingerprint: null,
            pendingAudioFingerprintHash: null,
            pendingAudioFingerprintDuration: null,
          },
        });
        return { applied: false, reason };
      };

      if (release.status !== "ready") {
        return failPendingAttempt("Release is no longer ready for audio replacement");
      }
      const mintedStem = await tx.stem.findFirst({
        where: { trackId: trackData.id, isCurrent: true, nftMint: { isNot: null } },
        select: { id: true },
      });
      if (mintedStem) {
        return failPendingAttempt("A current stem was minted while the replacement was processing");
      }

      const incomingStems = trackData.stems ?? [];
      const stemIds = incomingStems.map((stem) => stem.id);
      if (
        incomingStems.some((stem) => !stem.id?.trim() || !stem.type?.trim()) ||
        new Set(stemIds).size !== stemIds.length
      ) {
        return failPendingAttempt("Replacement result contains invalid or duplicate stem IDs");
      }

      const hasOriginal = incomingStems.some(
        (stem) => stem.type.toLowerCase() === "original",
      );
      const hasProcessedStem = incomingStems.some(
        (stem) => !SOURCE_STEM_TYPES.has(stem.type.toLowerCase()),
      );
      if (!hasOriginal || !hasProcessedStem) {
        return failPendingAttempt("Replacement result must contain an original and at least one processed stem");
      }

      const existingStems = await tx.stem.findMany({
        where: { id: { in: stemIds } },
        select: { id: true, trackId: true, audioRevision: true, isCurrent: true },
      });
      for (const stem of existingStems) {
        if (stem.trackId !== trackData.id) {
          return failPendingAttempt(`Replacement stem ${stem.id} belongs to another track`);
        }
        if (stem.audioRevision !== audioRevision || stem.isCurrent) {
          return failPendingAttempt(`Replacement stem ${stem.id} is not staged for this audio revision`);
        }
      }

      const fingerprintFields = [
        track.pendingAudioFingerprint,
        track.pendingAudioFingerprintHash,
        track.pendingAudioFingerprintDuration,
      ];
      const fingerprintHasAnyValue = fingerprintFields.some((value) => value !== null);
      const hasCompleteFingerprint = fingerprintFields.every((value) => value !== null);
      if (fingerprintHasAnyValue && !hasCompleteFingerprint) {
        return failPendingAttempt("Replacement fingerprint is incomplete");
      }
      if (
        hasCompleteFingerprint &&
        (!track.pendingAudioFingerprint?.trim() ||
          !track.pendingAudioFingerprintHash?.trim() ||
          !Number.isFinite(track.pendingAudioFingerprintDuration) ||
          (track.pendingAudioFingerprintDuration ?? 0) <= 0)
      ) {
        return failPendingAttempt("Replacement fingerprint is invalid");
      }

      await tx.stem.updateMany({
        where: { trackId: trackData.id, isCurrent: true },
        data: { isCurrent: false },
      });

      for (const stem of incomingStems) {
        await tx.stem.upsert({
          where: { id: stem.id, trackId: trackData.id },
          create: {
            id: stem.id,
            trackId: trackData.id,
            type: stem.type,
            uri: stem.uri,
            data: toPrismaBytes(stem.data),
            mimeType: stem.mimeType,
            durationSeconds: stem.durationSeconds,
            audioFeatures:
              (stem.audioFeatures as Prisma.InputJsonValue | null | undefined) ?? undefined,
            isEncrypted: stem.isEncrypted ?? false,
            encryptionMetadata: stem.encryptionMetadata,
            storageProvider: stem.storageProvider ?? "local",
            ...workerStemSourceColumns(stem.type, event.modelVersion),
            audioRevision,
            isCurrent: true,
          },
          update: {
            type: stem.type,
            uri: stem.uri,
            data: toPrismaBytes(stem.data),
            mimeType: stem.mimeType,
            durationSeconds: stem.durationSeconds,
            audioFeatures:
              (stem.audioFeatures as Prisma.InputJsonValue | null | undefined) ?? undefined,
            isEncrypted: stem.isEncrypted ?? false,
            encryptionMetadata: stem.encryptionMetadata,
            storageProvider: stem.storageProvider ?? "local",
            ...workerStemSourceColumns(stem.type, event.modelVersion),
            audioRevision,
            isCurrent: true,
          },
        });
      }

      if (hasCompleteFingerprint) {
        const fingerprint = track.pendingAudioFingerprint!;
        const fingerprintHash = track.pendingAudioFingerprintHash!;
        const duration = track.pendingAudioFingerprintDuration!;
        await tx.audioFingerprint.upsert({
          where: { trackId: trackData.id },
          create: {
            trackId: trackData.id,
            fingerprint,
            fingerprintHash,
            duration,
            source: "upload",
          },
          update: {
            fingerprint,
            fingerprintHash,
            duration,
            source: "upload",
          },
        });
      } else {
        // A replacement without a measured fingerprint must not inherit the
        // previous audio's fingerprint and later produce false duplicates.
        await tx.audioFingerprint.deleteMany({ where: { trackId: trackData.id } });
      }

      await tx.track.update({
        where: { id: trackData.id },
        data: {
          activeAudioRevision: audioRevision,
          pendingAudioRevision: null,
          audioReplacementStatus: "complete",
          audioReplacementError: null,
          pendingAudioFingerprint: null,
          pendingAudioFingerprintHash: null,
          pendingAudioFingerprintDuration: null,
        },
      });
      return { applied: true, trackId: trackData.id };
    }, { timeout: 30_000 });

    if (result.applied) {
      this.clearCache();
      this.eventBus.publish({
        eventName: "catalog.track_status",
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        releaseId: event.releaseId,
        trackId: result.trackId,
        status: "complete",
      } as CatalogTrackStatusEvent);
    }
    return result;
  }

  onModuleInit() {
    // Remix consent switched off or back on: published remixes follow (#2601).
    this.eventBus.subscribe("artist.remix_consent_updated", async (event: ArtistRemixConsentUpdatedEvent) => {
      try {
        await this.reconcileRemixSourceHolds({ artistIds: [event.artistId] });
      } catch (error) {
        console.error(
          `[Catalog] Remix source hold reconcile failed for artist ${event.artistId} (error=${error instanceof Error ? error.name : "unknown"})`,
        );
      }
    });
    // A hold placed by another module (takedown, quarantine) changes what is public.
    this.eventBus.subscribe("remix.source_hold_changed", () => this.clearCache());
    this.eventBus.subscribe("stems.uploaded", async (event: StemsUploadedEvent) => {
      console.log(`[Catalog] Received stems.uploaded for release ${event.releaseId} (artist: ${event.artistId})`);
      this.clearCache();
      try {
        await prisma.$transaction(async (tx) => {
          await tx.release.upsert({
            where: { id: event.releaseId },
            update: {
              artistId: event.artistId,
              status: "processing",
              processingError: null,
              rightsSourceType: event.sourceType || "direct_upload",
              artworkData: toPrismaBytes(event.artworkData),
              artworkMimeType: event.artworkMimeType,
              title: event.metadata?.title ?? undefined,
              type: event.metadata?.type ?? undefined,
              primaryArtist: event.metadata?.primaryArtist ?? undefined,
              featuredArtists: event.metadata?.featuredArtists?.join(", ") ?? undefined,
              genre: event.metadata?.genre ?? undefined,
              moods: normalizeMoodTags(event.metadata?.moods),
              label: event.metadata?.label ?? undefined,
              releaseDate: event.metadata?.releaseDate ? new Date(event.metadata.releaseDate) : undefined,
              explicit: event.metadata?.explicit ?? undefined,
              tracks: event.checksum === "retry" ? {
                updateMany: {
                  where: { releaseId: event.releaseId },
                  data: {
                    processingStatus: "pending",
                    processingError: null,
                    processingStartedAt: null,
                    lastProgressAt: null,
                  }
                }
              } : undefined
            },
            create: {
              id: event.releaseId,
              artistId: event.artistId,
              title: event.metadata?.title || "Untitled Release",
              status: "processing",
              processingError: null,
              rightsSourceType: event.sourceType || "direct_upload",
              type: event.metadata?.type || "single",
              primaryArtist: event.metadata?.primaryArtist,
              featuredArtists: event.metadata?.featuredArtists?.join(", "),
              genre: event.metadata?.genre,
              moods: normalizeMoodTags(event.metadata?.moods),
              label: event.metadata?.label,
              releaseDate: event.metadata?.releaseDate
                ? new Date(event.metadata.releaseDate)
                : undefined,
              explicit: event.metadata?.explicit ?? false,
              artworkData: toPrismaBytes(event.artworkData),
              artworkMimeType: event.artworkMimeType,
              tracks: {
                create: event.metadata?.tracks?.map((t: any) => {
                  const disclosure = normalizeAiDisclosureInput(t.aiDisclosure);
                  return {
                    id: t.id,
                    title: t.title,
                    artist: t.artist,
                    position: t.position,
                    explicit: t.explicit ?? false,
                    isrc: t.isrc,
                    aiDisclosureLevel: disclosure.level,
                    aiContributionFacets: disclosure.facets,
                    aiDisclosureSource:
                      t.aiDisclosure?.source === "resonate_native" ||
                      t.aiDisclosure?.source === "remix_derived" ||
                      t.aiDisclosure?.source === "catalog_attestation"
                        ? t.aiDisclosure.source
                        : "artist",
                    aiDisclosureVersion: AI_DISCLOSURE_VERSION,
                    aiDeclaredAt: new Date(event.occurredAt),
                    // #2669: composition details given at upload (already validated).
                    composition: t.composition
                      ? {
                          create: {
                            artistId: event.artistId,
                            writers: t.composition.writers ?? [],
                            publisher: t.composition.publisher ?? null,
                            selfPublished: t.composition.selfPublished === true,
                            iswc: t.composition.iswc ?? null,
                            coverOrSamples: t.composition.coverOrSamples === true,
                            coverNote: t.composition.coverNote ?? null,
                          },
                        }
                      : undefined,
                    stems: {
                      create: t.stems?.map((s: any) => ({
                        id: s.id,
                        type: s.type,
                        uri: s.uri,
                        storageProvider: s.storageProvider || "local"
                      }))
                    }
                  };
                }),
              },
            },
          });
          if (event.checksum !== "retry") {
            await this.syncReleaseArtistCredits(tx, {
              releaseId: event.releaseId,
              managerArtistId: event.artistId,
              primaryArtist: event.metadata?.primaryArtist,
              featuredArtists: event.metadata?.featuredArtists,
              artistCredits: event.metadata?.artistCredits,
            });
          }
        });
        await this.uploadRightsRoutingService.evaluateAndPersistInitialDecision({
          releaseId: event.releaseId,
          artistId: event.artistId,
          title: event.metadata?.title,
          primaryArtist: event.metadata?.primaryArtist,
          sourceType: event.sourceType,
        });
        for (const track of event.metadata?.tracks ?? []) {
          if (!track.id || !track.aiDisclosure) continue;
          this.eventBus.publish({
            eventName: "catalog.ai_disclosure_recorded",
            eventVersion: 1,
            occurredAt: event.occurredAt,
            releaseId: event.releaseId,
            trackId: track.id,
            level: track.aiDisclosure.level,
            source: track.aiDisclosure.source,
            facets: track.aiDisclosure.facets,
          });
        }
        console.log(`[Catalog] Created/Updated release ${event.releaseId} with ${event.metadata?.tracks?.length} tracks`);
      } catch (err) {
        console.error(`[Catalog] Failed to create/update release ${event.releaseId}:`, err);
      }
    });

    this.eventBus.subscribe("stems.processed", async (event: StemsProcessedEvent) => {
      console.log(`[Catalog] Received stems.processed for release ${event.releaseId}`);
      if (event.audioRevision) {
        const result = await this.activateAudioReplacement(event);
        if (!result.applied) {
          console.warn(
            `[Catalog] Skipped audio replacement ${event.audioRevision} for release ${event.releaseId}: ${result.reason}`,
          );
        }
        return;
      }

      this.clearCache();

      let release = await prisma.release.findUnique({ where: { id: event.releaseId } });
      let attempts = 0;
      const maxAttempts = 5;

      while (!release && attempts < maxAttempts) {
        attempts++;
        console.warn(`[Catalog] Release ${event.releaseId} not found yet (attempt ${attempts}/${maxAttempts}). Retrying in 1s...`);
        await new Promise((resolve) => setTimeout(resolve, 1000));
        release = await prisma.release.findUnique({ where: { id: event.releaseId } });
      }

      if (!release) {
        console.error(`[Catalog] Release ${event.releaseId} still not found after ${maxAttempts} attempts. Dropping stems.`);
        return;
      }

      try {
        const result = await prisma.$transaction(async (tx) => {
          // Serialize result application with stems.failed by locking the release
          // before checking its state or touching any tracks and stems.
          const lockedReleases = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "Release" WHERE "id" = ${event.releaseId} FOR UPDATE
          `;
          if (lockedReleases.length === 0) return { skipped: "missing" as const };

          const currentRelease = await tx.release.findUnique({
            where: { id: event.releaseId },
            select: {
              status: true,
              rightsRoute: true,
              rightsFlags: true,
              rightsReason: true,
              rightsPolicyVersion: true,
              rightsEvaluatedAt: true,
            },
          });
          if (!currentRelease) return { skipped: "missing" as const };
          if (currentRelease.status === "failed") return { skipped: "failed" as const };

          const tracks = event.tracks ?? [];
          const trackIds = tracks.map((track) => track.id);
          if (new Set(trackIds).size !== trackIds.length) {
            throw new Error(`Rejecting stems.processed for release ${event.releaseId}: duplicate track ID`);
          }

          const expectedStemTrackIds = new Map<string, string>();
          for (const track of tracks) {
            for (const stem of track.stems) {
              const existingTrackId = expectedStemTrackIds.get(stem.id);
              if (existingTrackId && existingTrackId !== track.id) {
                throw new Error(
                  `Rejecting stems.processed for release ${event.releaseId}: stem ${stem.id} is assigned to multiple tracks`,
                );
              }
              expectedStemTrackIds.set(stem.id, track.id);
            }
          }

          // Validate every existing reference in batches before the first write.
          const existingTracks = await tx.track.findMany({
            where: { id: { in: trackIds } },
            select: {
              id: true,
              releaseId: true,
              pendingAudioRevision: true,
              activeAudioRevision: true,
            },
          });
          for (const track of existingTracks) {
            if (track.releaseId !== event.releaseId) {
              throw new Error(
                `Rejecting stems.processed for release ${event.releaseId}: track ${track.id} belongs to another release`,
              );
            }
            if (track.pendingAudioRevision || track.activeAudioRevision) {
              throw new Error(
                `Rejecting tokenless stems.processed for track ${track.id} with an audio replacement revision`,
              );
            }
          }

          // #2257: stems.processed carries no AI disclosure, so it must never
          // create a track (it would fall back to UNDECLARED / migration).
          // Reject the whole event atomically; the release stays unchanged.
          const existingTrackIds = new Set(existingTracks.map((track) => track.id));
          const missingTrackIds = trackIds.filter((id) => !existingTrackIds.has(id));
          if (missingTrackIds.length > 0) {
            throw new Error(
              `Rejecting stems.processed for release ${event.releaseId}: track ${missingTrackIds.join(", ")} was not created with an AI disclosure by stems.uploaded`,
            );
          }

          const existingStems = await tx.stem.findMany({
            where: { id: { in: Array.from(expectedStemTrackIds.keys()) } },
            select: { id: true, trackId: true },
          });
          for (const stem of existingStems) {
            if (stem.trackId !== expectedStemTrackIds.get(stem.id)) {
              throw new Error(
                `Rejecting stems.processed for release ${event.releaseId}: stem ${stem.id} belongs to another track`,
              );
            }
          }

          const completedTrackIds: string[] = [];
          const cleanedStaleStems: Array<{ trackId: string; count: number }> = [];
          const upsertedStemIds: Array<{ trackId: string; stemId: string }> = [];
          if (tracks.length) {
            for (const trackData of tracks) {
              // The track row must already exist: stems.uploaded (or createRelease)
              // creates it together with its explicit AI disclosure. Updating
              // never writes disclosure fields, so a declaration is never lost.
              await tx.track.update({
                where: { id: trackData.id, releaseId: event.releaseId },
                data: {
                  artist: trackData.artist,
                  position: trackData.position,
                  processingStatus: "complete", // Mark as complete when processed
                  processingError: null,
                  rightsRoute: currentRelease.rightsRoute,
                  rightsFlags: (currentRelease.rightsFlags ?? undefined) as Prisma.InputJsonValue | undefined,
                  rightsReason: currentRelease.rightsReason,
                  rightsPolicyVersion: currentRelease.rightsPolicyVersion,
                  rightsEvaluatedAt: currentRelease.rightsEvaluatedAt,
                },
              });
              completedTrackIds.push(trackData.id);

              // Clean up stale separated stems from previous (possibly crashed) runs
              const newStemIds = trackData.stems.map((s: any) => s.id);
              const deletedStale = await tx.stem.deleteMany({
                where: {
                  trackId: trackData.id,
                  type: { not: "original" },
                  id: { notIn: newStemIds },
                  // Official stems (#1976) are the artist's uploads, not leftovers
                  // of a crashed separation run.
                  OR: [{ source: null }, { source: "separated" }],
                },
              });
              if (deletedStale.count > 0) {
                cleanedStaleStems.push({ trackId: trackData.id, count: deletedStale.count });
              }

              for (const stem of trackData.stems) {
                await tx.stem.upsert({
                  where: { id: stem.id, trackId: trackData.id },
                  create: {
                    id: stem.id,
                    trackId: trackData.id,
                    type: stem.type,
                    uri: stem.uri,
                    data: toPrismaBytes(stem.data), // Present in sync/test mode, undefined in production (fetched from storage URI)
                    mimeType: stem.mimeType,
                    durationSeconds: stem.durationSeconds,
                    // Sanitized worker measurements (#1184); undefined (old
                    // payloads) leaves the column untouched.
                    audioFeatures:
                      (stem.audioFeatures as Prisma.InputJsonValue | null | undefined) ?? undefined,
                    isEncrypted: stem.isEncrypted ?? false,
                    encryptionMetadata: stem.encryptionMetadata,
                    storageProvider: stem.storageProvider ?? "local",
                    ...workerStemSourceColumns(stem.type, event.modelVersion),
                    isCurrent: true,
                  },
                  update: {
                    type: stem.type,
                    uri: stem.uri,
                    data: toPrismaBytes(stem.data), // Present in sync/test mode, undefined in production
                    mimeType: stem.mimeType,
                    durationSeconds: stem.durationSeconds,
                    audioFeatures:
                      (stem.audioFeatures as Prisma.InputJsonValue | null | undefined) ?? undefined,
                    isEncrypted: stem.isEncrypted ?? false,
                    encryptionMetadata: stem.encryptionMetadata,
                    storageProvider: stem.storageProvider ?? "local",
                    ...workerStemSourceColumns(stem.type, event.modelVersion),
                    isCurrent: true,
                  },
                });
                upsertedStemIds.push({ trackId: trackData.id, stemId: stem.id });
              }
            }
          }

          await tx.release.update({
            where: { id: event.releaseId },
            data: { status: "ready", processingError: null },
          });
          return { skipped: null, completedTrackIds, cleanedStaleStems, upsertedStemIds };
        }, { timeout: 30_000 });

        if (result.skipped === "missing") {
          console.warn(`[Catalog] Release ${event.releaseId} disappeared before stems.processed could be applied`);
          return;
        }
        if (result.skipped === "failed") {
          console.warn(
            `[Catalog] Release ${event.releaseId} is already failed; skipping late stems.processed result`,
          );
          return;
        }

        for (const { trackId, count } of result.cleanedStaleStems) {
          console.log(`[Catalog] Cleaned up ${count} stale stems for track ${trackId}`);
        }
        for (const { trackId, stemId } of result.upsertedStemIds) {
          console.log(`[Catalog] Upserted stem ${stemId} for track ${trackId}`);
        }
        for (const trackId of result.completedTrackIds) {
          this.eventBus.publish({
            eventName: "catalog.track_status",
            eventVersion: 1,
            occurredAt: new Date().toISOString(),
            releaseId: event.releaseId,
            trackId,
            status: "complete",
          } as CatalogTrackStatusEvent);
        }
        console.log(`[Catalog] Release ${event.releaseId} updated to ready`);

        this.eventBus.publish({
          eventName: "catalog.release_ready",
          eventVersion: 1,
          occurredAt: new Date().toISOString(),
          releaseId: event.releaseId,
          artistId: event.artistId,
          metadata: event.metadata,
        });
      } catch (err) {
        // Extract error message only - Prisma errors can have circular refs that cause stack overflow
        const errMsg = err instanceof Error ? err.message : String(err);
        console.error(`[Catalog] Failed to finalise release ${event.releaseId}: ${errMsg}`);
      }
    });

    // Note: stems.progress status updates are now handled by IngestionService.emitTrackStage()
    // which persists granular statuses (separating, encrypting, storing) directly

    this.eventBus.subscribe("ipnft.minted", async (event: IpNftMintedEvent) => {
      this.clearCache();
      await prisma.stem
        .update({
          where: { id: event.stemId },
          data: { ipnftId: event.tokenId },
        })
        .catch(() => null);
    });

    this.eventBus.subscribe("stems.failed", async (event: StemsFailedEvent) => {
      console.log(`[Catalog] Received stems.failed for release ${event.releaseId}: ${event.error}`);
      this.clearCache();
      try {
        if (event.audioRevision) {
          if (!event.trackId) {
            console.warn(
              `[Catalog] Ignoring audio replacement failure without a track ID for revision ${event.audioRevision}`,
            );
            return;
          }

          const failedTrack = await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT "id" FROM "Release" WHERE "id" = ${event.releaseId} FOR UPDATE`;
            await tx.$queryRaw`SELECT "id" FROM "Track" WHERE "id" = ${event.trackId} FOR UPDATE`;
            const track = await tx.track.findUnique({
              where: { id: event.trackId },
              select: { releaseId: true, pendingAudioRevision: true },
            });
            if (
              track?.releaseId !== event.releaseId ||
              track.pendingAudioRevision !== event.audioRevision
            ) {
              return false;
            }

            await tx.track.update({
              where: { id: event.trackId },
              data: {
                pendingAudioRevision: null,
                audioReplacementStatus: "failed",
                audioReplacementError: "Audio processing failed. The existing audio remains available.",
                pendingAudioFingerprint: null,
                pendingAudioFingerprintHash: null,
                pendingAudioFingerprintDuration: null,
              },
            });
            return true;
          });

          if (!failedTrack) {
            console.warn(
              `[Catalog] Ignoring stale stems.failed for audio revision ${event.audioRevision} on track ${event.trackId}`,
            );
          }
          return;
        }

        const releaseUpdate = await prisma.release.updateMany({
          where: {
            id: event.releaseId,
            status: "processing",
          },
          data: { status: "failed", processingError: event.error || "Unknown processing error" },
        });

        if (releaseUpdate.count === 0) {
          const release = await prisma.release.findUnique({
            where: { id: event.releaseId },
            select: { id: true, status: true },
          });
          if (release) {
            console.warn(
              `[Catalog] Ignoring late stems.failed for release ${event.releaseId} in status ${release.status}`,
            );
            return;
          }
          console.warn(
            `[Catalog] Ignoring late stems.failed for missing release ${event.releaseId}`,
          );
          return;
        }

        // Also update all non-complete tracks to failed
        const tracksToFail = await prisma.track.findMany({
          where: {
            releaseId: event.releaseId,
            processingStatus: { in: ["pending", "separating", "encrypting", "storing"] }
          },
          select: { id: true }
        });

        await prisma.track.updateMany({
          where: {
            releaseId: event.releaseId,
            processingStatus: { in: ["pending", "separating", "encrypting", "storing"] }
          },
          data: {
            processingStatus: "failed",
            processingError: event.error || "Unknown processing error",
          }
        });

        // Emit status event for each failed track
        for (const track of tracksToFail) {
          this.eventBus.publish({
            eventName: "catalog.track_status",
            eventVersion: 1,
            occurredAt: new Date().toISOString(),
            releaseId: event.releaseId,
            trackId: track.id,
            status: "failed",
            error: event.error || "Unknown processing error",
          } as CatalogTrackStatusEvent);
        }
      } catch (err) {
        console.error(`[Catalog] Failed to update release status to failed for ${event.releaseId}:`, err);
      }
    });
  }

  /** Whether the signed-in caller chose to see fully AI-generated music while browsing; never for a visitor. */
  private async viewerShowsAiGeneratedMusic(): Promise<boolean> {
    const viewerUserId = currentCatalogScope()?.viewerUserId;
    if (!viewerUserId) return false;
    const settings = await prisma.listenerTasteMemorySettings.findUnique({
      where: { userId: viewerUserId },
      select: { showAiGeneratedMusic: true },
    });
    return settings?.showAiGeneratedMusic ?? false;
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
      !primaryArtist && !options.includeAiGenerated && !(await this.viewerShowsAiGeneratedMusic());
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
        .filter((release) => release.type === "ai_generated" && this.releaseHasOnlySourceAudio(release))
        .map((release) => this.consolidateAiDemucsDuplicate(release.id)),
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
      await this.syncReleaseArtistCredits(tx, {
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

  private async syncReleaseArtistCredits(
    tx: Prisma.TransactionClient,
    input: {
      releaseId: string;
      managerArtistId: string;
      primaryArtist?: string | null;
      featuredArtists?: string[] | string | null;
      artistCredits?: ReleaseArtistCreditInput[] | null;
    },
  ) {
    const managerArtist = await tx.artist.findUnique({
      where: { id: input.managerArtistId },
      select: { id: true, displayName: true, uploadsFor: true },
    });
    if (!managerArtist) {
      throw new BadRequestException("Release manager artist profile was not found");
    }

    const explicitCredits = (input.artistCredits || [])
      .map((credit, index) => ({
        role: normalizeCreditName(credit.role || "featured").toLowerCase() || "featured",
        displayName: normalizeCreditName(credit.displayName),
        artistId: credit.artistId?.trim() || null,
        sortOrder: credit.sortOrder ?? index,
      }))
      .filter((credit) => credit.displayName || credit.artistId);

    const primaryDisplayName = normalizeCreditName(input.primaryArtist) || managerArtist.displayName;
    const fallbackCredits: ReleaseArtistCreditInput[] = [
      {
        role: "main",
        displayName: primaryDisplayName,
        sortOrder: 0,
      },
      ...splitFeaturedArtists(input.featuredArtists).map((displayName, index) => ({
        role: "featured",
        displayName,
        sortOrder: index + 1,
      })),
    ];
    const credits = explicitCredits.length > 0 ? explicitCredits : fallbackCredits;

    await tx.releaseArtistCredit.deleteMany({ where: { releaseId: input.releaseId } });
    for (const credit of credits) {
      let artist: Artist | null;
      let identityStatus: "selected" | "created" | "inferred" | "ambiguous";
      if (credit.artistId) {
        artist = await tx.artist.findUnique({ where: { id: credit.artistId } });
        identityStatus = "selected";
        if (artist && (artist.profileType !== "public_artist" || artist.userId !== null)) {
          throw new BadRequestException("Release credits must select a public artist profile");
        }
      } else {
        const resolution = await this.findOrCreatePublicArtistProfile(
          tx,
          credit.displayName || managerArtist.displayName,
          managerArtist.uploadsFor === "own" ? managerArtist.id : null,
        );
        artist = resolution.artist;
        identityStatus = resolution.identityStatus;
      }
      if (!artist) {
        throw new BadRequestException("Release artist credit must reference an existing artist profile");
      }
      const displayName = normalizeCreditName(credit.displayName) || artist.displayName;
      await tx.releaseArtistCredit.create({
        data: {
          releaseId: input.releaseId,
          artistId: artist.id,
          role: credit.role,
          displayName,
          identityStatus,
          sortOrder: credit.sortOrder ?? 0,
        },
      });
    }
  }

  private async findOrCreatePublicArtistProfile(
    tx: Prisma.TransactionClient,
    displayName: string,
    /** The uploader's account profile when it is the artist: its name is no sign of a second artist. */
    ownAccountArtistId: string | null,
  ) {
    const normalizedDisplayName = normalizeCreditName(displayName);
    if (!normalizedDisplayName) {
      throw new BadRequestException("Release artist credit name is required");
    }

    const matches = await tx.artist.findMany({
      where: {
        displayName: { equals: normalizedDisplayName, mode: "insensitive" },
        ...(ownAccountArtistId ? { id: { not: ownAccountArtistId } } : {}),
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    if (matches.length === 1 && matches[0].profileType === "public_artist" && matches[0].userId === null) {
      return { artist: matches[0], identityStatus: "inferred" as const };
    }

    // Same-name profiles that the catalog created from a credit name alone and
    // nobody has claimed carry no evidence of being different people, so they
    // are one artist: reuse the oldest instead of minting another duplicate
    // (which made every later credit ambiguous and dropped the artist from
    // identity-keyed rankings). A manager account, a claimed profile, or two
    // different reference identifiers under the name is such evidence, and the
    // credit stays ambiguous for operator review; it still reuses the oldest
    // unclaimed profile so the set of duplicates stops growing.
    const unclaimed = matches.filter(isUnclaimedPublicArtistProfile);
    if (unclaimed.length > 0) {
      const referenceIds = new Set(
        unclaimed.map((match) => match.musicbrainzArtistId).filter(Boolean),
      );
      const sameArtist = unclaimed.length === matches.length && referenceIds.size <= 1;
      return {
        artist: unclaimed[0],
        identityStatus: sameArtist ? "inferred" as const : "ambiguous" as const,
      };
    }

    const artist = await tx.artist.create({
      data: {
        displayName: normalizedDisplayName,
        profileType: "public_artist",
        claimStatus: "unclaimed",
      },
    });
    return {
      artist,
      identityStatus: matches.length > 0 ? "ambiguous" as const : "created" as const,
    };
  }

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

    const effectiveRoute = this.getMostRestrictiveRoute(
      track.rightsRoute,
      track.release.rightsRoute,
    );
    if (!this.isPubliclyVisible(effectiveRoute)) {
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
      if (!this.isPubliclyVisible(this.getMostRestrictiveRoute(row.rightsRoute, row.release.rightsRoute))) continue;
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
    if (!this.isPubliclyVisible(this.getMostRestrictiveRoute(track.rightsRoute, track.release.rightsRoute))) {
      return null;
    }

    const showWhere = this.pledgeOpenCampaignWhere(track.release.artistCredits, track.release.artistId);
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

    const effectiveRoute = this.getMostRestrictiveRoute(
      track.rightsRoute,
      track.release.rightsRoute,
    );
    if (!this.isPubliclyVisible(effectiveRoute)) {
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
    const campaignWhere = this.pledgeOpenCampaignWhere(track.release.artistCredits, track.release.artistId);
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

    if (release.type === "ai_generated" && this.releaseHasOnlySourceAudio(release)) {
      const consolidated = await this.consolidateAiDemucsDuplicate(release.id);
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

    if (!options?.includeRestricted && !this.isPubliclyVisible(release.rightsRoute)) {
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
      await this.lockManagedRelease(tx, releaseId, userId, protectedCorrection ? "catalog_owner" : "catalog_metadata");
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
      await this.lockManagedRelease(tx, releaseId, userId, "track_metadata");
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
      await this.lockManagedRelease(tx, releaseId, userId, "track_metadata");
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
  async withdrawRelease(
    releaseId: string,
    userId: string,
    input?: { reason?: string | null },
  ): Promise<ReleaseWithdrawalState> {
    const reason = normalizeWithdrawalReason(input?.reason);
    const result = await prisma.$transaction(async (tx) => {
      await this.lockManagedRelease(tx, releaseId, userId, "catalog_owner");
      const release = await tx.release.findUniqueOrThrow({
        where: { id: releaseId }, select: RELEASE_WITHDRAWAL_SELECT,
      });
      if (release.status === RELEASE_STATUS_WITHDRAWN) {
        return toWithdrawalState(release, { alreadyInState: true });
      }
      if (!(WITHDRAWABLE_RELEASE_STATUSES as readonly string[]).includes(release.status)) {
        throw new BadRequestException("Only a ready or published release can be withdrawn from streaming.");
      }
      const updated = await tx.release.update({
        where: { id: releaseId },
        data: {
          status: RELEASE_STATUS_WITHDRAWN,
          statusBeforeWithdrawal: release.status,
          withdrawnAt: new Date(),
          withdrawalReason: reason,
        },
        select: RELEASE_WITHDRAWAL_SELECT,
      });
      return toWithdrawalState(updated, { alreadyInState: false });
    });
    this.clearCache();
    // Published remixes built on this release leave discovery with it (#2601).
    await this.reconcileRemixSourceHolds({ releaseIds: [releaseId] });
    return result;
  }

  /**
   * Restore a withdrawn release (#1793).
   *
   * Every library and playlist reference lights back up automatically because
   * nothing was ever repointed or deleted — the status flip is the whole
   * mechanism. The release returns to the status it held before withdrawal.
   */
  async restoreRelease(
    releaseId: string,
    userId: string,
  ): Promise<ReleaseWithdrawalState> {
    const result = await prisma.$transaction(async (tx) => {
      await this.lockManagedRelease(tx, releaseId, userId, "catalog_owner");
      const release = await tx.release.findUniqueOrThrow({
        where: { id: releaseId }, select: RELEASE_WITHDRAWAL_SELECT,
      });
      if (release.status !== RELEASE_STATUS_WITHDRAWN) {
        throw new BadRequestException("Only a withdrawn release can be restored to streaming.");
      }
      // A published remix cannot come back while one of its sources still
      // blocks it (#2601), whether the platform or the owner withdrew it.
      const sourceHold = await currentSourceHoldReason(tx, releaseId);
      if (sourceHold) {
        throw new ConflictException({
          code: "release_source_hold",
          reason: sourceHold,
          message: SOURCE_HOLD_RESTORE_MESSAGES[sourceHold],
        });
      }
      // A row withdrawn before this field existed has no recorded origin;
      // "ready" is the conservative fallback, not a forced publication.
      const restoredTo = (WITHDRAWABLE_RELEASE_STATUSES as readonly string[]).includes(
        release.statusBeforeWithdrawal ?? "",
      ) ? (release.statusBeforeWithdrawal as string) : "ready";
      const updated = await tx.release.update({
        where: { id: releaseId },
        data: {
          status: restoredTo,
          statusBeforeWithdrawal: null,
          withdrawnAt: null,
          withdrawalReason: null,
          sourceHoldReason: null,
        },
        select: RELEASE_WITHDRAWAL_SELECT,
      });
      return toWithdrawalState(updated, { alreadyInState: false });
    });
    this.clearCache();
    // Remixes the platform held because of this withdrawal come back (#2601).
    await this.reconcileRemixSourceHolds({ releaseIds: [releaseId] });
    return result;
  }

  /**
   * Hold or restore the published remixes of sources whose state changed
   * (#2601). Announces each change and drops the catalogue caches.
   */
  async reconcileRemixSourceHolds(scope: RemixSourceHoldScope) {
    const changes = await reconcileAndAnnounceRemixSourceHolds(this.eventBus, scope);
    if (changes.length > 0) this.clearCache();
    return changes;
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
      await this.lockManagedRelease(tx, releaseId, userId, "track_metadata");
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
      await this.lockManagedRelease(tx, releaseId, userId, "track_metadata");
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

  private async lockManagedRelease(
    tx: Prisma.TransactionClient,
    releaseId: string,
    userId: string,
    action: "catalog_owner" | "catalog_metadata" | "catalog_media" | "track_metadata",
  ) {
    await tx.$queryRaw`SELECT "id" FROM "Release" WHERE "id" = ${releaseId} FOR UPDATE`;
    if (!(await hasReleaseManagementAccess(userId, releaseId, action, tx))) {
      throw new ForbiddenException("Not authorized to manage this release");
    }
  }

  async deleteRelease(releaseId: string, userId: string) {
    // 1. Verify release exists and ownership
    const release = await prisma.release.findUnique({
      where: { id: releaseId },
      include: {
        artist: true,
        tracks: {
          include: { stems: { select: { id: true } } }
        }
      }
    });

    if (!release) {
      throw new NotFoundException("Release not found");
    }

    if (!(await hasReleaseManagementAccess(userId, releaseId, "catalog_owner"))) {
      throw new BadRequestException("Not authorized to delete this release");
    }

    // 2. Cascade delete: stems → tracks → release (no cascade in schema)
    const stemIds = release.tracks.flatMap(t => t.stems.map(s => s.id));
    const trackIds = release.tracks.map(t => t.id);
    await this.assertReleaseDeletable(trackIds, stemIds);
    const rightsUpgradeRequests = await prisma.releaseRightsUpgradeRequest.findMany({
      where: { releaseId },
      select: { id: true },
    });
    const rightsUpgradeRequestIds = rightsUpgradeRequests.map((request) => request.id);

    let detachedRemixes: { removed: RemovedRemixDraft[]; storageUris: string[] } = {
      removed: [],
      storageUris: [],
    };
    try {
      await prisma.$transaction(async (tx) => {
        await this.lockManagedRelease(tx, releaseId, userId, "catalog_owner");
        detachedRemixes = await this.detachUnpublishedRemixProjects(tx, trackIds, stemIds);
        // Rights-route review history is derived from this release (its
        // rightsUpgradeRequestId is a plain column, not a foreign key).
        await tx.rightsRouteReassessment.deleteMany({ where: { releaseId } });
        if (rightsUpgradeRequestIds.length > 0) {
          const evidenceBundles = await tx.rightsEvidenceBundle.findMany({
            where: { rightsUpgradeRequestId: { in: rightsUpgradeRequestIds } },
            select: { id: true },
          });
          const evidenceBundleIds = evidenceBundles.map((bundle) => bundle.id);

          if (evidenceBundleIds.length > 0) {
            await tx.rightsEvidence.deleteMany({ where: { bundleId: { in: evidenceBundleIds } } });
            await tx.rightsEvidenceBundle.deleteMany({ where: { id: { in: evidenceBundleIds } } });
          }

          await tx.releaseRightsUpgradeRequest.deleteMany({
            where: { id: { in: rightsUpgradeRequestIds } },
          });
        }

        if (stemIds.length > 0) {
          // Delete marketplace dependents before the stems themselves.
          await this.deleteLegacyStemQualityRatings(tx, stemIds);

          const listings = await tx.stemListing.findMany({
            where: { stemId: { in: stemIds } },
            select: { id: true },
          });
          const listingIds = listings.map((listing) => listing.id);

          if (listingIds.length > 0) {
            await tx.stemPurchase.deleteMany({ where: { listingId: { in: listingIds } } });
          }

          await tx.stemListing.deleteMany({ where: { stemId: { in: stemIds } } });
          await tx.stemNftMint.deleteMany({ where: { stemId: { in: stemIds } } });
          await tx.stemPricing.deleteMany({ where: { stemId: { in: stemIds } } });
          await tx.stem.deleteMany({ where: { id: { in: stemIds } } });
        }

        if (trackIds.length > 0) {
          const libraryTracks = await tx.libraryTrack.findMany({
            where: {
              source: "remote",
              OR: [
                { id: { in: trackIds } },
                { catalogTrackId: { in: trackIds } },
              ],
            },
            select: { id: true },
          });
          const libraryTrackIds = libraryTracks.map((track) => track.id);
          const deletedTrackReferences = [...new Set([...trackIds, ...libraryTrackIds])];

          if (libraryTrackIds.length > 0) {
            await tx.libraryTrack.deleteMany({
              where: { id: { in: libraryTrackIds } },
            });
          }

          const playlists = await tx.playlist.findMany({
            where: { trackIds: { hasSome: deletedTrackReferences } },
            select: { id: true, trackIds: true },
          });
          for (const playlist of playlists) {
            await tx.playlist.update({
              where: { id: playlist.id },
              data: {
                trackIds: playlist.trackIds.filter((id) => !deletedTrackReferences.includes(id)),
              },
            });
          }

          // AI DJ listening signals are behavioural data about these tracks.
          await tx.agentSignal.deleteMany({ where: { trackId: { in: trackIds } } });
          // Delete any dependent content-protection or licensing records first
          await tx.dmcaReport.deleteMany({ where: { trackId: { in: trackIds } } });
          await tx.audioFingerprint.deleteMany({ where: { trackId: { in: trackIds } } });
          await tx.license.deleteMany({ where: { trackId: { in: trackIds } } });
          await tx.track.deleteMany({ where: { id: { in: trackIds } } });
        }

        await tx.release.delete({ where: { id: releaseId } });
      });
    } catch (error) {
      // A dependent row created after assertReleaseDeletable ran (or a relation
      // it does not know about) must surface as a conflict, not a 500.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
        throw new ConflictException({
          code: "release_has_dependents",
          message: "Something else still depends on this release, so it can't be deleted yet.",
        });
      }
      throw error;
    }

    // The drafts are gone with the commit; their audio is best-effort.
    for (const uri of detachedRemixes.storageUris) {
      await this.storageProvider.delete(uri).catch((error: unknown) => {
        // Ids only: the URI and the provider error body stay out of logs.
        console.warn(
          `[Catalog] Draft audio delete failed after release ${releaseId} was deleted (error=${error instanceof Error ? error.name : "unknown"})`,
        );
      });
    }
    for (const draft of detachedRemixes.removed) {
      this.eventBus.publish({
        eventName: "remix.draft_source_removed",
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        ...draft,
      });
    }

    this.clearCache();
    console.log(`[Catalog] Deleted release ${releaseId} with ${trackIds.length} tracks and ${stemIds.length} stems`);
    return { success: true };
  }

  /** Remix projects that use these tracks or stems in any way. */
  private remixDependentsWhere(trackIds: string[], stemIds: string[]): Prisma.RemixProjectWhereInput {
    return {
      OR: [
        { sourceTrackId: { in: trackIds } },
        { secondarySourceTrackId: { in: trackIds } },
        ...(stemIds.length > 0 ? [{ stems: { some: { stemId: { in: stemIds } } } }] : []),
      ],
    };
  }

  /** The dependents that are public: published, or holding a published release. */
  private publishedRemixDependentsWhere(trackIds: string[], stemIds: string[]): Prisma.RemixProjectWhereInput {
    return {
      AND: [
        this.remixDependentsWhere(trackIds, stemIds),
        { OR: [{ status: "published" }, { publishedReleaseId: { not: null } }] },
      ],
    };
  }

  /**
   * Detach unpublished remix projects from a release that is being deleted
   * (#2600, ADR-LD-5 §5). Runs inside the delete transaction, before the
   * stems and tracks go.
   *
   * - A project whose leading source is one of these tracks is removed with
   *   its stem rows and part takes (cascade). Its stored audio is returned so
   *   the caller can delete it after the commit.
   * - A project that only borrowed stems, or used a track as its second
   *   source (mashup), is kept: it loses those stems and the second source.
   *
   * A project published since the pre-check makes the whole delete fail with
   * the same conflict, because the rows are locked and re-read here.
   */
  private async detachUnpublishedRemixProjects(
    tx: Prisma.TransactionClient,
    trackIds: string[],
    stemIds: string[],
  ): Promise<{ removed: RemovedRemixDraft[]; storageUris: string[] }> {
    if (trackIds.length === 0) return { removed: [], storageUris: [] };

    const dependents = await tx.remixProject.findMany({
      where: this.remixDependentsWhere(trackIds, stemIds),
      select: { id: true },
    });
    if (dependents.length === 0) return { removed: [], storageUris: [] };
    const dependentIds = dependents.map((project) => project.id);

    // Serialize with publish, autosave and generation claims on each project.
    await tx.$queryRaw`SELECT "id" FROM "RemixProject" WHERE "id" IN (${Prisma.join(dependentIds)}) FOR UPDATE`;
    const projects = await tx.remixProject.findMany({
      where: { id: { in: dependentIds } },
      select: {
        id: true,
        title: true,
        status: true,
        creatorUserId: true,
        sourceTrackId: true,
        secondarySourceTrackId: true,
        publishedReleaseId: true,
        generationMetadata: true,
        sourceTrack: { select: { title: true } },
        partTakes: { select: { storageUri: true } },
      },
    });
    if (projects.some((project) => project.status === "published" || project.publishedReleaseId)) {
      throw new ConflictException(RELEASE_HAS_PUBLISHED_REMIXES);
    }

    const removedTrackIds = new Set(trackIds);
    const removed: RemovedRemixDraft[] = [];
    const storageUris: string[] = [];
    const keptIds: string[] = [];
    for (const project of projects) {
      if (!removedTrackIds.has(project.sourceTrackId)) {
        keptIds.push(project.id);
        continue;
      }
      removed.push({
        remixProjectId: project.id,
        creatorId: project.creatorUserId,
        sourceTrackId: project.sourceTrackId,
        projectTitle: project.title,
        sourceTrackTitle: project.sourceTrack.title,
      });
      storageUris.push(...remixDraftStorageUris(project.generationMetadata));
      for (const take of project.partTakes) {
        if (take.storageUri) storageUris.push(take.storageUri);
      }
    }

    if (keptIds.length > 0) {
      if (stemIds.length > 0) {
        await tx.remixProjectStem.deleteMany({
          where: { remixProjectId: { in: keptIds }, stemId: { in: stemIds } },
        });
      }
      // The second source is going: the project becomes single-source again.
      await tx.remixProject.updateMany({
        where: { id: { in: keptIds }, secondarySourceTrackId: { in: trackIds } },
        data: { secondarySourceTrackId: null, mashup: Prisma.DbNull },
      });
    }
    if (removed.length > 0) {
      await tx.remixProject.deleteMany({
        where: { id: { in: removed.map((project) => project.remixProjectId) } },
      });
    }
    return { removed, storageUris };
  }

  /**
   * Refuse deletion when other people's work or sales depend on the release,
   * instead of letting the foreign key surface as a 500 mid-transaction.
   */
  private async assertReleaseDeletable(trackIds: string[], stemIds: string[]) {
    if (trackIds.length === 0) {
      return;
    }

    const drop = await prisma.punchlineDrop.findFirst({
      where: { trackId: { in: trackIds } },
      select: { id: true },
    });
    if (drop) {
      throw new ConflictException({
        code: "release_has_punchline_drops",
        message: "This release has Punchline drops. Remove them before deleting the release.",
      });
    }

    // Only a published derivative blocks deletion (ADR-LD-5 §5, #2600). A
    // draft only its creator can see never does: it goes with the release.
    const remix = await prisma.remixProject.findFirst({
      where: this.publishedRemixDependentsWhere(trackIds, stemIds),
      select: { id: true },
    });
    if (remix) {
      throw new ConflictException(RELEASE_HAS_PUBLISHED_REMIXES);
    }

    // x402 settlements are the payment ledger for sold stem downloads.
    const settlement = stemIds.length > 0
      ? await prisma.x402Settlement.findFirst({
        where: { stemId: { in: stemIds } },
        select: { id: true },
      })
      : null;
    if (settlement) {
      throw new ConflictException({
        code: "release_has_sales",
        message: "Stems from this release have been sold, so it can't be deleted.",
      });
    }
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
      await this.lockManagedRelease(tx, releaseId, userId, "catalog_media");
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

  async getReleaseArtwork(releaseId: string, _artworkRevision?: string) {
    const release = await prisma.release.findUnique({
      where: { id: releaseId },
      select: { artworkData: true, artworkMimeType: true, artworkRevision: true, rightsRoute: true },
    });
    if (!release || !release.artworkData || !this.isPubliclyVisible(release.rightsRoute)) {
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

  async getTrackStreamForUser(
    releaseId: string,
    trackId: string,
    userId: string,
    options?: { range?: string },
  ) {
    const track = await prisma.track.findUnique({
      where: { id: trackId },
      select: {
        releaseId: true,
        release: {
          select: {
            artist: {
              select: { userId: true },
            },
          },
        },
      },
    });

    if (
      !track ||
      track.releaseId !== releaseId ||
      !(await hasReleaseManagementAccess(userId, releaseId, "catalog_read"))
    ) {
      return null;
    }

    return this.getTrackStream(trackId, { includeRestricted: true, range: options?.range });
  }

  /** The owner's track rendition (#2661), when one exists and they manage the release. */
  async resolveOwnerTrackRendition(
    releaseId: string,
    trackId: string,
    userId: string,
  ): Promise<StreamableStemRecord | null> {
    const track = await prisma.track.findUnique({ where: { id: trackId }, select: { releaseId: true } });
    if (!track || track.releaseId !== releaseId) return null;
    if (!(await hasReleaseManagementAccess(userId, releaseId, "catalog_read"))) return null;
    const stem = await this.resolveTrackStreamStem(trackId, { includeRestricted: true });
    return stem?.streamUri ? stem : null;
  }

  async getTrackStream(trackId: string, options?: AudioRequestOptions) {
    // Find the track's stems, preferring unencrypted playable audio
    const track = await prisma.track.findUnique({
      where: { id: trackId },
      select: {
        rightsRoute: true,
        release: {
          select: {
            rightsRoute: true,
            status: true,
          },
        },
        stems: {
          where: { isCurrent: true },
          select: { id: true, type: true, isEncrypted: true },
          orderBy: { type: 'asc' },
        },
      },
    });

    if (!track || track.stems.length === 0) return null;

    // #1793: a withdrawn release no longer licenses public streaming. The owner
    // path (getTrackStreamForUser) passes includeRestricted so an artist can
    // still listen to their own withdrawn release before deciding to restore it.
    // Purchased stems are NOT served from here — buyers download through
    // StemPurchase authorization, which withdrawal never touches.
    if (
      !options?.includeRestricted &&
      track.release.status === RELEASE_STATUS_WITHDRAWN
    ) {
      return null;
    }

    const effectiveRoute = this.getMostRestrictiveRoute(
      track.rightsRoute,
      track.release.rightsRoute,
    );
    if (!options?.includeRestricted && !this.isStreamingAllowed(effectiveRoute)) {
      return null;
    }

    // Priority: original → master → first unencrypted → first stem
    // Without this, alphabetical sort picks 'bass' (encrypted) before 'original'
    const preferredStem =
      track.stems.find(s => s.type === 'original') ||
      track.stems.find(s => s.type === 'master') ||
      track.stems.find(s => !s.isEncrypted) ||
      track.stems[0];

    return this.getStemBlob(preferredStem.id, options);
  }

  /**
   * The stem whose streaming rendition plays for a track (#2661), with the
   * same withdrawal and rights gating as the original stream path. The
   * preference order is unchanged: original, master, first unencrypted.
   */
  async resolveTrackStreamStem(
    trackId: string,
    options?: { includeRestricted?: boolean },
  ): Promise<StreamableStemRecord | null> {
    const track = await prisma.track.findUnique({
      where: { id: trackId },
      select: {
        rightsRoute: true,
        release: { select: { rightsRoute: true, status: true } },
        stems: {
          where: { isCurrent: true },
          select: STREAMABLE_STEM_SELECT,
          orderBy: { type: "asc" },
        },
      },
    });
    if (!track || track.stems.length === 0) return null;
    if (!options?.includeRestricted && track.release.status === RELEASE_STATUS_WITHDRAWN) return null;
    const effectiveRoute = this.getMostRestrictiveRoute(track.rightsRoute, track.release.rightsRoute);
    if (!options?.includeRestricted && !this.isStreamingAllowed(effectiveRoute)) return null;
    return (
      track.stems.find((stem) => stem.type === "original") ||
      track.stems.find((stem) => stem.type === "master") ||
      track.stems.find((stem) => !stem.isEncrypted) ||
      track.stems[0]
    );
  }

  /**
   * A stem the public blob and preview routes may play (#2661): current, not
   * withdrawn, streaming allowed. Callers serve its rendition only.
   */
  async resolvePublicStreamStem(stemId: string): Promise<StreamableStemRecord | null> {
    const stem = await prisma.stem.findUnique({
      where: { id: stemId },
      select: {
        ...STREAMABLE_STEM_SELECT,
        isCurrent: true,
        track: {
          select: {
            rightsRoute: true,
            release: { select: { rightsRoute: true, status: true } },
          },
        },
      },
    });
    if (!stem || !stem.isCurrent) return null;
    if (stem.track.release.status === RELEASE_STATUS_WITHDRAWN) return null;
    const effectiveRoute = this.getMostRestrictiveRoute(stem.track.rightsRoute, stem.track.release.rightsRoute);
    if (!this.isStreamingAllowed(effectiveRoute)) return null;
    const { isCurrent: _current, track: _track, ...streamable } = stem;
    return streamable;
  }

  async getStemBlob(stemId: string, options?: AudioRequestOptions): Promise<AudioPayload | null> {
    // Try finding by exact ID first
    let stem = await prisma.stem.findUnique({
      where: { id: stemId },
      select: {
        id: true,
        isCurrent: true,
        data: true,
        mimeType: true,
        uri: true,
        storageProvider: true,
        isEncrypted: true,
        source: true,
        track: {
          select: {
            rightsRoute: true,
            release: {
              select: {
                rightsRoute: true,
                status: true,
              },
            },
          },
        },
      },
    });

    // Fallback: if stemId looks like a filename (e.g. from a mockup URI), try searching by URI
    if (!stem) {
      stem = await prisma.stem.findFirst({
        // The filename lookup exists for local development URIs only
        // (`/catalog/stems/<file>/blob`); it must never match a cloud object.
        where: {
          uri: { contains: stemId },
          ...(options?.includeRestricted ? {} : { storageProvider: "local" }),
        },
        select: {
          id: true,
          isCurrent: true,
          data: true,
          mimeType: true,
          uri: true,
          storageProvider: true,
          isEncrypted: true,
          source: true,
          track: {
            select: {
              rightsRoute: true,
              release: {
                select: {
                  rightsRoute: true,
                  status: true,
                },
              },
            },
          },
        },
      });
    }

    if (!stem) return null;

    // #2661: the public route never returns an archive file from cloud storage.
    // Listeners receive the streaming rendition instead (StreamRenditionService);
    // only encrypted rows (ciphertext) and local development rows pass here.
    if (!options?.includeRestricted && stem.storageProvider !== "local" && !stem.isEncrypted) return null;

    // #1976: an official stem is a lossless file buyers pay for. This route is
    // unauthenticated, so it never serves one; buyers download through
    // `POST /encryption/download`, and internal callers pass `includeRestricted`.
    if (!options?.includeRestricted && isPaidLosslessStem(stem)) return null;

    // Replaced and pending stems are retained for audit and existing entitlements,
    // but the unauthenticated blob route must only serve the active revision.
    if (!options?.includeRestricted && !stem.isCurrent) return null;

    // #1793: the public side door. This route is unauthenticated and serves the
    // full stem, so a withdrawal that only gated `getTrackStream` would be one
    // anyone could step around with a URL. Gated behind `includeRestricted`
    // exactly like the rights check below, which is what keeps every internal
    // caller working — ingestion, stem quality and the artist's own playback
    // all pass that flag, and only the public controller route does not.
    //
    // This does not touch a buyer: purchased audio is served by
    // `EncryptionService` against a `StemPurchase` row and never comes through
    // here.
    if (!options?.includeRestricted && stem.track.release.status === "withdrawn") {
      return null;
    }

    const effectiveRoute = this.getMostRestrictiveRoute(
      stem.track.rightsRoute,
      stem.track.release.rightsRoute,
    );
    if (!options?.includeRestricted && !this.isStreamingAllowed(effectiveRoute)) {
      return null;
    }

    // 1. Data is stored in DB
    if (stem.data) {
      return { data: bytesToBuffer(stem.data), mimeType: stem.mimeType || "audio/mpeg" };
    }

    // 2. Local storage provider - try to read from disk
    if (stem.storageProvider === "local") {
      try {
        const { join } = await import("path");
        const { existsSync, readFileSync } = await import("fs");

        const filename = this.getLocalStemFilename(stem);
        const uploadDir = join(process.cwd(), "uploads", "stems");
        // DB-derived filename — containment (sweep from #1189 review).
        const { resolveContainedPath } = await import("../storage/path_containment");
        const absolutePath = resolveContainedPath(uploadDir, filename);

        if (absolutePath && existsSync(absolutePath)) {
          console.log(`[Catalog] Serving stem ${stem.id} from disk: ${absolutePath}`);
          return {
            data: readFileSync(absolutePath),
            mimeType: stem.mimeType || "audio/mpeg"
          };
        }
      } catch (err) {
        console.error(`[Catalog] Failed to read stem ${stem.id} from disk:`, err);
      }

      // A local catalog URI points back to this handler. Once its contained
      // disk lookup misses, fetching the URI would recursively call this same
      // route rather than discover another source.
      return null;
    }

    // 3. Provider-aware range reads remain available for callers that request
    // a byte range.  Full reads below use EncryptionService so a range
    // failure can never turn into an arbitrary network fetch.
    if (stem.uri && stem.storageProvider && stem.storageProvider !== "local") {
      if (options?.range) {
        try {
          const rangedData = await this.storageProvider.downloadRange(stem.uri, options.range);
          if (rangedData) {
            return {
              data: rangedData.data,
              mimeType: stem.mimeType || rangedData.mimeType || "audio/mpeg",
              range: {
                start: rangedData.start,
                end: rangedData.end,
                total: rangedData.total,
              },
            };
          }
        } catch (err) {
          console.error(`[Catalog] Failed to fetch range for stem ${stem.id} via storage provider:`, err);
        }
      }
    }

    // 4. Complete reads use the contained source loader.  Operational
    // failures retain the existing null result expected by catalog callers;
    // there is deliberately no generic HTTP fallback here.
    if (stem.uri) {
      try {
        console.log(`[Catalog] Fetching stem ${stem.id} through contained source loader: ${stem.uri}`);
        const fetchedData = await this.encryptionService.loadSourceBuffer(stem.uri);
        if (fetchedData) {
          return { data: fetchedData, mimeType: stem.mimeType || "audio/mpeg" };
        }
      } catch (err) {
        console.error(`[Catalog] Failed to load stem ${stem.id} through source loader:`, err);
      }
    }

    return null;
  }

  /**
   * The archive audio of a stem, decrypted when needed, for internal work only
   * (the streaming rendition transcode, #2661). Never send it to a listener.
   */
  async loadStemArchiveAudio(stemId: string): Promise<{ data: Buffer; mimeType: string } | null> {
    const stem = await prisma.stem.findUnique({
      where: { id: stemId },
      select: { uri: true, encryptionMetadata: true, data: true, mimeType: true },
    });
    if (!stem) return null;
    if (stem.encryptionMetadata) return this.loadStemPreviewAudio(stem);
    const blob = await this.getStemBlob(stemId, { includeRestricted: true });
    if (!blob) return null;
    return { data: Buffer.from(blob.data), mimeType: blob.mimeType || "audio/mpeg" };
  }

  async getStemPreview(stemId: string, _options?: { range?: string }) {
    const stem = await prisma.stem.findUnique({
      where: { id: stemId },
      select: {
        id: true,
        isCurrent: true,
        uri: true,
        encryptionMetadata: true,
        data: true,
        mimeType: true,
        source: true,
        track: {
          select: {
            rightsRoute: true,
            release: {
              select: {
                rightsRoute: true,
              },
            },
          },
        },
      },
    });

    if (!stem || !stem.isCurrent) throw new NotFoundException("Stem not found");
    if (
      !this.isStreamingAllowed(
        this.getMostRestrictiveRoute(
          stem.track.rightsRoute,
          stem.track.release.rightsRoute,
        ),
      )
    ) {
      throw new NotFoundException("Stem not found");
    }

    if (!stem.uri && !stem.data) throw new BadRequestException("Stem has no source URI or data");

    const load = () => this.loadStemPreviewAudio(stem);
    // #1976: an official stem is a lossless file buyers pay for; the public route
    // sends only a lossy MP3 transcode of it, bounded and cached (stem-preview.ts).
    // A separated stem kept as FLAC follows the same rule, but waits its turn: a
    // page that mixes the stems of a new track asks for all six at once.
    if (isPaidLosslessStem(stem)) {
      return lossyPreviewFor(stem.id, load, { queue: stem.source === "separated" });
    }
    return load();
  }

  private async loadStemPreviewAudio(stem: {
    uri: string | null;
    encryptionMetadata: string | null;
    data: Uint8Array | Buffer | null;
    mimeType: string | null;
  }): Promise<{ data: Buffer; mimeType: string }> {
    // Handle encrypted content
    // We prioritize this over stem.data because stem.data might contain the encrypted blob
    if (stem.encryptionMetadata) {
      // Use internal service credential (SBPR-004) for backend-initiated decryption.
      // The AES provider's verifyAccess() recognizes the sentinel zero-address + internalKey
      // combo and grants access without requiring a user wallet signature.
      const internalAuthSig = {
        address: "0x0000000000000000000000000000000000000000",
        sig: "preview-authorized",
        signedMessage: "Marketplace preview authorization",
        internalKey: process.env.INTERNAL_SERVICE_KEY,
      };

      const decryptedBuffer = await this.encryptionService.decrypt(
        stem.uri!,
        stem.encryptionMetadata,
        [], // No specific access conditions for public preview if we want to bypass Lit checks on backend
        internalAuthSig,
      );

      return { data: decryptedBuffer, mimeType: stem.mimeType || "audio/mpeg" };
    }

    if (stem.data) {
      return { data: Buffer.isBuffer(stem.data) ? stem.data : Buffer.from(stem.data), mimeType: stem.mimeType || "audio/mpeg" };
    }

    // Unencrypted external content
    const buffer = await this.fetchStemSourceBuffer(stem.uri!);

    return { data: buffer, mimeType: stem.mimeType || "audio/mpeg" };
  }

  private clearCache() {
    this.searchCache.clear();
  }

  /** Drops cached search results after a change made outside this service (#1976). */
  invalidateCache() {
    this.clearCache();
  }

  private parseRightsRoute(value?: string | null): UploadRightsRoute | null {
    if (!value) {
      return null;
    }

    return value as UploadRightsRoute;
  }

  /**
   * "Support a show" means a fan can pledge right now: an active campaign with
   * artist authority and escrow linkage. Campaigns follow resolved public
   * credits; legacy releases without credits can still use their manager
   * profile, and an ambiguous credit cannot make a campaign appear to belong to
   * an unverified artist identity. Null when no artist qualifies.
   */
  private pledgeOpenCampaignWhere(
    credits: Array<{ artistId: string | null; identityStatus: string }>,
    releaseArtistId: string | null,
  ): Prisma.ShowCampaignWhereInput | null {
    const artistIds = Array.from(
      new Set(
        [
          ...credits.filter((credit) => credit.identityStatus !== "ambiguous").map((credit) => credit.artistId),
          ...(credits.length === 0 ? [releaseArtistId] : []),
        ].filter((artistId): artistId is string => Boolean(artistId)),
      ),
    );
    if (artistIds.length === 0) return null;
    return {
      artistId: { in: artistIds },
      status: "active",
      artistAuthorityStatus: { in: PLEDGE_OPEN_ARTIST_AUTHORITY_STATUSES },
      contractAddress: { not: null },
      contractCampaignId: { not: null },
    };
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
    return this.isPubliclyVisible(this.getMostRestrictiveRoute(track.rightsRoute, track.release.rightsRoute));
  }

  private getMostRestrictiveRoute(...routes: Array<string | null | undefined>): UploadRightsRoute | null {
    let strictestRoute: UploadRightsRoute | null = null;

    for (const rawRoute of routes) {
      const route = this.parseRightsRoute(rawRoute);
      if (!route) {
        continue;
      }
      if (!strictestRoute || compareRouteSeverity(route, strictestRoute) > 0) {
        strictestRoute = route;
      }
    }

    return strictestRoute;
  }

  private isPubliclyVisible(route?: string | null): boolean {
    const parsedRoute = this.parseRightsRoute(route);
    if (!parsedRoute) {
      return true;
    }

    return getUploadRightsActions(parsedRoute).publicVisible;
  }

  private isStreamingAllowed(route?: string | null): boolean {
    const parsedRoute = this.parseRightsRoute(route);
    if (!parsedRoute) {
      return true;
    }

    return getUploadRightsActions(parsedRoute).streamingAllowed;
  }
}

/** A profile created from a credit name: public, no account behind it, unclaimed. */
function isUnclaimedPublicArtistProfile(artist: Pick<Artist, "profileType" | "userId" | "claimStatus">) {
  return artist.profileType === "public_artist"
    && artist.userId === null
    && artist.claimStatus === "unclaimed";
}
