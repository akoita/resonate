"use client";

import { useTranslations } from "next-intl";
import type { UploadAllowance, UploadLimitKey } from "../../lib/api";
import type { Translator } from "../../i18n/translator";

/**
 * #2659: what a new account may still upload, shown before an upload is
 * refused. Verified artists and accounts whose limits were lifted see nothing.
 */
const LABELS: Record<UploadLimitKey, Parameters<Translator<"UploadLimits">>[0]> = {
  releasesPerDay: "row.releasesPerDay",
  tracksPerDay: "row.tracksPerDay",
  releasesTotal: "row.releasesTotal",
  tracksTotal: "row.tracksTotal",
};

const ORDER: UploadLimitKey[] = ["releasesPerDay", "tracksPerDay", "releasesTotal", "tracksTotal"];

export function describeUploadAllowance(allowance: UploadAllowance | null, trackCount: number) {
  if (!allowance || !allowance.limited) return null;
  const rows = ORDER.flatMap((key) => {
    const limit = allowance.limits[key];
    if (limit === null || limit === undefined) return [];
    const remaining = allowance.remaining?.[key] ?? limit;
    return [{ key, limit, remaining, labelKey: LABELS[key] }];
  });
  if (rows.length === 0) return null;
  const needed: Record<UploadLimitKey, number> = {
    releasesPerDay: 1,
    releasesTotal: 1,
    tracksPerDay: Math.max(1, trackCount),
    tracksTotal: Math.max(1, trackCount),
  };
  const blocking = rows.find((row) => row.remaining < needed[row.key]) ?? null;
  // Worth a word once this upload leaves a fifth of a limit or less (#3032).
  const close = rows.some((row) => row.remaining - needed[row.key] <= Math.ceil(row.limit * 0.2));
  return { rows, blocking, close };
}

export default function UploadLimitsNotice({
  allowance,
  trackCount,
}: {
  allowance: UploadAllowance | null;
  trackCount: number;
}) {
  const t = useTranslations("UploadLimits");
  const described = describeUploadAllowance(allowance, trackCount);
  if (!described) return null;
  const { rows, blocking } = described;
  return (
    <section
      aria-labelledby="upload-limits-heading"
      data-blocking={blocking ? "true" : undefined}
      style={{
        background: "rgba(255,255,255,0.03)",
        border: `1px solid ${blocking ? "rgba(245, 158, 11, 0.4)" : "rgba(255,255,255,0.06)"}`,
        borderRadius: "12px",
        padding: "16px",
        marginTop: "16px",
        fontSize: "13px",
        lineHeight: 1.5,
      }}
    >
      <h3 id="upload-limits-heading" style={{ margin: "0 0 8px", fontSize: "14px", fontWeight: 600 }}>
        {t("title")}
      </h3>
      <p style={{ margin: "0 0 8px", opacity: 0.7 }}>
        {t("body")}
      </p>
      <ul style={{ margin: 0, paddingLeft: "18px" }}>
        {rows.map((row) => (
          <li key={row.key}>
            {t.rich("left", { remaining: row.remaining, limit: row.limit, label: t(row.labelKey), strong: (chunks) => <strong>{chunks}</strong> })}
          </li>
        ))}
      </ul>
      {blocking && (
        <p role="alert" style={{ margin: "10px 0 0", color: "#f59e0b" }}>
          {t("over", { limit: blocking.limit, label: t(blocking.labelKey), isEndsWith: (blocking.key.endsWith("PerDay")) ? "yes" : "no" })}
        </p>
      )}
    </section>
  );
}
