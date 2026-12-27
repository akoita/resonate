"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { PunchlineDropHolders as DropHolders } from "../../lib/api";

/**
 * Who holds a published drop's moments, for its artist (#3146). Every holder is
 * counted; a fan is named only when they already show their collection on a
 * public profile, so the list never reveals what a fan kept private.
 */
export function PunchlineDropHolders({ holders }: { holders: DropHolders }) {
  const t = useTranslations("Drops");
  if (holders.collectors === 0 && holders.moments.every((m) => m.pending === 0)) {
    return <p className="punchline-holders-empty">{t("holders.empty")}</p>;
  }
  return (
    <section className="punchline-holders" aria-labelledby="punchline-holders-title">
      <h4 id="punchline-holders-title" className="punchline-holders-title">
        {t("holders.title")}
      </h4>
      <p className="punchline-holders-summary">
        {t("holders.summary", { collectors: holders.collectors, sets: holders.completeSets })}
      </p>
      <ul className="punchline-holders-list">
        {holders.moments.map((moment) => (
          <li key={moment.momentId} className="punchline-holders-moment">
            <div className="punchline-holders-moment-head">
              <span className="punchline-holders-moment-title">{moment.title}</span>
              <span className="punchline-holders-moment-count">
                {t("holders.count", { holders: moment.holders, editionSize: moment.editionSize })}
              </span>
            </div>
            <p className="punchline-holders-moment-detail">
              {t("holders.how", { free: moment.freeClaims, paid: moment.paidCollects })}
              {moment.pending > 0 && <> · {t("holders.pending", { count: moment.pending })}</>}
            </p>
            {moment.publicHolders.length > 0 && (
              <ul className="punchline-holders-names">
                {moment.publicHolders.map((holder) => (
                  <li key={holder.userId}>
                    <Link href={`/community/profile/${encodeURIComponent(holder.userId)}`}>
                      {holder.displayName}
                    </Link>{" "}
                    <span className="punchline-holders-edition">
                      {t("holders.edition", { number: holder.editionNumber })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {moment.privateHolders > 0 && (
              <p className="punchline-holders-private">
                {t("holders.private", { count: moment.privateHolders })}
              </p>
            )}
          </li>
        ))}
      </ul>
      <p className="punchline-holders-note">{t("holders.note")}</p>
    </section>
  );
}
