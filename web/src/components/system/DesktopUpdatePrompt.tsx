"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useDesktopUpdate } from "../../hooks/useDesktopUpdate";
import { desktopBridge } from "../../lib/desktopApp";

/**
 * Offers a new version of the installed desktop app (#781). On "Update" the
 * shell downloads it, installs it and restarts; where it can't replace itself
 * (a Mac app without an Apple certificate) the button downloads the file.
 */
export function DesktopUpdatePrompt() {
  const t = useTranslations("DesktopUpdate");
  const update = useDesktopUpdate();
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  if (!update || update.version === dismissedVersion) return null;

  const { status, method, percent } = update;
  const working = status === "downloading" || status === "restarting";
  const failed = status === "failed";
  const text = working
    ? { title: t(status), hint: t("restartsAlone") }
    : failed
      ? { title: t("failed"), hint: t("failedHint") }
      : { title: t("title"), hint: t(method === "install" ? "restartsAlone" : "installOver") };

  return (
    <div className="update-prompt" role="status" aria-live="polite">
      <span className="update-prompt__dot" aria-hidden />
      <div className="update-prompt__text">
        <strong className="update-prompt__title">
          {text.title}
          {status === "downloading" ? <span aria-hidden> {percent}%</span> : null}
        </strong>
        <span className="update-prompt__hint">
          {text.hint}
          {failed ? <> <Link href="/download">{t("downloadInstead")}</Link></> : null}
        </span>
      </div>
      {working ? null : (
        <>
          <button type="button" className="update-prompt__refresh" onClick={() => void desktopBridge()?.installUpdate?.()}>
            {failed ? t("tryAgain") : t(method === "install" ? "update" : "download")}
          </button>
          <button
            type="button"
            className="update-prompt__dismiss"
            aria-label={t("dismiss")}
            onClick={() => setDismissedVersion(update.version)}
          >
            <span aria-hidden>✕</span>
          </button>
        </>
      )}
    </div>
  );
}
