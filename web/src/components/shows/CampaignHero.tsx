"use client";

import Link from "next/link";
import type { CSSProperties } from "react";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { CampaignProgress } from "./CampaignProgress";
import { registerVisibleInterval } from "../../lib/visibleInterval";
import {
  campaignDisplayInitial,
  campaignDisplayTitle,
  campaignRouteCode,
  daysUntil,
  type Campaign,
} from "../../lib/shows";

interface Props {
  campaign: Campaign;
}

export function CampaignHero({ campaign }: Props) {
  const t = useTranslations("ShowsList");
  const [daysLeft, setDaysLeft] = useState(0);

  useEffect(() => {
    const tick = () => setDaysLeft(daysUntil(campaign.deadline));
    tick();
    return registerVisibleInterval(tick, 60_000);
  }, [campaign.deadline]);

  const targetDateFmt = new Date(campaign.targetDate).toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
  });

  const displayTitle = campaignDisplayTitle(campaign);
  const monogram = campaignDisplayInitial(campaign);
  const routeCode = campaignRouteCode(campaign);
  const heroVisual = campaign.heroImage || campaign.visuals[0]?.url;
  const hasHeroImage = Boolean(heroVisual);
  const hasLinkedEscrow = Boolean(campaign.contractAddress && campaign.contractCampaignId);
  const denseCopy = displayTitle.length > 54
    || (campaign.venue?.length ?? 0) > 72;
  const titleParts = denseCopy && displayTitle.includes(":")
    ? displayTitle.split(/:\s*/, 2)
    : null;

  return (
    <article
      className={`campaign-hero ${hasHeroImage ? "campaign-hero--visual" : ""} ${
        denseCopy ? "campaign-hero--dense-copy" : ""
      }`}
      style={hasHeroImage ? { "--campaign-visual": `url(${heroVisual})` } as CSSProperties : undefined}
    >
      <div className="campaign-hero__body">
        <span className="campaign-hero__eyebrow">
          {campaign.isSample ? t("hero.sample") : t("hero.featured")}
        </span>
        <h1
          className={`campaign-hero__title ${titleParts ? "campaign-hero__title--split" : ""}`}
          aria-label={displayTitle}
        >
          {titleParts ? (
            <>
              <span className="campaign-hero__title-main">{titleParts[0]}</span>
              <span className="campaign-hero__title-accent">{titleParts[1]}</span>
            </>
          ) : displayTitle}
        </h1>
        <div className="campaign-hero__meta">
          <span>
            <strong>{targetDateFmt}</strong>
          </span>
          {campaign.venue ? (
            <span>
              <strong title={campaign.venue}>{campaign.venue}</strong>
            </span>
          ) : null}
        </div>
        <p className="campaign-hero__tagline">{campaign.tagline}</p>

        <CampaignProgress campaign={campaign} daysLeft={daysLeft} />

        <div className="campaign-hero__actions">
          <Link
            href={`/shows/${campaign.id}`}
            className="campaign-hero__cta-primary"
            aria-label={t("hero.signalAria")}
          >
            {t("hero.signal")}
          </Link>
          {hasLinkedEscrow && campaign.etherscanUrl ? (
            <a
              href={campaign.etherscanUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="campaign-hero__cta-secondary"
              aria-label={t("hero.contractAria")}
            >
              {t("hero.contract")}
            </a>
          ) : null}
        </div>

        <p className="campaign-hero__trust">
          {campaign.isSample
            ? t("hero.sampleNote")
            : hasLinkedEscrow
              ? t("hero.refundNote")
              : t("hero.notYet")}
        </p>
      </div>

      <div
        className={`campaign-hero__art ${hasHeroImage ? "campaign-hero__art--image" : ""}`}
        aria-hidden
      >
        <span className="campaign-hero__art-ribbon">{t("hero.route")}</span>
        {hasHeroImage ? (
          <div className="campaign-hero__visual-caption">
            <span>{routeCode}</span>
            <span>{campaign.city}</span>
          </div>
        ) : (
          <>
            <div className="campaign-hero__art-grid">
              <span />
              <span />
              <span />
              <span />
            </div>
            <span className="campaign-hero__art-monogram">{monogram}</span>
            <span className="campaign-hero__art-city">{campaign.city}</span>
            <div className="campaign-hero__art-footer">
              <span>{routeCode}</span>
              <span>{campaign.status}</span>
            </div>
          </>
        )}
      </div>
    </article>
  );
}
