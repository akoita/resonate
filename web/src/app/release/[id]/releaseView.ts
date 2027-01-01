import {
  Release,
  type AudioReplacementStatus,
  type Track,
  getReleaseTrackStreamUrl,
  getStemPreviewUrl,
} from "../../../lib/api";
import type { Translator } from "../../../i18n/translator";

// Helper to get duration from track's first stem
export const getTrackDuration = (track: { stems?: Array<{ durationSeconds?: number | null }> }): number => {
  return track.stems?.[0]?.durationSeconds ?? 0;
};

const normalizeArtistCredit = (value?: string | null) =>
  (value || "")
    .trim()
    .toLowerCase()
    .replace(/^[\s._-]*\d+[\s._-]+/, "")
    .replace(/[\s._-]+/g, " ");

export const getReleaseArtistCredit = (release: Release | null | undefined, tLabels: Translator<"Labels">) =>
  release?.primaryArtist || release?.artist?.displayName || tLabels("unknownArtist");

export const getTrackArtistCredit = (track: Track, release: Release | null | undefined, tLabels: Translator<"Labels">) => {
  const trackArtist = track.artist?.trim();
  const releaseArtist = getReleaseArtistCredit(release, tLabels);
  if (!trackArtist) return releaseArtist;

  const normalizedTrackArtist = normalizeArtistCredit(trackArtist);
  const normalizedTitle = normalizeArtistCredit(track.title);
  if (normalizedTrackArtist && normalizedTrackArtist === normalizedTitle) {
    return releaseArtist;
  }

  return trackArtist;
};

export const MIXER_STEM_TYPES = ["vocals", "drums", "bass", "piano", "guitar", "other"] as const;

export const audioReplacementStatusLabel = (status: AudioReplacementStatus, t: Translator<"ReleasePage">) => {
  switch (status) {
    case "processing": return t("audio.queued");
    case "separating": return t("audio.separating");
    case "encrypting": return t("audio.securing");
    case "storing": return t("audio.saving");
    case "complete": return t("audio.complete");
    case "failed": return t("audio.failed");
  }
};

export const normalizeStemType = (type?: string | null): string => type?.trim().toLowerCase() ?? "";

export const hasMixerStem = (
  stems?: Array<{ type?: string | null }> | null,
  selectedType?: string,
): boolean => {
  const normalizedSelectedType = normalizeStemType(selectedType);

  return stems?.some((stem) => {
    const type = normalizeStemType(stem.type);
    if (!type || type === "original" || type === "master") {
      return false;
    }
    return normalizedSelectedType ? type === normalizedSelectedType : true;
  }) ?? false;
};

type PlaybackStem = NonNullable<Track["stems"]>[number];

export const withPreviewUrlsForMixerStems = (stems?: PlaybackStem[]): PlaybackStem[] | undefined => {
  return stems?.map((stem) => {
    if (!hasMixerStem([stem])) {
      return stem;
    }

    return {
      ...stem,
      uri: getStemPreviewUrl(stem.id),
      isEncrypted: false,
      encryptionMetadata: null,
    };
  });
};

export const isPreviewBackedMixerStem = (
  stem?: { id?: string | null; uri?: string | null; isEncrypted?: boolean } | null,
): boolean => {
  if (!stem?.id || !stem.uri) {
    return false;
  }

  return !stem.isEncrypted && stem.uri === getStemPreviewUrl(stem.id);
};

export type MintReadiness = {
  ready: boolean;
  protectionId?: bigint;
};

export function parseProtectionTokenId(value?: string | null): bigint | undefined {
  if (!value) return undefined;
  try {
    const parsed = BigInt(value);
    return parsed > 0n ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function slugifyReleaseTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function hashReleaseTracks(
  releaseId: string,
  trackIds: string[],
  token: string,
): Promise<`0x${string}`> {
  const buffers = await Promise.all(
    trackIds.map(async (trackId) => {
      const response = await fetch(
        getReleaseTrackStreamUrl(releaseId, trackId, { ownerScoped: true }),
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );
      if (!response.ok) {
        throw new Error(`Failed to fetch track audio for attestation (${trackId}).`);
      }
      return response.arrayBuffer();
    }),
  );

  const combined = new Uint8Array(
    buffers.reduce((total, buffer) => total + buffer.byteLength, 0),
  );
  let offset = 0;
  for (const buffer of buffers) {
    combined.set(new Uint8Array(buffer), offset);
    offset += buffer.byteLength;
  }

  const digest = await crypto.subtle.digest("SHA-256", combined);
  return `0x${Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")}` as `0x${string}`;
}

export const formatRightsLabel = (value?: string | null): string | null => {
  if (!value) {
    return null;
  }

  return value
    .toLowerCase()
    .split("_")
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(" ");
};

/**
 * Listener-facing AI-provenance label for a published remix release (#1196),
 * mirroring the studio's honest grounding copy (#1194) in third person.
 */
export const remixProvenanceLabel = (
  grounding: string | null | undefined, t: Translator<"ReleasePage">,
): { text: string; ai: boolean } | null => {
  switch (grounding) {
    case "stem_audio":
      return {
        text: t("provenance.stems"),
        ai: false,
      };
    case "stem_plus_ai":
      return {
        text: t("provenance.stemsPlusAi"),
        ai: true,
      };
    case "audio_conditioned":
      return {
        text: t("provenance.conditioned"),
        ai: true,
      };
    case "feature_conditioned":
      return {
        text: t("provenance.matched"),
        ai: true,
      };
    case "prompt_only":
      return {
        text: t("provenance.prompt"),
        ai: true,
      };
    default:
      return null;
  }
};

export const formatRightsUpgradeStatusLabel = (value: string | null | undefined, t: Translator<"ReleasePage">): string => {
  switch (value) {
    case "submitted":
      return t("rightsStatus.submitted");
    case "under_review":
      return t("rightsStatus.underReview");
    case "more_evidence_requested":
      return t("rightsStatus.moreEvidence");
    case "approved_standard_escrow":
      return t("rightsStatus.cleared");
    case "approved_trusted_fast_path":
      return t("rightsStatus.trusted");
    case "denied":
      return t("rightsStatus.denied");
    default:
      return t("rightsStatus.none");
  }
};

export const getRightsUpgradeStatusColor = (status?: string | null): { bg: string; fg: string } => {
  if (status === "approved_standard_escrow" || status === "approved_trusted_fast_path")
    return { bg: "rgba(16, 185, 129, 0.12)", fg: "#6ee7b7" };
  if (status === "submitted" || status === "under_review" || status === "more_evidence_requested")
    return { bg: "rgba(245, 158, 11, 0.12)", fg: "#fcd34d" };
  if (status === "denied")
    return { bg: "rgba(239, 68, 68, 0.12)", fg: "#fca5a5" };
  return { bg: "rgba(96, 165, 250, 0.12)", fg: "#93c5fd" };
};

export const isPublicReleaseRoute = (route?: string | null): boolean => {
  return !route || ["LIMITED_MONITORING", "STANDARD_ESCROW", "TRUSTED_FAST_PATH"].includes(route);
};

export const isMarketplaceAllowedRoute = (route?: string | null): boolean => {
  return !route || ["STANDARD_ESCROW", "TRUSTED_FAST_PATH"].includes(route);
};

export const formatReleaseStatusLabel = (status: string | null | undefined, t: Translator<"ReleasePage">): string => {
  switch (status) {
    case "ready":
      return t("status.ready");
    case "processing":
      return t("status.processing");
    case "failed":
      return t("status.attention");
    case "pending":
      return t("status.preparing");
    case "draft":
      return t("status.draft");
    default:
      return status ? formatRightsLabel(status) || status : t("status.unknown");
  }
};

export const getReleaseStatusTone = (status?: string | null): "neutral" | "success" | "warning" | "danger" => {
  if (status === "ready") return "success";
  if (status === "failed") return "danger";
  if (status === "processing" || status === "pending") return "warning";
  return "neutral";
};

export const getRightsTone = (route?: string | null) => {
  switch (route) {
    case "BLOCKED":
      return {
        border: "rgba(239, 68, 68, 0.35)",
        background: "rgba(127, 29, 29, 0.18)",
        color: "#fca5a5",
        badgeBg: "rgba(239, 68, 68, 0.12)",
        icon: "x-circle" as const,
      };
    case "QUARANTINED_REVIEW":
      return {
        border: "rgba(245, 158, 11, 0.35)",
        background: "rgba(120, 53, 15, 0.18)",
        color: "#fcd34d",
        badgeBg: "rgba(245, 158, 11, 0.12)",
        icon: "alert-triangle" as const,
      };
    case "LIMITED_MONITORING":
      return {
        border: "rgba(96, 165, 250, 0.35)",
        background: "rgba(75, 75, 75, 0.18)",
        color: "#93c5fd",
        badgeBg: "rgba(96, 165, 250, 0.12)",
        icon: "eye" as const,
      };
    case "TRUSTED_FAST_PATH":
      return {
        border: "rgba(16, 185, 129, 0.35)",
        background: "rgba(6, 78, 59, 0.18)",
        color: "#6ee7b7",
        badgeBg: "rgba(16, 185, 129, 0.12)",
        icon: "shield-check" as const,
      };
    default:
      return {
        border: "rgba(255, 255, 255, 0.12)",
        background: "rgba(255, 255, 255, 0.04)",
        color: "rgba(255,255,255,0.88)",
        badgeBg: "rgba(255, 255, 255, 0.06)",
        icon: "help-circle" as const,
      };
  }
};
