"use client";

import { useTranslations } from "next-intl";
import type { AiDisclosure, AiDisclosureFacet, AiDisclosureLevel } from "../../lib/api";
import styles from "./upload.module.css";

export const AI_LEVELS = ["none", "partly", "all"] as const satisfies readonly AiDisclosureLevel[];
export const AI_FACETS: readonly AiDisclosureFacet[] = [
  "vocals",
  "instruments",
  "composition_lyrics",
  "production",
  "post_production",
];

type Props = {
  trackId: string;
  trackTitle: string;
  value: AiDisclosure;
  onChange: (next: AiDisclosure) => void;
  /** What is missing, once Publish was pressed. */
  problem?: "aiDisclosure" | "aiFacets" | null;
};

/** How AI was used in one track: required, public, and never filled in for the artist. */
export function AiDeclaration({ trackId, trackTitle, value, onChange, problem }: Props) {
  const t = useTranslations("Upload");
  const errorId = `ai-${trackId}-error`;
  const describedBy = problem ? errorId : undefined;
  return (
    <fieldset className={styles.ai} data-problem={problem || undefined} aria-describedby={describedBy}>
      <legend>
        {t("aiQuestion")} <span className={styles.srOnly}>{trackTitle}</span>
      </legend>
      <p className={styles.hint}>{t("aiPublic")}</p>
      <div className={styles.aiLevels}>
        {AI_LEVELS.map((level, index) => (
          <label key={level} className={styles.aiLevel}>
            <input
              id={index === 0 ? `ai-${trackId}` : undefined}
              type="radio"
              name={`ai-disclosure-${trackId}`}
              value={level}
              checked={value.level === level}
              onChange={() => onChange({ level, facets: level === "partly" ? value.facets : [] })}
              aria-describedby={describedBy}
            />
            <span>
              <strong>{t(`ai.${level}`)}</strong>
              <small>{t(`aiHelp.${level}`)}</small>
            </span>
          </label>
        ))}
      </div>
      {value.level === "partly" ? (
        <fieldset className={styles.facets}>
          <legend>{t("aiWhere")}</legend>
          {AI_FACETS.map((facet, index) => (
            <label key={facet}>
              <input
                id={index === 0 ? `ai-facet-${trackId}` : undefined}
                type="checkbox"
                checked={value.facets.includes(facet)}
                onChange={() =>
                  onChange({
                    level: "partly",
                    facets: value.facets.includes(facet)
                      ? value.facets.filter((entry) => entry !== facet)
                      : [...value.facets, facet],
                  })
                }
              />
              {t(`aiFacet.${facet}`)}
            </label>
          ))}
        </fieldset>
      ) : null}
      {problem ? (
        <p id={errorId} className={styles.error}>
          {t(problem === "aiFacets" ? "aiFacetsMissing" : "aiMissing")}
        </p>
      ) : null}
    </fieldset>
  );
}
