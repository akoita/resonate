"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { type TrustTier } from "../../lib/api";
import { TIER_COLORS, TIER_LABELS, formatEth } from "../../lib/stakeConstants";
import type { Translator } from "../../i18n/translator";
import { useKnownText } from "../../i18n/CatalogProvider";

function formatMaxListingPrice(trustTier: TrustTier, t: Translator<"UploadStake">): string {
  if (trustTier.maxListingPriceUncapped || !trustTier.maxListingPriceWei) {
    return t("uncapped");
  }
  return formatEth(trustTier.maxListingPriceWei);
}

interface StakeDepositCardProps {
  trustTier: TrustTier | null;
  loading: boolean;
  stakeAssetLabel?: string | null;
  maxListingPriceLabel?: string | null;
  stakeTrackCount?: number;
  /** Publish was pressed before the deposit was confirmed: say what is missing. */
  confirmationMissing?: boolean;
  /** Called when user acknowledges the stake requirement. */
  onStakeAcknowledged?: () => void;
}

/**
 * Informational card showing the content protection stake requirements.
 *
 * The actual attestRelease() + stakeForRelease() calls happen during the publish flow
 * (after the backend assigns the release protection id and content hashes), not here.
 * This card is a visual gate that shows the user what will be required.
 */
export default function StakeDepositCard({
  trustTier,
  loading,
  stakeAssetLabel,
  maxListingPriceLabel,
  stakeTrackCount = 1,
  confirmationMissing = false,
  onStakeAcknowledged,
}: StakeDepositCardProps) {
  const say = useKnownText();
  const t = useTranslations("UploadStake");
  const [acknowledged, setAcknowledged] = useState(false);
  if (loading) {
    return (
      <div style={cardStyle}>
        <div style={headerStyle}>
          <span style={iconStyle}>🔒</span>
          <span style={{ fontWeight: 600, fontSize: "14px" }}>{t("title")}</span>
        </div>
        <div style={{ opacity: 0.5, fontSize: "13px" }}>{t("loading")}</div>
      </div>
    );
  }

  if (!trustTier) return null;

  const tierLabel = say(TIER_LABELS[trustTier.tier] || trustTier.tier);
  const tierColor = TIER_COLORS[trustTier.tier] || "#888";
  const stakeEth = formatEth(trustTier.stakeAmountWei);
  const stakeLabel = stakeAssetLabel ?? stakeEth;
  const maxListingPrice = maxListingPriceLabel ?? formatMaxListingPrice(trustTier, t);
  const isWaived = trustTier.stakeAmountWei === "0";
  // #2659: publishing takes no deposit on this deployment, for every tier.
  const noDeposit = Boolean(trustTier.depositWaived);

  return (
    <div style={cardStyle}>
      <div style={headerStyle}>
        <span style={iconStyle}>🛡️</span>
        <span style={{ fontWeight: 600, fontSize: "14px" }}>{isWaived ? t("deposit") : t("title")}</span>
        {isWaived && (
          <span style={{ marginLeft: "auto", color: "#10b981", fontSize: "12px" }}>
            {noDeposit ? t("noDeposit") : t("waived")}
          </span>
        )}
      </div>

      <div style={rowStyle}>
        <span style={{ opacity: 0.6, fontSize: "12px" }}>{t("tier")}</span>
        <span style={{ fontWeight: 600, fontSize: "13px", color: tierColor }}>{tierLabel}</span>
      </div>

      <div style={rowStyle}>
        <span style={{ opacity: 0.6, fontSize: "12px" }}>{t("deposit")}</span>
        <span style={{
          fontWeight: 600,
          fontSize: "13px",
          color: isWaived ? "#10b981" : "#f59e0b"
        }}>
          {noDeposit ? t("none") : stakeLabel}
        </span>
      </div>

      <div style={rowStyle}>
        <span style={{ opacity: 0.6, fontSize: "12px" }}>{t("escrow")}</span>
        <span style={{ fontWeight: 500, fontSize: "13px" }}>{t("days", { escrowDays: trustTier.escrowDays })}</span>
      </div>

      <div style={rowStyle}>
        <span
          style={{ opacity: 0.6, fontSize: "12px" }}
          title={t("maxHint")}
        >
          {t("maxPrice")}
        </span>
        <span style={{ fontWeight: 500, fontSize: "13px" }}>{maxListingPrice}</span>
      </div>

      <div style={{
        marginTop: "12px",
        padding: "10px 12px",
        background: "rgba(255,255,255,0.03)",
        borderRadius: "8px",
        fontSize: "12px",
        lineHeight: "1.5",
        opacity: 0.75,
      }}>
        {noDeposit ? (
          <>{t.rich("noDepositBody", { escrowDays: trustTier.escrowDays, maxListingPrice, strong: (chunks) => <strong>{chunks}</strong> })}</>
        ) : isWaived ? (
          <>{t("waivedBody", { escrowDays: trustTier.escrowDays })}</>
        ) : (
          <>{t.rich("stakeBody", { stakeLabel, stakeTrackCount, escrowDays: trustTier.escrowDays, strong: (chunks) => <strong style={{ color: "#f59e0b" }}>{chunks}</strong> })}</>
        )}
      </div>

      {confirmationMissing && !isWaived && !acknowledged ? (
        <p role="alert" style={{ margin: "14px 0 0", fontSize: "13px", fontWeight: 600, color: "var(--r-error)" }}>
          {t("confirmFirst")}
        </p>
      ) : null}

      {/* Acknowledge button for non-waived stakes */}
      {!isWaived && !acknowledged && onStakeAcknowledged && (
        <button
          type="button"
          onClick={() => {
            setAcknowledged(true);
            onStakeAcknowledged();
          }}
          style={{
            marginTop: "14px",
            width: "100%",
            padding: "10px 0",
            border: "none",
            borderRadius: "8px",
            background: "linear-gradient(135deg, #f59e0b 0%, #d97706 100%)",
            color: "#fff",
            fontWeight: 600,
            fontSize: "13px",
            cursor: "pointer",
            transition: "all 0.2s",
          }}
        >
          {t("understand", { stakeLabel })}
        </button>
      )}

      {!isWaived && acknowledged && (
        <div style={{
          marginTop: "10px",
          padding: "8px 12px",
          background: "rgba(16, 185, 129, 0.1)",
          borderRadius: "8px",
          fontSize: "11px",
          color: "#10b981",
        }}>
          {t("acknowledged", { stakeLabel })}
        </div>
      )}

      {trustTier.totalUploads > 0 && (
        <div style={{
          marginTop: "10px",
          display: "flex",
          gap: "16px",
          fontSize: "11px",
          opacity: 0.4,
        }}>
          <span>{t("uploads", { totalUploads: trustTier.totalUploads })}</span>
          <span>{t("clean", { cleanHistory: trustTier.cleanHistory })}</span>
          {trustTier.disputesLost > 0 && (
            <span style={{ color: "#ef4444" }}>{t("lost", { disputesLost: trustTier.disputesLost })}</span>
          )}
        </div>
      )}
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  background: "rgba(255,255,255,0.03)",
  border: "1px solid rgba(255,255,255,0.06)",
  borderRadius: "12px",
  padding: "16px",
  marginTop: "16px",
  overflow: "hidden",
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
