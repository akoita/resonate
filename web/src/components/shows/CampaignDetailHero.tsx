"use client";
import { useLocale, useTranslations } from "next-intl";
import { formatNumber } from "../../i18n/format";

import type { CSSProperties, ReactNode } from "react";
import { useEffect, useState } from "react";
import { CampaignProgress } from "./CampaignProgress";
import { registerVisibleInterval } from "../../lib/visibleInterval";
import {
  campaignDisplayTitle,
  daysUntil,
  formatMoneyCompact,
  progressRatio,
  type Campaign,
} from "../../lib/shows";

interface Props {
  campaign: Campaign;
  /**
   * Conversion slot rendered inside the hero's right column (#1373): the live
   * pledge module (tiers + wallet action) sits above the fold instead of an
   * anchor button pointing below it.
   */
  children: ReactNode;
}

export function CampaignDetailHero({ campaign, children }: Props) {
  const tShowCampaign = useTranslations("ShowCampaign");
  const t = useTranslations("Shows");
  const locale = useLocale();
  const [daysLeft, setDaysLeft] = useState(0);

  useEffect(() => {
    const tick = () => setDaysLeft(daysUntil(campaign.deadline));
    tick();
    return registerVisibleInterval(tick, 60_000);
  }, [campaign.deadline]);

  const targetDateFmt = new Date(campaign.targetDate).toLocaleDateString(locale === "en" ? "en-GB" : locale, {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const deadlineFmt = new Date(campaign.deadline).toLocaleDateString(locale === "en" ? "en-GB" : locale, {
    day: "numeric",
    month: "short",
  });
  const progressPct = Math.round(progressRatio(campaign) * 100);
  const backersNeeded = Math.max(0, campaign.thresholdBackers - campaign.backerCount);
  const hasLinkedEscrow = Boolean(campaign.contractAddress && campaign.contractCampaignId);
  const displayTitle = campaignDisplayTitle(campaign);
  const interestMode = campaign.mode === "interest";
  const heroVisual = campaign.heroImage || campaign.visuals[0]?.url;
  const hasHeroImage = Boolean(heroVisual);
  const denseCopy = displayTitle.length > 54 || (campaign.venue?.length ?? 0) > 72;
  const titleParts = denseCopy && displayTitle.includes(":")
    ? displayTitle.split(/:\s*/, 2)
    : null;

  return (
    <header
      className={`campaign-detail-hero ${denseCopy ? "campaign-detail-hero--dense-copy" : ""}`}
      aria-labelledby="campaign-detail-title"
    >
      <div
        className={`campaign-detail-hero__banner ${
          hasHeroImage ? "campaign-detail-hero__banner--visual" : ""
        }`}
        style={hasHeroImage ? { "--campaign-visual": `url(${heroVisual})` } as CSSProperties : undefined}
      >
        <div className="campaign-detail-hero__banner-copy">
          <span className="campaign-detail-hero__eyebrow">
            {campaign.isSample ? tShowCampaign("sample") : tShowCampaign("featured")}
          </span>
          <h1
            id="campaign-detail-title"
            className={`campaign-detail-hero__title ${titleParts ? "campaign-detail-hero__title--split" : ""}`}
            aria-label={displayTitle}
          >
            {titleParts ? (
              <>
                <span className="campaign-detail-hero__title-main">{titleParts[0]}</span>
                <span className="campaign-detail-hero__title-accent">{titleParts[1]}</span>
              </>
            ) : displayTitle}
          </h1>
          <div className="campaign-detail-hero__meta">
            <span>
              <strong>{targetDateFmt}</strong>
            </span>
            <span>
              <strong title={campaign.venue ?? campaign.city}>
                {campaign.venue ?? campaign.city}
              </strong>
            </span>
          </div>
        </div>
      </div>

      <div className="campaign-detail-hero__lede">
        <div className="campaign-detail-hero__copy">
          <p className="campaign-detail-hero__tagline">{campaign.tagline}</p>

          {interestMode ? (
            <dl className="campaign-detail-hero__stats" aria-label={tShowCampaign("details")}>
              <div className="campaign-detail-hero__stat">
                <dt>{tShowCampaign("askingUntil")}</dt>
                <dd>
                  <strong>{tShowCampaign("daysShort", { daysLeft })}</strong>
                  <small>{tShowCampaign("closes", { deadlineFmt })}</small>
                </dd>
              </div>
              <div className="campaign-detail-hero__stat">
                <dt>{tShowCampaign("target")}</dt>
                <dd>
                  <strong title={campaign.venue ?? campaign.city}>{campaign.venue ?? campaign.city}</strong>
                  <small>{targetDateFmt}</small>
                </dd>
              </div>
            </dl>
          ) : (
          <>
          <CampaignProgress campaign={campaign} daysLeft={daysLeft} />

          <dl className="campaign-detail-hero__stats" aria-label={tShowCampaign("snapshot")}>
            <div className="campaign-detail-hero__stat">
              <dt>{tShowCampaign("fundedLabel")}</dt>
              <dd>
                <strong>{progressPct}%</strong>
                <small>{tShowCampaign("goalOf", { moneyCompact: formatMoneyCompact(campaign.goalCents, campaign.currency, locale) })}</small>
              </dd>
            </div>
            <div className="campaign-detail-hero__stat">
              <dt>{tShowCampaign("backers")}</dt>
              <dd>
                <strong>{formatNumber(campaign.backerCount, locale)}</strong>
                <small>{t("backersNeeded", { needed: Math.max(0, backersNeeded) })}</small>
              </dd>
            </div>
            <div className="campaign-detail-hero__stat">
              <dt>{tShowCampaign("deadline")}</dt>
              <dd>
                <strong>{tShowCampaign("daysShort", { daysLeft })}</strong>
                <small>{tShowCampaign("closesRefunds", { deadlineFmt })}</small>
              </dd>
            </div>
            <div className="campaign-detail-hero__stat">
              <dt>{tShowCampaign("target")}</dt>
              <dd>
                <strong title={campaign.venue ?? campaign.city}>{campaign.venue ?? campaign.city}</strong>
                <small>{targetDateFmt}</small>
              </dd>
            </div>
          </dl>

          <p className="campaign-detail-hero__trust-line">
            {campaign.isSample
              ? tShowCampaign("sampleBody")
              : hasLinkedEscrow
                ? tShowCampaign("heldBody")
                : tShowCampaign("notYetBody")}
            {hasLinkedEscrow && campaign.etherscanUrl ? (
              <>
                {" "}
                <a
                  href={campaign.etherscanUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  aria-label={tShowCampaign("ledgerLabel")}
                >
                  {tShowCampaign("ledger")}
                </a>
              </>
            ) : null}
          </p>
          </>
          )}
          {interestMode ? (
            <p className="campaign-detail-hero__trust-line">
              {tShowCampaign("interestBody")}
            </p>
          ) : null}
        </div>

        <div
          id="campaign-pledge-rail"
          className="campaign-detail-hero__pledge"
          aria-label={interestMode ? tShowCampaign("sayCome") : tShowCampaign("pledgeHere")}
        >
          {children}
        </div>
      </div>
    </header>
  );
}
