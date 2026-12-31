import { useTranslations } from "next-intl";
import {
  describeTransition,
  formatBpm,
  formatEnergy,
  formatStemQuality,
  formatUsd,
  INDICATIVE_PRICE_TEXT,
  NO_STANDARD_TERMS_TEXT,
  type CrateItemDto,
  type CrateLineStem,
  type CrateTransitionFacts,
} from "../../lib/crates";
import { useKnownText } from "../../i18n/CatalogProvider";
import type { Translator } from "../../i18n/translator";
import { StemSourceBadge } from "../stem/StemSourceBadge";
import "../../styles/crates.css";

export type TransitionPreviewState = "idle" | "loading" | "playing";

export type CrateLineProps = {
  item: CrateItemDto;
  /** 0-based index in the order on screen. */
  index: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  busy?: boolean;
  /** Title of the next line, when there is one. */
  nextTitle?: string | null;
  /** What changes into the next line, derived from the order on screen. */
  transition?: CrateTransitionFacts | null;
  /** Present only when both lines have audio to preview. */
  previewState?: TransitionPreviewState;
  onMove: (direction: -1 | 1) => void;
  onToggleLock: () => void;
  onSwap: () => void;
  onRemove: () => void;
  onPreviewTransition?: () => void;
};

const AI_LABELS: Record<string, Parameters<Translator<"Crates">>[0]> = {
  NONE: "line.ai.none",
  PARTLY: "line.ai.partly",
  ALL: "line.ai.all",
};

function aiLabel(level: string | null): Parameters<Translator<"Crates">>[0] | null {
  if (!level) return null;
  return AI_LABELS[level.toUpperCase()] ?? null;
}

function titleCase(value: string): string {
  return value.length === 0 ? value : value[0].toUpperCase() + value.slice(1);
}

export function CrateLine({
  item,
  index,
  canMoveUp,
  canMoveDown,
  busy = false,
  nextTitle,
  transition,
  previewState,
  onMove,
  onToggleLock,
  onSwap,
  onRemove,
  onPreviewTransition,
}: CrateLineProps) {
  const t = useTranslations("Crates");
  const say = useKnownText();
  const label = `"${item.title}"`;
  const ai = aiLabel(item.aiDisclosureLevel);
  const stems: CrateLineStem[] =
    item.stems.length > 0
      ? item.stems
      : item.stemTypes.map((type) => ({ type, qualityScore: null as number | null }));
  const className = [
    "crates-line",
    item.locked ? "crates-line--locked" : "",
    item.available ? "" : "crates-line--unavailable",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <li className={className} data-track-id={item.trackId}>
      <div className="crates-line-head">
        <span className="crates-line-pos" aria-hidden="true">
          {index + 1}
        </span>
        <h3 className="crates-line-title">{item.title}</h3>
        {item.artistName ? <span className="crates-line-artist">{t("line.by", { artistName: item.artistName })}</span> : null}
        {item.locked ? <span className="crates-badge">{t("line.locked")}</span> : null}
        {!item.available ? <span className="crates-badge crates-badge--warn">{t("line.unavailable")}</span> : null}
        {item.verifiedHuman ? <span className="crates-badge">{t("line.verified")}</span> : null}
        {ai ? <span className="crates-badge">{ai}</span> : null}
      </div>

      {!item.available ? (
        <p className="crates-hint">
          {t("line.goneBody")}
        </p>
      ) : null}

      <ul className="crates-stats" aria-label={t("line.measuredAria", { label })}>
        <li>{say(formatBpm(item.tempoBpm))}</li>
        <li>{item.camelot ? t("line.key", { camelot: item.camelot }) : t("line.keyUnknown")}</li>
        <li>{say(formatEnergy(item.energy))}</li>
      </ul>

      {item.explanation && item.explanation.length > 0 ? (
        <p className="crates-hint">{item.explanation.map((reason) => say(reason)).join(" · ")}</p>
      ) : null}

      {stems.length > 0 ? (
        <ul className="crates-stem-chips" aria-label={t("line.stemsAria", { label })}>
          {stems.map((stem) => {
            const quality = formatStemQuality(stem.qualityScore);
            return (
              <li key={`${stem.type}:${stem.source ?? ""}`} className="crates-stem-chip">
                {titleCase(stem.type)}
                {stem.source ? <> <StemSourceBadge source={stem.source} /></> : null}
                {quality ? t("line.quality", { quality }) : t("line.qualityNone")}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="crates-hint">{t("line.noStems")}</p>
      )}

      <details className="crates-license">
        <summary>
          {t("line.licenseOptions", { isLinePriceUsd: (item.linePriceUsd !== null) ? "yes" : "no", usd: item.linePriceUsd !== null ? formatUsd(item.linePriceUsd) : "" })}
        </summary>
        {item.licenseOptions.length > 0 ? (
          <ul className="crates-license-options">
            {item.licenseOptions.map((option) => (
              <li key={option.licenseType} className="crates-license-option">
                <h4>
                  <span>{titleCase(option.licenseType)}</span>
                  <span>
                    {option.listed
                      ? option.indicativePriceUsd !== null
                        ? t("line.about", { usd: formatUsd(option.indicativePriceUsd) })
                        : t("line.listed")
                      : t("line.notListed")}
                  </span>
                </h4>
                {option.standardTerms && option.grants.length > 0 ? (
                  <ul aria-label={t("line.grantsAria", { licenseType: option.licenseType })}>
                    {option.grants.map((grant) => (
                      <li key={grant}>{say(grant)}</li>
                    ))}
                  </ul>
                ) : (
                  <p>{say(NO_STANDARD_TERMS_TEXT)}</p>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="crates-hint">{t("line.noOptions")}</p>
        )}
        <p className="crates-hint">{say(INDICATIVE_PRICE_TEXT)}</p>
      </details>

      <div className="crates-row" role="group" aria-label={t("line.actionsAria", { label })}>
        <button
          type="button"
          className="crates-btn"
          onClick={() => onMove(-1)}
          disabled={busy || !canMoveUp}
          aria-label={t("line.moveUpAria", { label })}
        >
          {t("line.moveUp")}
        </button>
        <button
          type="button"
          className="crates-btn"
          onClick={() => onMove(1)}
          disabled={busy || !canMoveDown}
          aria-label={t("line.moveDownAria", { label })}
        >
          {t("line.moveDown")}
        </button>
        <button
          type="button"
          className="crates-btn"
          onClick={onToggleLock}
          disabled={busy}
          aria-pressed={item.locked}
          aria-label={item.locked ? t("line.unlockAria", { label }) : t("line.lockAria", { label })}
        >
          {item.locked ? t("line.lockedButton") : t("line.lock")}
        </button>
        <button
          type="button"
          className="crates-btn"
          onClick={onSwap}
          disabled={busy || item.locked}
          aria-label={t("line.swapAria", { label })}
          title={item.locked ? t("line.unlockToSwap") : undefined}
        >
          {t("line.swap")}
        </button>
        <button
          type="button"
          className="crates-btn crates-btn--danger"
          onClick={onRemove}
          disabled={busy}
          aria-label={t("line.removeAria", { label })}
        >
          {t("line.remove")}
        </button>
      </div>

      {transition && nextTitle ? (
        <div className="crates-transition">
          <span>
            {t("line.into", { nextTitle: nextTitle ?? "", describeTransition: describeTransition(transition).split(", ").map((part) => say(part)).join(", ") })}
          </span>
          {previewState ? (
            <>
              {" "}
              <button
                type="button"
                className="crates-btn"
                onClick={onPreviewTransition}
                disabled={previewState === "loading"}
                aria-label={
                  previewState === "playing"
                    ? t("line.stopAria")
                    : t("line.previewAria", { label, nextTitle })
                }
              >
                {previewState === "playing"
                  ? t("line.stop")
                  : previewState === "loading"
                    ? t("line.loadingPreview")
                    : t("line.preview")}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
