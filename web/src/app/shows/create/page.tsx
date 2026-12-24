import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CampaignDraftForm } from "../../../components/shows/CampaignDraftForm";
import { showDemandPrefill } from "../../../lib/showDemandPrefill";

export default async function CreateShowCampaignPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getTranslations("ShowForm");
  const prefill = showDemandPrefill(await searchParams);
  return (
    <main className="shows-surface shows-page">
      <div className="shows-create">
        <nav className="show-detail__breadcrumb" aria-label={t("breadcrumb")}>
          <Link href="/shows">{t("shows")}</Link>
          <span aria-hidden>/</span>
          <span>{t("create")}</span>
        </nav>

        <header className="shows-create__header">
          <span className="shows-home-section__kicker">{t("desk")}</span>
          <h1>{t("createTitle")}</h1>
          <p>
            {t("createBody")}
          </p>
        </header>

        <CampaignDraftForm demandPrefill={prefill} />
      </div>
    </main>
  );
}
