"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useState } from "react";
import AuthGate from "../../../components/auth/AuthGate";
import { useAuth } from "../../../components/auth/AuthProvider";
import { useToast } from "../../../components/ui/Toast";
import {
  listAdminSupportRequests,
  setSupportRequestStatus,
  getFeedbackScreenshot,
  type AdminSupportList,
  type AdminSupportRequest,
  type FeedbackFeeling,
  type FeedbackMoment,
  type SupportKind,
  type SupportRequestStatus,
} from "../../../lib/api";
import { SUPPORT_STATUS_LABELS, supportTopicLabel } from "../../../lib/supportForm";
import { shortReference } from "../../../lib/takedownForm";
import styles from "../../../components/takedown/TakedownReportForm.module.css";

const FILTERS: Array<{ value: SupportRequestStatus | ""; label: string }> = [
  { value: "new", label: "New" },
  { value: "answered", label: "Answered" },
  { value: "closed", label: "Closed" },
  { value: "", label: "All" },
];

const KINDS: Array<{ value: SupportKind; label: string; lead: string; empty: string }> = [
  {
    value: "request",
    label: "Messages",
    lead: "Messages sent from the Contact support form. Answer from your own mailbox using the reply address, then mark the request answered.",
    empty: "No requests here.",
  },
  {
    value: "feedback",
    label: "Feedback",
    lead: "What people sent with Tell us: a feeling, and sometimes words or a picture. Nobody was promised an answer; close an entry once it is dealt with.",
    empty: "No feedback here.",
  },
];

const FEELING_LABELS: Record<FeedbackFeeling, string> = { love: "Love it", confusing: "Confusing", broken: "Broken" };
const MOMENT_LABELS: Record<FeedbackMoment, string> = {
  dj_session: "Asked after an AI DJ session",
  release_live: "Asked after a release went live",
};

const QUIET_BUTTON = { background: "transparent", color: "inherit", border: "1px solid var(--color-border)" } as const;

/**
 * The operator queue for support requests (#2667) and "Tell us" feedback (#3034). Answer by email from your
 * own mailbox, then mark the request answered. Opening the queue and each
 * status change are recorded in the admin audit log.
 */
export default function SupportQueuePage() {
  const { token, role, sessionChecked } = useAuth();
  const canReview = role === "admin" || role === "operator";
  const [filter, setFilter] = useState<SupportRequestStatus | "">("new");
  const [kind, setKind] = useState<SupportKind>("request");
  const [page, setPage] = useState("");
  const [data, setData] = useState<AdminSupportList | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token || !canReview) return;
    try {
      setData(await listAdminSupportRequests(token, { status: filter || undefined, kind, page }));
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The requests could not be loaded.");
    }
  }, [canReview, filter, kind, page, token]);

  useEffect(() => {
    if (!sessionChecked || !token || !canReview) return;
    let cancelled = false;
    listAdminSupportRequests(token, { status: filter || undefined, kind, page })
      .then((next) => {
        if (!cancelled) setData(next);
      })
      .catch((reason) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "The requests could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [canReview, filter, kind, page, sessionChecked, token]);

  const requests = data?.requests;
  const counts = data?.counts;
  const view = KINDS.find((option) => option.value === kind) ?? KINDS[0];
  /** Any filter change empties the list, so old entries never sit under a new label. */
  const show = (change: () => void) => {
    setData(null);
    setError(null);
    change();
  };

  return (
    <AuthGate title="Sign in with an operator account to read support requests.">
      <main className="report-page" style={{ width: "min(980px, 100%)" }}>
        <h1>Support requests</h1>
        <p className="report-page__lead">
          {view.lead} For a problem that affects everyone, post a service status from{" "}
          <Link href="/admin/notices">Notices</Link>.
        </p>
        {!canReview ? (
          <p className={styles.alert}>This queue is for operators and admins.</p>
        ) : (
          <>
            <div className={styles.actions} role="group" aria-label="Type">
              {KINDS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={styles.button}
                  aria-pressed={kind === option.value}
                  style={kind === option.value ? undefined : QUIET_BUTTON}
                  onClick={() => {
                    if (option.value === kind) return;
                    show(() => {
                      setKind(option.value);
                      setPage("");
                    });
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {kind === "feedback" && (
              <FeedbackPages pages={data?.pages ?? []} page={page} onPick={(next) => show(() => setPage(next))} />
            )}
            <div className={styles.actions} role="group" aria-label="Filter by status">
              {FILTERS.map((option) => (
                <button
                  key={option.value || "all"}
                  type="button"
                  className={styles.button}
                  aria-pressed={filter === option.value}
                  style={filter === option.value ? undefined : QUIET_BUTTON}
                  onClick={() => {
                    if (option.value === filter) return;
                    show(() => setFilter(option.value));
                  }}
                >
                  {option.label}
                  {option.value && counts ? ` (${counts[option.value]})` : ""}
                </button>
              ))}
            </div>
            {error && (
              <p className={styles.alert} role="alert">
                {error}
              </p>
            )}
            {!requests && !error && <p className={styles.hint}>Loading…</p>}
            {requests?.length === 0 && <p className={styles.hint}>{view.empty}</p>}
            <div className={styles.form} style={{ maxWidth: "none", marginTop: 20 }}>
              {requests?.map((request) => <RequestReview key={request.id} request={request} onChanged={load} />)}
            </div>
          </>
        )}
      </main>
    </AuthGate>
  );
}

/** Which page to read, with how many entries each has received. */
function FeedbackPages({ pages, page, onPick }: {
  pages: AdminSupportList["pages"];
  page: string;
  onPick: (page: string) => void;
}) {
  const id = useId();
  const total = pages.reduce((sum, entry) => sum + entry.count, 0);
  return (
    <div style={{ margin: "12px 0" }}>
      <label className={styles.label} htmlFor={id}>
        Page
      </label>
      <select id={id} className={styles.select} value={page} onChange={(event) => onPick(event.target.value)}>
        <option value="">All pages{total ? ` (${total})` : ""}</option>
        {page && !pages.some((entry) => entry.page === page) && <option value={page}>{page}</option>}
        {pages.map((entry) => (
          <option key={entry.page} value={entry.page}>
            {entry.page} ({entry.count})
          </option>
        ))}
      </select>
    </div>
  );
}

/** The picture is fetched only when an operator asks, because opening it is recorded. */
function Screenshot({ requestId }: { requestId: string }) {
  const { token } = useAuth();
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element -- a local object URL
    return <img src={url} alt="Sent with this feedback" style={{ maxWidth: "100%", maxHeight: 480, borderRadius: 8 }} />;
  }
  return (
    <>
      <button
        type="button"
        className={styles.button}
        style={QUIET_BUTTON}
        disabled={!token || state === "loading"}
        onClick={() => {
          if (!token) return;
          setState("loading");
          getFeedbackScreenshot(token, requestId)
            .then((blob) => setUrl(URL.createObjectURL(blob)))
            .catch(() => setState("failed"));
        }}
      >
        {state === "loading" ? "Loading…" : "Show picture"}
      </button>
      {state === "failed" && <span role="alert"> The picture could not be loaded.</span>}
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className={styles.label}>{label}</dt>
      <dd style={{ margin: "0 0 10px", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{children}</dd>
    </>
  );
}

function RequestReview({ request, onChanged }: { request: AdminSupportRequest; onChanged: () => Promise<void> }) {
  const { token } = useAuth();
  const { addToast } = useToast();
  const id = useId();
  const [busy, setBusy] = useState<SupportRequestStatus | null>(null);

  const move = async (status: SupportRequestStatus) => {
    if (!token || busy) return;
    setBusy(status);
    try {
      await setSupportRequestStatus(token, request.id, status);
      addToast({ type: "success", title: `Marked ${SUPPORT_STATUS_LABELS[status].toLowerCase()}`, message: shortReference(request.id) });
      await onChanged();
    } catch (reason) {
      addToast({
        type: "error",
        title: "Nothing changed",
        message: reason instanceof Error ? reason.message : "The status could not be saved.",
      });
    } finally {
      setBusy(null);
    }
  };

  const isFeedback = request.kind === "feedback";
  // Feedback has nobody waiting, so it is only open or closed.
  const next = (isFeedback ? (["closed", "new"] as const) : (["answered", "closed", "new"] as const)).filter(
    (status) => status !== request.status,
  );

  return (
    <section className={styles.fieldset} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={styles.legend} style={{ margin: 0, padding: 0 }}>
        {shortReference(request.id)} · {request.feeling ? FEELING_LABELS[request.feeling] : supportTopicLabel(request.topic)} · {SUPPORT_STATUS_LABELS[request.status] ?? request.status}
      </h2>
      <dl style={{ margin: 0 }}>
        {isFeedback && <Row label="Page">{request.page}</Row>}
        {(request.message || !isFeedback) && <Row label="Message">{request.message}</Row>}
        {request.hasScreenshot && (
          <Row label="Picture">
            <Screenshot requestId={request.id} />
          </Row>
        )}
        {request.moment && <Row label="Why">{MOMENT_LABELS[request.moment]}</Row>}
        {request.appVersion && <Row label="App version">{request.appVersion}</Row>}
        <Row label="From">
          {request.signedIn && request.userId ? (
            <Link href={`/admin/users/${encodeURIComponent(request.userId)}`}>A signed-in account</Link>
          ) : (
            "A signed-out visitor"
          )}
        </Row>
        {!isFeedback && (
          <Row label="Reply to">
            {request.replyTo ? <a href={`mailto:${request.replyTo}`}>{request.replyTo}</a> : "No address given: we cannot write back"}
          </Row>
        )}
        <Row label="Sent">{new Date(request.createdAt).toLocaleString()}</Row>
        {request.statusChangedAt && <Row label="Status changed">{new Date(request.statusChangedAt).toLocaleString()}</Row>}
        <Row label="Full reference">{request.id}</Row>
      </dl>
      <div className={styles.actions}>
        {next.map((status, index) => (
          <button
            key={status}
            className={styles.button}
            type="button"
            disabled={busy !== null}
            style={index === 0 ? undefined : QUIET_BUTTON}
            onClick={() => void move(status)}
          >
            {busy === status ? "Saving…" : status === "new" ? "Reopen" : `Mark ${SUPPORT_STATUS_LABELS[status].toLowerCase()}`}
          </button>
        ))}
      </div>
    </section>
  );
}
