"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { useStakeInfo, useAttestationInfo } from "../../hooks/useContracts";
import {
  formatStakeAmount,
  deriveStakeStatus,
  deriveEscrowStatus,
  STAKE_STATUS_LABELS,
  STAKE_STATUS_COLORS,
  ESCROW_STATUS_LABELS,
  TIER_LABELS,
  TIER_COLORS,
} from "../../lib/stakeConstants";
import { CONTENT_PROVENANCE_COPY } from "../../lib/verificationSemantics";
import { API_BASE } from "../../lib/api";
import { activeLocale } from "../../i18n/format";

interface ContentProtectionBadgeProps {
  /** The on-chain tokenId to look up stake / attestation for. */
  tokenId: bigint;
  /** Optional canonical track to inherit protection from for stem views. */
  parentTrackId?: bigint;
  /** Optional: show the full card with attestation details (default: compact badge). */
  expanded?: boolean;
}

interface TrustTierInfo {
  tier: string;
  escrowDays: number;
}

/**
 * Public-facing Content Protection badge.
 *
 * Reads on-chain stake and attestation data for a given tokenId and displays
 * status, amount, economic trust tier, and escrow countdown. Visible to all users
 * on release / stem detail pages.
 */
export default function ContentProtectionBadge({
  tokenId,
  parentTrackId,
  expanded = false,
}: ContentProtectionBadgeProps) {
  const t = useTranslations("ContentProtection");
  const protectionId = parentTrackId ?? tokenId;
  const inheritedProtection = parentTrackId !== undefined && parentTrackId !== tokenId;
  const { data: stakeData, loading: stakeLoading } = useStakeInfo(protectionId);
  const { data: attestData, loading: attestLoading } = useAttestationInfo(protectionId);

  // Fetch economic trust tier from backend (best-effort)
  const [trustTier, setTrustTier] = useState<TrustTierInfo | null>(null);

  useEffect(() => {
    if (!attestData?.attester || attestData.attester === "0x0000000000000000000000000000000000000000") return;
    const backendUrl = API_BASE;
    fetch(`${backendUrl}/api/trust-tier/${attestData.attester}`)
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data?.tier) setTrustTier(data); })
      .catch(() => { /* graceful fallback */ });
  }, [attestData?.attester]);

  const loading = stakeLoading || attestLoading;

  // Don't render if still loading or no stake exists
  if (loading) {
    return (
      <div style={cardStyle}>
        <div style={headerStyle}>
          <span style={iconStyle}>🛡️</span>
          <span style={{ fontWeight: 600, fontSize: "14px" }}>{t("title")}</span>
        </div>
        <div style={{ opacity: 0.5, fontSize: "13px" }}>{t("loading")}</div>
      </div>
    );
  }

  // If no data at all (contract not deployed or token doesn't exist), hide
  if (!stakeData) return null;

  const stakeAmountLabel = formatStakeAmount(stakeData.amount, {
    symbol: stakeData.assetSymbol,
    decimals: stakeData.assetDecimals,
  });
  const escrowDays = trustTier?.escrowDays ?? 30;
  const status = deriveStakeStatus(stakeData.active, stakeData.amount, stakeData.depositedAt, escrowDays);
  const escrow = deriveEscrowStatus(stakeData.active, stakeData.depositedAt, escrowDays);
  const tierLabel = trustTier ? (TIER_LABELS[trustTier.tier] || trustTier.tier) : null;
  const tierColor = trustTier ? (TIER_COLORS[trustTier.tier] || "#888") : null;

  // Compact badge: just status + amount in a single line
  if (!expanded) {
    return (
      <div style={compactStyle}>
        <span style={iconStyle}>🛡️</span>
        <span style={{
          fontWeight: 600,
          fontSize: "12px",
          color: STAKE_STATUS_COLORS[status],
        }}>
          {STAKE_STATUS_LABELS[status]}
        </span>
        {stakeData.amount > 0n && (
          <span style={{ opacity: 0.5, fontSize: "11px", marginLeft: "4px" }}>
            ({stakeAmountLabel})
          </span>
        )}
      </div>
    );
  }

  // Expanded card view
  return (
    <div style={cardStyle}>
      <div style={headerStyle}>
        <span style={iconStyle}>🛡️</span>
        <span style={{ fontWeight: 600, fontSize: "14px" }}>{t("title")}</span>
      </div>

      {/* Stake Status */}
      <div style={rowStyle}>
        <span style={{ opacity: 0.6, fontSize: "12px" }}>{t("badge.stakeStatus")}</span>
        <span style={{
          fontWeight: 600,
          fontSize: "13px",
          color: STAKE_STATUS_COLORS[status],
        }}>
          {STAKE_STATUS_LABELS[status]}
        </span>
      </div>

      {/* Stake Amount */}
      {stakeData.amount > 0n && (
        <div style={rowStyle}>
          <span style={{ opacity: 0.6, fontSize: "12px" }}>{t("badge.stakeAmount")}</span>
          <span style={{ fontWeight: 600, fontSize: "13px" }}>
            {stakeAmountLabel}
          </span>
        </div>
      )}

      {/* Economic trust tier */}
      {tierLabel && (
        <div style={rowStyle}>
          <span style={{ opacity: 0.6, fontSize: "12px" }}>{t("badge.tier")}</span>
          <span style={{ fontWeight: 600, fontSize: "13px", color: tierColor || undefined }}>
            {tierLabel}
          </span>
        </div>
      )}

      {/* Escrow Status */}
      {escrow.status !== "none" && (
        <div style={rowStyle}>
          <span style={{ opacity: 0.6, fontSize: "12px" }}>{t("escrow")}</span>
          <span style={{ fontWeight: 500, fontSize: "13px" }}>
            {ESCROW_STATUS_LABELS[escrow.status]}
            {escrow.daysRemaining > 0 && t("badge.daysRemaining", { daysRemaining: escrow.daysRemaining })}
          </span>
        </div>
      )}

      {/* Attestation info */}
      {attestData?.valid && (
        <div style={{
          marginTop: "10px",
          padding: "8px 12px",
          background: "rgba(16, 185, 129, 0.08)",
          borderRadius: "8px",
          fontSize: "11px",
          color: "#10b981",
          }}
          title={CONTENT_PROVENANCE_COPY.self_attested.description}
        >
          ✓ {inheritedProtection ? t("badge.inherited", { protectionId: protectionId.toString() }) : CONTENT_PROVENANCE_COPY.self_attested.label}
          {attestData.timestamp > 0n && (
            <span style={{ opacity: 0.6, marginLeft: "8px" }}>
              {new Date(Number(attestData.timestamp) * 1000).toLocaleDateString(activeLocale())}
            </span>
          )}
        </div>
      )}

      <div style={noteStyle}>
        {t("badge.note")}
      </div>
    </div>
  );
}

// ---- Styles ----

const cardStyle: React.CSSProperties = {
  background: "rgba(255,255,255,0.03)",
  border: "1px solid rgba(255,255,255,0.06)",
  borderRadius: "12px",
  padding: "16px",
  marginTop: "16px",
  overflow: "hidden",
};

const compactStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "4px 10px",
  background: "rgba(255,255,255,0.04)",
  border: "1px solid rgba(255,255,255,0.06)",
  borderRadius: "20px",
  fontSize: "12px",
};

const headerStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "8px",
  marginBottom: "14px",
};

const iconStyle: React.CSSProperties = {
  fontSize: "16px",
};

const rowStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "6px 0",
};

const noteStyle: React.CSSProperties = {
  marginTop: "10px",
  fontSize: "11px",
  lineHeight: 1.5,
  color: "var(--r-on-surface-muted)",
};
