"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

/**
 * Guided session-reset dialog (#1199). Shown when the app detects it is now
 * talking to a new or reset backend environment, so a returning user's saved
 * sign-in no longer applies. The copy is deliberately reassuring about
 * passkeys: we never delete them, and they still control any on-chain account.
 */
export function SessionResetDialog({
  isOpen,
  onReset,
  onDismiss,
}: {
  isOpen: boolean;
  onReset: () => void | Promise<void>;
  onDismiss: () => void;
}) {
  const t = useTranslations("SessionReset");
  const [mounted, setMounted] = useState(false);
  const [working, setWorking] = useState(false);

  useEffect(() => setMounted(true), []);

  if (!mounted || !isOpen) return null;

  const handleReset = async () => {
    setWorking(true);
    try {
      await onReset();
    } finally {
      // The reset reloads the page; if it somehow returns, re-enable.
      setWorking(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-reset-title"
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/70 p-4"
    >
      <div className="w-full max-w-md rounded-xl border border-zinc-700 bg-zinc-900 p-6 shadow-2xl">
        <h2
          id="session-reset-title"
          className="text-lg font-semibold text-white"
        >
          {t("title")}
        </h2>
        <div className="mt-3 space-y-3 text-sm text-zinc-300">
          <p>
            {t("lead")}
          </p>
          <p>
            {t("what")}
          </p>
          <p className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-200">
            <span className="font-medium">{t("passkeySafe")}</span>{" "}{t("passkeyBody")}
          </p>
          <p className="text-xs text-zinc-500">
            {t("hardRefresh")}
          </p>
        </div>
        <div className="mt-5 flex items-center justify-end gap-3">
          <button
            type="button"
            className="ui-btn ui-btn-ghost"
            onClick={onDismiss}
            disabled={working}
          >
            {t("notNow")}
          </button>
          <button
            type="button"
            className="ui-btn ui-btn-primary"
            onClick={() => void handleReset()}
            disabled={working}
          >
            {working ? t("resetting") : t("reset")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
