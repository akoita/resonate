/** Artist social links (#1419) — each a full https-normalized URL; absent/empty keys are omitted. */
export type ArtistSocialLinks = {
  x?: string;
  instagram?: string;
  tiktok?: string;
  youtube?: string;
  soundcloud?: string;
};

export type ArtistProfile = {
  id: string;
  userId?: string | null;
  displayName: string;
  payoutAddress?: string | null;
  profileType?: string | null;
  claimStatus?: string | null;
  imageUrl?: string | null;
  summary?: string | null;
  website?: string | null;
  socialLinks?: ArtistSocialLinks | null;
  remixConsent?: ArtistRemixConsent | null;
  /** Whose music the account uploads. Only the owner's own view carries it; null when never answered. */
  uploadsFor?: ArtistUploadsFor | null;
};

/** "own": the account is the artist. "managed": a manager or label credits each release's artist. */
export type ArtistUploadsFor = "own" | "managed";

export type ArtistRemixConsent = "allowed" | "disabled";

export type ArtistSettingsResponse = {
  schemaVersion: "artist-settings/v1";
  artistId: string;
  remixConsent: ArtistRemixConsent;
  uploadsFor: ArtistUploadsFor | null;
  updatedAt: string;
};

export type ArtistSearchResult = {
  id: string;
  displayName: string;
  imageUrl?: string | null;
  profileType?: string | null;
  claimStatus?: string | null;
  canRequestClaim?: boolean;
};

/** Artist participation agreement and consent choices (#2666). */
export type ParticipationConsentChoices = {
  remixConsent: "allowed" | "disabled";
  aiRemixApproval: "required" | "not_required";
  aiSourceUse: "allowed" | "disabled";
  stemListing: "allowed" | "disabled";
  /** #2826 "Agents and my music". */
  assistantFocusUse: "allowed" | "disabled";
  agentLicensing: "ask" | "disabled";
  agentAiUse: "ask" | "never";
};

export type ParticipationAgreementText = {
  version: string;
  text: string;
  textHash: string;
  placeholder: boolean;
  available: boolean;
};

export type ParticipationConsentChange = {
  setting: keyof ParticipationConsentChoices;
  previousValue: string | null;
  value: string;
  source: "onboarding" | "settings";
  changedAt: string;
};

export type ArtistParticipationStatus = {
  artistId: string;
  agreement: Omit<ParticipationAgreementText, "text">;
  required: boolean;
  accepted: { version: string; textHash: string; acceptedAt: string } | null;
  needsAcceptance: boolean;
  acceptances: Array<{ version: string; textHash: string; acceptedAt: string }>;
  choices: ParticipationConsentChoices;
  defaultChoices: ParticipationConsentChoices;
  history: ParticipationConsentChange[];
};

/** #1968: private follow state of the signed-in listener; there is no public follower count. */
/** `own`: the caller owns or manages this profile, so there is nothing to follow. */
export type ArtistFollowStatus = { following: boolean; own?: true };

/** Where the listener was when they followed; only used if it belongs to the artist. */
export type ArtistFollowContext = {
  releaseId?: string;
  trackId?: string;
  /** Identifier-shaped surface label, e.g. `release_page` or `artist_page`. */
  source?: string;
};

export type ArtistEnrichmentField =
  | "imageUrl" | "summary" | "website" | "x" | "instagram"
  | "tiktok" | "youtube" | "soundcloud";

export type ArtistEnrichmentCandidate = {
  id: string;
  name: string;
  disambiguation?: string | null;
  area?: string | null;
  type?: string | null;
  score?: number | null;
  sourceUrl: string;
};

export type ArtistEnrichmentSuggestion = {
  field: ArtistEnrichmentField;
  value: string;
  sourceUrl: string;
  sourceLabel: string;
  confidence: "high" | "medium" | "low";
  rights?: { license: string; attribution?: string; descriptionUrl: string };
};

export type ArtistEnrichmentSuggestions = {
  candidate: ArtistEnrichmentCandidate;
  suggestions: ArtistEnrichmentSuggestion[];
  warnings: string[];
};

export type ArtistClaimStatus = "pending" | "approved" | "rejected" | "revoked";

export type ArtistClaim = {
  id: string;
  artistId: string;
  status: ArtistClaimStatus;
  createdAt: string;
  reviewedAt?: string | null;
};

export type PendingArtistClaim = ArtistClaim & {
  claimantUserId: string;
  evidence: string;
  artist: { id: string; displayName: string };
};

export type ArtistClaimDecision = "approve" | "reject";

export type MyArtistClaim = Pick<ArtistClaim, "status" | "createdAt" | "reviewedAt"> & {
  updatedAt: string;
  artist: { id: string; displayName: string; imageUrl?: string | null; canRequestClaim: boolean };
};
