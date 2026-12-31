"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  getAnalyticsConsentState,
  loadAnalyticsConsent,
  recordAnalyticsConsentDecision,
  subscribeToAnalyticsConsent,
  type AnalyticsConsentState,
} from "../../lib/analyticsConsent";
import { Button } from "../ui/Button";

type ToastFn = (toast: { type: "success" | "error" | "info" | "warning"; title: string; message: string }) => void;

type Props = {
  token: string | null | undefined;
  addToast: ToastFn;
};

/**
 * #1772: change the analytics decision later, and see what it currently is.
 *
 * The prompt in the app shell asks once. This is where someone who said yes can
 * say no, and where someone who said no can change their mind without being
 * asked again unprompted.
 */
export default function AnalyticsConsentSettingsPanel({ token, addToast }: Props) {
  const t = useTranslations("UsageConsent");
  const [consent, setConsent] = useState<AnalyticsConsentState>(() => getAnalyticsConsentState());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState<"granted" | "refused" | null>(null);

  useEffect(() => subscribeToAnalyticsConsent(setConsent), []);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setLoading(true);
    void loadAnalyticsConsent(token, { force: true }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const decide = async (productAnalytics: boolean) => {
    if (!token || saving) return;
    setSaving(productAnalytics ? "granted" : "refused");
    try {
      const result = await recordAnalyticsConsentDecision(token, productAnalytics);
      if (result.status === "reask") {
        // Stale consent text: the answer was not recorded, and re-sending it
        // against the new wording would record agreement to text this person
        // has not read. The app shell will ask again with the current text.
        addToast({
          type: "info",
          title: t("changed.title"),
          message: t("changed.message"),
        });
        return;
      }
      addToast({
        type: "success",
        title: productAnalytics ? t("turnedOn") : t("turnedOff"),
        message: productAnalytics
          ? t("thanks")
          : t("notRecorded"),
      });
    } catch {
      addToast({
        type: "error",
        title: t("notSaved.title"),
        message: t("notSaved.message"),
      });
    } finally {
      setSaving(null);
    }
  };

  return (
    <AnalyticsConsentSettingsView
      consent={consent}
      loading={loading}
      saving={saving}
      canAct={Boolean(token)}
      onRefresh={() => token && void loadAnalyticsConsent(token, { force: true })}
      onDecide={(productAnalytics) => void decide(productAnalytics)}
    />
  );
}

export type AnalyticsConsentSettingsViewProps = {
  consent: AnalyticsConsentState;
  loading: boolean;
  saving: "granted" | "refused" | null;
  canAct: boolean;
  onRefresh: () => void;
  onDecide: (productAnalytics: boolean) => void;
};

/** Which answer is recorded, or null when there is none (unknown or not chosen yet). */
export function selectedConsentChoice(consent: AnalyticsConsentState): "granted" | "refused" | null {
  if (!consent.known || !consent.decided) return null;
  return consent.productAnalytics ? "granted" : "refused";
}

/**
 * Presentational half of the panel, so every state can be rendered in the
 * node-only unit suite. #2231: the recorded answer is marked on its button
 * (`aria-pressed`, styled in app-notices.css as a ring plus a check) without
 * promoting it — both buttons keep one class list, size, and colour.
 */
export function AnalyticsConsentSettingsView({
  consent,
  loading,
  saving,
  canAct,
  onRefresh,
  onDecide,
}: AnalyticsConsentSettingsViewProps) {
  const t = useTranslations("UsageConsent");
  const selected = selectedConsentChoice(consent);
  const currentLabel = !consent.known
    ? consent.checkFailed
      ? t("current.unknown")
      : t("current.checking")
    : !consent.decided
      ? t("current.unset")
      : consent.productAnalytics
        ? t("current.on")
        : t("current.off");

  return (
    <div className="settings-section">
      <div className="settings-section-header">
        <div>
          <span className="settings-kicker">{t("kicker")}</span>
          <h2 className="settings-section-title">{t("title")}</h2>
          <p className="settings-copy">
            {t("lead")}
          </p>
        </div>
        <Button variant="ghost" onClick={onRefresh} disabled={loading || !canAct}>
          {loading ? t("refreshing") : t("refresh")}
        </Button>
      </div>

      <div className="analytics-consent-settings">
        <p className="analytics-consent-settings__state">
          <strong>{t("currentChoice")}</strong> <span>{currentLabel}</span>
        </p>
        {!consent.known && consent.checkFailed ? (
          <p className="settings-copy analytics-consent-settings__note" role="status">
            {t("unknownHint")}
          </p>
        ) : null}
        <div className="analytics-consent-actions analytics-consent-actions--inline">
          <button
            type="button"
            className="ui-btn ui-btn-primary analytics-consent-action"
            onClick={() => onDecide(false)}
            disabled={!canAct || saving !== null}
            aria-pressed={selected === "refused"}
          >
            {saving === "refused" ? t("saving") : t("deny")}
          </button>
          <button
            type="button"
            className="ui-btn ui-btn-primary analytics-consent-action"
            onClick={() => onDecide(true)}
            disabled={!canAct || saving !== null}
            aria-pressed={selected === "granted"}
          >
            {saving === "granted" ? t("saving") : t("allow")}
          </button>
        </div>
      </div>
    </div>
  );
}
