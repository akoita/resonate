"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import AuthGate from "../../../components/auth/AuthGate";
import { useAuth } from "../../../components/auth/AuthProvider";
import {
  fileTakedownCounterNotice,
  getMyTakedownNotices,
  type CreatorTakedownNotice,
} from "../../../lib/api";
import {
  TAKEDOWN_COUNTER_MAX,
  TAKEDOWN_STATUS_LABELS,
  shortReference,
  takedownCategoryLabel,
} from "../../../lib/takedownForm";
import styles from "../../../components/takedown/TakedownReportForm.module.css";
import { activeLocale } from "../../../i18n/format";
import { useKnownText } from "../../../i18n/CatalogProvider";

/**
 * Notices filed about the signed-in creator's tracks, with the decision and
 * the reviewer's reasons, and a counter-notice form for each open one (#2664).
 */
function NoticesList() {
  const t = useTranslations("Notices");
  const { token, sessionChecked } = useAuth();
  const highlighted = useSearchParams().get("id");
  const [notices, setNotices] = useState<CreatorTakedownNotice[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const data = await getMyTakedownNotices(token);
      setNotices(data);
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : t("loadFailed"));
    }
  }, [token, t]);

  useEffect(() => {
    if (!sessionChecked || !token) return;
    let cancelled = false;
    getMyTakedownNotices(token)
      .then((data) => {
        if (!cancelled) setNotices(data);
      })
      .catch((error) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : t("loadFailed"));
      });
    return () => {
      cancelled = true;
    };
  }, [sessionChecked, token, t]);

  if (loadError) {
    return (
      <p className={styles.alert} role="alert">
        {loadError}{" "}
        <button type="button" className={styles.button} onClick={() => void load()}>
          {t("tryAgain")}
        </button>
      </p>
    );
  }
  if (!notices) return <p className={styles.hint}>{t("loading")}</p>;
  if (notices.length === 0) {
    return <p className={styles.hint}>{t("none")}</p>;
  }
  return (
    <div className={styles.form}>
      {notices.map((notice) => (
        <NoticeCard key={notice.id} notice={notice} highlighted={notice.id === highlighted} onChanged={load} />
      ))}
    </div>
  );
}

function NoticeCard({
  notice,
  highlighted,
  onChanged,
}: {
  notice: CreatorTakedownNotice;
  highlighted: boolean;
  onChanged: () => Promise<void>;
}) {
  const say = useKnownText();
  const t = useTranslations("Notices");
  const { token } = useAuth();
  const id = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || sending) return;
    if (!text.trim()) {
      setError(t("explainFirst"));
      return;
    }
    setSending(true);
    setError(null);
    try {
      await fileTakedownCounterNotice(token, notice.id, text.trim());
      setText("");
      await onChanged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("sendFailed"));
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      className={styles.fieldset}
      aria-labelledby={`${id}-title`}
      style={highlighted ? { borderColor: "var(--color-accent)" } : undefined}
    >
      <h2 id={`${id}-title`} className={styles.legend} style={{ margin: 0, padding: 0 }}>
        {t.rich("trackOn", { trackTitle: notice.trackTitle, releaseTitle: notice.releaseTitle, link: (chunks) => <Link href={`/release/${notice.releaseId}`}>{chunks}</Link> })}
      </h2>
      <p className={styles.hint}>
        {t("meta", { reference: shortReference(notice.id), takedownCategoryLabel: say(takedownCategoryLabel(notice.category)), localeDateString: new Date(notice.createdAt).toLocaleDateString(activeLocale()) })}
      </p>
      <p>
        <strong>{say(TAKEDOWN_STATUS_LABELS[notice.status] ?? notice.status)}</strong>
      </p>
      {notice.statementOfReasons && <p>{t("reasons", { statementOfReasons: notice.statementOfReasons })}</p>}
      {notice.counterNotice && <p>{t("yourCounter", { counterNotice: notice.counterNotice })}</p>}
      {notice.canCounter && (
        <form className={styles.field} onSubmit={send} noValidate>
          <label className={styles.label} htmlFor={`${id}-counter`}>
            {t("counterLabel")}
          </label>
          <p className={styles.hint} id={`${id}-hint`}>
            {t("counterHint")}
          </p>
          <textarea
            id={`${id}-counter`}
            className={styles.textarea}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={TAKEDOWN_COUNTER_MAX}
            required
            aria-invalid={error ? "true" : "false"}
            aria-describedby={[`${id}-hint`, error ? `${id}-error` : null].filter(Boolean).join(" ")}
          />
          {error && (
            <p className={styles.error} id={`${id}-error`} role="alert">
              {error}
            </p>
          )}
          <div className={styles.actions}>
            <button className={styles.button} type="submit" disabled={sending}>
              {sending ? t("sending") : t("send")}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

export default function RespondPage() {
  const t = useTranslations("Notices");
  return (
    <main className="report-page">
      <h1>{t("title")}</h1>
      <p className="report-page__lead">
        {t("lead")}
      </p>
      <AuthGate title={t("signIn")}>
        <Suspense fallback={<p className={styles.hint}>{t("loading")}</p>}>
          <NoticesList />
        </Suspense>
      </AuthGate>
    </main>
  );
}
