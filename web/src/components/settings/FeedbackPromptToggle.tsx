"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { useSurfaceEnabled } from "../../hooks/useProductSurfaces";
import {
  FEEDBACK_PROMPT_UNAVAILABLE,
  getFeedbackPromptSnapshot,
  parseFeedbackPromptState,
  setFeedbackPromptOff,
  subscribeFeedbackPrompt,
} from "../../lib/feedback";

/** Settings › Help & tips: whether the app may ask how something went (#3034). Kept in this browser. */
export default function FeedbackPromptToggle() {
  const t = useTranslations("Feedback");
  const enabled = useSurfaceEnabled("feedback");
  const raw = useSyncExternalStore(subscribeFeedbackPrompt, getFeedbackPromptSnapshot, () => FEEDBACK_PROMPT_UNAVAILABLE);
  if (!enabled) return null;
  const available = raw !== FEEDBACK_PROMPT_UNAVAILABLE;
  return (
    <div className="settings-source" style={{ marginTop: 16 }}>
      <label className="settings-toggle">
        <input
          type="checkbox"
          checked={available && !parseFeedbackPromptState(raw).off}
          disabled={!available}
          onChange={(event) => setFeedbackPromptOff(!event.target.checked)}
        />
        <span>
          <strong>{t("settingTitle")}</strong>
          <small>{t("settingBody")}</small>
        </span>
      </label>
    </div>
  );
}
