"use client";

import { formatRightsRoute } from "../../../lib/rightsRoute";
import { Suspense, useRef, useEffect, useMemo, useState, useCallback } from "react";
import { isReleaseShareable } from "../../../lib/releaseShare";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  ApiRequestError,
  getRelease,
  getReleaseManagementAccess,
  replaceTrackAudio,
  getTrackAudioFileValidationError,
  TRACK_AUDIO_FILE_ACCEPT,
  Release,
  type AudioReplacementStatus,
  type ResourceManagementAccess,
  type Track,
  getLatestReleaseRightsUpgradeRequest,
  type ReleaseRightsUpgradeRequestRecord,
  updateRelease,
  updateTrackMetadata,
  updateTrackDescriptor,
  setTrackArtistNote,
  draftTrackArtistNote,
  deleteTrackArtistNote,
  uploadTrackIntro,
  deleteTrackIntro,
  getOwnerTrackIntroObjectUrl,
  getTrackDescriptorVocabulary,
  type TrackDescriptorVocabulary,
  type TrackArtistNote,
  type TrackArtistIntro,
  updateReleaseArtwork,
  getReleaseArtworkUrl,
  getOwnerScopedTrackStreamObjectUrl,
  waitForReleaseAvailability,
  getReleaseContentProtectionStatus,
  type ReleaseContentProtectionData,
  listMyTrustedSourceLinks,
  type TrustedSourceArtistLinkRecord,
} from "../../../lib/api";
import { LocalTrack, listTracks, saveTracksMetadata } from "../../../lib/localLibrary";
import { Button } from "../../../components/ui/Button";
import { RemixCta } from "../../../components/remix/RemixCta";
import { useBreakpoint } from "../../../hooks/useBreakpoint";
import { usePlayer } from "../../../lib/playerContext";
import { AddToPlaylistModal } from "../../../components/library/AddToPlaylistModal";
import { useStartDjFromSeed } from "../../../components/agent/StartDjFromSeedButton";
import { MixerConsole } from "../../../components/player/MixerConsole";
import { QueueActionsButton } from "../../../components/player/QueueActionsButton";
import { ArtistCampaignLink } from "../../../components/shows/ArtistCampaignLink";
import { releaseCampaignArtistIdentity } from "../../../lib/shows";
import { useQueueActions } from "../../../lib/useQueueActions";
import { registerVisibleInterval } from "../../../lib/visibleInterval";
import { ownedDemandTrack, stemDemandContext } from "../../../lib/stemDemandContext";
import { useToast } from "../../../components/ui/Toast";
import { formatDuration } from "../../../lib/metadataExtractor";
import { useAuth } from "../../../components/auth/AuthProvider";
import { useRequireSignIn } from "../../../components/auth/useRequireSignIn";
import {
  artistCreditHref,
  creditedArtistForName,
  libraryAlbumHref,
  publicReleaseHref,
} from "../../../lib/artistRoutes";
import { displayGenre, getCatalogReleaseArtworkUrl } from "../../../lib/catalogDisplay";
import { seesFullRightsPanel } from "../../../lib/releaseRights";
import { useProductSurfaces } from "../../../hooks/useProductSurfaces";
import { useRecordRecentView } from "../../../components/home/RecordRecentView";
import { isCatalogReleaseFullySaved, releaseActionNoun } from "../../../lib/libraryNavigation";
import { buildTrackStreamUrl } from "../../../lib/urlUtils";
import { signedInWithEmail } from "../../../lib/hostedKernelAccount";
import { passkeyPromptClosed } from "../../../lib/signedInAccount";
import { BatchMintListModal } from "../../../components/marketplace/BatchMintListModal";
import { useAttestAndStake, type BatchStemItem } from "../../../hooks/useContracts";
import { useTrustTier } from "../../../hooks/useTrustTier";
import { TrackActionMenu } from "../../../components/ui/TrackActionMenu";
import { ConfirmDialog } from "../../../components/ui/ConfirmDialog";
import { ErrorDetailsDialog } from "../../../components/ui/ErrorDetailsDialog";
import {
  useWebSockets,
  TrackStatusUpdate,
  ReleaseStatusUpdate,
  ReleaseProgressUpdate,
  type ReleaseRightsRequestUpdate,
} from "../../../hooks/useWebSockets";
import { StemPricingPanel } from "../../../components/release/StemPricingPanel";
import {
  isFullyAiGenerated,
} from "../../../lib/fullyAiNotForSale";
import { OfficialStemsPanel } from "../../../components/release/OfficialStemsPanel";
import { PunchlineDropsPanel, tracksWithVocalsStem } from "../../../components/punchline/PunchlineDropsPanel";
import { PunchlineCollectModule } from "../../../components/punchline/PunchlineCollectModule";
import {
  formatCollectSummaryValue,
  scrollToPunchlineSection,
  type PunchlineCollectSummary,
} from "../../../components/punchline/punchlineCollectHelpers";
import { LicensingInfoSection } from "../../../components/release/LicensingInfoSection";
import { LicenceTermsFold, ReleaseAbout } from "../../../components/release/ReleaseAbout";
import { ReleaseArtistNote } from "../../../components/release/ReleaseArtistNote";
import { ReleaseLive } from "../../../components/release/ReleaseLive";
import { ReleaseShareButton } from "../../../components/release/ReleaseShareButton";
import { MoreByArtist } from "../../../components/release/MoreByArtist";
import { DeferredMount } from "../../../components/system/DeferredMount";
import { ProcessingFailureCallout } from "../../../components/release/ProcessingFailureCallout";
import { ReleaseOverviewStrip } from "../../../components/release/ReleaseOverviewStrip";
import { FollowArtistButton } from "../../../components/artist/FollowArtistButton";
import { summarizeProcessingFailure } from "../../../components/release/processingFailure";
import ReleaseContentProtection from "../../../components/content-protection/ReleaseContentProtection";
import { ReleaseMoodsEditor } from "../../../components/content/ReleaseMoodsEditor";
import { AiDisclosureBadge } from "../../../components/content/AiDisclosureBadge";
import { TrackDescriptorEditor, type DescriptorDraft } from "../../../components/content/TrackDescriptorEditor";
import { TrackArtistNoteEditor } from "../../../components/content/TrackArtistNoteEditor";
import { TrackArtistIntroEditor } from "../../../components/content/TrackArtistIntroEditor";
import ReportContentModal from "../../../components/disputes/ReportContentModal";
import ReleaseRightsUpgradeModal from "../../../components/rights/ReleaseRightsUpgradeModal";
import { DEFAULT_MARKETPLACE_LISTING_PRICE_WEI } from "../../../lib/stakeSafeListingPrice";
import { RIGHTS_VERIFICATION_COPY, normalizeRightsVerificationState } from "../../../lib/verificationSemantics";
import { buildReleaseRightsOnboardingContext } from "../../../lib/rightsOnboarding";
import {
  classifyAudioReplacementTrack,
  isAudioReplacementActive,
  safeAudioReplacementFailureMessage,
  withAudioRevision,
} from "../../../lib/audioReplacement";
import "../../../styles/license-badges.css";
import { ReleaseCompositionSection } from "../../../components/catalog/ReleaseCompositionSection";
import { CollectionPlayButton } from "../../../components/player/CollectionPlayButton";
import { useKnownText } from "../../../i18n/CatalogProvider";
import { useLabels } from "../../../i18n/useLabels";
import {
  MIXER_STEM_TYPES,
  type MintReadiness,
  audioReplacementStatusLabel,
  formatReleaseStatusLabel,
  formatRightsLabel,
  formatRightsUpgradeStatusLabel,
  getReleaseArtistCredit,
  getReleaseStatusTone,
  getRightsTone,
  getRightsUpgradeStatusColor,
  getTrackArtistCredit,
  getTrackDuration,
  hasMixerStem,
  hashReleaseTracks,
  isMarketplaceAllowedRoute,
  isPreviewBackedMixerStem,
  isPublicReleaseRoute,
  normalizeStemType,
  parseProtectionTokenId,
  slugifyReleaseTitle,
  withPreviewUrlsForMixerStems,
} from "./releaseView";
import { releaseStyles } from "./releaseStyles";
import { RemixProvenance } from "./RemixProvenance";
import { RightsUpgradeCard } from "./RightsUpgradeCard";
import { RightsMonitorCard } from "./RightsMonitorCard";
import { ReleaseMarketplace } from "./ReleaseMarketplace";

/** The pencil on the release page's edit-in-place buttons. */
function EditPencilIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function ReleaseDetailsContent() {
  const say = useKnownText();
  const tReleasePage = useTranslations("ReleasePage");
  const tCommon = useTranslations("Common");
  const tLabels = useTranslations("Labels");
  const tPlayerPage = useTranslations("PlayerPage");
  const { id } = useParams();
  const router = useRouter();
  const startDjFromSeed = useStartDjFromSeed();
  const searchParams = useSearchParams();
  const {
    playQueue,
    mixerMode,
    toggleMixerMode,
    setMixerVolumes,
    isPlaying,
    currentTrack,
  } = usePlayer();
  const queueActions = useQueueActions();
  const { addToast } = useToast();
  const { token, userId, openAccount, role } = useAuth();
  const requireSignIn = useRequireSignIn();
  const t = useTranslations("Release");
  const tDj = useTranslations("Dj");
  const { releaseType, stemType } = useLabels();
  const locale = useLocale();
  const { surfaces } = useProductSurfaces();
  const { trustTier } = useTrustTier();
  const { attestAndStake, pending: attestationPending } = useAttestAndStake();
  const { isPhone } = useBreakpoint();
  // Owner-only info cards (rights-upgrade request + limited monitoring
  // banner) are heavy and dominate the mobile above-the-fold. Default
  // them collapsed on phone; user taps the summary row to expand.
  const [rightsUpgradeCardOpen, setRightsUpgradeCardOpen] = useState(false);
  const [rightsMonitorCardOpen, setRightsMonitorCardOpen] = useState(false);
  useEffect(() => {
    setRightsUpgradeCardOpen(!isPhone);
    setRightsMonitorCardOpen(!isPhone);
  }, [isPhone]);
  const [release, setRelease] = useState<Release | null>(null);
  const [catalogAccess, setCatalogAccess] = useState<ResourceManagementAccess | null>(null);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [isSavingTitle, setIsSavingTitle] = useState(false);
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [trackTitleDraft, setTrackTitleDraft] = useState("");
  const [trackExplicitDraft, setTrackExplicitDraft] = useState(false);
  const [isSavingTrack, setIsSavingTrack] = useState(false);
  const [descriptorVocabulary, setDescriptorVocabulary] = useState<TrackDescriptorVocabulary | null>(null);
  const [isReleaseSaved, setIsReleaseSaved] = useState(false);
  // Release-level Punchline summary reported up by the collect module, driving
  // the above-the-fold discovery affordances (hero CTA + overview-strip cell).
  const [punchlineSummary, setPunchlineSummary] =
    useState<PunchlineCollectSummary | null>(null);
  // #1479: Home Drops shelf lands visitors with ?focus=moments — once the
  // collect module reports its drops, scroll + pulse it exactly once.
  const focusMomentsHandledRef = useRef(false);
  useEffect(() => {
    if (focusMomentsHandledRef.current) return;
    if (searchParams.get("focus") !== "moments") return;
    if (!punchlineSummary || punchlineSummary.momentCount === 0) return;
    focusMomentsHandledRef.current = true;
    scrollToPunchlineSection("punchline-collect-module");
  }, [searchParams, punchlineSummary]);
  const [loading, setLoading] = useState(true);
  const [attestationFlowPending, setAttestationFlowPending] = useState(false);
  const [isUpdatingArtwork, setIsUpdatingArtwork] = useState(false);
  const [uploadingTrackAudioId, setUploadingTrackAudioId] = useState<string | null>(null);
  // #1492: owner-only inline correction of the credited artist (primaryArtist).
  const [isEditingCreditedArtist, setIsEditingCreditedArtist] = useState(false);
  const [creditedArtistDraft, setCreditedArtistDraft] = useState("");
  const [isSavingCreditedArtist, setIsSavingCreditedArtist] = useState(false);
  const [tracksToAddToPlaylist, setTracksToAddToPlaylist] = useState<LocalTrack[] | null>(null);
  const [selectedTrackIds, setSelectedTrackIds] = useState<Set<string>>(new Set());
  /** The owner looking at the page as a listener sees it: every managing tool is put away. */
  const [listenerView, setListenerView] = useState(false);
  const [trackStems, setTrackStems] = useState<Record<string, string>>({}); // trackId -> stemType (e.g. 'vocals')
  const [expandedNftTracks, setExpandedNftTracks] = useState<Set<string>>(new Set());
  const artworkInputRef = useRef<HTMLInputElement>(null);
  const trackAudioInputRef = useRef<HTMLInputElement>(null);
  const selectedTrackForAudioReplacementRef = useRef<string | null>(null);
  const audioReplacementStatusesRef = useRef(new Map<string, AudioReplacementStatus | null>());
  const ownerScopedTrackUrlsRef = useRef<Record<string, { audioRevision: string | null; url: string }>>({});
  const completedAudioRevisionsRef = useRef(new Map<string, string>());
  const [completedAudioRevisionTick, setCompletedAudioRevisionTick] = useState(0);
  const rememberCompletedAudioRevision = useCallback((trackId: string, audioRevision: string) => {
    const cached = ownerScopedTrackUrlsRef.current[trackId];
    if (cached?.url.startsWith("blob:")) URL.revokeObjectURL(cached.url);
    delete ownerScopedTrackUrlsRef.current[trackId];
    completedAudioRevisionsRef.current.set(trackId, audioRevision);
    setCompletedAudioRevisionTick((current) => current + 1);
  }, []);
  const rightsUpgradeStatusRef = useRef<string | null>(null);
  const [recentlyCompletedTracks, setRecentlyCompletedTracks] = useState<Set<string>>(new Set());
  const [confirmDialog, setConfirmDialog] = useState<{ title: string; message: string; variant: "danger" | "warning" | "default"; confirmLabel: string; onConfirm: () => Promise<void> } | null>(null);
  const [trackProgress, setTrackProgress] = useState<Record<string, number>>({});
  const [selectedNftStems, setSelectedNftStems] = useState<Set<string>>(new Set());
  const [batchModalStems, setBatchModalStems] = useState<BatchStemItem[] | null>(null);
  const [batchModalProtectionId, setBatchModalProtectionId] = useState<bigint | undefined>(undefined);
  const [freshReleaseProtectionId, setFreshReleaseProtectionId] = useState<bigint | undefined>(undefined);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showRightsUpgradeModal, setShowRightsUpgradeModal] = useState(false);
  // `undefined` until the first answer, so the page never guesses while it loads.
  const [releaseProtection, setReleaseProtection] = useState<ReleaseContentProtectionData | null | undefined>(undefined);
  const [rightsUpgradeRequest, setRightsUpgradeRequest] = useState<ReleaseRightsUpgradeRequestRecord | null>(null);
  const [trustedSourceLinks, setTrustedSourceLinks] = useState<TrustedSourceArtistLinkRecord[]>([]);
  const [errorDetails, setErrorDetails] = useState<{ title: string; message: string } | null>(null);
  const indexedReleaseProtectionId = parseProtectionTokenId(releaseProtection?.tokenId);
  const availableReleaseProtectionId = freshReleaseProtectionId ?? indexedReleaseProtectionId;
  const shouldWaitForPendingRelease = searchParams.get("pending") === "1";
  const rightsTone = getRightsTone(release?.rightsRoute);
  const rightsRouteLabel = say(formatRightsRoute(release?.rightsRoute));
  const rightsSourceLabel = formatRightsLabel(release?.rightsSourceType);
  const isAiGeneratedRelease = release?.type?.toLowerCase() === "ai_generated";
  const rightsFlagsForDisplay = isAiGeneratedRelease
    ? release?.rightsFlags?.filter((flag) => flag !== "NEEDS_PROOF_OF_CONTROL")
    : release?.rightsFlags;
  // Both must be known: a signed-out visitor never owns a release without an account id.
  const ownsRelease = Boolean(userId && release?.artist?.userId?.toLowerCase() === userId.toLowerCase());
  // Listener view answers "no" to every managing question below, so each owner
  // tool on the page is hidden by the same test that hides it from a listener.
  const isOwner = ownsRelease && !listenerView;
  const demandContext = useMemo(() => stemDemandContext(searchParams), [searchParams]);
  const demandTrack = ownedDemandTrack(demandContext, release?.tracks, Boolean(token && userId && isOwner));
  const demandContextHandledRef = useRef<string | null>(null);
  useEffect(() => {
    if (loading || !demandTrack || demandContextHandledRef.current === demandTrack.id) return;
    demandContextHandledRef.current = demandTrack.id;
    setExpandedNftTracks((previous) => new Set([...previous, demandTrack.id]));
    document.getElementById("scene-scout-supply")?.scrollIntoView({ block: "center" });
  }, [demandTrack, loading]);
  const readsCatalog = catalogAccess?.resourceId === release?.id;
  const managesRelease = ownsRelease || Boolean(readsCatalog
    && (catalogAccess?.currentUserAccess.isOwner || catalogAccess?.currentUserAccess.scopes.length));
  const managedAccess = listenerView ? null : catalogAccess;
  const canReadCatalog = managedAccess?.resourceId === release?.id;
  const isCatalogOwner = managedAccess?.resourceId === release?.id && managedAccess?.currentUserAccess.isOwner;
  const canEditTitle = managedAccess?.resourceId === release?.id
    && managedAccess?.currentUserAccess.scopes.includes("CATALOG_METADATA");
  const canEditArtwork = managedAccess?.resourceId === release?.id
    && managedAccess?.currentUserAccess.scopes.includes("CATALOG_MEDIA");
  const canEditTrackMetadata = managedAccess?.resourceId === release?.id
    && managedAccess?.currentUserAccess.scopes.includes("TRACK_METADATA");
  const canReplaceTrackAudio = Boolean(managedAccess && managedAccess.resourceId === release?.id
    && (managedAccess.currentUserAccess.isOwner
      || managedAccess.currentUserAccess.scopes.includes("TRACK_AUDIO")));
  useEffect(() => {
    if (!token || !release?.id) {
      setCatalogAccess(null);
      return;
    }
    let active = true;
    getReleaseManagementAccess(token, release.id)
      .then((access) => { if (active) setCatalogAccess(access); })
      .catch(() => { if (active) setCatalogAccess(null); });
    return () => { active = false; };
  }, [token, release?.id]);
  // #2292: the tag vocabulary is only needed by people who can correct tags.
  useEffect(() => {
    if (!canEditTrackMetadata || descriptorVocabulary) return;
    let active = true;
    getTrackDescriptorVocabulary()
      .then((vocabulary) => { if (active) setDescriptorVocabulary(vocabulary); })
      .catch(() => { /* No vocabulary: the tags stay read-only. */ });
    return () => { active = false; };
  }, [canEditTrackMetadata, descriptorVocabulary]);
  useEffect(() => {
    for (const track of release?.tracks ?? []) {
      audioReplacementStatusesRef.current.set(track.id, track.audioReplacementStatus ?? null);
    }
  }, [release?.tracks]);
  const hasActiveAudioReplacement = release?.tracks?.some((track) =>
    isAudioReplacementActive(track.audioReplacementStatus),
  ) ?? false;
  useEffect(() => {
    if (!token || !id || !hasActiveAudioReplacement) return;

    let active = true;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const maxAttempts = 60;
    const poll = async () => {
      attempts += 1;
      let latestRelease: Release | null = null;
      try {
        latestRelease = await getRelease(String(id), token);
      } catch {
        // Keep retrying within the bounded polling window.
      }
      if (!active) return;

      if (latestRelease) {
        const completedRevisions: Array<{ trackId: string; audioRevision: string }> = [];
        for (const track of latestRelease.tracks ?? []) {
          const previousStatus = audioReplacementStatusesRef.current.get(track.id);
          const status = track.audioReplacementStatus ?? null;
          if (isAudioReplacementActive(previousStatus) && status === "complete") {
            addToast({
              type: "success",
              title: tReleasePage("audioReplaced"),
              message: tReleasePage("replacementReadyNamed", { title: track.title }),
            });
            if (track.activeAudioRevision) {
              completedRevisions.push({ trackId: track.id, audioRevision: track.activeAudioRevision });
            }
          } else if (isAudioReplacementActive(previousStatus) && status === "failed") {
            addToast({
              type: "error",
              title: tReleasePage("replacementFailed"),
              message: safeAudioReplacementFailureMessage(track.audioReplacementError),
            });
          }
          audioReplacementStatusesRef.current.set(track.id, status);
        }

        setRelease(latestRelease);
        for (const completed of completedRevisions) {
          // The active revision changed; invalidate the old owner-scoped blob and
          // let the player reload it after this release state is committed.
          rememberCompletedAudioRevision(completed.trackId, completed.audioRevision);
        }
        if (!latestRelease.tracks?.some((track) => isAudioReplacementActive(track.audioReplacementStatus))) {
          return;
        }
      }

      if (attempts >= maxAttempts) {
        addToast({
          type: "info",
          title: tReleasePage("stillProcessing"),
          message: tReleasePage("stoppedChecking"),
        });
        return;
      }
      timer = setTimeout(() => void poll(), 3_000);
    };

    timer = setTimeout(() => void poll(), 3_000);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [addToast, hasActiveAudioReplacement, id, rememberCompletedAudioRevision, token, tReleasePage]);
  const hasFailedProcessing = release?.status === "failed" || release?.tracks?.some(t => t.processingStatus === "failed");
  const isProcessingRelease = release?.status === "processing";
  const hasUnprocessedTracks = release?.tracks?.some(t => !t.stems || t.stems.length <= 1);
  const separatedStemCount = release?.tracks?.reduce((total, track) => {
    const stems = track.stems?.filter((stem) => hasMixerStem([stem])) ?? [];
    return total + stems.length;
  }, 0) ?? 0;
  const totalDurationSeconds = release?.tracks?.reduce((total, track) => total + getTrackDuration(track), 0) ?? 0;
  const stemsOverviewLabel = isProcessingRelease
    ? tReleasePage("stems.inProgress")
    : hasFailedProcessing
      ? tReleasePage("stems.needsRetry")
      : separatedStemCount > 0
        ? tReleasePage("stems.ready", { count: separatedStemCount })
        : tReleasePage("stems.notProduced");
  const marketplaceRestrictedByRights =
    !!release?.rightsRoute && !isMarketplaceAllowedRoute(release.rightsRoute);
  const marketplaceApprovedByRights =
    !!release?.rightsRoute && isMarketplaceAllowedRoute(release.rightsRoute);
  const canUseMixerPreview = !!token;
  const overviewItems = [
    {
      label: tReleasePage("strip.release"),
      value: formatReleaseStatusLabel(release?.status, tReleasePage),
      tone: getReleaseStatusTone(release?.status),
    },
    {
      label: tReleasePage("strip.rights"),
      value: rightsRouteLabel,
      tone: marketplaceApprovedByRights ? "success" as const : marketplaceRestrictedByRights ? "warning" as const : "neutral" as const,
    },
    {
      label: tReleasePage("strip.stems"),
      value: stemsOverviewLabel,
      tone: hasFailedProcessing ? "danger" as const : separatedStemCount > 0 ? "success" as const : isProcessingRelease ? "warning" as const : "neutral" as const,
    },
    {
      label: tReleasePage("strip.runtime"),
      value: totalDurationSeconds > 0 ? formatDuration(totalDurationSeconds) : tReleasePage("notTimed"),
      tone: "accent" as const,
    },
    // Collectible moments exist → surface them above the fold (money/engagement
    // modules must not hide below the scroll). Click jumps to the module.
    ...(punchlineSummary && punchlineSummary.momentCount > 0
      ? [
          {
            label: tReleasePage("strip.drops"),
            value: formatCollectSummaryValue(punchlineSummary),
            tone: "accent" as const,
            onClick: () => scrollToPunchlineSection("punchline-collect-module"),
          },
        ]
      : []),
  ];
  const rightsUpgradeStatus =
    rightsUpgradeRequest?.status || releaseProtection?.rightsUpgradeRequestStatus || null;
  const rightsUpgradeStatusLabel =
    isAiGeneratedRelease && !rightsUpgradeStatus
      ? tReleasePage("rightsStatus.automated")
      : formatRightsUpgradeStatusLabel(rightsUpgradeStatus, tReleasePage);
  const rightsReviewDisplay =
    RIGHTS_VERIFICATION_COPY[normalizeRightsVerificationState(
      releaseProtection?.rightsReviewState || releaseProtection?.rightsVerificationStatus,
    )];
  const rightsReviewDescription = isAiGeneratedRelease
    ? marketplaceApprovedByRights
      ? tReleasePage("rights.generatedAccess")
      : tReleasePage("rights.generatedRestricted")
    : say(rightsReviewDisplay.description);
  const rightsUpgradeDecisionReason =
    rightsUpgradeRequest?.decisionReason || releaseProtection?.rightsUpgradeDecisionReason || null;
  const canSubmitRightsUpgrade =
    isOwner &&
    !isAiGeneratedRelease &&
    marketplaceRestrictedByRights &&
    (!rightsUpgradeStatus ||
      rightsUpgradeStatus === "more_evidence_requested" ||
      rightsUpgradeStatus === "denied");
  const rightsUpgradeButtonLabel =
    rightsUpgradeStatus === "more_evidence_requested"
      ? tReleasePage("rights.submitMore")
      : rightsUpgradeStatus === "denied"
        ? tReleasePage("rights.resubmit")
        : tReleasePage("rights.unlock");
  const rightsOnboardingContext = useMemo(
    () =>
      buildReleaseRightsOnboardingContext({
        release,
        releaseProtection,
        trustedSourceLinks,
      }),
    [release, releaseProtection, trustedSourceLinks],
  );
  const guidedRightsOnboarding =
    rightsOnboardingContext.mode === "guided_trusted_source" ? rightsOnboardingContext : null;
  useEffect(() => {
    rightsUpgradeStatusRef.current = rightsUpgradeStatus;
  }, [rightsUpgradeStatus]);
  useEffect(() => {
    if (!token || !release?.id || !release.tracks?.length) {
      setIsReleaseSaved(false);
      return;
    }
    let cancelled = false;
    const releaseTrackIds = release.tracks.map((track) => track.id);
    listTracks()
      .then((libraryTracks) => {
        if (cancelled) return;
        setIsReleaseSaved(isCatalogReleaseFullySaved(release.id, releaseTrackIds, libraryTracks));
      })
      .catch(() => {
        if (!cancelled) setIsReleaseSaved(false);
      });
    return () => {
      cancelled = true;
    };
  }, [release?.id, release?.tracks, token]);
  const needsAttestationForMinting =
    marketplaceApprovedByRights && !!releaseProtection && !releaseProtection.attested;
  const canCompleteAttestation =
    isOwner &&
    needsAttestationForMinting &&
    !!release?.id &&
    !!release?.tracks?.length &&
    !!token;
  const attestationInProgress = attestationPending || attestationFlowPending;
  const mintingBlockedReason = release?.artist?.stemListing === "disabled"
    ? tReleasePage("mint.optedOut")
    : marketplaceRestrictedByRights
    ? tReleasePage("mint.routed", { rightsRouteLabel })
    : needsAttestationForMinting && !canCompleteAttestation
      ? tReleasePage("mint.walletMustProtect")
      : null;
  const attestationMintNotice = needsAttestationForMinting
    ? canCompleteAttestation
      ? tReleasePage("mint.willProtect")
      : mintingBlockedReason
    : null;
  const requestedListingPriceWei = DEFAULT_MARKETPLACE_LISTING_PRICE_WEI;

  const handleRetryProcessing = useCallback(async () => {
    if (!token || !release?.id || !isCatalogOwner) return;

    try {
      const { retryRelease } = await import("../../../lib/api");
      await retryRelease(token, release.id);
      addToast({ type: "success", title: tReleasePage("retrying"), message: tReleasePage("restarted") });
      setRelease(prev => prev ? {
        ...prev,
        status: "processing",
        processingError: null,
        tracks: prev.tracks?.map(t => ({
          ...t,
          processingStatus: "separating" as const,
          processingError: null,
        })),
      } : null);
    } catch (e) {
      console.error(e);
      addToast({ type: "error", title: tReleasePage("retryFailed"), message: tReleasePage("couldNotRestart") });
    }
  }, [addToast, isCatalogOwner, release?.id, token, tReleasePage]);

  const handleProduceStems = useCallback(async () => {
    if (!token || !release?.id || !isCatalogOwner) return;

    try {
      const { retryRelease } = await import("../../../lib/api");
      await retryRelease(token, release.id);
      addToast({ type: "success", title: tReleasePage("stemsStarted"), message: tReleasePage("stemsStartedBody") });
      setRelease(prev => prev ? {
        ...prev,
        status: "processing",
        processingError: null,
        tracks: prev.tracks?.map(t =>
          (!t.stems || t.stems.length <= 1)
            ? { ...t, processingStatus: "separating" as const, processingError: null }
            : t
        ),
      } : null);
    } catch (e) {
      console.error(e);
      addToast({ type: "error", title: tReleasePage("failed"), message: tReleasePage("stemsFailed") });
    }
  }, [addToast, isCatalogOwner, release?.id, token, tReleasePage]);

  const handleTrackAudioFileSelected = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    const trackId = selectedTrackForAudioReplacementRef.current;
    event.currentTarget.value = "";
    selectedTrackForAudioReplacementRef.current = null;
    if (!file || !trackId || !token || !release?.id) return;
    const validationError = getTrackAudioFileValidationError(file);
    if (validationError) {
      addToast({ type: "error", title: tReleasePage("unsupported"), message: validationError });
      return;
    }

    setUploadingTrackAudioId(trackId);
    try {
      const result = await replaceTrackAudio(token, release.id, trackId, file);
      if (result.status === "processing") {
        // Keep the current stems in place until the server activates the new revision.
        setRelease((previous) => previous ? {
          ...previous,
          tracks: previous.tracks?.map((track) => track.id === trackId ? {
            ...track,
            pendingAudioRevision: result.audioRevision,
            audioReplacementStatus: "processing",
            audioReplacementError: null,
          } : track),
        } : previous);
        addToast({
          type: "info",
          title: tReleasePage("replacementStarted"),
          message: tReleasePage("stillPlayable"),
        });
        return;
      }

      let latestRelease: Release | null = null;
      try {
        latestRelease = await getRelease(release.id, token);
      } catch {
        // The API already confirmed completion; a later page load can refresh details.
      }
      setRelease((previous) => latestRelease ?? (previous ? {
        ...previous,
        tracks: previous.tracks?.map((track) => track.id === trackId ? {
          ...track,
          activeAudioRevision: result.audioRevision,
          pendingAudioRevision: null,
          audioReplacementStatus: "complete",
          audioReplacementError: null,
        } : track),
      } : previous));
      rememberCompletedAudioRevision(trackId, result.audioRevision);
      addToast({ type: "success", title: tReleasePage("audioReplaced"), message: tReleasePage("replacementReady") });
    } catch (reason) {
      let latestRelease: Release | null = null;
      try {
        latestRelease = await getRelease(release.id, token);
      } catch {
        // A network error can happen after the server accepted the upload.
      }

      const latestTrack = latestRelease?.tracks?.find((track) => track.id === trackId);
      const reconciledState = classifyAudioReplacementTrack(latestTrack);
      if (latestRelease) setRelease(latestRelease);
      if (reconciledState.state === "processing") {
        addToast({
          type: "info",
          title: tReleasePage("replacementProcessing"),
          message: tReleasePage("stillPlayable"),
        });
        return;
      }
      if (reconciledState.state === "complete") {
        rememberCompletedAudioRevision(trackId, reconciledState.audioRevision);
        addToast({ type: "success", title: tReleasePage("audioReplaced"), message: tReleasePage("replacementReady") });
        return;
      }
      if (reconciledState.state === "failed") {
        addToast({
          type: "error",
          title: tReleasePage("replacementFailed"),
          message: reconciledState.message,
        });
        return;
      }

      const ambiguous = !(reason instanceof ApiRequestError) || reason.status >= 500;
      addToast({
        type: "error",
        title: ambiguous ? tReleasePage("uploadUnconfirmed") : tReleasePage("replacementFailed"),
        message: ambiguous
          ? tReleasePage("uploadMaybe")
          : reason instanceof Error ? reason.message : tReleasePage("existingActive"),
      });
    } finally {
      setUploadingTrackAudioId(null);
    }
  }, [addToast, rememberCompletedAudioRevision, release?.id, token, tReleasePage]);

  const chooseTrackAudioFile = useCallback((trackId: string) => {
    if (!trackAudioInputRef.current || uploadingTrackAudioId) return;
    selectedTrackForAudioReplacementRef.current = trackId;
    trackAudioInputRef.current.value = "";
    trackAudioInputRef.current.click();
  }, [uploadingTrackAudioId]);

  // Handle real-time track progress updates via WebSocket
  const handleProgressUpdate = useCallback((data: ReleaseProgressUpdate) => {
    if (data.releaseId !== id) return;
    setTrackProgress(prev => ({ ...prev, [data.trackId]: data.progress }));
    // When progress arrives, ensure the track shows "Separating X%"
    setRelease(prev => {
      if (!prev) return prev;
      const needsUpdate = prev.status === 'pending' || prev.tracks?.some(
        t => t.id === data.trackId && t.processingStatus === 'pending'
      );
      if (!needsUpdate) return prev;
      return {
        ...prev,
        status: prev.status === 'pending' ? 'processing' : prev.status,
        tracks: prev.tracks?.map(t =>
          t.id === data.trackId && t.processingStatus === 'pending'
            ? { ...t, processingStatus: 'separating' as const }
            : t
        ),
      };
    });
  }, [id]);

  // Handle real-time track status updates via WebSocket
  const handleTrackStatusUpdate = useCallback((data: TrackStatusUpdate) => {
    if (data.releaseId !== id) return;

    setRelease(prev => {
      if (!prev || !prev.tracks) return prev;
      return {
        ...prev,
        tracks: prev.tracks.map(track =>
          track.id === data.trackId
            ? {
              ...track,
              processingStatus: data.status,
              processingError: data.status === "failed" ? (data.error || track.processingError || "Processing failed.") : null,
            }
            : track
        ),
      };
    });

    // Clear progress when status changes away from separating
    if (data.status !== 'separating') {
      setTrackProgress(prev => {
        const next = { ...prev };
        delete next[data.trackId];
        return next;
      });
    }

    // Track completion with visual feedback
    if (data.status === 'complete') {
      setRecentlyCompletedTracks(prev => new Set([...prev, data.trackId]));
      // Remove from recently completed after 3 seconds
      setTimeout(() => {
        setRecentlyCompletedTracks(prev => {
          const next = new Set(prev);
          next.delete(data.trackId);
          return next;
        });
      }, 3000);
    }
  }, [id]);

  // Handle release status updates (for when processing completes)
  const handleReleaseStatusUpdate = useCallback((data: ReleaseStatusUpdate) => {
    if (data.releaseId !== id) return;

    if (data.status === 'ready') {
      // Refresh release data to get updated stems and tracks
      getRelease(id as string, token).then(freshRelease => {
        if (freshRelease) {
          setRelease(freshRelease);
          addToast({
            title: tReleasePage("processingComplete"),
            message: tReleasePage("readyToPlay", { title: freshRelease.title }),
            type: "success",
          });
        }
      }).catch(console.error);
    } else if (data.status === 'failed') {
      setRelease(prev => prev ? {
        ...prev,
        status: 'failed',
        processingError: data.error || prev.processingError || "There was an error processing this release.",
      } : null);
      addToast({
        title: tReleasePage("processingFailed"),
        message: data.error || tReleasePage("processingError"),
        type: "error",
      });
    }
  }, [id, addToast, token, tReleasePage]);

  const handleReleaseRightsRealtimeUpdate = useCallback((data: ReleaseRightsRequestUpdate) => {
    if (!release?.id || data.releaseId !== release.id) return;

    const previousStatus = rightsUpgradeStatusRef.current;

    void Promise.all([
      getRelease(release.id, token).catch(() => null),
      token && isOwner ? getLatestReleaseRightsUpgradeRequest(release.id, token).catch(() => null) : Promise.resolve(null),
      getReleaseContentProtectionStatus(release.id).catch(() => null),
    ]).then(([freshRelease, freshRequest, freshProtection]) => {
      if (freshRelease) {
        setRelease(freshRelease);
      }
      if (isOwner) {
        setRightsUpgradeRequest(freshRequest);
      }
      setReleaseProtection(freshProtection);

      if (data.status === previousStatus) {
        return;
      }

      const toastMessageMap: Record<string, { title: string; message: string; type: "info" | "success" | "error" }> = {
        submitted: {
          title: tReleasePage("request.submitted"),
          message: tReleasePage("request.submittedBody"),
          type: "info",
        },
        under_review: {
          title: tReleasePage("request.review"),
          message: tReleasePage("request.reviewBody"),
          type: "info",
        },
        more_evidence_requested: {
          title: tReleasePage("request.more"),
          message: freshRequest?.decisionReason || tReleasePage("request.moreBody"),
          type: "info",
        },
        approved_standard_escrow: {
          title: tReleasePage("request.approved"),
          message: tReleasePage("request.approvedStandard"),
          type: "success",
        },
        approved_trusted_fast_path: {
          title: tReleasePage("request.approved"),
          message: tReleasePage("request.approvedTrusted"),
          type: "success",
        },
        denied: {
          title: tReleasePage("request.denied"),
          message: freshRequest?.decisionReason || tReleasePage("request.deniedBody"),
          type: "error",
        },
      };

      const toast = toastMessageMap[data.status];
      if (toast && isOwner) {
        addToast(toast);
      }
    });
  }, [addToast, isOwner, release?.id, token, tReleasePage]);

  // Subscribe to WebSocket events for real-time updates
  useWebSockets(
    handleReleaseStatusUpdate,
    handleProgressUpdate,
    handleTrackStatusUpdate,
    undefined,
    undefined,
    undefined,
    handleReleaseRightsRealtimeUpdate,
  );

  useEffect(() => {
    setReleaseProtection(null);
    setRightsUpgradeRequest(null);
    setFreshReleaseProtectionId(undefined);
    setBatchModalProtectionId(undefined);
    setBatchModalStems(null);
    setSelectedNftStems(new Set());
  }, [id]);

  useEffect(() => {
    if (typeof id === "string") {
      const loadRelease = shouldWaitForPendingRelease
        ? waitForReleaseAvailability(id, { token, timeoutMs: 15000, intervalMs: 500 })
        : getRelease(id, token);

      loadRelease
        .then((r) => {
          setRelease(r);
        })
        .catch(console.error)
        .finally(() => setLoading(false));
    }
  }, [id, searchParams, shouldWaitForPendingRelease, token]);

  useEffect(() => {
    if (!release?.id) {
      setReleaseProtection(undefined);
      return;
    }

    let cancelled = false;
    getReleaseContentProtectionStatus(release.id)
      .then((data) => {
        if (!cancelled) {
          setReleaseProtection(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setReleaseProtection(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [release?.id]);

  useEffect(() => {
    if (!release?.id || !token || !isOwner) {
      setRightsUpgradeRequest(null);
      return;
    }

    let cancelled = false;
    getLatestReleaseRightsUpgradeRequest(release.id, token)
      .then((data) => {
        if (!cancelled) {
          setRightsUpgradeRequest(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRightsUpgradeRequest(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOwner, release?.id, token]);

  useEffect(() => {
    if (!token || !isOwner) {
      setTrustedSourceLinks([]);
      return;
    }

    let cancelled = false;
    listMyTrustedSourceLinks(token)
      .then((links) => {
        if (!cancelled) {
          setTrustedSourceLinks(links);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTrustedSourceLinks([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOwner, token]);

  useEffect(() => {
    if (!release?.id || !token || !isOwner) return;

    const shouldPollRights =
      rightsUpgradeStatus === "submitted" || rightsUpgradeStatus === "under_review";

    if (!shouldPollRights) return;

    let cancelled = false;

    const poll = async () => {
      try {
        const [request, protection] = await Promise.all([
          getLatestReleaseRightsUpgradeRequest(release.id, token),
          getReleaseContentProtectionStatus(release.id).catch(() => null),
        ]);

        if (cancelled) return;

        setRightsUpgradeRequest(request);
        setReleaseProtection(protection);
      } catch {
        // Ignore transient polling failures; the next interval will retry.
      }
    };

    // Paused while the tab is hidden; one catch-up poll on return (#2436).
    const stopPolling = registerVisibleInterval(() => void poll(), 10000);

    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [isOwner, release?.id, rightsUpgradeStatus, token]);

  // Auto-enable mixer mode when navigating from Quick Mix CTA (?mixer=true&stem=vocals)
  useEffect(() => {
    if (searchParams.get('mixer') === 'true' && canUseMixerPreview && !mixerMode && release?.tracks?.length) {
      toggleMixerMode();
      // Solo the specific stem if provided
      const stemParam = searchParams.get('stem');
      if (stemParam) {
        const newVolumes: Record<string, number> = {};
        for (const st of MIXER_STEM_TYPES) {
          newVolumes[st] = st.toLowerCase() === stemParam.toLowerCase() ? 1 : 0;
        }
        setMixerVolumes(newVolumes);
      }
      // Play the first track to activate the mixer immediately
      handlePlayTrack(0);
    }
    // Only run once when release loads
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [release?.id, canUseMixerPreview]);

  // "Play here" on an assistant's card (?play=1, optionally &track=<id>): the
  // listener's own click there is the go-ahead, so play once on this device.
  const playHereHandledRef = useRef<string | null>(null);
  useEffect(() => {
    if (searchParams.get("play") !== "1" || !release?.id || !release.tracks?.length) return;
    if (playHereHandledRef.current === release.id) return;
    playHereHandledRef.current = release.id;
    const wanted = searchParams.get("track");
    const index = wanted ? release.tracks.findIndex((track) => track.id === wanted) : 0;
    void handlePlayTrack(Math.max(0, index));
    // Drop the request from the address so a reload does not play again.
    const next = new URLSearchParams(searchParams.toString());
    next.delete("play");
    next.delete("track");
    const query = next.toString();
    router.replace(`${window.location.pathname}${query ? `?${query}` : ""}`, { scroll: false });
    // Only when the release (and its tracks) first arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [release?.id, release?.tracks?.length]);

  useEffect(() => {
    return () => {
      Object.values(ownerScopedTrackUrlsRef.current).forEach(({ url }) => {
        if (url.startsWith("blob:")) {
          URL.revokeObjectURL(url);
        }
      });
      ownerScopedTrackUrlsRef.current = {};
    };
  }, []);

  const resolveTrackPlaybackUrl = useCallback(
    async (trackId: string, fallbackStemUri?: string | null, audioRevision?: string | null) => {
      if (!release?.id) {
        return undefined;
      }

      const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";
      const publicUrl = withAudioRevision(buildTrackStreamUrl({
        releaseId: release.id,
        trackId,
        stemUri: fallbackStemUri,
        apiBase,
      }), audioRevision);

      if (
        (!ownsRelease && !readsCatalog) ||
        !token ||
        (release.status !== "withdrawn" && isPublicReleaseRoute(release.rightsRoute))
      ) {
        return publicUrl;
      }

      const cached = ownerScopedTrackUrlsRef.current[trackId];
      if (cached?.audioRevision === (audioRevision ?? null)) {
        return cached.url;
      }
      if (cached?.url.startsWith("blob:")) URL.revokeObjectURL(cached.url);
      delete ownerScopedTrackUrlsRef.current[trackId];

      const ownerScopedUrl = await getOwnerScopedTrackStreamObjectUrl(release.id, trackId, token);
      if (ownerScopedUrl) {
        ownerScopedTrackUrlsRef.current[trackId] = {
          audioRevision: audioRevision ?? null,
          url: ownerScopedUrl,
        };
        return ownerScopedUrl;
      }

      return publicUrl;
    },
    [readsCatalog, ownsRelease, release, token],
  );

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const handlePlayTrack = useCallback(async (trackIndex: number, _specificStem?: string) => {
    if (!release?.tracks) return;
    for (const track of release.tracks) {
      if (completedAudioRevisionsRef.current.get(track.id) === track.activeAudioRevision) {
        completedAudioRevisionsRef.current.delete(track.id);
      }
    }
    const playableTracks: LocalTrack[] = await Promise.all((release.tracks || []).map(async (t) => {
      // Use ORIGINAL stem for uploaded tracks, or 'master' for AI-generated tracks
      const originalStem = t.stems?.find(s => s.type?.toUpperCase() === 'ORIGINAL')
        || t.stems?.find(s => s.type === 'master')
        || t.stems?.[0]; // fallback to first stem

      const streamUrl = await resolveTrackPlaybackUrl(t.id, originalStem?.uri, t.activeAudioRevision);

      return {
        id: t.id,
        title: t.title,
        artist: getTrackArtistCredit(t, release, tLabels),
        albumArtist: null,
        album: release.title,
        year: release.releaseDate ? new Date(release.releaseDate).getFullYear() : null,
        genre: release.genre || null,
        duration: getTrackDuration(t),
        createdAt: t.createdAt,
        remoteUrl: streamUrl,
        remoteArtworkUrl: release.artworkUrl || undefined,
        catalogTrackId: t.id,
        artistId: release.artist?.id || release.artistId,
        source: "remote",
        aiDisclosure: t.aiDisclosure,
        stems: withPreviewUrlsForMixerStems(t.stems),
      };
    }));
    void playQueue(playableTracks, trackIndex);
  }, [playQueue, release, resolveTrackPlaybackUrl, tLabels]);

  useEffect(() => {
    const trackId = currentTrack?.catalogTrackId || currentTrack?.id;
    if (!isPlaying || !trackId || !release?.tracks) return;

    const completedRevision = completedAudioRevisionsRef.current.get(trackId);
    if (!completedRevision) return;
    const trackIndex = release.tracks.findIndex((track) =>
      track.id === trackId && track.activeAudioRevision === completedRevision,
    );
    if (trackIndex < 0) return;

    void handlePlayTrack(trackIndex);
  }, [completedAudioRevisionTick, currentTrack?.catalogTrackId, currentTrack?.id, handlePlayTrack, isPlaying, release?.tracks]);

  const handleStemChange = (trackId: string, trackIndex: number, type: string) => {
    setTrackStems(prev => ({ ...prev, [trackId]: type }));

    const isOriginal = type.toUpperCase() === "ORIGINAL";
    const isTrackAlreadyPlaying = currentTrack?.id === trackId;
    const currentSelectedStem = currentTrack?.stems?.find(
      (stem) => normalizeStemType(stem.type) === normalizeStemType(type),
    );
    const currentTrackHasSelectedStem = hasMixerStem(currentTrack?.stems, type);
    const currentTrackHasPreviewSelectedStem = isPreviewBackedMixerStem(currentSelectedStem);
    const needsPlayerTrackRefresh =
      !isTrackAlreadyPlaying ||
      !isPlaying ||
      (!isOriginal && (!currentTrackHasSelectedStem || !currentTrackHasPreviewSelectedStem));

    if (isOriginal) {
      // Playing full track - disable mixer mode for clean playback
      if (mixerMode) {
        toggleMixerMode();
      }
      // If track is already playing, don't re-queue (just let mixer mode change take effect)
      if (needsPlayerTrackRefresh) {
        void handlePlayTrack(trackIndex, type);
      }
    } else {
      if (!canUseMixerPreview) {
        addToast({
          title: tReleasePage("signInStems"),
          message: tReleasePage("signInMixer"),
          type: "info",
        });
        return;
      }

      // Playing an individual stem - enable mixer and solo it
      if (!mixerMode) {
        toggleMixerMode();
      }

      // Solo the selected stem: set it to 100%, mute all others
      const newVolumes: Record<string, number> = {};
      for (const stemType of MIXER_STEM_TYPES) {
        newVolumes[stemType] = stemType.toLowerCase() === type.toLowerCase() ? 1 : 0;
      }
      setMixerVolumes(newVolumes);

      // Only start playback if track isn't already playing
      // IMPORTANT: Call synchronously to preserve user gesture context for browser audio
      // The toggleMixerMode above sets the ref immediately, so playTrack will see the correct state
      if (needsPlayerTrackRefresh) {
        void handlePlayTrack(trackIndex, type);
      }
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapToLocalTrack = useCallback((t: any, remoteUrlOverride?: string): LocalTrack => {
    // Use ORIGINAL stem for playback URL (same as handlePlayTrack)
    // stems[0] is typically an encrypted separated stem, NOT the playable original
    const originalStem = t.stems?.find(
      (s: { type?: string }) => s.type?.toUpperCase() === "ORIGINAL",
    );
    const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";
    const streamUrl = withAudioRevision(buildTrackStreamUrl({
      releaseId: release?.id,
      trackId: t.id,
      stemUri: originalStem?.uri,
      apiBase,
    }), t.activeAudioRevision);
    return {
      id: t.id,
      title: t.title,
      artist: getTrackArtistCredit(t, release, tLabels),
      albumArtist: null,
      album: release?.title || tReleasePage("unknownAlbum"),
      year: release?.releaseDate ? new Date(release.releaseDate).getFullYear() : null,
      genre: release?.genre || null,
      duration: getTrackDuration(t),
      createdAt: t.createdAt ? new Date(t.createdAt).toISOString() : new Date().toISOString(),
      catalogTrackId: t.id,
      artistId: release?.artist?.id || release?.artistId,
      releaseId: release?.id,
      remoteUrl: remoteUrlOverride || streamUrl,
      remoteArtworkUrl: release?.artworkUrl || undefined,
      source: "remote",
      aiDisclosure: t.aiDisclosure,
      stems: withPreviewUrlsForMixerStems(t.stems),
    };
  }, [release, tReleasePage, tLabels]);

  const mapToPlayableLocalTrack = useCallback(
    async (t: Track): Promise<LocalTrack> => {
      const originalStem = t.stems?.find(
        (s: { type?: string }) => s.type?.toUpperCase() === "ORIGINAL",
      );
      const streamUrl = await resolveTrackPlaybackUrl(t.id, originalStem?.uri, t.activeAudioRevision);
      return mapToLocalTrack(t, streamUrl);
    },
    [mapToLocalTrack, resolveTrackPlaybackUrl],
  );

  /** Header queue actions follow the checkbox selection, falling back to the whole release. */
  const queueSelectionTracks = useCallback(
    () => (release?.tracks ?? [])
      .filter((track) => selectedTrackIds.size === 0 || selectedTrackIds.has(track.id))
      .map((track) => mapToLocalTrack(track)),
    [release?.tracks, selectedTrackIds, mapToLocalTrack],
  );

  const handlePlayAll = () => handlePlayTrack(0);
  const releaseTrackIds = release?.tracks?.map((track) => track.id) ?? [];

  const handleAddReleaseToPlaylist = async () => {
    if (!release?.tracks) return;
    const allTracks = await Promise.all(release.tracks.map((t) => mapToPlayableLocalTrack(t)));
    setTracksToAddToPlaylist(allTracks);
  };

  const handleSaveToLibrary = async () => {
    if (!release?.tracks) return;
    if (!requireSignIn("library")) return;
    try {
      const allTracks = await Promise.all(release.tracks.map((t) => mapToPlayableLocalTrack(t)));
      await saveTracksMetadata(allTracks, "remote");
      setIsReleaseSaved(true);
      addToast({
        title: tReleasePage("savedTitle"),
        message: tReleasePage("savedTracks", { count: allTracks.length, title: release.title }),
        type: "success",
      });
    } catch (error) {
      console.error("Failed to save to library:", error);
      addToast({
        title: tReleasePage("saveFailedTitle"),
        message: tReleasePage("saveFailed"),
        type: "error",
      });
    }
  };

  const resolveMintProtectionId = useCallback(async (): Promise<MintReadiness> => {
    if (!release?.id || !release.tracks?.length || !token || !canCompleteAttestation) {
      addToast({
        title: tReleasePage("protect.walletRequired"),
        message: tReleasePage("protect.walletRequiredBody"),
        type: "warning",
      });
      return { ready: false };
    }

    setAttestationFlowPending(true);
    try {
      if (!signedInWithEmail()) {
        addToast({
          title: tReleasePage("protect.confirm"),
          message: tReleasePage("protect.confirmBody"),
          type: "info",
          duration: 10000,
        });
      }

      const loginResult = await openAccount();
      const accountOverride = loginResult?.account;
      if (!accountOverride) {
        throw new Error(tReleasePage("signInAgain"));
      }

      const orderedTrackIds = [...release.tracks]
        .sort((left, right) => {
          const leftPosition = left.position ?? Number.MAX_SAFE_INTEGER;
          const rightPosition = right.position ?? Number.MAX_SAFE_INTEGER;
          return leftPosition - rightPosition;
        })
        .map((track) => track.id);
      const contentHash = await hashReleaseTracks(release.id, orderedTrackIds, token);
      const metadataURI = `resonate://release/${slugifyReleaseTitle(release.title)}`;

      addToast({
        title: tReleasePage("protect.protecting"),
        message: tReleasePage("protect.submitting"),
        type: "info",
      });

      const attestationResult = await attestAndStake({
        contentHash,
        fingerprintHash: contentHash,
        metadataURI,
        includeStake: false,
        accountOverride,
      });
      const attestedProtectionId = attestationResult.tokenId;

      let refreshedProtection: ReleaseContentProtectionData | null = null;
      for (let attempt = 0; attempt < 15; attempt += 1) {
        refreshedProtection = await getReleaseContentProtectionStatus(release.id);
        if (
          refreshedProtection?.attested &&
          parseProtectionTokenId(refreshedProtection.tokenId) === attestedProtectionId
        ) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }

      if (
        !refreshedProtection?.attested ||
        parseProtectionTokenId(refreshedProtection.tokenId) !== attestedProtectionId
      ) {
        setReleaseProtection(refreshedProtection);
        addToast({
          title: tReleasePage("protect.syncing"),
          message: tReleasePage("protect.syncingBody"),
          type: "info",
        });
        return { ready: false };
      }

      setReleaseProtection(refreshedProtection);
      addToast({
        title: tReleasePage("protect.done"),
        message: tReleasePage("protect.doneBody"),
        type: "success",
      });
      setFreshReleaseProtectionId(attestedProtectionId);
      return {
        ready: true,
        protectionId: attestedProtectionId,
      };
    } catch (error) {
      console.error("Failed to complete release attestation", error);
      addToast({
        title: tReleasePage("protect.failed"),
        message: passkeyPromptClosed(error)
          ? tReleasePage("protect.passkeyFailed")
          : error instanceof Error ? error.message : tReleasePage("protect.attestationFailed"),
        type: "error",
      });
      return { ready: false };
    } finally {
      setAttestationFlowPending(false);
    }
  }, [
    addToast,
    attestAndStake,
    canCompleteAttestation,
    openAccount,
    release,
    token, tReleasePage,
  ]);

  const completeAttestationForMinting = useCallback(async (): Promise<MintReadiness> => {
    const indexedProtectionId = parseProtectionTokenId(releaseProtection?.tokenId);

    if (!needsAttestationForMinting && indexedProtectionId) {
      return { ready: true, protectionId: indexedProtectionId };
    }

    if (releaseProtection?.attested && indexedProtectionId) {
      return { ready: true, protectionId: indexedProtectionId };
    }

    return resolveMintProtectionId();
  }, [
    needsAttestationForMinting,
    releaseProtection?.attested,
    releaseProtection?.tokenId,
    resolveMintProtectionId,
  ]);

  const resolveBatchReleaseProtectionId = useCallback(async (): Promise<bigint | undefined | false> => {
    const readiness = await completeAttestationForMinting();
    if (!readiness.ready) {
      return false;
    }
    return readiness.protectionId;
  }, [completeAttestationForMinting]);

  const handleCompleteAttestation = useCallback(async () => {
    await completeAttestationForMinting();
  }, [completeAttestationForMinting]);

  const handleSaveTitle = async () => {
    if (!release || !token || !canEditTitle || isSavingTitle) return;
    const title = titleDraft.trim();
    if (!title) {
      addToast({ type: "error", title: tReleasePage("edit.enterTitle") });
      return;
    }
    setIsSavingTitle(true);
    try {
      const updated = await updateRelease(token, release.id, { title });
      setRelease((previous) => previous ? { ...previous, title: updated.title } : previous);
      setIsEditingTitle(false);
      addToast({ type: "success", title: tReleasePage("edit.titleUpdated") });
    } catch (error) {
      addToast({ type: "error", title: tReleasePage("edit.titleFailed"), message: error instanceof Error ? error.message : tReleasePage("tryAgain") });
    } finally {
      setIsSavingTitle(false);
    }
  };

  const handleSetReleaseMoods = async (moods: string[]) => {
    if (!release || !token || !canEditTitle) return;
    try {
      const updated = await updateRelease(token, release.id, { moods });
      setRelease((previous) => previous ? { ...previous, moods: updated.moods ?? moods } : previous);
      addToast({ type: "success", title: tReleasePage("edit.moodsUpdated"), message: (updated.moods ?? moods).join(", ") });
    } catch (error) {
      addToast({ type: "error", title: tReleasePage("edit.moodsFailed"), message: error instanceof Error ? error.message : tReleasePage("tryAgain") });
      throw error;
    }
  };

  const handleSaveTrackMetadata = async () => {
    if (!release || !token || !canEditTrackMetadata || !editingTrackId || isSavingTrack) return;
    const title = trackTitleDraft.trim();
    if (!title) {
      addToast({ type: "error", title: tReleasePage("edit.enterTrackTitle") });
      return;
    }
    setIsSavingTrack(true);
    try {
      const updated = await updateTrackMetadata(token, release.id, editingTrackId, {
        title,
        explicit: trackExplicitDraft,
      });
      setRelease((previous) => previous ? {
        ...previous,
        tracks: previous.tracks?.map((track) => track.id === editingTrackId
          ? { ...track, title: updated.title, explicit: updated.explicit }
          : track),
      } : previous);
      setEditingTrackId(null);
      addToast({ type: "success", title: tReleasePage("edit.trackUpdated") });
    } catch (error) {
      addToast({ type: "error", title: tReleasePage("edit.trackFailed"), message: error instanceof Error ? error.message : tReleasePage("tryAgain") });
    } finally {
      setIsSavingTrack(false);
    }
  };

  const handleSaveTrackDescriptor = async (trackId: string, draft: DescriptorDraft) => {
    if (!release || !token || !canEditTrackMetadata) return;
    const descriptor = await updateTrackDescriptor(token, release.id, trackId, draft);
    setRelease((previous) => previous ? {
      ...previous,
      tracks: previous.tracks?.map((track) => track.id === trackId ? { ...track, descriptor } : track),
    } : previous);
    addToast({ type: "success", title: tReleasePage("edit.tagsUpdated") });
  };

  // #2794: the artist's note on one track.
  const updateTrackNote = (trackId: string, artistNote: TrackArtistNote | null) =>
    setRelease((previous) => previous ? {
      ...previous,
      tracks: previous.tracks?.map((track) => track.id === trackId ? { ...track, artistNote } : track),
    } : previous);

  const handleSaveTrackNote = async (trackId: string, text: string, assisted: boolean) => {
    if (!release || !token || !canEditTrackMetadata) return;
    updateTrackNote(trackId, await setTrackArtistNote(token, release.id, trackId, { text, assisted }));
    addToast({ type: "success", title: tReleasePage("edit.noteSaved"), message: tReleasePage("edit.noteSavedBody") });
  };

  // #2798: a suggested note and mood tags. Nothing is saved until the artist chooses.
  const handleSuggestTrackNote = async (trackId: string) => {
    if (!release || !token || !canEditTrackMetadata) throw new Error(tReleasePage("signInSuggestion"));
    return draftTrackArtistNote(token, release.id, trackId);
  };

  const handleAddReleaseMoods = async (moods: string[]) => {
    if (!release || !token) return;
    const merged = Array.from(new Set([...(release.moods ?? []), ...moods]));
    const updated = await updateRelease(token, release.id, { moods: merged });
    setRelease((previous) => previous ? { ...previous, moods: updated.moods ?? merged } : previous);
    addToast({ type: "success", title: tReleasePage("edit.moodsAdded"), message: moods.join(", ") });
  };

  const handleRemoveTrackNote = async (trackId: string) => {
    if (!release || !token || !canEditTrackMetadata) return;
    await deleteTrackArtistNote(token, release.id, trackId);
    updateTrackNote(trackId, null);
    addToast({ type: "success", title: tReleasePage("edit.noteRemoved") });
  };

  // #2795: the artist's recorded intro on one track.
  const updateTrackIntro = (trackId: string, artistIntro: TrackArtistIntro | null) =>
    setRelease((previous) => previous ? {
      ...previous,
      tracks: previous.tracks?.map((track) => track.id === trackId ? { ...track, artistIntro } : track),
    } : previous);

  const handleSaveTrackIntro = async (trackId: string, audio: Blob, filename: string) => {
    if (!release || !token || !canEditTrackMetadata) return;
    updateTrackIntro(trackId, await uploadTrackIntro(token, release.id, trackId, audio, filename));
    addToast({ type: "success", title: tReleasePage("edit.introSaved"), message: tReleasePage("edit.introSavedBody") });
  };

  const handleRemoveTrackIntro = async (trackId: string) => {
    if (!release || !token || !canEditTrackMetadata) return;
    await deleteTrackIntro(token, release.id, trackId);
    updateTrackIntro(trackId, null);
    addToast({ type: "success", title: tReleasePage("edit.introRemoved") });
  };

  const handleArtworkChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !release || !token || !canEditArtwork) return;

    // Optional: local preview for instant feedback
    const previewUrl = URL.createObjectURL(file);
    const originalUrl = release.artworkUrl;

    // Optimistic update
    setRelease(prev => prev ? { ...prev, artworkUrl: previewUrl } : null);
    setIsUpdatingArtwork(true);

    try {
      const formData = new FormData();
      formData.append("artwork", file);

      const result = await updateReleaseArtwork(token, release.id, formData);

      if (result.success) {
        // The backend revision is committed with the replacement, so use it as
        // the cache identity instead of a client-generated query parameter.
        setRelease(prev => prev ? {
          ...prev,
          artworkRevision: result.artworkRevision ?? prev.artworkRevision,
          artworkUrl: getReleaseArtworkUrl(prev.id, {
            artworkRevision: result.artworkRevision ?? prev.artworkRevision,
          }),
        } : null);
        addToast({
          title: tReleasePage("edit.artworkUpdated"),
          message: tReleasePage("edit.artworkUpdatedBody"),
          type: "success"
        });
      }
    } catch (err) {
      console.error("Artwork update failed", err);
      // Revert on error
      setRelease(prev => prev ? { ...prev, artworkUrl: originalUrl } : null);
      addToast({
        title: tReleasePage("edit.updateFailed"),
        message: tReleasePage("edit.artworkFailed"),
        type: "error"
      });
    } finally {
      setIsUpdatingArtwork(false);
    }
  };

  // #1492: owner-only post-hoc correction of the credited artist. Fixes
  // releases whose primaryArtist was laundered from the manager account name
  // at upload time.
  const handleSaveCreditedArtist = async () => {
    if (!release?.id || !token || !isCatalogOwner) return;
    const name = creditedArtistDraft.trim();
    if (!name) {
      addToast({
        type: "error",
        title: tReleasePage("edit.artistRequired"),
        message: tReleasePage("edit.artistRequiredBody"),
      });
      return;
    }
    setIsSavingCreditedArtist(true);
    try {
      await updateRelease(token, release.id, { primaryArtist: name });
      setRelease(prev => (prev ? { ...prev, primaryArtist: name } : prev));
      setIsEditingCreditedArtist(false);
      addToast({
        type: "success",
        title: tReleasePage("edit.artistUpdated"),
        message: tReleasePage("edit.artistUpdatedBody", { name }),
      });
    } catch (err) {
      console.error("Credited artist update failed", err);
      addToast({
        type: "error",
        title: tReleasePage("edit.updateFailed"),
        message: tReleasePage("edit.artistFailed"),
      });
    } finally {
      setIsSavingCreditedArtist(false);
    }
  };

  // #2735: a public release (or its stem mixer) is remembered on this device
  // for Home's "Jump back in". Drafts and restricted releases are not.
  const recentReleaseView =
    !loading && release && ["ready", "published"].includes(release.status) && isPublicReleaseRoute(release.rightsRoute)
      ? searchParams.get("mixer") === "true"
        ? {
          kind: "mixer" as const,
          id: release.id,
          title: release.title,
          subtitle: getReleaseArtistCredit(release, tLabels),
          imageUrl: getCatalogReleaseArtworkUrl(release) ?? null,
          href: `${publicReleaseHref(release.id)}?mixer=true`,
        }
        : {
          kind: "release" as const,
          id: release.id,
          title: release.title,
          subtitle: getReleaseArtistCredit(release, tLabels),
          imageUrl: getCatalogReleaseArtworkUrl(release) ?? null,
          href: publicReleaseHref(release.id),
          releaseType: release.type,
          isRemix: release.type?.toLowerCase() === "remix" || Boolean(release.remix),
        }
      : null;
  useRecordRecentView(recentReleaseView);

  if (loading) return <div className="loading-state">{t("loading")}</div>;
  if (!release) return (
      <div className="page-not-found" role="status">
        <h1>{tReleasePage("notFound")}</h1>
        <p>{tReleasePage("notFoundBody")}</p>
        <Link href="/catalog" className="ui-btn ui-btn-primary">{tReleasePage("browseCatalog")}</Link>
      </div>
    );
  const releaseNoun = releaseActionNoun(release.type);
  const displayedReleaseArtist = getReleaseArtistCredit(release, tLabels);
  const releaseArtistHref = artistCreditHref(displayedReleaseArtist, release);
  const savedLibraryHref = libraryAlbumHref(release.title, displayedReleaseArtist, release.id);

  const fullRightsPanel = !listenerView && seesFullRightsPanel({ manages: isOwner || Boolean(isCatalogOwner), role });
  const licencesOnSale = surfaces.stemPurchases || surfaces.paidCollects;
  // Listeners need the column only while a track is still being processed.
  const showTrackStatus = Boolean(release.tracks?.some((track) =>
    (track.processingStatus && track.processingStatus !== "complete") || recentlyCompletedTracks.has(track.id)));
  const shownArtist = release.primaryArtist || release.artist?.displayName || null;
  const creditedArtist = creditedArtistForName(shownArtist, release.artistCredits);
  const releaseShare = {
    title: release.title,
    artist: shownArtist,
    releaseId: release.id,
    hasStems: Boolean(release.tracks?.some((track) => hasMixerStem(track.stems))),
  };
  /* Reporting, for visitors only. "Report this release" is the plain
     notice form (#2664): no account or stake needed, so it is the main
     action. The curator-judged ownership dispute needs a counter-stake,
     so it is offered only while publishing itself takes a deposit; with
     the deposit off (#2659) a second, money-backed report path would
     only confuse. */
  const listenerSeesRelease = release.status === "ready" && isPublicReleaseRoute(release.rightsRoute);
  const reportActions = ownsRelease ? null : (
    <div className="release-report-actions">
      <style>{`
        .release-report-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin: 12px 0; }
        .release-report-actions .report-btn {
          display: inline-flex; align-items: center; gap: 6px; padding: 10px 18px;
          border: 1px solid rgba(239, 68, 68, 0.15); border-radius: 10px;
          background: rgba(239, 68, 68, 0.06); color: #ef4444;
          font-size: 13px; font-weight: 500; text-decoration: none; transition: all 0.2s;
        }
        .release-report-actions .report-btn:hover { background: rgba(239, 68, 68, 0.14); border-color: rgba(239, 68, 68, 0.3); }
        .release-report-actions .report-dispute {
          background: none; border: 0; padding: 0; cursor: pointer; font-family: inherit;
          color: var(--color-muted); font-size: 13px; text-decoration: underline; text-underline-offset: 3px;
        }
      `}</style>
      <Link
        href={`/report?release=${encodeURIComponent(release.id)}`}
        prefetch={false}
        className="report-btn"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
          <line x1="4" y1="22" x2="4" y2="15" />
        </svg>
        {t("report")}
      </Link>
      {!releaseProtection || releaseProtection.depositWaived ? null : (
        <button type="button" className="report-dispute" onClick={() => setShowReportModal(true)}>
          {tReleasePage("reportStolen")}
        </button>
      )}
    </div>
  );

  return (
    <>
    <div className="release-details-container fade-in-up">
      <div className="mesh-gradient-bg" />

      {releaseArtistHref ? (
        <div className="library-detail-back">
          <Link href={releaseArtistHref} className="ui-btn ui-btn-ghost">
            {tReleasePage("backToArtist")}
          </Link>
        </div>
      ) : null}

      <header className="release-header">
        <div
          className={`header-artwork-container draggable-album ${canEditArtwork ? 'editable' : ''}`}
          draggable="true"
          onDragStart={(e) => {
            e.stopPropagation();
            if (!release.tracks) return;

            const allTracks = release.tracks.map((t) => mapToLocalTrack(t));
            const payload = JSON.stringify({
              type: "release-album",
              tracks: allTracks,
              title: release.title,
              count: allTracks.length,
            });

            e.dataTransfer.setData("application/json", payload);
            e.dataTransfer.setData("text/plain", payload);
            e.dataTransfer.effectAllowed = "copy";

            // Set a custom drag image
            const target = e.currentTarget as HTMLElement;
            e.dataTransfer.setDragImage(target, 75, 75);
          }}
          onClick={() => canEditArtwork && artworkInputRef.current?.click()}
          title={canEditArtwork ? tReleasePage("artworkHint") : tReleasePage("dragHint", { releaseNoun })}
        >
          {release.artworkUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={release.artworkUrl}
              alt={release.title}
              className={`header-artwork ${isUpdatingArtwork ? 'opacity-50' : ''}`}
              draggable="false"
            />
          ) : (
            <div className="header-artwork-placeholder">🎵</div>
          )}
          {canEditArtwork && (
            <div className="edit-artwork-overlay">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
              <span>{isUpdatingArtwork ? tReleasePage("uploading") : tReleasePage("changeCover")}</span>
            </div>
          )}
          {canEditArtwork && !isUpdatingArtwork && (
            <div className="edit-badge">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
              </svg>
            </div>
          )}
          <div className="drag-badge">{tReleasePage("drag", { releaseNoun })}</div>
        </div>

        <input
          type="file"
          ref={artworkInputRef}
          style={{ display: "none" }}
          accept="image/*"
          onChange={handleArtworkChange}
        />

        <div className="header-info">
          {managesRelease && (
            <div className="release-view-switch" role="group" aria-label={tReleasePage("view.aria")}>
              <button type="button" aria-pressed={!listenerView} onClick={() => setListenerView(false)}>
                {tReleasePage("view.owner")}
              </button>
              <button type="button" aria-pressed={listenerView} onClick={() => setListenerView(true)}>
                {tReleasePage("view.listener")}
              </button>
            </div>
          )}
          {managesRelease && listenerView && (
            <p className="release-view-note" role="status">
              {tReleasePage(listenerSeesRelease ? "view.listenerNote" : "view.notPublicNote")}
            </p>
          )}
          <p className="release-meta-line" data-testid="release-meta">
            {[
              releaseType(release.type),
              release.releaseDate ? String(new Date(release.releaseDate).getFullYear()) : null,
              t("meta", { count: release.tracks?.length ?? 0 }),
              totalDurationSeconds > 0 ? formatDuration(totalDurationSeconds) : null,
              displayGenre(release.genre),
            ].filter(Boolean).join(" · ")}
          </p>
          {canEditTitle && isEditingTitle ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <input
                type="text"
                aria-label={tReleasePage("edit.titleLabel")}
                value={titleDraft}
                onChange={(event) => setTitleDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void handleSaveTitle();
                  if (event.key === "Escape") setIsEditingTitle(false);
                }}
                maxLength={200}
                disabled={isSavingTitle}
                style={{ minWidth: 220, maxWidth: "100%", padding: "8px 12px", borderRadius: 8 }}
              />
              <Button onClick={() => void handleSaveTitle()} disabled={isSavingTitle}>{tReleasePage("save")}</Button>
              <Button variant="ghost" onClick={() => setIsEditingTitle(false)} disabled={isSavingTitle}>{tCommon("cancel")}</Button>
            </div>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <h1 className="release-title-lg text-gradient">{release.title}</h1>
              {canEditTitle && <button type="button" aria-label={tReleasePage("edit.editTitle")} title={tReleasePage("edit.editTitle")} onClick={() => { setTitleDraft(release.title); setIsEditingTitle(true); }} className="inline-edit-btn"><EditPencilIcon /></button>}
            </div>
          )}
          <AiDisclosureBadge disclosure={release.aiDisclosure} showHumanMade />
          <ReleaseMoodsEditor moods={release.moods ?? []} canEdit={Boolean(canEditTitle)} onChange={handleSetReleaseMoods} />
          <div className="release-artist-row">
            <div className="artist-avatar" />
            {(() => {
              const displayedArtist =
                release.primaryArtist || release.artist?.displayName || tLabels("unknownArtist");
              // #1492: owners can correct the credited artist inline — fixes
              // releases whose credit was laundered from the account name.
              if (isCatalogOwner && isEditingCreditedArtist) {
                return (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <input
                      type="text"
                      value={creditedArtistDraft}
                      onChange={(e) => setCreditedArtistDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void handleSaveCreditedArtist();
                        if (e.key === "Escape") setIsEditingCreditedArtist(false);
                      }}
                      placeholder={tReleasePage("edit.artistPlaceholder")}
                      aria-label={tReleasePage("edit.artistLabel")}
                      autoFocus
                      disabled={isSavingCreditedArtist}
                      style={{
                        background: "rgba(255,255,255,0.08)",
                        border: "1px solid rgba(255,255,255,0.25)",
                        borderRadius: 8,
                        color: "inherit",
                        font: "inherit",
                        padding: "4px 10px",
                        minWidth: 220,
                      }}
                    />
                    <Button
                      onClick={() => void handleSaveCreditedArtist()}
                      disabled={isSavingCreditedArtist}
                      style={{ padding: "4px 14px", fontSize: 13 }}
                    >
                      {isSavingCreditedArtist ? tReleasePage("saving") : tReleasePage("save")}
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => setIsEditingCreditedArtist(false)}
                      disabled={isSavingCreditedArtist}
                      style={{ padding: "4px 14px", fontSize: 13 }}
                    >
                      {tCommon("cancel")}
                    </Button>
                  </span>
                );
              }
              const href = artistCreditHref(displayedArtist, release);
              const name = href ? (
                <Link
                  href={href}
                  className="artist-name clickable"
                  onClick={(e) => e.stopPropagation()}
                >
                  {displayedArtist}
                </Link>
              ) : (
                <span className="artist-name">{displayedArtist}</span>
              );
              return (
                <>
                  {name}
                  {isCatalogOwner && (
                    <button
                      type="button"
                      aria-label={tReleasePage("edit.editArtist")}
                      title={tReleasePage("edit.editArtist")}
                      onClick={(e) => {
                        e.stopPropagation();
                        setCreditedArtistDraft(release.primaryArtist || "");
                        setIsEditingCreditedArtist(true);
                      }}
                      className="inline-edit-btn"
                      style={{ marginLeft: 6 }}
                    >
                      <EditPencilIcon />
                    </button>
                  )}
                </>
              );
            })()}
            <FollowArtistButton
              artistId={creditedArtist?.id ?? release.artist?.id ?? release.artistId}
              releaseId={release.id}
              source="release_page"
              hidden={isOwner || Boolean(isCatalogOwner)}
            />
          </div>

          {release.remix && (
            <RemixProvenance remix={release.remix} />
          )}

          {/* Release state at a glance, for the people who manage or review it. */}
          {fullRightsPanel ? <ReleaseOverviewStrip items={overviewItems} /> : null}

          <div className="header-actions">
            <div className="header-action-group header-action-group--primary">
              <CollectionPlayButton
                trackIds={releaseTrackIds}
                collectionName={release.title}
                onPlay={handlePlayAll}
                label={(release.tracks?.length ?? 0) > 1 ? t("playAll") : t("play")}
                className="btn-play-all"
                disabled={releaseTrackIds.length === 0}
              />
              <Button
                variant="ghost"
                className="btn-save"
                onClick={isReleaseSaved
                  ? () => router.push(savedLibraryHref)
                  : handleSaveToLibrary}
              >
                {isReleaseSaved ? t("saved") : t("save")}
              </Button>
              <ReleaseShareButton share={releaseShare} release={isReleaseShareable(release) ? release : null} />
              <QueueActionsButton
                tracks={queueSelectionTracks}
                label={selectedTrackIds.size > 0 ? tReleasePage("queueSelected", { count: selectedTrackIds.size }) : tReleasePage("queueRelease", { releaseNoun })}
                nextLabel={selectedTrackIds.size > 0 ? tReleasePage("playSelectionNext") : tReleasePage("playReleaseNext", { releaseNoun })}
                disabled={!release.tracks?.length}
              />
              <Button variant="ghost" className="btn-save" onClick={handleAddReleaseToPlaylist}>
                {t("addToPlaylist")}
              </Button>
              {canUseMixerPreview && hasMixerStem(currentTrack?.stems) && (
                <Button
                  variant="ghost"
                  className={`btn-mixer ${mixerMode ? 'active' : ''}`}
                  onClick={toggleMixerMode}
                >
                  {tReleasePage("mixer")}
                </Button>
              )}
              {punchlineSummary && punchlineSummary.momentCount > 0 && (
                <Button
                  variant="ghost"
                  className="btn-save"
                  onClick={() =>
                    scrollToPunchlineSection("punchline-collect-module")
                  }
                >
                  {tReleasePage("collectMoments", { momentCount: punchlineSummary.momentCount })}
                </Button>
              )}
              {isOwner &&
                release.tracks &&
                tracksWithVocalsStem(release.tracks).length > 0 && (
                  <Button
                    variant="ghost"
                    className="btn-save"
                    onClick={() =>
                      scrollToPunchlineSection("punchline-drops-panel")
                    }
                  >
                    {tReleasePage("drops")}
                  </Button>
                )}
            </div>

            {isCatalogOwner && (
              <div className="header-action-group header-action-group--owner">
                {(hasFailedProcessing || isProcessingRelease) && (
                  <Button
                    className="btn-retry"
                    onClick={handleRetryProcessing}
                    style={{
                      backgroundColor: hasFailedProcessing ? 'var(--color-error)' : 'var(--color-warning, #eab308)',
                      color: 'white',
                      borderColor: 'transparent'
                    }}
                  >
                    {hasFailedProcessing ? tReleasePage("retryProcessing") : tReleasePage("restartProcessing")}
                  </Button>
                )}
                {!hasFailedProcessing && !isProcessingRelease && hasUnprocessedTracks && (
                  <Button
                    variant="ghost"
                    className="btn-produce-stems"
                    onClick={handleProduceStems}
                  >
                    {tReleasePage("produceStems")}
                  </Button>
                )}
                <TrackActionMenu
                  actions={[
                    {
                      label: tReleasePage("menu.editCover"),
                      icon: <span>🖼️</span>,
                      onClick: () => artworkInputRef.current?.click(),
                    },
                    ...(release.status === 'processing' ? [{
                      label: tReleasePage("menu.cancelProcessing"),
                      icon: <span>⏹</span>,
                      variant: "destructive" as const,
                      onClick: () => {
                        if (!token) return;
                        setConfirmDialog({
                          title: tReleasePage("menu.cancelProcessing"),
                          message: tReleasePage("menu.cancelProcessingBody"),
                          variant: "warning",
                          confirmLabel: tReleasePage("menu.stopProcessing"),
                          onConfirm: async () => {
                            try {
                              const { cancelProcessing } = await import("../../../lib/api");
                              await cancelProcessing(token, release.id);
                              addToast({ type: "success", title: tReleasePage("menu.cancelled"), message: tReleasePage("menu.cancelledBody") });
                              setRelease(prev => prev ? {
                                ...prev,
                                status: 'failed',
                                processingError: "Processing cancelled by user",
                                tracks: prev.tracks?.map(t => ({
                                  ...t,
                                  processingStatus: 'failed' as const,
                                  processingError: "Processing cancelled by user",
                                }))
                              } : null);
                            } catch (e) {
                              console.error(e);
                              addToast({ type: "error", title: tReleasePage("menu.cancelFailed"), message: tReleasePage("menu.cancelFailedBody") });
                            } finally {
                              setConfirmDialog(null);
                            }
                          },
                        });
                      },
                    }] : []),
                    {
                      label: tReleasePage("menu.delete"),
                      icon: <span>🗑</span>,
                      variant: "destructive" as const,
                      onClick: () => {
                        if (!token) return;
                        setConfirmDialog({
                          title: tReleasePage("menu.delete"),
                          message: tReleasePage("menu.deleteBody", { title: release.title }),
                          variant: "danger",
                          confirmLabel: tReleasePage("menu.deleteForever"),
                          onConfirm: async () => {
                            try {
                              const { deleteRelease } = await import("../../../lib/api");
                              await deleteRelease(token, release.id);
                              addToast({ type: "success", title: tReleasePage("menu.deleted"), message: tReleasePage("menu.deletedBody", { title: release.title }) });
                              router.push("/");
                            } catch (e) {
                              console.error(e);
                              // A 409 explains what blocks deletion (remixes, drops, sales).
                              const conflictMessage = e instanceof ApiRequestError && e.status === 409
                                ? (e.details as { message?: unknown } | undefined)?.message
                                : undefined;
                              addToast({
                                type: "error",
                                title: tReleasePage("menu.deleteFailed"),
                                message: typeof conflictMessage === "string" ? conflictMessage : tReleasePage("menu.deleteFailedBody"),
                              });
                            } finally {
                              setConfirmDialog(null);
                            }
                          },
                        });
                      },
                    },
                  ]}
                />
              </div>
            )}
          </div>

          {/* Link to the credited artist's live show campaign, if any. */}
          <ArtistCampaignLink {...releaseCampaignArtistIdentity(release)} />

          {/* Marketplace restriction CTA — collapsible so it doesn't
           * dominate the mobile above-the-fold. Summary row (icon +
           * chip + chevron) always visible; tap to expand the
           * description, reason, and primary CTA. */}
          {isOwner && marketplaceRestrictedByRights && (() => {
            const upgradeColor = getRightsUpgradeStatusColor(rightsUpgradeStatus);
            return (
              <RightsUpgradeCard
                upgradeColor={upgradeColor}
                setRightsUpgradeCardOpen={setRightsUpgradeCardOpen}
                rightsUpgradeCardOpen={rightsUpgradeCardOpen}
                rightsUpgradeStatusLabel={rightsUpgradeStatusLabel}
                isAiGeneratedRelease={isAiGeneratedRelease}
                say={say}
                rightsReviewDisplay={rightsReviewDisplay}
                rightsReviewDescription={rightsReviewDescription}
                canSubmitRightsUpgrade={canSubmitRightsUpgrade}
                guidedRightsOnboarding={guidedRightsOnboarding}
                rightsUpgradeDecisionReason={rightsUpgradeDecisionReason}
                setShowRightsUpgradeModal={setShowRightsUpgradeModal}
                rightsUpgradeButtonLabel={rightsUpgradeButtonLabel}
                canCompleteAttestation={canCompleteAttestation}
                handleCompleteAttestation={handleCompleteAttestation}
                attestationInProgress={attestationInProgress}
              />
            );
          })()}
        </div>
      </header>

      {canUseMixerPreview && mixerMode && currentTrack && (
        <div className="mixer-page-section" style={{ marginBottom: 'var(--space-4)' }}>
          <MixerConsole onClose={() => toggleMixerMode()} />
        </div>
      )}

      {/* Rights-monitoring banner is owner-only (#608) and collapsible
       * so it doesn't dominate the mobile above-the-fold. Summary row
       * (icon + badge + chevron) always visible; the source label,
       * timestamp, flag chips, and reason paragraph reveal on tap. */}
      {isOwner && (() => {
        const statusIcon = (() => {
          const common = {
            width: 18, height: 18, viewBox: "0 0 24 24", fill: "none",
            stroke: rightsTone.color, strokeWidth: 2,
            strokeLinecap: "round" as const, strokeLinejoin: "round" as const,
            style: { flexShrink: 0 },
          };
          if (rightsTone.icon === "shield-check") return (<svg {...common}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="M9 12l2 2 4-4" /></svg>);
          if (rightsTone.icon === "eye") return (<svg {...common}><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>);
          if (rightsTone.icon === "alert-triangle") return (<svg {...common}><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>);
          if (rightsTone.icon === "x-circle") return (<svg {...common}><circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" /></svg>);
          if (rightsTone.icon === "help-circle") return (<svg {...common}><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>);
          return null;
        })();
        return (
      <RightsMonitorCard
        rightsTone={rightsTone}
        setRightsMonitorCardOpen={setRightsMonitorCardOpen}
        rightsMonitorCardOpen={rightsMonitorCardOpen}
        statusIcon={statusIcon}
        rightsRouteLabel={rightsRouteLabel}
        rightsSourceLabel={rightsSourceLabel}
        release={release}
        locale={locale}
        rightsFlagsForDisplay={rightsFlagsForDisplay}
        rightsReviewDescription={rightsReviewDescription}
      />
        );
      })()}

      {release.status === "failed" && release.processingError && (
        <ProcessingFailureCallout
          error={release.processingError}
          canRetry={Boolean(isCatalogOwner)}
          onRetry={handleRetryProcessing}
          onViewDiagnostics={() => setErrorDetails({
            title: tReleasePage("diagnostics"),
            message: release.processingError as string,
          })}
        />
      )}

      <input
        id="track-audio-replacement-file"
        ref={trackAudioInputRef}
        type="file"
        accept={TRACK_AUDIO_FILE_ACCEPT}
        multiple={false}
        aria-label={tReleasePage("chooseReplacement")}
        tabIndex={-1}
        onChange={handleTrackAudioFileSelected}
        style={{
          position: "fixed",
          width: 1,
          height: 1,
          padding: 0,
          margin: -1,
          overflow: "hidden",
          clipPath: "inset(50%)",
          whiteSpace: "nowrap",
          border: 0,
        }}
      />
      {release.tracks?.[0] ? (
        <ReleaseArtistNote key={release.tracks[0].id} trackId={release.tracks[0].id} trackTitle={release.tracks[0].title} />
      ) : null}
      <section className="tracklist-section glass-panel">
        <div className="tracklist-scroll-container">
          <table className="track-table">
            <thead>
              <tr>
                <th className="th-select">
                  <input
                    type="checkbox"
                    checked={selectedTrackIds.size === (release.tracks?.length || 0) && selectedTrackIds.size > 0}
                    onChange={(e) => {
                      if (e.target.checked && release.tracks) {
                        setSelectedTrackIds(new Set(release.tracks.map(t => t.id)));
                      } else {
                        setSelectedTrackIds(new Set());
                      }
                    }}
                    onClick={(e) => e.stopPropagation()}
                    title={tReleasePage("selectAllTracks")}
                    aria-label={tReleasePage("selectAllTracks")}
                  />
                </th>
                <th>#</th>
                <th>{tReleasePage("column.title")}</th>
                {showTrackStatus ? <th>{tReleasePage("column.status")}</th> : null}
                <th>{tReleasePage("column.artist")}</th>
                <th>{tReleasePage("column.genre")}</th>
                <th className="th-duration">{tReleasePage("column.time")}</th>
                <th className="th-actions"><span className="sr-only">{tReleasePage("column.actions")}</span></th>
              </tr>
            </thead>
            <tbody>
              {release.tracks?.map((track, idx) => {
                const isSelected = selectedTrackIds.has(track.id);
                const isTrackAudioBusy = uploadingTrackAudioId === track.id
                  || isAudioReplacementActive(track.audioReplacementStatus);
                return (
                  <tr
                    key={track.id}
                    className={`track-row ${isSelected ? "selected" : ""}`}
                    onClick={() => handlePlayTrack(idx)}
                    draggable
                    onDragStart={(e) => {
                      // If this track is selected, drag all selected tracks
                      // Otherwise, just drag this single track
                      if (isSelected && selectedTrackIds.size > 1) {
                        const selectedTracks = release.tracks!
                          .filter(t => selectedTrackIds.has(t.id))
                          .map((t) => mapToLocalTrack(t));
                        const payload = JSON.stringify({
                          type: "release-selection",
                          tracks: selectedTracks,
                          count: selectedTracks.length,
                        });
                        e.dataTransfer.setData("application/json", payload);
                        e.dataTransfer.setData("text/plain", payload);
                      } else {
                        const localTrack = mapToLocalTrack(track);
                        const payload = JSON.stringify({
                          type: "release-track",
                          track: localTrack,
                          title: localTrack.title,
                        });
                        e.dataTransfer.setData("application/json", payload);
                        e.dataTransfer.setData("text/plain", payload);
                      }
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                  >
                    <td className="track-select-cell">
                      <input
                        type="checkbox"
                        aria-label={tReleasePage("selectTrack", { title: track.title })}
                        checked={isSelected}
                        onChange={(e) => {
                          e.stopPropagation();
                          setSelectedTrackIds(prev => {
                            const next = new Set(prev);
                            if (next.has(track.id)) {
                              next.delete(track.id);
                            } else {
                              next.add(track.id);
                            }
                            return next;
                          });
                        }}
                        onClick={(e) => e.stopPropagation()}
                      />
                    </td>
                    <td className="track-num">{idx + 1}</td>
                    <td className="track-title-cell">
                      {canEditTrackMetadata && editingTrackId === track.id ? (
                        <form
                          className="track-metadata-editor"
                          onClick={(event) => event.stopPropagation()}
                          onSubmit={(event) => { event.preventDefault(); event.stopPropagation(); void handleSaveTrackMetadata(); }}
                        >
                          <input
                            aria-label={tReleasePage("edit.trackTitleLabel")}
                            value={trackTitleDraft}
                            onChange={(event) => setTrackTitleDraft(event.target.value)}
                            maxLength={200}
                            disabled={isSavingTrack}
                            required
                          />
                          <label><input type="checkbox" checked={trackExplicitDraft} onChange={(event) => setTrackExplicitDraft(event.target.checked)} disabled={isSavingTrack} />{" "}{tReleasePage("explicit")}</label>
                          <button type="submit" disabled={isSavingTrack}>{tReleasePage("save")}</button>
                          <button type="button" disabled={isSavingTrack} onClick={() => setEditingTrackId(null)}>{tCommon("cancel")}</button>
                        </form>
                      ) : (
                        <div className="track-title-info">
                          <span className="track-title-name">{track.title}</span>
                          {track.explicit && <span className="explicit-tag">E</span>}
                          <AiDisclosureBadge disclosure={track.aiDisclosure} />
                          {canEditTrackMetadata && <button
                            type="button"
                            aria-label={tReleasePage("edit.editTrack", { title: track.title })}
                            title={tReleasePage("edit.editTrack", { title: track.title })}
                            className="inline-edit-btn"
                            onClick={(event) => { event.stopPropagation(); setEditingTrackId(track.id); setTrackTitleDraft(track.title); setTrackExplicitDraft(track.explicit); }}
                          ><EditPencilIcon /></button>}
                        </div>
                      )}

                      {/* #2240/#2292: the track's tags. Only the owner-scoped release response carries them; the owner and managers with track-metadata rights can correct them. */}
                      {canReadCatalog && (
                        <TrackDescriptorEditor
                          trackTitle={track.title}
                          descriptor={track.descriptor}
                          canEdit={Boolean(canEditTrackMetadata)}
                          vocabulary={descriptorVocabulary}
                          onSave={(draft) => handleSaveTrackDescriptor(track.id, draft)}
                        />
                      )}

                      {/* #2794: the artist's own note about the track, shown to listeners in About this track. */}
                      <TrackArtistNoteEditor
                        trackTitle={track.title}
                        note={track.artistNote}
                        canEdit={Boolean(canEditTrackMetadata)}
                        onSave={(text, assisted) => handleSaveTrackNote(track.id, text, assisted)}
                        onRemove={() => handleRemoveTrackNote(track.id)}
                        onSuggest={() => handleSuggestTrackNote(track.id)}
                        onAddMoods={handleAddReleaseMoods}
                      />

                      {/* #2795: the artist's own spoken intro, played before the track in AI DJ sessions. */}
                      <TrackArtistIntroEditor
                        trackTitle={track.title}
                        intro={track.artistIntro}
                        canEdit={Boolean(canEditTrackMetadata)}
                        onSave={(audio, filename) => handleSaveTrackIntro(track.id, audio, filename)}
                        onRemove={() => handleRemoveTrackIntro(track.id)}
                        loadSaved={() => token ? getOwnerTrackIntroObjectUrl(token, release.id, track.id) : Promise.resolve(undefined)}
                      />

                      {(track.audioReplacementStatus || (canReplaceTrackAudio && release.status === "ready")) && <div
                        style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, marginTop: 5 }}
                      >
                        {track.audioReplacementStatus && <span
                          role={track.audioReplacementStatus === "failed" ? "alert" : "status"}
                          aria-live={isAudioReplacementActive(track.audioReplacementStatus) ? "polite" : undefined}
                          style={{ fontSize: 11, color: track.audioReplacementStatus === "failed" ? "#f87171" : "#93c5fd" }}
                        >
                          {audioReplacementStatusLabel(track.audioReplacementStatus, tReleasePage)}
                          {track.audioReplacementStatus === "failed" && track.audioReplacementError && <span style={{ display: "block", marginTop: 3 }}>
                            {safeAudioReplacementFailureMessage(track.audioReplacementError)}
                          </span>}
                        </span>}
                        {canReplaceTrackAudio && release.status === "ready" && <Button
                          variant="ghost"
                          className="ui-btn-sm track-audio-replace-btn"
                          aria-label={tReleasePage("edit.replaceAudioNamed", { title: track.title })}
                          aria-controls="track-audio-replacement-file"
                          aria-busy={isTrackAudioBusy}
                          disabled={isTrackAudioBusy || uploadingTrackAudioId !== null}
                          onClick={(event) => { event.stopPropagation(); chooseTrackAudioFile(track.id); }}
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <path d="M17 8l-5-5-5 5" />
                            <path d="M12 3v12" />
                          </svg>
                          {isTrackAudioBusy ? tReleasePage("edit.replacing") : tReleasePage("edit.replaceAudio")}
                        </Button>}
                      </div>}

                      {canUseMixerPreview && track.stems && track.stems.length > 1 && (
                        <div className="stem-selector" onClick={(e) => e.stopPropagation()}>
                          <div className="stem-btns-group">
                            {(["ORIGINAL", ...MIXER_STEM_TYPES]).map((type) => {
                              const hasStem = track.stems?.some(s => normalizeStemType(s.type) === normalizeStemType(type));
                              if (!hasStem) return null;

                              const isSelected = (trackStems[track.id] || "ORIGINAL").toLowerCase() === type.toLowerCase();
                              return (
                                <button
                                  key={type}
                                  className={`stem-btn ${isSelected ? 'active' : ''}`}
                                  onClick={() => handleStemChange(track.id, idx, type)}
                                  title={tReleasePage("playStem", { type })}
                                >
                                  {type === "ORIGINAL" ? tReleasePage("full") : type.charAt(0).toUpperCase() + type.slice(1, 4)}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </td>
                    {showTrackStatus ? <td className="track-status-cell">
                      {/* Processing status badge */}
                      {(track.processingStatus && track.processingStatus !== "complete") || recentlyCompletedTracks.has(track.id) ? (() => {
                        const isFailed = track.processingStatus === "failed";
                        const hasDetails = isFailed && !!track.processingError;
                        const commonStyle: React.CSSProperties = {
                          display: "inline-flex",
                          alignItems: "center",
                          verticalAlign: "middle",
                          gap: 4,
                          padding: "2px 8px",
                          borderRadius: 12,
                          fontSize: 11,
                          fontWeight: 500,
                          background:
                            recentlyCompletedTracks.has(track.id) ? "#22c55e20" :
                              track.processingStatus === "pending" ? "#3b82f620" :
                                track.processingStatus === "separating" ? "#eab30820" :
                                  track.processingStatus === "encrypting" ? "#f9731620" :
                                    track.processingStatus === "storing" ? "#14b8a620" :
                                      isFailed ? "#ef444420" : "transparent",
                          color:
                            recentlyCompletedTracks.has(track.id) ? "#4ade80" :
                              track.processingStatus === "pending" ? "#60a5fa" :
                                track.processingStatus === "separating" ? "#fbbf24" :
                                  track.processingStatus === "encrypting" ? "#fb923c" :
                                    track.processingStatus === "storing" ? "#2dd4bf" :
                                      isFailed ? "#f87171" : "#a1a1aa",
                          transition: "all 0.3s ease",
                        };
                        const label = (
                          <>
                            {recentlyCompletedTracks.has(track.id) && tReleasePage("trackStatus.complete")}
                            {!recentlyCompletedTracks.has(track.id) && track.processingStatus === "pending" && tReleasePage("trackStatus.pending")}
                            {!recentlyCompletedTracks.has(track.id) && track.processingStatus === "separating" && (
                              trackProgress[track.id] != null
                                ? tReleasePage("trackStatus.separatingPercent", { percent: trackProgress[track.id] })
                                : tReleasePage("trackStatus.separating")
                            )}
                            {!recentlyCompletedTracks.has(track.id) && track.processingStatus === "encrypting" && tReleasePage("trackStatus.encrypting")}
                            {!recentlyCompletedTracks.has(track.id) && track.processingStatus === "storing" && tReleasePage("trackStatus.storing")}
                            {!recentlyCompletedTracks.has(track.id) && isFailed && tReleasePage("trackStatus.failed")}
                          </>
                        );
                        if (hasDetails) {
                          const trackFailure = summarizeProcessingFailure(track.processingError);
                          return (
                            <button
                              type="button"
                              className={`processing-badge processing-failed`}
                              title={`${trackFailure.title}. Click to view diagnostics.`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setErrorDetails({
                                  title: `${trackFailure.title} — ${track.title || "track"}`,
                                  message: track.processingError as string,
                                });
                              }}
                              style={{
                                ...commonStyle,
                                border: "1px solid rgba(239, 68, 68, 0.35)",
                                cursor: "pointer",
                                fontFamily: "inherit",
                              }}
                            >
                              {label}
                              <span aria-hidden style={{ opacity: 0.7, marginLeft: 2 }}>›</span>
                            </button>
                          );
                        }
                        return (
                          <span
                            className={`processing-badge processing-${recentlyCompletedTracks.has(track.id) ? 'complete' : track.processingStatus}`}
                            style={commonStyle}
                          >
                            {label}
                          </span>
                        );
                      })() : null}
                    </td> : null}
                    <td
                      className="track-artist"
                      data-same-artist={getTrackArtistCredit(track, release, tLabels) === displayedReleaseArtist || undefined}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {(() => {
                        const name = getTrackArtistCredit(track, release, tLabels);
                        const href = artistCreditHref(name, release);
                        return href ? (
                          <Link href={href} className="clickable">
                            {name}
                          </Link>
                        ) : (
                          name
                        );
                      })()}
                    </td>
                    <td className="track-genre">{release.genre || "---"}</td>
                    <td className="track-duration">{formatDuration(getTrackDuration(track))}</td>
                    <td className="track-actions-cell">
                      <div
                        style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {track.stems && track.stems.length > 0 && (
                          <RemixCta
                            trackId={track.id}
                            trackTitle={track.title}
                            hideWhenLicenseRequired={!licencesOnSale}
                          />
                        )}
                        <TrackActionMenu
                          actions={[
                            ...queueActions.actionMenuItems(mapToLocalTrack(track)),
                            {
                              label: tPlayerPage("menu.addToPlaylist"),
                              icon: "🎵",
                              onClick: async () => {
                                setTracksToAddToPlaylist([await mapToPlayableLocalTrack(track)]);
                              },
                            },
                            // Seeded AI DJ session (#2244): the DJ starts from this track.
                            {
                              label: tDj("startFrom"),
                              icon: "🎧",
                              onClick: () => startDjFromSeed({ kind: "track", id: track.id, label: track.title }),
                            },
                            // Listener path to the stem token pages: every
                            // minted stem of this track gets a menu entry.
                            ...(track.stems ?? [])
                              .filter((stem) => stem.ipnftId)
                              .map((stem) => ({
                                label: tReleasePage("menu.viewStem", { type: stemType(stem.type) }),
                                icon:
                                  stem.type === "vocals" ? "🎤" :
                                    stem.type === "drums" ? "🥁" :
                                      stem.type === "bass" ? "🎸" :
                                        stem.type === "piano" ? "🎹" :
                                          stem.type === "guitar" ? "🎸" : "🎵",
                                onClick: () => {
                                  router.push(`/stem/${stem.ipnftId}`);
                                },
                              })),
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="credits-section" aria-labelledby="release-credits-title">
        <h2 id="release-credits-title">{t("credits")}</h2>
        <dl className="credits-grid">
          <div className="credit-item">
            <dt className="credit-label">{t("label")}</dt>
            <dd className="credit-value">{release.label || t("independent")}</dd>
          </div>
          <div className="credit-item">
            <dt className="credit-label">{t("released")}</dt>
            <dd className="credit-value">{release.releaseDate ? new Date(release.releaseDate).toLocaleDateString(locale) : t("unknown")}</dd>
          </div>
          {release.featuredArtists && (
            <div className="credit-item">
              <dt className="credit-label">{t("featuring")}</dt>
              <dd className="credit-value">{release.featuredArtists}</dd>
            </div>
          )}
        </dl>
      </section>

      {/* #2669: songwriting credits for everyone; full composition details for the artist and operators. */}
      <ReleaseCompositionSection releaseId={release.id} />

      {/* Collect moments — fan-facing Punchline module (#486). Renders only
          when a track has published drops; visible to every visitor. */}
      {release.tracks && release.tracks.length > 0 && (
        <PunchlineCollectModule
          tracks={release.tracks}
          onSummary={setPunchlineSummary}
        />
      )}

      {/* Scene Scout supply context - only for the owner arriving from an unmet-demand card */}
      {demandTrack && demandContext && (() => {
        const hasListingControls = Boolean(release.tracks?.some((t) => t.stems && t.stems.length > 0));
        const stemMissing = Boolean(demandContext.stemType) && !demandTrack.stems?.some((stem) =>
          stem.type.toLowerCase() === demandContext.stemType);
        const canReviewBelow = hasListingControls && !stemMissing;
        const supplyLabel = demandContext.stemType
          ? tReleasePage("demand.stem", { type: stemType(demandContext.stemType) })
          : tReleasePage("demand.licence", { type: demandContext.licenseType ?? "" });
        return (
          <section id="scene-scout-supply" className="scene-scout-supply glass-panel" aria-labelledby="scene-scout-supply-title">
            <p className="scene-scout-supply__eyebrow">{tReleasePage("demand.kicker")}</p>
            <h3 id="scene-scout-supply-title" className="nft-title">
              {tReleasePage("demand.title", { supplyLabel, title: demandTrack.title })}
            </h3>
            <p className="scene-scout-supply__body">
              {stemMissing
                ? tReleasePage("demand.notReady")
                : canReviewBelow
                  ? tReleasePage("demand.open")
                  : tReleasePage("demand.prepare")}
            </p>
            <p className="scene-scout-supply__note">
              {tReleasePage("demand.note")}
            </p>
            <div className="scene-scout-supply__actions">
              {canReviewBelow ? (
                <a href="#nft-marketplace" className="scene-scout-supply__cta">{tReleasePage("demand.review")}</a>
              ) : null}
              <Link href="/artist/catalog" className={canReviewBelow ? "scene-scout-supply__link" : "scene-scout-supply__cta"}>
                {tReleasePage("demand.catalog")}
              </Link>
            </div>
          </section>
        );
      })()}
      {/* NFT Marketplace Section - Only for owners */}
      {
        isOwner && release.tracks && release.tracks.some(t => t.stems && t.stems.length > 0) && (
          <ReleaseMarketplace
            marketplaceRestrictedByRights={marketplaceRestrictedByRights}
            rightsUpgradeStatus={rightsUpgradeStatus}
            rightsUpgradeStatusLabel={rightsUpgradeStatusLabel}
            rightsUpgradeDecisionReason={rightsUpgradeDecisionReason}
            say={say}
            rightsReviewDisplay={rightsReviewDisplay}
            release={release}
            expandedNftTracks={expandedNftTracks}
            setExpandedNftTracks={setExpandedNftTracks}
            selectedNftStems={selectedNftStems}
            setSelectedNftStems={setSelectedNftStems}
            mintingBlockedReason={mintingBlockedReason}
            addToast={addToast}
            availableReleaseProtectionId={availableReleaseProtectionId}
            needsAttestationForMinting={needsAttestationForMinting}
            completeAttestationForMinting={completeAttestationForMinting}
            setBatchModalProtectionId={setBatchModalProtectionId}
            setBatchModalStems={setBatchModalStems}
            attestationInProgress={attestationInProgress}
            attestationMintNotice={attestationMintNotice}
            requestedListingPriceWei={requestedListingPriceWei}
            releaseProtection={releaseProtection}
            trustTier={trustTier}
            canCompleteAttestation={canCompleteAttestation}
            marketplaceApprovedByRights={marketplaceApprovedByRights}
          />
        )
      }

      {/* Batch Mint & List Modal */}
      {batchModalStems && batchModalStems.length > 0 && (
        <BatchMintListModal
          stems={batchModalStems}
          listingPriceWei={requestedListingPriceWei}
          releaseProtection={releaseProtection}
          trustTier={trustTier}
          releaseProtectionId={batchModalProtectionId}
          resolveReleaseProtectionId={resolveBatchReleaseProtectionId}
          onClose={() => {
            setBatchModalStems(null);
            setBatchModalProtectionId(undefined);
            setSelectedNftStems(new Set());
          }}
          onComplete={() => {
            // Refresh release to pick up new NFT status
            if (id) {
              getRelease(id as string, token).then(r => setRelease(r)).catch(() => {});
            }
          }}
        />
      )}

      {/* Everyone who manages or reviews the release gets the full panel;
          listeners get one plain line at the end of the page (#3029). */}
      {fullRightsPanel ? <ReleaseContentProtection releaseId={release.id} /> : null}
      {fullRightsPanel && !licencesOnSale ? <LicenceTermsFold /> : null}

      {/* Modals rendered outside this container via fragment — see bottom of return */}

      {/* Stem Pricing Panel - Only for owners with stems */}
      {isOwner && release.tracks && (() => {
        const pricingTracks = release.tracks
          // Fully AI-generated tracks are never priced (ADR-BM-5 amendment).
          .filter((t) => !isFullyAiGenerated(t.aiDisclosure))
          .map((t) => ({
            trackId: t.id,
            trackTitle: t.title,
            stems: (t.stems || [])
              .filter((s) => hasMixerStem([s]))
              .map((s) => ({ id: s.id, type: s.type, source: s.source, separationModel: s.separationModel })),
          }))
          .filter((t) => t.stems.length > 0);
        if (pricingTracks.length === 0) return null;
        return (
          <>
            <OfficialStemsPanel
              releaseId={release.id}
              tracks={release.tracks.map((t) => ({
                trackId: t.id,
                trackTitle: t.title,
                officialTypes: (t.stems || [])
                  .filter((s) => s.source === "official" && (s as { isCurrent?: boolean }).isCurrent !== false)
                  .map((s) => s.type),
              }))}
              releaseStatus={release.status}
              onWithdrawn={(trackId, _stemType, withdrawnStemIds) => {
                const gone = new Set(withdrawnStemIds);
                setRelease((previous) => previous ? {
                  ...previous,
                  tracks: previous.tracks?.map((track) => track.id === trackId ? {
                    ...track,
                    stems: track.stems?.filter((stem) => !gone.has(stem.id)),
                  } : track),
                } : previous);
              }}
            />
            <StemPricingPanel releaseId={release.id} tracks={pricingTracks} />
          </>
        );
      })()}

      {/* Punchline Drops — owner-only clip selection + preview (#483).
          Renders only when at least one track has a vocals stem. */}
      {isOwner && release.tracks && (
        <PunchlineDropsPanel releaseId={release.id} tracks={release.tracks} />
      )}

      {/* The terms sit on the page only where a licence can be bought. */}
      {licencesOnSale ? <LicensingInfoSection /> : null}

      {creditedArtist ? (
        <DeferredMount fallback={null}>
          <MoreByArtist artistId={creditedArtist.id} artistName={creditedArtist.name} releaseId={release.id} />
        </DeferredMount>
      ) : null}

      {fullRightsPanel ? reportActions : (
        <ReleaseAbout
          releaseId={release.id}
          protection={releaseProtection}
          aiGenerated={isAiGeneratedRelease}
          showLicenceTerms={!licencesOnSale}
          report={reportActions}
        />
      )}


      <style jsx>{releaseStyles}</style>

    </div>

    {/* Modals rendered outside the transformed container so position:fixed works */}
    <AddToPlaylistModal
      tracks={tracksToAddToPlaylist}
      onClose={() => setTracksToAddToPlaylist(null)}
    />

    {showReportModal && (
      <ReportContentModal
        releaseId={release.id}
        onClose={() => setShowReportModal(false)}
        onSubmitted={(result) => {
          addToast({
            type: 'success',
            title: tReleasePage("report.filed"),
            message: result.disputeId
              ? tReleasePage("report.filedNumber", { disputeId: result.disputeId, counterStakeEth: result.counterStakeEth })
              : tReleasePage("report.filedBody", { counterStakeEth: result.counterStakeEth }),
          });
        }}
      />
    )}

    {showRightsUpgradeModal && (
      <ReleaseRightsUpgradeModal
        releaseId={release.id}
        releaseTitle={release.title}
        existingDecisionReason={rightsUpgradeDecisionReason}
        onboardingContext={rightsOnboardingContext}
        onClose={() => setShowRightsUpgradeModal(false)}
        onSubmitted={async (request) => {
          setRightsUpgradeRequest(request);
          setShowRightsUpgradeModal(false);
          const updatedProtection = await getReleaseContentProtectionStatus(release.id).catch(() => null);
          setReleaseProtection(updatedProtection);
        }}
      />
    )}

    <ConfirmDialog
      isOpen={!!confirmDialog}
      title={confirmDialog?.title ?? ""}
      message={confirmDialog?.message ?? ""}
      variant={confirmDialog?.variant ?? "default"}
      confirmLabel={confirmDialog?.confirmLabel ?? tCommon("confirm")}
      onConfirm={confirmDialog?.onConfirm ?? (() => {})}
      onCancel={() => setConfirmDialog(null)}
    />

    <ErrorDetailsDialog
      isOpen={!!errorDetails}
      title={errorDetails?.title ?? ""}
      message={errorDetails?.message ?? ""}
      onClose={() => setErrorDetails(null)}
    />
      {isOwner ? <ReleaseLive release={release} share={releaseShare} /> : null}
    </>
  );
}

// useSearchParams() bails this page out of static prerendering up to the nearest
// Suspense boundary, so the boundary lives here rather than around the whole app
// shell (#2290). The fallback is empty on purpose: the shell chrome stays inline.
export default function ReleaseDetails() {
  return (
    <Suspense fallback={null}>
      <ReleaseDetailsContent />
    </Suspense>
  );
}
