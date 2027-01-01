import type { AiDisclosure, TrackAvailability } from "./catalog";

export type APIPlaylist = {
  id: string;
  userId: string;
  name: string;
  trackIds: string[];
  folderId?: string | null;
  visibility?: PlaylistVisibility;
  /** "user" for playlists the listener makes; "resonance" for a year saved from Resonance. */
  kind?: string;
  recapYear?: number | null;
  createdAt: string;
  updatedAt: string;
};

export type PlaylistVisibility = "private" | "public";

export type PublicPlaylistTrack = {
  id: string;
  title: string;
  artist: string | null;
  album: string | null;
  duration: number | null;
  /** Public catalog stream path (prepend API_BASE), or null for owner-device-only tracks. */
  streamPath: string | null;
  artworkPath: string | null;
  catalogTrackId: string | null;
  releaseId: string | null;
  playable: boolean;
  /** The track's AI declaration; null for local files, absent on older responses. */
  aiDisclosure?: AiDisclosure | null;
  /**
   * Why the entry is (not) playable (#1793). Absent on older responses, in
   * which case `playable` alone decides.
   */
  availability?: TrackAvailability;
};

export type PublicPlaylistView = {
  id: string;
  name: string;
  visibility: PlaylistVisibility;
  ownerUserId: string;
  ownerDisplayName: string | null;
  isOwner: boolean;
  isSaved: boolean;
  trackCount: number;
  playableTrackCount: number;
  /**
   * The owner's device files left out for this viewer (#2506): their details
   * stay private, only the count is shared. 0 for the owner. Optional for
   * older responses.
   */
  privateTrackCount?: number;
  /**
   * Catalog tracks left out because this viewer sees only the open catalog
   * (#2836). Never named, only counted. Optional for older responses.
   */
  restrictedTrackCount?: number;
  tracks: PublicPlaylistTrack[];
  createdAt: string;
  updatedAt: string;
};

export type SavedPlaylistView = PublicPlaylistView & {
  savedPlaylistId: string;
  savedAt: string;
  available: boolean;
};

/** A public playlist as it appears in catalog/discovery surfaces (cover mosaic + counts). */
export type PublicPlaylistSummary = {
  id: string;
  name: string;
  ownerUserId: string;
  ownerDisplayName: string | null;
  trackCount: number;
  playableTrackCount: number;
  /** Absolute artwork URLs (already prefixed with API_BASE), up to 4, for a cover mosaic. */
  coverArtworkUrls: string[];
  createdAt: string;
  updatedAt: string;
};

export type APIFolder = {
  id: string;
  userId: string;
  name: string;
  createdAt: string;
  playlists?: APIPlaylist[];
};

// ========== Library API ==========

export type APILibraryTrack = {
  id: string;
  userId: string;
  source: "local" | "remote";
  title: string;
  artist?: string | null;
  albumArtist?: string | null;
  album?: string | null;
  year?: number | null;
  genre?: string | null;
  duration?: number | null;
  /** Local files only: position on the album and credits, from tags or the listener's edit. */
  trackNumber?: number | null;
  discNumber?: number | null;
  label?: string | null;
  copyright?: string | null;
  isrc?: string | null;
  composer?: string | null;
  producer?: string | null;
  sourcePath?: string | null;
  fileSize?: number | null;
  /** Name of the library folder the file was found in (never a full path). */
  sourceFolder?: string | null;
  catalogTrackId?: string | null;
  /** Authoritative catalog identity, enriched when listing saved catalog tracks. */
  releaseId?: string | null;
  creditedArtistId?: string | null;
  creditedArtistName?: string | null;
  remoteUrl?: string | null;
  remoteArtworkUrl?: string | null;
  stemType?: string | null;
  tokenId?: string | null;
  listingId?: string | null;
  purchaseDate?: string | null;
  isOwned?: boolean;
  previewUrl?: string | null;
  /** Local files only: the listener's private online copy, when they made one (#3081). */
  onlineCopy?: PersonalUpload | null;
  /** Own files only: the artist's release that plays in its place right now (#3180). */
  replacedBy?: { catalogTrackId: string };
  createdAt: string;
  updatedAt: string;
};

/** Where a file the listener put online stands. */
/**
 * How sure a match is (#3180). `sure`: the same recording code, sound or
 * names. `likely`: names a person would call the same at a glance. `check`:
 * only the listener can tell.
 */
export type CatalogMatchConfidence = "sure" | "likely" | "check";

/** A song the listener brought themselves that its artist released on Resonate. */
export type CatalogMatch = {
  /** The listener's own library row. */
  trackId: string;
  catalogTrackId: string;
  releaseId: string;
  title: string;
  artist: string;
  releaseTitle: string;
  /** Its place on the release. */
  position: number | null;
  duration: number | null;
  /** A path on the API, or null when the release has no cover. */
  artworkPath: string | null;
  /** The listener's song as they have it. */
  own: { title: string; artist: string | null; album: string | null; duration: number | null };
  confidence: CatalogMatchConfidence;
  /** What the match rests on: the recording code, the sound, or the names. */
  reason: "code" | "sound" | "names";
  namesDiffer: boolean;
  /** The artist's version is already in the listener's library. */
  inLibrary: boolean;
};

/** One of the listener's own files and the artist's release that plays in its place (#3180). */
export type CatalogSwap = { trackId: string; catalogTrackId: string };

export type PersonalUploadStatus = "uploading" | "processing" | "ready" | "failed";

/** A private online copy of one of the listener's own files (#3081). */
export type PersonalUpload = {
  id: string;
  /** The library row the copy belongs to. */
  trackId: string;
  status: PersonalUploadStatus;
  failureCode: string | null;
  durationSeconds: number;
  partBytes: number;
  partCount: number;
  receivedParts: number;
  /** Signed path on the API, readable without a session. */
  artworkUrl: string | null;
};

export type PersonalUploadOverview = {
  enabled: boolean;
  /** An operator stopped this account from adding more. What is online keeps playing. */
  blocked?: boolean;
  usedSeconds: number;
  limitSeconds: number;
  maxFileBytes: number;
  maxTrackSeconds: number;
  extensions: string[];
  uploads: PersonalUpload[];
};

/** One listener on the operator's view of listeners' own music (#3081). */
export type AdminPersonalUploadListener = {
  userId: string;
  displayName: string | null;
  email: string | null;
  usedSeconds: number;
  files: number;
  lastAddedAt: string | null;
  blockedAt: string | null;
};

/** Room used by listeners' own music. Never what the music is. */
export type AdminPersonalUploadReport = {
  enabled: boolean;
  usedSeconds: number;
  totalSeconds: number;
  perListenerSeconds: number;
  listenerCount: number;
  files: { ready: number; sending: number; preparing: number; failed: number; waitingDeletion: number };
  listeners: AdminPersonalUploadListener[];
};

/** A MusicBrainz release offered by "Look up details" in Edit album (#2538). */
export type AlbumLookupMatch = {
  id: string;
  title: string;
  artist: string;
  year: number | null;
  country: string | null;
  label: string | null;
  trackCount: number | null;
  trackCountMatches: boolean;
  sourceUrl: string;
};

export type AlbumLookupDetails = {
  id: string;
  year: number | null;
  genre: string | null;
  label: string | null;
  sourceUrl: string;
};
