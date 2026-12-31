"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

/** After a first session with the default DJ (#3028): a name and vibes are there for whoever wants them. */
export default function DjNameOffer() {
    const t = useTranslations("DjFirstVisit");
    return (
        <aside className="dj-name-offer" data-testid="dj-name-offer">
            <p>
                <strong>{t("offerTitle")}</strong> {t("offerBody")}
            </p>
            <Link href="/settings?section=dj">{t("offerAction")}</Link>
        </aside>
    );
}
