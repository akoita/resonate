import Link from "next/link";
import { useTranslations } from "next-intl";
import { CampaignDraftEditGate } from "./CampaignDraftEditGate";
import { CampaignDraftForm } from "./CampaignDraftForm";
import { campaignDisplayTitle, campaignHref, type Campaign } from "../../lib/shows";

/** The draft edit page body, shared by the server route and the signed-in lookup (#2836). */
export function CampaignEditView({ campaign }: { campaign: Campaign }) {
  const t = useTranslations("ShowForm");
  const displayTitle = campaignDisplayTitle(campaign);

  return (
    <main className="shows-surface shows-page">
      <div className="shows-create">
        <nav className="show-detail__breadcrumb" aria-label={t("breadcrumb")}>
          <Link href="/shows">{t("shows")}</Link>
          <span aria-hidden>/</span>
          <Link href={campaignHref(campaign)}>{displayTitle}</Link>
          <span aria-hidden>/</span>
          <span>{t("edit")}</span>
        </nav>

        <header className="shows-create__header">
          <span className="shows-home-section__kicker">{t("desk")}</span>
          <h1>{t("editTitle")}</h1>
          <p>
            {t("editBody")}
          </p>
        </header>

        {campaign.rawStatus === "draft" ? (
          <CampaignDraftEditGate campaign={campaign}>
            <CampaignDraftForm campaign={campaign} />
          </CampaignDraftEditGate>
        ) : (
          <section className="shows-create__panel">
            <h2>{t("active")}</h2>
            <p>{t("activeBody")}</p>
            <Link href={campaignHref(campaign)}>{t("backToCampaign")}</Link>
          </section>
        )}
      </div>
    </main>
  );
}
