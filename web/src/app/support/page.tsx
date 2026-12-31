import type { Metadata } from "next";
import Link from "next/link";
import { useTranslations } from "next-intl";
import SupportRequestForm from "../../components/support/SupportRequestForm";
import { operatorContactEmail } from "../../lib/legalDocuments";

export const metadata: Metadata = { title: "Contact support" };

/** Contact support (#2667): a short form for everyone, signed in or not. */
export default function SupportPage() {
  const t = useTranslations("Support");
  const contact = operatorContactEmail();
  return (
    <main className="report-page">
      <h1>{t("title")}</h1>
      <p className="report-page__lead">
        {t.rich("lead", { link: (chunks) => <Link href="/help">{chunks}</Link> })}
      </p>
      <p className="report-page__lead">
        {t.rich("report", { link: (chunks) => <Link href="/report">{chunks}</Link> })}
        {contact ? (
          <>
            {" "}{t.rich("write", { contact, link: (chunks) => <a href={`mailto:${contact}`}>{chunks}</a> })}
          </>
        ) : null}
      </p>
      <SupportRequestForm />
    </main>
  );
}
