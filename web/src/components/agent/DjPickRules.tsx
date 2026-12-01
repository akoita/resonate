"use client";

import Link from "next/link";
import { useEffect } from "react";
import {
  DJ_PICK_RULES,
  DJ_PICK_RULES_ID,
  DJ_PICK_RULES_INTRO,
  DJ_PICK_RULES_TITLE,
  openDjPickRules,
} from "../../lib/djPickRules";

/**
 * "How your DJ picks" (#2775): a native disclosure on the AI DJ page, one tap
 * from anywhere on it. A link to `/dj#how-your-dj-picks` (the coverage line
 * uses one) opens it, also in browsers that do not open a closed `<details>`
 * on fragment navigation.
 */
export default function DjPickRules() {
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
      <summary className="dj-pick-rules-summary">{DJ_PICK_RULES_TITLE}</summary>
      <div className="dj-pick-rules-body">
        <p className="dj-pick-rules-intro">{DJ_PICK_RULES_INTRO}</p>
        <dl className="dj-pick-rules-list">
          {DJ_PICK_RULES.map((rule) => (
            <div key={rule.id} className="dj-pick-rules-item">
              <dt>{rule.term}</dt>
              <dd>{rule.description}</dd>
            </div>
          ))}
        </dl>
        <p className="dj-pick-rules-more">
          <Link href="/help/how-recommendations-work">How recommendations work</Link>
        </p>
      </div>
    </details>
  );
}
