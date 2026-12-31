"use client";
import { useLocale, useTranslations } from "next-intl";

import { formatMoney, formatMoneyCompact, progressRatio, type Campaign } from "../../lib/shows";

interface Props {
  campaign: Campaign;
  daysLeft: number;
  compact?: boolean;
}

export function CampaignProgress({ campaign, daysLeft, compact = false }: Props) {
  const tShowCampaign = useTranslations("ShowCampaign");
  const t = useTranslations("Shows");
  const locale = useLocale();
  const ratio = progressRatio(campaign);
  const pct = Math.round(ratio * 100);

  const raisedFull = formatMoney(campaign.raisedCents, campaign.currency, locale);
  const goalCompact = formatMoneyCompact(campaign.goalCents, campaign.currency, locale);
  const raisedCompact = formatMoneyCompact(campaign.raisedCents, campaign.currency, locale);

  return (
    <div className={`campaign-progress ${compact ? "campaign-progress--compact" : ""}`}>
      <div className="campaign-progress__amounts tabular">
        <span className="campaign-progress__raised">
          {compact ? raisedCompact : raisedFull}
          <span className="campaign-progress__goal">{" "}{tShowCampaign("ofGoal", { goalCompact })}</span>
        </span>
        <span className="campaign-progress__pct">{pct}%</span>
      </div>

      <div
        className="campaign-progress__bar"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={tShowCampaign("reached", { pct })}
      >
        <div
          className="campaign-progress__fill"
          style={{ transform: `scaleX(${ratio})` }}
        />
      </div>

      <div className="campaign-progress__stats tabular">
        <span>
          {t.rich("backerProgress", {
            count: campaign.backerCount,
            total: Math.max(0, campaign.thresholdBackers),
            strong: (chunks) => <strong>{chunks}</strong>,
          })}
        </span>
        <span className="campaign-stat-sep" aria-hidden>
          ·
        </span>
        <span>
          {tShowCampaign.rich("daysLeft", { daysLeft, strong: (chunks) => <strong>{chunks}</strong> })}
        </span>
      </div>
    </div>
  );
}
