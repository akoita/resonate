import { useTranslations, useLocale } from "next-intl";
import { CampaignPledgeAnchor } from "./CampaignPledgeAnchor";
import { formatMoneyCompact, progressRatio, type Campaign } from "../../lib/shows";

interface Props {
  campaign: Campaign;
}

export function CampaignMobilePledgeBar({ campaign }: Props) {
  const t = useTranslations("ShowCampaign");
  const locale = useLocale();
  const pct = Math.round(progressRatio(campaign) * 100);

  return (
    <div className="show-detail__mobile-pledge-bar" aria-label={t("mobilePledge")}>
      <div className="show-detail__mobile-pledge-progress">
        <strong>{t("funded", { pct })}</strong>
        <span className="tabular">
          {t("raisedOf", { moneyCompact: formatMoneyCompact(campaign.raisedCents, campaign.currency, locale), moneyCompact2: formatMoneyCompact(campaign.goalCents, campaign.currency, locale) })}
        </span>
      </div>
      <CampaignPledgeAnchor
        className="show-detail__mobile-pledge-action"
        aria-label={t("jumpToTiers")}
      >
        {t("pledge")}
      </CampaignPledgeAnchor>
    </div>
  );
}
