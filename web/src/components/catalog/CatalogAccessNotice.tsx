"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import { getCatalogAccess, requestCatalogAccess, type CatalogAccessView } from "../../lib/api";
import { CATALOG_ACCESS_DECISION_TYPES, onNotificationArrived } from "../../lib/notificationEvents";
import styles from "./CatalogAccessNotice.module.css";

/**
 * Tells a viewer without full catalog access that they see part of the
 * catalog, and lets them ask for the rest (#2836). Renders nothing while no
 * artist is restricted, or for a viewer who already sees everything.
 */
export function CatalogAccessNotice({ className }: { className?: string }) {
  const t = useTranslations("CatalogAccess");
  const { token, status: authStatus, sessionChecked, login } = useAuth();
  const [access, setAccess] = useState<CatalogAccessView | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionChecked) return;
    let cancelled = false;
    const load = () => {
      getCatalogAccess(token)
        .then((view) => {
          if (!cancelled) setAccess(view);
        })
        .catch(() => {
          if (!cancelled) setAccess(null);
        });
    };
    load();
    // An admin's decision arrives on the bell; reload so the notice follows it at once.
    const stop = onNotificationArrived(CATALOG_ACCESS_DECISION_TYPES, load);
    return () => {
      cancelled = true;
      stop();
    };
  }, [token, sessionChecked]);

  const signedIn = authStatus === "authenticated" && !!token;

  async function ask() {
    if (!token) return;
    setSending(true);
    setError(null);
    try {
      setAccess(await requestCatalogAccess(token));
    } catch {
      setError(t("failed"));
    } finally {
      setSending(false);
    }
  }

  return (
    <CatalogAccessNoticeView
      access={access}
      signedIn={signedIn}
      sending={sending}
      error={error}
      className={className}
      onAsk={() => void ask()}
      onSignIn={() => void login()}
    />
  );
}

/** What the notice says for one viewer. Renders nothing when nothing is hidden from them. */
export function CatalogAccessNoticeView({
  access,
  signedIn,
  sending,
  error,
  className,
  onAsk,
  onSignIn,
}: {
  access: CatalogAccessView | null;
  signedIn: boolean;
  sending: boolean;
  error: string | null;
  className?: string;
  onAsk?: () => void;
  onSignIn?: () => void;
}) {
  const t = useTranslations("CatalogAccess");
  if (!access || !access.restrictedContent || access.fullAccess) return null;

  let body: string;
  let action: React.ReactNode = null;
  if (!signedIn) {
    body = t("signInMessage");
    action = (
      <button type="button" className="ui-btn ui-btn-ghost" onClick={onSignIn}>
        {t("signIn")}
      </button>
    );
  } else if (access.status === "requested") {
    body = t("sentMessage");
  } else {
    body =
      access.status === "declined" || access.status === "revoked"
        ? t("inactive")
        : t("ask");
    action = (
      <button type="button" className="ui-btn ui-btn-primary" onClick={onAsk} disabled={sending}>
        {sending ? t("sending") : t("request")}
      </button>
    );
  }

  return (
    <aside className={`${styles.notice}${className ? ` ${className}` : ""}`} aria-label={t("label")}>
      <div className={styles.text}>
        <strong className={styles.title}>{t("heading")}</strong>
        <span>{body}</span>
        {error ? <span role="alert" className={styles.error}>{error}</span> : null}
      </div>
      {action}
    </aside>
  );
}
