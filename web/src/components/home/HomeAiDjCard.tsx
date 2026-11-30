import Link from "next/link";
import type { CSSProperties } from "react";
import { SESSION_PRESETS } from "../agent/sessionPresetData";
import { AI_DJ_HREF, aiDjStarterHref } from "../../lib/aiDjRoute";

/** The Moments starters (a feel across every genre) fit everyone, so Home offers those. */
const HOME_STARTERS = SESSION_PRESETS.filter((preset) => preset.group === "mood").slice(0, 6);

/**
 * The AI DJ on Home (#2746): a short card that leads to the AI DJ page. The
 * full session panel lives on that page, so Home no longer loads the DJ's own
 * requests. Static, so it renders on the server for everyone.
 */
export default function HomeAiDjCard() {
  return (
    <div className="ng-aidj-card" data-testid="home-ai-dj-card">
      <div className="ng-aidj-card__copy">
        <p className="ng-aidj-card__lede">
          Tell your DJ what the session is for. It builds the queue from artists in the catalog and tells you why each
          track was picked.
        </p>
        <Link href={AI_DJ_HREF} className="ng-btn ng-btn--primary ng-aidj-card__open">
          Open AI DJ
        </Link>
      </div>
      <nav className="ng-aidj-card__starters" aria-label="Start from a moment">
        {HOME_STARTERS.map((preset) => (
          <Link
            key={preset.intent}
            href={aiDjStarterHref(preset.intent)}
            className="ng-aidj-card__starter"
            style={{ "--starter-gradient": preset.gradient } as CSSProperties}
          >
            <span className="ng-aidj-card__swatch" aria-hidden="true" />
            <span>{preset.name}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
