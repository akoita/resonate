"use client";

import { useErrorText } from "../../i18n/errors";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  confirmContactEmail,
  unsubscribeEmail,
  type PlatformNoticeCategory,
} from "../../lib/api";
import {
  contactEmailCodeMessage,
  contactEmailErrorCode,
  describeContactEmailError,
} from "../../lib/contactEmail";
import { NOTICE_CATEGORY_LABELS } from "../../lib/platformNotices";

/**
 * #2169: the two pages a notice email links to. Neither needs a sign-in — the
 * token in the link is the proof — so they never ask for one.
 */

export const EMAIL_SETTINGS_HREF = "/settings?section=email";

function LandingCard({
  title,
  tone,
  children,
}: {
  title: string;
  tone: "good" | "warning" | "neutral";
  children: React.ReactNode;
}) {
  return (
    <main className="email-landing">
      <section className="email-landing__card" data-tone={tone}>
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  );
}

// ---------------------------------------------------------------- confirm

export type ConfirmEmailState =
  | { status: "missing" }
  | { status: "working" }
  | { status: "confirmed" }
  | { status: "invalid" }
  | { status: "error"; message: string };

export function ConfirmEmailView({
  state,
  onRetry,
}: {
  state: ConfirmEmailState;
  onRetry: () => void;
}) {
  const t = useTranslations("EmailLink");
  const errorText = useErrorText();
  if (state.status === "working") {
    return (
      <LandingCard title={t("confirmingTitle")} tone="neutral">
        <p role="status">{t("oneMoment")}</p>
      </LandingCard>
    );
  }
  if (state.status === "confirmed") {
    return (
      <LandingCard title={t("confirmedTitle")} tone="good">
        <p role="status">{t("confirmedBody")}</p>
        <p>{t.rich("confirmedSettings", { link: (chunks) => <Link href={EMAIL_SETTINGS_HREF}>{chunks}</Link> })}</p>
      </LandingCard>
    );
  }
  if (state.status === "error") {
    return (
      <LandingCard title={t("confirmFailedTitle")} tone="warning">
        <p role="alert">{state.message}</p>
        <div className="email-landing__actions">
          <button type="button" className="ui-btn ui-btn-primary" onClick={onRetry}>
            {t("tryAgain")}
          </button>
        </div>
      </LandingCard>
    );
  }
  const missing = state.status === "missing";
  return (
    <LandingCard title={t("brokenTitle")} tone="warning">
      <p role="alert">
        {missing
          ? t("confirmMissing")
          : errorText(contactEmailCodeMessage("invalid_or_expired"))}
      </p>
      <div className="email-landing__actions">
        <Link href={EMAIL_SETTINGS_HREF} className="ui-btn ui-btn-primary">
          {t("goToSettings")}
        </Link>
      </div>
    </LandingCard>
  );
}

/** Confirms once on load. A retry is only offered after a failure that is not the link's fault. */
export function ConfirmEmailClient({ token }: { token: string | null }) {
  const errorText = useErrorText();
  const [state, setState] = useState<ConfirmEmailState>(
    token ? { status: "working" } : { status: "missing" },
  );
  const started = useRef(false);

  const confirm = useCallback((value: string) => {
    confirmContactEmail(value).then(
      () => setState({ status: "confirmed" }),
      (error: unknown) =>
        setState(
          contactEmailErrorCode(error) === "invalid_or_expired"
            ? { status: "invalid" }
            : { status: "error", message: errorText(describeContactEmailError(error)) },
        ),
    );
  }, [errorText]);

  useEffect(() => {
    // Exactly once: a StrictMode remount must not spend the single-use token twice.
    if (!token || started.current) return;
    started.current = true;
    confirm(token);
  }, [token, confirm]);

  return (
    <ConfirmEmailView
      state={state}
      onRetry={() => {
        if (!token) return;
        setState({ status: "working" });
        confirm(token);
      }}
    />
  );
}

// ------------------------------------------------------------ unsubscribe

export type UnsubscribeState =
  | { status: "missing" }
  | { status: "ready" }
  | { status: "working" }
  | { status: "done"; category: PlatformNoticeCategory | null }
  | { status: "invalid" }
  | { status: "error"; message: string };

export function UnsubscribeView({
  state,
  onUnsubscribe,
}: {
  state: UnsubscribeState;
  onUnsubscribe: () => void;
}) {
  const t = useTranslations("EmailLink");
  const errorText = useErrorText();
  if (state.status === "ready" || state.status === "working") {
    const working = state.status === "working";
    return (
      <LandingCard title={t("stopTitle")} tone="neutral">
        <p>{t("stopBody")}</p>
        <div className="email-landing__actions">
          <button
            type="button"
            className="ui-btn ui-btn-primary"
            onClick={onUnsubscribe}
            disabled={working}
          >
            {working ? t("stopping") : t("stop")}
          </button>
          <Link href={EMAIL_SETTINGS_HREF} className="ui-btn ui-btn-ghost">
            {t("openSettingsInstead")}
          </Link>
        </div>
      </LandingCard>
    );
  }
  if (state.status === "done") {
    const label = state.category ? NOTICE_CATEGORY_LABELS[state.category] : null;
    return (
      <LandingCard title={t("unsubscribedTitle")} tone="good">
        <p role="status">
          {t("unsubscribedBody", { hasCategory: label ? "true" : "false", category: label ?? "" })}
        </p>
        <p>{t.rich("unsubscribedSettings", { link: (chunks) => <Link href={EMAIL_SETTINGS_HREF}>{chunks}</Link> })}</p>
      </LandingCard>
    );
  }
  if (state.status === "error") {
    return (
      <LandingCard title={t("unsubscribeFailedTitle")} tone="warning">
        <p role="alert">{state.message}</p>
        <div className="email-landing__actions">
          <button type="button" className="ui-btn ui-btn-primary" onClick={onUnsubscribe}>
            {t("tryAgain")}
          </button>
          <Link href={EMAIL_SETTINGS_HREF} className="ui-btn ui-btn-ghost">
            {t("openSettings")}
          </Link>
        </div>
      </LandingCard>
    );
  }
  return (
    <LandingCard title={t("brokenTitle")} tone="warning">
      <p role="alert">
        {state.status === "missing"
          ? t("unsubscribeMissing")
          : errorText(contactEmailCodeMessage("invalid"))}
      </p>
      <div className="email-landing__actions">
        <Link href={EMAIL_SETTINGS_HREF} className="ui-btn ui-btn-primary">
          {t("goToSettings")}
        </Link>
      </div>
    </LandingCard>
  );
}

/**
 * Unsubscribing needs a click. Mail scanners and link previews open links on
 * their own, so a page that acted on load would unsubscribe people who never
 * asked to be.
 */
export function UnsubscribeClient({ token }: { token: string | null }) {
  const errorText = useErrorText();
  const [state, setState] = useState<UnsubscribeState>(token ? { status: "ready" } : { status: "missing" });

  const unsubscribe = () => {
    if (!token) return;
    setState({ status: "working" });
    unsubscribeEmail(token).then(
      (result) => setState({ status: "done", category: result?.category ?? null }),
      (error: unknown) =>
        setState(
          contactEmailErrorCode(error) === "invalid"
            ? { status: "invalid" }
            : { status: "error", message: errorText(describeContactEmailError(error)) },
        ),
    );
  };

  return <UnsubscribeView state={state} onUnsubscribe={unsubscribe} />;
}
