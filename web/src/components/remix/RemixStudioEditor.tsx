"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  currentKey,
  jumpTo,
  mixKey,
  recordStep,
  replaceCurrent,
  startHistory,
  type EditHistory,
} from "./remixEditHistory";
import { RemixHistoryControls } from "./RemixHistoryControls";
import { RemixSnapshotControls } from "./RemixSnapshotControls";
import {
  activeSnapshot,
  clearSnapshot,
  loadSnapshots,
  recallSnapshot,
  saveSnapshot,
  storeSnapshots,
  type SnapshotSet,
  type SnapshotSlot,
} from "./remixSnapshots";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import { useToast } from "../ui/Toast";
import { RemixPublishShare } from "./RemixPublishShare";
import {
  cancelLyria4Job,
  createLyria4Quote,
  deleteRemixDraftVersion,
  deleteRemixPartTake,
  enqueueLyria4Job,
  exportRemixDraftBlob,
  fetchLyria4JobAudio,
  generateRemixDraft,
  generateRemixParts,
  getCreditsBalance,
  getLyria4Job,
  getUsageSummary,
  getRemixDescribeReader,
  getRemixEligibility,
  getRemixProjectEligibility,
  getRemixProject,
  listLyria4Jobs,
  listRemixMashupCandidates,
  publishRemixProject,
  readRemixDescription,
  reconcileLyria4Job,
  requestGenerationCredits,
  updateLyria4JobDecision,
  updateRemixProject,
  verifyLyria4JobPreservation,
  type Lyria4AccompanimentJobView,
  type Lyria4JobDecision,
  type Lyria4PreservationVerification,
  type Lyria4QuoteResponse,
  type RemixGridOverride,
  type RemixCues,
  type RemixAutomation,
  type GenerationCreditBalance,
  type UsageLimit,
  type RemixEligibilityResponse,
  type RemixMashupCandidate,
  type RemixPartTake,
  type RemixProject,
} from "../../lib/api";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { LicenseRequestDialog } from "../licensing/LicenseRequestDialog";
import { CreditBalanceMeter } from "../credits/CreditBalanceMeter";
import { UsageLimitMeter } from "../credits/UsageLimitMeter";
import { canAffordGeneration, spendableCents } from "../../lib/credits";
import { recordProductAnalytics } from "../../lib/productAnalytics";
import { activePresetLabel, presetsForMode } from "../../lib/remixPromptPresets";
import { sectionGridSummaryLabel } from "../../lib/remixArrangement";
import {
  DEFAULT_LISTENING_VOLUME,
  listeningGain,
  listeningVolumeAfterMuteToggle,
  listeningVolumeAfterSlider,
  readListeningVolume,
  writeListeningVolume,
  type ListeningVolume,
} from "../../lib/remixListeningVolume";
import { intentFromState, stateForIntent, type RemixIntent } from "../../lib/remixIntent";
import { applicableRecipes, applyRecipe } from "../../lib/remixRecipes";
import {
  beatGridAvailable,
  defaultBeat,
  normalizeRemixBeat,
  REMIX_BEAT_KIT_LABELS,
  withBeatMuted,
  REMIX_BEAT_LANE_ID,
  sameRemixBeat,
  type RemixBeatRecipe,
} from "../../lib/remixBeat";
import type { RemixDescribeContext, RemixDescribeEdits } from "../../lib/remixDescribe";
import {
  nextPartId,
  normalizeRemixParts,
  partIdFromLaneId,
  partLaneId,
  REMIX_PART_ROLES,
  sameRemixParts,
  withoutPart,
  withPart,
  withPartBlocks,
  withPartGain,
  withPartMuted,
  type RemixPartRole,
  type RemixParts,
} from "../../lib/remixParts";
import {
  activeVibeId,
  applyVibe,
  remixFxMaster,
  remixFxStem,
  remixFxStemPro,
  sameRemixFx,
  withMasterFx,
  withRemixFxPitch,
  withStemFx,
  withStemProFx,
  type RemixFxMaster,
  type RemixFxRecipe,
  type RemixFxStem,
  type RemixFxStemPro,
  type RemixVibeId,
} from "../../lib/remixFx";
import { proModeAllowed, readProMode, writeProMode } from "../../lib/remixProMode";
import {
  structureTimeline,
  type RemixStructureEditResult,
  type RemixStructureEditState,
} from "../../lib/remixStructure";
import {
  blockActionResult,
  sectionColumnLabels,
  type LaneBeat,
  type LaneBlockAction,
  type LanePart,
  type LaneStem,
} from "./remixLaneModel";
import { RemixSessionLanes } from "./RemixSessionLanes";
import { RemixGridPanel } from "./RemixGridPanel";
import { RemixMashupPanel } from "./RemixMashupPanel";
import { RemixApprovalPanel } from "./RemixApprovalPanel";
import {
  initialMashup,
  measuredKey,
  measuredTempo,
  previewConforms,
  stemsOfSource,
  type MashupKey,
  type RemixMashup,
} from "../../lib/remixMashup";
import { RemixAutomationPanel } from "./RemixAutomationPanel";
import { RemixCuesPanel } from "./RemixCuesPanel";
import {
  INTRO_LOOP_INDEX,
  OUTRO_LOOP_INDEX,
  cueLoopLabel,
  cueLoopSpan,
  djExportReasonText,
  stemsExportReasonText,
  timelineDownbeats,
  type CueName,
  type CueSpan,
} from "../../lib/remixCues";
import { emptyAutomation, previewAutomation } from "../../lib/remixAutomation";
import {
  apiErrorCode,
  DELETE_TAKE_CONFIRM_MESSAGE,
  DELETE_TAKE_CONFIRM_TITLE,
  PARTS_TRAY_ID,
  partLaneName,
  partsGenerateErrorMessage,
  partTakeBatches,
  partTakeNumber,
  partTakesActive,
  partUseTarget,
  PART_TAKES_PER_BATCH,
  type PartBars,
  type RemixPartsModel,
} from "./RemixPartsSection";
import { RemixTransportBar } from "./RemixTransportBar";
import { HoldOriginalButton, RemixPlayView } from "./RemixPlayView";
import {
  MOOD_DRUM_TYPES,
  SURPRISE_BEAT_GAIN_DB,
  VIBE_AUDITION_MS,
  initialStudioView,
  mixPeaks,
  moodDrumGainDb,
  moodFromMaster,
  moodMaster,
  readStudioView,
  rollSurprise,
  suggestedVibe,
  surpriseHistoryAfter,
  writeStudioView,
  type MoodPoint,
  type RemixStudioView,
  type SurpriseRoll,
} from "../../lib/remixPlay";
import { RemixCreatePanel } from "./RemixCreatePanel";
import {
  structureShapeOptions,
  structureShapeResult,
  type RemixStructureShapeId,
} from "./RemixShapeSection";
import {
  DescribeRemixSection,
  EMPTY_DESCRIBE_STATE,
  RemixDescribeAssistContext,
  type DescribeRemixState,
  type RemixDescribeAssist,
} from "./RemixDescribe";
import { RemixLyria4PilotPanel, type RemixLyria4PilotModel } from "./RemixLyria4PilotPanel";
import {
  buildSelectionInputHash,
  createDecisionHistory,
  dbToLinearGain,
  LYRIA4_DEFAULT_BARS,
  popDecisionUndo,
  pushDecisionUndo,
  resolveLyria4SectionSelection,
  type Lyria4AuditionMode,
} from "../../lib/lyria4Comparison";
import { guessSectionKinds } from "../../lib/remixSectionKinds";
import {
  DELETE_VERSION_CONFIRM_MESSAGE,
  DELETE_VERSION_CONFIRM_TITLE,
  RemixDraftsPanel,
  visibleDraftVersions,
  withoutPendingDelete,
  withPendingDelete,
  type RemixCurrentDraft,
  type RemixDraftVersion,
} from "./RemixDraftsPanel";
import { useRemixTransport, type TransportSource } from "./useRemixTransport";
import { useKnownText } from "../../i18n/CatalogProvider";
import {
  AUTOSAVE_DELAY_MS,
  REMOVE_PART_CONFIRM_MESSAGE,
  RESET_ORIGINAL_CONFIRM_MESSAGE,
  RESET_ORIGINAL_CONFIRM_TITLE,
  SAVING_LATEST_CHANGES_REASON,
  describeAvailableStemAction,
  describeExportAvailability,
  describeGenerateAvailability,
  describePublishAvailability,
  describeResetAvailability,
  describeSourceRights,
  describeStemTransform,
  draftKindLabel,
  generationErrorMessage,
  groundingDescription,
  publishConfirmMessage,
  remixGenerationFailureMessage,
  remixGenerationIsActive,
  remixGenerationPlayableOutputUri,
  remixGenerationStatus,
  saveStatusLabel,
  shouldAutosave,
  stemTransformForGenerate,
  studioShortcutAction,
  transportLoopLabel,
} from "./remixStudioStatus";
import {
  type DescribedLaneSnapshot,
  type PartAudition,
  type ProjectEdits,
  type StemEdit,
  applyDescribedEdits,
  buildProjectPatch,
  describedLaneSnapshot,
  doublingReferenceStemIds,
  editBlockCount,
  editsAfterSave,
  editsAfterStructureOp,
  editsAreOriginal,
  editsPreviewBeat,
  editsTimeline,
  effectsBpm,
  initialEdits,
  lanePartsFor,
  mashupErrorText,
  originalEdits,
  partTakeIdsInUse,
  previewPartsWithAudition,
  projectMusicalSummary,
  referenceStemIds,
  stemDisplayName,
  stemPreviewStates,
  structureEditStateFor,
  undoDescribedEdits,
} from "./remixStudioEdits";
import {
  PreviewLevelMeter,
  ProModeSwitch,
  RemixGenerationAttributionBadge,
  RemixSellCta,
} from "./RemixStudioParts";

// Shared helpers moved to lib (#1879) so the lanes, recipes and drafts panel
// use them without importing the editor; re-exported for existing callers.
export { clampGainDb } from "../../lib/remixGain";
export { isFullMixStemType } from "../../lib/remixStems";
export { formatDraftCost } from "../../lib/remixFormat";

export function RemixStudioEditor({
  project: persistedProject,
  defaultView = "play",
}: {
  project: RemixProject;
  /**
   * The view before this device's choice is read (#2944); the remembered
   * choice wins once mounted. Tests render the Studio view with it.
   */
  defaultView?: RemixStudioView;
}) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  const sayOrNull = (text: string | null | undefined) => (text ? say(text) : (text ?? null));
  const { token } = useAuth();
  const { addToast } = useToast();
  const [project, setProject] = useState(persistedProject);
  const [edits, setEdits] = useState<ProjectEdits>(() =>
    initialEdits(persistedProject),
  );
  // Undo / redo (#2942): the mix edits of this session, newest last.
  const [history, setHistory] = useState<EditHistory>(() => startHistory(edits));
  const [snapshots, setSnapshots] = useState<SnapshotSet>(() => loadSnapshots(persistedProject.id));
  // Names the next history step when it isn't a plain edit (a snapshot recall).
  const [nextStepLabel, setNextStepLabel] = useState<string | null>(null);
  const [snapshotSaving, setSnapshotSaving] = useState(false);
  // Bumped whenever the edits are re-based on a project the server returned
  // (#2942): that change replaces the current step instead of adding one.
  const [serverSync, setServerSync] = useState(0);
  const [historySync, setHistorySync] = useState(0);
  const adoptServerEdits = (next: ProjectEdits | ((prev: ProjectEdits) => ProjectEdits)) => {
    setEdits(next);
    setServerSync((count) => count + 1);
  };
  // Always the latest history for key handlers fired before the next commit.
  const historyRef = useRef(history);
  useEffect(() => {
    historyRef.current = history;
  }, [history]);
  const [soloState, setSoloStemId] = useState<string | null>(null);
  const [addingStemId, setAddingStemId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [publishing, setPublishing] = useState(false);
  // Generation-credit balance (#1422). The remix debit runs in a worker, so no
  // synchronous 402 reaches the studio — we surface the balance proactively and
  // gate Generate when it can't fund even one 30s block.
  const [credits, setCredits] = useState<GenerationCreditBalance | null>(null);
  // The remix-draft fair-use window (#1422), read with the balance from the
  // unified usage summary. Null until known; the meter simply stays hidden.
  const [draftLimit, setDraftLimit] = useState<UsageLimit | null>(null);
  const [creditRequestState, setCreditRequestState] = useState<
    "idle" | "sending" | "sent"
  >("idle");
  const [exporting, setExporting] = useState(false);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  // #3133: the locked export button opens the "ask the artist" form.
  const [askReleaseOpen, setAskReleaseOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  // Delete a previous version (#1910): the one awaiting confirmation, and
  // the ones hidden optimistically — in flight or deleted.
  const [confirmDeleteJobId, setConfirmDeleteJobId] = useState<string | null>(
    null,
  );
  const [pendingDeletes, setPendingDeletes] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // Listening volume (#1910): this device only, never saved to the remix.
  // Read after mount so the server and first client render agree.
  const [listeningVolume, setListeningVolume] = useState<ListeningVolume>(
    DEFAULT_LISTENING_VOLUME,
  );
  // Pro mode (#1903): this device's view preference, off by default; it
  // never changes the recipe. Offered only when the server allows it.
  const [proMode, setProMode] = useState(false);
  // Play / Studio view (#2944): a device preference; Play until hydrated.
  const [studioView, setStudioView] = useState<RemixStudioView>(defaultView);
  // A vibe card being auditioned (#2944): heard, never saved.
  const [auditionVibeId, setAuditionVibeId] = useState<RemixVibeId | null>(null);
  // "Describe it" model reader (#3148): on only when the server says so.
  // Until then, and on any failure, words are read on the device and never sent.
  const [describeAssist, setDescribeAssist] = useState<RemixDescribeAssist | null>(null);
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getRemixDescribeReader(token)
      .then((answer) => {
        if (cancelled || answer?.reader !== "assisted") return;
        setDescribeAssist({ read: (text) => readRemixDescription(token, text) });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      // A new sign-in asks again: never keep saying "sent" on an old answer.
      setDescribeAssist(null);
    };
  }, [token]);
  // Hold to hear the original (#2947).
  const [holdingOriginal, setHoldingOriginal] = useState(false);
  // Surprise me rolls (#2946), newest first; this visit only.
  const [surpriseHistory, setSurpriseHistory] = useState<SurpriseRoll[]>([]);
  // What each roll produced, so going back to a roll restores its shape and
  // beat too, not only its vibe.
  const rollSnapshotsRef = useRef(
    new WeakMap<SurpriseRoll, Pick<ProjectEdits, "effects" | "structure" | "stems" | "beat">>(),
  );
  const [describeState, setDescribeState] =
    useState<DescribeRemixState>(EMPTY_DESCRIBE_STATE);
  // The suggested first vibe is offered once: never again after any effect
  // was set (a later "No effects", Undo or Reset stays as chosen).
  const [suggestionSpent, setSuggestionSpent] = useState(false);
  // Grid correction (#2539): applied straight away, outside autosave.
  const [mashupSaving, setMashupSaving] = useState(false);
  const [secondaryRights, setSecondaryRights] = useState<{
    trackId: string;
    allowedActions: RemixEligibilityResponse["allowedActions"];
  } | null>(null);
  // Measured tempo/key of a just-picked B, until its stems are in the session.
  const [secondaryHint, setSecondaryHint] = useState<{
    trackId: string;
    bpm: number | null;
    key: MashupKey | null;
  } | null>(null);
  const [mashupError, setMashupError] = useState<string | null>(null);
  const [gridSaving, setGridSaving] = useState(false);
  const [gridError, setGridError] = useState<string | null>(null);
  // Cue and loop points (#2540, Pro).
  const [cuesSaving, setCuesSaving] = useState(false);
  const [cuesError, setCuesError] = useState<string | null>(null);
  // Automation lanes (#2541, Pro): the lanes being edited (null = the
  // saved ones), saved with their own PATCH.
  const [automationDraft, setAutomationDraft] = useState<RemixAutomation | null>(null);
  // "Also render stems" (#2550): starts as the last render asked for.
  const [renderStems, setRenderStems] = useState(
    () => project.generationMetadata?.renderStems === true,
  );
  const [automationSaving, setAutomationSaving] = useState(false);
  const [automationError, setAutomationError] = useState<string | null>(null);
  useEffect(() => {
    // Hydrate from localStorage after mount (SSR renders the default).
    setListeningVolume(readListeningVolume());
    const pro = readProMode();
    setProMode(pro);
    setStudioView(initialStudioView({ stored: readStudioView(), proMode: pro }));
  }, []);
  const changeStudioView = (view: RemixStudioView) => {
    setStudioView(view);
    writeStudioView(view);
  };
  const toggleProMode = () =>
    setProMode((on) => {
      writeProMode(!on);
      return !on;
    });
  const updateListeningVolume = (
    change: (volume: ListeningVolume) => ListeningVolume,
  ) => {
    setListeningVolume((prev) => {
      const next = change(prev);
      writeListeningVolume(next);
      return next;
    });
  };
  // #2682: bumped when an artist's approval changes what this draft may do.
  const [eligibilityRefresh, setEligibilityRefresh] = useState(0);
  const [eligibility, setEligibility] =
    useState<RemixEligibilityResponse | null>(null);
  // Autosave failure (#1879): the edits that failed to save. Autosave stays
  // blocked while the edits are unchanged; the next edit or Retry clears it.
  const [failedSaveEdits, setFailedSaveEdits] = useState<ProjectEdits | null>(
    null,
  );
  // "Add a part" (#1901): the Add AI side can show while the saved mode is
  // still the free mix (parts render with the arrangement), plus the form,
  // the request state and the tray's target lane. View state, never saved.
  const [createAiSide, setCreateAiSide] = useState(false);
  const [partsRole, setPartsRole] = useState<RemixPartRole>(REMIX_PART_ROLES[0]);
  const [partsBars, setPartsBars] = useState<PartBars>(4);
  const [partsStyle, setPartsStyle] = useState("");
  const [partsGenerating, setPartsGenerating] = useState(false);
  const [partsError, setPartsError] = useState<string | null>(null);
  const [partsUnavailable, setPartsUnavailable] = useState<string | null>(null);
  const [partsTargetId, setPartsTargetId] = useState<string | null>(null);
  const [focusTrayRequest, setFocusTrayRequest] = useState(0);
  // Audition (#1901): transient, never saved.
  const [audition, setAudition] = useState<PartAudition | null>(null);
  const [auditionLoadingTakeId, setAuditionLoadingTakeId] = useState<
    string | null
  >(null);
  const [confirmRemovePartId, setConfirmRemovePartId] = useState<string | null>(
    null,
  );
  const [confirmDeleteTakeId, setConfirmDeleteTakeId] = useState<string | null>(
    null,
  );
  // Lyria 4 private pilot (#2980): compare & keep/discard state without recharge.
  const [lyria4Jobs, setLyria4Jobs] = useState<Lyria4AccompanimentJobView[]>([]);
  const [lyria4SelectedJobId, setLyria4SelectedJobId] = useState<string | null>(
    null,
  );
  const [lyria4SectionIndex, setLyria4SectionIndex] = useState(0);
  const [lyria4Bars, setLyria4Bars] = useState(LYRIA4_DEFAULT_BARS);
  const [lyria4Role, setLyria4Role] = useState("percussion");
  const [lyria4Prompt, setLyria4Prompt] = useState(
    "Tight brushed acoustic percussion following the piano groove",
  );
  const [lyria4Quote, setLyria4Quote] = useState<Lyria4QuoteResponse | null>(
    null,
  );
  const [lyria4Quoting, setLyria4Quoting] = useState(false);
  const [lyria4Submitting, setLyria4Submitting] = useState(false);
  const [lyria4AuditionMode, setLyria4AuditionMode] =
    useState<Lyria4AuditionMode>("untouched_a");
  const [lyria4AuditionPlaying, setLyria4AuditionPlaying] = useState(false);
  const [lyria4LevelMatchEnabled, setLyria4LevelMatchEnabled] = useState(true);
  const [lyria4LevelMatchGainDb, setLyria4LevelMatchGainDb] = useState<
    number | null
  >(0);
  const [lyria4DecisionHistory, setLyria4DecisionHistory] = useState(() =>
    createDecisionHistory(),
  );
  const [lyria4Preservation, setLyria4Preservation] =
    useState<Lyria4PreservationVerification | null>(null);
  const [lyria4Verifying, setLyria4Verifying] = useState(false);
  const [lyria4Busy, setLyria4Busy] = useState(false);
  const [lyria4Error, setLyria4Error] = useState<{
    code?: string | null;
    message: string;
  } | null>(null);
  const lyria4AudioRef = useRef<{
    ctx: AudioContext | null;
    source: AudioBufferSourceNode | null;
    gain: GainNode | null;
    bufferCache: Record<string, AudioBuffer>;
  }>({ ctx: null, source: null, gain: null, bufferCache: {} });

  // Funnel (#1143): one open event per mounted project. Compact payload —
  // ids, counts, and mode only.
  const openedRef = useRef(false);
  useEffect(() => {
    if (!token || openedRef.current) return;
    openedRef.current = true;
    void recordProductAnalytics(token, "remix.studio_opened", {
      source: "remix_studio",
      subjectType: "remix_project",
      subjectId: persistedProject.id,
      payload: {
        projectId: persistedProject.id,
        sourceTrackId: persistedProject.sourceTrackId,
        stemCount: persistedProject.stems.length,
        mode: persistedProject.mode,
      },
    });
  }, [token, persistedProject]);

  const patch = buildProjectPatch(project, edits);
  const dirty = Object.keys(patch).length > 0;
  const availableStems =
    project.status === "draft" ? project.availableStems ?? [] : [];
  const sectionGrid =
    project.sectionGrid && project.sectionGrid.sections.length >= 2
      ? project.sectionGrid
      : null;
  const rights = describeSourceRights(project.source);
  const proAllowed = proModeAllowed(project);
  // Mashups (#2560): track B, its stems, and how the preview conforms them.
  const secondarySource = project.secondarySource ?? null;
  const mashupPreview = previewConforms(project);
  const secondaryStemIds = new Set(
    secondarySource
      ? stemsOfSource(project.stems, secondarySource.trackId, project.sourceTrackId).map(
          (stem) => stem.stemId,
        )
      : [],
  );
  const sessionStemName = (stem: { stemId: string; type: string; title: string | null }) =>
    secondaryStemIds.has(stem.stemId)
      ? `${stemDisplayName(stem)} · B`
      : stemDisplayName(stem);
  // A's tempo and key: B's stems never vote (#2560).
  const leadStems = stemsOfSource(project.stems, project.sourceTrackId, project.sourceTrackId);
  const musicalSummary = projectMusicalSummary({ ...project, stems: leadStems });
  const musicalSummaryLabel = [
    musicalSummary.bpm !== null ? `${musicalSummary.bpm} BPM` : null,
    say(musicalSummary.key),
  ]
    .filter(Boolean)
    .join(" · ");
  const referenceIds = referenceStemIds(project.stems);
  const referenceStemId =
    project.stems.find((stem) => referenceIds.has(stem.stemId))?.stemId ?? null;
  // A muted full-mix stem is a reference, not a channel: hide it from the
  // mixer and grid. Unmuted (legacy) it stays visible and editable, with a
  // warning once separated stems are audible alongside it (doubled mix).
  const isHiddenReference = (stemId: string) =>
    referenceIds.has(stemId) && (edits.stems[stemId]?.muted ?? false);
  const channelStems = project.stems.filter(
    (stem) => !isHiddenReference(stem.stemId),
  );
  const doublingIds = doublingReferenceStemIds(project.stems, edits);
  const doublingReferenceStems = project.stems.filter((stem) =>
    doublingIds.has(stem.stemId),
  );
  const titleBlank = edits.title.trim() === "";
  const generationStatus = remixGenerationStatus(project.generationMetadata);
  const generationActive = remixGenerationIsActive(project.generationMetadata);
  const generationFailure = remixGenerationFailureMessage(
    project.generationMetadata,
  );
  const draftOutputUri = remixGenerationPlayableOutputUri(
    project.generationMetadata,
  );
  const canAffordDraft = credits
    ? canAffordGeneration(spendableCents(credits), credits.priceCentsPer30s)
    : true;

  const handleRequestCredits = async () => {
    if (!token || creditRequestState !== "idle") return;
    setCreditRequestState("sending");
    try {
      await requestGenerationCredits(token);
      setCreditRequestState("sent");
      addToast({
        type: "success",
        title: t("editor.operatorNotified"),
        message: t("editor.creditsSoon"),
      });
    } catch {
      setCreditRequestState("idle");
      addToast({
        type: "error",
        title: t("editor.requestFailed"),
        message: t("editor.requestFailedBody"),
      });
    }
  };

  const published = project.status === "published";

  // Structure (#1899): the local timeline plays unsaved edits immediately;
  // loops, the lanes and the gate spans all index timeline blocks.
  const timeline = editsTimeline(project, edits);
  const structureState = sectionGrid
    ? structureEditStateFor(sectionGrid, edits)
    : null;
  const blockCount = sectionGrid ? (structureState?.blocks.length ?? 0) : 0;
  // Beat (#1902): rendered over the local timeline; needs a bar grid.
  const beatAvailable = !!sectionGrid && beatGridAvailable(sectionGrid);
  const previewBeat = beatAvailable
    ? editsPreviewBeat(project, edits)
    : null;
  // AI parts (#1901): the edited lanes play in the preview, plus the take
  // being auditioned.
  const previewParts = previewPartsWithAudition(project, edits, audition);
  // A beat or part solo ends with its lane (removed, or no longer playable).
  const soloPartId = partIdFromLaneId(soloState);
  const soloStemId =
    (soloState === REMIX_BEAT_LANE_ID && !previewBeat) ||
    (soloPartId !== null &&
      !(previewParts?.parts ?? []).some((part) => part.partId === soloPartId))
      ? null
      : soloState;
  // The takes tray's waveforms: the newest ready takes of its instrument.
  const trayWaveformTakeIds = partTakeBatches(project.partTakes ?? [], partsRole)
    .flatMap((batch) => batch.takes.map((entry) => entry.take))
    .filter((take) => take.status === "completed")
    .slice(0, 3 * PART_TAKES_PER_BATCH)
    .map((take) => take.id);

  // Studio transport (#1879): one owner for the arrangement preview, the
  // original full mix, and drafts — play/stop, seek, loop, source switch.
  // Versions being deleted (#1910) are already gone for the transport too.
  const previousDrafts = visibleDraftVersions(
    project.generationMetadata?.previousDrafts ?? [],
    pendingDeletes,
  );
  const previousDraftIds = previousDrafts.map((entry) => entry.jobId);
  // The timeline's bars (#2540 cues, #2541 automation): the beat maker's bars
  // on the local timeline, so unsaved song-shape edits move them too.
  const cueSegments = sectionGrid
    ? (timeline?.segments ?? structureTimeline(sectionGrid, null).segments)
    : [];
  const cueDownbeats =
    sectionGrid?.kind === "bars" ? timelineDownbeats(sectionGrid, cueSegments) : [];
  const cueBarSec = sectionGrid?.bpm ? 240 / sectionGrid.bpm : 0;
  const cueEndSec = cueSegments.length > 0 ? cueSegments[cueSegments.length - 1].outEndSec : 0;
  // The saved intro/outro cues name the sections they cover (#2941).
  const savedCues = project.cues ?? null;
  const laneCueSpans =
    savedCues && cueDownbeats.length > 0
      ? {
          intro: savedCues.intro
            ? cueLoopSpan(cueDownbeats, cueBarSec, cueEndSec, savedCues.intro)
            : null,
          outro: savedCues.outro
            ? cueLoopSpan(cueDownbeats, cueBarSec, cueEndSec, savedCues.outro)
            : null,
        }
      : null;
  // Automation (#2541): the preview plays the lanes being edited.
  const previewLanes = proAllowed
    ? previewAutomation(automationDraft ?? project.automation ?? null, cueDownbeats)
    : null;
  const transport = useRemixTransport({
    token,
    projectId: project.id,
    stemIds: project.stems.map((stem) => stem.stemId),
    previewStems: stemPreviewStates(project, edits),
    soloStemId,
    referenceStemId,
    currentDraftJobId: draftOutputUri ? project.generationJobId : null,
    timelineSec: project.sectionGrid?.durationSeconds ?? null,
    // A vibe card audition (#2944) plays over the saved effects.
    effects: auditionVibeId
      ? applyVibe(auditionVibeId, edits.effects, project.stems)
      : edits.effects,
    // Tempo/key (#1898) stretches only what the arrangement can make heard.
    stretchStemIds: channelStems.map((stem) => stem.stemId),
    bpm: effectsBpm(project.sectionGrid),
    timeline,
    beat: previewBeat,
    parts: previewParts?.parts ?? null,
    partTimeline: previewParts?.partTimeline ?? null,
    waveformTakeIds: trayWaveformTakeIds,
    outputGain: listeningGain(listeningVolume),
    automation: previewLanes,
    // Mashups (#2560): B's stems play conformed to A's time, as rendered.
    conforms: mashupPreview.conforms,
    onError: (kind) => {
      addToast(
        kind === "preview"
          ? {
              type: "error",
              title: t("editor.previewUnavailable"),
              message: t("editor.previewUnavailableBody"),
            }
          : {
              type: "error",
              title: t("editor.draftUnavailable"),
              message: t("editor.draftUnavailableBody"),
            },
      );
    },
  });
  const {
    stop: stopTransport,
    setSource: setTransportSource,
    setLoop: setTransportLoop,
  } = transport;
  const transportSource = transport.source;
  const transportLoop = transport.loop;

  // Vibe audition (#2944): a few seconds of a vibe over the remix. Playback
  // starts only from a keyboard focus (a user gesture); a hover while
  // stopped stays quiet. An audition that started playback stops it again.
  const auditionStartedPlaybackRef = useRef(false);
  const playStateRef = useRef({
    status: transport.status,
    play: transport.play,
    stop: transport.stop,
  });
  useEffect(() => {
    playStateRef.current = {
      status: transport.status,
      play: transport.play,
      stop: transport.stop,
    };
  });
  const endVibeAudition = () => {
    setAuditionVibeId(null);
    if (auditionStartedPlaybackRef.current) {
      auditionStartedPlaybackRef.current = false;
      playStateRef.current.stop();
    }
  };
  const handleAuditionVibe = (vibeId: RemixVibeId | null, canStart: boolean) => {
    if (vibeId === null) {
      endVibeAudition();
      return;
    }
    if (published) return;
    const idle = playStateRef.current.status === "idle";
    if (idle && !canStart) return;
    setAuditionVibeId(vibeId);
    if (idle) {
      auditionStartedPlaybackRef.current = true;
      void playStateRef.current.play();
    }
  };
  useEffect(() => {
    if (!auditionVibeId) return;
    const timer = window.setTimeout(() => {
      setAuditionVibeId(null);
      if (auditionStartedPlaybackRef.current) {
        auditionStartedPlaybackRef.current = false;
        playStateRef.current.stop();
      }
    }, VIBE_AUDITION_MS);
    return () => window.clearTimeout(timer);
  }, [auditionVibeId]);

  // Hold to hear the original (#2947): the untouched full mix at the same
  // position while held, then back to what was playing. Never saved.
  const holdOriginalAvailable = referenceStemId !== null;
  const holdReturnRef = useRef<
    { kind: "arrangement" } | { kind: "draft"; jobId: string | null } | null
  >(null);
  const holdingOriginalRef = useRef(false);
  const handleHoldOriginal = (holding: boolean) => {
    auditionStartedPlaybackRef.current = false;
    if (holding) {
      if (!holdOriginalAvailable || holdingOriginalRef.current) return;
      const current = transport.source;
      if (current.kind === "original") return;
      holdReturnRef.current = current;
      holdingOriginalRef.current = true;
      setHoldingOriginal(true);
      transport.setSource({ kind: "original" });
      return;
    }
    if (!holdingOriginalRef.current) return;
    holdingOriginalRef.current = false;
    setHoldingOriginal(false);
    transport.setSource(holdReturnRef.current ?? { kind: "arrangement" });
    holdReturnRef.current = null;
  };

  // A source that no longer exists (a draft replaced by a new generation, a
  // reference stem gone) falls back to the arrangement.
  const transportSourceUnavailable =
    transportSource.kind === "draft"
      ? transportSource.jobId === null
        ? !draftOutputUri
        : !previousDraftIds.includes(transportSource.jobId)
      : transportSource.kind === "original" && referenceStemId === null;
  useEffect(() => {
    if (!transportSourceUnavailable) return;
    stopTransport();
    setTransportSource({ kind: "arrangement" });
  }, [setTransportSource, stopTransport, transportSourceUnavailable]);

  // A loop on a block the timeline no longer has is dropped. Cue loops
  // (#2540, negative indices) are dropped by the transport when the
  // timeline changes.
  const transportLoopStale =
    transportLoop !== null &&
    transportLoop.sectionIndex >= 0 &&
    !(sectionGrid && timeline?.segments[transportLoop.sectionIndex]);
  useEffect(() => {
    if (transportLoopStale) setTransportLoop(null);
  }, [setTransportLoop, transportLoopStale]);

  // Loops are by block (#1899), over the block's timeline span.
  const loopSection = (index: number | null) => {
    const segment =
      index === null || !sectionGrid ? null : timeline?.segments[index];
    if (index === null || !segment) {
      transport.setLoop(null);
      return;
    }
    transport.setLoop({
      sectionIndex: index,
      startSec: segment.outStartSec,
      endSec: segment.outEndSec,
    });
  };

  const draftTransportState = (
    jobId: string | null,
  ): "idle" | "loading" | "playing" =>
    transportSource.kind === "draft" && transportSource.jobId === jobId
      ? transport.status
      : "idle";

  // Read by the generation poll, which must not re-subscribe per render.
  const currentDraftAudibleRef = useRef(false);
  const currentDraftAudible = draftTransportState(null) !== "idle";
  useEffect(() => {
    currentDraftAudibleRef.current = currentDraftAudible;
  }, [currentDraftAudible]);

  // "Play AI draft" / version buttons (#1320): the same transport, on that
  // draft; pressing the one that is playing stops it.
  const handleDraftPlayback = (jobId: string | null) => {
    if (draftTransportState(jobId) !== "idle") {
      transport.stop();
      return;
    }
    const next: TransportSource = { kind: "draft", jobId };
    if (transport.status === "idle") {
      transport.setSource(next);
      void transport.play();
    } else {
      // Already playing another source: switching restarts on the draft.
      transport.setSource(next);
    }
  };

  const laneStems: LaneStem[] = channelStems.map((stem) => {
    const edit = edits.stems[stem.stemId];
    return {
      stemId: stem.stemId,
      name: sessionStemName(stem),
      type: stem.type,
      muted: edit?.muted ?? stem.muted,
      soloed: soloStemId === stem.stemId,
      soloedOut: soloStemId !== null && soloStemId !== stem.stemId,
      gainDb: edit?.gainDb ?? stem.gainDb,
      sections: edit?.sections ?? null,
      peaks: transport.peaks[stem.stemId] ?? null,
      fx: remixFxStem(edits.effects, stem.stemId),
      pro: remixFxStemPro(edits.effects, stem.stemId),
    };
  });

  // Undo / redo (#2942): every mix edit becomes a named step. Recorded while
  // rendering (state follows state), so no edit path needs to know about it.
  const liveMixKey = useMemo(() => mixKey(edits), [edits]);
  if (liveMixKey !== currentKey(history) || serverSync !== historySync) {
    if (serverSync !== historySync) {
      setHistorySync(serverSync);
      setHistory(replaceCurrent(history, edits));
      if (nextStepLabel !== null) setNextStepLabel(null);
    } else {
      const stemNames = Object.fromEntries(laneStems.map((stem) => [stem.stemId, stem.name]));
      setHistory(recordStep(history, edits, stemNames, nextStepLabel));
      if (nextStepLabel !== null) setNextStepLabel(null);
    }
  }
  const applyHistoryStep = (target: (current: EditHistory) => number) => {
    if (published) return;
    const base = historyRef.current;
    const next = jumpTo(base, target(base));
    if (next === base) return;
    const { mix } = next.steps[next.index];
    historyRef.current = next;
    stopAudition();
    setHistory(next);
    setEdits((prev) => ({ ...prev, ...mix }));
  };

  // Snapshots A to D (#2943): kept on this device for this project.
  const snapshotStemIds = laneStems.map((stem) => stem.stemId);
  const currentSnapshot = activeSnapshot(snapshots, edits);
  const updateSnapshots = (change: (set: SnapshotSet) => SnapshotSet) => {
    setSnapshots((prev) => {
      const next = change(prev);
      storeSnapshots(project.id, next);
      return next;
    });
  };
  const saveSnapshotSlot = (slot: SnapshotSlot) => {
    updateSnapshots((set) => saveSnapshot(set, slot, edits, new Date().toISOString()));
    setSnapshotSaving(false);
  };
  const recallSnapshotSlot = (slot: SnapshotSlot): boolean => {
    if (published) return false;
    // With "Save" armed, keys 1 to 4 save like a tap does.
    if (snapshotSaving) {
      saveSnapshotSlot(slot);
      return true;
    }
    const snapshot = snapshots[slot];
    if (!snapshot) return false;
    const mix = recallSnapshot(edits, snapshot, {
      stemIds: snapshotStemIds,
      sectionCount: project.sectionGrid?.sections.length ?? 0,
      takeIds: new Set((project.partTakes ?? []).map((take) => take.id)),
    });
    // Already this mix: nothing to record, so no label is left waiting.
    if (mixKey(mix) === liveMixKey) return true;
    stopAudition();
    setNextStepLabel(t("editor.snapshotStep", { slot }));
    setEdits((prev) => ({ ...prev, ...mix }));
    return true;
  };

  // Effects (#1897): every edit is normalized and autosaved like any other.
  const updateEffects = (
    change: (effects: RemixFxRecipe | null) => RemixFxRecipe | null,
  ) => {
    setEdits((prev) => {
      const effects = change(prev.effects);
      return sameRemixFx(effects, prev.effects)
        ? prev
        : { ...prev, effects };
    });
  };
  const handleMasterFxChange = (key: keyof RemixFxMaster, value: number) =>
    updateEffects((effects) => withMasterFx(effects, key, value));
  const handleStemFxChange = (
    stemId: string,
    key: keyof RemixFxStem,
    value: number,
  ) => updateEffects((effects) => withStemFx(effects, stemId, key, value));
  // Pro EQ / pan (#1903): autosaved through the same effects PATCH.
  const handleStemProChange = (
    stemId: string,
    key: keyof RemixFxStemPro,
    value: number,
  ) => updateEffects((effects) => withStemProFx(effects, stemId, key, value));
  const handleApplyVibe = (vibeId: RemixVibeId) =>
    updateEffects((effects) => applyVibe(vibeId, effects, project.stems));
  // Keep original pitch / Key (#1898): autosaved like the other controls.
  const handlePitchChange = (pitch: { keepPitch?: boolean; semitones?: number }) =>
    updateEffects((effects) => withRemixFxPitch(effects, pitch));

  // Structure edits (#1899) run through the shared ops so the masks move
  // with their blocks; a refused op changes nothing.
  const updateStructure = (
    run: (state: RemixStructureEditState) => RemixStructureEditResult | null,
  ) => {
    if (!sectionGrid || published) return;
    setEdits((prev) => editsAfterStructureOp(prev, sectionGrid, run));
  };

  // Beat (#1902): every edit is normalized against the block count and
  // autosaved like any other — mute included (the render skips a muted
  // beat); solo is preview-only, like the stems'.
  const handleBeatChange = (next: RemixBeatRecipe | null) => {
    if (published) return;
    setEdits((prev) => {
      const count = editBlockCount(
        sectionGrid?.sections.length ?? 0,
        prev.structure,
      );
      const beat = normalizeRemixBeat(next, count > 0 ? count : null);
      return sameRemixBeat(beat, prev.beat) ? prev : { ...prev, beat };
    });
  };
  const updateBeat = (change: (beat: RemixBeatRecipe) => RemixBeatRecipe) => {
    if (published) return;
    setEdits((prev) => (prev.beat ? { ...prev, beat: change(prev.beat) } : prev));
  };
  const laneBeat: LaneBeat | null = previewBeat
    ? {
        kitLabel: REMIX_BEAT_KIT_LABELS[previewBeat.recipe.kit],
        muted: previewBeat.recipe.muted === true,
        soloed: soloStemId === REMIX_BEAT_LANE_ID,
        soloedOut: soloStemId !== null && soloStemId !== REMIX_BEAT_LANE_ID,
        gainDb: previewBeat.recipe.gainDb,
        blocks: previewBeat.recipe.blocks,
        peaks: transport.beatPeaks,
        durationSec:
          previewBeat.segments[previewBeat.segments.length - 1]?.outEndSec ??
          null,
      }
    : null;
  // AI parts (#1901): every lane edit is normalized against the block count
  // and autosaved like the beat — mute included; solo is preview-only.
  const updateParts = (change: (parts: RemixParts | null) => RemixParts | null) => {
    if (published) return;
    setEdits((prev) => {
      const count = editBlockCount(
        sectionGrid?.sections.length ?? 0,
        prev.structure,
      );
      const parts = normalizeRemixParts(change(prev.parts ?? null), count > 0 ? count : null);
      return sameRemixParts(parts, prev.parts ?? null) ? prev : { ...prev, parts };
    });
  };
  function togglePartMute(partId: string) {
    updateParts((parts) => {
      const part = parts?.parts.find((entry) => entry.id === partId);
      return part ? withPartMuted(parts, partId, part.muted !== true) : parts;
    });
  }
  const laneParts: LanePart[] = lanePartsFor(project, edits, {
    soloStemId,
    peaks: transport.partTakePeaks,
  });
  const partTakes = project.partTakes ?? [];
  const takesActive = partTakesActive(partTakes);
  const settledTakeCount = partTakes.filter(
    (take) => take.status === "completed" || take.status === "failed",
  ).length;

  const handleGenerateParts = async () => {
    if (!token || partsGenerating || published) return;
    setPartsGenerating(true);
    setPartsError(null);
    try {
      const style = partsStyle.trim();
      const result = await generateRemixParts(token, project.id, {
        role: partsRole,
        bars: partsBars,
        style: style || null,
        takes: PART_TAKES_PER_BATCH,
      });
      // The pending takes show at once; polling picks up their progress.
      setProject((prev) => ({
        ...prev,
        partTakes: [
          ...result.takes,
          ...(prev.partTakes ?? []).filter(
            (take) => !result.takes.some((fresh) => fresh.id === take.id),
          ),
        ],
      }));
    } catch (error) {
      const mapped = partsGenerateErrorMessage(error);
      setPartsError(mapped.message);
      if (mapped.sticky) setPartsUnavailable(mapped.message);
    } finally {
      setPartsGenerating(false);
    }
  };

  // Audition (#1901): pre-decode the take, then play the arrangement with it
  // from the current position; pressing it again goes back in one click.
  const auditionRequestRef = useRef(0);
  const auditionPlayPendingRef = useRef(false);
  const handleAudition = async (take: RemixPartTake) => {
    const role = REMIX_PART_ROLES.find((entry) => entry === take.role);
    if (!role) return;
    if (audition?.takeId === take.id) {
      auditionRequestRef.current += 1;
      setAudition(null);
      return;
    }
    const request = ++auditionRequestRef.current;
    setAuditionLoadingTakeId(take.id);
    const ok = await transport.preloadPartTake(take.id);
    if (request !== auditionRequestRef.current) return;
    setAuditionLoadingTakeId(null);
    if (!ok) {
      addToast({
        type: "error",
        title: t("editor.takeFailed"),
        message: t("editor.takeFailedBody"),
      });
      return;
    }
    const target = partUseTarget(take, edits.parts?.parts ?? [], partsTargetId);
    const number = partTakeNumber(partTakes, take.id);
    setAudition({
      takeId: take.id,
      role,
      bars: take.bars,
      replacesPartId:
        target.kind === "replace" || target.kind === "current" ? target.part.id : null,
      label: t("editor.auditioning", { isNumber: (number !== null) ? "yes" : "no", number: number ?? 0, partLaneName: say(partLaneName(role)) }),
    });
    // A solo would hide the take; the arrangement is what it plays over.
    setSoloStemId(null);
    if (transport.source.kind !== "arrangement") {
      transport.setSource({ kind: "arrangement" });
    }
    auditionPlayPendingRef.current = true;
  };
  const stopAudition = () => {
    auditionRequestRef.current += 1;
    setAuditionLoadingTakeId(null);
    setAudition(null);
  };
  // Start playing once the audition is part of the preview's input.
  const transportStatus = transport.status;
  const playTransport = transport.play;
  useEffect(() => {
    if (!audition || !auditionPlayPendingRef.current) return;
    auditionPlayPendingRef.current = false;
    if (transportStatus === "idle") void playTransport();
  }, [audition, playTransport, transportStatus]);
  // Stopping ends the audition (it never outlives the playback it began).
  const auditionHeardRef = useRef(false);
  useEffect(() => {
    if (!audition) {
      auditionHeardRef.current = false;
      return;
    }
    if (transportStatus !== "idle") {
      auditionHeardRef.current = true;
      return;
    }
    if (auditionHeardRef.current && !auditionPlayPendingRef.current) {
      auditionHeardRef.current = false;
      setAudition(null);
    }
  }, [audition, transportStatus]);

  const handleUseTake = (take: RemixPartTake) => {
    const role = REMIX_PART_ROLES.find((entry) => entry === take.role);
    if (!role || published || take.status !== "completed") return;
    const target = partUseTarget(take, edits.parts?.parts ?? [], partsTargetId);
    if (target.kind === "full" || target.kind === "current") return;
    stopAudition();
    const number = partTakeNumber(partTakes, take.id);
    const takeName = number !== null ? t("editor.takeN", { number }) : t("editor.thisTake");
    if (target.kind === "replace") {
      updateParts((parts) => withPart(parts, { ...target.part, takeId: take.id }));
      addToast({
        type: "success",
        title: t("editor.takeSwapped"),
        message: t("editor.takeSwappedBody", { partLaneName: say(partLaneName(role)), takeName }),
      });
      return;
    }
    updateParts((parts) =>
      withPart(parts, { id: nextPartId(parts, role), role, takeId: take.id }),
    );
    addToast({
      type: "success",
      title: t("editor.partAdded", { partLaneName: say(partLaneName(role)) }),
      message: t("editor.partAddedBody"),
    });
  };

  const handleRemovePart = (partId: string) => {
    setConfirmRemovePartId(null);
    if (published) return;
    if (audition?.replacesPartId === partId) stopAudition();
    updateParts((parts) => withoutPart(parts, partId));
    if (partsTargetId === partId) setPartsTargetId(null);
    if (soloState === partLaneId(partId)) setSoloStemId(null);
  };

  // "Try other takes" on a lane: the tray for its instrument, aimed at it.
  const handleTryOtherTakes = (partId: string) => {
    const part = edits.parts?.parts.find((entry) => entry.id === partId);
    if (!part) return;
    setPartsRole(part.role);
    setPartsTargetId(partId);
    setPartsError(null);
    setCreateAiSide(true);
    setFocusTrayRequest((count) => count + 1);
  };
  useEffect(() => {
    if (focusTrayRequest === 0) return;
    const tray = document.getElementById(PARTS_TRAY_ID);
    tray?.scrollIntoView({ block: "nearest" });
    tray?.focus({ preventScroll: true });
  }, [focusTrayRequest]);

  const handleDeleteTake = async (takeId: string) => {
    setConfirmDeleteTakeId(null);
    if (!token || published) return;
    if (audition?.takeId === takeId) stopAudition();
    try {
      const updated = await deleteRemixPartTake(token, project.id, takeId);
      setProject((prev) => ({
        ...updated,
        availableStems: updated.availableStems ?? prev.availableStems,
      }));
    } catch (error) {
      const { code } = apiErrorCode(error);
      addToast({
        type: "error",
        title: t("editor.takeDeleteFailed"),
        message:
          code === "take_in_use"
            ? t("editor.takeInUse")
            : code === "take_processing"
              ? t("editor.stillMaking")
              : t("editor.tryAgain"),
      });
    }
  };

  const partsModel: RemixPartsModel = {
    role: partsRole,
    bars: partsBars,
    style: partsStyle,
    onRoleChange: (role) => {
      setPartsRole(role);
      setPartsError(null);
      // Another instrument's tray is not about the lane any more.
      const target = edits.parts?.parts.find((part) => part.id === partsTargetId);
      if (target && target.role !== role) setPartsTargetId(null);
    },
    onBarsChange: (bars) => {
      setPartsBars(bars);
      setPartsError(null);
    },
    onStyleChange: (style) => {
      setPartsStyle(style);
      setPartsError(null);
    },
    bpm: sectionGrid && beatGridAvailable(sectionGrid) ? sectionGrid.bpm ?? null : null,
    credits: credits
      ? {
          // The Artist Pro allowance is spendable too (#2408).
          balanceCents: spendableCents(credits),
          priceCentsPer30s: credits.priceCentsPer30s,
        }
      : null,
    creditRequest: creditRequestState,
    onRequestCredits: () => void handleRequestCredits(),
    unavailableReason: partsUnavailable,
    generating: partsGenerating,
    error: partsError,
    onGenerate: () => void handleGenerateParts(),
    takes: partTakes,
    parts: edits.parts?.parts ?? [],
    inUseTakeIds: partTakeIdsInUse(project, edits),
    targetPartId: partsTargetId,
    onClearTarget: () => setPartsTargetId(null),
    auditionTakeId: audition?.takeId ?? null,
    auditionLoadingTakeId,
    onAudition: (take) => void handleAudition(take),
    onUseTake: handleUseTake,
    onDeleteTake: (take) => setConfirmDeleteTakeId(take.id),
    takePeaks: (takeId) => transport.partTakePeaks[takeId] ?? null,
  };

  // Lyria 4 private pilot (#2980): restore saved takes on project open (0c).
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    void listLyria4Jobs(token, project.id)
      .then((jobs) => {
        if (cancelled) return;
        setLyria4Jobs(jobs);
        if (jobs.length > 0) {
          setLyria4SelectedJobId((prev) => prev ?? jobs[0].id);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [token, project.id]);

  // Poll an active queued/running Lyria 4 job until it completes or fails.
  const lyria4ActiveJob = useMemo(
    () =>
      lyria4Jobs.find(
        (job) => job.status === "queued" || job.status === "running",
      ) ?? null,
    [lyria4Jobs],
  );
  useEffect(() => {
    if (!token || !lyria4ActiveJob) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      void getLyria4Job(token, project.id, lyria4ActiveJob.id)
        .then((fresh) => {
          if (cancelled) return;
          setLyria4Jobs((prev) =>
            prev.map((entry) => (entry.id === fresh.id ? fresh : entry)),
          );
        })
        .catch(() => undefined);
    }, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [token, project.id, lyria4ActiveJob]);

  useEffect(() => {
    const audioState = lyria4AudioRef.current;
    return () => {
      try {
        audioState.source?.stop();
      } catch {
        // Ignore already-stopped AudioBufferSourceNode.
      }
      audioState.source = null;
      audioState.gain = null;
      if (audioState.ctx && audioState.ctx.state !== "closed") {
        void audioState.ctx.close().catch(() => undefined);
      }
      audioState.ctx = null;
    };
  }, []);

  const stopLyria4Audition = () => {
    try {
      lyria4AudioRef.current.source?.stop();
    } catch {
      // Already stopped.
    }
    lyria4AudioRef.current.source = null;
    lyria4AudioRef.current.gain = null;
    setLyria4AuditionPlaying(false);
  };

  const lyria4SectionKinds = useMemo(() => {
    if (!sectionGrid) return null;
    return guessSectionKinds({
      sections: sectionGrid.sections,
      durationSeconds: sectionGrid.durationSeconds,
      stems: project.stems.map((stem) => ({
        type: stem.type,
        peaks: transport.peaks?.[stem.stemId] ?? null,
      })),
    });
  }, [sectionGrid, project.stems, transport.peaks]);

  const lyria4SectionOptions = useMemo(() => {
    if (!sectionGrid) {
      return [{ index: 0, label: t("editor.bar1") }];
    }
    const labels = sectionColumnLabels(sectionGrid);
    return sectionGrid.sections.map((_, index) => {
      const kind = lyria4SectionKinds?.[index];
      const kindPrefix =
        kind && kind !== "section" ? `${t("lanes.kind", { kind })} · ` : "";
      const barLabel = labels[index] ?? String(index + 1);
      return {
        index,
        label: t("editor.barLabel", { kindPrefix, isBarLabel: (barLabel === "Pickup") ? "yes" : "no", barLabel }),
      };
    });
  }, [sectionGrid, lyria4SectionKinds, t]);

  const lyria4Selection = useMemo(
    () =>
      resolveLyria4SectionSelection(sectionGrid, lyria4SectionIndex, {
        bars: lyria4Bars,
        bpm: musicalSummary.bpm,
        trackDurationSeconds: transport.durationSec,
        sectionKinds: lyria4SectionKinds,
      }),
    [
      sectionGrid,
      lyria4SectionIndex,
      lyria4Bars,
      musicalSummary.bpm,
      transport.durationSec,
      lyria4SectionKinds,
    ],
  );

  const upsertLyria4Job = (updated: Lyria4AccompanimentJobView) => {
    setLyria4Jobs((prev) => {
      const idx = prev.findIndex((entry) => entry.id === updated.id);
      if (idx < 0) return [updated, ...prev];
      return prev.map((entry) => (entry.id === updated.id ? updated : entry));
    });
    setLyria4SelectedJobId(updated.id);
  };

  const extractLyria4Error = (error: unknown, fallback: string) => {
    const { code } = apiErrorCode(error);
    const message = error instanceof Error ? error.message : fallback;
    return { code, message };
  };

  const handleRequestLyria4Quote = async () => {
    if (!token || lyria4Quoting || published || !lyria4Selection.valid) return;
    setLyria4Quoting(true);
    setLyria4Error(null);
    try {
      const inputHash = buildSelectionInputHash({
        sourceTrackId: project.sourceTrackId,
        startBar: lyria4Selection.startBar,
        bars: lyria4Selection.bars,
        startSeconds: lyria4Selection.startSeconds,
        durationSeconds: lyria4Selection.durationSeconds,
      });
      const quote = await createLyria4Quote(token, project.id, {
        inputHash,
        startBar: lyria4Selection.startBar,
        bars: lyria4Selection.bars,
        startSeconds: lyria4Selection.startSeconds,
        durationSeconds: lyria4Selection.durationSeconds,
        accompanimentRole: lyria4Role,
        prompt: lyria4Prompt.trim(),
        stemIds: project.stems.map((stem) => stem.stemId),
      });
      setLyria4Quote(quote);
    } catch (error) {
      setLyria4Error(extractLyria4Error(error, t("editor.lyria.quoteFailed")));
    } finally {
      setLyria4Quoting(false);
    }
  };

  const handleConfirmLyria4Generate = async () => {
    if (!token || !lyria4Quote || lyria4Submitting || published) return;
    setLyria4Submitting(true);
    setLyria4Error(null);
    try {
      const job = await enqueueLyria4Job(token, project.id, {
        quoteId: lyria4Quote.quoteId,
        quoteSignature: lyria4Quote.quoteSignature,
        expiresAt: lyria4Quote.expiresAt,
        quotedCostCents: lyria4Quote.quotedCostCents,
        policyVersion: lyria4Quote.policyVersion,
        grantId: lyria4Quote.grantId,
        userApprovedQuote: true,
        idempotencyKey: `studio-${lyria4Quote.quoteId}-${Date.now()}`,
        inputHash: lyria4Quote.inputHash,
        startBar: lyria4Quote.startBar,
        bars: lyria4Quote.bars,
        startSeconds: lyria4Quote.startSeconds,
        durationSeconds: lyria4Quote.durationSeconds,
        accompanimentRole: lyria4Quote.accompanimentRole,
        prompt: lyria4Prompt.trim(),
        stemIds: project.stems.map((stem) => stem.stemId),
      });
      upsertLyria4Job(job);
      setLyria4Quote(null);
    } catch (error) {
      setLyria4Error(extractLyria4Error(error, t("editor.lyria.submitFailed")));
    } finally {
      setLyria4Submitting(false);
    }
  };

  const handleCancelLyria4Job = async (jobId: string) => {
    if (!token || lyria4Busy) return;
    setLyria4Busy(true);
    setLyria4Error(null);
    try {
      const updated = await cancelLyria4Job(token, project.id, jobId);
      upsertLyria4Job(updated);
    } catch (error) {
      setLyria4Error(extractLyria4Error(error, t("editor.lyria.cancelFailed")));
    } finally {
      setLyria4Busy(false);
    }
  };

  const handleReconcileLyria4Job = async (jobId: string) => {
    if (!token || lyria4Busy) return;
    setLyria4Busy(true);
    setLyria4Error(null);
    try {
      const updated = await reconcileLyria4Job(token, project.id, jobId);
      upsertLyria4Job(updated);
    } catch (error) {
      setLyria4Error(extractLyria4Error(error, t("editor.lyria.reconcileFailed")));
    } finally {
      setLyria4Busy(false);
    }
  };

  const applyLyria4Decision = async (
    jobId: string,
    decision: Lyria4JobDecision,
    recordUndo: boolean,
  ) => {
    if (!token || lyria4Busy) return;
    const target = lyria4Jobs.find((job) => job.id === jobId);
    const previousDecision: Lyria4JobDecision =
      target?.decisionState === "kept" || target?.decisionState === "discarded"
        ? target.decisionState
        : "undecided";
    setLyria4Busy(true);
    setLyria4Error(null);
    try {
      const updated = await updateLyria4JobDecision(
        token,
        project.id,
        jobId,
        decision,
      );
      upsertLyria4Job(updated);
      if (recordUndo) {
        setLyria4DecisionHistory((prev) =>
          pushDecisionUndo(prev, {
            jobId,
            previousDecision,
            nextDecision: decision,
          }),
        );
      }
      if (decision === "discarded") {
        stopLyria4Audition();
      }
    } catch (error) {
      setLyria4Error(extractLyria4Error(error, t("editor.lyria.decisionFailed")));
    } finally {
      setLyria4Busy(false);
    }
  };

  const handleUndoLyria4Decision = async () => {
    const popped = popDecisionUndo(lyria4DecisionHistory);
    if (!popped.entry) return;
    setLyria4DecisionHistory(popped.history);
    await applyLyria4Decision(
      popped.entry.jobId,
      popped.entry.previousDecision,
      false,
    );
  };

  const handleVerifyLyria4Preservation = async (jobId: string) => {
    if (!token || lyria4Verifying) return;
    setLyria4Verifying(true);
    setLyria4Error(null);
    try {
      const result = await verifyLyria4JobPreservation(token, project.id, jobId);
      setLyria4Preservation(result);
      setLyria4LevelMatchGainDb(result.levelMatchGainDb);
    } catch (error) {
      setLyria4Error(
        extractLyria4Error(error, t("editor.lyria.checkFailed")),
      );
    } finally {
      setLyria4Verifying(false);
    }
  };

  const playLyria4CandidateAudio = async (
    jobId: string,
    mode: Lyria4AuditionMode,
    levelMatched: boolean,
  ) => {
    stopLyria4Audition();
    if (!token || mode === "untouched_a") {
      return;
    }
    try {
      const Ctx =
        typeof window !== "undefined"
          ? window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext
          : undefined;
      if (!Ctx) return;
      const ctx = lyria4AudioRef.current.ctx ?? new Ctx();
      lyria4AudioRef.current.ctx = ctx;
      let decoded = lyria4AudioRef.current.bufferCache[jobId];
      if (!decoded) {
        const bytes = await fetchLyria4JobAudio(token, project.id, jobId);
        decoded = await ctx.decodeAudioData(bytes.slice(0));
        lyria4AudioRef.current.bufferCache[jobId] = decoded;
      }
      const gain = ctx.createGain();
      const trimDb = levelMatched ? (lyria4LevelMatchGainDb ?? 0) : 0;
      gain.gain.value = dbToLinearGain(trimDb);
      const source = ctx.createBufferSource();
      source.buffer = decoded;
      source.loop = true;
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start();
      lyria4AudioRef.current.source = source;
      lyria4AudioRef.current.gain = gain;
      setLyria4AuditionPlaying(true);
    } catch (error) {
      setLyria4Error(
        extractLyria4Error(error, t("editor.lyria.audioFailed")),
      );
    }
  };

  const lyria4PilotModel: RemixLyria4PilotModel = {
    trackTitle: project.source.trackTitle,
    selection: lyria4Selection,
    sections: lyria4SectionOptions,
    selectedSectionIndex: lyria4SectionIndex,
    onSelectSection: (index) => {
      setLyria4SectionIndex(index);
      setLyria4Quote(null);
    },
    bars: lyria4Bars,
    onBarsChange: (bars) => {
      setLyria4Bars(bars);
      setLyria4Quote(null);
    },
    role: lyria4Role,
    onRoleChange: (role) => {
      setLyria4Role(role);
      setLyria4Quote(null);
    },
    prompt: lyria4Prompt,
    onPromptChange: (prompt) => {
      setLyria4Prompt(prompt);
      setLyria4Quote(null);
    },
    quote: lyria4Quote,
    quoting: lyria4Quoting,
    submitting: lyria4Submitting,
    onRequestQuote: () => void handleRequestLyria4Quote(),
    onCancelQuote: () => setLyria4Quote(null),
    onConfirmGenerate: () => void handleConfirmLyria4Generate(),
    jobs: lyria4Jobs,
    selectedJobId: lyria4SelectedJobId,
    onSelectJob: (jobId) => {
      stopLyria4Audition();
      setLyria4SelectedJobId(jobId);
      setLyria4AuditionMode("untouched_a");
    },
    auditionMode: lyria4AuditionMode,
    auditionPlaying: lyria4AuditionPlaying,
    levelMatchEnabled: lyria4LevelMatchEnabled,
    levelMatchGainDb: lyria4LevelMatchGainDb,
    onSelectAuditionMode: (mode) => {
      setLyria4AuditionMode(mode);
      const current =
        lyria4Jobs.find((job) => job.id === lyria4SelectedJobId) ??
        lyria4Jobs[0];
      if (lyria4AuditionPlaying && current) {
        if (mode === "untouched_a") {
          stopLyria4Audition();
          if (transport.status !== "playing") transport.toggle();
        } else {
          void playLyria4CandidateAudio(
            current.id,
            mode,
            lyria4LevelMatchEnabled,
          );
        }
      }
    },
    onToggleAuditionPlayback: () => {
      const current =
        lyria4Jobs.find((job) => job.id === lyria4SelectedJobId) ??
        lyria4Jobs[0];
      if (!current) return;
      if (lyria4AuditionPlaying) {
        stopLyria4Audition();
        return;
      }
      if (lyria4AuditionMode === "untouched_a") {
        transport.toggle();
        setLyria4AuditionPlaying(true);
      } else {
        void playLyria4CandidateAudio(
          current.id,
          lyria4AuditionMode,
          lyria4LevelMatchEnabled,
        );
      }
    },
    onToggleLevelMatch: () => {
      setLyria4LevelMatchEnabled((prev) => {
        const next = !prev;
        if (lyria4AudioRef.current.gain) {
          lyria4AudioRef.current.gain.gain.value = dbToLinearGain(
            next ? (lyria4LevelMatchGainDb ?? 0) : 0,
          );
        }
        return next;
      });
    },
    onCancelJob: (jobId) => void handleCancelLyria4Job(jobId),
    onReconcileJob: (jobId) => void handleReconcileLyria4Job(jobId),
    onDecideJob: (jobId, decision) =>
      void applyLyria4Decision(jobId, decision, true),
    canUndoDecision: lyria4DecisionHistory.past.length > 0,
    onUndoDecision: () => void handleUndoLyria4Decision(),
    preservation: lyria4Preservation,
    verifyingPreservation: lyria4Verifying,
    onVerifyPreservation: (jobId) =>
      void handleVerifyLyria4Preservation(jobId),
    error: lyria4Error,
    busyAction: lyria4Busy,
  };

  const hasKeptLyria4PilotTake = lyria4Jobs.some(
    (job) => job.decisionState === "kept",
  );

  const handleBlockAction = (index: number, action: LaneBlockAction) =>
    updateStructure((state) =>
      sectionGrid ? blockActionResult(state, index, action, sectionGrid) : null,
    );
  const handleApplyStructure = (id: RemixStructureShapeId) =>
    updateStructure((state) =>
      sectionGrid ? structureShapeResult(sectionGrid, state, id) : null,
    );

  const toggleStemMute = (stemId: string) => {
    const partId = partIdFromLaneId(stemId);
    if (partId !== null) {
      togglePartMute(partId);
      return;
    }
    setEdits((prev) => {
      const current = prev.stems[stemId];
      if (!current) return prev;
      return {
        ...prev,
        stems: { ...prev.stems, [stemId]: { ...current, muted: !current.muted } },
      };
    });
  };

  const toggleStemSolo = (stemId: string) => {
    setSoloStemId((prev) => (prev === stemId ? null : stemId));
  };

  // Unload guard (#1879): autosave needs a moment after the last edit.
  const unsavedWork = dirty || saving;
  useEffect(() => {
    if (!unsavedWork) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Legacy browsers only show the prompt with a returnValue set.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [unsavedWork]);

  // Keyboard shortcuts (#1879). The listener is bound once and reads the
  // latest state through a ref.
  const shortcutStateRef = useRef({
    published,
    dialogOpen:
      confirmPublishOpen ||
      confirmResetOpen ||
      confirmDeleteJobId !== null ||
      confirmRemovePartId !== null ||
      confirmDeleteTakeId !== null,
    loopActive: transportLoop !== null,
    toggle: transport.toggle,
    clearLoop: () => transport.setLoop(null),
    toggleMute: toggleStemMute,
    toggleSolo: toggleStemSolo,
    holdOriginal: handleHoldOriginal,
    undo: () => {},
    redo: () => {},
    recallSnapshot: ((): boolean => false) as (slot: SnapshotSlot) => boolean,
  });
  useEffect(() => {
    shortcutStateRef.current = {
      published,
      dialogOpen:
        confirmPublishOpen ||
        confirmResetOpen ||
        confirmDeleteJobId !== null ||
        confirmRemovePartId !== null ||
        confirmDeleteTakeId !== null,
      loopActive: transportLoop !== null,
      toggle: transport.toggle,
      clearLoop: () => transport.setLoop(null),
      toggleMute: toggleStemMute,
      toggleSolo: toggleStemSolo,
      holdOriginal: handleHoldOriginal,
      undo: () => applyHistoryStep((current) => current.index - 1),
      redo: () => applyHistoryStep((current) => current.index + 1),
      recallSnapshot: recallSnapshotSlot,
    };
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const state = shortcutStateRef.current;
      if (event.defaultPrevented || state.dialogOpen) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const focused =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      const action = studioShortcutAction({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        repeat: event.repeat,
        targetTag: target?.tagName ?? null,
        targetEditable: target?.isContentEditable ?? false,
        targetInputType: target instanceof HTMLInputElement ? target.type : null,
        shiftKey: event.shiftKey,
        focusedStemId:
          focused?.closest<HTMLElement>("[data-stem-id]")?.dataset.stemId ??
          null,
        published: state.published,
      });
      if (!action) return;
      switch (action.kind) {
        case "toggle_playback":
          event.preventDefault();
          state.toggle();
          return;
        case "toggle_mute":
          event.preventDefault();
          state.toggleMute(action.stemId);
          return;
        case "toggle_solo":
          event.preventDefault();
          state.toggleSolo(action.stemId);
          return;
        case "clear_loop":
          if (!state.loopActive) return;
          event.preventDefault();
          state.clearLoop();
          return;
        case "hold_original":
          event.preventDefault();
          state.holdOriginal(true);
          return;
        case "undo":
          event.preventDefault();
          state.undo();
          return;
        case "redo":
          event.preventDefault();
          state.redo();
          return;
        case "recall_snapshot":
          if (!state.recallSnapshot(action.slot)) return;
          event.preventDefault();
          return;
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === "o" || event.key === "O") {
        shortcutStateRef.current.holdOriginal(false);
      }
    };
    const onBlur = () => shortcutStateRef.current.holdOriginal(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // Credit balance (#1422): fetch on mount and re-fetch whenever a generation
  // settles (the `remix_draft` debit lands in the worker), so the panel
  // decrements live. `generationStatus` flips to completed/failed when polling
  // picks up the worker result.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getUsageSummary(token)
      .then((summary) => {
        if (cancelled) return;
        setCredits(summary.credits);
        setDraftLimit(
          summary.limits.find((limit) => limit.kind === "remix_draft") ?? null,
        );
      })
      .catch(() =>
        // The unified summary is the preferred read; fall back to the balance
        // alone so a limits hiccup never hides the credit meter.
        getCreditsBalance(token).then((balance) => {
          if (!cancelled) setCredits(balance);
        }),
      )
      .catch(() => {
        /* a failed balance probe just leaves the panel empty */
      });
    return () => {
      cancelled = true;
    };
    // Part takes (#1901) are debited (or refunded) as they settle.
  }, [token, generationStatus, settledTakeCount]);

  // Polls while a draft or an AI part take (#1901) is being made.
  const pollActive = generationActive || takesActive;
  useEffect(() => {
    if (!token || !pollActive) return;
    let cancelled = false;
    const refreshProject = async () => {
      try {
        const updated = await getRemixProject(token, project.id);
        if (cancelled) return;
        setProject(updated);
        if (!dirty) {
          adoptServerEdits(initialEdits(updated));
        }
        // A finished generation replaces the draft being heard: stop it
        // rather than keep playing the previous output.
        if (
          remixGenerationStatus(updated.generationMetadata) === "completed" &&
          currentDraftAudibleRef.current
        ) {
          stopTransport();
        }
      } catch {
        // Polling failures should not disrupt local editing; the next interval
        // or a manual reload can recover.
      }
    };
    const interval = window.setInterval(() => {
      void refreshProject();
    }, 4000);
    void refreshProject();
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [dirty, pollActive, project.id, stopTransport, token]);

  // Publish + export gating (#1196/#1323): eligibility is re-checked
  // server-side at publish/export time, but the studio fetches it so the
  // buttons reflect the live source state (consent flips, quarantines, and the
  // export/commercial-license grant) instead of a stale creation-time decision.
  // Only relevant once a completed draft exists on a draft project.
  const draftReadyToPublish =
    project.status === "draft" && generationStatus === "completed";
  useEffect(() => {
    if (!token || !draftReadyToPublish) {
      setEligibility(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        // #2682: checked as this project, so an artist's approval of the
        // current version counts.
        const result = await getRemixProjectEligibility(token, project.id);
        if (!cancelled) setEligibility(result);
      } catch {
        // A failed eligibility probe leaves the button in its honest
        // "checking…" disabled state rather than enabling a publish that
        // the server would reject.
        if (!cancelled) setEligibility(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    token,
    draftReadyToPublish,
    project.id,
    project.sourceTrackId,
    project.secondarySource?.trackId,
    project.stems,
    project.generationJobId,
    eligibilityRefresh,
  ]);

  // Mashups (#2560): what this user may do with track B, so the studio can
  // say up front that B's license tier stops the export.
  const secondaryTrackId = project.secondarySource?.trackId ?? null;
  useEffect(() => {
    if (!token || !secondaryTrackId) {
      setSecondaryRights(null);
      return;
    }
    let cancelled = false;
    void getRemixEligibility(token, secondaryTrackId)
      .then((result) => {
        if (!cancelled) {
          setSecondaryRights({ trackId: secondaryTrackId, allowedActions: result.allowedActions });
        }
      })
      .catch(() => {
        if (!cancelled) setSecondaryRights(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token, secondaryTrackId]);

  const updateStemEdit = (stemId: string, update: Partial<StemEdit>) => {
    setEdits((prev) => ({
      ...prev,
      stems: {
        ...prev.stems,
        [stemId]: { ...prev.stems[stemId], ...update },
      },
    }));
  };

  const handleGenerate = async () => {
    if (!token || generating || generationActive) return;
    setGenerating(true);
    try {
      const retry = !!project.generationJobId && !generationActive;
      // Targeted transform (#1316): variation mode only; the server
      // re-validates against the live project.
      const target =
        edits.mode === "variation"
          ? stemTransformForGenerate(
              edits.aiTarget.kind,
              edits.aiTarget.stemId,
              project.stems,
              edits,
            )
          : {};
      const withStems =
        renderStems && proAllowed && proMode && edits.mode === "stem_mix";
      const updated = await generateRemixDraft(token, project.id, {
        retry,
        ...(target.transform ? { stemTransform: target.transform } : {}),
        ...(withStems ? { renderStems: true } : {}),
      });
      setProject(updated);
      adoptServerEdits(initialEdits(updated));
      // Review fix (#1165): a queued generation has no playable output, so
      // the transport drops a draft source on its own (#1879) and the new
      // draft gets a fresh cache key — Play never replays the old output.
      addToast({
        type: "success",
        title: retry ? t("editor.retryQueued") : edits.mode === "stem_mix" ? t("editor.renderQueued") : t("editor.generationQueued"),
        message:
          edits.mode === "stem_mix"
            ? t("editor.renderQueuedBody")
            : t("editor.generationQueuedBody"),
      });
      // No frontend analytics here: emitting studio_saved would muddy save
      // metrics, and the backend already records remix.generation_started.
    } catch (error) {
      // apiRequest throws Error("API <status>: <text>"), where <text> is the
      // server's extracted message field (the normalized error `code` is
      // discarded by the transport) or, rarely, a raw JSON body. Recover
      // whichever is present so the user sees the server's actual reason
      // instead of a generic fallback.
      let code = "unknown";
      let message = t("editor.generationFailedBody");
      if (error instanceof Error) {
        const jsonStart = error.message.indexOf("{");
        if (jsonStart >= 0) {
          try {
            const parsed = JSON.parse(error.message.slice(jsonStart));
            code = parsed.code ?? code;
            message = parsed.message ?? message;
          } catch {
            // keep defaults
          }
        } else {
          const prefixed = error.message.match(/^API \d+: (.+)$/s);
          if (prefixed?.[1]?.trim()) {
            code = "server_message";
            message = prefixed[1].trim();
          }
        }
      }
      addToast({
        type: "error",
        title: t("editor.generationFailed"),
        message: generationErrorMessage(code, message),
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleAddStem = async (stemId: string) => {
    if (!token || addingStemId) return;
    setAddingStemId(stemId);
    try {
      await updateRemixProject(token, project.id, { addStemIds: [stemId] });
      // Re-read the project: the fresh response carries both the grown stem
      // list and the server-recomputed availableStems for the panel.
      const fresh = await getRemixProject(token, project.id);
      setProject(fresh);
      adoptServerEdits(initialEdits(fresh));
      addToast({
        type: "success",
        title: t("editor.stemAdded"),
        message: t("editor.stemAddedBody"),
      });
    } catch {
      addToast({
        type: "error",
        title: t("editor.stemAddFailed"),
        message: t("editor.stemAddFailedBody"),
      });
    } finally {
      setAddingStemId(null);
    }
  };

  const handleSave = async () => {
    if (!token || saving || published) return;
    // Snapshot: edits typed while the request runs must survive it (#1879).
    const snapshot = edits;
    const payload = buildProjectPatch(project, snapshot);
    if (Object.keys(payload).length === 0 || snapshot.title.trim() === "") {
      return;
    }
    setSaving(true);
    setFailedSaveEdits(null);
    try {
      const updated = await updateRemixProject(token, project.id, payload);
      // The PATCH response omits availableStems (a GET-only computation);
      // keep the panel's current list instead of dropping it (#1312).
      setProject((prev) => ({ ...updated, availableStems: prev.availableStems }));
      adoptServerEdits((prev) => editsAfterSave(prev, snapshot, updated));
      void recordProductAnalytics(token, "remix.studio_saved", {
        source: "remix_studio",
        subjectType: "remix_project",
        subjectId: updated.id,
        payload: { projectId: updated.id, mode: updated.mode },
      });
    } catch {
      // Blocks autosave until the next edit or Retry; the footer says so.
      setFailedSaveEdits(snapshot);
    } finally {
      setSaving(false);
    }
  };

  // Grid correction (#2539): its own PATCH, so the new grid (and the sections
  // it implies) comes back from the server before anything else uses it.
  // Automation (#2541): saved with a direct PATCH, like the cues.
  const applyAutomation = async (automation: RemixAutomation | null) => {
    if (!token || published || automationSaving) return;
    setAutomationSaving(true);
    setAutomationError(null);
    try {
      const updated = await updateRemixProject(token, project.id, { automation });
      setProject((prev) => ({ ...updated, availableStems: prev.availableStems }));
      setAutomationDraft(null);
    } catch {
      setAutomationError(t("editor.automationSaveFailed"));
    } finally {
      setAutomationSaving(false);
    }
  };
  // Cues (#2540): saved with a direct PATCH, like the grid.
  const applyCues = async (cues: RemixCues | null) => {
    if (!token || published || cuesSaving) return;
    setCuesSaving(true);
    setCuesError(null);
    try {
      const updated = await updateRemixProject(token, project.id, { cues });
      setProject((prev) => ({ ...updated, availableStems: prev.availableStems }));
    } catch {
      setCuesError(t("editor.cuesSaveFailed"));
    } finally {
      setCuesSaving(false);
    }
  };
  const loopingCue: CueName | null =
    transportLoop?.sectionIndex === INTRO_LOOP_INDEX
      ? "intro"
      : transportLoop?.sectionIndex === OUTRO_LOOP_INDEX
        ? "outro"
        : null;
  const loopCue = (name: CueName, span: CueSpan | null) => {
    transport.setLoop(
      span
        ? {
            sectionIndex: name === "intro" ? INTRO_LOOP_INDEX : OUTRO_LOOP_INDEX,
            startSec: span.startSec,
            endSec: span.endSec,
          }
        : null,
    );
  };

  // Mashups (#2560): attach, conform and remove track B. Attaching B and
  // removing it change the stem list, so the project is read again.
  const leadBpm = project.sectionGrid?.kind === "bars" ? project.sectionGrid.bpm ?? null : null;
  const leadKey = measuredKey(leadStems);
  const secondaryStems = secondarySource
    ? stemsOfSource(project.stems, secondarySource.trackId, project.sourceTrackId)
    : [];
  const hint = secondaryHint && secondaryHint.trackId === secondarySource?.trackId ? secondaryHint : null;
  const secondaryBpm = measuredTempo(secondaryStems).bpm ?? hint?.bpm ?? null;
  const secondaryKey = measuredKey(secondaryStems) ?? hint?.key ?? null;
  const secondaryDecision =
    eligibility?.sources?.find((source) => source.role === "secondary") ??
    (secondaryRights && secondaryRights.trackId === secondarySource?.trackId
      ? secondaryRights
      : null);
  const secondaryExportBlocked = Boolean(
    secondarySource && secondaryDecision && !secondaryDecision.allowedActions.includes("export"),
  );
  const leadBars =
    project.sectionGrid?.kind === "bars" && project.sectionGrid.bpm
      ? Math.floor((project.sectionGrid.durationSeconds * project.sectionGrid.bpm) / 240) + 1
      : null;
  const loadMashupCandidates = async (query: string) => {
    if (!token) return [];
    const result = await listRemixMashupCandidates(token, project.id, query);
    return result.items;
  };
  const changeSecondary = async (
    patch: { secondarySourceTrackId: string | null; mashup?: RemixMashup | null },
    failure: string,
  ) => {
    if (!token || published || mashupSaving) return;
    setMashupSaving(true);
    setMashupError(null);
    try {
      await updateRemixProject(token, project.id, patch);
      const fresh = await getRemixProject(token, project.id);
      setProject(fresh);
      adoptServerEdits(initialEdits(fresh));
    } catch (error) {
      setMashupError(mashupErrorText(error, failure));
    } finally {
      setMashupSaving(false);
    }
  };
  const attachSecondary = (candidate: RemixMashupCandidate) => {
    setSecondaryHint({ trackId: candidate.trackId, bpm: candidate.tempoBpm, key: candidate.key });
    void changeSecondary(
      {
        secondarySourceTrackId: candidate.trackId,
        mashup: initialMashup({
          leadBpm,
          secondaryBpm: candidate.tempoBpm,
          leadKey,
          secondaryKey: candidate.key,
        }),
      },
      t("editor.trackAddFailed"),
    );
  };
  const removeSecondary = () =>
    void changeSecondary(
      { secondarySourceTrackId: null },
      t("editor.trackRemoveFailed"),
    );
  const saveMashup = async (mashup: RemixMashup) => {
    if (!token || published || mashupSaving) return;
    setMashupSaving(true);
    setMashupError(null);
    try {
      const updated = await updateRemixProject(token, project.id, { mashup });
      setProject((prev) => ({ ...updated, availableStems: prev.availableStems }));
    } catch (error) {
      setMashupError(
        mashupErrorText(error, t("editor.mashupFailed")),
      );
    } finally {
      setMashupSaving(false);
    }
  };

  const applyGridOverride = async (override: RemixGridOverride | null) => {
    if (!token || published || gridSaving) return;
    setGridSaving(true);
    setGridError(null);
    try {
      const updated = await updateRemixProject(token, project.id, { gridOverride: override });
      setProject((prev) => ({ ...updated, availableStems: prev.availableStems }));
    } catch {
      setGridError(t("editor.gridFailed"));
    } finally {
      setGridSaving(false);
    }
  };

  // Autosave (#1879): re-armed on every edit, fires after a short idle.
  const saveBlocked = failedSaveEdits !== null && failedSaveEdits === edits;
  const autosaveDue = shouldAutosave({
    dirty,
    titleBlank,
    saving,
    published,
    blocked: saveBlocked,
  });
  const handleSaveRef = useRef(handleSave);
  useEffect(() => {
    handleSaveRef.current = handleSave;
  });
  useEffect(() => {
    if (!autosaveDue) return;
    const timer = window.setTimeout(() => {
      void handleSaveRef.current();
    }, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [autosaveDue, edits]);

  const handlePublish = async () => {
    if (!token || publishing) return;
    setPublishing(true);
    try {
      const published = await publishRemixProject(token, project.id);
      setProject(published);
      adoptServerEdits(initialEdits(published));
      setConfirmPublishOpen(false);
      transport.stop();
      void recordProductAnalytics(token, "remix.published", {
        source: "remix_studio",
        subjectType: "remix_project",
        subjectId: published.id,
        payload: {
          projectId: published.id,
          releaseId: published.publishedRelease.releaseId,
          mode: published.mode,
        },
      });
      addToast({
        type: "success",
        title: t("editor.published"),
        message: t("editor.publishedBody"),
      });
    } catch (error) {
      // Publishing re-checks eligibility server-side; surface the server's
      // reason (consent flip, quarantine, incomplete draft) rather than a
      // generic failure.
      let message =
        t("editor.publishFailedBody");
      if (error instanceof Error) {
        const prefixed = error.message.match(/^API \d+: (.+)$/s);
        if (prefixed?.[1]?.trim()) {
          const detail = prefixed[1].trim();
          const jsonStart = detail.indexOf("{");
          if (jsonStart >= 0) {
            try {
              const parsed = JSON.parse(detail.slice(jsonStart));
              message = parsed.message ?? message;
            } catch {
              message = detail;
            }
          } else {
            message = detail;
          }
        }
      }
      addToast({ type: "error", title: t("editor.publishFailed"), message });
    } finally {
      setPublishing(false);
    }
  };

  const handleExport = async (
    variant: "draft" | "dj_extended" | "stems" = "draft",
  ) => {
    if (!token || exporting) return;
    setExporting(true);
    try {
      const { blob, filename } = await exportRemixDraftBlob(token, project.id, variant);
      // Blob + anchor download: the browser saves the render under the
      // server-sanitized filename.
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
      addToast({
        type: "success",
        title: t("editor.exportStarted"),
        message: t("editor.downloading", { filename }),
      });
    } catch (error) {
      // Export re-checks eligibility server-side; surface the server's reason
      // (missing commercial license, consent flip, incomplete draft) rather
      // than a generic failure.
      let message =
        t("editor.exportFailedBody");
      if (error instanceof Error) {
        const prefixed = error.message.match(/^API \d+: (.+)$/s);
        if (prefixed?.[1]?.trim()) {
          const detail = prefixed[1].trim();
          const jsonStart = detail.indexOf("{");
          if (jsonStart >= 0) {
            try {
              const parsed = JSON.parse(detail.slice(jsonStart));
              message = parsed.message ?? message;
            } catch {
              message = detail;
            }
          } else {
            message = detail;
          }
        }
      }
      addToast({ type: "error", title: t("editor.exportFailed"), message });
    } finally {
      setExporting(false);
    }
  };

  // Reset to original (#1910): one edit, autosaved like any other.
  const resetAvailability = describeResetAvailability({
    published,
    original: editsAreOriginal(edits, referenceIds),
  });
  const handleResetToOriginal = () => {
    setConfirmResetOpen(false);
    if (published) return;
    stopAudition();
    setPartsTargetId(null);
    setEdits((prev) => originalEdits(prev, referenceIds));
  };

  // Delete a previous version (#1910): hidden at once, restored with a toast
  // if the server refuses; success adopts the returned project.
  const handleDeleteVersion = async (jobId: string) => {
    setConfirmDeleteJobId(null);
    if (!token || published) return;
    if (draftTransportState(jobId) !== "idle") transport.stop();
    setPendingDeletes((prev) => withPendingDelete(prev, jobId));
    try {
      const updated = await deleteRemixDraftVersion(token, project.id, jobId);
      setProject((prev) => ({
        ...updated,
        availableStems: updated.availableStems ?? prev.availableStems,
      }));
    } catch {
      // Rollback: the version comes back where it was.
      setPendingDeletes((prev) => withoutPendingDelete(prev, jobId));
      addToast({
        type: "error",
        title: t("editor.versionDeleteFailed"),
        message: t("editor.versionStillThere"),
      });
    }
    // A deleted id stays hidden, so a response that raced the delete (an
    // autosave, a generation poll) can't bring the card back.
  };

  const publishAvailability = describePublishAvailability({
    status: project.status,
    generationStatus,
    hasDraftOutput: Boolean(draftOutputUri),
    dirty,
    publishing,
    eligibility,
    hasKeptLyria4PilotTake,
  });
  const exportAvailability = describeExportAvailability({
    status: project.status,
    generationStatus,
    hasDraftOutput: Boolean(draftOutputUri),
    dirty,
    exporting,
    eligibility,
    hasKeptLyria4PilotTake,
  });

  // #3133: who to ask when export is locked. On a mashup, the artist of the
  // track whose rights stop the export.
  const exportBlockingRole = eligibility?.sources?.find(
    (source) => !source.allowedActions.includes("export"),
  )?.role;
  const exportAskSource =
    (exportBlockingRole === "secondary" ? project.secondarySource : null) ?? project.source;

  // Demand signal for gated publish/export clicks (#1143/#1196/#1323).
  const recordActionUnavailable = (
    action: "publish" | "export",
    reasonCode: string,
  ) => {
    void recordProductAnalytics(token, "remix.studio_action_unavailable", {
      source: "remix_studio",
      subjectType: "remix_project",
      subjectId: project.id,
      payload: { projectId: project.id, action, reasonCode },
    });
  };

  // Create panel (#1879): one intent picker over mode + AI target.
  const intent = intentFromState(edits.mode, edits.aiTarget.kind);
  const handleIntentChange = (requested: RemixIntent) => {
    // Mode and AI target (#1882) are part of the saved project; autosave
    // persists them. The AI target only applies to variations, so the mix
    // and extend intents keep a saved choice instead of clobbering it.
    setEdits((prev) => {
      // The panel only asks for an intent the listener picked (#1901: the
      // Add AI side opens on "Add a part" without changing the mode).
      const state = stateForIntent(requested);
      const aiTarget =
        state.mode !== "variation"
          ? prev.aiTarget
          : state.aiTargetKind === prev.aiTarget.kind
            ? prev.aiTarget
            : { kind: state.aiTargetKind, stemId: null };
      if (prev.mode === state.mode && aiTarget === prev.aiTarget) return prev;
      return { ...prev, mode: state.mode, aiTarget };
    });
  };
  const handleReplaceStemChange = (stemId: string | null) => {
    setEdits((prev) =>
      prev.aiTarget.stemId === stemId
        ? prev
        : { ...prev, aiTarget: { ...prev.aiTarget, stemId } },
    );
  };
  // Recipe masks cover the timeline's blocks (#1899).
  const recipes = applicableRecipes(project.stems, blockCount);
  const handleApplyRecipe = (recipeId: string) => {
    setEdits((prev) => {
      const count = editBlockCount(
        sectionGrid?.sections.length ?? 0,
        prev.structure,
      );
      return {
        ...prev,
        stems: applyRecipe(recipeId, project.stems, prev.stems, count),
      };
    });
  };
  // Mood pad (#2945): one gesture sets the master speed, tone, warmth and
  // space plus the drum stems' level; autosaved like any other edit.
  const moodPoint = moodFromMaster(remixFxMaster(edits.effects));
  const moodDrumStemIds = project.stems
    .filter(
      (stem) =>
        MOOD_DRUM_TYPES.has(stem.type.trim().toLowerCase()) &&
        !referenceIds.has(stem.stemId),
    )
    .map((stem) => stem.stemId);
  const handleMoodChange = (point: MoodPoint) => {
    if (published) return;
    setAuditionVibeId(null);
    auditionStartedPlaybackRef.current = false;
    const master = moodMaster(point);
    const drumGainDb = moodDrumGainDb(point);
    // Drums follow the chill-hype axis only: an up/down move keeps a drum
    // level set by hand.
    const drumsMoved = drumGainDb !== moodDrumGainDb(moodPoint);
    setEdits((prev) => {
      let effects = prev.effects;
      for (const key of ["speed", "tone", "warmth", "space"] as const) {
        effects = withMasterFx(effects, key, master[key]);
      }
      const stems = { ...prev.stems };
      for (const stemId of drumsMoved ? moodDrumStemIds : []) {
        if (!stems[stemId]) continue;
        stems[stemId] = { ...stems[stemId], gainDb: drumGainDb === 0 ? null : drumGainDb };
      }
      return {
        ...prev,
        effects: sameRemixFx(effects, prev.effects) ? prev.effects : effects,
        stems,
      };
    });
  };

  // Surprise me (#2946): a vibe, sometimes a song shape and a beat, in one
  // edit; a roll from the history applies again the same way.
  const applySurpriseRoll = (roll: SurpriseRoll) => {
    if (published) return;
    setAuditionVibeId(null);
    auditionStartedPlaybackRef.current = false;
    const snapshot = rollSnapshotsRef.current.get(roll);
    let next: ProjectEdits;
    if (snapshot) {
      next = { ...edits, ...snapshot };
    } else {
      next = { ...edits, effects: applyVibe(roll.vibeId, edits.effects, project.stems) };
      if (sectionGrid && roll.shapeId) {
        const shapeId = roll.shapeId;
        next = editsAfterStructureOp(next, sectionGrid, (state) =>
          structureShapeResult(sectionGrid, state, shapeId),
        );
      }
      if (roll.beat && beatAvailable) {
        const count = editBlockCount(sectionGrid?.sections.length ?? 0, next.structure);
        next = {
          ...next,
          beat: normalizeRemixBeat(
            {
              ...defaultBeat(roll.beat.presetId, roll.beat.kit),
              gainDb: SURPRISE_BEAT_GAIN_DB,
            },
            count > 0 ? count : null,
          ),
        };
      }
      rollSnapshotsRef.current.set(roll, {
        effects: next.effects,
        structure: next.structure,
        stems: next.stems,
        beat: next.beat,
      });
    }
    setEdits(next);
    if (playStateRef.current.status === "idle") void playStateRef.current.play();
  };
  const handleSurprise = () => {
    if (published) return;
    const roll = rollSurprise({
      random: Math.random,
      shapes: structureOptions.filter((option) => option.enabled).map((option) => option.id),
      beatAvailable,
      previous: surpriseHistory[0] ?? null,
    });
    setSurpriseHistory((history) => surpriseHistoryAfter(history, roll));
    applySurpriseRoll(roll);
  };

  // Play view (#2944): the suggested first vibe on an untouched remix, and
  // one waveform for what the arrangement plays.
  const noEffectsYet = edits.effects === null;
  if (!noEffectsYet && !suggestionSpent) setSuggestionSpent(true);
  const currentVibeId = noEffectsYet ? null : activeVibeId(edits.effects);
  const suggestedVibeId =
    noEffectsYet && !published && !suggestionSpent
      ? suggestedVibe(leadBpm ?? musicalSummary.bpm)
      : null;
  const playPeaks = mixPeaks(
    channelStems
      .filter((stem) => !referenceIds.has(stem.stemId))
      .map((stem) => transport.peaks[stem.stemId] ?? null),
  );
  const handleApplyPlayVibe = (vibeId: RemixVibeId) => {
    if (published) return;
    setAuditionVibeId(null);
    auditionStartedPlaybackRef.current = false;
    handleApplyVibe(vibeId);
    if (playStateRef.current.status === "idle") void playStateRef.current.play();
  };
  const handlePlayToggle = () => {
    // The first Play on an untouched remix starts with the suggested vibe.
    if (transport.status === "idle" && suggestedVibeId && !published) {
      setSuggestionSpent(true);
      handleApplyVibe(suggestedVibeId);
    }
    transport.toggle();
  };

  const structureOptions =
    sectionGrid && structureState
      ? structureShapeOptions(sectionGrid, structureState)
      : [];
  // "Describe it" (#1900): proposals are computed from these edits; Apply
  // (and Undo) set the described slice in one update and autosave persists it.
  const describeContext: RemixDescribeContext<ProjectEdits> = {
    edits,
    stems: project.stems.map((stem) => ({
      stemId: stem.stemId,
      type: stem.type,
      name: sessionStemName(stem),
      reference: referenceIds.has(stem.stemId),
    })),
    grid: sectionGrid,
  };
  // Apply returns the beat/AI-part snapshot (#1936) the panel hands back on
  // Undo, so masks on sections a shape dropped come back exactly.
  const handleApplyDescribedEdits = (
    next: RemixDescribeEdits,
    undo?: { token: unknown },
  ): DescribedLaneSnapshot | null => {
    if (published) return null;
    if (undo) {
      const snapshot = (undo.token as DescribedLaneSnapshot | null | undefined) ?? null;
      setEdits((prev) => undoDescribedEdits(prev, next, snapshot, sectionGrid));
      return null;
    }
    setEdits((prev) => applyDescribedEdits(prev, next, sectionGrid));
    return describedLaneSnapshot(edits, applyDescribedEdits(edits, next, sectionGrid));
  };
  const replaceStemOptions = project.stems
    .filter((stem) => !referenceIds.has(stem.stemId))
    .map((stem) => ({ stemId: stem.stemId, name: sessionStemName(stem) }));

  // Generate gating (#1162/#1316/#1422): saved-state and prompt gate, then
  // an incomplete replace selection, then the credit balance.
  const baseGenerateAvailability = describeGenerateAvailability({
    mode: edits.mode,
    prompt: edits.prompt,
    saving,
    dirty,
    generating,
    generationActive,
  });
  const transformCheck =
    edits.mode === "variation"
      ? stemTransformForGenerate(
          edits.aiTarget.kind,
          edits.aiTarget.stemId,
          project.stems,
          edits,
        )
      : {};
  const transformGated =
    baseGenerateAvailability.enabled && transformCheck.problem
      ? { enabled: false, reason: transformCheck.problem }
      : baseGenerateAvailability;
  const generateAvailability =
    transformGated.enabled && !canAffordDraft
      ? {
          enabled: false,
          reason: t("editor.outOfCredits"),
        }
      : transformGated;
  const generateLabel =
    generating || generationActive
      ? t("editor.gen.queued")
      : generationStatus === "failed"
        ? edits.mode === "stem_mix"
          ? t("editor.gen.retryRender")
          : t("editor.gen.retryGeneration")
        : project.generationJobId
          ? edits.mode === "stem_mix"
            ? t("editor.gen.rerender")
            : t("editor.gen.regenerate")
          : edits.mode === "stem_mix"
            ? t("editor.gen.render")
            : t("editor.gen.generate");

  // Drafts panel (#1320/#1879). Job ids are playback keys only, never shown.
  const generationMetadata = project.generationMetadata;
  const currentDraft: RemixCurrentDraft | null = project.generationJobId
    ? {
        status: generationActive
          ? "queued"
          : generationStatus === "failed"
            ? "failed"
            : draftOutputUri
              ? "completed"
              : "no_output",
        failureMessage: generationFailure ? say(generationFailure) : generationFailure,
        kindLabel: say(
          draftKindLabel(
            generationMetadata?.grounding,
            generationMetadata?.stemTransform,
            generationMetadata?.mode,
          ),
        ),
        provenance: generationMetadata?.grounding ?? null,
        addedParts: generationMetadata?.renderMetadata?.addedParts ?? null,
        groundingDetail: sayOrNull(groundingDescription(generationMetadata)),
        transformNote: sayOrNull(describeStemTransform(generationMetadata?.stemTransform)),
        costUsd: generationMetadata?.estimatedCostUsd ?? null,
        completedAt: generationMetadata?.completedAt ?? null,
        peaks: transport.draftPeaksFor(null),
        playing: draftTransportState(null) === "playing",
        loading: draftTransportState(null) === "loading",
        // A rendered draft records the mark in its render metadata; a draft a
        // model returned whole records it on its output (#2602).
        watermarked:
          generationMetadata?.renderMetadata?.watermark?.status === "embedded" ||
          generationMetadata?.output?.watermark?.status === "embedded",
      }
    : null;
  const draftVersions: RemixDraftVersion[] = previousDrafts.map((entry) => ({
    jobId: entry.jobId,
    label: say(draftKindLabel(entry.grounding, entry.stemTransform, entry.mode)),
    provenance: entry.grounding,
    costUsd: entry.estimatedCostUsd,
    completedAt: entry.completedAt,
    peaks: transport.draftPeaksFor(entry.jobId),
    playing: draftTransportState(entry.jobId) === "playing",
    loading: draftTransportState(entry.jobId) === "loading",
  }));
  const draftsEmptyHint =
    edits.mode === "stem_mix"
      ? t("editor.noDraft")
      : t("editor.noAiDraft");

  // A published remix is locked: it opens in Studio, with its banner.
  const shownView: RemixStudioView = published ? "studio" : studioView;

  const draftsSection = (
    <>
    <RemixDraftsPanel
      current={currentDraft}
      versions={draftVersions}
      onPlayCurrent={() => handleDraftPlayback(null)}
      onPlayVersion={(jobId) => handleDraftPlayback(jobId)}
      onRequestDeleteVersion={(jobId) => setConfirmDeleteJobId(jobId)}
      publish={{
        enabled: publishAvailability.enabled,
        reason: sayOrNull(publishAvailability.reason),
        busy: publishing,
        reasonCode: publishAvailability.reasonCode,
        onClick: () => setConfirmPublishOpen(true),
        onLockedClick: () =>
          recordActionUnavailable(
            "publish",
            publishAvailability.reasonCode,
          ),
      }}
      exportAction={{
        enabled: exportAvailability.enabled,
        reason: sayOrNull(exportAvailability.reason),
        busy: exporting,
        onClick: () => void handleExport(),
        onLockedClick: () => {
          recordActionUnavailable(
            "export",
            exportAvailability.reasonCode,
          );
          if (exportAvailability.reasonCode === "export_rights_required") setAskReleaseOpen(true);
        },
      }}
      {...(proAllowed && proMode
        ? {
            stemsExport: {
              enabled:
                exportAvailability.enabled &&
                project.stemsExport?.available === true,
              reason: !exportAvailability.enabled
                ? sayOrNull(exportAvailability.reason)
                : stemsExportReasonText(
                    project.stemsExport?.reason,
                    project.generationMetadata?.stemsSkipped ?? null,
                  ),
              busy: exporting,
              onClick: () => void handleExport("stems"),
              onLockedClick: () =>
                recordActionUnavailable(
                  "export",
                  exportAvailability.reasonCode,
                ),
            },
          }
        : {})}
      published={published}
      emptyHint={draftsEmptyHint}
    />
    {token && !published && draftReadyToPublish ? (
      <RemixApprovalPanel
        token={token}
        projectId={project.id}
        versionKey={draftReadyToPublish ? project.generationJobId ?? null : null}
        onChanged={() => setEligibilityRefresh((n) => n + 1)}
      />
    ) : null}
    </>
  );

  // Primary action and credits for the Play view (#2944): the same render
  // the Create panel offers.
  const playPrimary = (
    <>
      <button
        type="button"
        className="ui-btn ui-btn-primary remix-play-make-draft"
        aria-disabled={!generateAvailability.enabled || undefined}
        disabled={published || generating || generationActive}
        title={sayOrNull(generateAvailability.reason) ?? undefined}
        onClick={() => {
          if (generateAvailability.enabled) void handleGenerate();
        }}
      >
        {generateLabel}
      </button>
      {!generateAvailability.enabled && generateAvailability.reason && (
        <p className="text-xs text-zinc-500 remix-play-make-draft-reason">
          {say(generateAvailability.reason)}
        </p>
      )}
      <CreditBalanceMeter
        variant="inline"
        balance={credits}
        priceCentsPer30s={credits?.priceCentsPer30s ?? null}
        onRequestCredits={handleRequestCredits}
        requesting={creditRequestState === "sending"}
      />
    </>
  );

  return (
    <RemixDescribeAssistContext.Provider value={describeAssist}>
    <div className="min-h-screen bg-ds-surface">
      <div>
        <div className="max-w-6xl mx-auto px-4 py-8">
          <div className="text-sm text-zinc-400 mb-2">{t("editor.title")}</div>
          <div className="flex items-center gap-3 flex-wrap">
            <input
              aria-label={t("editor.titleAria")}
              aria-invalid={titleBlank || undefined}
              className={`bg-transparent text-3xl font-bold text-white border-b focus:outline-none min-w-0 flex-1 ${
                titleBlank
                  ? "border-red-500/60"
                  : "border-transparent focus:border-zinc-600"
              }`}
              value={edits.title}
              disabled={published}
              onChange={(e) =>
                setEdits((prev) => ({ ...prev, title: e.target.value }))
              }
            />
            <span
              className={`px-2 py-0.5 rounded-full text-xs font-medium border ${
                published
                  ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                  : "bg-ds-primary-container/20 text-ds-primary border-ds-primary/30"
              }`}
            >
              {say(project.status)}
            </span>
            {/* Autosave status (#1879): lives with the title it saves. */}
            {!published && (
              <span className="flex items-center gap-2">
                <span
                  role="status"
                  className={`text-xs remix-save-status ${
                    (titleBlank || saveBlocked) && !saving
                      ? "text-red-400"
                      : "text-zinc-500"
                  }`}
                >
                  {say(
                    saveStatusLabel({
                      saving,
                      dirty,
                      titleBlank,
                      error: saveBlocked,
                    }),
                  )}
                </span>
                {saveBlocked && !saving && (
                  <button
                    type="button"
                    className="ui-btn ui-btn-ghost remix-save-retry"
                    onClick={() => void handleSave()}
                  >
                    {t("editor.retry")}
                  </button>
                )}
              </span>
            )}
          </div>
          {!published && (
          <div
            role="group"
            aria-label={t("editor.viewAria")}
            className="remix-view-switch mt-3"
          >
            <button
              type="button"
              aria-pressed={shownView === "play"}
              aria-label={t("editor.playViewAria")}
              title={t("editor.playViewTitle")}
              onClick={() => changeStudioView("play")}
            >
              {t("editor.playView")}
            </button>
            <button
              type="button"
              aria-pressed={shownView === "studio"}
              aria-label={t("editor.studioViewAria")}
              title={t("editor.studioViewTitle")}
              onClick={() => changeStudioView("studio")}
            >
              {t("editor.studioView")}
            </button>
          </div>
          )}
          <p className="text-zinc-400 mt-2 text-sm remix-studio-attribution">
            {t("editor.remixOf")}{" "}
            <span className="text-zinc-200">{project.source.trackTitle}</span>
            {project.source.artistName ? (
              <>
                {" "}{t("editor.by")}{" "}<span className="text-zinc-200">{project.source.artistName}</span>
              </>
            ) : null}
            {" "}{t.rich("editor.from", { releaseTitle: project.source.releaseTitle, link: (chunks) => <Link href={`/release/${project.source.releaseId}`}
              className="text-ds-primary hover:text-ds-primary underline-offset-2 hover:underline">{chunks}</Link> })}
          </p>
          <div className="flex items-center gap-2 mt-3 flex-wrap">
            <span
              className={`px-2 py-0.5 rounded-full text-xs font-medium border remix-rights-badge remix-rights-badge--${rights.tone} ${
                rights.tone === "ok"
                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                  : "bg-amber-500/15 text-amber-300 border-amber-500/30"
              }`}
            >
              {say(rights.label)}
            </span>
            <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-zinc-800 text-zinc-400 border border-zinc-700">
              {t("editor.license", { licenseType: project.licenseType })}
            </span>
            {musicalSummaryLabel && (
              <span
                className="px-2 py-0.5 rounded-full text-xs font-medium bg-zinc-800 text-zinc-300 border border-zinc-700 remix-musical-summary"
                title={t("editor.measured")}
              >
                {musicalSummaryLabel}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 py-8">
        {/* Studio layout (#1879): Session then Drafts in the wide left
            column, Create in a sticky side column spanning both rows on large
            screens; stacked Session → Create → Drafts otherwise. The
            `auto 1fr` rows give any extra height from the spanning Create
            column to row 2, so Drafts sits right under the Session. */}
        {shownView === "play" ? (
          <div className="space-y-6 remix-studio-play-layout">
            <RemixPlayView
              peaks={playPeaks}
              durationSec={transport.durationSec}
              getPositionSec={transport.getPositionSec}
              status={transport.status}
              onToggle={handlePlayToggle}
              onSeek={transport.seek}
              activeVibeId={currentVibeId}
              suggestedVibeId={suggestedVibeId}
              auditioningVibeId={auditionVibeId}
              onAuditionVibe={handleAuditionVibe}
              onApplyVibe={handleApplyPlayVibe}
              mood={moodPoint}
              onMoodChange={handleMoodChange}
              surpriseHistory={surpriseHistory}
              onSurprise={handleSurprise}
              onReturnToRoll={applySurpriseRoll}
              holdOriginal={{
                available: holdOriginalAvailable,
                holding: holdingOriginal,
                onHoldChange: handleHoldOriginal,
              }}
              onOpenStudio={() => changeStudioView("studio")}
              primary={playPrimary}
              describe={
                <div className="mt-2 remix-play-describe">
                  <DescribeRemixSection
                    context={describeContext}
                    onApplyEdits={handleApplyDescribedEdits}
                    locked={published}
                    state={describeState}
                    onStateChange={setDescribeState}
                  />
                </div>
              }
              locked={published}
            />
            <div className="min-w-0 remix-studio-drafts-column">{draftsSection}</div>
          </div>
        ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr] remix-studio-layout">
          <div className="min-w-0 space-y-6 lg:col-start-1 lg:row-start-1 remix-studio-session-column">
            {published && (
              <section className="bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-5 remix-published-banner">
                <h2 className="text-base font-semibold text-emerald-200">
                  {t("editor.publishedBadge")}
                </h2>
                <p className="text-sm text-emerald-100/80 mt-1">
                  {t("editor.lockedNote")}
                </p>
                <div className="flex items-center gap-3 flex-wrap">
                  {project.publishedReleaseId && (
                    <Link
                      href={`/release/${project.publishedReleaseId}`}
                      className="ui-btn ui-btn-primary mt-3 inline-flex remix-published-release-link"
                    >
                      {t("editor.viewRelease")}
                    </Link>
                  )}
                  <RemixSellCta commerce={project.commerce} />
                </div>
                {project.publishedReleaseId && (
                  <RemixPublishShare
                    releaseId={project.publishedReleaseId}
                    projectId={project.id}
                    remixTitle={project.title}
                    sourceTrackTitle={project.source?.trackTitle}
                    sourceArtistName={project.source?.artistName}
                  />
                )}
              </section>
            )}

            {/* Session: transport + one lane per stem (#1879) */}
            <section className="bg-zinc-900 border border-zinc-800 rounded-lg p-6 remix-session">
              <div className="flex items-center justify-between gap-3 mb-1 flex-wrap">
                <div className="flex items-baseline gap-3 flex-wrap">
                  <h2 className="text-lg font-semibold text-white">{t("editor.session")}</h2>
                  {sectionGrid && (
                    <span className="text-xs text-zinc-500">
                      {say(sectionGridSummaryLabel(sectionGrid))}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  {proAllowed && (
                    <ProModeSwitch on={proMode} onToggle={toggleProMode} />
                  )}
                  {soloStemId && (
                    <button
                      type="button"
                      className="bg-transparent text-xs text-ds-primary hover:text-ds-primary"
                      onClick={() => setSoloStemId(null)}
                    >
                      {t("editor.clearSolo")}
                    </button>
                  )}
                  <RemixSnapshotControls
                    snapshots={snapshots}
                    active={currentSnapshot}
                    disabled={published}
                    saving={snapshotSaving}
                    onSavingChange={setSnapshotSaving}
                    onSave={saveSnapshotSlot}
                    onRecall={(slot) => void recallSnapshotSlot(slot)}
                    onClear={(slot) => updateSnapshots((set) => clearSnapshot(set, slot))}
                  />
                  <RemixHistoryControls
                    history={history}
                    disabled={published}
                    onJump={(index) => applyHistoryStep(() => index)}
                  />
                  {/* Reset to original (#1910): honest when unavailable. */}
                  <button
                    type="button"
                    aria-disabled={!resetAvailability.enabled || undefined}
                    title={
                      sayOrNull(resetAvailability.reason) ??
                      t("editor.resetTitle")
                    }
                    className={`ui-btn ui-btn-ghost ui-btn-sm remix-reset-original-btn ${
                      resetAvailability.enabled
                        ? ""
                        : "opacity-60 cursor-not-allowed"
                    }`}
                    onClick={() => {
                      if (resetAvailability.enabled) setConfirmResetOpen(true);
                    }}
                  >
                    {t("editor.reset")}
                    {resetAvailability.reason && (
                      <span className="sr-only"> — {say(resetAvailability.reason)}</span>
                    )}
                  </button>
                </div>
              </div>
              {proAllowed && proMode && sectionGrid && (
                <RemixGridPanel
                  grid={sectionGrid}
                  disabled={published || dirty || saving}
                  disabledReason={
                    published
                      ? t("editor.lockedGrid")
                      : dirty || saving
                        ? t("editor.savingOther")
                        : null
                  }
                  saving={gridSaving}
                  error={gridError}
                  onApply={(override) => void applyGridOverride(override)}
                />
              )}
              {proAllowed && proMode && sectionGrid?.kind === "bars" && (
                <RemixAutomationPanel
                  stems={channelStems
                    .filter((stem) => !referenceIds.has(stem.stemId))
                    .map((stem) => ({ stemId: stem.stemId, label: sessionStemName(stem) }))}
                  draft={automationDraft ?? project.automation ?? emptyAutomation()}
                  saved={project.automation ?? null}
                  downbeats={cueDownbeats}
                  getPositionSec={transport.getPositionSec}
                  disabled={published}
                  disabledReason={published ? t("editor.lockedAutomation") : null}
                  saving={automationSaving}
                  error={automationError}
                  onChange={setAutomationDraft}
                  onSave={(automation) => void applyAutomation(automation)}
                  onUndo={() => setAutomationDraft(null)}
                />
              )}
              {proAllowed && proMode && sectionGrid?.kind === "bars" && (
                <RemixCuesPanel
                  saved={project.cues ?? null}
                  downbeats={cueDownbeats}
                  barSec={cueBarSec}
                  endSec={cueEndSec}
                  disabled={published || saving}
                  disabledReason={published ? t("editor.lockedCues") : null}
                  saving={cuesSaving}
                  error={cuesError}
                  looping={loopingCue}
                  onSave={(cues) => void applyCues(cues)}
                  onLoop={loopCue}
                  dj={{
                    enabled: exportAvailability.enabled && project.djExport?.available === true,
                    reason: !exportAvailability.enabled
                      ? sayOrNull(exportAvailability.reason)
                      : sayOrNull(djExportReasonText(project.djExport?.reason)),
                    busy: exporting,
                    onExport: () => void handleExport("dj_extended"),
                  }}
                />
              )}
              {proAllowed && proMode && (!published || secondarySource) && (
                <RemixMashupPanel
                  leadTitle={project.source.trackTitle}
                  leadBpm={leadBpm}
                  leadKey={leadKey}
                  secondary={secondarySource}
                  secondaryBpm={secondaryBpm}
                  secondaryKey={secondaryKey}
                  saved={project.mashup ?? null}
                  skipped={mashupPreview.skipped}
                  secondaryExportBlocked={secondaryExportBlocked}
                  maxOffsetBars={leadBars}
                  disabled={published || dirty || saving}
                  disabledReason={
                    published
                      ? t("editor.lockedTracks")
                      : dirty || saving
                        ? t("editor.savingOther")
                        : null
                  }
                  saving={mashupSaving}
                  error={sayOrNull(mashupError)}
                  loadCandidates={loadMashupCandidates}
                  onAttach={attachSecondary}
                  onRemove={removeSecondary}
                  onSave={(mashup) => void saveMashup(mashup)}
                />
              )}
              {/* Quieter header (#2949): the engineering notes sit behind an
                  info disclosure; only the hint that needs action stays out. */}
              <div className="mb-4 flex flex-wrap items-start gap-x-3 gap-y-1 text-xs text-zinc-500">
                {Object.entries(edits.stems).some(
                  ([stemId, edit]) => edit.muted && !referenceIds.has(stemId),
                ) && (
                  <p className="remix-muted-stems-hint">
                    {t("editor.addedMuted")}
                  </p>
                )}
                <details className="remix-session-info">
                  <summary className="cursor-pointer select-none text-zinc-400 hover:text-zinc-200">
                    <span aria-hidden="true">ⓘ</span>{" "}{t("editor.aboutPreview")}
                  </summary>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    <li>
                      {t("editor.previewNote")}
                    </li>
                    <li>
                      {t("editor.autosaveNote")}
                    </li>
                    <li className="hidden md:list-item remix-shortcut-hint">
                      {t("editor.keys")}
                    </li>
                  </ul>
                </details>
              </div>
              {doublingReferenceStems.map((stem) => (
                <div
                  key={stem.stemId}
                  role="alert"
                  className="mb-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2 remix-reference-doubling-warning"
                >
                  <p className="text-xs text-amber-200 flex-1 min-w-[12rem]">
                    {t("editor.fullMixWarning", { stemDisplayName: stemDisplayName(stem) })}
                  </p>
                  <button
                    type="button"
                    disabled={published}
                    className="px-2 py-1 rounded text-xs font-medium border bg-amber-500/20 text-amber-100 border-amber-500/40 hover:bg-amber-500/30 remix-use-as-reference-btn"
                    onClick={() => updateStemEdit(stem.stemId, { muted: true })}
                  >
                    {t("editor.referenceOnly")}
                  </button>
                </div>
              ))}
              <div className="rounded-md border border-zinc-800 overflow-hidden">
                <RemixTransportBar
                  status={transport.status}
                  getPositionSec={transport.getPositionSec}
                  durationSec={transport.durationSec}
                  source={transportSource}
                  hasOriginal={referenceStemId !== null}
                  hasDraft={Boolean(draftOutputUri)}
                  loopLabel={
                    sectionGrid && transportLoop
                      ? (cueLoopLabel(transportLoop.sectionIndex) ??
                        say(
                          transportLoopLabel(
                            sectionGrid,
                            transportLoop.sectionIndex,
                            structureState?.blocks ?? null,
                          ),
                        ))
                      : null
                  }
                  meter={
                    transport.status === "playing" &&
                    transportSource.kind !== "draft" ? (
                      <PreviewLevelMeter handle={transport.previewHandle} />
                    ) : null
                  }
                  onToggle={transport.toggle}
                  onSourceChange={(next) => {
                    // The audition plays over the arrangement only.
                    if (next.kind !== "arrangement") stopAudition();
                    transport.setSource(next);
                  }}
                  onClearLoop={() => transport.setLoop(null)}
                  auditionLabel={audition?.label ?? null}
                  onStopAudition={stopAudition}
                  volume={{
                    value: listeningVolume,
                    onLevelChange: (level) =>
                      updateListeningVolume((volume) =>
                        listeningVolumeAfterSlider(volume, level),
                      ),
                    onToggleMute: () =>
                      updateListeningVolume(listeningVolumeAfterMuteToggle),
                  }}
                />
                {holdOriginalAvailable && (
                  <div className="flex items-center gap-3 border-b border-zinc-800 bg-zinc-950/60 px-3 py-2 remix-studio-hold-original">
                    <HoldOriginalButton
                      available
                      holding={holdingOriginal}
                      onHoldChange={handleHoldOriginal}
                      className="remix-hold-original--compact"
                    />
                  </div>
                )}
                <RemixSessionLanes
                  stems={laneStems}
                  cueSpans={laneCueSpans}
                  grid={sectionGrid}
                  durationSec={transport.durationSec}
                  getPositionSec={transport.getPositionSec}
                  playing={transport.status === "playing"}
                  loopSectionIndex={transportLoop?.sectionIndex ?? null}
                  disabled={published}
                  onToggleMute={toggleStemMute}
                  onToggleSolo={toggleStemSolo}
                  onGainChange={(stemId, gainDb) =>
                    updateStemEdit(stemId, { gainDb })
                  }
                  onSetSections={(stemId, sections) =>
                    updateStemEdit(stemId, { sections })
                  }
                  onFxChange={handleStemFxChange}
                  proMode={proAllowed && proMode}
                  onProChange={handleStemProChange}
                  onSeek={transport.seek}
                  onLoopSection={loopSection}
                  timeline={sectionGrid ? timeline : null}
                  structureState={structureState}
                  onBlockAction={handleBlockAction}
                  beat={laneBeat}
                  onToggleBeatMute={() =>
                    updateBeat((beat) => withBeatMuted(beat, beat.muted !== true))
                  }
                  onToggleBeatSolo={() => toggleStemSolo(REMIX_BEAT_LANE_ID)}
                  onBeatGainChange={(gainDb) =>
                    updateBeat((beat) => ({ ...beat, gainDb }))
                  }
                  onSetBeatBlocks={(blocks) =>
                    updateBeat((beat) => ({ ...beat, blocks }))
                  }
                  parts={laneParts}
                  onTogglePartMute={togglePartMute}
                  onTogglePartSolo={(partId) => toggleStemSolo(partLaneId(partId))}
                  onPartGainChange={(partId, gainDb) =>
                    updateParts((parts) => withPartGain(parts, partId, gainDb))
                  }
                  onSetPartBlocks={(partId, blocks) =>
                    updateParts((parts) => withPartBlocks(parts, partId, blocks))
                  }
                  onTryOtherTakes={handleTryOtherTakes}
                  onRemovePart={(partId) => setConfirmRemovePartId(partId)}
                />
              </div>

              {/* Sibling stems not in the session yet (#1312) */}
              {availableStems.length > 0 && (
                <div className="mt-5 border-t border-zinc-800 pt-4">
                  <h3 className="text-sm font-semibold text-zinc-200 mb-1">
                    {secondarySource ? t("editor.alsoTracks") : t("editor.alsoTrack")}
                  </h3>
                  <p className="text-zinc-500 text-xs mb-3">
                    {t("editor.licensedJoin")}
                  </p>
                  <ul className="space-y-2">
                    {availableStems.map((stem) => {
                      const action = describeAvailableStemAction(stem);
                      return (
                        <li
                          key={stem.stemId}
                          className="border border-zinc-800 rounded-md px-4 py-2 flex flex-wrap items-center gap-x-4 gap-y-2"
                        >
                          <div className="min-w-[8rem] flex-1">
                            <div className="text-sm text-zinc-300">
                              {stemDisplayName(stem)}
                            </div>
                            <div className="text-xs text-zinc-500">
                              {stem.type}
                              {secondarySource && stem.sourceTrackId === secondarySource.trackId
                                ? t("editor.trackB", { trackTitle: secondarySource.trackTitle })
                                : secondarySource
                                  ? t("editor.trackA", { trackTitle: project.source.trackTitle })
                                  : ""}
                            </div>
                          </div>
                          {action.kind === "add" ? (
                            <button
                              type="button"
                              className="ui-btn ui-btn-ghost remix-add-stem-btn"
                              disabled={
                                published ||
                                saving ||
                                dirty ||
                                addingStemId !== null
                              }
                              title={
                                dirty || saving
                                  ? say(SAVING_LATEST_CHANGES_REASON)
                                  : t("editor.addStemTitle", { stemDisplayName: stemDisplayName(stem) })
                              }
                              onClick={() => void handleAddStem(stem.stemId)}
                            >
                              {addingStemId === stem.stemId
                                ? t("editor.adding")
                                : say(action.label)}
                            </button>
                          ) : action.kind === "license" && action.href ? (
                            <Link
                              href={action.href}
                              className="ui-btn ui-btn-ghost remix-license-stem-link"
                            >
                              {say(action.label)}
                            </Link>
                          ) : (
                            <span
                              className="text-xs text-zinc-500"
                              aria-disabled="true"
                            >
                              {say(action.label)}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </section>
          </div>

          <div className="min-w-0 self-start lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto remix-studio-create-column">
            <RemixCreatePanel
              intent={intent}
              onIntentChange={handleIntentChange}
              aiSide={createAiSide}
              onAiSideChange={setCreateAiSide}
              parts={partsModel}
              lyria4Pilot={
                <RemixLyria4PilotPanel
                  model={lyria4PilotModel}
                  locked={published}
                />
              }
              prompt={edits.prompt}
              onPromptChange={(prompt) =>
                setEdits((prev) => ({ ...prev, prompt }))
              }
              presets={presetsForMode(edits.mode)}
              activePresetLabel={activePresetLabel(edits.mode, edits.prompt)}
              replaceStemOptions={replaceStemOptions}
              replaceStemId={edits.aiTarget.stemId}
              onReplaceStemChange={handleReplaceStemChange}
              recipes={recipes}
              onApplyRecipe={handleApplyRecipe}
              effects={edits.effects}
              onApplyVibe={handleApplyVibe}
              onMasterFxChange={handleMasterFxChange}
              onPitchChange={handlePitchChange}
              tempoKeyPreview={{
                ...transport.stretch,
                onRetry: transport.retryStretch,
              }}
              structureOptions={structureOptions}
              onApplyStructure={handleApplyStructure}
              describeContext={describeContext}
              onApplyEdits={handleApplyDescribedEdits}
              describeState={describeState}
              onDescribeStateChange={setDescribeState}
              beat={edits.beat}
              beatAvailable={beatAvailable}
              onBeatChange={handleBeatChange}
              {...(proAllowed && proMode && edits.mode === "stem_mix"
                ? { renderStems: { checked: renderStems, onChange: setRenderStems } }
                : {})}
              primary={{
                label: generateLabel,
                enabled: generateAvailability.enabled,
                reason: sayOrNull(generateAvailability.reason),
                busy: generating || generationActive,
                onClick: () => void handleGenerate(),
              }}
              creditMeter={
                <>
                  <CreditBalanceMeter
                    variant="inline"
                    balance={credits}
                    priceCentsPer30s={credits?.priceCentsPer30s ?? null}
                    onRequestCredits={handleRequestCredits}
                    requesting={creditRequestState === "sending"}
                  />
                  <UsageLimitMeter variant="inline" limit={draftLimit} />
                </>
              }
              attribution={
                // Stability AI Community License §IV(a) attribution (#1342):
                // server-driven, shown only when the active provider needs it.
                <RemixGenerationAttributionBadge
                  attribution={eligibility?.generationAttribution}
                />
              }
              locked={published}
            />
          </div>
          <div className="min-w-0 self-start lg:col-start-1 lg:row-start-2 remix-studio-drafts-column">
            {draftsSection}
          </div>
        </div>
        )}
      </div>

      <LicenseRequestDialog
        open={askReleaseOpen}
        onClose={() => setAskReleaseOpen(false)}
        trackId={exportAskSource.trackId}
        trackTitle={exportAskSource.trackTitle}
        kind="release_outside"
      />
      <ConfirmDialog
        isOpen={confirmPublishOpen}
        title={t("editor.publishAsk")}
        message={publishConfirmMessage({
          title: edits.title.trim() || project.title,
          source: project.source,
          secondarySource: project.secondarySource ?? null,
          grounding: groundingDescription(project.generationMetadata),
        })
          .split("\n\n")
          .map((line) => say(line))
          .join("\n\n")}
        confirmLabel={publishing ? t("editor.publishing") : t("editor.publishConfirm")}
        cancelLabel={t("editor.keepPrivate")}
        onConfirm={() => handlePublish()}
        onCancel={() => setConfirmPublishOpen(false)}
      />
      <ConfirmDialog
        isOpen={confirmResetOpen}
        title={say(RESET_ORIGINAL_CONFIRM_TITLE)}
        message={say(RESET_ORIGINAL_CONFIRM_MESSAGE)}
        confirmLabel={t("editor.reset")}
        cancelLabel={t("editor.keepChanges")}
        variant="warning"
        onConfirm={handleResetToOriginal}
        onCancel={() => setConfirmResetOpen(false)}
      />
      <ConfirmDialog
        isOpen={confirmDeleteJobId !== null}
        title={t(DELETE_VERSION_CONFIRM_TITLE)}
        message={t(DELETE_VERSION_CONFIRM_MESSAGE)}
        confirmLabel={t("editor.deleteVersion")}
        cancelLabel={t("editor.keepIt")}
        variant="danger"
        onConfirm={() => {
          if (confirmDeleteJobId) void handleDeleteVersion(confirmDeleteJobId);
        }}
        onCancel={() => setConfirmDeleteJobId(null)}
      />
      <ConfirmDialog
        isOpen={confirmRemovePartId !== null}
        title={t("editor.removeLaneAsk", { partLaneName: partLaneName(
            edits.parts?.parts.find((part) => part.id === confirmRemovePartId)?.role ??
              "part",
          ) })}
        message={say(REMOVE_PART_CONFIRM_MESSAGE)}
        confirmLabel={t("editor.removeLane")}
        cancelLabel={t("editor.keepIt")}
        variant="warning"
        onConfirm={() => {
          if (confirmRemovePartId) handleRemovePart(confirmRemovePartId);
        }}
        onCancel={() => setConfirmRemovePartId(null)}
      />
      <ConfirmDialog
        isOpen={confirmDeleteTakeId !== null}
        title={say(DELETE_TAKE_CONFIRM_TITLE)}
        message={say(DELETE_TAKE_CONFIRM_MESSAGE)}
        confirmLabel={t("editor.deleteTake")}
        cancelLabel={t("editor.keepIt")}
        variant="danger"
        onConfirm={() => {
          if (confirmDeleteTakeId) void handleDeleteTake(confirmDeleteTakeId);
        }}
        onCancel={() => setConfirmDeleteTakeId(null)}
      />
    </div>
    </RemixDescribeAssistContext.Provider>
  );
}
