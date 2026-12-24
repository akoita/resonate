"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { requestPersonalDataExport, saveBlobAsDownload } from "../../lib/api";
import type { Translator } from "../../i18n/translator";

type ToastFn = (toast: { type: "success" | "error" | "info" | "warning"; title: string; message: string }) => void;

type Props = {
  token: string | null | undefined;
  addToast: ToastFn;
};

/**
 * #1771: where a person takes a copy of their own data away with them.
 *
 * Two things this panel refuses to do. It does not promise more than we can
 * give: the file is what Resonate holds in its own systems, and the copy says
 * so in the same breath as the offer, next to the button, rather than in a
 * footnote nobody reads. And it does not pretend the button is instant — a
 * long history takes a while to assemble, so the control says it is working
 * and stays disabled until the file is in the browser's hands.
 */
export default function DataExportPanel({ token, addToast }: Props) {
  const t = useTranslations("DataExport");
  const [downloading, setDownloading] = useState(false);

  const download = async () => {
    // The guard, not just the disabled attribute: a second request while the
    // first is still streaming would spend one of the three the server allows
    // per hour on a file this person is already getting.
    if (!token || downloading) return;
    setDownloading(true);
    try {
      await downloadPersonalDataExport(token, addToast, t);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <DataExportCard
      downloading={downloading}
      signedIn={Boolean(token)}
      onDownload={() => void download()}
    />
  );
}

/**
 * Fetch the export and hand it to the browser, saying plainly which of the
 * three outcomes happened. Kept out of the component so the rate-limited case
 * can be asserted as its own message rather than as a generic failure.
 */
export async function downloadPersonalDataExport(token: string, addToast: ToastFn, t: Translator<"DataExport">): Promise<void> {
  try {
    const result = await requestPersonalDataExport(token);

    if (result.status === "rate_limited") {
      // Nothing went wrong and nothing is missing: they already have a recent
      // copy. Saying "error" here would read as data loss.
      addToast({
        type: "info",
        title: t("tooSoon.title"),
        message: t("tooSoon.message"),
      });
      return;
    }

    if (!saveBlobAsDownload(result.blob, result.filename)) {
      throw new Error(t("browserFailed"));
    }

    addToast({
      type: "success",
      title: t("started.title"),
      message: t("started.message", { filename: result.filename }),
    });
  } catch {
    addToast({
      type: "error",
      title: t("failed.title"),
      message: t("failed.message"),
    });
  }
}

/**
 * The panel itself, kept presentational so the honest-limits copy and the
 * in-progress state can be asserted without an auth session.
 */
export function DataExportCard({
  downloading,
  signedIn,
  onDownload,
}: {
  downloading: boolean;
  signedIn: boolean;
  onDownload: () => void;
}) {
  const t = useTranslations("DataExport");
  return (
    <div className="settings-section">
      <div className="settings-section-header">
        <div>
          <span className="settings-kicker">{t("kicker")}</span>
          <h2 className="settings-section-title">{t("title")}</h2>
          <p className="settings-copy">
            {t("lead")}
          </p>
        </div>
      </div>

      <div className="settings-source">
        <div className="settings-source-actions">
          <button
            type="button"
            className="ui-btn ui-btn-primary"
            onClick={onDownload}
            disabled={!signedIn || downloading}
          >
            {downloading ? t("preparing") : t("download")}
          </button>
        </div>
        <p className="settings-copy">
          {downloading
            ? t("wait")
            : t("yours")}
        </p>
        <p className="settings-copy">
          {t("scope")}
        </p>
      </div>
    </div>
  );
}
