"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { LicenseTermsPreview } from "../marketplace/LicenseTermsPreview";
import "../../styles/license-terms.css";

/**
 * Public-facing licensing info — release-level, not per-track.
 * Shows the 3 license tiers (Personal / Remix / Commercial) with
 * descriptions, rights hierarchy, and expandable legal terms.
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

        {/* Commercial */}
        <div className="licensing-tier licensing-tier--commercial">
          <div className="licensing-tier__name">{t("commercial")}</div>
          <div className="licensing-tier__desc">
            {t("commercialBody")}
          </div>
          <div className="licensing-tier__includes">
            {t("includesAll")}
          </div>
          <LicenseTermsPreview licenseType="commercial" />
        </div>
      </div>
    </div>
  );
}
