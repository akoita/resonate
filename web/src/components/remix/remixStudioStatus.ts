import { snapshotSlotForKey, type SnapshotSlot } from "./remixSnapshots";
import type {
  RemixEligibilityResponse,
  RemixGenerationMetadata,
  RemixProjectAvailableStem,
  RemixProjectSource,
  RemixSectionGrid,
  RemixStemTransform,
} from "../../lib/api";
import { remixDraftOutputUri } from "../../lib/remixAudioPreview";
import type { RemixStructureBlock } from "../../lib/remixStructure";
import { sectionColumnLabels } from "./remixLaneModel";
import type { ProjectEdits } from "./remixStudioEdits";

/** Maps apiRequest error messages ("API <status>: ...") to a load state. */
export function classifyProjectLoadError(
  message: string,
): "forbidden" | "missing" | "error" {
  if (message.startsWith("API 403:")) return "forbidden";
  if (message.startsWith("API 404:")) return "missing";
  return "error";
}

export function describeSourceRights(source: RemixProjectSource): {
  label: string;
  tone: "ok" | "warning";
} {
  if (source.contentStatus !== "clean") {
    return { label: "Source under review", tone: "warning" };
  }
  if (source.rightsRoute === "TRUSTED_FAST_PATH") {
    return { label: "Rights verified · trusted source", tone: "ok" };
  }
  if (source.rightsRoute === "STANDARD_ESCROW") {
    return { label: "Rights verified · standard", tone: "ok" };
  }
  return { label: "Rights state restricted", tone: "warning" };
}

/** The studio action for a sibling stem that isn't in the session yet (#1312). */
export type AvailableStemAction =
  | { kind: "add"; label: string }
  | { kind: "license"; label: string; href: string | null }
  | { kind: "blocked"; label: string };

export function describeAvailableStemAction(
  stem: RemixProjectAvailableStem,
): AvailableStemAction {
  if (stem.addable) {
    return { kind: "add", label: "Add to session" };
  }
  if (stem.remixable === false) {
    return { kind: "blocked", label: "Minted without remix rights" };
  }
  if (!stem.licensed) {
    return {
      kind: "license",
      label: "Get remix license",
      // The stem page is the remix-tier buy surface (#1141/#1306).
      href: stem.tokenId ? `/stem/${stem.tokenId}` : null,
    };
  }
  // Licensed and remixable but the source itself is blocked right now
  // (consent flip, quarantine) — the same state that gates generation.
  return { kind: "blocked", label: "Source is not remixable right now" };
}

/** Reset confirm copy (#1910). */
export const RESET_ORIGINAL_CONFIRM_TITLE = "Reset to the original?";
export const RESET_ORIGINAL_CONFIRM_MESSAGE =
  "This clears your effects, song shape, beat, AI parts and stem changes. Your drafts are kept.";

/** Remove-lane confirm copy (#1901): the take stays in the tray. */
export const REMOVE_PART_CONFIRM_MESSAGE =
  "The lane leaves your remix. Its take stays in the takes list, so you can add it back.";

/** "Reset to original" availability (#1910): locked, already there, or on. */
export function describeResetAvailability(input: {
  published: boolean;
  original: boolean;
}): { enabled: boolean; reason: string | null } {
  if (input.published) {
    return { enabled: false, reason: "Published remixes are locked" };
  }
  if (input.original) {
    return { enabled: false, reason: "Already the original" };
  }
  return { enabled: true, reason: null };
}

/** Footer save-state copy; pure so the title/dirty interplay is testable. */
export function saveStatusLabel(input: {
  saving: boolean;
  dirty: boolean;
  titleBlank: boolean;
  /** The last autosave failed and nothing changed since (#1879). */
  error?: boolean;
}): string {
  if (input.saving) return "Saving...";
  if (input.error) return "Couldn't save your changes.";
  if (input.titleBlank) return "Title is required";
  if (input.dirty) return "Unsaved changes";
  return "All changes saved";
}

/** Gate copy while autosave catches up with the latest edits (#1879). */
export const SAVING_LATEST_CHANGES_REASON = "Saving your latest changes…";

/** Idle time after the last edit before the studio autosaves (#1879). */
export const AUTOSAVE_DELAY_MS = 800;

/**
 * Whether an autosave should be scheduled (#1879): only real, valid changes
 * on an editable project, one request at a time, and not after a failure
 * until the user edits again or retries.
 */
export function shouldAutosave(input: {
  dirty: boolean;
  titleBlank: boolean;
  saving: boolean;
  published: boolean;
  blocked: boolean;
}): boolean {
  return (
    input.dirty &&
    !input.titleBlank &&
    !input.saving &&
    !input.published &&
    !input.blocked
  );
}

export type StudioShortcutAction =
  | { kind: "toggle_playback" }
  | { kind: "toggle_mute"; stemId: string }
  | { kind: "toggle_solo"; stemId: string }
  | { kind: "clear_loop" }
  | { kind: "hold_original" }
  | { kind: "undo" }
  | { kind: "redo" }
  | { kind: "recall_snapshot"; slot: SnapshotSlot };

/** Input types that take no typed text, where Ctrl/Cmd+Z can mean the studio's undo. */
const SHORTCUT_NON_TEXT_INPUTS = new Set(["range", "checkbox", "radio", "button", "submit", "reset"]);

const SHORTCUT_TEXT_ENTRY_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const SHORTCUT_NATIVE_ACTIVATION_TAGS = new Set(["BUTTON", "A"]);

/**
 * Studio keyboard shortcuts (#1879): Space plays/stops, M/S mute/solo the
 * focused lane row, Escape clears the loop. Never fires with modifiers, while
 * typing, or (for Space) on a focused button/link that Space activates.
 */
export function studioShortcutAction(input: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat: boolean;
  /** Upper-case tagName of the event target. */
  targetTag: string | null;
  targetEditable: boolean;
  /** `data-stem-id` of the lane row holding focus, if any. */
  focusedStemId: string | null;
  published: boolean;
  /** `type` of a focused INPUT; a slider or switch isn't text entry (#2942). */
  targetInputType?: string | null;
  shiftKey?: boolean;
}): StudioShortcutAction | null {
  const tag = input.targetTag?.toUpperCase() ?? null;
  // Undo / redo (#2942): Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y; never while typing.
  if ((input.ctrlKey || input.metaKey) && !input.altKey) {
    const typing =
      input.targetEditable ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      (tag === "INPUT" && !SHORTCUT_NON_TEXT_INPUTS.has((input.targetInputType ?? "text").toLowerCase()));
    if (typing || input.published) return null;
    const key = input.key.toLowerCase();
    if (key === "z") return { kind: input.shiftKey ? "redo" : "undo" };
    if (key === "y" && input.ctrlKey && !input.shiftKey) return { kind: "redo" };
    return null;
  }
  if (input.ctrlKey || input.metaKey || input.altKey) return null;
  if (input.targetEditable || (tag && SHORTCUT_TEXT_ENTRY_TAGS.has(tag))) {
    return null;
  }
  switch (input.key) {
    case " ":
    case "Spacebar":
      if (input.repeat) return null;
      if (tag && SHORTCUT_NATIVE_ACTIVATION_TAGS.has(tag)) return null;
      return { kind: "toggle_playback" };
    case "m":
    case "M":
      if (input.repeat || input.published || !input.focusedStemId) return null;
      return { kind: "toggle_mute", stemId: input.focusedStemId };
    case "s":
    case "S":
      if (input.repeat || !input.focusedStemId) return null;
      return { kind: "toggle_solo", stemId: input.focusedStemId };
    case "Escape":
      return { kind: "clear_loop" };
    case "o":
    case "O":
      // Hold O to hear the original (#2947); the key-up lets go.
      if (input.repeat) return null;
      return { kind: "hold_original" };
    default: {
      // Keys 1 to 4 recall snapshots A to D (#2943).
      const slot = snapshotSlotForKey(input.key);
      if (slot && !input.repeat && !input.published) return { kind: "recall_snapshot", slot };
      return null;
    }
  }
}

/**
 * Transport loop chip copy, named like the lane ruler (#1879). The loop is
 * on a timeline block (#1899): with `blocks`, it is named after the block's
 * source section.
 */
export function transportLoopLabel(
  grid: RemixSectionGrid,
  blockIndex: number,
  blocks?: RemixStructureBlock[] | null,
): string | null {
  const section = blocks ? blocks[blockIndex]?.section : blockIndex;
  if (section === undefined) return null;
  const label = sectionColumnLabels(grid)[section];
  if (label === undefined) return null;
  if (grid.kind !== "bars") return `Looping ${label}`;
  return label === "Pickup" ? "Looping the pickup" : `Looping bar ${label}`;
}

/**
 * Whether the Generate button is actionable, and the honest reason when it
 * is not (#1162). Prompt-based modes only; stem_mix drafts are arranged in
 * the studio, and pretending a text prompt regenerates the mix would
 * misrepresent the result.
 */
export function describeGenerateAvailability(input: {
  mode: string;
  prompt: string;
  saving: boolean;
  dirty: boolean;
  generating: boolean;
  generationActive?: boolean;
}): { enabled: boolean; reason: string | null } {
  if (input.generationActive) {
    return {
      enabled: false,
      reason: "Generation is already queued for this draft.",
    };
  }
  // stem_mix renders the arranged stems server-side (#1189) — no prompt,
  // no AI. Prompted modes still require direction.
  if (input.mode !== "stem_mix" && input.prompt.trim() === "") {
    return {
      enabled: false,
      reason: "Write a prompt first — generation follows your direction.",
    };
  }
  // Autosave (#1879) settles dirty edits within a second.
  if (input.dirty) {
    return { enabled: false, reason: SAVING_LATEST_CHANGES_REASON };
  }
  if (input.saving || input.generating) {
    return { enabled: false, reason: null };
  }
  return { enabled: true, reason: null };
}

/** Studio AI-target selection (#1316): whole track, new layer, or replace. */
export type AiTargetKind = "whole" | "add_layer" | "replace_stem";

/**
 * Client-side transform resolution for Generate. Returns the request payload
 * or the honest reason the button is not actionable yet; the server re-runs
 * its own validation regardless.
 */
export function stemTransformForGenerate(
  kind: AiTargetKind,
  stemId: string | null,
  stems: Array<{ stemId: string }>,
  edits: ProjectEdits,
): {
  transform?: { kind: "replace_stem" | "add_layer"; stemId?: string };
  problem?: string;
} {
  if (kind === "whole") return {};
  if (kind === "add_layer") return { transform: { kind: "add_layer" } };
  if (!stemId || !stems.some((stem) => stem.stemId === stemId)) {
    return { problem: "Pick the stem to replace first." };
  }
  const bedHasAudio = stems.some(
    (stem) =>
      stem.stemId !== stemId && !(edits.stems[stem.stemId]?.muted ?? false),
  );
  if (!bedHasAudio) {
    return {
      problem:
        "Replacing this stem would leave nothing to condition on — unmute another stem first.",
    };
  }
  return { transform: { kind: "replace_stem", stemId } };
}

/** Honest description of a completed transform for the draft panel (#1316). */
export function describeStemTransform(
  transform: RemixStemTransform | undefined,
): string | null {
  if (!transform) return null;
  if (transform.kind === "replace_stem") {
    const label = transform.stemLabel?.trim() || "stem";
    return `AI ${label} replacement — generated to take the ${label}'s place over your other stems.`;
  }
  return "New AI layer — generated to sit on top of your arranged stems.";
}

/**
 * What a draft is, in a few words (#1320/#1879): the targeted transform when
 * there is one, a stem-mix render, or an AI draft. A queued job has no
 * grounding yet, so its mode tells a stem-mix render apart. Cost and time
 * are rendered separately by the drafts panel.
 */
export function draftKindLabel(
  grounding: string | null | undefined,
  transform: RemixStemTransform | null | undefined,
  mode?: string | null,
): string {
  if (transform?.kind === "replace_stem") {
    return `AI ${transform.stemLabel?.trim() || "stem"} replacement`;
  }
  if (transform?.kind === "add_layer") return "AI layer added";
  if (grounding === "stem_audio") return "Stem mix render";
  if (!grounding && mode === "stem_mix") return "Stem mix render";
  return "AI draft";
}

/** Toast copy per normalized provider error code (#1162). */
export function generationErrorMessage(code: string, message: string): string {
  switch (code) {
    case "provider_disabled":
      return "AI generation is not enabled on this environment yet.";
    case "provider_rejected":
      return "The provider rejected this prompt. Adjust it and try again.";
    case "insufficient_credits":
    case "payment_required":
      return "You're out of generation credits. Request a top-up from an operator and try again.";
    case "invalid_input":
    case "provider_unavailable":
    // The transport strips the normalized code but keeps the server's
    // human-readable message — show it rather than a generic fallback.
    case "server_message":
      return message;
    default:
      return "Generation failed. Please try again later.";
  }
}

export function remixGenerationStatus(
  metadata: RemixGenerationMetadata | null,
): RemixGenerationMetadata["status"] | null {
  const status = metadata?.status;
  return status === "pending" ||
    status === "processing" ||
    status === "completed" ||
    status === "failed"
    ? status
    : null;
}

export function remixGenerationIsActive(
  metadata: RemixGenerationMetadata | null,
): boolean {
  const status = remixGenerationStatus(metadata);
  return status === "pending" || status === "processing";
}

export function remixGenerationPlayableOutputUri(
  metadata: RemixGenerationMetadata | null,
): string | null {
  const status = remixGenerationStatus(metadata);
  if (status && status !== "completed") return null;
  return remixDraftOutputUri(metadata);
}

/**
 * Honest draft provenance (#1181): says exactly what of the source audio
 * shaped the draft, including the prompt-only case where nothing did.
 */
export function groundingDescription(
  metadata: RemixGenerationMetadata | null,
): string | null {
  if (!metadata?.grounding) return null;
  switch (metadata.grounding) {
    case "stem_audio":
      return "High-fidelity stem render: the draft contains the licensed source audio with normalized headroom while preserving your relative gain choices.";
    case "stem_plus_ai":
      return "Your licensed stems plus AI-generated layers: the source audio stays in the draft, with generated additions combined in one normalized final mix.";
    case "audio_conditioned":
      return "AI draft conditioned on your stem audio — the model heard the arranged stems, but the output is draft quality, not a master.";
    case "feature_conditioned": {
      const hints = metadata.sourceFeatureHints;
      const measured = [
        hints?.bpm ? `${hints.bpm} BPM` : null,
        hints?.key ?? null,
      ]
        .filter(Boolean)
        .join(", ");
      return `AI-generated from your prompt, matched to the stems' measured ${
        measured || "tempo and key"
      }. The model does not hear the source audio.`;
    }
    case "prompt_only":
      return "AI-generated from your prompt only — not derived from the source audio. (The source stems have no measured features yet.)";
    default:
      return null;
  }
}

export function remixGenerationFailureMessage(
  metadata: RemixGenerationMetadata | null,
): string | null {
  if (remixGenerationStatus(metadata) !== "failed") return null;
  return generationErrorMessage(
    metadata?.errorCode ?? "unknown",
    metadata?.errorMessage ?? "Generation failed. Please try again later.",
  );
}

/**
 * Whether "Publish on Resonate" is actionable, plus the honest reason when it
 * is not (#1196). Publishing re-checks eligibility server-side, but the studio
 * gates the button so a denied publish is explained before the round-trip:
 * only a completed, saved draft on an allowed source can publish.
 */
/** #2682: the source artist approves each version before it is shared. */
export const ARTIST_APPROVAL_NEEDED_REASON =
  "The artist approves remixes of their music before they are shared. Ask them to approve this version first.";

export function hasArtistApprovalLimit(
  eligibility: Pick<RemixEligibilityResponse, "limits"> | null | undefined,
): boolean {
  return Boolean(
    eligibility?.limits?.some((limit) => limit.code === "artist_approval_required"),
  );
}

export function describePublishAvailability(input: {
  status: string;
  generationStatus: RemixGenerationMetadata["status"] | null;
  hasDraftOutput: boolean;
  dirty: boolean;
  publishing: boolean;
  eligibility: RemixEligibilityResponse | null;
  hasKeptLyria4PilotTake?: boolean;
}): { enabled: boolean; reason: string | null; reasonCode: string } {
  if (input.status === "published") {
    return {
      enabled: false,
      reason: "This remix is already published on Resonate.",
      reasonCode: "publish_already_published",
    };
  }
  if (input.status !== "draft") {
    return {
      enabled: false,
      reason: "Only draft projects can be published.",
      reasonCode: "publish_not_draft",
    };
  }
  if (input.hasKeptLyria4PilotTake) {
    return {
      enabled: false,
      reason:
        "This project includes a kept Lyria 4 private pilot take. Pilot outputs stay private and cannot be published or exported.",
      reasonCode: "publish_lyria4_pilot_private",
    };
  }
  if (input.generationStatus !== "completed" || !input.hasDraftOutput) {
    return {
      enabled: false,
      reason:
        "Render or generate a draft and wait for it to finish before publishing.",
      reasonCode: "publish_needs_completed_draft",
    };
  }
  if (input.dirty) {
    return {
      enabled: false,
      reason: SAVING_LATEST_CHANGES_REASON,
      reasonCode: "publish_dirty",
    };
  }
  if (!input.eligibility) {
    return {
      enabled: false,
      reason: "Checking whether this source can be published…",
      reasonCode: "publish_eligibility_loading",
    };
  }
  if (
    input.eligibility.allowed &&
    !input.eligibility.allowedActions.includes("publish_resonate") &&
    hasArtistApprovalLimit(input.eligibility)
  ) {
    return {
      enabled: false,
      reason: ARTIST_APPROVAL_NEEDED_REASON,
      reasonCode: "publish_needs_artist_approval",
    };
  }
  if (
    !input.eligibility.allowed ||
    !input.eligibility.allowedActions.includes("publish_resonate")
  ) {
    return {
      enabled: false,
      reason:
        "Publishing isn't allowed for this source right now. Its rights or consent state may have changed.",
      reasonCode: "publish_not_allowed",
    };
  }
  if (input.publishing) {
    return { enabled: false, reason: null, reasonCode: "publish_in_progress" };
  }
  return { enabled: true, reason: null, reasonCode: "publish_available" };
}

// Export/download (#1323) is gated on the `export` action: the studio enables
// the button only when server eligibility grants it on top of a completed,
// saved draft. That right is no longer sold at a fixed price (#3133): people
// who hold it keep it, everyone else asks the artist from the locked button.
// The export_rights_required reason code stays the demand signal.
export const EXPORT_RIGHTS_REQUIRED_REASON =
  "Export is paused: releasing a remix outside Resonate will take the artist's agreement. Select this button to tell the artist you are interested. Your remix license covers private drafts and releasing on Resonate.";

/**
 * Whether "Export audio" is actionable, plus the honest reason and stable
 * analytics reasonCode when it is not (#1323). Mirrors describePublishAvailability
 * but gates on the `export` action (by request to the artist, #3133). The
 * export_rights_required code is the demand signal for the locked state.
 */
export function describeExportAvailability(input: {
  status: string;
  generationStatus: RemixGenerationMetadata["status"] | null;
  hasDraftOutput: boolean;
  dirty: boolean;
  exporting: boolean;
  eligibility: RemixEligibilityResponse | null;
  hasKeptLyria4PilotTake?: boolean;
}): { enabled: boolean; reason: string | null; reasonCode: string } {
  if (input.status !== "draft") {
    return {
      enabled: false,
      reason: "Only draft projects can be exported.",
      reasonCode: "export_not_draft",
    };
  }
  if (input.hasKeptLyria4PilotTake) {
    return {
      enabled: false,
      reason:
        "This project includes a kept Lyria 4 private pilot take. Pilot outputs stay private and cannot be published or exported.",
      reasonCode: "export_lyria4_pilot_private",
    };
  }
  if (input.generationStatus !== "completed" || !input.hasDraftOutput) {
    return {
      enabled: false,
      reason:
        "Render or generate a draft and wait for it to finish before exporting.",
      reasonCode: "export_needs_completed_draft",
    };
  }
  if (input.dirty) {
    return {
      enabled: false,
      reason: SAVING_LATEST_CHANGES_REASON,
      reasonCode: "export_dirty",
    };
  }
  if (!input.eligibility) {
    return {
      enabled: false,
      reason: "Checking whether this source can be exported…",
      reasonCode: "export_eligibility_loading",
    };
  }
  if (
    input.eligibility.allowed &&
    !input.eligibility.allowedActions.includes("export") &&
    hasArtistApprovalLimit(input.eligibility)
  ) {
    return {
      enabled: false,
      reason: ARTIST_APPROVAL_NEEDED_REASON,
      reasonCode: "export_needs_artist_approval",
    };
  }
  if (
    !input.eligibility.allowed ||
    !input.eligibility.allowedActions.includes("export")
  ) {
    // The honest locked state: a valid remix license without the export right.
    // On a mashup (#2560) name the track whose license stops the export.
    const blocking = input.eligibility.sources?.find(
      (source) => !source.allowedActions.includes("export"),
    );
    return {
      enabled: false,
      reason: blocking
        ? `Track ${blocking.role === "secondary" ? "B" : "A"} needs the artist's agreement to export.`
        : EXPORT_RIGHTS_REQUIRED_REASON,
      reasonCode: "export_rights_required",
    };
  }
  if (input.exporting) {
    return { enabled: false, reason: null, reasonCode: "export_in_progress" };
  }
  return { enabled: true, reason: null, reasonCode: "export_available" };
}

/**
 * Confirm-dialog body stating exactly what becomes public: the title, the
 * source attribution, and the honest AI-provenance label (#1194 copy).
 */
export function publishConfirmMessage(input: {
  title: string;
  source: RemixProjectSource;
  /** Mashups (#2560): the second source, credited after the first. */
  secondarySource?: RemixProjectSource | null;
  grounding: string | null;
}): string {
  const credit = (source: RemixProjectSource) =>
    `"${source.trackTitle}"${source.artistName ? ` by ${source.artistName}` : ""}`;
  const attribution = input.secondarySource
    ? `Mashup of ${credit(input.source)} and ${credit(input.secondarySource)}.`
    : `Remix of ${credit(input.source)}.`;
  const lines = [
    `Publishing makes “${input.title}” a public remix release on Resonate.`,
    attribution,
  ];
  if (input.grounding) lines.push(input.grounding);
  lines.push(
    "Anyone on Resonate will be able to find and play it. You won't be able to edit the draft afterward.",
  );
  return lines.join("\n\n");
}
