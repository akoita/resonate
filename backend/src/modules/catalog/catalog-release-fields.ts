import { BadRequestException } from "@nestjs/common";
import { moodSpellings } from "./mcp_search_terms";
import { Prisma, type Artist, type ShowArtistAuthorityStatus } from "@prisma/client";
import type { UploadRightsRoute } from "../rights/upload-rights-policy";
import { normalizeCreditName, resolveCreditedArtistName } from "../shared/artist_attribution";
import { RELEASE_STATUS_WITHDRAWN, WITHDRAWABLE_RELEASE_STATUSES } from "./track-availability";
import { deriveReleaseAiDisclosureSummary, toAiDisclosureRecord } from "./ai-disclosure.policy";
import { DEFAULT_SEPARATION_MODEL } from "../shared/stem-source";
import type { RemixSourceHoldReason } from "./remix-source-hold";
import type { AiDisclosureDbFields, PlayerActionKey, ReleaseWithdrawalState } from "./catalog.types";

export const SOURCE_HOLD_RESTORE_MESSAGES: Record<RemixSourceHoldReason, string> = {
  source_removed: "The original track was taken down, so this remix can't be restored.",
  source_under_review: "The original track is under review, so this remix can't be restored yet.",
  source_consent_revoked: "The original artist has switched off remixing, so this remix can't be restored for now.",
  source_withdrawn: "The original release is withdrawn from streaming, so this remix can't be restored for now.",
};

export const RELEASE_HAS_PUBLISHED_REMIXES = {
  code: "release_has_remixes",
  message: "Published remixes are built on this release, so it can't be deleted.",
} as const;

export const PUBLIC_RELEASE_ROUTES: UploadRightsRoute[] = [
  "LIMITED_MONITORING",
  "STANDARD_ESCROW",
  "TRUSTED_FAST_PATH",
];
export const SOURCE_STEM_TYPES = new Set(["original", "master"]);

/**
 * The `source` columns of a stem the ingestion worker produced (#1976): a
 * separated stem names its model; the full-mix rows (`original`, `master`) have
 * no source. Official stems are written by OfficialStemsService, never here.
 */
export function workerStemSourceColumns(stemType: string, modelVersion: string | null | undefined) {
  if (SOURCE_STEM_TYPES.has(String(stemType || "").toLowerCase())) {
    return { source: null, separationModel: null };
  }
  return {
    source: "separated" as const,
    separationModel: modelVersion?.trim() || DEFAULT_SEPARATION_MODEL,
  };
}
// Mirrors AUTHORIZED_STATUSES in ../shows/shows.service.ts; keep local to avoid importing service internals.
export const PLEDGE_OPEN_ARTIST_AUTHORITY_STATUSES: ShowArtistAuthorityStatus[] = [
  "artist_authorized",
  "trusted_source_authorized",
];

export const STREAMABLE_STEM_SELECT = {
  id: true,
  type: true,
  source: true,
  isEncrypted: true,
  storageProvider: true,
  streamUri: true,
  streamMimeType: true,
} as const;

export function withNormalizedAiDisclosure<T extends AiDisclosureDbFields>(track: T) {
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

export function withReleaseAiDisclosure<
  T extends { tracks: Array<AiDisclosureDbFields> },
>(release: T) {
  return {
    ...release,
    tracks: release.tracks.map(withNormalizedAiDisclosure),
    aiDisclosure: deriveReleaseAiDisclosureSummary(release.tracks),
  };
}

export const RELEASE_ARTIST_CREDITS_SELECT = {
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

export const AI_DISCLOSURE_SELECT = {
  aiDisclosureLevel: true,
  aiContributionFacets: true,
  aiDisclosureSource: true,
  aiDisclosureVersion: true,
  aiDeclaredAt: true,
} as const;

/** Fields describing where a release sits in the #1793 withdrawal lifecycle. */
export const RELEASE_WITHDRAWAL_SELECT = {
  id: true,
  title: true,
  status: true,
  statusBeforeWithdrawal: true,
  withdrawnAt: true,
  withdrawalReason: true,
  sourceHoldReason: true,
} as const;

export function toWithdrawalState(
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

export function normalizeTrackMetadataInput(value: unknown): { title?: string; explicit?: boolean } {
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

export function normalizeWithdrawalReason(value?: string | null): string | null {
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

export function normalizeMoodTags(value?: string[] | null) {
  const normalized = (value || [])
    .map((entry) => entry.trim())
    .filter(Boolean);
  return Array.from(new Set(normalized)).slice(0, 8);
}

export function splitFeaturedArtists(value?: string[] | string | null) {
  const entries = Array.isArray(value) ? value : (value || "").split(",");
  return entries.map(normalizeCreditName).filter(Boolean).slice(0, 20);
}

export function publicArtistCreditName(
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

export function sanitizeRecommendationReasons(value?: string[] | null) {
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

/** Release statuses whose tracks have public "About this track" facts. */
export const ABOUT_RELEASE_STATUSES = new Set<string>([...WITHDRAWABLE_RELEASE_STATUSES, RELEASE_STATUS_WITHDRAWN]);

/** Tracks listed per release in an MCP search result. */
export const MCP_SEARCH_TRACKS_PER_RELEASE = 25;
/** Releases anyone may find: finished, and not held back by their rights route. */
export const PUBLIC_RELEASE_WHERE = {
  status: { in: ["ready", "published"] },
  OR: [{ rightsRoute: null }, { rightsRoute: { in: PUBLIC_RELEASE_ROUTES } }],
} satisfies Prisma.ReleaseWhereInput;

/** How many releases the word-by-word search ranks before keeping the best (#2853). */
export const MCP_TERM_CANDIDATES_MAX = 100;

/** Releases whose title, credited names, genre, mood or track titles match the text. */
export function mcpTextMatch(text: string): Prisma.ReleaseWhereInput {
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

export const PLAYER_ACTION_LABELS: Record<PlayerActionKey, string> = {
  save: "Save",
  add_to_playlist: "Add to playlist",
  inspect_stems: "Inspect stems",
  buy_license: "Buy or license",
  remix: "Remix",
  artist_room: "Artist room",
  shows_campaign: "Support a show",
  collect_drop: "Collect",
};

/** A profile created from a credit name: public, no account behind it, unclaimed. */
export function isUnclaimedPublicArtistProfile(artist: Pick<Artist, "profileType" | "userId" | "claimStatus">) {
  return artist.profileType === "public_artist"
    && artist.userId === null
    && artist.claimStatus === "unclaimed";
}
