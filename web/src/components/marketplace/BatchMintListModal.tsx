"use client";

import { useState, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { useZeroDev } from "../auth/ZeroDevProviderClient";
import {
  useBatchMintAndList,
  type BatchStemItem,
  type BatchStemResult,
  type BatchStemStatus,
} from "../../hooks/useContracts";
import { usePaymentAssets } from "../../hooks/usePaymentAssets";
import type { ReleaseContentProtectionData, TrustTier } from "../../lib/api";
import {
  formatListingPrice,
  listingPaymentToken,
  selectDefaultMarketplaceListingAsset,
} from "../../lib/listingPricing";
import {
  isStakeCappedListingPriceUnits,
  resolveStakeSafeListingPriceUnits,
} from "../../lib/stakeSafeListingPrice";
import {
  describeTierPlan,
  formatPriceInput,
  initialTierDrafts,
  orderTiers,
  resolveListingPriceCapUnits,
  SEPARATED_STEM_TIERS,
  TIER_LABELS,
  TIER_ORDER,
  tiersForStemSource,
  validateTierDrafts,
} from "../../lib/multiTierListing";
import { TierPicker, useTierDrafts } from "./TierPicker";
import { useToast } from "../ui/Toast";
import { NOTIFY_LISTING_DELAYED_MESSAGE } from "../../lib/listingTiers";

interface BatchMintListModalProps {
  stems: BatchStemItem[];
  listingPriceWei: bigint;
  releaseProtection?: Pick<ReleaseContentProtectionData, "active" | "stakeAmount" | "staked"> | null;
  trustTier?: Pick<TrustTier, "maxListingPriceWei" | "maxListingPriceUncapped" | "maxPriceMultiplier"> | null;
  releaseProtectionId?: bigint;
  resolveReleaseProtectionId?: () => Promise<bigint | undefined | false>;
  onClose: () => void;
  onComplete?: () => void;
}

function onceOnly(fn: () => void): () => void {
  let called = false;
  return () => {
    if (called) return;
    called = true;
    fn();
  };
}

const STEM_EMOJI: Record<string, string> = {
  vocals: "🎤",
  drums: "🥁",
  bass: "🎸",
  piano: "🎹",
  guitar: "🎸",
  other: "🎵",
};

const STATUS_ICON: Record<BatchStemStatus, string> = {
  pending: "⏳",
  processing: "🔄",
  done: "✅",
  failed: "❌",
};

export function BatchMintListModal({
  stems,
  listingPriceWei,
  releaseProtection,
  trustTier,
  releaseProtectionId,
  resolveReleaseProtectionId,
  onClose,
  onComplete,
}: BatchMintListModalProps) {
  const t = useTranslations("Listing");
  const { executeBatch, pending } = useBatchMintAndList();
  const { addToast } = useToast();
  // One non-blocking notice per batch when listing intents could not be
  // recorded; the listings still exist and the indexer records them.
  const notifyFailed = useCallback(() => {
    addToast({ type: "warning", title: t("batch.created"), message: NOTIFY_LISTING_DELAYED_MESSAGE });
  }, [addToast, t]);
  const { chainId } = useZeroDev();
  const {
    assets: paymentAssets,
    defaultAsset,
    loading: paymentAssetsLoading,
  } = usePaymentAssets(chainId);
  const [phase, setPhase] = useState<"confirm" | "progress">("confirm");
  const [results, setResults] = useState<BatchStemResult[]>([]);
  const [batchError, setBatchError] = useState<string | null>(null);
  const listingAsset = selectDefaultMarketplaceListingAsset({
    assets: paymentAssets,
    chainId,
    defaultAssetId: defaultAsset,
  });
  const listingPriceUnits = resolveStakeSafeListingPriceUnits({
    asset: listingAsset,
    releaseProtection,
    trustTier,
  }, listingPriceWei);
  const listingPriceCapped = isStakeCappedListingPriceUnits({
    asset: listingAsset,
    releaseProtection,
    trustTier,
  }, listingPriceWei);
  const listingToken = listingPaymentToken(listingAsset);
  const listingPriceLabel = formatListingPrice({
    priceUnits: listingPriceUnits,
    asset: listingAsset,
  });
  // Prices are in stablecoins only: with none set up, nothing can be listed.
  const listingPriceUnavailable = !paymentAssetsLoading && (!listingAsset || listingPriceUnits <= 0n);

  // License tiers for every stem in the batch (#2041): each stem mints the
  // summed editions and lists each chosen tier at its own price.
  const maxPriceUnits = resolveListingPriceCapUnits({
    asset: listingAsset,
    releaseProtection,
    trustTier,
  });
  // A part separated from the mix is listed for remix only (#3134): a batch
  // of such parts offers that tier alone, and in a mixed batch they skip
  // Personal.
  const separatedCount = stems.filter((stem) => stem.source === "separated").length;
  const batchTiers = separatedCount === stems.length ? SEPARATED_STEM_TIERS : TIER_ORDER;
  const tierDefaults = useMemo(
    () =>
      initialTierDrafts({
        personalPrice: formatPriceInput(listingPriceUnits, listingAsset),
        asset: listingAsset,
        maxPriceUnits,
        tiers: batchTiers,
      }),
    [batchTiers, listingAsset, listingPriceUnits, maxPriceUnits],
  );
  const [tierDrafts, setTierDrafts] = useTierDrafts(tierDefaults, batchTiers);
  const maxPriceLabel =
    maxPriceUnits != null
      ? formatListingPrice({ priceUnits: maxPriceUnits, asset: listingAsset })
      : undefined;
  const validatedTiers = validateTierDrafts(tierDrafts, {
    asset: listingAsset,
    maxPriceUnits,
    maxPriceLabel,
    tiers: batchTiers,
  });
  const orderedTiers = validatedTiers.valid ? orderTiers(validatedTiers.tiers) : null;
  const chosenTiers = orderedTiers?.ok ? orderedTiers : null;
  // Personal alone leaves a separated part with nothing to list.
  const separatedNeedsRemix =
    chosenTiers !== null &&
    stems.some((stem) => tiersForStemSource(chosenTiers.tiers, stem.source).length === 0);
  const plannedTiers = separatedNeedsRemix ? null : chosenTiers;
  const tierSummaryFor = (stem: BatchStemItem): string => {
    if (!chosenTiers) return "—";
    const stemTiers = tiersForStemSource(chosenTiers.tiers, stem.source);
    return stemTiers.length > 0
      ? stemTiers.map((tier) => TIER_LABELS[tier.licenseType]).join(" · ")
      : "—";
  };

  const handleConfirm = useCallback(async () => {
    setBatchError(null);
    if (!plannedTiers) {
      setBatchError(t("batch.chooseTier"));
      return;
    }
    setPhase("progress");
    const notifyOnce = onceOnly(notifyFailed);
    try {
      const resolvedProtectionId = resolveReleaseProtectionId
        ? await resolveReleaseProtectionId()
        : releaseProtectionId;
      if (resolvedProtectionId === false) {
        setPhase("confirm");
        return;
      }
      await executeBatch(stems, {
        paymentToken: listingToken,
        releaseProtectionId: resolvedProtectionId,
        tiers: plannedTiers.tiers,
        onNotifyFailed: notifyOnce,
        onProgress: (r) => setResults([...r]),
      });
      onComplete?.();
      onClose();
    } catch (err) {
      setBatchError(
        err instanceof Error ? err.message : t("batch.failed")
      );
    }
  }, [stems, executeBatch, notifyFailed, plannedTiers, listingToken, releaseProtectionId, resolveReleaseProtectionId, onClose, onComplete, t]);

  const handleRetryFailed = useCallback(async () => {
    const failedStems = stems.filter(s =>
      results.find(r => r.stemId === s.stemId && r.status === "failed")
    );
    if (failedStems.length === 0 || !plannedTiers) return;

    setBatchError(null);
    const notifyOnce = onceOnly(notifyFailed);
    try {
      const resolvedProtectionId = resolveReleaseProtectionId
        ? await resolveReleaseProtectionId()
        : releaseProtectionId;
      if (resolvedProtectionId === false) {
        return;
      }
      await executeBatch(failedStems, {
        paymentToken: listingToken,
        releaseProtectionId: resolvedProtectionId,
        tiers: plannedTiers.tiers,
        onNotifyFailed: notifyOnce,
        onProgress: (newResults) => {
          setResults(prev => {
            const updated = [...prev];
            for (const nr of newResults) {
              const idx = updated.findIndex(r => r.stemId === nr.stemId);
              if (idx !== -1) updated[idx] = nr;
            }
            return updated;
          });
        },
      });
      onComplete?.();
      onClose();
    } catch (err) {
      setBatchError(
        err instanceof Error ? err.message : t("batch.retryFailed")
      );
    }
  }, [stems, results, executeBatch, notifyFailed, plannedTiers, listingToken, releaseProtectionId, resolveReleaseProtectionId, onClose, onComplete, t]);

  const doneCount = results.filter(r => r.status === "done").length;
  const failedCount = results.filter(r => r.status === "failed").length;
  const allDone = results.length > 0 && results.every(r => r.status === "done");

  return createPortal(
    <>
      {/* Backdrop */}
      <div className="batch-modal-backdrop" onClick={onClose} />

      <div className="batch-modal">
        {/* Header */}
        <div className="batch-modal-header">
          <h3 className="batch-modal-title">
            {phase === "confirm" ? t("batch.title") : t("batch.processingTitle")}
          </h3>
          <button className="batch-modal-close" onClick={onClose}>✕</button>
        </div>

        {/* Confirm Phase */}
        {phase === "confirm" && (
          <>
            <p className="batch-modal-desc">
              {t.rich("batch.lead", { count: stems.length, strong: (chunks) => <strong>{chunks}</strong> })}
            </p>

            {listingPriceCapped && (
              <div className="batch-cap-note">
                {t.rich("batch.cap", { listingPriceLabel, strong: (chunks) => <strong>{chunks}</strong> })}
              </div>
            )}

            {listingPriceUnavailable && (
              <div className="batch-error">
                {t("priceAboveZero")}
              </div>
            )}

            <div style={{ margin: "12px 0 16px" }}>
              <TierPicker
                value={tierDrafts}
                onChange={setTierDrafts}
                errors={validatedTiers.errors}
                formError={validatedTiers.formError}
                assetSymbol={listingAsset?.symbol ?? ""}
                priceStep={listingAsset?.decimals === 6 ? "0.000001" : "0.000000000000000001"}
                idPrefix="batch-tier"
                disabled={pending}
                tiers={batchTiers}
                personalUnavailableNote={t("batch.separatedOnly")}
                summary={
                  plannedTiers ? (
                    <p>
                      {t("batch.each", { describeTierPlan: describeTierPlan({
                        tierCount: plannedTiers.tiers.length,
                        totalAmount: plannedTiers.totalAmount,
                        mintAmount: plannedTiers.totalAmount,
                        mode: "mint",
                      }, t) })}
                    </p>
                  ) : null
                }
              />
            </div>

            {separatedCount > 0 && separatedCount < stems.length && (
              <p className="batch-cap-note" role={separatedNeedsRemix ? "alert" : undefined}>
                {separatedNeedsRemix ? t("batch.separatedNeedsRemix") : t("batch.separatedMixed")}
              </p>
            )}

            <div className="batch-stems-list">
              {stems.map(stem => (
                <div key={stem.stemId} className="batch-stem-row">
                  <span className="batch-stem-emoji">
                    {STEM_EMOJI[stem.stemType] || "🎵"}
                  </span>
                  <div className="batch-stem-info">
                    <span className="batch-stem-type">
                      {stem.stemType.charAt(0).toUpperCase() + stem.stemType.slice(1)}
                    </span>
                    <span className="batch-stem-track">{stem.trackTitle}</span>
                  </div>
                  <span className="batch-stem-price">{tierSummaryFor(stem)}</span>
                </div>
              ))}
            </div>

            <div className="batch-modal-footer">
              <button className="batch-btn-cancel" onClick={onClose}>
                {t("cancel")}
              </button>
              <button
                className="batch-btn-confirm"
                onClick={handleConfirm}
                disabled={pending || paymentAssetsLoading || listingPriceUnavailable || !plannedTiers}
              >
                {paymentAssetsLoading ? t("loadingAsset") : pending ? t("batch.starting") : listingPriceUnavailable ? t("priceUnavailable") : t("batch.confirmAll", { count: stems.length })}
              </button>
            </div>
          </>
        )}

        {/* Progress Phase */}
        {phase === "progress" && (
          <>
            {/* Progress bar */}
            <div className="batch-progress-bar-container">
              <div
                className="batch-progress-bar"
                style={{ width: `${results.length > 0 ? (doneCount / results.length) * 100 : 0}%` }}
              />
            </div>
            <p className="batch-progress-text">
              {allDone
                ? t("batch.allSubmitted", { count: stems.length })
                : pending
                  ? t("batch.processing", { count: stems.length })
                  : failedCount > 0
                    ? t("batch.result", { doneCount, failedCount })
                    : t("batch.progress", { doneCount, count: stems.length })}
            </p>

            <div className="batch-stems-list">
              {results.map(result => {
                const stem = stems.find(s => s.stemId === result.stemId);
                return (
                  <div
                    key={result.stemId}
                    className={`batch-stem-row batch-status-${result.status}`}
                  >
                    <span className="batch-stem-emoji">
                      {STEM_EMOJI[stem?.stemType || "other"] || "🎵"}
                    </span>
                    <div className="batch-stem-info">
                      <span className="batch-stem-type">
                        {stem?.stemType
                          ? stem.stemType.charAt(0).toUpperCase() + stem.stemType.slice(1)
                          : t("batch.unknown")}
                      </span>
                      <span className="batch-stem-track">{stem?.trackTitle || ""}</span>
                    </div>
                    <span className="batch-stem-status">
                      {STATUS_ICON[result.status]}
                      {result.status === "done" && result.tokenId != null && (
                        <span className="batch-token-id"> #{result.tokenId.toString()}</span>
                      )}
                      {result.status === "failed" && (
                        <span className="batch-error-hint">{" "}{t("batch.failedLabel")}</span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>

            {batchError && (
              <div className="batch-error-banner">
                {batchError}
              </div>
            )}

            <div className="batch-modal-footer">
              {failedCount > 0 && !pending && (
                <button className="batch-btn-retry" onClick={handleRetryFailed}>
                  {t("batch.retry", { failedCount })}
                </button>
              )}
              <button
                className="batch-btn-close"
                onClick={onClose}
                disabled={pending}
              >
                {pending ? t("processing") : t("batch.close")}
              </button>
            </div>
          </>
        )}
      </div>

      <style jsx global>{`
        .batch-modal-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.7);
          backdrop-filter: blur(4px);
          z-index: 1000;
          animation: fadeIn 0.15s ease;
        }

        .batch-modal {
          position: fixed;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%);
          z-index: 1001;
          background: #232323;
          border: 1px solid #3f3f46;
          border-radius: 20px;
          width: 90%;
          max-width: 520px;
          max-height: 80vh;
          overflow-y: auto;
          padding: 28px;
          box-shadow: 0 40px 80px rgba(0, 0, 0, 0.5);
          animation: slideUp 0.2s ease;
        }

        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        @keyframes slideUp {
          from {
            opacity: 0;
            transform: translate(-50%, -46%);
          }
          to {
            opacity: 1;
            transform: translate(-50%, -50%);
          }
        }

        .batch-modal-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 16px;
        }

        .batch-modal-title {
          font-size: 20px;
          font-weight: 800;
          color: #fff;
          margin: 0;
        }

        .batch-modal-close {
          background: transparent;
          border: none;
          color: #71717a;
          font-size: 18px;
          cursor: pointer;
          padding: 4px 8px;
          border-radius: 6px;
          transition: all 0.15s;
        }

        .batch-modal-close:hover {
          background: #2C2C2C;
          color: #fff;
        }

        .batch-modal-desc {
          font-size: 14px;
          color: #a1a1aa;
          line-height: 1.5;
          margin: 0 0 20px;
        }

        .batch-stems-list {
          display: flex;
          flex-direction: column;
          gap: 6px;
          margin-bottom: 20px;
          max-height: 320px;
          overflow-y: auto;
        }

        .batch-stem-row {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 10px 14px;
          background: #2C2C2C;
          border-radius: 10px;
          border: 1px solid #3f3f46;
          transition: all 0.2s;
        }

        .batch-status-done {
          border-color: #10b981;
          background: rgba(16, 185, 129, 0.08);
        }

        .batch-status-failed {
          border-color: #ef4444;
          background: rgba(239, 68, 68, 0.08);
        }

        .batch-status-processing {
          border-color: rgba(255, 255, 255, 0.55);
          background: rgba(255, 255, 255, 0.04);
          animation: pulse 1.5s ease infinite;
        }

        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.7; }
        }

        .batch-stem-emoji {
          font-size: 18px;
          flex-shrink: 0;
        }

        .batch-stem-info {
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 2px;
          min-width: 0;
        }

        .batch-stem-type {
          font-size: 14px;
          font-weight: 600;
          color: #fff;
        }

        .batch-stem-track {
          font-size: 12px;
          color: #71717a;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .batch-stem-price {
          font-size: 13px;
          font-weight: 600;
          color: var(--r-on-surface-variant);
          flex-shrink: 0;
        }

        .batch-stem-status {
          font-size: 14px;
          flex-shrink: 0;
          display: flex;
          align-items: center;
          gap: 4px;
        }

        .batch-token-id {
          font-size: 11px;
          color: #71717a;
        }

        .batch-error-hint {
          font-size: 12px;
          color: #f87171;
        }

        .batch-progress-bar-container {
          width: 100%;
          height: 6px;
          background: #2C2C2C;
          border-radius: 3px;
          margin-bottom: 12px;
          overflow: hidden;
        }

        .batch-progress-bar {
          height: 100%;
          background: #10b981;
          border-radius: 3px;
          transition: width 0.4s ease;
        }

        .batch-progress-text {
          font-size: 13px;
          color: #a1a1aa;
          margin: 0 0 16px;
          text-align: center;
        }

        .batch-error-banner {
          padding: 10px 14px;
          background: rgba(239, 68, 68, 0.1);
          border: 1px solid rgba(239, 68, 68, 0.3);
          border-radius: 10px;
          color: #f87171;
          font-size: 13px;
          margin-bottom: 16px;
          word-break: break-word;
        }

        .batch-cap-note {
          margin-bottom: 14px;
          padding: 10px 12px;
          border-radius: 10px;
          background: rgba(245, 158, 11, 0.08);
          border: 1px solid rgba(245, 158, 11, 0.25);
          color: #fcd34d;
          font-size: 12px;
          line-height: 1.45;
        }

        .batch-modal-footer {
          display: flex;
          gap: 12px;
          justify-content: flex-end;
        }

        .batch-btn-cancel {
          padding: 10px 24px;
          background: transparent;
          border: 1px solid #3f3f46;
          border-radius: 10px;
          color: #a1a1aa;
          font-size: 14px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.15s;
        }

        .batch-btn-cancel:hover {
          background: #2C2C2C;
          color: #fff;
        }

        .batch-btn-confirm {
          padding: 10px 28px;
          background: var(--r-primary);
          border: none;
          border-radius: 10px;
          color: var(--r-on-primary);
          font-size: 14px;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.15s;
        }

        .batch-btn-confirm:hover:not(:disabled) {
          background: #FFFFFF;
        }

        .batch-btn-confirm:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .batch-btn-retry {
          padding: 10px 24px;
          background: rgba(239, 68, 68, 0.15);
          border: 1px solid rgba(239, 68, 68, 0.4);
          border-radius: 10px;
          color: #f87171;
          font-size: 14px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.15s;
        }

        .batch-btn-retry:hover {
          background: rgba(239, 68, 68, 0.25);
        }

        .batch-btn-close {
          padding: 10px 28px;
          background: #2C2C2C;
          border: 1px solid #3f3f46;
          border-radius: 10px;
          color: #fff;
          font-size: 14px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.15s;
        }

        .batch-btn-close:hover:not(:disabled) {
          background: #3f3f46;
        }

        .batch-btn-close:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        /* Phone overrides (#564) — stack footer buttons, tighten padding,
         * reclaim overlay space. */
        @media (max-width: 479px) {
          .batch-modal {
            width: calc(100% - 16px);
            padding: 20px;
            border-radius: 16px;
          }

          .batch-stems-list {
            max-height: 240px;
          }

          .batch-modal-footer {
            flex-direction: column-reverse;
            gap: 8px;
          }

          .batch-modal-footer > button {
            width: 100%;
            padding: 12px 16px;
          }
        }
      `}</style>
    </>,
    document.body
  );
}
