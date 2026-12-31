"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { ReleaseContentProtectionData } from "../../lib/api";
import { releaseRightsLineKey, rightsLineNeedsAttention } from "../../lib/releaseRights";
import ReleaseContentProtection from "../content-protection/ReleaseContentProtection";
import { LicensingInfoSection } from "./LicensingInfoSection";
import styles from "./release.module.css";

type ReleaseAboutProps = {
  releaseId: string;
  /** `undefined` while it loads, `null` when it could not be read. */
  protection: ReleaseContentProtectionData | null | undefined;
  aiGenerated: boolean;
  /** Licence terms sit in the fold when nothing on the page sells a licence. */
  showLicenceTerms: boolean;
  /** Ways to report the release; always visible. */
  report?: ReactNode;
};

/**
 * What a listener sees about a release's rights (#3029): one plain sentence and
 * the report link. Every separate signal, with its exact label, is one tap away
 * in a native disclosure that loads only when opened.
 */
export function ReleaseAbout({ releaseId, protection, aiGenerated, showLicenceTerms, report }: ReleaseAboutProps) {
  const t = useTranslations("Release");
  const [opened, setOpened] = useState(false);
  const line = protection
    ? releaseRightsLineKey({
        reviewState: protection.rightsReviewState,
        verificationStatus: protection.rightsVerificationStatus,
        aiGenerated,
      })
    : null;

  return (
    <section className={styles.about} aria-labelledby="release-about-title" data-testid="release-about">
      <h2 id="release-about-title" className={styles.sectionTitle}>{t("aboutTitle")}</h2>
      <p
        className={styles.rightsLine}
        data-attention={line && rightsLineNeedsAttention(line) ? "" : undefined}
        aria-busy={protection === undefined || undefined}
      >
        {line ? t(`rights.${line}`) : protection === null ? t("rightsUnavailable") : "\u00a0"}
      </p>
      <details
        className={styles.fold}
        onToggle={(event) => {
          if (event.currentTarget.open) setOpened(true);
        }}
      >
        <summary>{t(showLicenceTerms ? "detailsWithLicence" : "details")}</summary>
        {opened ? (
          <div className={styles.foldBody}>
            <ReleaseContentProtection releaseId={releaseId} />
            {showLicenceTerms ? <LicensingInfoSection /> : null}
          </div>
        ) : null}
      </details>
      {report}
    </section>
  );
}

/** Licence terms for people who manage the release, when no licence is on sale. */
export function LicenceTermsFold() {
  const t = useTranslations("Release");
  return (
    <details className={styles.fold}>
      <summary>{t("licenceTerms")}</summary>
      <div className={styles.foldBody}>
        <LicensingInfoSection />
      </div>
    </details>
  );
}
