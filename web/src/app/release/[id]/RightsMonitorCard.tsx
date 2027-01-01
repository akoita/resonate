"use client";

import { formatRightsLabel, type getRightsTone } from "./releaseView";
import type { Release } from "../../../lib/api";
import { releaseStyles } from "./releaseStyles";

/** The result of the release's rights check. */
export function RightsMonitorCard({
  rightsTone,
  setRightsMonitorCardOpen,
  rightsMonitorCardOpen,
  statusIcon,
  rightsRouteLabel,
  rightsSourceLabel,
  release,
  locale,
  rightsFlagsForDisplay,
  rightsReviewDescription,
}: {
  rightsTone: ReturnType<typeof getRightsTone>;
  setRightsMonitorCardOpen: React.Dispatch<React.SetStateAction<boolean>>;
  rightsMonitorCardOpen: boolean;
  statusIcon: React.JSX.Element | null;
  rightsRouteLabel: string;
  rightsSourceLabel: string | null;
  release: Release;
  locale: string;
  rightsFlagsForDisplay: string[] | null | undefined;
  rightsReviewDescription: string;
}) {
  return (
    <>
      <div
        className="release-rights-monitor-card"
        style={{
          marginBottom: "var(--space-4)",
          borderRadius: "14px",
          border: "1px solid rgba(255,255,255,0.06)",
          borderLeft: `3px solid ${rightsTone.color}`,
          background: rightsTone.background,
          padding: "12px 16px",
        }}
      >
        <button
          type="button"
          className="rights-card-summary"
          onClick={() => setRightsMonitorCardOpen((v) => !v)}
          aria-expanded={rightsMonitorCardOpen}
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
          {statusIcon}
          <span style={{
            display: "inline-flex",
            alignItems: "center",
            borderRadius: "6px",
            padding: "3px 10px",
            background: rightsTone.badgeBg,
            color: rightsTone.color,
            fontWeight: 700,
            fontSize: "0.8rem",
            flexShrink: 0,
          }}>
            {rightsRouteLabel}
          </span>
          <svg
            width="16" height="16" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
            style={{
              marginLeft: "auto",
              flexShrink: 0,
              opacity: 0.5,
              transition: "transform 0.2s ease",
              transform: rightsMonitorCardOpen ? "rotate(180deg)" : "none",
            }}
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>

        {rightsMonitorCardOpen && (
          <div className="rights-card-body" style={{ marginTop: "10px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              {rightsSourceLabel && (
                <span style={{ fontSize: "0.78rem", opacity: 0.55 }}>
                  {rightsSourceLabel}
                </span>
              )}
              {release.rightsEvaluatedAt && (
                <span style={{ fontSize: "0.72rem", opacity: 0.35, fontFamily: "var(--font-mono)" }}>
                  {new Date(release.rightsEvaluatedAt).toLocaleString(locale)}
                </span>
              )}
              {rightsFlagsForDisplay && rightsFlagsForDisplay.length > 0 && (
                <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", marginLeft: "auto" }}>
                  {rightsFlagsForDisplay.map((flag) => (
                    <span key={flag} style={{
                      borderRadius: "4px",
                      padding: "2px 6px",
                      background: "rgba(255,255,255,0.05)",
                      fontSize: "0.68rem",
                      opacity: 0.6,
                      whiteSpace: "nowrap",
                    }}>
                      {formatRightsLabel(flag)}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <p style={{
              margin: "8px 0 0",
              fontSize: "0.78rem",
              opacity: 0.52,
              lineHeight: 1.5,
            }}>
              {rightsReviewDescription}
            </p>
            {release.rightsReason && (
              <p style={{
                margin: "8px 0 0",
                fontSize: "0.8rem",
                opacity: 0.55,
                lineHeight: 1.5,
              }}>
                {release.rightsReason}
              </p>
            )}
          </div>
        )}
      </div>
      <style jsx>{releaseStyles}</style>
    </>
  );
}
