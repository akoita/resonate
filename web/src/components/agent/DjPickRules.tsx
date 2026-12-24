"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { DJ_PICK_RULES, DJ_PICK_RULES_ID, openDjPickRules } from "../../lib/djPickRules";

/**
 * "How your DJ picks" (#2775): a native disclosure on the AI DJ page, one tap
 * from anywhere on it. A link to `/dj#how-your-dj-picks` (the coverage line
 * uses one) opens it, also in browsers that do not open a closed `<details>`
 * on fragment navigation.
 */
export default function DjPickRules() {
  const t = useTranslations("Dj");
  useEffect(() => {
    const openIfTargeted = () => {
      if (window.location.hash === `#${DJ_PICK_RULES_ID}`) openDjPickRules(document, { focus: false });
    };
    openIfTargeted();
    window.addEventListener("hashchange", openIfTargeted);
    return () => window.removeEventListener("hashchange", openIfTargeted);
  }, []);

  return (
    <details id={DJ_PICK_RULES_ID} className="dj-pick-rules">
      <summary className="dj-pick-rules-summary">{t("rules.title")}</summary>
      <div className="dj-pick-rules-body">
        <p className="dj-pick-rules-intro">{t("rules.intro")}</p>
        <dl className="dj-pick-rules-list">
          {DJ_PICK_RULES.map((rule) => (
            <div key={rule.id} className="dj-pick-rules-item">
              <dt>{t(`rules.${rule.messageKey}.term`)}</dt>
              <dd>{t(`rules.${rule.messageKey}.description`)}</dd>
            </div>
          ))}
        </dl>
        <p className="dj-pick-rules-more">
          <Link href="/help/how-recommendations-work">{t("rules.more")}</Link>
        </p>
      </div>
    </details>
  );
}
