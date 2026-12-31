import { toCompositionInput, type CompositionDraft } from "./composition";
import type { OfficialParts } from "./officialStems";
import { getAiDisclosureValidationIssue, type AiDisclosure, type ArtistSearchResult } from "./api";

/** One track waiting to be published. */
export type UploadTrack = {
  id: string;
  /** The file's name. */
  name: string;
  /** "reading" until the tags in the file have been read. */
  status: "reading" | "ready";
  file: File;
  /** The cover embedded in the file, ready to upload. */
  artworkBlob?: Blob;
  /** The artist's own lossless parts of this track, sent right after the song. */
  parts?: OfficialParts;
  metadata: {
    title: string;
    artist: string;
    isrc: string;
    explicit: boolean;
    featuredArtists: string;
    aiDisclosure: AiDisclosure;
    /** #2669: optional composition details, sent with the track. */
    composition?: CompositionDraft;
  };
};

export type ReleaseDraft = {
  releaseType: string;
  releaseTitle: string;
  primaryArtist: string;
  genre: string;
  moods: string[];
  label: string;
  releaseDate: string;
  remixPrice: string;
  commercialPrice: string;
  artworkBlob: Blob | undefined;
};

export const MAX_FILE_SIZE_MB = 200;
export const MAX_TOTAL_SIZE_MB = 500;
const MB = 1024 * 1024;

const AUDIO_EXTENSION = /\.(mp3|wav|flac|aiff?|m4a|ogg)$/i;
const AUDIO_TYPES = ["mpeg", "wav", "flac", "aiff", "x-aiff", "m4a", "ogg"];

/** Audio file endings that can end up in a title, from a file name or a tag written from one. */
const TITLE_EXTENSION = /\.(mp3|wav|wave|flac|aiff?|m4a|aac|ogg|oga|opus|wma|alac)$/i;

/**
 * A clean title to suggest for an uploaded track: the audio file ending goes,
 * and so does the release's artist when it leads the title ("Artist - Song").
 * Only a suggestion: the uploader edits the field freely afterwards.
 */
export function suggestTrackTitle(raw: string, releaseArtist = ""): string {
  const whole = raw.trim();
  let title = whole.replace(TITLE_EXTENSION, "").trim();
  const artist = releaseArtist.trim();
  if (artist) {
    const lead = title.slice(0, artist.length);
    // A dash with space around it, or underscores standing in for it; never the hyphen inside a word.
    const rest = title.slice(artist.length).match(/^(?:\s+[-–—:|]\s+|\s*[–—]\s*|_+-_+|:\s+)(.+)$/);
    if (rest && lead.localeCompare(artist, undefined, { sensitivity: "accent" }) === 0) title = rest[1].trim();
  }
  return title || whole;
}

export function emptyReleaseDraft(primaryArtist = "", now = new Date()): ReleaseDraft {
  return {
    releaseType: "single",
    releaseTitle: "",
    primaryArtist,
    genre: "",
    moods: [],
    label: "",
    releaseDate: now.toISOString().split("T")[0],
    remixPrice: "5",
    commercialPrice: "25",
    artworkBlob: undefined,
  };
}

/** `unit` is the word for a byte in the reader's language: "B", or "o" in French. */
export function formatFileSize(bytes: number, unit = "B"): string {
  if (bytes < 1024) return `${bytes} ${unit}`;
  if (bytes < MB) return `${(bytes / 1024).toFixed(1)} K${unit}`;
  if (bytes < 1024 * MB) return `${(bytes / MB).toFixed(1)} M${unit}`;
  return `${(bytes / (1024 * MB)).toFixed(2)} G${unit}`;
}

/** Why a chosen audio file cannot be used, or null when it can. */
export function audioFileProblem(file: Pick<File, "name" | "type" | "size">): "unsupported" | "tooBig" | null {
  if (!AUDIO_EXTENSION.test(file.name) && !AUDIO_TYPES.some((type) => file.type === `audio/${type}`)) return "unsupported";
  return file.size > MAX_FILE_SIZE_MB * MB ? "tooBig" : null;
}

export function totalUploadBytes(tracks: UploadTrack[], draft: ReleaseDraft): number {
  return tracks.reduce((sum, track) => sum + track.file.size, 0) + (draft.artworkBlob?.size ?? 0);
}

/** The usual release type for a number of tracks, offered until the artist picks one. */
export function suggestedReleaseType(trackCount: number): "single" | "ep" | "album" {
  if (trackCount <= 1) return "single";
  return trackCount <= 6 ? "ep" : "album";
}

export type UploadGap =
  | { field: "releaseTitle" | "primaryArtist" | "tracks" }
  | { field: "trackTitle" | "aiDisclosure" | "aiFacets"; trackId: string };

/** What still has to be filled in before a release can be published, in page order. */
export function uploadGaps(draft: ReleaseDraft, tracks: UploadTrack[]): UploadGap[] {
  const gaps: UploadGap[] = [];
  if (tracks.length === 0) gaps.push({ field: "tracks" });
  if (!draft.releaseTitle.trim()) gaps.push({ field: "releaseTitle" });
  if (!draft.primaryArtist.trim()) gaps.push({ field: "primaryArtist" });
  for (const track of tracks) {
    if (!track.metadata.title.trim()) gaps.push({ field: "trackTitle", trackId: track.id });
    const issue = getAiDisclosureValidationIssue(track.metadata.aiDisclosure);
    if (issue === "declaration_required") gaps.push({ field: "aiDisclosure", trackId: track.id });
    if (issue === "facets_required") gaps.push({ field: "aiFacets", trackId: track.id });
  }
  return gaps;
}

/** The `metadata` part of the upload request. */
export function buildReleaseMetadata(
  draft: ReleaseDraft,
  tracks: UploadTrack[],
  selectedPrimaryArtist: Pick<ArtistSearchResult, "id" | "displayName"> | null,
) {
  return {
    type: draft.releaseType || "single",
    title: draft.releaseTitle,
    primaryArtist: draft.primaryArtist,
    artistCredits: [{
      role: "main",
      displayName: draft.primaryArtist.trim(),
      ...(selectedPrimaryArtist?.displayName.trim().toLowerCase() === draft.primaryArtist.trim().toLowerCase()
        ? { artistId: selectedPrimaryArtist.id }
        : {}),
    }],
    genre: draft.genre || undefined,
    moods: draft.moods,
    label: draft.label || undefined,
    releaseDate: draft.releaseDate || undefined,
    remixPrice: draft.remixPrice || undefined,
    // Business use is by request (#3133): no fixed price is sent any more.
    tracks: tracks.map(({ metadata }) => ({
      title: metadata.title,
      artist: metadata.artist || draft.primaryArtist || undefined,
      isrc: metadata.isrc || undefined,
      explicit: metadata.explicit,
      featuredArtists: metadata.featuredArtists ? metadata.featuredArtists.split(",").map((name) => name.trim()) : [],
      aiDisclosure: {
        level: metadata.aiDisclosure.level,
        facets: metadata.aiDisclosure.facets,
      },
      composition: metadata.composition ? toCompositionInput(metadata.composition) ?? undefined : undefined,
    })),
  };
}

/** The whole upload request: account, metadata, files in track order, and the cover. */
export function buildReleaseUpload(
  artistId: string,
  draft: ReleaseDraft,
  tracks: UploadTrack[],
  selectedPrimaryArtist: Pick<ArtistSearchResult, "id" | "displayName"> | null,
): FormData {
  const body = new FormData();
  body.append("artistId", artistId);
  body.append("metadata", JSON.stringify(buildReleaseMetadata(draft, tracks, selectedPrimaryArtist)));
  for (const track of tracks) body.append("files", track.file);
  const cover = draft.artworkBlob ?? tracks[0]?.artworkBlob;
  if (cover) body.append("artwork", cover, "artwork.png");
  return body;
}

/** The address recorded with the release's protection record: made from its title. */
export function releaseMetadataUri(releaseTitle: string): string {
  const slug = releaseTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `resonate://release/${slug}`;
}

/** SHA-256 of every audio file, one after the other, in track order. */
export async function hashTrackFiles(files: File[]): Promise<`0x${string}`> {
  const buffers = await Promise.all(files.map((file) => file.arrayBuffer()));
  const combined = new Uint8Array(buffers.reduce((total, buffer) => total + buffer.byteLength, 0));
  let offset = 0;
  for (const buffer of buffers) {
    combined.set(new Uint8Array(buffer), offset);
    offset += buffer.byteLength;
  }
  const digest = await crypto.subtle.digest("SHA-256", combined);
  return `0x${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export type PublishProblem =
  | "tooLarge"
  | "network"
  | "funding"
  | "alreadyAttested"
  | "alreadyStaked"
  | "wrongWallet"
  | "blocked"
  | "other";

/** Which plain explanation fits an error raised while publishing. */
export function publishProblem(message: string): PublishProblem {
  if (/File too large|\b413\b|Content Too Large|ERR_FAILED/.test(message)) return "tooLarge";
  if (/Failed to fetch|NetworkError|CORS/.test(message)) return "network";
  if (message.includes("ERC20: transfer amount exceeds balance")) return "funding";
  if (message.includes("Content Protection stake") && message.includes("smart account")) return "funding";
  if (message.includes("already been attested")) return "alreadyAttested";
  if (message.includes("already been deposited")) return "alreadyStaked";
  if (message.includes("does not own this Content Protection record")) return "wrongWallet";
  if (message.includes("blacklisted")) return "blocked";
  return "other";
}

/** The server's own explanation, without its status code. */
export function readableUploadError(message: string): string {
  return message.replace(/^API \d{3}:\s*/, "").trim();
}
