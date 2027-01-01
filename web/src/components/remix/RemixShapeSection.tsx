"use client";

import { useKnownText } from "../../i18n/CatalogProvider";
import { useId } from "react";
import { useTranslations } from "next-intl";
import type { RemixSectionGrid } from "../../lib/api";
import { formatSongLength, REMIX_DESCRIBE_SHAPE_LABELS } from "../../lib/remixDescribe";
import {
  extendedMix,
  normalizeRemixStructure,
  REMIX_STRUCTURE_SCHEMA_VERSION,
  resetStructure,
  shortEdit,
  structureTimeline,
  structureTooLongReason,
  type RemixStructureEditResult,
  type RemixStructureEditState,
} from "../../lib/remixStructure";

/** One-click structure shapes (#1899). */
export type RemixStructureShapeId = "original" | "extended" | "short";

export type RemixStructureShapeOption = {
  id: RemixStructureShapeId;
  label: string;
  description: string;
  /** The current structure already is this shape. */
  pressed: boolean;
  enabled: boolean;
  /** Honest reason when the shape can't be applied. */
  reason: string | null;
  /** Plain length change, e.g. "3:36 → 4:48"; just "4:48" when pressed. */
  lengthLabel: string | null;
};

export const REMIX_STRUCTURE_SHAPES: readonly {
  id: RemixStructureShapeId;
  label: string;
  description: string;
}[] = [
  {
    id: "original",
    label: REMIX_DESCRIBE_SHAPE_LABELS.original,
    description: "The song as released, in its original order",
  },
  {
    id: "extended",
    label: REMIX_DESCRIBE_SHAPE_LABELS.extended,
    description: "Longer intro and outro — handy for DJs",
  },
  {
    id: "short",
    label: REMIX_DESCRIBE_SHAPE_LABELS.short,
    description: "About a third shorter, fades out",
  },
];

function shapeOp(
  grid: RemixSectionGrid,
  state: RemixStructureEditState,
  id: RemixStructureShapeId,
): RemixStructureEditResult | null {
  switch (id) {
    case "original":
      return resetStructure(state, grid);
    case "extended":
      return extendedMix(grid, state);
    case "short":
      return shortEdit(grid, state);
  }
}

function currentStructureKey(
  grid: RemixSectionGrid,
  state: RemixStructureEditState,
): string {
  return JSON.stringify(
    normalizeRemixStructure(
      { schemaVersion: REMIX_STRUCTURE_SCHEMA_VERSION, blocks: state.blocks },
      grid.sections.length,
    ),
  );
}

/**
 * The structure edit for a shape (#1899); null when the shape is refused or
 * already applied (so re-pressing it never reshuffles the masks).
 */
export function structureShapeResult(
  grid: RemixSectionGrid,
  state: RemixStructureEditState,
  id: RemixStructureShapeId,
): RemixStructureEditResult | null {
  const result = shapeOp(grid, state, id);
  if (!result) return null;
  return JSON.stringify(result.structure) === currentStructureKey(grid, state)
    ? null
    : result;
}

/** The three shape buttons for the current structure (#1899). */
export function structureShapeOptions(
  grid: RemixSectionGrid,
  state: RemixStructureEditState,
): RemixStructureShapeOption[] {
  const current = currentStructureKey(grid, state);
  const currentSec = structureTimeline(grid, state.blocks).durationSec;
  return REMIX_STRUCTURE_SHAPES.map((shape) => {
    const result = shapeOp(grid, state, shape.id);
    if (!result) {
      return {
        ...shape,
        pressed: false,
        enabled: false,
        // Only the extended mix can be refused on a real grid: the cap.
        reason:
          shape.id === "extended" && grid.sections.length > 0
            ? structureTooLongReason(grid)
            : "Not available for this song",
        lengthLabel: null,
      };
    }
    const pressed = JSON.stringify(result.structure) === current;
    const nextSec = structureTimeline(grid, result.blocks).durationSec;
    return {
      ...shape,
      pressed,
      enabled: true,
      reason: null,
      lengthLabel: pressed
        ? formatSongLength(nextSec)
        : `${formatSongLength(currentSec)} → ${formatSongLength(nextSec)}`,
    };
  });
}

/**
 * Song length & shape (#1899): one-click structure options with the length
 * change spelled out.
 */
export function StructureShapeSection({
  options,
  onApply,
  locked,
}: {
  options: RemixStructureShapeOption[];
  onApply(id: RemixStructureShapeId): void;
  locked: boolean;
}) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  const labelId = `${useId()}-shape`;
  return (
    <div className="mt-4 remix-structure-shapes">
      <div className="text-xs text-zinc-500 mb-2" id={labelId}>
        {t("create.shape")}
      </div>
      <div className="grid gap-2" role="group" aria-labelledby={labelId}>
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={option.pressed}
            disabled={locked || !option.enabled}
            title={say(option.reason) ?? undefined}
            className={`text-left rounded-md border px-3 py-2 transition-colors disabled:cursor-not-allowed disabled:opacity-60 remix-structure-shape-btn remix-structure-shape-${option.id} ${
              option.pressed
                ? "border-ds-primary/60 bg-ds-primary-container/15"
                : "border-zinc-700 bg-zinc-950 hover:border-ds-primary/60 hover:bg-ds-primary-container/10"
            }`}
            onClick={() => onApply(option.id)}
          >
            <span className="flex items-baseline justify-between gap-2">
              <span
                className={`text-sm ${option.pressed ? "text-ds-primary" : "text-zinc-200"}`}
              >
                {say(option.label)}
              </span>
              {option.lengthLabel && (
                <span className="shrink-0 text-xs tabular-nums text-zinc-400 remix-structure-shape-length">
                  {option.lengthLabel}
                </span>
              )}
            </span>
            <span className="block text-xs text-zinc-500">{say(option.description)}</span>
            {option.reason && (
              <span className="block text-xs text-zinc-500 remix-structure-shape-reason">
                {say(option.reason)}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
