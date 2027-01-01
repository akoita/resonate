import type { RemixRenderMetadata } from "./remix-generation.provider";
import {
  REMIX_FX_DSP_VERSION,
  REMIX_FX_DYN_DSP_VERSION,
  REMIX_FX_PRO_DSP_VERSION,
  remixFxUsesPro,
  remixFxUsesPunch,
  remixFxStretchPlan,
  type RemixRenderFx,
} from "./remix-fx";
import { remixStructureDspVersion, type RemixRenderStructure } from "./remix-structure";
import { REMIX_BEAT_DSP_VERSION, type RemixRenderBeat } from "./remix-beat";
import {
  REMIX_PARTS_DSP_VERSION,
  type PartSkippedReason,
  type RemixRenderedPart,
} from "./remix-parts";
import { remixStretchMetadata } from "./remix-stretch";
import { REMIX_RENDER_AUDIO_POLICY } from "./stem-mix-filters";
import type { StemMixFfmpegInput, StemTapLayer } from "./stem-mix-types";

/** What the render did with the project's AI parts (#1901). */
export type RenderedPartsRecord = {
  rendered: RemixRenderedPart[];
  skipped: Array<{ partId: string; takeId: string; reason: PartSkippedReason }>;
};

/** What a mixer input is, for its stem file (#2550). */
export function stemTapLayer(
  input: StemMixFfmpegInput,
  index: number,
): StemTapLayer {
  if (input.beat) return { index, kind: "beat" };
  if (input.part) return { index, kind: "part", partRole: input.part.role };
  if (input.aiLayer) return { index, kind: "ai_layer" };
  return {
    index,
    kind: "stem",
    ...(input.fxStemId ? { stemId: input.fxStemId } : {}),
  };
}

export function renderMetadata(
  inputCount: number,
  activeStemCount: number,
  fx?: RemixRenderFx,
  structure?: RemixRenderStructure,
  beat?: RemixRenderBeat,
  parts?: RenderedPartsRecord,
): RemixRenderMetadata {
  const stretchPlan = fx ? remixFxStretchPlan(fx.effects) : null;
  const addedParts: Array<"beat" | "ai_part"> = [
    ...(beat ? (["beat"] as const) : []),
    ...(parts && parts.rendered.length > 0 ? (["ai_part"] as const) : []),
  ];
  return {
    ...REMIX_RENDER_AUDIO_POLICY,
    inputCount,
    activeStemCount,
    // #1897: the exact recipe + DSP version this artifact was rendered with.
    ...(fx
      ? {
          effects: fx.effects,
          effectsDspVersion: REMIX_FX_DSP_VERSION,
          // #1903: the Pro EQ/pan mapping, whenever the recipe carries a Pro
          // field.
          ...(remixFxUsesPro(fx.effects)
            ? { effectsProDspVersion: REMIX_FX_PRO_DSP_VERSION }
            : {}),
          // #1903 S6b: the punch compressor mapping, whenever a stem has one.
          ...(remixFxUsesPunch(fx.effects)
            ? { effectsDynDspVersion: REMIX_FX_DYN_DSP_VERSION }
            : {}),
        }
      : {}),
    // #1898: the time-stretch engine build + stage parameters.
    ...(stretchPlan ? { stretch: remixStretchMetadata(stretchPlan) } : {}),
    // #1899: the structure blocks + timeline rules version.
    ...(structure
      ? {
          structure: structure.structure,
          structureVersion: remixStructureDspVersion(structure.structure),
        }
      : {}),
    // #1902: the beat recipe + synthesis rules version; a synthesized part
    // that is neither AI nor source audio.
    ...(beat
      ? {
          beat: beat.beat,
          beatDspVersion: REMIX_BEAT_DSP_VERSION,
        }
      : {}),
    // #1901: the AI parts mixed in (generated audio: the draft is
    // AI-assisted) and the saved parts left out, with a reason.
    ...(parts
      ? {
          parts: parts.rendered,
          partsSkipped: parts.skipped,
          partsDspVersion: REMIX_PARTS_DSP_VERSION,
        }
      : {}),
    ...(addedParts.length > 0 ? { addedParts } : {}),
  };
}
