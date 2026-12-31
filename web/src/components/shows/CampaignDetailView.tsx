import Link from "next/link";
import { useTranslations } from "next-intl";
import { RecordRecentView } from "../home/RecordRecentView";
import { CampaignDetailHero } from "./CampaignDetailHero";
import { CampaignDraftOwnerBar } from "./CampaignDraftOwnerBar";
import { CampaignGallery } from "./CampaignGallery";
import { CampaignCommunityPanel } from "./CampaignCommunityPanel";
import { CampaignMobilePledgeBar } from "./CampaignMobilePledgeBar";
import { CampaignOperatorPanel } from "./CampaignOperatorPanel";
import { PledgeIntentPanel } from "./PledgeIntentPanel";
import { ShowInterestOwnerPanel } from "./ShowInterestOwnerPanel";
import { ShowInterestPanel } from "./ShowInterestPanel";
import { SurfaceGate } from "../system/SurfaceGate";
import { CampaignTrustPanel } from "./CampaignTrustPanel";
import {
  campaignArtistHref,
  campaignDisplayTitle,
  type Campaign,
  type CampaignTier,
} from "../../lib/shows";
import type { Translator } from "../../i18n/translator";

/**
 * The campaign page body. Shared by the server route and by the signed-in
 * lookup (#2836) that shows a restricted artist's campaign to viewers allowed
 * to see it, so it uses no server-only API.
 */
export function CampaignDetailView({
  campaign,
  requestedId,
}: {
  campaign: Campaign;
  requestedId: string;
}) {
  const tShowForm = useTranslations("ShowForm");
  const t = useTranslations("ShowDetail");
  // #2668: an interest campaign shows "I would come" and no payment element.
  const interestMode = campaign.mode === "interest";
  const displayTitle = campaignDisplayTitle(campaign);
  const tiers = campaign.tiers.length > 0
    ? campaign.tiers
    : defaultTiers(campaign.currency, t);
  const galleryVisuals = campaign.visuals
    .filter((visual) => visual.role === "gallery")
    .slice(0, 6);
  const showExpandedPitch = displayTitle.length > 54 || campaign.tagline.length > 220;
  const artistHref = campaignArtistHref(campaign);

  return (
    <main className="shows-surface shows-page">
      <div className="show-detail">
        <div className="show-detail__topline">
          <nav className="show-detail__breadcrumb" aria-label={tShowForm("breadcrumb")}>
            <Link href="/shows">{tShowForm("shows")}</Link>
            <span aria-hidden>/</span>
            <span>{displayTitle}</span>
          </nav>
          <Link
            href={artistHref}
            className="show-detail__artist-link"
            aria-label={t("listenLabel", { artistName: campaign.artistName })}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 18V5l12-2v13" />
              <circle cx="6" cy="18" r="3" />
              <circle cx="18" cy="16" r="3" />
            </svg>
            <span>
              {t.rich("listen", { artistName: campaign.artistName, strong: (chunks) => <strong>{chunks}</strong> })}
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        </div>

        {/* #2735: remembered on this device for Home's "Jump back in". */}
        {campaign.rawStatus !== "draft" ? (
          <RecordRecentView
            view={{
              kind: "show",
              id: campaign.id,
              title: displayTitle,
              subtitle: [campaign.artistName, campaign.city].filter(Boolean).join(" · "),
              imageUrl: campaign.cardImage || campaign.heroImage || campaign.visuals[0]?.url || null,
              href: `/shows/${encodeURIComponent(requestedId)}`,
            }}
          />
        ) : null}
        <CampaignDraftOwnerBar campaign={campaign} />
        <ShowInterestOwnerPanel campaign={campaign} />

        <CampaignDetailHero campaign={campaign}>
          {interestMode ? (
            <ShowInterestPanel campaign={campaign} />
          ) : (
          <SurfaceGate
            surface="showsPledging"
            fallback={
              <p className="show-detail__pledging-off" role="status">
                {t("noPledging")}
              </p>
            }
          >
            <PledgeIntentPanel campaign={campaign} fallbackTiers={tiers} />
          </SurfaceGate>
          )}
        </CampaignDetailHero>

        <div className="show-detail__body">
          <div className="show-detail__narrative">
            {showExpandedPitch ? (
              <section className="show-detail__pitch" aria-label={t("pitch")}>
                <span className="shows-home-section__kicker">{t("pitch")}</span>
                <p>{campaign.tagline}</p>
              </section>
            ) : null}

            {campaign.artistSummary ? (
              <section className="show-detail__artist-story" aria-label={t("about", { artistName: campaign.artistName })}>
                {campaign.artistImage ? (
                  // eslint-disable-next-line @next/next/no-img-element -- artist media is supplied by the backend fixture manifest.
                  <img src={campaign.artistImage} alt={campaign.artistName} />
                ) : null}
                <div>
                  <span className="shows-home-section__kicker">{t("meet")}</span>
                  <h2 className="shows-home-section__title">
                    <Link href={artistHref}>{campaign.artistName}</Link>
                  </h2>
                  <p>{campaign.artistSummary}</p>
                  {Object.keys(campaign.artistLinks).length > 0 ? (
                    <nav className="show-detail__artist-links" aria-label={t("links", { artistName: campaign.artistName })}>
                      {Object.entries(campaign.artistLinks).map(([label, url]) => (
                        <a key={label} href={url} target="_blank" rel="noreferrer noopener">
                          {label.replace(/(^|_)(\w)/g, (_match, _separator, letter: string) => ` ${letter.toUpperCase()}`).trim()} ↗
                        </a>
                      ))}
                    </nav>
                  ) : null}
                </div>
              </section>
            ) : null}

            {galleryVisuals.length > 0 ? (
              <section aria-label={t("visuals")}>
                <div className="shows-home-section__header" style={{ marginBottom: 18 }}>
                  <span className="shows-home-section__kicker">{t("gallery")}</span>
                  <h2 className="shows-home-section__title">{t("pictures")}</h2>
                </div>
                <CampaignGallery visuals={galleryVisuals} />
              </section>
            ) : null}

            <article className="show-detail__brief">
              <div>
                <span className="shows-home-section__kicker">{t("why")}</span>
                <h2 className="shows-home-section__title">{t("whyTitle")}</h2>
                <p>
                  {t("whyBody", { city: campaign.city })}
                </p>
              </div>
              <ul className="show-detail__brief-points" aria-label={t("gives")}>
                <li>{t("give1")}</li>
                <li>{t("give2")}</li>
                <li>{t("give3")}</li>
              </ul>
            </article>

            <section>
              <div className="shows-home-section__header" style={{ marginBottom: 20 }}>
                <span className="shows-home-section__kicker">{t("how")}</span>
                <h2 className="shows-home-section__title">
                  {t("howTitle")}
                </h2>
              </div>
              <ol className="show-detail__how">
                <li className="show-detail__step">
                  <span className="show-detail__step-num">{t("step1")}</span>
                  <h3 className="show-detail__step-title">{t("step1Title")}</h3>
                  <p className="show-detail__step-body">
                    {t("step1Body")}
                  </p>
                </li>
                <li className="show-detail__step">
                  <span className="show-detail__step-num">{t("step2")}</span>
                  <h3 className="show-detail__step-title">{t("step2Title")}</h3>
                  <p className="show-detail__step-body">
                    {t("step2Body", { city: campaign.city })}
                  </p>
                </li>
                <li className="show-detail__step">
                  <span className="show-detail__step-num">{t("step3")}</span>
                  <h3 className="show-detail__step-title">{t("step3Title")}</h3>
                  <p className="show-detail__step-body">
                    {t("step3Body")}
                  </p>
                </li>
              </ol>
            </section>

            <CampaignCommunityPanel campaign={campaign} />

            <section className="show-detail__notice" aria-live="polite">
              <div>
                <h3 className="show-detail__notice-title">
                  {t("howPledging")}
                </h3>
                <p className="show-detail__notice-body">
                  {t("howPledgingBody")}
                </p>
              </div>
              <a
                href="https://x.com/aboobakar"
                target="_blank"
                rel="noreferrer noopener"
                className="show-detail__notice-link"
              >
                {t("follow")}
              </a>
            </section>
          </div>

          {interestMode ? null : (
          <aside
            className="show-detail__pledge-rail"
            aria-label={t("trust")}
          >
            <CampaignTrustPanel campaign={campaign} />
          </aside>
          )}
        </div>

        <CampaignOperatorPanel campaign={campaign} />
        {interestMode ? null : (
          <SurfaceGate surface="showsPledging">
            <CampaignMobilePledgeBar campaign={campaign} />
          </SurfaceGate>
        )}
      </div>
    </main>
  );
}

function defaultTiers(currency: "EUR" | "USD", t: Translator<"ShowDetail">): CampaignTier[] {
  return [
    {
      id: "fan-signal",
      title: t("tier.fan"),
      amountCents: 2_500,
      currency,
      paymentAssetSymbol: "USDC",
      description: t("tier.fanBody"),
    },
    {
      id: "ticket-intent",
      title: t("tier.ticket"),
      amountCents: 7_500,
      currency,
      paymentAssetSymbol: "USDC",
      description: t("tier.ticketBody"),
    },
    {
      id: "patron-circle",
      title: t("tier.patron"),
      amountCents: 25_000,
      currency,
      paymentAssetSymbol: "USDC",
      description: t("tier.patronBody"),
    },
  ];
}
