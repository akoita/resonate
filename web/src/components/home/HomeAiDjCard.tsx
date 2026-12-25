import Link from "next/link";
import type { CSSProperties } from "react";
import { useTranslations } from "next-intl";
import { SESSION_PRESETS } from "../agent/sessionPresetData";
import { presetNameLabel } from "../../lib/djPresetLabels";
import { AI_DJ_HREF, aiDjStarterHref } from "../../lib/aiDjRoute";

/** The Moments starters (a feel across every genre) fit everyone, so Home offers those. */
const HOME_STARTERS = SESSION_PRESETS.filter((preset) => preset.group === "mood").slice(0, 6);

/**
 * The AI DJ on Home (#2746): a short card that leads to the AI DJ page. The
 * full session panel lives on that page, so Home no longer loads the DJ's own
 * requests. Static, so it renders on the server for everyone.
 */
export default function HomeAiDjCard() {
  const t = useTranslations("HomeShelves");
  const tDj = useTranslations("Dj");
  return (
    <div className="ng-aidj-card" data-testid="home-ai-dj-card">
      <div className="ng-aidj-card__copy">
        <p className="ng-aidj-card__lede">
          {t("dj.lede")}
        </p>
        <Link href={AI_DJ_HREF} className="ng-btn ng-btn--primary ng-aidj-card__open">
          {t("dj.open")}
        </Link>
      </div>
      <nav className="ng-aidj-card__starters" aria-label={t("dj.moments")}>
        {HOME_STARTERS.map((preset) => (
          <Link
            key={preset.intent}
            href={aiDjStarterHref(preset.intent)}
            className="ng-aidj-card__starter"
            style={{ "--starter-tone": preset.tone } as CSSProperties}
          >
            <span className="ng-aidj-card__swatch" aria-hidden="true" />
            <span>{presetNameLabel(preset.name, tDj)}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
