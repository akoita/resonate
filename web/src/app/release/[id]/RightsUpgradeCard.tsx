"use client";

import { Button } from "../../../components/ui/Button";
import { useTranslations } from "next-intl";
import type { SayKnown } from "../../../i18n/knownText";
import type { VerificationDisplay } from "../../../shared/verificationSemantics";
import type { GuidedRightsOnboardingContext } from "../../../lib/rightsOnboarding";
import { releaseStyles } from "./releaseStyles";

/** Owner's card: why the release can't be sold yet, and the next step. */
export function RightsUpgradeCard({
  upgradeColor,
  setRightsUpgradeCardOpen,
  rightsUpgradeCardOpen,
  rightsUpgradeStatusLabel,
  isAiGeneratedRelease,
  say,
  rightsReviewDisplay,
  rightsReviewDescription,
  canSubmitRightsUpgrade,
  guidedRightsOnboarding,
  rightsUpgradeDecisionReason,
  setShowRightsUpgradeModal,
  rightsUpgradeButtonLabel,
  canCompleteAttestation,
  handleCompleteAttestation,
  attestationInProgress,
}: {
  upgradeColor: { bg: string; fg: string; };
  setRightsUpgradeCardOpen: React.Dispatch<React.SetStateAction<boolean>>;
  rightsUpgradeCardOpen: boolean;
  rightsUpgradeStatusLabel: string;
  isAiGeneratedRelease: boolean;
  say: SayKnown;
  rightsReviewDisplay: VerificationDisplay;
  rightsReviewDescription: string;
  canSubmitRightsUpgrade: boolean;
  guidedRightsOnboarding: GuidedRightsOnboardingContext | null;
  rightsUpgradeDecisionReason: string | null;
  setShowRightsUpgradeModal: React.Dispatch<React.SetStateAction<boolean>>;
  rightsUpgradeButtonLabel: string;
  canCompleteAttestation: boolean;
  handleCompleteAttestation: () => Promise<void>;
  attestationInProgress: boolean;
}) {
  const tReleasePage = useTranslations("ReleasePage");

  return (
    <>
      <div
        className="release-rights-upgrade-card"
        style={{
          marginTop: "16px",
          borderRadius: "14px",
          border: `1px solid ${upgradeColor.fg}22`,
          background: upgradeColor.bg,
          padding: "12px 16px",
        }}
      >
        <button
          type="button"
          className="rights-card-summary"
          onClick={() => setRightsUpgradeCardOpen((v) => !v)}
          aria-expanded={rightsUpgradeCardOpen}
          style={{
            display: "flex",
            alignItems: "center",
            gap: "10px",
            width: "100%",
            padding: 0,
            background: "transparent",
            border: "none",
            color: "inherit",
            cursor: "pointer",
            textAlign: "left",
          }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={upgradeColor.fg} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              padding: "3px 9px",
              borderRadius: "999px",
              background: "rgba(255,255,255,0.06)",
              color: upgradeColor.fg,
              fontSize: "11px",
              fontWeight: 700,
              letterSpacing: "0.02em",
              flexShrink: 0,
            }}
          >
            {rightsUpgradeStatusLabel}
          </span>
          <svg
            width="16" height="16" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
            style={{
              marginLeft: "auto",
              flexShrink: 0,
              opacity: 0.6,
              transition: "transform 0.2s ease",
              transform: rightsUpgradeCardOpen ? "rotate(180deg)" : "none",
            }}
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>

        {rightsUpgradeCardOpen && (
          <div
            className="rights-card-body"
            style={{
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: "12px",
              flexWrap: "wrap",
              marginTop: "10px",
            }}
          >
            <div style={{ minWidth: 0, flex: "1 1 240px" }}>
              <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.55)" }}>
                {isAiGeneratedRelease
                  ? tReleasePage("rights.aiAccess", { label: say(rightsReviewDisplay.label) })
                  : tReleasePage("rights.proofAccess", { label: say(rightsReviewDisplay.label) })}
              </div>
              <div style={{ marginTop: "4px", fontSize: "12px", color: "var(--r-on-surface-muted)", lineHeight: 1.5 }}>
                {rightsReviewDescription}
              </div>
              {canSubmitRightsUpgrade && guidedRightsOnboarding && (
                <div
                  style={{
                    marginTop: "10px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "6px",
                    padding: "10px 12px",
                    borderRadius: "10px",
                    border: "1px solid rgba(96,165,250,0.2)",
                    background: "rgba(96,165,250,0.08)",
                  }}
                >
                  <div style={{ fontSize: "12px", color: "#93c5fd", fontWeight: 700 }}>
                    {tReleasePage("rights.guided")}
                  </div>
                  <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.56)", lineHeight: 1.5 }}>
                    {tReleasePage("rights.guidedPath", { route: guidedRightsOnboarding.recommendedRoute.replaceAll("_", " "), signalLabel: say(guidedRightsOnboarding.signalLabel) })}
                  </div>
                </div>
              )}
              {rightsUpgradeDecisionReason && (
                <div style={{ marginTop: "6px", fontSize: "13px", color: "rgba(255,255,255,0.75)", lineHeight: 1.5 }}>
                  {rightsUpgradeDecisionReason}
                </div>
              )}
            </div>

            {canSubmitRightsUpgrade && (
              <Button
                variant="primary"
                onClick={() => setShowRightsUpgradeModal(true)}
                style={{ whiteSpace: "nowrap", flexShrink: 0 }}
              >
                {rightsUpgradeButtonLabel}
              </Button>
            )}
            {!canSubmitRightsUpgrade && canCompleteAttestation && (
              <Button
                variant="primary"
                onClick={handleCompleteAttestation}
                disabled={attestationInProgress}
                style={{ whiteSpace: "nowrap", flexShrink: 0 }}
              >
                {attestationInProgress ? tReleasePage("protect.busy") : tReleasePage("protect.button")}
              </Button>
            )}
          </div>
        )}
      </div>
      <style jsx>{releaseStyles}</style>
    </>
  );
}
