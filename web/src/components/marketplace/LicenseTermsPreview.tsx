"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { LicenseType } from "./LicenseTypeSelector";

/** The rows of each licence, in reading order. Words: `Licensing.terms` in the message catalogs. */
const LICENSE_TERM_ROWS = ["get", "may", "mayNot", "credit", "duration", "transfer", "payment"] as const;

/**
 * The licence a buyer receives. The Terms of Service (section 7) say that the
 * licence is the one shown here, so these rows must match what the code allows:
 * publishing on Resonate needs `remix`, export and sale need `commercial`, which
 * is no longer sold (#3133).
 */
export function LicenseTermsPreview({ licenseType }: { licenseType: LicenseType }) {
  const t = useTranslations("Licensing.terms");
  const [expanded, setExpanded] = useState(false);

  return (
    <div className={`license-terms ${expanded ? "license-terms--expanded" : ""}`}>
      <button
        className="license-terms__toggle"
        onClick={() => setExpanded(v => !v)}
        type="button"
        aria-expanded={expanded}
      >
        <span className="license-terms__toggle-icon" aria-hidden="true">{expanded ? "▾" : "▸"}</span>
        <span className="license-terms__toggle-text">{expanded ? t("hide") : t("view")}</span>
        <span className="license-terms__toggle-badge" aria-hidden="true">📄</span>
      </button>

      {expanded && <LicenseTermsTable licenseType={licenseType} />}
    </div>
  );
}

export function LicenseTermsTable({ licenseType }: { licenseType: LicenseType }) {
  const t = useTranslations("Licensing.terms");
  return (
    <div className="license-terms__content">
      <table className="license-terms__table">
        <tbody>
          {LICENSE_TERM_ROWS.map((row) => (
            <tr key={row} className="license-terms__row">
              <th scope="row" className="license-terms__term">{t(`rows.${row}`)}</th>
              <td className="license-terms__value">{t(`${licenseType}.${row}`)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="license-terms__note">
        {t.rich("note", { terms: (chunks) => <a href="/terms" target="_blank" rel="noopener">{chunks}</a> })}
      </p>
    </div>
  );
}
