import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslations } from "next-intl";

const LINKS = [
  ["/terms", "terms"],
  ["/privacy", "privacy"],
  ["/refunds", "refunds"],
  ["/imprint", "imprint"],
  ["/report", "report"],
] as const;

export function LegalPage({ markdown }: { markdown: string }) {
  const t = useTranslations("LegalNav");
  return (
    <article className="legal-page">
      <nav className="legal-page__nav" aria-label={t("label")}>
        {LINKS.map(([href, label]) => <Link key={href} href={href}>{t(label)}</Link>)}
      </nav>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href = "", children }) => href.startsWith("/")
            ? <Link href={href}>{children}</Link>
            : <a href={href}>{children}</a>,
        }}
      >
        {markdown}
      </ReactMarkdown>
    </article>
  );
}
