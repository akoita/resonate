"use client";

import Link from "next/link";
import { getRightsUpgradeStatusColor, type MintReadiness } from "./releaseView";
import {
  FULLY_AI_NOT_FOR_SALE_LABEL,
  FULLY_AI_NOT_FOR_SALE_REASON,
  isFullyAiGenerated,
} from "../../../lib/fullyAiNotForSale";
import { resolveStemSource } from "../../../shared/stemSource";
import { MintStemButton } from "../../../components/marketplace/MintStemButton";
import { useTranslations } from "next-intl";
import type {
  Release,
  ReleaseContentProtectionData,
  ReleaseRightsUpgradeRequestStatus,
  TrustTier,
} from "../../../lib/api";
import type { SayKnown } from "../../../i18n/knownText";
import type { VerificationDisplay } from "../../../shared/verificationSemantics";
import type { Toast } from "../../../components/ui/Toast";
import type { BatchStemItem } from "../../../hooks/useContracts";
import { releaseStyles } from "./releaseStyles";

/** Owner's section for putting the release's stems on sale. */
export function ReleaseMarketplace({
  marketplaceRestrictedByRights,
  rightsUpgradeStatus,
  rightsUpgradeStatusLabel,
  rightsUpgradeDecisionReason,
  say,
  rightsReviewDisplay,
  release,
  expandedNftTracks,
  setExpandedNftTracks,
  selectedNftStems,
  setSelectedNftStems,
  mintingBlockedReason,
  addToast,
  availableReleaseProtectionId,
  needsAttestationForMinting,
  completeAttestationForMinting,
  setBatchModalProtectionId,
  setBatchModalStems,
  attestationInProgress,
  attestationMintNotice,
  requestedListingPriceWei,
  releaseProtection,
  trustTier,
  canCompleteAttestation,
  marketplaceApprovedByRights,
}: {
  marketplaceRestrictedByRights: boolean;
  rightsUpgradeStatus: ReleaseRightsUpgradeRequestStatus | null;
  rightsUpgradeStatusLabel: string;
  rightsUpgradeDecisionReason: string | null;
  say: SayKnown;
  rightsReviewDisplay: VerificationDisplay;
  release: Release;
  expandedNftTracks: Set<string>;
  setExpandedNftTracks: React.Dispatch<React.SetStateAction<Set<string>>>;
  selectedNftStems: Set<string>;
  setSelectedNftStems: React.Dispatch<React.SetStateAction<Set<string>>>;
  mintingBlockedReason: string | null;
  addToast: (toast: Omit<Toast, "id">) => void;
  availableReleaseProtectionId: bigint | undefined;
  needsAttestationForMinting: boolean;
  completeAttestationForMinting: () => Promise<MintReadiness>;
  setBatchModalProtectionId: React.Dispatch<React.SetStateAction<bigint | undefined>>;
  setBatchModalStems: React.Dispatch<React.SetStateAction<BatchStemItem[] | null>>;
  attestationInProgress: boolean;
  attestationMintNotice: string | null;
  requestedListingPriceWei: bigint;
  releaseProtection: ReleaseContentProtectionData | null | undefined;
  trustTier: TrustTier | null;
  canCompleteAttestation: boolean;
  marketplaceApprovedByRights: boolean;
}) {
  const tReleasePage = useTranslations("ReleasePage");
  const tLabels = useTranslations("Labels");

  return (
    <>
      <section id="nft-marketplace" className="nft-section glass-panel">
        <div className="nft-header">
          <div>
            <h3 className="nft-title">{tReleasePage("market.title")}</h3>
            <p className="nft-subtitle">
              {marketplaceRestrictedByRights
                ? tReleasePage("market.restrictedLead")
                : tReleasePage("market.lead")}
            </p>
          </div>
          <Link href="/crates?tab=stems" className="nft-link">
            {tReleasePage("market.browse")}
          </Link>
        </div>

        <div className="nft-tracks-scroll-container">
          {marketplaceRestrictedByRights && rightsUpgradeStatus && (() => {
            const upgradeColor = getRightsUpgradeStatusColor(rightsUpgradeStatus);
            return (
              <div
                style={{
                  marginBottom: "12px",
                  padding: "12px 14px",
                  borderRadius: "12px",
                  border: `1px solid ${upgradeColor.fg}18`,
                  background: upgradeColor.bg,
                  fontSize: "13px",
                  lineHeight: 1.5,
                  color: "rgba(255,255,255,0.74)",
                  display: "flex",
                  alignItems: "baseline",
                  gap: "6px",
                }}
              >
                <span
                  style={{
                    display: "inline-block",
                    padding: "2px 8px",
                    borderRadius: "6px",
                    background: "rgba(255,255,255,0.06)",
                    color: upgradeColor.fg,
                    fontSize: "11px",
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.04em",
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                  }}
                >
                  {rightsUpgradeStatusLabel}
                </span>
                <span>
                  {rightsUpgradeDecisionReason || say(rightsReviewDisplay.description)}
                </span>
              </div>
            );
          })()}
          <div className="nft-tracks-accordion">
            {(release.tracks ?? []).map(track => {
              const mintableStems = (track.stems || []).filter(s => s.type.toLowerCase() !== "original");
              if (mintableStems.length === 0) return null;
              // Fully AI-generated music is never sold (ADR-BM-5
              // amendment): no mint or list controls, only the reason.
              if (isFullyAiGenerated(track.aiDisclosure)) {
                return (
                  <div key={track.id} className="nft-track-group nft-track-group--not-for-sale">
                    <div className="nft-track-header nft-track-header--static">
                      <div className="nft-track-left">
                        <span className="nft-track-title">{track.title}</span>
                      </div>
                      <span className="nft-stem-count">{FULLY_AI_NOT_FOR_SALE_LABEL}</span>
                    </div>
                    <p className="nft-track-not-for-sale">{FULLY_AI_NOT_FOR_SALE_REASON}</p>
                  </div>
                );
              }

              const isExpanded = expandedNftTracks.has(track.id);
              const toggleExpand = () => {
                setExpandedNftTracks(prev => {
                  const next = new Set(prev);
                  if (next.has(track.id)) {
                    next.delete(track.id);
                  } else {
                    next.add(track.id);
                  }
                  return next;
                });
              };

              // Batch selection helpers for this track
              const trackStemIds = mintableStems.map(s => s.id);
              const selectedInTrack = trackStemIds.filter(id => selectedNftStems.has(id));
              const allSelectedInTrack = selectedInTrack.length === trackStemIds.length;
              const someSelectedInTrack = selectedInTrack.length > 0;

              const toggleSelectAllTrackStems = () => {
                setSelectedNftStems(prev => {
                  const next = new Set(prev);
                  if (allSelectedInTrack) {
                    trackStemIds.forEach(id => next.delete(id));
                  } else {
                    trackStemIds.forEach(id => next.add(id));
                  }
                  return next;
                });
              };

              const toggleStemSelection = (stemId: string) => {
                setSelectedNftStems(prev => {
                  const next = new Set(prev);
                  if (next.has(stemId)) {
                    next.delete(stemId);
                  } else {
                    next.add(stemId);
                  }
                  return next;
                });
              };

              const handleBatchMintSelected = async () => {
                if (mintingBlockedReason) {
                  addToast({
                    type: "warning",
                    title: marketplaceRestrictedByRights ? tReleasePage("market.restricted") : tReleasePage("market.attestation"),
                    message: mintingBlockedReason,
                  });
                  return;
                }
                let releaseProtectionId = availableReleaseProtectionId;
                if (needsAttestationForMinting) {
                  const mintReadiness = await completeAttestationForMinting();
                  if (!mintReadiness.ready) {
                    return;
                  }
                  releaseProtectionId = mintReadiness.protectionId;
                }
                const selected = mintableStems
                  .filter(s => selectedNftStems.has(s.id))
                  .map(s => ({
                    stemId: s.id,
                    stemType: s.type,
                    source: resolveStemSource(s),
                    trackTitle: track.title,
                  }));
                if (selected.length > 0) {
                  setBatchModalProtectionId(releaseProtectionId);
                  setBatchModalStems(selected);
                }
              };

              return (
                <div key={track.id} className={`nft-track-group ${isExpanded ? 'expanded' : ''}`}>
                  <button className="nft-track-header" onClick={toggleExpand}>
                    <div className="nft-track-left">
                      <span className="nft-chevron">{isExpanded ? '▼' : '▶'}</span>
                      <span className="nft-track-title">{track.title}</span>
                    </div>
                    <span className="nft-stem-count">{tLabels("count.stems", { count: mintableStems.length })}</span>
                  </button>

                  {isExpanded && (
                    <>
                      {/* Batch action bar */}
                      <div className="nft-batch-bar" onClick={(e) => e.stopPropagation()}>
                        <label className="nft-select-all-label">
                          <input
                            type="checkbox"
                            checked={allSelectedInTrack}
                            ref={(el) => { if (el) el.indeterminate = someSelectedInTrack && !allSelectedInTrack; }}
                            onChange={toggleSelectAllTrackStems}
                            className="nft-batch-checkbox"
                          />
                          <span>{allSelectedInTrack ? tReleasePage("market.deselectAll") : tReleasePage("market.selectAll")}</span>
                        </label>
                        {someSelectedInTrack && (
                          <button
                            className="nft-batch-btn"
                            onClick={handleBatchMintSelected}
                            disabled={!!mintingBlockedReason || attestationInProgress}
                            title={mintingBlockedReason || undefined}
                          >
                            {attestationInProgress ? tReleasePage("protect.busy") : tReleasePage("market.mintSelected", { count: selectedInTrack.length })}
                          </button>
                        )}
                      </div>

                      {attestationMintNotice && (
                        <div className="nft-attestation-notice">
                          <div>{attestationMintNotice}</div>
                        </div>
                      )}

                      <div className="nft-stems-grid">
                        {mintableStems.map(stem => {
                          const isStemSelected = selectedNftStems.has(stem.id);
                          return (
                            <div key={stem.id} className={`nft-stem-chip ${isStemSelected ? 'nft-stem-selected' : ''}`}>
                              <input
                                type="checkbox"
                                checked={isStemSelected}
                                onChange={() => toggleStemSelection(stem.id)}
                                onClick={(e) => e.stopPropagation()}
                                className="nft-stem-checkbox"
                              />
                              <span className="nft-stem-emoji">
                                {stem.type === "vocals" ? "🎤" :
                                  stem.type === "drums" ? "🥁" :
                                    stem.type === "bass" ? "🎸" :
                                      stem.type === "piano" ? "🎹" :
                                        stem.type === "guitar" ? "🎸" : "🎵"}
                              </span>
                              <span className="nft-stem-name">
                                {stem.ipnftId ? (
                                  <a
                                    href={`/stem/${stem.ipnftId}`}
                                    title={tReleasePage("market.tokenPage")}
                                    style={{ color: "inherit", textDecoration: "underline", textUnderlineOffset: 3 }}
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    {stem.type.charAt(0).toUpperCase() + stem.type.slice(1)}
                                  </a>
                                ) : (
                                  stem.type.charAt(0).toUpperCase() + stem.type.slice(1)
                                )}
                              </span>
                              {stem.type.toLowerCase() === "master" && (
                                <span
                                  className="nft-stem-remix-badge"
                                  title={tReleasePage("market.remixMasterHint")}
                                >
                                  {tReleasePage("market.remixMaster")}
                                </span>
                              )}
                              <MintStemButton
                                stemId={stem.id}
                                stemType={stem.type}
                                stemSource={resolveStemSource(stem)}
                                listingPricePerUnit={requestedListingPriceWei}
                                releaseProtection={releaseProtection}
                                trustTier={trustTier}
                                onBeforeMint={
                                  needsAttestationForMinting && canCompleteAttestation
                                    ? completeAttestationForMinting
                                    : marketplaceApprovedByRights && availableReleaseProtectionId
                                      ? async () => ({ ready: true, protectionId: availableReleaseProtectionId })
                                      : undefined
                                }
                                disabled={!!mintingBlockedReason || attestationInProgress}
                                disabledLabel={
                                  attestationInProgress
                                    ? tReleasePage("protect.busy")
                                    : release?.artist?.stemListing === "disabled"
                                      ? tReleasePage("market.notOffered")
                                      : marketplaceRestrictedByRights
                                      ? tReleasePage("market.restricted")
                                      : tReleasePage("market.walletRequired")
                                }
                                disabledReason={mintingBlockedReason || undefined}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="nft-royalties-banner">
          <div className="nft-royalties-icon">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
          </div>
          <div>
            <div className="nft-royalties-title">{tReleasePage("market.royalties")}</div>
            <div className="nft-royalties-desc">{tReleasePage("market.royaltiesBody")}</div>
          </div>
        </div>
      </section>
      <style jsx>{releaseStyles}</style>
    </>
  );
}
