/**
 * The published vocabulary of the Resonate model (#2851).
 *
 * Many model values are plain strings whose meaning used to live only in
 * code. This is the one place that says what each value means, in words an
 * assistant or a contributor can read. It is served without sign-in as the
 * MCP resource `resonate://vocabulary` and documented in
 * docs/architecture/model_vocabulary.md.
 *
 * Each meaning map is typed by the code's own value list, so adding a value
 * without a meaning does not compile; `model_vocabulary.spec.ts` also checks
 * the lists against the code and the documentation.
 */
import { CATALOG_VISIBILITIES, type CatalogVisibility } from "../../db/catalog_scope";
import {
  RELEASE_STATUSES,
  TRACK_CONTENT_STATUSES,
  TRACK_PROCESSING_STATUSES,
  type ReleaseStatus,
  type TrackContentStatus,
  type TrackProcessingStatus,
} from "../catalog/catalog_values";
import type { TrackUnavailableReason } from "../catalog/track-availability";
import { CONSENT_CHOICE_VALUES } from "../participation/consent_choices";
import { UPLOAD_RIGHTS_ROUTES, type UploadRightsRoute } from "../rights/upload-rights-policy";

export const MODEL_VOCABULARY_VERSION = "2026-12-03";

export type VocabularyEntity = {
  /** The public name, used in tools, docs and links. */
  name: string;
  meaning: string;
  /** The table behind it, for contributors. Public names never depend on it. */
  table: string;
};

export const VOCABULARY_ENTITIES: readonly VocabularyEntity[] = [
  { name: "artist", table: "Artist", meaning: "A music artist profile. The account that uploads or manages a release is not necessarily the artist credited on it." },
  { name: "release", table: "Release", meaning: "A single, EP or album: the unit an artist publishes." },
  { name: "track", table: "Track", meaning: "One recording on a release." },
  { name: "credit", table: "ReleaseArtistCredit", meaning: "An artist credited on a release (main, featured, producer…). The credited artist is who a track is by." },
  { name: "stem", table: "Stem", meaning: "One separated part of a track (vocals, drums, bass…), which producers may license." },
  { name: "playlist", table: "Playlist", meaning: "A listener's own ordered list of tracks." },
  { name: "saved track", table: "LibraryTrack", meaning: "A track a listener saved to their library." },
  { name: "focus session", table: "AssistantFocusSession", meaning: "A timed listening set an assistant started for a listener, confirmed on their own Resonate." },
  { name: "budget session", table: "Session", meaning: "A spending budget for an agent acting for a user. Not a listening session." },
];

type Meanings<T extends string> = Record<T, string>;

const RELEASE_STATUS_MEANINGS: Meanings<ReleaseStatus> = {
  draft: "Created by the artist, not yet uploaded for processing. Not public.",
  processing: "Audio is being separated, encrypted and stored. Not public yet.",
  ready: "Processed and listenable by the public, when its rights route allows it.",
  published: "Released to the public, when its rights route allows it.",
  failed: "Processing failed. Not public; the artist can upload again.",
  withdrawn: "The artist withdrew it from streaming. Saved copies and playlists keep it, but it does not play.",
  duplicate_consolidated: "A duplicate upload merged into another release. Not public.",
};

const TRACK_PROCESSING_MEANINGS: Meanings<TrackProcessingStatus> = {
  pending: "Waiting to be processed.",
  separating: "Being separated into stems.",
  encrypting: "Stems are being encrypted.",
  storing: "Stems are being stored.",
  complete: "Processing finished.",
  failed: "Processing failed.",
};

const TRACK_CONTENT_MEANINGS: Meanings<TrackContentStatus> = {
  clean: "No open rights issue.",
  quarantined: "Held while a rights issue is reviewed. Does not play.",
  dmca_removed: "Taken down after a rights complaint. Does not play.",
};

const TRACK_UNAVAILABLE_MEANINGS: Meanings<TrackUnavailableReason> = {
  removed: "The track or its release no longer exists.",
  rights_removed: "Taken down after a rights complaint.",
  under_review: "Held while a rights issue is reviewed.",
  restricted: "The track's or release's rights route does not allow public streaming.",
  not_published: "The release is not public: a draft, still processing, failed, or merged into another release.",
  local_file: "A file on the listener's own device, not in the catalog.",
};

const RIGHTS_ROUTE_MEANINGS: Meanings<UploadRightsRoute> = {
  BLOCKED: "Not allowed on Resonate. Never public.",
  QUARANTINED_REVIEW: "Held for a rights review before anything is public.",
  LIMITED_MONITORING: "Public, from an uploader not yet verified; marketplace and payouts are restricted.",
  STANDARD_ESCROW: "Public, from a verified independent or trusted artist, under standard escrow.",
  TRUSTED_FAST_PATH: "Public, from an artist linked to an approved distributor, label, official team or catalog operator.",
};

const CATALOG_VISIBILITY_MEANINGS: Meanings<CatalogVisibility> = {
  public: "Anyone can find and play this artist's music.",
  restricted: "Only accounts with full catalog access see this artist's music.",
};

type ConsentValues = typeof CONSENT_CHOICE_VALUES;
type AgentChoice = "assistantFocusUse" | "agentLicensing" | "agentAiUse";

const AGENT_CHOICE_MEANINGS: { [K in AgentChoice]: Meanings<ConsentValues[K][number]> } = {
  assistantFocusUse: {
    allowed: "Assistant focus sessions may pick this artist's tracks.",
    disabled: "Assistant focus sessions never pick this artist's tracks.",
  },
  agentLicensing: {
    ask: "Creator agents may find this music for licensing, always as a request the artist answers.",
    disabled: "Creator agents never offer this music for licensing.",
  },
  agentAiUse: {
    ask: "Agents may ask the artist to use this music with AI or for training; nothing happens without a yes.",
    never: "Agents never ask to use this music with AI or for training.",
  },
};

export type VocabularyField = {
  /** "<entity>.<field>", in public names. */
  field: string;
  meaning: string;
  values: Array<{ value: string; meaning: string }>;
};

function field<T extends string>(name: string, meaning: string, order: readonly T[], meanings: Meanings<T>): VocabularyField {
  return { field: name, meaning, values: order.map((value) => ({ value, meaning: meanings[value] })) };
}

export const VOCABULARY_FIELDS: readonly VocabularyField[] = [
  field("release.status", "Where a release is in its life, from draft to public.", RELEASE_STATUSES, RELEASE_STATUS_MEANINGS),
  field("release.rightsRoute", "How a release's rights were assessed, which decides whether it can be public.", UPLOAD_RIGHTS_ROUTES, RIGHTS_ROUTE_MEANINGS),
  field("track.processingStatus", "Where a track's audio processing is.", TRACK_PROCESSING_STATUSES, TRACK_PROCESSING_MEANINGS),
  field("track.contentStatus", "Whether a rights issue holds the track back.", TRACK_CONTENT_STATUSES, TRACK_CONTENT_MEANINGS),
  field(
    "track.availability.reason",
    "Why a track a listener saved or listed does not play right now.",
    Object.keys(TRACK_UNAVAILABLE_MEANINGS) as TrackUnavailableReason[],
    TRACK_UNAVAILABLE_MEANINGS,
  ),
  field("artist.catalogVisibility", "Who can see an artist's music.", CATALOG_VISIBILITIES, CATALOG_VISIBILITY_MEANINGS),
  field(
    "artist.assistantFocusUse",
    "The artist's choice for assistant focus sessions.",
    CONSENT_CHOICE_VALUES.assistantFocusUse,
    AGENT_CHOICE_MEANINGS.assistantFocusUse,
  ),
  field(
    "artist.agentLicensing",
    "The artist's choice for licensing requests from creator agents.",
    CONSENT_CHOICE_VALUES.agentLicensing,
    AGENT_CHOICE_MEANINGS.agentLicensing,
  ),
  field(
    "artist.agentAiUse",
    "The artist's choice for AI use and training requests from agents.",
    CONSENT_CHOICE_VALUES.agentAiUse,
    AGENT_CHOICE_MEANINGS.agentAiUse,
  ),
];

export type ModelVocabulary = {
  version: string;
  entities: readonly VocabularyEntity[];
  fields: readonly VocabularyField[];
};

export const MODEL_VOCABULARY: ModelVocabulary = {
  version: MODEL_VOCABULARY_VERSION,
  entities: VOCABULARY_ENTITIES,
  fields: VOCABULARY_FIELDS,
};
