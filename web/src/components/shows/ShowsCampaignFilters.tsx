"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import type { CampaignListStatus } from "../../lib/shows";
import type { Translator } from "../../i18n/translator";

type ShowsCampaignFilterKey = "default" | "all" | CampaignListStatus;

type Props = {
  activeFilter: ShowsCampaignFilterKey;
};

const FILTERS: Array<{ key: ShowsCampaignFilterKey; labelKey: Parameters<Translator<"ShowsList">>[0]; href: string }> = [
  { key: "default", labelKey: "filter.default", href: "/shows" },
  { key: "all", labelKey: "filter.all", href: "/shows?scope=all" },
  { key: "active", labelKey: "filter.active", href: "/shows?status=active" },
  { key: "funded", labelKey: "filter.funded", href: "/shows?status=funded" },
  { key: "cancelled", labelKey: "filter.cancelled", href: "/shows?status=cancelled" },
  { key: "refund_available", labelKey: "filter.refunds", href: "/shows?status=refund_available" },
  { key: "released", labelKey: "filter.released", href: "/shows?status=released" },
];

export function ShowsCampaignFilters({ activeFilter }: Props) {
  const t = useTranslations("ShowsList");
  const { role } = useAuth();
  const canFilter = role === "admin" || role === "operator";
  if (!canFilter) return null;

  return (
    <nav className="shows-page__filters" aria-label={t("filter.aria")}>
      {FILTERS.map((filter) => (
        <Link
          key={filter.key}
          href={filter.href}
          className="shows-page__filter-link"
          aria-current={filter.key === activeFilter ? "page" : undefined}
        >
          {t(filter.labelKey)}
        </Link>
      ))}
    </nav>
  );
}
