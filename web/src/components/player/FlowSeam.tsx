"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { usePlayer } from "../../lib/playerContext";
import { FLOW_MODES } from "../../lib/flow/flowMode";
import { flowParts } from "../../lib/flow/flowTail";

/**
 * The seam under the playing track in a queue: one quiet line saying how it
 * hands over to the next track and why. Opening it shows the choices
 * for what happens between tracks. Renders nothing when no track follows.
 */
export function FlowSeam() {
  const t = useTranslations("Flow");
  const { flowSeam, flowMode, setFlowMode } = usePlayer();
  const group = useId();
  const plan = flowSeam.plan;
  if (plan.kind === "none" && plan.reason === "last") return null;

  let headline: string;
  const facts: string[] = [];
  if (plan.kind === "blend") {
    if (plan.byParts) {
      headline = plan.beats !== null
        ? t("partsBeats", { beats: plan.beats })
        : t("partsSeconds", { seconds: Math.round(plan.seconds) });
      facts.push(t("partsFact"));
    } else {
      headline = plan.beats !== null
        ? t("blendBeats", { beats: plan.beats })
        : t("blendSeconds", { seconds: Math.round(plan.seconds) });
      // Said only when true: a track with parts can still get a plain blend when the blend is short.
      if (flowMode === "parts" && flowParts(flowSeam.from?.stems) === null) facts.push(t("partsMissing"));
    }
    if (plan.tempo === "same") facts.push(t("tempo.same"));
    else if (plan.tempo === "close" && plan.bpmDelta !== null) {
      facts.push(t("tempo.close", { bpm: Math.abs(plan.bpmDelta), direction: plan.bpmDelta > 0 ? "faster" : "slower" }));
    } else if (plan.tempo === "halfTime") facts.push(t("tempo.halfTime"));
    else if (plan.tempo === "apart") facts.push(t(plan.style === "quick" ? "tempo.apartShort" : "tempo.apart"));
    if (plan.key !== "unknown") facts.push(t(`key.${plan.key}`));
  } else {
    headline = t(`none.${plan.reason}`);
  }

  // The queue row around the seam plays or selects on click: keep those to the row.
  const keepToSeam = (event: { stopPropagation: () => void }) => event.stopPropagation();

  return (
    <div
      className="flow-seam"
      onClick={keepToSeam}
      onDoubleClick={keepToSeam}
      onKeyDown={keepToSeam}
      onContextMenu={keepToSeam}
      onPointerDown={keepToSeam}
    >
      <details className="flow-seam__details">
        <summary className="flow-seam__summary" title={t("change")}>
          <svg className="flow-seam__icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            {plan.kind === "blend" ? (
              <>
                <path d="M3 7c7 0 11 10 18 10" />
                <path d="M3 17c7 0 11-10 18-10" />
              </>
            ) : (
              <path d="M3 12h18" />
            )}
          </svg>
          <span className="flow-seam__text">
            <span className="flow-seam__headline">{headline}</span>
            {facts.length > 0 ? <span className="flow-seam__facts">{facts.join(" · ")}</span> : null}
          </span>
          <span className="visually-hidden">{t("change")}</span>
        </summary>
        <fieldset className="flow-seam__choices">
          <legend>{t("legend")}</legend>
          {FLOW_MODES.map((mode) => (
            <label key={mode} className="flow-seam__choice">
              <input
                type="radio"
                name={group}
                value={mode}
                checked={flowMode === mode}
                onChange={() => setFlowMode(mode)}
              />
              <span>
                <strong>{t(`mode.${mode}.label`)}</strong>
                <span>{t(`mode.${mode}.hint`)}</span>
              </span>
            </label>
          ))}
          <p className="flow-seam__note">{t("note")}</p>
        </fieldset>
      </details>
    </div>
  );
}
