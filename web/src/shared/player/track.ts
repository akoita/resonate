/**
 * A track as the player handles it: a catalog stream, a stem the listener owns,
 * or a file on the device. Platform-neutral; each client stores and plays it
 * its own way.
 */
import type { AiDisclosure, PersonalUpload } from "../api/types";

export interface LocalTrack {
  id: string;
  title: string;
  artist: string | null;
  albumArtist: string | null;
  album: string | null;
  year: number | null;
  genre: string | null;
  duration: number | null;
  /** Local files only: position on the album, from tags or the listener's edit. */
  trackNumber?: number | null;
  discNumber?: number | null;
  /** Local files only: credits, from tags or the listener's edit. */
  label?: string | null;
  copyright?: string | null;
  isrc?: string | null;
  composer?: string | null;
  producer?: string | null;
  /**
   * Device cache only, never synced: the version of tag reading this device
   * last applied to the file, so older imports fill in new tags once.
   */
  tagsVersion?: number;
  blobKey?: string; // Optional for remote tracks
  artworkKey?: string | null;
  /** The online copy's cover that this device's own cover matches, or is newer than. Kept on this device only. */
  coverOnlineVersion?: string | null;
  createdAt: string;
  catalogTrackId?: string | null;
  artistId?: string | null;
  creditedArtistId?: string | null;
  creditedArtistName?: string | null;
  releaseId?: string | null;
  aiDisclosure?: AiDisclosure | null;
  remoteUrl?: string; // For streaming catalog
  /**
   * AI DJ sessions only (#2796): the artist's own-voice intro for this track,
   * played just before it. Set when the DJ queues the track, never otherwise.
   */
  djIntro?: { url: string; durationMs: number } | null;
  remoteArtworkUrl?: string; // For streaming catalog
  stems?: Array<{
      id: string;
      uri: string;
      type: string;
      durationSeconds?: number | null;
      isEncrypted?: boolean;
      encryptionMetadata?: string | null;
      storageProvider?: string | null;
  }>;
  sourcePath?: string;
  fileSize?: number;
  /**
   * Name of the library folder the file was found in, synced to the account
   * so another device can offer to add the same folder. A name, never a path.
   */
  sourceFolder?: string;

  // Source type: "local" (device file) or "remote" (platform-hosted)
  source?: "local" | "remote";

  // Stem ownership extensions
  stemType?: string;
  tokenId?: string;
  // Source catalog track id (drives the eligibility-backed Remix CTA, #1175)
  sourceTrackId?: string;
  // Source catalog track title, for the multi-stem Remix action (#2042)
  sourceTrackTitle?: string;
  // Best license tier the holder bought; null when only listed (#2042)
  licenseType?: "personal" | "remix" | "commercial" | null;
  // Bought, or only listed for sale by this wallet (#2042)
  holding?: "purchased" | "listed";
  /** ISO date until which the download of a purchased stem is held (#1776); unset when delivered. */
  deliveryHeldUntil?: string;
  /**
   * True when the licence bought carries no file: a part separated from the
   * mix, licensed for Remix Studio (#3134). Purchases made before keep theirs.
   */
  licenseWithoutFile?: boolean;
  listingId?: string; // If listed for sale
  purchaseDate?: string;
  isOwned?: boolean;
  previewUrl?: string; // For remote preview which might differ from full track

  /**
   * Local files only: the listener's private online copy, which plays on all
   * their devices. Null when the account has none, undefined when not known.
   */
  onlineCopy?: PersonalUpload | null;
  /**
   * Local files only, from the account, never stored on the device: the
   * artist's release that plays in this file's place right now (#3180). The
   * track is still the listener's file; see `isReplacedByArtistVersion`.
   */
  replacedBy?: { catalogTrackId: string };
  /** Local files only, set at runtime: this device can reach the file itself. */
  onThisDevice?: boolean;
  /** Set at runtime: it plays here, from this device or from the online copy. */
  available?: boolean;
}

/** Why a local track cannot play here, when it cannot. */
export type LocalPlaybackProblem =
  /** The file was imported on another device; nothing links it here. */
  | "other_device"
  /** Linked on this device, but the browser has not been allowed to read it. */
  | "needs_permission"
  /** Linked on this device, but the file was moved, renamed or deleted. */
  | "missing"
  /** Its online copy is still being sent or prepared. */
  | "preparing"
  /** Its online copy exists, but Resonate could not be reached. */
  | "unreachable";

export type TrackPlayback = { url: string; problem: null } | { url: null; problem: LocalPlaybackProblem | "no_audio" };
