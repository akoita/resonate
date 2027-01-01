import Link from "next/link";
import { useTranslations } from "next-intl";
import { DesktopAppLink } from "../download/DesktopAppLink";
import { LanguageSelect } from "../settings/LanguageSelect";
import { showcaseFeaturesUrl, showcaseSiteUrl } from "../../lib/showcase";

export function LegalFooter() {
  const site = showcaseSiteUrl();
  const features = showcaseFeaturesUrl();
  const t = useTranslations("Footer");
  return (
    <footer className="legal-footer" aria-label={t("label")}>
      <span>© {new Date().getFullYear()} Resonate</span>
      <nav aria-label={t("links")}>
        {site ? <a href={site} target="_blank" rel="noopener">{t("aboutResonate")}</a> : null}
        {features ? <a href={features} target="_blank" rel="noopener">{t("whatsNew")}</a> : null}
        <DesktopAppLink />
        <Link href="/terms">{t("terms")}</Link>
        <Link href="/privacy">{t("privacy")}</Link>
        <Link href="/refunds">{t("refunds")}</Link>
        <Link href="/imprint">{t("legalNotice")}</Link>
        <Link href="/support">{t("contactSupport")}</Link>
        <Link href="/report">{t("report")}</Link>
        <LanguageSelect />
      </nav>
    </footer>
  );
}
