"use client";

import { formatRightsRoute } from "../../lib/rightsRoute";
import { useProductSurfaces } from "../../hooks/useProductSurfaces";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { DjRequestsPanel } from "./DjRequestsPanel";
import type {
  ArtistActionCard,
  ArtistAnalyticsDashboard as ArtistAnalyticsDashboardData,
  ArtistEntitledNet,
} from "../../lib/api";
import { grossSalesExplainer } from "../../lib/marketplaceProceeds";
import {
  ENTITLED_BADGE,
  ENTITLED_NET_LABEL,
  PENDING_NET_LABEL,
  UNQUOTED_NET_LABEL,
  entitledNetDetail,
  entitledNetHeadline,
  entitledNetNote,
  entitledNetOf,
  entitledSaleFeeLabel,
  entitledSaleGrossLabel,
  entitledSaleNetLabel,
  isNetReceivedReady,
  netReceivedDetail,
  netReceivedHeadline,
  netReceivedNote,
  saleGrossLabel,
  saleNetLabel,
  salePlatformFeeLabel,
} from "../../lib/artistNetReceived";
import { recordProductAnalyticsFromBrowser } from "../../lib/productAnalytics";
import { activeLocale } from "../../i18n/format";
import type { Translator } from "../../i18n/translator";

type DashboardState =
  | { status: "loading"; days: number }
  | { status: "error"; days: number; onRetry: () => void }
  | { status: "no-artist"; days: number }
  | {
      status: "ready";
      days: number;
      data: ArtistAnalyticsDashboardData;
      /** On-chain marketplace platform fee, when known, for the "Gross sales" explanation. */
      platformFeeBps?: bigint | number | null;
    };

type Props = DashboardState & {
  artistName?: string;
  onDaysChange: (days: number) => void;
};

const DAY_OPTIONS = [7, 30, 90];

export default function ArtistAnalyticsDashboard(props: Props) {
  const t = useTranslations("ArtistAnalytics");
  const title = props.artistName ? t("titleFor", { artistName: props.artistName }) : t("title");

  return (
    <main className="analytics-container">
      <header className="analytics-header-section">
        <div className="analytics-title-row">
          <div>
            <p className="artist-analytics-eyebrow" style={{ fontSize: "12px", margin: "0 0 4px" }}>
              {t("title")}
            </p>
            <h1 style={{ margin: 0 }}>{title}</h1>
          </div>
          <div className="date-selector-pill-row" aria-label={t("windowAria")}>
            {DAY_OPTIONS.map((days) => (
              <button
                key={days}
                type="button"
                className={`date-selector-pill ${props.days === days ? "active" : ""}`}
                onClick={() => props.onDaysChange(days)}
              >
                {days}d
              </button>
            ))}
          </div>
        </div>
      </header>

      {props.status === "loading" ? <LoadingDashboard /> : null}
      {props.status === "error" ? <ErrorDashboard onRetry={props.onRetry} /> : null}
      {props.status === "no-artist" ? <NoArtistDashboard /> : null}
      {props.status === "ready" ? <ReadyDashboard data={props.data} platformFeeBps={props.platformFeeBps} /> : null}
    </main>
  );
}

function ReadyDashboard({
  data,
  platformFeeBps,
}: {
  data: ArtistAnalyticsDashboardData;
  platformFeeBps?: bigint | number | null;
}) {
  const t = useTranslations("ArtistAnalytics");
  const topTrack = data.topTracks[0] ?? data.trackPerformance[0] ?? null;
  const freshnessLabel = formatFreshness(data.meta.freshness.asOf, data.meta.freshness.lagSeconds, t);
  // `totalPayoutUsd` is the gross settled sale amount (payoutBasis "gross_settled"), not
  // the artist's net share, so it is labelled as gross sales (#2144).
  const grossSalesLabel = formatUsd(data.summary.totalPayoutUsd);
  const entitledNet = entitledNetOf(data.netReceived);
  const actions = data.actions ?? [];

  if (data.meta.isEmpty) {
    return (
      <>
        <ArtistActionCockpit artistId={data.summary.artistId} actions={actions} />
        <SceneScoutStatus data={data} />
        <ShowInterestPanel data={data} />
        <SceneScoutDjRequests data={data} />
        <EmptyDashboard days={data.meta.timeWindow.days} />
        <SeparatedContentProtection />
      </>
    );
  }

  return (
    <>
      <StatusStrip
        freshnessLabel={freshnessLabel}
        windowLabel={formatWindow(data.meta.timeWindow.from, data.meta.timeWindow.to, t)}
      />

      <ArtistActionCockpit artistId={data.summary.artistId} actions={actions} />
      <SceneScoutStatus data={data} />
      <ShowInterestPanel data={data} />
      <SceneScoutDjRequests data={data} />

      <section className="kpi-row" aria-label={t("summaryAria")}>
        <Kpi label={t("stat.plays")} value={formatNumber(data.summary.totalPlays)} detail={t("stat.window", { days: data.meta.timeWindow.days })} />
        <Kpi
          label={t("stat.gross")}
          value={grossSalesLabel}
          detail={primarySettledAsset(data.summary.payoutsByAsset, t)}
          note={grossSalesExplainer(platformFeeBps)}
        />
        {data.netReceived ? (
          <Kpi
            label={t("stat.net")}
            value={netReceivedHeadline(data.netReceived) ?? ""}
            detail={netReceivedDetail(data.netReceived)}
            note={netReceivedNote(data.netReceived)}
          />
        ) : null}
        {entitledNet ? (
          <Kpi
            label={ENTITLED_NET_LABEL}
            value={entitledNetHeadline(entitledNet)}
            detail={entitledNetDetail(entitledNet)}
            note={entitledNetNote(entitledNet)}
          />
        ) : null}
        <Kpi label={t("stat.topTrack")} value={topTrack?.title ?? "No track yet"} detail={topTrack ? `${formatNumber(topTrack.plays)} plays` : t("stat.waiting")} />
        <Kpi
          label={t("stat.protected")}
          value={formatNumber(data.protection.releasesWithDecisions)}
          detail={t("stat.marketReady", { number: formatNumber(data.protection.marketplaceReadyReleases) })}
        />
      </section>

      <div className="analytics-dashboard-grid">
        <div className="chart-card-wrapper">
          <div className="chart-card-header">
            <h2>{t("playsOverTime")}</h2>
            <div className="chart-card-header-badge">
              {t("dataPoints", { count: data.playsOverTime.length })}
            </div>
          </div>
          <PlaysChart points={data.playsOverTime} />
        </div>

        <div className="sources-card">
          <div className="chart-card-header">
            <h2>{t("sources")}</h2>
            <div className="chart-card-header-badge">
              {t("playsCount", { number: formatNumber(totalSourcePlays(data.sources)) })}
            </div>
          </div>
          <div className="sources-list">
            {data.sources.length === 0 ? (
              <p style={{ opacity: 0.4, padding: "20px 0", textAlign: "center", fontSize: "13px" }}>
                {t("sourcesEmpty")}
              </p>
            ) : (
              data.sources.map((source) => {
                const maxPlays = Math.max(...data.sources.map((src) => src.plays), 1);
                const percentage = (source.plays / maxPlays) * 100;
                return (
                  <div key={source.source} className="sources-item">
                    <div className="sources-item-row">
                      <span className="sources-item-name">{source.source}</span>
                      <span className="sources-item-value">{t("playsCount", { number: formatNumber(source.plays) })}</span>
                    </div>
                    <div className="sources-progress-bar-bg">
                      <div className="sources-progress-bar-fill" style={{ width: `${percentage}%` }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      <MarketplaceSalesNet report={data.netReceived} />
      <X402EntitledNet entitled={entitledNet} />

      <div className="premium-table-wrapper">
        <h2>{t("trackPerformance")}</h2>
        <TrackPerformanceTable tracks={data.trackPerformance} />
      </div>

      <ContentProtectionMetrics protection={data.protection} />
    </>
  );
}

type SceneScoutSignal = ArtistAnalyticsDashboardData["sceneScout"];

const SCENE_SCOUT_SIGNALS: Array<{
  key: "sceneScout" | "unmetDemand" | "firstListenerReception";
  labelKey: Parameters<Translator<"ArtistAnalytics">>[0];
  thinData: Parameters<Translator<"ArtistAnalytics">>[0];
  unavailable: Parameters<Translator<"ArtistAnalytics">>[0];
}> = [
  {
    key: "sceneScout",
    labelKey: "scout.city.label",
    thinData: "scout.city.thin",
    unavailable: "scout.city.unavailable",
  },
  {
    key: "unmetDemand",
    labelKey: "scout.missing.label",
    thinData: "scout.missing.thin",
    unavailable: "scout.missing.unavailable",
  },
  {
    key: "firstListenerReception",
    labelKey: "scout.reception.label",
    thinData: "scout.reception.thin",
    unavailable: "scout.reception.unavailable",
  },
];

/** One compact panel for Scene Scout signals that cannot produce action cards yet. */
function SceneScoutStatus({ data }: { data: ArtistAnalyticsDashboardData }) {
  const t = useTranslations("ArtistAnalytics");
  // #2663: Scene Scout cards follow their navigation switch.
  const { surfaces } = useProductSurfaces();
  const pending = SCENE_SCOUT_SIGNALS.flatMap((signal) => {
    const state: SceneScoutSignal = data[signal.key];
    if (!state || state.status === "ready") return [];
    return [{ ...signal, message: state.reason ?? t(state.status === "thin_data" ? signal.thinData : signal.unavailable) }];
  });
  if (pending.length === 0 || !surfaces.sceneScout) return null;
  return (
    <section className="artist-action-cockpit scene-scout-status" aria-labelledby="scene-scout-status-heading">
      <div className="artist-action-cockpit__header">
        <div>
          <p className="artist-action-cockpit__eyebrow">{t("scout.title")}</p>
          <h2 id="scene-scout-status-heading">{t("scout.gathering")}</h2>
        </div>
        <Link className="scene-scout-status__help" href="/help/artist-analytics#scene-scout">
          {t("scout.how")}
        </Link>
      </div>
      <ul className="scene-scout-status__list">
        {pending.map((signal) => (
          <li key={signal.key}>
            <strong>{t(signal.labelKey)}</strong>
            <span>{signal.message}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** #2797: follows the Scene Scout navigation switch like the other Scene Scout panels. */
function SceneScoutDjRequests({ data }: { data: ArtistAnalyticsDashboardData }) {
  const { surfaces } = useProductSurfaces();
  if (!surfaces.sceneScout) return null;
  return <DjRequestsPanel state={data.djRequests} />;
}

/** "8 people", "1 person". */

/**
 * #2686: Shows "I would come" counts per campaign, from the same summary as
 * the campaign page. A city appears only once enough people name it; the rest
 * are counted together.
 */
function ShowInterestPanel({ data }: { data: ArtistAnalyticsDashboardData }) {
  const t = useTranslations("ArtistAnalytics");
  const state = data.showInterest;
  if (!state || state.status === "none") return null;
  return (
    <section className="artist-action-cockpit show-interest-panel" aria-labelledby="show-interest-heading">
      <div className="artist-action-cockpit__header">
        <div>
          <p className="artist-action-cockpit__eyebrow">{t("shows.eyebrow")}</p>
          <h2 id="show-interest-heading">{t("shows.title")}</h2>
        </div>
        <span className="artist-action-cockpit__privacy">
          {t("shows.grouped", { minimumGroup: state.minimumGroup || 3 })}
        </span>
      </div>
      {state.status === "unavailable" ? (
        <p className="artist-action-cockpit__empty">{state.reason ?? t("shows.unavailable")}</p>
      ) : (
        <ul className="scene-scout-status__list">
          {state.campaigns.map((campaign) => (
            <li key={campaign.campaignId}>
              <strong>
                <Link href={`/shows/${campaign.slug}`}>{campaign.title}</Link>
              </strong>
              <span>
                {campaign.interest.total === 0
                  ? t("shows.nobody")
                  : t("shows.wouldCome", { count: campaign.interest.total })
                    + (campaign.interest.cities.length > 0
                      ? `${t("shows.colon")} ${campaign.interest.cities.map((city) => `${city.city} ${city.count}`).join(", ")}`
                      : "")
                    + (campaign.interest.otherCount > 0
                      ? `${campaign.interest.cities.length > 0 ? "," : t("shows.colon")} ${t("shows.otherPlaces", { count: campaign.interest.otherCount })}`
                      : "")
                    + `. ${t("shows.askedToBeTold", { count: campaign.interest.notifyCount })}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ArtistActionCockpit({ artistId, actions }: { artistId: string; actions: ArtistActionCard[] }) {
  const t = useTranslations("ArtistAnalytics");
  const actionSignature = useMemo(() => actions.map((action) => action.id).join("|"), [actions]);

  useEffect(() => {
    for (const action of actions) {
      recordProductAnalyticsFromBrowser("artist.action_card_impression", {
        subjectType: "artist",
        subjectId: artistId,
        payload: actionAnalyticsPayload(action),
      });
    }
  }, [actionSignature, actions, artistId]);

  if (actions.length === 0) {
    return (
      <section className="artist-action-cockpit" aria-label={t("actions.aria")}>
        <div className="artist-action-cockpit__header">
          <div>
            <p className="artist-action-cockpit__eyebrow">{t("actions.eyebrow")}</p>
            <h2>{t("actions.title")}</h2>
          </div>
          <span className="artist-action-cockpit__privacy">{t("actions.aggregate")}</span>
        </div>
        <p className="artist-action-cockpit__empty">
          {t("actions.empty")}
        </p>
      </section>
    );
  }

  return (
    <section className="artist-action-cockpit" aria-label={t("actions.aria")}>
      <div className="artist-action-cockpit__header">
        <div>
          <p className="artist-action-cockpit__eyebrow">{t("actions.eyebrow")}</p>
          <h2>{t("actions.title")}</h2>
        </div>
        <span className="artist-action-cockpit__privacy">{t("actions.aggregate")}</span>
      </div>
      <div className="artist-action-cockpit__grid">
        {actions.map((action) => (
          <article key={action.id} className={`artist-action-card artist-action-card--${action.priority}`}>
            <div className="artist-action-card__topline">
              <span>{action.sourceSignal.category}</span>
              <span className={`artist-action-card__priority artist-action-card__priority--${action.priority}`}>
                {t("actions.priority", { priority: action.priority })}
              </span>
            </div>
            <h3>{action.title}</h3>
            <p>{action.description}</p>
            <div className="artist-action-card__reason">{action.reason}</div>
            <div className="artist-action-card__meta">
              <span>{t("actions.confidence", { confidence: Math.round(action.confidence * 100) })}</span>
              {action.privacy.thresholdApplied && action.privacy.minimumThreshold ? (
                <span>{t("actions.floor", { minimumThreshold: action.privacy.minimumThreshold })}</span>
              ) : (
                <span>{t("actions.owned")}</span>
              )}
            </div>
            <div className="artist-action-card__footer">
              {action.cta.disabled || !action.cta.href ? (
                <>
                  <button type="button" className="artist-action-card__cta" disabled>
                    {action.cta.label}
                  </button>
                  {action.cta.disabledReason ? (
                    <small className="artist-action-card__cta-note">{action.cta.disabledReason}</small>
                  ) : null}
                </>
              ) : (
                <Link
                  className="artist-action-card__cta"
                  href={action.cta.href}
                  onClick={() => {
                    recordProductAnalyticsFromBrowser("artist.action_card_clicked", {
                      subjectType: "artist",
                      subjectId: artistId,
                      payload: actionAnalyticsPayload(action),
                    });
                  }}
                >
                  {action.cta.label}
                </Link>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function actionAnalyticsPayload(action: ArtistActionCard) {
  return {
    cardId: action.id,
    cardType: action.type,
    priority: action.priority,
    sourceCategory: action.sourceSignal.category,
    disabled: Boolean(action.cta.disabled || !action.cta.href),
  };
}

function LoadingDashboard() {
  const t = useTranslations("ArtistAnalytics");
  return (
    <div className="analytics-skeleton" style={{ padding: "80px", textAlign: "center", opacity: 0.5 }}>
      <span className="aid-spinner" style={{ marginBottom: "16px" }} />
      <div>{t("loading")}</div>
    </div>
  );
}

function ErrorDashboard({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations("ArtistAnalytics");
  return (
    <section className="premium-table-wrapper" style={{ textAlign: "center", padding: "40px" }} role="alert">
      <h2 style={{ fontSize: "20px", margin: 0 }}>{t("error.title")}</h2>
      <p style={{ opacity: 0.7, fontSize: "14px", margin: "8px 0 20px" }}>{t("error.body")}</p>
      <button type="button" className="wallet-connect-btn" onClick={onRetry}>
        {t("error.retry")}
      </button>
    </section>
  );
}

function NoArtistDashboard() {
  const t = useTranslations("ArtistAnalytics");
  return (
    <section className="premium-table-wrapper" style={{ textAlign: "center", padding: "40px" }}>
      <h2 style={{ fontSize: "20px", margin: 0 }}>{t("noArtist.title")}</h2>
      <p style={{ opacity: 0.7, fontSize: "14px", margin: "8px 0 20px" }}>
        {t("noArtist.body")}
      </p>
      <Link className="wallet-connect-btn" href="/artist/onboarding" style={{ display: "inline-block", textDecoration: "none" }}>
        {t("noArtist.cta")}
      </Link>
    </section>
  );
}

function EmptyDashboard({ days }: { days: number }) {
  const t = useTranslations("ArtistAnalytics");
  return (
    <section className="premium-table-wrapper" style={{ textAlign: "center", padding: "40px" }}>
      <h2 style={{ fontSize: "20px", margin: 0 }}>{t("empty.title", { days })}</h2>
      <p style={{ opacity: 0.6, fontSize: "13px", marginTop: "8px" }}>
        {t("empty.body")}
      </p>
      <Link className="wallet-connect-btn" href="/artist/catalog" style={{ display: "inline-block", marginTop: "16px", padding: "8px 24px", textDecoration: "none" }}>
        {t("empty.cta")}
      </Link>
    </section>
  );
}

function Kpi({ label, value, detail, note }: { label: string; value: string; detail: string; note?: string }) {
  const isAgent = label.toLowerCase().includes("top track");
  const icon = label.toLowerCase().includes("plays")
    ? "▶"
    : label.toLowerCase().includes("sales") || label.toLowerCase().includes("received") || label.toLowerCase().includes("entitled")
    ? "$"
    : label.toLowerCase().includes("track")
    ? "★"
    : "🛡️";

  return (
    <div className={`premium-kpi-card ${isAgent ? "agent-context" : "human-context"}`}>
      <div className="kpi-header">
        <span className="kpi-label">{label}</span>
        <div className="kpi-icon-glow">{icon}</div>
      </div>
      <div className="kpi-value-mono" style={{ fontSize: label.toLowerCase().includes("track") ? "18px" : undefined, textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>
        {value}
      </div>
      <div className="kpi-subtitle-trend">
        <span>{detail}</span>
      </div>
      {note ? (
        <p className="kpi-subtitle-trend" style={{ margin: "4px 0 0", lineHeight: 1.4 }}>
          {note}
        </p>
      ) : null}
    </div>
  );
}

function StatusStrip({
  freshnessLabel,
  windowLabel,
}: {
  freshnessLabel: string;
  windowLabel: string;
}) {
  const t = useTranslations("ArtistAnalytics");
  return (
    <div className="glass-metadata-bar">
      <div className="metadata-item">
        <span className="metadata-dot pulsing" />
        <span>{t("updated")}</span>
        <strong>{freshnessLabel}</strong>
      </div>
      <div className="metadata-item">
        <span>{t("period")}</span>
        <strong>{windowLabel}</strong>
      </div>
    </div>
  );
}

function PlaysChart({ points }: { points: ArtistAnalyticsDashboardData["playsOverTime"] }) {
  const t = useTranslations("ArtistAnalytics");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);

  const chartPoints = useMemo(() => {
    if (points.length === 0) return [];
    if (points.length === 1) {
      return [
        { date: "Start", plays: 0, payoutUsd: 0 },
        { date: points[0].date, plays: points[0].plays, payoutUsd: points[0].payoutUsd },
        { date: "End", plays: 0, payoutUsd: 0 },
      ];
    }
    return points;
  }, [points]);

  const svgPath = useMemo(() => {
    if (chartPoints.length < 2) return { linePath: "", areaPath: "" };

    const width = 600;
    const height = 140;
    const padding = 30;
    const chartWidth = width - padding * 2;
    const chartHeight = height - padding * 2;

    const maxVal = Math.max(...chartPoints.map((p) => p.plays), 10);

    const coords = chartPoints.map((p, idx) => {
      const x = padding + (idx / (chartPoints.length - 1)) * chartWidth;
      const y = padding + chartHeight - (p.plays / maxVal) * chartHeight;
      return { x, y };
    });

    let linePath = `M ${coords[0].x} ${coords[0].y}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const curr = coords[i];
      const next = coords[i + 1];
      const cpX1 = curr.x + (next.x - curr.x) / 3;
      const cpY1 = curr.y;
      const cpX2 = curr.x + (2 * (next.x - curr.x)) / 3;
      const cpY2 = next.y;
      linePath += ` C ${cpX1} ${cpY1}, ${cpX2} ${cpY2}, ${next.x} ${next.y}`;
    }

    const areaPath = `${linePath} L ${coords[coords.length - 1].x} ${height - padding} L ${coords[0].x} ${height - padding} Z`;

    return { linePath, areaPath, coords };
  }, [chartPoints]);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>, coords: Array<{ x: number; y: number }>) => {
    if (coords.length === 0) return;
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const x = e.clientX - rect.left;

    let closestIdx = 0;
    let minDiff = Infinity;
    coords.forEach((coord, idx) => {
      const diff = Math.abs(coord.x - (x * (600 / rect.width)));
      if (diff < minDiff) {
        minDiff = diff;
        closestIdx = idx;
      }
    });

    setHoveredIndex(closestIdx);

    const tooltipX = (coords[closestIdx].x / 600) * rect.width;
    const tooltipY = (coords[closestIdx].y / 140) * rect.height - 10;
    setTooltipPos({ x: tooltipX, y: tooltipY });
  };

  const handleMouseLeave = () => {
    setHoveredIndex(null);
    setTooltipPos(null);
  };

  if (points.length === 0) {
    return <div className="analytics-chart-empty">{t("chart.empty")}</div>;
  }

  const formattedDate = (d: string) => {
    if (d === "Start" || d === "End") return "";
    try {
      return new Intl.DateTimeFormat(activeLocale(), { month: "short", day: "numeric" }).format(new Date(d));
    } catch {
      return d;
    }
  };

  return (
    <div className="svg-chart-container" onMouseLeave={handleMouseLeave}>
      <svg
        className="svg-chart"
        viewBox="0 0 600 140"
        preserveAspectRatio="none"
        onMouseMove={(e) => svgPath.coords && handleMouseMove(e, svgPath.coords)}
      >
        <defs>
          <linearGradient id="chartAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--r-primary)" stopOpacity="0.25" />
            <stop offset="100%" stopColor="var(--r-primary)" stopOpacity="0.00" />
          </linearGradient>
          <linearGradient id="chartLineGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--r-primary)" />
            <stop offset="100%" stopColor="var(--r-secondary)" />
          </linearGradient>
        </defs>

        <line className="svg-chart-gridline" x1="30" y1="30" x2="570" y2="30" />
        <line className="svg-chart-gridline" x1="30" y1="70" x2="570" y2="70" />
        <line className="svg-chart-gridline" x1="30" y1="110" x2="570" y2="110" />

        <path className="svg-chart-path-area" d={svgPath.areaPath} />
        <path className="svg-chart-path-line" d={svgPath.linePath} />

        {hoveredIndex !== null && svgPath.coords && (
          <line
            className="svg-chart-hover-line"
            x1={svgPath.coords[hoveredIndex].x}
            y1="30"
            x2={svgPath.coords[hoveredIndex].x}
            y2="110"
          />
        )}

        {svgPath.coords && svgPath.coords.map((c, idx) => {
          const label = chartPoints[idx].date;
          if (label === "Start" || label === "End") return null;
          return (
            <circle
              key={idx}
              className="svg-chart-dot"
              cx={c.x}
              cy={c.y}
              r={hoveredIndex === idx ? 6 : 4}
            />
          );
        })}
      </svg>

      {hoveredIndex !== null && tooltipPos && chartPoints[hoveredIndex].date !== "Start" && chartPoints[hoveredIndex].date !== "End" && (
        <div
          className="chart-interactive-tooltip"
          style={{
            left: `${tooltipPos.x}px`,
            top: `${tooltipPos.y}px`,
          }}
        >
          <span className="tooltip-date">
            {formattedDate(chartPoints[hoveredIndex].date)}
          </span>
          <span className="tooltip-value">
            {t("playsCount", { number: formatNumber(chartPoints[hoveredIndex].plays) })}
          </span>
        </div>
      )}
    </div>
  );
}

/** #2172: each recent marketplace sale, gross beside what the artist received; a sale whose split is not final reads Pending. */
function MarketplaceSalesNet({ report }: { report: ArtistAnalyticsDashboardData["netReceived"] }) {
  const t = useTranslations("ArtistAnalytics");
  if (!isNetReceivedReady(report) || report.recentSales.length === 0) {
    return null;
  }
  return (
    <div className="premium-table-wrapper" data-testid="marketplace-sales-net">
      <h2>{t("sales.title")}</h2>
      <table className="premium-table">
        <thead>
          <tr>
            <th>{t("sales.sale")}</th>
            <th>{t("sales.track")}</th>
            <th>{t("sales.gross")}</th>
            <th>{t("sales.fee")}</th>
            <th>{t("stat.net")}</th>
          </tr>
        </thead>
        <tbody>
          {report.recentSales.map((sale) => (
            <tr key={sale.settlementKey}>
              <td className="premium-table-cell-mono">{shortDate(sale.occurredAt)}</td>
              <td style={{ fontWeight: 600 }}>{sale.trackTitle ?? t("sales.unknownTrack")}</td>
              <td className="premium-table-cell-mono">{saleGrossLabel(sale)}</td>
              <td className="premium-table-cell-mono">{salePlatformFeeLabel(sale) ?? "—"}</td>
              <td className="premium-table-cell-mono">
                {sale.status === "pending" ? (
                  <span
                    className="status-capsule-badge inactive"
                    style={{ fontSize: "10px", padding: "2px 8px" }}
                    title={t("sales.splitNotFinal")}
                  >
                    {PENDING_NET_LABEL}
                  </span>
                ) : (
                  saleNetLabel(sale)
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="analytics-muted" style={{ margin: "12px 0 0", lineHeight: 1.4 }}>
        {report.truncated ? `${t("sales.truncated")} ` : ""}
        {t("sales.netNote")}
      </p>
    </div>
  );
}

/**
 * #2344: x402 sales, gross beside the ENTITLED net (the price minus the platform
 * fee quoted at the time of sale). Kept apart from the marketplace table: it is
 * what Resonate owes the artist, not something that reached their addresses.
 */
function X402EntitledNet({ entitled }: { entitled: ArtistEntitledNet | null }) {
  const t = useTranslations("ArtistAnalytics");
  if (!entitled || entitled.recentSales.length === 0) {
    return null;
  }
  return (
    <div className="premium-table-wrapper" data-testid="x402-entitled-net">
      <h2>{t("x402.title")}</h2>
      <p className="analytics-muted" style={{ margin: "0 0 12px", lineHeight: 1.4 }}>
        <span
          className="status-capsule-badge inactive"
          style={{ fontSize: "10px", padding: "2px 8px", marginRight: "8px" }}
          title={entitled.note}
        >
          {ENTITLED_BADGE}
        </span>
        {entitled.note}
      </p>
      <table className="premium-table">
        <thead>
          <tr>
            <th>{t("sales.sale")}</th>
            <th>{t("sales.track")}</th>
            <th>{t("sales.gross")}</th>
            <th>{t("sales.fee")}</th>
            <th>{t("x402.entitled")}</th>
          </tr>
        </thead>
        <tbody>
          {entitled.recentSales.map((sale) => (
            <tr key={sale.settlementKey}>
              <td className="premium-table-cell-mono">{shortDate(sale.occurredAt)}</td>
              <td style={{ fontWeight: 600 }}>{sale.trackTitle ?? t("sales.unknownTrack")}</td>
              <td className="premium-table-cell-mono">{entitledSaleGrossLabel(sale)}</td>
              <td className="premium-table-cell-mono">{entitledSaleFeeLabel(sale) ?? "—"}</td>
              <td className="premium-table-cell-mono">
                {sale.status === "unquoted" ? (
                  <span
                    className="status-capsule-badge inactive"
                    style={{ fontSize: "10px", padding: "2px 8px" }}
                    title={t("x402.beforeQuote")}
                  >
                    {UNQUOTED_NET_LABEL}
                  </span>
                ) : (
                  entitledSaleNetLabel(sale)
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {entitled.truncated ? (
        <p className="analytics-muted" style={{ margin: "12px 0 0", lineHeight: 1.4 }}>
          {t("sales.truncated")}
        </p>
      ) : null}
    </div>
  );
}

function TrackPerformanceTable({ tracks }: { tracks: ArtistAnalyticsDashboardData["trackPerformance"] }) {
  const t = useTranslations("ArtistAnalytics");
  if (tracks.length === 0) {
    return <p className="analytics-muted">{t("tracks.empty")}</p>;
  }

  return (
    <table className="premium-table">
      <thead>
        <tr>
          <th>{t("sales.track")}</th>
          <th>{t("tracks.plays")}</th>
          <th>{t("stat.gross")}</th>
          <th>{t("tracks.assets")}</th>
        </tr>
      </thead>
      <tbody>
        {tracks.map((track) => (
          <tr key={track.trackId}>
            <td style={{ fontWeight: 600 }}>{track.title}</td>
            <td className="premium-table-cell-mono">{formatNumber(track.plays)}</td>
            <td className="premium-table-cell-mono">{formatUsd(track.payoutUsd)}</td>
            <td>
              <span className="status-capsule-badge inactive" style={{ fontSize: "10px", padding: "2px 8px" }}>
                {track.payoutsByAsset.map((asset) => asset.symbol).join(", ") || t("tracks.none")}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ContentProtectionMetrics({ protection }: { protection: ArtistAnalyticsDashboardData["protection"] }) {
  const t = useTranslations("ArtistAnalytics");
  return (
    <div className="premium-table-wrapper" style={{ padding: "20px 24px" }}>
      <h2>{t("protection.title")}</h2>
      <div className="rights-decisions-grid">
        <div className="rights-decision-column">
          <span className="rights-decision-column-label">{t("protection.ready")}</span>
          <span className="rights-decision-column-value">{formatNumber(protection.marketplaceReadyReleases)}</span>
          <span className="rights-decision-column-sub">{t("protection.readyNote")}</span>
        </div>
        <div className="rights-decision-column" style={{ borderLeft: "1px solid rgba(255,255,255,0.03)", paddingLeft: "20px" }}>
          <span className="rights-decision-column-label">{t("protection.restricted")}</span>
          <span className="rights-decision-column-value" style={{ color: "var(--r-error)" }}>
            {formatNumber(protection.restrictedReleases)}
          </span>
          <span className="rights-decision-column-sub">{t("protection.restrictedNote")}</span>
        </div>
        <div className="rights-decision-column" style={{ borderLeft: "1px solid rgba(255,255,255,0.03)", paddingLeft: "20px" }}>
          <span className="rights-decision-column-label">{t("protection.blocked")}</span>
          <span className="rights-decision-column-value" style={{ color: "var(--r-error)" }}>
            {formatNumber(protection.blockedReleases)}
          </span>
          <span className="rights-decision-column-sub">{t("protection.blockedNote")}</span>
        </div>
      </div>
      <RouteBreakdown routes={protection.routes} />
    </div>
  );
}

function RouteBreakdown({ routes }: { routes: ArtistAnalyticsDashboardData["protection"]["routes"] }) {
  const t = useTranslations("ArtistAnalytics");
  if (routes.length === 0) {
    return <p className="analytics-muted" style={{ opacity: 0.5, fontSize: "12px", textAlign: "center", padding: "8px 0", borderTop: "1px solid rgba(255,255,255,0.03)" }}>
      {t("protection.noRoutes")}
    </p>;
  }

  return (
    <div className="sources-list" style={{ borderTop: "1px solid rgba(255,255,255,0.03)", paddingTop: "12px", marginTop: "12px" }}>
      {routes.map((route) => (
        <div key={route.route} className="sources-item-row" style={{ fontSize: "12px", padding: "4px 0" }}>
          <span style={{ fontWeight: 500 }}>{formatRightsRoute(route.route)}</span>
          <span style={{ opacity: 0.8, fontFamily: "var(--font-mono)" }}>
            {t("protection.routeCounts", { number: formatNumber(route.releases), number2: formatNumber(route.decisions) })}
          </span>
        </div>
      ))}
    </div>
  );
}

function SeparatedContentProtection() {
  const t = useTranslations("ArtistAnalytics");
  return (
    <div className="premium-table-wrapper" style={{ textAlign: "center", padding: "20px", opacity: 0.5, fontSize: "12px" }}>
      {t("protection.later")}
    </div>
  );
}

function formatNumber(value: number) {
  return new Intl.NumberFormat(activeLocale()).format(value);
}

function formatUsd(value: number) {
  return new Intl.NumberFormat(activeLocale(), {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(value);
}

function primarySettledAsset(settlements: ArtistAnalyticsDashboardData["summary"]["payoutsByAsset"], t: Translator<"ArtistAnalytics">) {
  const primary = settlements[0];
  return primary ? t("settled", { amount: primary.settlementAmount, symbol: primary.symbol }) : t("noSettled");
}

// Helper: safe formatting for NaN cases
function totalSourcePlays(sources: ArtistAnalyticsDashboardData["sources"]) {
  return sources.reduce((total, source) => total + source.plays, 0);
}


function formatFreshness(asOf: string | null, lagSeconds: number | null, t: Translator<"ArtistAnalytics">) {
  if (!asOf) {
    return t("fresh.none");
  }
  if (lagSeconds === null) {
    return `${formatDateTime(asOf)}`;
  }
  if (lagSeconds < 90) {
    return t("fresh.live");
  }
  if (lagSeconds < 3600) {
    return t("fresh.minutes", { lagSeconds: Math.round(lagSeconds / 60) });
  }
  if (lagSeconds < 86400) {
    return t("fresh.hours", { lagSeconds: Math.round(lagSeconds / 3600) });
  }
  return `${formatDateTime(asOf)}`;
}

function formatWindow(from: string, to: string, t: Translator<"ArtistAnalytics">) {
  return t("windowRange", { from: shortDate(from), to: shortDate(to) });
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat(activeLocale(), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function shortDate(value: string) {
  return new Intl.DateTimeFormat(activeLocale(), {
    month: "short",
    day: "numeric",
  }).format(new Date(value));
}
