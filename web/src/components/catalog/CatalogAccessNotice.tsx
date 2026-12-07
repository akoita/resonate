"use client";

import { useEffect, useState } from "react";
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
      setError("Your request could not be sent. Please try again.");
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
  if (!access || !access.restrictedContent || access.fullAccess) return null;

  let body: string;
  let action: React.ReactNode = null;
  if (!signedIn) {
    body = "Part of the catalog is open to approved testers only. Sign in to ask for access.";
    action = (
      <button type="button" className="ui-btn ui-btn-ghost" onClick={onSignIn}>
        Sign in
      </button>
    );
  } else if (access.status === "requested") {
    body = "Request sent. The rest of the catalog appears here once it is approved.";
  } else {
    body =
      access.status === "declined" || access.status === "revoked"
        ? "Your access to the full catalog is not active. You can ask again."
        : "Part of the catalog is open to approved testers only. Ask for access and we will review it.";
    action = (
      <button type="button" className="ui-btn ui-btn-primary" onClick={onAsk} disabled={sending}>
        {sending ? "Sending…" : "Request access"}
      </button>
    );
  }

  return (
    <aside className={`${styles.notice}${className ? ` ${className}` : ""}`} aria-label="Catalog access">
      <div className={styles.text}>
        <strong className={styles.title}>You are seeing the open catalog</strong>
        <span>{body}</span>
        {error ? <span role="alert" className={styles.error}>{error}</span> : null}
      </div>
      {action}
    </aside>
  );
}
