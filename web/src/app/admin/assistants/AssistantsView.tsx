"use client";

import Link from "next/link";
import {
  CopyableValue,
  ReviewQueueHeader,
  ReviewQueuePage,
  ReviewQueueStatePanel,
  ReviewQueueSuccess,
} from "../../../components/admin/review-queue/ReviewQueue";
import { Button } from "../../../components/ui/Button";
import type { AdminAssistantRow, AdminAssistantWindow, AdminAssistantsOverview } from "../../../lib/api";
import { formatDateTime, formatDay } from "../../../lib/adminUsers";

export type AssistantsState =
  | { status: "loading" }
  | { status: "forbidden" }
  | { status: "error"; message: string }
  | { status: "ready"; overview: AdminAssistantsOverview; refreshing?: boolean };

export type AssistantsViewProps = {
  state: AssistantsState;
  windowDays: AdminAssistantWindow;
  showIdle: boolean;
  /** Admins can revoke; operators only read. */
  canRevoke: boolean;
  busyClientId: string | null;
  success: string | null;
  error: string | null;
  onWindowChange: (days: AdminAssistantWindow) => void;
  onShowIdleChange: (show: boolean) => void;
  onRevoke: (assistant: AdminAssistantRow) => void;
  onRetry: () => void;
};

export const WINDOW_OPTIONS: ReadonlyArray<{ value: AdminAssistantWindow; label: string }> = [
  { value: 7, label: "Last 7 days" },
  { value: 30, label: "Last 30 days" },
  { value: 90, label: "Last 90 days" },
];

const number = (value: number) => value.toLocaleString("en-GB");

/** "4%" of calls that failed; "—" with no calls. */
export function errorRate(calls: number, errors: number): string {
  if (!calls) return "—";
  const rate = (errors / calls) * 100;
  return rate > 0 && rate < 1 ? "<1%" : `${Math.round(rate)}%`;
}

/** An assistant counts as idle with no listener, no call in the window and no past connection. */
export function isIdle(row: AdminAssistantRow): boolean {
  return row.listeners === 0 && row.totals.calls === 0 && row.totals.refused === 0 && row.endedConnections === 0;
}

function Tile({ label, value, sub }: { label: string; value: number; sub?: string }) {
  return (
    <div className="admin-users-tile">
      <p className="admin-users-tile__label">{label}</p>
      <p className="admin-users-tile__value">{number(value)}</p>
      {sub ? <p className="admin-users-tile__sub">{sub}</p> : null}
    </div>
  );
}

function OverviewTiles({ overview }: { overview: AdminAssistantsOverview }) {
  const { totals } = overview;
  return (
    <section aria-label="Overview" style={{ display: "grid", gap: "8px" }}>
      <div className="admin-users-tiles">
        <Tile label="Assistants in use" value={totals.withListeners} sub={`${number(totals.registered)} registered`} />
        <Tile label="Listeners connected" value={totals.listeners} sub={`${number(totals.connections)} connections`} />
        <Tile label="Tool calls" value={totals.calls} sub={`in ${overview.windowDays} days`} />
        <Tile label="Errors" value={totals.errors} sub={`${errorRate(totals.calls, totals.errors)} of calls`} />
        <Tile label="Refused" value={totals.refused} sub="no sign-in or permission" />
      </div>
      <p className="admin-users-note">
        As of {formatDateTime(overview.generatedAt)}. Counts only: this page never shows which listener connected an
        assistant. Tool calls are counted per day (UTC).
      </p>
    </section>
  );
}

function ToolTable({ assistant, windowDays }: { assistant: AdminAssistantRow; windowDays: number }) {
  const captionId = `tools-${assistant.clientId}`;
  if (assistant.tools.length === 0) {
    return <p className="admin-users-muted">No tool calls in the last {windowDays} days.</p>;
  }
  return (
    <table className="admin-users-table" aria-labelledby={captionId}>
      <caption id={captionId} className="visually-hidden">
        Tool calls by {assistant.name} in the last {windowDays} days
      </caption>
      <thead>
        <tr>
          <th scope="col">Tool</th>
          <th scope="col" className="is-num">Calls</th>
          <th scope="col" className="is-num">Errors</th>
          <th scope="col" className="is-num">Error rate</th>
          <th scope="col" className="is-num">Refused</th>
        </tr>
      </thead>
      <tbody>
        {assistant.tools.map((tool) => (
          <tr key={tool.tool}>
            <td className="admin-users-cell--person" data-label="Tool">
              <code>{tool.tool}</code>
            </td>
            <td className="is-num" data-label="Calls">{number(tool.calls)}</td>
            <td className="is-num" data-label="Errors">{number(tool.errors)}</td>
            <td className="is-num" data-label="Error rate">{errorRate(tool.calls, tool.errors)}</td>
            <td className="is-num" data-label="Refused">{number(tool.refused)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AssistantCard({
  assistant,
  windowDays,
  canRevoke,
  busy,
  onRevoke,
}: {
  assistant: AdminAssistantRow;
  windowDays: number;
  canRevoke: boolean;
  busy: boolean;
  onRevoke: (assistant: AdminAssistantRow) => void;
}) {
  const headingId = `assistant-${assistant.clientId}`;
  return (
    <section className="admin-users-section" aria-labelledby={headingId}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "12px", alignItems: "start" }}>
        <div className="admin-users-person">
          <h2 id={headingId}>{assistant.name}</h2>
          <span className="admin-users-person__sub">
            <CopyableValue value={assistant.clientId} subject="client id" muted />
          </span>
        </div>
        {canRevoke ? (
          <Button
            variant="ghost"
            disabled={busy || assistant.listeners === 0}
            title={assistant.listeners === 0 ? "No listener allows this assistant right now" : undefined}
            onClick={() => onRevoke(assistant)}
          >
            {busy ? "Revoking..." : "Revoke for everyone"}
          </Button>
        ) : null}
      </div>
      <dl className="admin-users-facts">
        <div>
          <dt>Listeners connected</dt>
          <dd>{number(assistant.listeners)}</dd>
        </div>
        <div>
          <dt>Ended connections</dt>
          <dd>{number(assistant.endedConnections)}</dd>
        </div>
        <div>
          <dt>Returns sign-in to</dt>
          <dd>{assistant.redirectHosts.length ? assistant.redirectHosts.join(", ") : "Unknown"}</dd>
        </div>
        <div>
          <dt>Registered</dt>
          <dd>{assistant.registeredAt ? formatDay(assistant.registeredAt) : "Registration removed"}</dd>
        </div>
        <div>
          <dt>Latest listener connected</dt>
          <dd>{formatDay(assistant.connectedAt.last)}</dd>
        </div>
        <div>
          <dt>Last used</dt>
          <dd>{formatDateTime(assistant.lastUsedAt, "Never")}</dd>
        </div>
      </dl>
      <div style={{ display: "grid", gap: "8px" }}>
        <h3>Permissions listeners allowed</h3>
        {assistant.scopes.length ? (
          <ul className="admin-users-chips" style={{ margin: 0, padding: 0, listStyle: "none", justifyContent: "flex-start" }}>
            {assistant.scopes.map((scope) => (
              <li key={scope.scope} className="admin-users-chip" title={scope.scope}>
                {scope.label} · {number(scope.listeners)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="admin-users-muted" style={{ margin: 0 }}>No listener allows it right now.</p>
        )}
      </div>
      <div style={{ display: "grid", gap: "8px" }}>
        <h3>
          Tool calls, last {windowDays} days: {number(assistant.totals.calls)} calls, {number(assistant.totals.errors)}{" "}
          errors, {number(assistant.totals.refused)} refused
        </h3>
        <ToolTable assistant={assistant} windowDays={windowDays} />
      </div>
    </section>
  );
}

/**
 * #2863: outside assistants listeners connected through assistant sign-in.
 * Presentation only: the page owns the data, the auth gate and the revoke flow.
 */
export default function AssistantsView(props: AssistantsViewProps) {
  const { state, windowDays, showIdle } = props;
  return (
    <ReviewQueuePage className="admin-users-page">
      <ReviewQueueHeader
        eyebrow="Operations"
        title="Connected assistants"
        description="Outside assistants, such as Claude or Codex, that listeners allowed to act for them. They are not accounts, so the users directory does not list them. See how many listeners use each one, which permissions they allowed and how its tool calls went."
      />
      {state.status === "forbidden" ? (
        <ReviewQueueStatePanel
          variant="forbidden"
          heading="Admins and operators only"
          body="Your account does not have access to connected assistants."
        />
      ) : (
        <>
          <ReviewQueueSuccess message={props.success} />
          {props.error ? <p className="admin-users-error" role="alert">{props.error}</p> : null}
          <section className="admin-users-filters" aria-label="View">
            <div className="admin-users-selects">
              <label className="admin-users-field">
                <span>Tool calls</span>
                <select
                  value={windowDays}
                  onChange={(event) => props.onWindowChange(Number(event.target.value) as AdminAssistantWindow)}
                >
                  {WINDOW_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
            </div>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", minHeight: "44px", fontSize: "14px", width: "fit-content" }}>
              <input
                type="checkbox"
                checked={showIdle}
                style={{ width: "18px", height: "18px", accentColor: "var(--r-primary, #7C5CFF)" }}
                onChange={(event) => props.onShowIdleChange(event.target.checked)}
              />
              Show unused registrations
            </label>
            <p className="admin-users-note">
              Looking for agent wallets? Those are accounts on the agent allowlist: filter{" "}
              <Link href="/admin/users?role=agent" prefetch={false} style={{ textDecoration: "underline" }}>Users by Agent wallet</Link>.
            </p>
          </section>
          <AssistantsBody {...props} />
        </>
      )}
    </ReviewQueuePage>
  );
}

function AssistantsBody(props: AssistantsViewProps) {
  const { state, windowDays, showIdle } = props;
  if (state.status === "loading") {
    return (
      <section className="admin-users-results" aria-busy="true" aria-label="Assistants">
        <p className="visually-hidden" role="status">Loading assistants...</p>
        <div className="admin-users-skeleton" aria-hidden="true">
          <span /><span /><span /><span />
        </div>
      </section>
    );
  }
  if (state.status === "error") {
    return (
      <ReviewQueueStatePanel
        variant="error"
        heading="Assistants could not be loaded"
        body={state.message}
        actionLabel="Try again"
        onAction={props.onRetry}
      />
    );
  }
  if (state.status !== "ready") return null;
  const { overview } = state;
  const shown = showIdle ? overview.assistants : overview.assistants.filter((row) => !isIdle(row));
  const hidden = overview.assistants.length - shown.length;
  return (
    <>
      <OverviewTiles overview={overview} />
      {shown.length === 0 ? (
        <ReviewQueueStatePanel
          variant="empty"
          heading={overview.assistants.length ? "No assistant in use" : "No assistants yet"}
          body={
            overview.assistants.length
              ? `${number(hidden)} assistants registered but no listener has connected one. Show unused registrations to see them.`
              : "An assistant appears here once it registers with Resonate's sign-in."
          }
        />
      ) : (
        <div style={{ display: "grid", gap: "16px" }} aria-busy={state.refreshing ? "true" : undefined}>
          {shown.map((assistant) => (
            <AssistantCard
              key={assistant.clientId}
              assistant={assistant}
              windowDays={windowDays}
              canRevoke={props.canRevoke}
              busy={props.busyClientId === assistant.clientId}
              onRevoke={props.onRevoke}
            />
          ))}
          {hidden > 0 ? (
            <p className="admin-users-note">
              {number(hidden)} unused {hidden === 1 ? "registration is" : "registrations are"} hidden.
            </p>
          ) : null}
          {overview.truncated ? (
            <p className="admin-users-note">Only the newest registrations are listed.</p>
          ) : null}
        </div>
      )}
    </>
  );
}
