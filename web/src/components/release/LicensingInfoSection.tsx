"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { LicenseTermsPreview } from "../marketplace/LicenseTermsPreview";
import "../../styles/license-terms.css";

/**
 * Public-facing licensing info — release-level, not per-track.
 * Shows the two licences sold at a fixed price (Personal, Remix) with
 * descriptions, rights hierarchy and expandable legal terms, and says that
 * business use is by request to the artist (#3133).
 */
export function LicensingInfoSection() {
  const t = useTranslations("Licensing");
  return (
    <div className="licensing-info">
      <div className="licensing-info__header">
        <span className="licensing-info__icon">📜</span>
        <span className="licensing-info__title">{t("title")}</span>
      </div>

      <div className="licensing-info__grid">
        {/* Personal */}
        <div className="licensing-tier licensing-tier--personal">
          <div className="licensing-tier__name">{t("personal")}</div>
          <div className="licensing-tier__desc">
            {t("personalBody")}
          </div>
          <LicenseTermsPreview licenseType="personal" />
        </div>

        {/* Remix */}
        <div className="licensing-tier licensing-tier--remix">
          <div className="licensing-tier__name">{t("remix")}</div>
          <div className="licensing-tier__desc">
            {t("remixBody")}
          </div>
          <div className="licensing-tier__includes">
            {t("includesPersonal")}
          </div>
          <LicenseTermsPreview licenseType="remix" />
        </div>

        {/* Business use: no fixed price, asked of the artist */}
        <div className="licensing-tier licensing-tier--commercial">
          <div className="licensing-tier__name">{t("business")}</div>
          <div className="licensing-tier__desc">
            {t("businessBody")}
          </div>
          <div className="licensing-tier__includes">
            {t("businessHow")}
          </div>
        </div>
      </div>
    </div>
  );
}
