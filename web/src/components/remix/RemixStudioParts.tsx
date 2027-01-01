import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { RemixGenerationAttribution, RemixProject } from "../../lib/api";
import type { PreviewLevel, StemArrangementPreviewHandle } from "../../lib/remixAudioPreview";
import { PRO_MODE_TOOLTIP } from "../../lib/remixProMode";
import { useKnownText } from "../../i18n/CatalogProvider";

/**
 * "Powered by Stability AI" attribution badge (#1342). Rendered in the studio
 * only when the server reports that the active generation provider requires it
 * — i.e. the self-hosted Stable Audio 3 (audio-conditioned) provider, per the
 * Stability AI Community License §IV(a). `attribution` is the server-driven
 * `generationAttribution` from the eligibility response; null renders nothing,
 * so Lyria / stem-plus-AI show no notice.
 */
export function RemixGenerationAttributionBadge({
  attribution,
}: {
  attribution: RemixGenerationAttribution | null | undefined;
}) {
  const t = useTranslations("Remix");
  if (!attribution) return null;
  return (
    <p className="mt-3 pt-2 text-xs text-zinc-300 remix-generation-attribution">
      <span className="font-medium text-zinc-200">{attribution.poweredBy}</span>
      {" "}{t.rich("editor.attribution", { model: attribution.model, licenseName: attribution.licenseName, link: (chunks) => <a href={attribution.licenseUrl}
        target="_blank"
        rel="noreferrer noopener"
        className="underline hover:text-white">{chunks}</a> })}
    </p>
  );
}

/**
 * "List this remix for sale" bridge CTA (#1413, creation→commerce bridge).
 * The backend is the sole source of truth for sell-eligibility (the `export`
 * rights gate on the source stems, or creator-owner) — this component only
 * renders what `commerce` says, honestly:
 *  - no `commerce` data (unpublished, or not yet loaded) → render nothing;
 *  - `sellable` with a `publishedReleaseId` → an enabled link into the
 *    existing mint-and-list flow on the release page's NFT Marketplace
 *    section (`#nft-marketplace`);
 *  - published but not sellable → a non-navigating, aria-disabled control
 *    with the server's honest `reason` shown beneath it. Never a dead button.
 */
export function RemixSellCta({
  commerce,
}: {
  commerce: RemixProject["commerce"] | null | undefined;
}) {
  const t = useTranslations("Remix");
  if (!commerce || commerce.sellable == null) return null;

  if (commerce.sellable && commerce.publishedReleaseId) {
    return (
      <Link
        href={`/release/${commerce.publishedReleaseId}#nft-marketplace`}
        className="ui-btn ui-btn-primary mt-3 inline-flex remix-sell-cta"
      >
        {t("editor.sell")}
      </Link>
    );
  }

  return (
    <div className="mt-3 remix-sell-cta-locked">
      <button
        type="button"
        aria-disabled="true"
        title={commerce.reason ?? undefined}
        className="ui-btn ui-btn-ghost opacity-60 cursor-not-allowed inline-flex remix-sell-cta remix-sell-cta--disabled"
      >
        {t("editor.sell")}
      </button>
      {commerce.reason && (
        <p className="text-xs text-emerald-100/60 mt-1 max-w-sm remix-sell-cta-reason">
          {commerce.reason}
        </p>
      )}
    </div>
  );
}

export const PREVIEW_METER_FLOOR_DB = -48;

/** Peak (linear) → dBFS clamped to the meter's -48..0 range. */
export function previewMeterDb(peak: number): number {
  if (!Number.isFinite(peak) || peak <= 0) return PREVIEW_METER_FLOOR_DB;
  return Math.min(0, Math.max(PREVIEW_METER_FLOOR_DB, 20 * Math.log10(peak)));
}

const SILENT_PREVIEW_LEVEL: PreviewLevel = { peak: 0, limiting: false };

/**
 * Thin post-limiter output meter for the stem preview. Polls the live
 * handle once per animation frame; amber + "Limiting" while the master
 * limiter is holding the summed stems back from clipping.
 */
export function PreviewLevelMeter({
  handle,
}: {
  handle: StemArrangementPreviewHandle | null;
}) {
  const t = useTranslations("Remix");
  const [level, setLevel] = useState<PreviewLevel>(SILENT_PREVIEW_LEVEL);
  useEffect(() => {
    if (!handle) return;
    let frame = 0;
    const tick = () => {
      setLevel(handle.level());
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(frame);
      setLevel(SILENT_PREVIEW_LEVEL);
    };
  }, [handle]);
  const db = previewMeterDb(level.peak);
  const fraction = (db - PREVIEW_METER_FLOOR_DB) / -PREVIEW_METER_FLOOR_DB;
  return (
    <div className="flex items-center gap-2 remix-preview-meter">
      <div
        role="meter"
        aria-label={t("editor.levelAria")}
        aria-valuemin={PREVIEW_METER_FLOOR_DB}
        aria-valuemax={0}
        aria-valuenow={Math.round(db)}
        aria-valuetext={t("editor.levelText", { db: Math.round(db), isLimiting: (level.limiting) ? "yes" : "no" })}
        className="w-20 h-1.5 rounded-full bg-zinc-800 overflow-hidden"
      >
        <div
          className={`h-full ${level.limiting ? "bg-amber-400" : "bg-emerald-400"}`}
          style={{ width: `${Math.round(fraction * 100)}%` }}
        />
      </div>
      {level.limiting && (
        <span className="text-[10px] font-medium text-amber-300">{t("editor.limiting")}</span>
      )}
    </div>
  );
}

/**
 * The studio's Pro switch (#1903 S6a): shows the engineer tools (per-stem
 * EQ and pan) on this device. Hook-free so tests can render it.
 */
export function ProModeSwitch({
  on,
  onToggle,
}: {
  on: boolean;
  onToggle(): void;
}) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      title={say(PRO_MODE_TOOLTIP)}
      className="inline-flex items-center gap-1.5 rounded-md border-0 bg-transparent px-1 text-xs text-zinc-300 hover:text-zinc-100 remix-pro-switch"
      onClick={onToggle}
    >
      <span>{t("editor.pro")}</span>
      <span
        aria-hidden="true"
        className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors ${
          on ? "border-ds-primary/70 bg-ds-primary-container/60" : "border-zinc-600 bg-zinc-800"
        }`}
      >
        <span
          className={`inline-block h-2.5 w-2.5 rounded-full bg-white transition-transform ${
            on ? "translate-x-3.5" : "translate-x-0.5"
          }`}
        />
      </span>
      <span className="sr-only"> — {say(PRO_MODE_TOOLTIP)}</span>
    </button>
  );
}
