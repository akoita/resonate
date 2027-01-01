import type { AiDisclosureLevel } from "@prisma/client";
import { deriveReleaseAiDisclosureSummary, toAiDisclosureRecord } from "./ai-disclosure.policy";
import type { RemixDraftSourceRemovedEvent } from "../../events/event_types";

/** An unpublished remix project removed with its source release (#2600). */
export type RemovedRemixDraft = Pick<
  RemixDraftSourceRemovedEvent,
  "remixProjectId" | "creatorId" | "sourceTrackId" | "projectTitle" | "sourceTrackTitle"
>;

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
export type AudioPayload = { data: Buffer; mimeType?: string | null; range?: AudioRange };
export type AudioRequestOptions = { includeRestricted?: boolean; range?: string };

export type StreamableStemRecord = {
  id: string;
  type: string;
  source: "separated" | "official" | null;
  isEncrypted: boolean;
  storageProvider: string;
  streamUri: string | null;
  streamMimeType: string | null;
};
export type ReleaseArtistCreditInput = {
  artistId?: string | null;
  displayName?: string | null;
  role: string;
  sortOrder?: number;
};

export type AiDisclosureDbFields = {
  aiDisclosureLevel: AiDisclosureLevel;
  aiContributionFacets: string[];
  aiDisclosureSource: string;
  aiDisclosureVersion: string | null;
  aiDeclaredAt: Date | null;
};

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
