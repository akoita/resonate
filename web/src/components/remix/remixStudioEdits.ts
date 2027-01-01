import type { RemixProject, RemixProjectPatch, RemixSectionGrid } from "../../lib/api";
import type { PreviewBeat, PreviewPartTimeline, PreviewStemState } from "../../lib/remixAudioPreview";
import {
  activeIntervalsFromSections,
  arrangementPayload,
  parseArrangementSections,
} from "../../lib/remixArrangement";
import { isFullMixStemType } from "../../lib/remixStems";
import {
  beatBlocksAfterStructureEdit,
  beatGridAvailable,
  isBeatPickupSection,
  normalizeRemixBeat,
  sameRemixBeat,
  type RemixBeatRecipe,
} from "../../lib/remixBeat";
import type { RemixDescribeEdits } from "../../lib/remixDescribe";
import {
  normalizeRemixParts,
  partIdFromLaneId,
  partLaneId,
  partLaneMasks,
  partLengthSeconds,
  partPlacementSpans,
  withPartBlocks,
  withPartLaneMasks,
  type RemixPartRole,
  type RemixParts,
} from "../../lib/remixParts";
import { normalizeRemixFx, sameRemixFx, type RemixFxRecipe } from "../../lib/remixFx";
import {
  gateIntervalsForBlocks,
  normalizeRemixStructure,
  remapToStructure,
  sameRemixStructure,
  structureEditState,
  structureTimeline,
  type RemixBlockMasks,
  type RemixStructure,
  type RemixStructureEditResult,
  type RemixStructureEditState,
  type RemixStructureTimeline,
} from "../../lib/remixStructure";
import type { LanePart } from "./remixLaneModel";
import { PART_PICKUP_REASON, partLaneName, partTakeNumber } from "./RemixPartsSection";
import type { TransportPart } from "./useRemixTransport";
import type { AiTargetKind } from "./remixStudioStatus";

export type StemEdit = {
  gainDb: number | null;
  muted: boolean;
  /**
   * On/off mask (#1314), indexed by timeline BLOCK (#1899); without a
   * structure the blocks are the grid's sections. null = every block on.
   */
  sections: boolean[] | null;
};

export type ProjectEdits = {
  title: string;
  prompt: string;
  mode: string;
  stems: Record<string, StemEdit>;
  /** Studio AI intent (#1882), saved with the project; whole = default. */
  aiTarget: AiTargetEdit;
  /** Effects recipe `remix-fx/v2` (#1897, #1898), normalized; null = untouched. */
  effects: RemixFxRecipe | null;
  /**
   * Structure recipe `remix-structure/v1` (#1899), normalized against the
   * grid; null = the original order.
   */
  structure: RemixStructure | null;
  /**
   * Beat recipe `remix-beat/v1` (#1902), normalized against the block
   * count (a stale `blocks` list is null = every block); null = no beat.
   */
  beat: RemixBeatRecipe | null;
  /**
   * AI part lanes `remix-parts/v1` (#1901), normalized against the block
   * count (a stale `blocks` list reads as every block); null = no parts.
   */
  parts: RemixParts | null;
};

export type AiTargetEdit = { kind: AiTargetKind; stemId: string | null };

const AI_TARGET_KINDS: ReadonlySet<string> = new Set([
  "whole",
  "add_layer",
  "replace_stem",
]);

/**
 * Normalizes a saved AI target (#1882): absent or unknown kinds become the
 * whole track, only replace_stem keeps a stem, and a stem that is no longer
 * in the project is dropped.
 */
export function normalizeAiTarget(
  target: unknown,
  stems: Array<{ stemId: string }>,
): AiTargetEdit {
  if (!target || typeof target !== "object") {
    return { kind: "whole", stemId: null };
  }
  const { kind, stemId } = target as { kind?: unknown; stemId?: unknown };
  if (typeof kind !== "string" || !AI_TARGET_KINDS.has(kind)) {
    return { kind: "whole", stemId: null };
  }
  if (kind !== "replace_stem") {
    return { kind: kind as AiTargetKind, stemId: null };
  }
  const validStem =
    typeof stemId === "string" && stems.some((stem) => stem.stemId === stemId);
  return { kind: "replace_stem", stemId: validStem ? stemId : null };
}

/**
 * A project's normalized structure (#1899) and its block count: the
 * structure's blocks, else the grid's sections (0 without a grid).
 */
export function projectStructure(
  project: Pick<RemixProject, "sectionGrid" | "structure">,
): { structure: RemixStructure | null; blockCount: number } {
  const sectionCount = project.sectionGrid?.sections.length ?? 0;
  const structure =
    sectionCount > 0
      ? normalizeRemixStructure(project.structure, sectionCount)
      : null;
  return { structure, blockCount: structure?.blocks.length ?? sectionCount };
}

/** Block count of edits on a grid: the structure's blocks, else the sections. */
export function editBlockCount(
  sectionCount: number,
  structure: RemixStructure | null | undefined,
): number {
  if (sectionCount <= 0) return 0;
  return structure?.blocks.length ?? sectionCount;
}

export function initialEdits(project: RemixProject): ProjectEdits {
  // Masks are indexed by block (#1899), so they parse against the block count.
  const { structure, blockCount } = projectStructure(project);
  const stems: Record<string, StemEdit> = {};
  for (const stem of project.stems) {
    stems[stem.stemId] = {
      gainDb: stem.gainDb,
      muted: stem.muted,
      sections:
        blockCount > 0
          ? parseArrangementSections(stem.arrangement, blockCount)
          : null,
    };
  }
  return {
    title: project.title,
    prompt: project.prompt ?? "",
    mode: project.mode,
    stems,
    aiTarget: normalizeAiTarget(project.aiTarget, project.stems),
    effects: normalizeRemixFx(
      project.effects,
      project.stems.map((stem) => stem.stemId),
    ),
    structure,
    beat: normalizeRemixBeat(project.beat, blockCount > 0 ? blockCount : null),
    parts: normalizeRemixParts(project.parts ?? null, blockCount > 0 ? blockCount : null),
  };
}

/**
 * Computes the minimal PATCH payload between the persisted project and the
 * local edits. Returns an empty object when nothing changed, which doubles
 * as the dirty-state check.
 */
export function buildProjectPatch(
  project: RemixProject,
  edits: ProjectEdits,
): RemixProjectPatch {
  const patch: RemixProjectPatch = {};
  const title = edits.title.trim();
  if (title && title !== project.title) {
    patch.title = title;
  }
  const prompt = edits.prompt.trim() === "" ? null : edits.prompt;
  if (prompt !== (project.prompt ?? null)) {
    patch.prompt = prompt;
  }
  if (edits.mode !== project.mode) {
    patch.mode = edits.mode;
  }
  const savedTarget = normalizeAiTarget(project.aiTarget, project.stems);
  const editTarget = normalizeAiTarget(edits.aiTarget, project.stems);
  if (
    savedTarget.kind !== editTarget.kind ||
    savedTarget.stemId !== editTarget.stemId
  ) {
    // null clears back to the whole-track default server-side (#1882).
    patch.aiTarget =
      editTarget.kind === "whole"
        ? null
        : { kind: editTarget.kind, stemId: editTarget.stemId };
  }
  const projectStemIds = project.stems.map((stem) => stem.stemId);
  if (!sameRemixFx(project.effects, edits.effects, projectStemIds)) {
    // null clears the recipe server-side (#1897).
    patch.effects = normalizeRemixFx(edits.effects, projectStemIds);
  }
  const sectionCount = project.sectionGrid?.sections.length ?? 0;
  const editStructure = edits.structure ?? null;
  if (
    sectionCount > 0 &&
    !sameRemixStructure(project.structure, editStructure, sectionCount)
  ) {
    // null restores the original order server-side (#1899); the remapped
    // masks travel in the same PATCH and are validated against it.
    patch.structure = normalizeRemixStructure(editStructure, sectionCount);
  }
  // Persisted masks read against the PERSISTED block count; one of another
  // length counts as null (fail-open, like the render).
  const persistedBlockCount = projectStructure(project).blockCount;
  const nextBlockCount = editBlockCount(
    sectionCount,
    normalizeRemixStructure(editStructure, sectionCount),
  );
  const stemPatches: NonNullable<RemixProjectPatch["stems"]> = [];
  for (const stem of project.stems) {
    const edit = edits.stems[stem.stemId];
    if (!edit) continue;
    const stemPatch: {
      stemId: string;
      gainDb?: number | null;
      muted?: boolean;
      arrangement?: unknown;
    } = {
      stemId: stem.stemId,
    };
    if (edit.gainDb !== stem.gainDb) {
      stemPatch.gainDb = edit.gainDb;
    }
    if (edit.muted !== stem.muted) {
      stemPatch.muted = edit.muted;
    }
    if (sectionCount > 0) {
      const persisted = parseArrangementSections(
        stem.arrangement,
        persistedBlockCount,
      );
      if (!sameSections(edit.sections, persisted)) {
        // null clears back to the always-on default server-side (#1314).
        stemPatch.arrangement =
          edit.sections === null ? null : arrangementPayload(edit.sections);
      } else if (
        patch.structure !== undefined &&
        edit.sections === null &&
        stem.arrangement != null &&
        (persisted === null ||
          parseArrangementSections(stem.arrangement, nextBlockCount) === null)
      ) {
        // A structure change clears a stale persisted mask (#1899): one that
        // fits neither the old nor the new block count must not come back
        // to life when the block count happens to match its length.
        stemPatch.arrangement = null;
      }
    }
    if (
      stemPatch.gainDb !== undefined ||
      stemPatch.muted !== undefined ||
      "arrangement" in stemPatch
    ) {
      stemPatches.push(stemPatch);
    }
  }
  if (stemPatches.length > 0) {
    patch.stems = stemPatches;
  }
  // Beat (#1902): the whole normalized recipe, or null to remove it. Its
  // blocks read against the persisted vs the edited block count.
  const beatCount = (count: number) => (sectionCount > 0 ? count : null);
  const persistedBeat = normalizeRemixBeat(
    project.beat,
    beatCount(persistedBlockCount),
  );
  const editBeat = normalizeRemixBeat(edits.beat ?? null, beatCount(nextBlockCount));
  if (!sameRemixBeat(persistedBeat, editBeat)) {
    patch.beat = editBeat;
  } else if (
    editBeat &&
    patch.structure !== undefined &&
    editBeat.blocks === null &&
    Array.isArray(project.beat?.blocks)
  ) {
    // A structure change clears a stale persisted beat mask, like a stem's.
    patch.beat = editBeat;
  }
  // AI parts (#1901): the whole normalized recipe, or null to remove every
  // part; blocks read like the beat's. A structure change sends the
  // remapped blocks in the same PATCH.
  const persistedParts = normalizeRemixParts(
    project.parts ?? null,
    beatCount(persistedBlockCount),
  );
  const editParts = normalizeRemixParts(edits.parts ?? null, beatCount(nextBlockCount));
  if (JSON.stringify(persistedParts) !== JSON.stringify(editParts)) {
    patch.parts = editParts;
  } else if (
    editParts &&
    patch.structure !== undefined &&
    (project.parts?.parts ?? []).some((part) => Array.isArray(part.blocks))
  ) {
    patch.parts = editParts;
  }
  return patch;
}

function sameSections(
  left: boolean[] | null,
  right: boolean[] | null,
): boolean {
  if (left === null || right === null) return left === right;
  return (
    left.length === right.length &&
    left.every((flag, index) => flag === right[index])
  );
}

/**
 * Full-mix stems that act as an A/B reference rather than a mixer channel:
 * summed with separated stems they double every part. A lone full-mix stem
 * (nothing separated yet) stays a normal channel.
 */
export function referenceStemIds(
  stems: Array<{ stemId: string; type: string }>,
): Set<string> {
  const hasSeparatedStem = stems.some((stem) => !isFullMixStemType(stem.type));
  if (!hasSeparatedStem) return new Set();
  return new Set(
    stems.filter((stem) => isFullMixStemType(stem.type)).map((stem) => stem.stemId),
  );
}

/**
 * Reference stems that are actually doubling the mix right now: unmuted in
 * the current edits while at least one separated stem is unmuted too. An
 * unmuted original over all-muted siblings (e.g. a session started from the
 * original's stem page) plays the track once — no doubling, no warning yet.
 */
export function doublingReferenceStemIds(
  stems: Array<{ stemId: string; type: string; muted: boolean }>,
  edits: Pick<ProjectEdits, "stems">,
): Set<string> {
  const references = referenceStemIds(stems);
  const audible = (stem: { stemId: string; muted: boolean }) =>
    !(edits.stems[stem.stemId]?.muted ?? stem.muted);
  const separatedAudible = stems.some(
    (stem) => !references.has(stem.stemId) && audible(stem),
  );
  if (!separatedAudible) return new Set();
  return new Set(
    stems
      .filter((stem) => references.has(stem.stemId) && audible(stem))
      .map((stem) => stem.stemId),
  );
}

/**
 * "Reset to original" (#1910): the edits that sound like the source track —
 * no effects, the original song shape, no beat, no AI parts (#1901, the
 * takes themselves are kept), and every separated stem
 * audible at 0 dB on every block. Full-mix reference stems stay exactly as
 * they are (muted, reference only). Title, prompt, mode and AI target are
 * not sound and are kept.
 */
export function originalEdits(
  edits: ProjectEdits,
  referenceIds: ReadonlySet<string>,
): ProjectEdits {
  const stems: Record<string, StemEdit> = {};
  for (const [stemId, edit] of Object.entries(edits.stems)) {
    stems[stemId] = referenceIds.has(stemId)
      ? edit
      : { muted: false, gainDb: null, sections: null };
  }
  return { ...edits, effects: null, structure: null, beat: null, parts: null, stems };
}

/**
 * Whether the edits already sound like the original (#1910): what
 * `originalEdits` produces, counting a 0 dB gain as no gain and an all-on
 * mask as no mask (they sound the same).
 */
export function editsAreOriginal(
  edits: ProjectEdits,
  referenceIds: ReadonlySet<string>,
): boolean {
  if (
    edits.effects !== null ||
    edits.structure !== null ||
    edits.beat !== null ||
    (edits.parts ?? null) !== null
  ) {
    return false;
  }
  return Object.entries(edits.stems).every(
    ([stemId, edit]) =>
      referenceIds.has(stemId) ||
      (!edit.muted &&
        (edit.gainDb === null || edit.gainDb === 0) &&
        (edit.sections === null || edit.sections.every(Boolean))),
  );
}

const KEY_VOTE_EXCLUDED_STEM_TYPES = new Set(["drums", "percussion"]);
const DEFAULT_KEY_VOTE_WEIGHT = 0.5;

/**
 * One project-level musical summary instead of per-stem chips that contradict
 * each other (#1184/#1318). Tempo comes only from the served bar grid (the
 * same tempo the arrangement uses); key is a confidence-weighted vote across
 * pitched stems — drums/percussion carry no reliable key. No measurement → no
 * claim.
 */
export function projectMusicalSummary(
  project: Pick<RemixProject, "sectionGrid" | "stems">,
): { bpm: number | null; key: string | null } {
  const grid = project.sectionGrid;
  const bpm =
    grid?.kind === "bars" &&
    typeof grid.bpm === "number" &&
    Number.isFinite(grid.bpm) &&
    grid.bpm > 0
      ? Math.round(grid.bpm)
      : null;

  const votes = new Map<string, number>();
  for (const stem of project.stems) {
    if (KEY_VOTE_EXCLUDED_STEM_TYPES.has(stem.type.trim().toLowerCase())) {
      continue;
    }
    const key = stem.audioFeatures?.key;
    if (!key?.tonic || !key.mode) continue;
    const weight =
      typeof key.confidence === "number" && Number.isFinite(key.confidence)
        ? key.confidence
        : DEFAULT_KEY_VOTE_WEIGHT;
    const label = `${key.tonic} ${key.mode}`;
    // Map insertion order keeps first-seen order for tie-breaking.
    votes.set(label, (votes.get(label) ?? 0) + weight);
  }
  let key: string | null = null;
  let best = -Infinity;
  for (const [label, total] of votes) {
    if (total > best) {
      best = total;
      key = label;
    }
  }
  return { bpm, key };
}

/**
 * What the studio says when attaching or conforming track B fails (#2560):
 * the server's rights denial names the source that blocks it.
 */
export function mashupErrorText(error: unknown, fallback: string): string {
  const body =
    error && typeof error === "object" && "details" in error
      ? (error as { details?: unknown }).details
      : null;
  const payload = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  if (payload?.code === "pro_required") {
    return "Mashups are a Pro tool, which this account can't use right now.";
  }
  const eligibility = payload?.eligibility as
    | { reasons?: Array<{ message?: string; sourceRole?: string }> }
    | undefined;
  const reason = eligibility?.reasons?.find((entry) => entry.message);
  if (reason?.message) {
    const who = reason.sourceRole === "secondary" ? "Track B: " : reason.sourceRole === "lead" ? "Track A: " : "";
    return `${who}${reason.message}`;
  }
  if (typeof payload?.message === "string" && payload.message) return payload.message;
  return fallback;
}

export function stemDisplayName(stem: {
  type: string;
  title: string | null;
}): string {
  if (stem.title) return stem.title;
  return stem.type.charAt(0).toUpperCase() + stem.type.slice(1);
}

/**
 * Tempo for tempo-synced echo (#1897): the served bar grid's bpm, unrounded
 * (the render uses the same value); null for time grids or no grid.
 */
export function effectsBpm(
  grid: RemixProject["sectionGrid"] | null | undefined,
): number | null {
  return grid?.kind === "bars" &&
    typeof grid.bpm === "number" &&
    Number.isFinite(grid.bpm) &&
    grid.bpm > 0
    ? grid.bpm
    : null;
}

/**
 * Edits after a successful save (#1879): untouched since the request
 * started → re-baseline on the saved project; otherwise keep what the user
 * typed meanwhile so it stays dirty and autosaves next.
 */
export function editsAfterSave(
  prev: ProjectEdits,
  snapshot: ProjectEdits,
  updated: RemixProject,
): ProjectEdits {
  return prev === snapshot ? initialEdits(updated) : prev;
}

/**
 * The output timeline for the current edits (#1899), computed locally so
 * unsaved structure edits play at once; null without a grid.
 */
export function editsTimeline(
  project: Pick<RemixProject, "sectionGrid">,
  edits: Pick<ProjectEdits, "structure">,
): RemixStructureTimeline | null {
  const grid = project.sectionGrid ?? null;
  if (!grid || grid.sections.length === 0) return null;
  const structure = normalizeRemixStructure(
    edits.structure ?? null,
    grid.sections.length,
  );
  return structureTimeline(grid, structure?.blocks ?? null);
}

/** Structure edit state (#1899) for the current edits: blocks + stem masks. */
export function structureEditStateFor(
  grid: RemixSectionGrid,
  edits: Pick<ProjectEdits, "structure" | "stems">,
): RemixStructureEditState {
  const masks: RemixBlockMasks = {};
  for (const [stemId, edit] of Object.entries(edits.stems)) {
    masks[stemId] = edit.sections;
  }
  return structureEditState(grid, edits.structure ?? null, masks);
}

/**
 * Applies a structure op's result (#1899) in one update: the new structure
 * plus every stem's remapped block mask.
 */
export function editsWithStructure(
  edits: ProjectEdits,
  result: RemixStructureEditResult,
  beatBlocks?: boolean[] | null,
  /** The AI parts with their remapped blocks (#1901); absent = unchanged. */
  parts?: RemixParts | null,
): ProjectEdits {
  const stems = { ...edits.stems };
  for (const [stemId, mask] of Object.entries(result.masks)) {
    const current = stems[stemId];
    if (current) stems[stemId] = { ...current, sections: mask };
  }
  const beat =
    edits.beat && beatBlocks !== undefined
      ? { ...edits.beat, blocks: beatBlocks }
      : edits.beat;
  return {
    ...edits,
    structure: result.structure,
    stems,
    beat,
    parts: parts !== undefined ? parts : (edits.parts ?? null),
  };
}

/**
 * Runs a structure op (#1899) on the current edits in one update: stem
 * masks, the beat's blocks (#1902) and every AI part's blocks (#1901) move
 * with their blocks — the beat's rule, applied to each part in the same
 * edit. The edits are returned unchanged when the op refuses.
 */
export function editsAfterStructureOp(
  edits: ProjectEdits,
  grid: RemixSectionGrid,
  run: (state: RemixStructureEditState) => RemixStructureEditResult | null,
): ProjectEdits {
  const state = structureEditStateFor(grid, edits);
  const parts = edits.parts ?? null;
  const outcome = beatBlocksAfterStructureEdit(
    { ...state, masks: { ...state.masks, ...partLaneMasks(parts, state.blocks.length) } },
    edits.beat?.blocks ?? null,
    run,
  );
  if (!outcome) return edits;
  const stemMasks: RemixBlockMasks = {};
  const partMasks: Record<string, boolean[] | null> = {};
  for (const [laneId, mask] of Object.entries(outcome.result.masks)) {
    if (partIdFromLaneId(laneId) !== null) partMasks[laneId] = mask;
    else stemMasks[laneId] = mask;
  }
  return editsWithStructure(
    edits,
    { ...outcome.result, masks: stemMasks },
    edits.beat ? outcome.blocks : undefined,
    parts ? withPartLaneMasks(parts, partMasks) : undefined,
  );
}

/**
 * The beat as the preview plays it (#1902): normalized against the edited
 * timeline's blocks and rendered over them; null without a beat, a bar
 * grid with a tempo, or a timeline.
 */
export function editsPreviewBeat(
  project: Pick<RemixProject, "sectionGrid">,
  edits: Pick<ProjectEdits, "structure" | "beat">,
): PreviewBeat | null {
  const grid = project.sectionGrid ?? null;
  if (!edits.beat || !grid || !beatGridAvailable(grid)) return null;
  const timeline = editsTimeline(project, edits);
  if (!timeline || timeline.segments.length === 0) return null;
  const recipe = normalizeRemixBeat(edits.beat, timeline.segments.length);
  if (!recipe) return null;
  return { recipe, grid, segments: timeline.segments };
}

/**
 * The AI parts (#1901) as the preview plays them: the edited
 * `remix-parts/v1` recipe (normalized against the edited timeline's blocks —
 * a stale per-block list plays everywhere, like the render) with each
 * part's COMPLETED take of the same role from `partTakes`, placed on the
 * edited timeline. Null without parts, a bar grid with a tempo, or a
 * timeline.
 */
export function projectPreviewParts(
  project: Pick<RemixProject, "sectionGrid" | "partTakes">,
  edits: Pick<ProjectEdits, "structure" | "parts">,
): { parts: TransportPart[]; partTimeline: PreviewPartTimeline } | null {
  const grid = project.sectionGrid ?? null;
  if (!grid || !beatGridAvailable(grid)) return null;
  const timeline = editsTimeline(project, edits);
  if (!timeline || timeline.segments.length === 0) return null;
  const recipe = normalizeRemixParts(edits.parts ?? null, timeline.segments.length);
  if (!recipe) return null;
  const takes = new Map(
    (project.partTakes ?? [])
      .filter((take) => take.status === "completed")
      .map((take) => [take.id, take]),
  );
  const parts: TransportPart[] = recipe.parts.flatMap((part) => {
    const take = takes.get(part.takeId);
    if (!take || take.role !== part.role || !(take.bars > 0)) return [];
    return [
      {
        partId: part.id,
        role: part.role,
        takeId: take.id,
        bars: take.bars,
        gainDb: part.gainDb ?? 0,
        muted: part.muted === true,
        blocks: part.blocks ?? null,
      },
    ];
  });
  if (parts.length === 0) return null;
  return { parts, partTimeline: { grid, segments: timeline.segments } };
}

/**
 * An AI take being auditioned (#1901): played as a temporary part on every
 * eligible block, in place of the lane "Use this take" would change. Never
 * saved; stopping or picking a take ends it.
 */
export type PartAudition = {
  takeId: string;
  role: RemixPartRole;
  bars: number;
  /** The lane it stands in for, silenced meanwhile; null = an extra part. */
  replacesPartId: string | null;
  /** Transport copy, e.g. "Auditioning Take 2 · AI Bass". */
  label: string;
};

/** Part id of the audition's temporary part (never a saved part id). */
export const AUDITION_PART_ID = "audition";

/**
 * What the preview plays (#1901): the edited parts, plus the audition's
 * take on every eligible block in place of the lane it stands in for (at
 * that lane's level).
 */
export function previewPartsWithAudition(
  project: Pick<RemixProject, "sectionGrid" | "partTakes">,
  edits: Pick<ProjectEdits, "structure" | "parts">,
  audition: PartAudition | null,
): { parts: TransportPart[]; partTimeline: PreviewPartTimeline } | null {
  const base = projectPreviewParts(project, edits);
  if (!audition) return base;
  const grid = project.sectionGrid ?? null;
  if (!grid || !beatGridAvailable(grid) || !(audition.bars > 0)) return base;
  const timeline = editsTimeline(project, edits);
  if (!timeline || timeline.segments.length === 0) return base;
  const replaced =
    base?.parts.find((part) => part.partId === audition.replacesPartId) ?? null;
  return {
    parts: [
      ...(base?.parts ?? []).filter((part) => part.partId !== audition.replacesPartId),
      {
        partId: AUDITION_PART_ID,
        role: audition.role,
        takeId: audition.takeId,
        bars: audition.bars,
        gainDb: replaced?.gainDb ?? 0,
        muted: false,
        blocks: null,
      },
    ],
    partTimeline: base?.partTimeline ?? { grid, segments: timeline.segments },
  };
}

/** The saved or edited takes lanes use (#1901): these can't be deleted. */
export function partTakeIdsInUse(
  project: Pick<RemixProject, "parts">,
  edits: Pick<ProjectEdits, "parts">,
): Set<string> {
  return new Set(
    [...(project.parts?.parts ?? []), ...(edits.parts?.parts ?? [])].map(
      (part) => part.takeId,
    ),
  );
}

/**
 * The AI part lanes (#1901) for the edited parts: AI-labelled names, the
 * take ("Take 2 · 4 bars"), pickup cells that can't play (with the reason),
 * and the spans the loop plays on the edited timeline. Empty without a bar
 * grid with a tempo.
 */
export function lanePartsFor(
  project: Pick<RemixProject, "sectionGrid" | "partTakes">,
  edits: Pick<ProjectEdits, "structure" | "parts">,
  view: { soloStemId: string | null; peaks: Record<string, number[]> },
): LanePart[] {
  const grid = project.sectionGrid ?? null;
  if (!grid || !beatGridAvailable(grid) || !grid.bpm) return [];
  const timeline = editsTimeline(project, edits);
  if (!timeline || timeline.segments.length === 0) return [];
  const recipe = normalizeRemixParts(edits.parts ?? null, timeline.segments.length);
  if (!recipe) return [];
  const takes = project.partTakes ?? [];
  const cellNotes = timeline.segments.map((segment) =>
    isBeatPickupSection(grid, segment.section) ? PART_PICKUP_REASON : null,
  );
  const bpm = grid.bpm;
  return recipe.parts.map((part) => {
    const take = takes.find(
      (entry) =>
        entry.id === part.takeId &&
        entry.role === part.role &&
        entry.status === "completed",
    );
    const number = take ? partTakeNumber(takes, take.id) : null;
    const loopSec = take && take.bars > 0 ? partLengthSeconds(bpm, take.bars) : null;
    const laneId = partLaneId(part.id);
    return {
      partId: part.id,
      name: partLaneName(part.role),
      takeLabel: take
        ? `${number !== null ? `Take ${number}` : "Take"} · ${take.bars} bars`
        : null,
      muted: part.muted === true,
      soloed: view.soloStemId === laneId,
      soloedOut: view.soloStemId !== null && view.soloStemId !== laneId,
      gainDb: part.gainDb ?? 0,
      blocks: part.blocks ?? null,
      cellNotes,
      spans:
        loopSec !== null
          ? partPlacementSpans(part, grid, timeline.segments, loopSec)
          : [],
      loopSec,
      peaks: take ? (view.peaks[take.id] ?? null) : null,
    };
  });
}

/**
 * Sets a "Describe it" result (#1900) in one update: the mute/mask state and
 * volume of the project's stems, the effects and the structure. Everything
 * else (title, prompt, AI target) keeps the latest value, so a proposal
 * computed a moment ago never clobbers unrelated typing. When the structure
 * changes, the beat's and every AI part's blocks (#1936) move with their
 * blocks through the Session's structure op path, by source section like
 * the song-shape buttons: a block takes the value of the first current
 * block that plays its section; on when none does.
 */
export function applyDescribedEdits(
  edits: ProjectEdits,
  next: RemixDescribeEdits,
  grid: RemixSectionGrid | null,
): ProjectEdits {
  const sectionCount = grid?.sections.length ?? 0;
  const remapped =
    grid &&
    sectionCount > 0 &&
    !sameRemixStructure(edits.structure ?? null, next.structure, sectionCount)
      ? editsAfterStructureOp(edits, grid, (state) =>
          remapToStructure(state, next.structure),
        )
      : edits;
  const stems = { ...remapped.stems };
  for (const [stemId, edit] of Object.entries(next.stems)) {
    const current = stems[stemId];
    if (current) {
      stems[stemId] = {
        ...current,
        muted: edit.muted,
        sections: edit.sections,
        // "more bass", "quieter drums" (#3148): the described volume.
        gainDb: edit.gainDb,
      };
    }
  }
  return {
    ...remapped,
    stems,
    effects: next.effects,
    structure: next.structure,
  };
}

/** One lane's blocks before a described Apply, and its fingerprint after. */
type DescribedLaneMark = { blocks: boolean[] | null; after: string };

/**
 * Describe it's undo snapshot (#1936) of the lanes its slice does not carry:
 * the beat's and each AI part's blocks as they were BEFORE the Apply, plus
 * a fingerprint of the lane right AFTER it (null beat = there was none).
 */
export type DescribedLaneSnapshot = {
  beat: DescribedLaneMark | null;
  parts: Record<string, DescribedLaneMark>;
};

const laneFingerprint = (lane: unknown) => JSON.stringify(lane ?? null);

/** The snapshot of an Apply that turned `before` into `after`. */
export function describedLaneSnapshot(
  before: Pick<ProjectEdits, "beat" | "parts">,
  after: Pick<ProjectEdits, "beat" | "parts">,
): DescribedLaneSnapshot {
  const parts: Record<string, DescribedLaneMark> = {};
  for (const part of before.parts?.parts ?? []) {
    const next = after.parts?.parts.find((entry) => entry.id === part.id);
    if (next) {
      parts[part.id] = { blocks: part.blocks ?? null, after: laneFingerprint(next) };
    }
  }
  return {
    beat:
      before.beat && after.beat
        ? { blocks: before.beat.blocks ?? null, after: laneFingerprint(after.beat) }
        : null,
    parts,
  };
}

/**
 * Undoes a "Describe it" Apply (#1936): restores the previous slice like
 * `applyDescribedEdits` (stem masks exactly), and the beat and each AI part
 * exactly as they were before the Apply when they are still what the Apply
 * produced. A lane edited since (or without a snapshot) keeps the later
 * edit, its blocks remapped by section.
 */
export function undoDescribedEdits(
  edits: ProjectEdits,
  previous: RemixDescribeEdits,
  snapshot: DescribedLaneSnapshot | null,
  grid: RemixSectionGrid | null,
): ProjectEdits {
  const restored = applyDescribedEdits(edits, previous, grid);
  if (!snapshot) return restored;
  let beat = restored.beat;
  if (
    beat &&
    snapshot.beat &&
    laneFingerprint(edits.beat) === snapshot.beat.after
  ) {
    beat = { ...beat, blocks: snapshot.beat.blocks };
  }
  let parts = restored.parts ?? null;
  for (const part of edits.parts?.parts ?? []) {
    const mark = snapshot.parts[part.id];
    if (mark && laneFingerprint(part) === mark.after) {
      parts = withPartBlocks(parts, part.id, mark.blocks);
    }
  }
  return { ...restored, beat, parts };
}

export function stemPreviewStates(
  project: RemixProject,
  edits: ProjectEdits,
): PreviewStemState[] {
  const grid = project.sectionGrid ?? null;
  const references = referenceStemIds(project.stems);
  const sectionCount = grid?.sections.length ?? 0;
  const structure =
    grid && sectionCount > 0
      ? normalizeRemixStructure(edits.structure ?? null, sectionCount)
      : null;
  // With a structure (#1899) the gate spans are per block, in timeline time.
  const segments =
    grid && structure ? structureTimeline(grid, structure.blocks).segments : null;
  const blockCount = editBlockCount(sectionCount, structure);
  return project.stems.map((stem) => {
    const edit = edits.stems[stem.stemId];
    const sections =
      edit?.sections !== undefined
        ? edit.sections
        : grid
          ? parseArrangementSections(stem.arrangement, blockCount)
          : null;
    return {
      stemId: stem.stemId,
      gainDb: edit?.gainDb ?? stem.gainDb,
      muted: edit?.muted ?? stem.muted,
      // Preview gates at the same spans the server render will use (#1314).
      // A muted full-mix reference is out of the render, so it plays whole:
      // A/B compares against the untouched original. An unmuted (legacy)
      // one is a real channel and gates exactly like the render.
      ...(grid && !(references.has(stem.stemId) && (edit?.muted ?? stem.muted))
        ? {
            activeIntervals: segments
              ? gateIntervalsForBlocks(segments, sections)
              : activeIntervalsFromSections(grid, sections),
          }
        : {}),
    };
  });
}
