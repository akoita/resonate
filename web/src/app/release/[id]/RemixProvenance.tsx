"use client";

import Link from "next/link";
import { remixProvenanceLabel } from "./releaseView";
import type { Release } from "../../../lib/api";
import { useTranslations } from "next-intl";
import { releaseStyles } from "./releaseStyles";

/** Where a remix comes from, and whether AI made it. */
export function RemixProvenance({
  remix,
}: {
  remix: NonNullable<Release["remix"]>;
}) {
  const tReleasePage = useTranslations("ReleasePage");

  return (
    <>
      <div
        className="release-remix-provenance"
        style={{
          marginTop: 12,
          padding: "10px 14px",
          borderRadius: 10,
          border: "1px solid rgba(255, 255, 255, 0.13)",
          background: "rgba(255, 255, 255, 0.04)",
          maxWidth: 560,
        }}
      >
        <p
          className="release-remix-attribution"
          style={{ margin: 0, fontSize: 13.5, color: "rgba(255,255,255,0.8)" }}
        >
          {remix.attribution}
          {remix.sources && remix.sources.length > 1 ? (
            // Mashups (#2560): both sources, each linked to its release.
            remix.sources.map((source) =>
              source.releaseId ? (
                <span key={`${source.role}-${source.trackId}`}>
                  {" · "}
                  <Link
                    href={`/release/${source.releaseId}`}
                    className="release-remix-source-link"
                    style={{ color: "var(--r-on-surface-variant)", textDecoration: "underline" }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {tReleasePage("viewSourceTrack", { trackTitle: source.trackTitle ?? (source.role === "lead" ? "track A" : "track B") })}
                  </Link>
                </span>
              ) : null,
            )
          ) : remix.sourceReleaseId && (
            <>
              {" · "}
              <Link
                href={`/release/${remix.sourceReleaseId}`}
                className="release-remix-source-link"
                style={{ color: "var(--r-on-surface-variant)", textDecoration: "underline" }}
                onClick={(e) => e.stopPropagation()}
              >
                {tReleasePage("viewSource")}
              </Link>
            </>
          )}
        </p>
        {(() => {
          const provenance = remixProvenanceLabel(remix.grounding, tReleasePage);
          if (!provenance) return null;
          return (
            <p
              className="release-remix-ai-label"
              style={{
                margin: "8px 0 0",
                fontSize: 12.5,
                color: "rgba(255,255,255,0.6)",
                display: "flex",
                alignItems: "baseline",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <span
                className={`release-remix-ai-badge release-remix-ai-badge--${
                  provenance.ai ? "ai" : "audio"
                }`}
                style={{
                  flexShrink: 0,
                  padding: "1px 8px",
                  borderRadius: 999,
                  fontSize: 11,
                  fontWeight: 600,
                  color: provenance.ai ? "#fcd34d" : "#6ee7b7",
                  background: provenance.ai
                    ? "rgba(245, 158, 11, 0.15)"
                    : "rgba(16, 185, 129, 0.15)",
                  border: `1px solid ${
                    provenance.ai
                      ? "rgba(245, 158, 11, 0.3)"
                      : "rgba(16, 185, 129, 0.3)"
                  }`,
                }}
              >
                {provenance.ai ? tReleasePage("aiGenerated") : tReleasePage("stemBased")}
              </span>
              <span className="release-remix-ai-text">{provenance.text}</span>
            </p>
          );
        })()}
      </div>
      <style jsx>{releaseStyles}</style>
    </>
  );
}
