"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import {
  getMiniPlayerOnMinimize,
  setMiniPlayerOnMinimize,
  subscribeMiniPlayerOnMinimize,
} from "../../lib/desktopControls";

/** Settings › Desktop app. The section only exists inside the desktop app. */
export default function DesktopSettingsPanel() {
  const t = useTranslations("DesktopSettings");
  const on = useSyncExternalStore(subscribeMiniPlayerOnMinimize, getMiniPlayerOnMinimize, () => false);
  return (
    <div className="settings-source">
      <label className="settings-toggle">
        <input type="checkbox" checked={on} onChange={(event) => setMiniPlayerOnMinimize(event.target.checked)} />
        <span>
          <strong>{t("miniOnMinimizeTitle")}</strong>
          <small>{t("miniOnMinimizeBody")}</small>
        </span>
      </label>
    </div>
  );
}
