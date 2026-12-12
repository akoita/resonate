"use client";
import { useLocale, useTranslations } from "next-intl";
import { formatNumber } from "../../i18n/format";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { CampaignCard } from "./CampaignCard";
import { ShowsCampaignFilters } from "./ShowsCampaignFilters";
import {
  listCampaignsForViewer,
  type Campaign,
  type CampaignListOptions,
  type CampaignListStatus,
} from "../../lib/shows";

export type ShowsExplorerFilter = "default" | "all" | CampaignListStatus;

/**
 * The /shows explorer. The server renders the open catalog (no session on the
 * server); once a viewer is signed in, the list is read again with their
 * session so campaigns of restricted artists they may see (#2836) appear here
 * exactly as they do in Home's featured hero.
 */
export function ShowsExplorer({
  initialCampaigns,
  activeFilter,
  options,
}: {
  initialCampaigns: Campaign[];
  activeFilter: ShowsExplorerFilter;
  options: CampaignListOptions;
}) {
  const { token } = useAuth();
  const t = useTranslations("Shows");
  const locale = useLocale();
  const { status, scope } = options;
  // The list read with this session and filter; ignored once either changes.
  const viewerKey = token ? `${token}\n${status ?? ""}\n${scope ?? ""}` : null;
  const [viewerList, setViewerList] = useState<{ key: string; campaigns: Campaign[] } | null>(null);

  useEffect(() => {
    if (!viewerKey) return;
    let cancelled = false;
    void listCampaignsForViewer({ status, scope }).then((items) => {
      if (!cancelled && items) setViewerList({ key: viewerKey, campaigns: items });
    });
    return () => {
      cancelled = true;
    };
  }, [viewerKey, status, scope]);

  const campaigns =
    viewerKey && viewerList?.key === viewerKey ? viewerList.campaigns : initialCampaigns;
  const totalBackers = campaigns.reduce((s, c) => s + c.backerCount, 0);

  return (
    <main className="shows-surface shows-page">
      {/* ── Cinematic intro banner ── */}
      <header className="shows-page__intro">
        <div className="shows-page__intro-body">
          <span className="shows-home-section__kicker">Resonate Shows</span>
          <h1 className="shows-page__title">Fans bring the&nbsp;show.</h1>
          <p className="shows-page__lede">
            Pick an artist and a city, and pledge toward the show. Your pledge
            is held safely until the show is booked. When enough fans join in,
            the artist&apos;s team sees real demand, not just likes. If the show
            doesn&apos;t happen, every backer can claim their pledge back.
          </p>
        </div>

        {/* A stat with nothing to count yet is left out, not shown as 0. */}
        {campaigns.length > 0 ? (
          <div className="shows-page__intro-art">
            <div className="shows-page__intro-stat">
              <span className="shows-page__intro-stat-num tabular">
                {formatNumber(campaigns.length, locale)}
              </span>
              <span className="shows-page__intro-stat-label">
                {t("campaignsLabel", { count: campaigns.length })}
              </span>
            </div>
            {totalBackers > 0 ? (
              <div
                className="shows-page__intro-stat"
                style={{ animationDelay: "1s" }}
              >
                <span className="shows-page__intro-stat-num tabular">
                  {formatNumber(totalBackers, locale)}
                </span>
                <span className="shows-page__intro-stat-label">
                  {t("fansBackingLabel", { count: totalBackers })}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}
      </header>

      {/* ── Campaign grid ── */}
      <section aria-label="All campaigns">
        <div className="shows-page__toolbar" style={{ marginBottom: 20 }}>
          <h2 className="shows-page__toolbar-heading">All campaigns</h2>
          <ShowsCampaignFilters activeFilter={activeFilter} />
          <Link href="/shows/create" className="shows-page__create-link">
            Create campaign
          </Link>
        </div>
        {campaigns.length > 0 ? (
          <div className="campaign-grid">
            {campaigns.map((c) => (
              <CampaignCard key={c.id} campaign={c} />
            ))}
          </div>
        ) : (
          <div className="shows-page__empty" role="status">
            <strong>
              {activeFilter === "default"
                ? "No campaigns are open for pledges right now."
                : "No campaigns match this filter."}
            </strong>
            <p>
              Propose a show for an artist in your city. Pledges are held
              safely, and backers can claim them back if the show doesn&apos;t
              happen.
            </p>
            <Link href="/shows/create" className="shows-page__create-link">
              Create campaign
            </Link>
          </div>
        )}
      </section>
    </main>
  );
}
