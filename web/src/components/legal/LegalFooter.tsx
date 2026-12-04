import Link from "next/link";
import { showcaseFeaturesUrl, showcaseSiteUrl } from "../../lib/showcase";

export function LegalFooter() {
  const site = showcaseSiteUrl();
  const features = showcaseFeaturesUrl();
  return (
    <footer className="legal-footer" aria-label="Legal and contact">
      <span>© {new Date().getFullYear()} Resonate</span>
      <nav aria-label="Legal links">
        {site ? <a href={site} target="_blank" rel="noopener">About Resonate</a> : null}
        {features ? <a href={features} target="_blank" rel="noopener">What&apos;s new</a> : null}
        <Link href="/terms">Terms</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/refunds">Refunds</Link>
        <Link href="/imprint">Contact</Link>
        <Link href="/support">Contact support</Link>
        <Link href="/report">Report content</Link>
      </nav>
    </footer>
  );
}
