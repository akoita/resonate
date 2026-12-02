"use client";

import type {
  AgentQualityDashboard as AgentQualityDashboardData,
  AgentQualityBreakdown,
  AgentArtistVoiceQuality,
  AgentAssistantQuality,
  AgentDjConversationQuality,
  AgentSessionQuality,
  DescriptorCoverageReport,
} from "../../lib/api";

type DashboardState =
  | { status: "loading"; days: number }
  | { status: "error"; days: number; message: string; onRetry: () => void }
  | { status: "forbidden"; days: number }
  | { status: "ready"; days: number; data: AgentQualityDashboardData };

type Props = DashboardState & {
  onDaysChange: (days: number) => void;
};

const DAY_OPTIONS = [7, 30, 90];

export default function AgentQualityDashboard(props: Props) {
  return (
    <main className="analytics-container">
      <header className="analytics-header-section">
        <div className="analytics-title-row">
          <div>
            <p className="artist-analytics-eyebrow" style={{ fontSize: "12px", opacity: 0.5, margin: "0 0 4px" }}>
              AI DJ Quality
            </p>
            <h1 style={{ margin: 0 }}>Recommendation Quality</h1>
          </div>
          <div className="date-selector-pill-row" aria-label="AI DJ quality time window">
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
      {props.status === "error" ? <ErrorDashboard message={props.message} onRetry={props.onRetry} /> : null}
      {props.status === "forbidden" ? <ForbiddenDashboard /> : null}
      {props.status === "ready" ? <ReadyDashboard data={props.data} /> : null}
    </main>
  );
}

function ReadyDashboard({ data }: { data: AgentQualityDashboardData }) {
  const sourceLabel = data.meta.source === "bigquery" ? "BigQueryFactTable" : "LocalEventLedger";
  const freshnessLabel = formatFreshness(data.meta.freshness.asOf, data.meta.freshness.lagSeconds);

  if (data.meta.isEmpty) {
    return (
      <>
        <StatusStrip
          sourceLabel={sourceLabel}
          freshnessLabel="No AI DJ events yet"
          windowLabel={formatWindow(data.meta.timeWindow.from, data.meta.timeWindow.to)}
          cacheLabel={cacheLabel(data.meta.cache.hit)}
        />
        <section className="premium-table-wrapper" style={{ textAlign: "center", padding: "40px" }}>
          <p className="analytics-muted">No AI DJ quality events in this window.</p>
        </section>
      </>
    );
  }

  return (
    <>
      <StatusStrip
        sourceLabel={sourceLabel}
        freshnessLabel={freshnessLabel}
        windowLabel={formatWindow(data.meta.timeWindow.from, data.meta.timeWindow.to)}
        cacheLabel={cacheLabel(data.meta.cache.hit)}
      />

      <section className="kpi-row" aria-label="AI DJ recommendation quality summary">
        <Kpi label="Acceptance" value={formatPercent(data.summary.acceptanceRate)} detail={`${formatNumber(data.summary.acceptedPicks)} accepted picks`} />
        <Kpi label="First-pick skip" value={formatPercent(data.summary.firstPickSkipRate)} detail={`${formatNumber(data.summary.firstPickOutcomes)} first-pick outcomes`} />
        <Kpi label="Sessions" value={formatNumber(data.summary.sessionsStarted)} detail={`${formatDuration(data.summary.averageSessionDurationMs)} average duration`} />
        <Kpi label="Purchases" value={formatNumber(data.summary.purchases)} detail={formatUsd(data.summary.purchaseUsd)} />
      </section>

      {data.sessionQuality ? <SessionQualitySection quality={data.sessionQuality} /> : null}
      {data.djConversation ? <DjConversationSection quality={data.djConversation} /> : null}
      {data.artistVoice ? <ArtistVoiceSection quality={data.artistVoice} /> : null}
      {data.assistants ? <AssistantsSection quality={data.assistants} /> : null}

      <div className="analytics-dashboard-grid">
        <BreakdownCard title="Session Intent Outcomes" rows={data.intentBreakdown} />
        <BreakdownCard title="Strategy And Taste Source" rows={[...data.strategyBreakdown, ...data.tasteSourceBreakdown].slice(0, 8)} />
      </div>

      <div className="premium-table-wrapper">
        <div className="chart-card-header">
          <h2>Version Freshness</h2>
          <div className="chart-card-header-badge">{data.versionBreakdown.length} versions</div>
        </div>
        <BreakdownTable rows={data.versionBreakdown} />
      </div>

      <div className="premium-table-wrapper">
        <div className="chart-card-header">
          <h2>Quality Timeline</h2>
          <div className="chart-card-header-badge">{data.qualityOverTime.length} days</div>
        </div>
        <div className="analytics-mini-bars">
          {data.qualityOverTime.map((point) => (
            <div key={point.date} className="analytics-mini-bar-row">
              <span>{formatDate(point.date)}</span>
              <div className="sources-progress-bar-bg">
                <div
                  className="sources-progress-bar-fill"
                  style={{ width: `${barWidth(point.acceptedPicks, data.qualityOverTime.map((row) => row.acceptedPicks))}%` }}
                />
              </div>
              <strong>{formatNumber(point.acceptedPicks)} accepted</strong>
            </div>
          ))}
        </div>
      </div>

      <section className="premium-table-wrapper">
        <h2>Privacy Boundary</h2>
        <p className="analytics-muted" style={{ marginBottom: "12px" }}>
          {data.privacy.aggregation}. Excludes {data.privacy.excludes.join(", ")}.
        </p>
      </section>
    </>
  );
}

/** #2753: whether sessions get better for listeners, week by week. Counts and durations only. */
export function SessionQualitySection({ quality }: { quality: AgentSessionQuality }) {
  const { summary, weekly } = quality;
  return (
    <section className="premium-table-wrapper" aria-labelledby="agent-session-quality-title" data-testid="agent-session-quality">
      <div className="chart-card-header">
        <h2 id="agent-session-quality-title">Session Quality</h2>
        <div className="chart-card-header-badge">{weekly.length} {weekly.length === 1 ? "week" : "weeks"}</div>
      </div>
      <div className="kpi-row" style={{ marginBottom: "16px" }}>
        <Kpi
          label="Time to first track"
          value={formatSeconds(summary.medianMsToFirstTrack)}
          detail={`median of ${formatNumber(summary.firstTrackSamples)} starts`}
        />
        <Kpi
          label="Skipped in 30 s"
          value={formatRate(summary.earlySkipRate)}
          detail={`${formatNumber(summary.earlySkips)} of ${formatNumber(summary.djTracksStarted)} DJ tracks`}
        />
        <Kpi
          label="Not this"
          value={formatNumber(summary.notThisTaps)}
          detail={summary.notThisPerSession === null ? "no sessions" : `${summary.notThisPerSession.toFixed(2)} per session`}
        />
      </div>
      {weekly.length === 0 ? (
        <p className="analytics-muted">No AI DJ sessions in this window.</p>
      ) : (
        <div className="analytics-quality-table" role="table" aria-label="Session quality by week">
          <div className="analytics-quality-row analytics-quality-row--head" role="row">
            <span role="columnheader">Week of</span>
            <span role="columnheader">Sessions</span>
            <span role="columnheader">First track</span>
            <span role="columnheader">Skip 30 s</span>
            <span role="columnheader">Not this</span>
          </div>
          {weekly.map((week) => (
            <div key={week.weekStart} className="analytics-quality-row" role="row">
              <span role="cell">{formatWeek(week.weekStart)}</span>
              <strong role="cell">{formatNumber(week.sessionsStarted)}</strong>
              <strong role="cell">{formatSeconds(week.medianMsToFirstTrack)}</strong>
              <strong role="cell">{formatRate(week.earlySkipRate)}</strong>
              <strong role="cell">{formatNumber(week.notThisTaps)}</strong>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const ASK_INTENT_LABELS: Array<[keyof AgentDjConversationQuality["askDj"]["byIntent"], string]> = [
  ["ask", "Questions"],
  ["steer", "Steers"],
  ["start", "New sessions"],
  ["playlist", "Playlists"],
  ["remember", "Remember"],
  ["unclear", "Not understood"],
];

const ROUTE_OUTCOME_LABELS: Array<[keyof AgentDjConversationQuality["askDj"]["byRouteOutcome"], string]> = [
  ["rules", "Rules"],
  ["off", "Unclear, model off"],
  ["model", "Model"],
  ["cache", "Model (remembered)"],
  ["fallback", "Model failed, rules kept"],
  ["limit", "Budget spent, rules kept"],
];

/**
 * #2776: does talking to the DJ help? Steer success, "Ask the DJ" routing and answer
 * grounding. Counts and shares only; no listener text reaches this view.
 */
export function DjConversationSection({ quality }: { quality: AgentDjConversationQuality }) {
  const { steer, askDj } = quality;
  return (
    <section className="premium-table-wrapper" aria-labelledby="agent-dj-conversation-title" data-testid="agent-dj-conversation">
      <div className="chart-card-header">
        <h2 id="agent-dj-conversation-title">Talking to the DJ</h2>
        <div className="chart-card-header-badge">
          {formatNumber(steer.applied)} steers · {formatNumber(askDj.sentences)} asks
        </div>
      </div>
      <div className="kpi-row" style={{ marginBottom: "16px" }}>
        <Kpi
          label="Steer success"
          value={formatRate(steer.successRate)}
          detail={`${formatNumber(steer.succeeded)} of ${formatNumber(steer.withPlays)} steers led to a full play or save within 3 picks`}
        />
        <Kpi
          label="Steers not applied"
          value={formatNumber(steer.notUnderstood + steer.nothingFits)}
          detail={`${formatNumber(steer.notUnderstood)} not understood, ${formatNumber(steer.nothingFits)} nothing fitted, ${formatNumber(steer.undone)} undone`}
        />
        <Kpi
          label="Model fallback"
          value={formatRate(askDj.fallbackShare)}
          detail={`${formatNumber(askDj.modelAttempts)} model calls, ${formatNumber(askDj.limitHits)} budget limits hit`}
        />
        <Kpi
          label="Answers grounded"
          value={formatRate(askDj.groundedRate)}
          detail={`${formatNumber(askDj.groundedAnswers)} of ${formatNumber(askDj.answers)} answers cite every fact (target 100%)`}
        />
      </div>
      {askDj.sentences === 0 ? (
        <p className="analytics-muted">Nobody asked the DJ anything in this window.</p>
      ) : (
        <div className="analytics-dashboard-grid">
          <CountTable title="Ask the DJ, by what it was routed to" rows={ASK_INTENT_LABELS.map(([key, label]) => [label, askDj.byIntent[key]])} />
          <CountTable title="Ask the DJ, by how it was routed" rows={ROUTE_OUTCOME_LABELS.map(([key, label]) => [label, askDj.byRouteOutcome[key]])} />
        </div>
      )}
    </section>
  );
}

/**
 * #2799: do artists add notes and intros, and do listeners keep intros on?
 * Counts and shares only; no titles, note text or listeners reach this view.
 */
export function ArtistVoiceSection({ quality }: { quality: AgentArtistVoiceQuality }) {
  const { catalog, intros } = quality;
  const heard = intros.finished + intros.skipped;
  return (
    <section className="premium-table-wrapper" aria-labelledby="agent-artist-voice-title" data-testid="agent-artist-voice">
      <div className="chart-card-header">
        <h2 id="agent-artist-voice-title">Artists inside the DJ</h2>
        <div className="chart-card-header-badge">
          {formatNumber(catalog.playableTracks)} playable tracks · {formatNumber(heard)} intros heard
        </div>
      </div>
      {quality.status === "unavailable" ? (
        <p className="analytics-muted">Catalog counts could not be loaded. Intro numbers below come from listening events only.</p>
      ) : null}
      <div className="kpi-row" style={{ marginBottom: "16px" }}>
        <Kpi
          label="Tracks with a note"
          value={formatRate(catalog.noteShare)}
          detail={`${formatNumber(catalog.withNote)} of ${formatNumber(catalog.playableTracks)} playable tracks; ${formatNumber(catalog.notesAssisted)} started from a suggested draft, ${formatNumber(catalog.notesByHand)} written by hand`}
        />
        <Kpi
          label="Tracks with an intro"
          value={formatRate(catalog.introShare)}
          detail={`${formatNumber(catalog.withIntro)} of ${formatNumber(catalog.playableTracks)} playable tracks, recorded by the artist`}
        />
        <Kpi
          label="Intro skip rate"
          value={formatRate(intros.skipRate)}
          detail={`${formatNumber(intros.skipped)} skipped, ${formatNumber(intros.finished)} played through, ${formatNumber(intros.failed)} failed to play`}
        />
        <Kpi
          label="Turned intros off"
          value={formatRate(intros.turnedOffShare)}
          detail={`${formatNumber(intros.turnedOff)} turned off, ${formatNumber(intros.turnedOn)} turned on, against ${formatNumber(intros.sessionsWithIntro)} browser sessions that heard an intro`}
        />
      </div>
      {quality.status === "no_data" ? (
        <p className="analytics-muted">No artist notes, intros or intro plays yet.</p>
      ) : null}
    </section>
  );
}

/**
 * #2812: Resonate inside outside assistants. How many listeners connected one,
 * what the assistants did, and how many of their plays are held out of payout
 * totals until the listener confirmed them. Counts only.
 */
export function AssistantsSection({ quality }: { quality: AgentAssistantQuality }) {
  const { plays, payout } = quality;
  const topTools = quality.toolCalls.slice(0, 6);
  return (
    <section className="premium-table-wrapper" aria-labelledby="agent-assistants-title" data-testid="agent-assistants">
      <div className="chart-card-header">
        <h2 id="agent-assistants-title">Resonate inside assistants</h2>
        <div className="chart-card-header-badge">
          {formatNumber(quality.connectedAssistants)} connected · {formatNumber(quality.listenersWithAssistant)} listeners
        </div>
      </div>
      {quality.status === "unavailable" ? (
        <p className="analytics-muted">Assistant numbers could not be loaded.</p>
      ) : quality.status === "no_data" ? (
        <p className="analytics-muted">No listener has connected an assistant yet.</p>
      ) : (
        <>
          <div className="kpi-row" style={{ marginBottom: "16px" }}>
            <Kpi
              label="Plays asked for"
              value={formatNumber(plays.requested)}
              detail={`${formatNumber(plays.passed)} confirmed by the listener, ${formatNumber(plays.pending)} waiting, ${formatNumber(plays.failed)} declined or not played`}
            />
            <Kpi
              label="Held from payouts"
              value={formatNumber(payout.heldAssistantPlays)}
              detail={`Completed assistant plays without a passed check. ${formatNumber(payout.checkedAssistantPlays)} checked plays count among ${formatNumber(payout.countable)} countable plays.`}
            />
            <Kpi
              label="Saved and followed"
              value={formatNumber(quality.saves + quality.follows)}
              detail={`${formatNumber(quality.saves)} tracks saved, ${formatNumber(quality.follows)} artists followed, ${formatNumber(quality.playlistsCreated)} playlists made`}
            />
          </div>
          {topTools.length ? (
            <table className="premium-table">
              <caption className="analytics-muted">Tool calls in this window</caption>
              <thead>
                <tr><th scope="col">Tool</th><th scope="col">Calls</th><th scope="col">Errors</th><th scope="col">Refused</th></tr>
              </thead>
              <tbody>
                {topTools.map((row) => (
                  <tr key={row.tool}>
                    <td>{row.tool}</td>
                    <td>{formatNumber(row.calls)}</td>
                    <td>{formatNumber(row.errors)}</td>
                    <td>{formatNumber(row.refused ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </>
      )}
    </section>
  );
}

const CATALOG_SOURCE_LABELS: Record<string, string> = {
  direct_upload: "Artist uploads",
  distributor: "Distributors",
  label: "Labels",
  official_artist_team: "Artist teams",
  catalog_operator: "Catalog operators",
  ai_generated: "AI generated",
  ai_generation: "AI generated",
  unknown: "No source recorded",
};

/**
 * Catalog genre coverage (#2777): how much of the playable catalog the DJ can
 * place in a genre family. Answers the audio-embedding spike's re-open
 * question; admin only, counts only.
 */
export function CatalogGenreCoverageSection({ report }: { report: DescriptorCoverageReport }) {
  const { total, trigger } = report;
  const tagged = total.tracks - total.untagged;
  return (
    <section className="premium-table-wrapper" aria-labelledby="catalog-genre-coverage-title" data-testid="catalog-genre-coverage">
      <div className="chart-card-header">
        <h2 id="catalog-genre-coverage-title">Catalog genre coverage</h2>
        <div className="chart-card-header-badge">{formatNumber(total.tracks)} playable tracks</div>
      </div>
      <div className="kpi-row" style={{ marginBottom: "16px" }}>
        <Kpi
          label="No genre family"
          value={formatRate(total.noFamilyShare)}
          detail={`${formatNumber(total.noFamily)} of ${formatNumber(tagged)} tagged tracks. Audio is worth another look above ${formatPercent(trigger.threshold)}.`}
        />
        <Kpi
          label="Generic family only"
          value={tagged > 0 ? formatPercent(total.genericOnly / tagged) : "\u2013"}
          detail={`${formatNumber(total.genericOnly)} tracks are only World, African, Electronic or Latin`}
        />
        <Kpi
          label="Not tagged yet"
          value={formatNumber(total.untagged)}
          detail="Playable tracks with no stored descriptor; not counted in the shares"
        />
      </div>
      <p className="analytics-muted">
        {tagged === 0
          ? "No playable track has a descriptor yet."
          : trigger.noFamilyAboveThreshold
            ? "More tracks than the threshold have no genre family: the audio-embedding spike's first condition is met."
            : "Tracks with no genre family stay under the threshold: the audio-embedding spike stays closed."}
      </p>
      {report.bySource.length > 0 ? (
        <div className="analytics-quality-table" role="table" aria-label="Genre coverage by catalog source">
          <div className="analytics-quality-row analytics-quality-row--head" role="row">
            <span role="columnheader">Source</span>
            <span role="columnheader">Tracks</span>
            <span role="columnheader">No family</span>
            <span role="columnheader">Generic</span>
            <span role="columnheader">Not tagged</span>
          </div>
          {report.bySource.map((row) => (
            <div key={row.source} className="analytics-quality-row" role="row">
              <span role="cell">{CATALOG_SOURCE_LABELS[row.source] ?? row.source}</span>
              <strong role="cell">{formatNumber(row.tracks)}</strong>
              <strong role="cell">{formatNumber(row.noFamily)}</strong>
              <strong role="cell">{formatNumber(row.genericOnly)}</strong>
              <strong role="cell">{formatNumber(row.untagged)}</strong>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function CountTable({ title, rows }: { title: string; rows: Array<[string, number]> }) {
  return (
    <div className="analytics-quality-table" role="table" aria-label={title}>
      <div className="analytics-quality-row analytics-quality-row--pair analytics-quality-row--head" role="row">
        <span role="columnheader">{title}</span>
        <span role="columnheader">Count</span>
      </div>
      {rows.map(([label, count]) => (
        <div key={label} className="analytics-quality-row analytics-quality-row--pair" role="row">
          <span role="cell">{label}</span>
          <strong role="cell">{formatNumber(count)}</strong>
        </div>
      ))}
    </div>
  );
}

/** The week's Monday as stored (UTC), never shifted by the viewer's time zone. */
function formatWeek(weekStart: string) {
  try {
    return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(
      new Date(`${weekStart}T00:00:00Z`),
    );
  } catch {
    return weekStart;
  }
}

function formatSeconds(ms: number | null) {
  if (ms === null) return "\u2013";
  return `${(ms / 1000).toFixed(1)} s`;
}

function formatRate(value: number | null) {
  return value === null ? "\u2013" : formatPercent(value);
}

function BreakdownCard({ title, rows }: { title: string; rows: AgentQualityBreakdown[] }) {
  return (
    <div className="sources-card">
      <div className="chart-card-header">
        <h2>{title}</h2>
        <div className="chart-card-header-badge">{rows.length} segments</div>
      </div>
      <BreakdownTable rows={rows} />
    </div>
  );
}

function BreakdownTable({ rows }: { rows: AgentQualityBreakdown[] }) {
  if (rows.length === 0) {
    return <p className="analytics-muted">No segment rows yet.</p>;
  }

  return (
    <div className="analytics-quality-table" role="table">
      <div className="analytics-quality-row analytics-quality-row--head" role="row">
        <span>Segment</span>
        <span>Accept</span>
        <span>Complete</span>
        <span>Save</span>
        <span>Buy</span>
      </div>
      {rows.map((row) => (
        <div key={row.key} className="analytics-quality-row" role="row">
          <span>{row.label}</span>
          <strong>{formatPercent(row.acceptanceRate)}</strong>
          <strong>{formatPercent(row.completionRate)}</strong>
          <strong>{formatPercent(row.saveRate)}</strong>
          <strong>{formatPercent(row.purchaseRate)}</strong>
        </div>
      ))}
    </div>
  );
}

function Kpi({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="premium-kpi-card agent-context">
      <div className="kpi-header">
        <span className="kpi-label">{label}</span>
        <div className="kpi-icon-glow">{label.slice(0, 1)}</div>
      </div>
      <div className="kpi-value-mono">{value}</div>
      <div className="kpi-subtitle-trend">
        <span>{detail}</span>
      </div>
    </div>
  );
}

function StatusStrip({
  sourceLabel,
  freshnessLabel,
  windowLabel,
  cacheLabel,
}: {
  sourceLabel: string;
  freshnessLabel: string;
  windowLabel: string;
  cacheLabel: string;
}) {
  return (
    <div className="glass-metadata-bar">
      <div className="metadata-item">
        <span>Source:</span>
        <strong>{sourceLabel}</strong>
      </div>
      <div className="metadata-item">
        <span className="metadata-dot pulsing" />
        <span>Freshness:</span>
        <strong>{freshnessLabel}</strong>
      </div>
      <div className="metadata-item">
        <span>Window:</span>
        <strong>{windowLabel}</strong>
      </div>
      <div className="metadata-item">
        <span>Cache:</span>
        <strong>{cacheLabel}</strong>
      </div>
    </div>
  );
}

function LoadingDashboard() {
  return (
    <div className="analytics-skeleton" style={{ padding: "80px", textAlign: "center", opacity: 0.5 }}>
      <span className="aid-spinner" style={{ marginBottom: "16px" }} />
      <div>Loading AI DJ quality metrics...</div>
    </div>
  );
}

function ErrorDashboard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <section className="premium-table-wrapper" style={{ textAlign: "center", padding: "40px" }} role="alert">
      <p style={{ color: "var(--r-error)", fontSize: "12px", fontWeight: 600, textTransform: "uppercase" }}>
        Quality Report Unavailable
      </p>
      <h2 style={{ fontSize: "20px", marginTop: "8px" }}>Could not load AI DJ metrics</h2>
      <p style={{ opacity: 0.6, fontSize: "13px", margin: "8px 0 20px" }}>{message}</p>
      <button type="button" className="wallet-connect-btn" onClick={onRetry}>
        Retry Synchronization
      </button>
    </section>
  );
}

function ForbiddenDashboard() {
  return (
    <section className="premium-table-wrapper" style={{ textAlign: "center", padding: "40px" }}>
      <p style={{ color: "var(--r-primary-soft)", fontSize: "12px", fontWeight: 600, textTransform: "uppercase" }}>
        Operator Access
      </p>
      <h2 style={{ fontSize: "20px", marginTop: "8px" }}>AI DJ quality metrics are restricted</h2>
      <p className="analytics-muted" style={{ marginTop: "8px" }}>
        Connect with an operator or admin account to view aggregate recommendation quality.
      </p>
    </section>
  );
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-US").format(value);
}

function formatPercent(value: number) {
  return `${Math.round(value * 100)}%`;
}

function formatUsd(value: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
}

function formatDuration(value: number | null) {
  if (!value) {
    return "No duration";
  }
  const minutes = Math.round(value / 60000);
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function formatFreshness(asOf: string | null, lagSeconds: number | null) {
  if (!asOf || lagSeconds === null) return "No events yet";
  if (lagSeconds < 60) return "Current";
  if (lagSeconds < 3600) return `${Math.round(lagSeconds / 60)} min delayed`;
  if (lagSeconds < 86400) return `${Math.round(lagSeconds / 3600)} hr delayed`;
  return `${Math.round(lagSeconds / 86400)} day delayed`;
}

function formatWindow(from: string, to: string) {
  return `${formatDate(from)} - ${formatDate(to)}`;
}

function formatDate(value: string) {
  try {
    return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(value));
  } catch {
    return value;
  }
}

function cacheLabel(hit: boolean) {
  return hit ? "Hit" : "Fresh";
}

function barWidth(value: number, allValues: number[]) {
  const max = Math.max(...allValues, 1);
  return Math.max(4, (value / max) * 100);
}
