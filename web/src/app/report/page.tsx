import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import TakedownReportForm from "../../components/takedown/TakedownReportForm";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Report");
  return { title: t("page.title") };
}

function single(value: string | string[] | undefined): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return first && first.length <= 64 ? first : undefined;
}

/** The public notice channel named in the Terms (#2664): no account, no stake. */
export default async function ReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const t = await getTranslations("Report");
  return (
    <main className="report-page">
      <h1>{t("page.title")}</h1>
      <p className="report-page__lead">{t("page.lead")}</p>
      <p className="report-page__lead">
        {t.rich("page.respond", { link: (chunks) => <Link href="/report/respond">{chunks}</Link> })}
      </p>
      <TakedownReportForm initialReleaseId={single(params.release)} initialTrackId={single(params.track)} />
    </main>
  );
}
