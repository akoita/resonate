"use client";

import React from "react";

interface LicenseBadgesProps {
  remixLicenseUsd?: number;
  commercialLicenseUsd?: number;
}

function formatUsd(n: number): string {
  if (n === 0) return "Free";
  if (n >= 1) return `$${n.toFixed(0)}`;
  return `$${n.toFixed(2)}`;
}

/**
 * Inline pill badge showing the remix license price.
 * Rendered on marketplace listing cards. Business use has no fixed price (#3133).
 */
export function LicenseBadges({ remixLicenseUsd }: LicenseBadgesProps) {
  if (remixLicenseUsd == null) return null;

  return (
    <div className="license-badges">
      {remixLicenseUsd != null && (
        <span className="license-badge license-badge--remix">
          <span className="license-badge__icon">🔄</span>
          <span className="license-badge__price">{formatUsd(remixLicenseUsd)}</span>
        </span>
      )}
    </div>
  );
}
