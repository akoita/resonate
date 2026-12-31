"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  ApiRequestError,
  getBillingState,
  openBillingPortal,
  startSubscriptionCheckout,
  type BillingInterval,
  type BillingState,
} from "../../lib/api";
import {
  formatMoney,
  resolveBillingCurrency,
  taxLabel,
  type BillingCurrency,
} from "../../lib/billingCurrency";
import { Button } from "../ui/Button";
import { BillingCurrencyChoice, useBillingCurrencyPreference } from "./BillingCurrencyChoice";
import type { Translator } from "../../i18n/translator";
import { activeLocale } from "../../i18n/format";

type ToastFn = (toast: {
  type: "success" | "error" | "info" | "warning";
  title: string;
  message: string;
}) => void;

/** What the Plan section offers, from the subscription state (#2407). */
export type PlanBillingKind =
  | "loading"
  | "error"
  | "unavailable"
  | "granted"
  | "subscribe"
  | "active"
  | "ending"
  | "past_due"
  | "unpaid";

/** The USD prices (cents) shown when the server does not serve a price table. */
export const DEFAULT_ARTIST_PRO_PRICES: BillingState["prices"] = {
  month: { usd: 1499, eur: 1499 },
  year: { usd: 14990, eur: 14990 },
};

/** "Artist Pro — €14.99/month or €149.90/year", in the currency the person will be charged in (#2496). */
export function artistProPriceHeadline(prices: BillingState["prices"], currency: BillingCurrency, t: Translator<"Billing">): string {
  return t("plan.headline", { money: formatMoney(prices.month[currency], currency), money2: formatMoney(prices.year[currency], currency) });
}

/** The price of one interval with its tax wording: "€14.99/month, VAT included". */
export function artistProIntervalPrice(
  prices: BillingState["prices"],
  interval: BillingInterval,
  currency: BillingCurrency,
  t: Translator<"Billing">,
): string {
  return t("plan.intervalPrice", { interval, money: formatMoney(prices[interval][currency], currency), tax: t(`tax.${currency}`) });
}

/**
 * The server's automatic-renewal sentence with the chosen price filled in
 * (#2597): "Artist Pro renews automatically every month at $14.99/month, plus
 * any applicable tax, until you cancel." Null when the server sends none.
 */
export function artistProRenewalTerms(
  template: string | undefined,
  prices: BillingState["prices"],
  interval: BillingInterval,
  currency: BillingCurrency,
): string | null {
  if (!template) return null;
  const price = `${formatMoney(prices[interval][currency], currency)} (${taxLabel(currency)})`;
  return template.replaceAll("{interval}", interval).replaceAll("{price}", price);
}

const INTERVAL_LABEL = { month: "plan.month", year: "plan.year" } as const satisfies Record<BillingInterval, string>;

export function formatBillingDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(activeLocale(), { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}

export function planBillingKind(
  billing: BillingState | null,
  options: { error?: boolean; now?: number } = {},
): PlanBillingKind {
  if (!billing) return options.error ? "error" : "loading";
  const now = options.now ?? Date.now();
  const sub = billing.subscription;
  if (sub) {
    if (sub.status === "past_due") return "past_due";
    if (sub.status === "unpaid") return "unpaid";
    if (sub.status === "active" || sub.status === "trialing") return sub.cancelAtPeriodEnd ? "ending" : "active";
    const end = sub.currentPeriodEnd ? Date.parse(sub.currentPeriodEnd) : NaN;
    if (sub.status === "canceled" && sub.cancelAtPeriodEnd && end > now) return "ending";
  }
  if (billing.plan.plan === "pro" && (billing.plan.source === "operator_grant" || billing.plan.source === "promo")) {
    return "granted";
  }
  if (!billing.available) return "unavailable";
  return "subscribe";
}

/** The `?billing=` return from Stripe Checkout or the Portal, read once. */
export function readBillingReturn(search: string): "success" | "cancel" | "portal" | null {
  const value = new URLSearchParams(search).get("billing");
  return value === "success" || value === "cancel" || value === "portal" ? value : null;
}

export type PlanBillingViewProps = {
  billing: BillingState | null;
  kind: PlanBillingKind;
  /** The interval whose consent step is open, or null before a choice. */
  chosenInterval: BillingInterval | null;
  acknowledged: boolean;
  busy?: boolean;
  /** The currency prices are shown and charged in (default USD). */
  currency?: BillingCurrency;
  onCurrencyChange?: (currency: BillingCurrency) => void;
  /** A one-line status after returning from Stripe. */
  returnNotice?: string | null;
  onChoose?: (interval: BillingInterval) => void;
  onAcknowledge?: (value: boolean) => void;
  onBack?: () => void;
  onContinue?: () => void;
  onManage?: () => void;
  onRetry?: () => void;
};

/**
 * The subscription part of Settings → Usage & Billing → Plan (#2407). Pure, so
 * each state renders with `renderToStaticMarkup`; {@link PlanBillingSection}
 * owns the fetching and the redirects.
 */
export function PlanBillingView({
  billing,
  kind,
  chosenInterval,
  acknowledged,
  busy = false,
  currency = "usd",
  onCurrencyChange,
  returnNotice,
  onChoose,
  onAcknowledge,
  onBack,
  onContinue,
  onManage,
  onRetry,
}: PlanBillingViewProps) {
  const t = useTranslations("Billing");
  const tCommon = useTranslations("Common");
  const sub = billing?.subscription ?? null;
  const canManage = Boolean(billing?.available && billing.hasBillingAccount);
  const periodEnd = formatBillingDate(sub?.currentPeriodEnd);
  const prices = billing?.prices ?? DEFAULT_ARTIST_PRO_PRICES;
  const renewalTerms =
    billing && chosenInterval ? artistProRenewalTerms(billing.consent.renewal, prices, chosenInterval, currency) : null;
  const manageButton = canManage ? (
    <Button variant="ghost" onClick={onManage} disabled={busy}>
      {busy ? t("plan.opening") : kind === "past_due" || kind === "unpaid" ? t("plan.updateCard") : t("plan.manage")}
    </Button>
  ) : null;

  return (
    <div className="plan-billing">
      {returnNotice ? (
        <p className="plan-billing-return" role="status">
          {returnNotice}
        </p>
      ) : null}

      {billing?.available && billing.testMode && kind !== "granted" ? (
        <p className="plan-billing-test-mode">
          {t.rich("plan.testMode", { strong: (chunks) => <strong>{chunks}</strong> })}
        </p>
      ) : null}

      {sub?.disputeHoldUntil ? (
        <div className="plan-billing-alert" role="alert">
          <p>
            {t.rich("plan.disputed", { isBillingDate: (formatBillingDate(sub.disputeHoldUntil)) ? "yes" : "no", billingDate: formatBillingDate(sub.disputeHoldUntil) ?? "", strong: (chunks) => <strong>{chunks}</strong> })}
          </p>
        </div>
      ) : null}

      {kind === "loading" ? <p className="usage-muted-note">{t("plan.loading")}</p> : null}

      {kind === "error" ? (
        <div className="usage-error" role="alert">
          <p>{t("plan.loadFailed")}</p>
          <Button variant="ghost" onClick={onRetry}>
            {tCommon("retry")}
          </Button>
        </div>
      ) : null}

      {kind === "unavailable" ? (
        <p className="usage-muted-note">
          {t("plan.unavailable", { artistProPriceHeadline: artistProPriceHeadline(prices, "usd", t) })}
        </p>
      ) : null}

      {kind === "active" && sub ? (
        <div className="plan-billing-status">
          <p>
            {t.rich("plan.active", { strong: (chunks) => <strong>{chunks}</strong>, interval: t(INTERVAL_LABEL[sub.interval]), hasDate: periodEnd ? "yes" : "no", date: periodEnd ?? "" })}
          </p>
          {manageButton}
        </div>
      ) : null}

      {kind === "ending" && sub ? (
        <div className="plan-billing-status">
          <p>
            {t.rich("plan.canceled", { strong: (chunks) => <strong>{chunks}</strong>, interval: t(INTERVAL_LABEL[sub.interval]), hasDate: periodEnd ? "yes" : "no", date: periodEnd ?? "" })}
          </p>
          {manageButton}
        </div>
      ) : null}

      {kind === "past_due" && sub ? (
        <div className="plan-billing-alert" role="alert">
          <p>
            <strong>{t("plan.paymentFailed")}</strong>{" "}
            {formatBillingDate(sub.graceEndsAt)
              ? t("plan.graceUntil", { billingDate: formatBillingDate(sub.graceEndsAt) ?? "" })
              : t("plan.grace7")}
          </p>
          {manageButton}
        </div>
      ) : null}

      {kind === "unpaid" ? (
        <div className="plan-billing-alert" role="alert">
          <p>
            {t.rich("plan.ended", { strong: (chunks) => <strong>{chunks}</strong> })}
          </p>
          {manageButton}
        </div>
      ) : null}

      {kind === "subscribe" && billing ? (
        <div className="plan-billing-offer">
          <p className="plan-billing-headline">
            <strong>{artistProPriceHeadline(prices, currency, t)}</strong>
          </p>
          <p className="usage-muted-note">
            {t("plan.lead", { priceNote: t(`priceNote.${currency}`) })}
          </p>

          <BillingCurrencyChoice
            currency={currency}
            offered={billing.currencies ?? ["usd"]}
            disabled={busy || chosenInterval !== null}
            onChange={onCurrencyChange}
          />

          {!billing.contactEmailConfirmed ? (
            <p className="plan-billing-email-gate">
              {t.rich("plan.needsEmail", { link: (chunks) => <a href="/settings?section=email">{chunks}</a> })}
            </p>
          ) : chosenInterval === null ? (
            <div className="plan-billing-actions">
              <Button onClick={() => onChoose?.("month")}>{t("plan.monthly")}</Button>
              <Button variant="ghost" onClick={() => onChoose?.("year")}>
                {t("plan.yearly")}
              </Button>
            </div>
          ) : (
            <fieldset className="plan-billing-consent">
              <legend>{billing.consent.heading}</legend>
              <p>
                {t.rich("plan.chosen", { INTERVAL_LABEL: t(INTERVAL_LABEL[chosenInterval]), artistProIntervalPrice: artistProIntervalPrice(prices, chosenInterval, currency, t), strong: (chunks) => <strong>{chunks}</strong> })}
              </p>
              <p>{billing.consent.intro}</p>
              {renewalTerms ? (
                <p className="plan-billing-renewal">
                  <strong>{renewalTerms}</strong>
                </p>
              ) : null}
              <label className="plan-billing-consent-check">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(event) => onAcknowledge?.(event.target.checked)}
                />
                <span>{billing.consent.acknowledgement}</span>
              </label>
              <p className="usage-muted-note">{billing.consent.cancellation}</p>
              <p className="usage-muted-note">{billing.consent.confirmation}</p>
              {billing.consent.reviewStatus === "for_legal_review_before_production" ? (
                <p className="usage-muted-note">{t("plan.draft")}</p>
              ) : null}
              <div className="plan-billing-actions">
                <Button onClick={onContinue} disabled={!acknowledged || busy}>
                  {busy ? t("checkout.opening") : t("checkout.continue")}
                </Button>
                <Button variant="ghost" onClick={onBack} disabled={busy}>
                  {t("checkout.back")}
                </Button>
              </div>
              {!acknowledged ? (
                <p className="usage-muted-note">{t("checkout.tick")}</p>
              ) : null}
            </fieldset>
          )}
        </div>
      ) : null}
    </div>
  );
}

function errorCode(error: unknown): string | null {
  if (!(error instanceof ApiRequestError)) return null;
  const details = error.details as { code?: unknown } | undefined;
  return typeof details?.code === "string" ? details.code : null;
}

const RETURN_NOTICES = {
  success: "return.subscription",
  cancel: "return.canceled",
  portal: null,
} as const;

/** How often, and how many times, the state is re-read after a successful checkout. */
const CONFIRM_POLL_MS = 3000;
const CONFIRM_POLL_TRIES = 5;

/**
 * Container for {@link PlanBillingView}: reads `GET /billing/subscription`
 * (again whenever `refreshKey` changes, #2494), handles the
 * `?billing=success|cancel|portal` return (refreshing until the webhook lands),
 * and redirects to Stripe Checkout or the Customer Portal.
 */
export function PlanBillingSection({
  token,
  addToast,
  onPlanChanged,
  refreshKey = 0,
  currencyPreference,
  onCurrencyChange,
}: {
  token: string | null | undefined;
  addToast: ToastFn;
  onPlanChanged?: () => void;
  /** Bumped by the page's Refresh to re-read the subscription. */
  refreshKey?: number;
  /** The shared currency choice (null = automatic). Kept here when the page does not pass it. */
  currencyPreference?: BillingCurrency | null;
  onCurrencyChange?: (currency: BillingCurrency) => void;
}) {
  const t = useTranslations("Billing");
  const [ownPreference, setOwnPreference] = useBillingCurrencyPreference();
  const preference = currencyPreference !== undefined ? currencyPreference : ownPreference;
  const changeCurrency = onCurrencyChange ?? setOwnPreference;
  const [billing, setBilling] = useState<BillingState | null>(null);
  const [error, setError] = useState(false);
  const [chosenInterval, setChosenInterval] = useState<BillingInterval | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [returnNotice, setReturnNotice] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    if (!token) return null;
    try {
      const next = await getBillingState(token);
      setBilling(next);
      setError(false);
      return next;
    } catch {
      setError(true);
      return null;
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  // The return from Stripe: show the outcome once, then drop the parameter.
  useEffect(() => {
    if (!token || typeof window === "undefined") return;
    const result = readBillingReturn(window.location.search);
    if (!result) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("billing");
    window.history.replaceState(null, "", url.toString());
    const notice = RETURN_NOTICES[result];
    setReturnNotice(notice ? t(notice) : null);
    if (result === "cancel") return;
    let tries = 0;
    const poll = async () => {
      tries += 1;
      const next = await load();
      onPlanChanged?.();
      const settled = next?.subscription && next.subscription.status !== "incomplete";
      if (result === "success" && settled) {
        setReturnNotice(t("return.subscribed"));
        return;
      }
      if (result === "success" && tries < CONFIRM_POLL_TRIES) {
        pollRef.current = setTimeout(poll, CONFIRM_POLL_MS);
      } else if (result === "success") {
        setReturnNotice(t("return.subscriptionNotYet"));
      }
    };
    void poll();
    return () => {
      if (pollRef.current) clearTimeout(pollRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read the return once per token.
  }, [token, t]);

  const currency = resolveBillingCurrency(billing?.currencies ?? ["usd"], preference);

  const handleContinue = async () => {
    if (!token || !billing || !chosenInterval || !acknowledged || busy) return;
    setBusy(true);
    try {
      const { url } = await startSubscriptionCheckout(token, {
        interval: chosenInterval,
        acknowledgedImmediateStart: true,
        textVersion: billing.consent.version,
        currency,
      });
      window.location.assign(url);
    } catch (err) {
      setBusy(false);
      const code = errorCode(err);
      const message =
        code === "contact_email_required"
          ? t("error.email")
          : code === "consent_text_outdated"
            ? t("error.planTerms")
            : code === "already_subscribed"
              ? t("error.alreadyPro")
              : code === "billing_unavailable"
                ? t("error.noPlans")
                : code === "currency_unavailable"
                  ? t("error.currency")
                  : t("error.checkout");
      addToast({ type: "error", title: t("checkout.notStarted"), message });
      setAcknowledged(false);
      void load();
    }
  };

  const handleManage = async () => {
    if (!token || busy) return;
    setBusy(true);
    try {
      const { url } = await openBillingPortal(token);
      window.location.assign(url);
    } catch {
      setBusy(false);
      addToast({ type: "error", title: t("plan.manageFailed.title"), message: t("plan.manageFailed.message") });
    }
  };

  return (
    <PlanBillingView
      billing={billing}
      kind={planBillingKind(billing, { error })}
      chosenInterval={chosenInterval}
      acknowledged={acknowledged}
      busy={busy}
      currency={currency}
      onCurrencyChange={changeCurrency}
      returnNotice={returnNotice}
      onChoose={(interval) => {
        setChosenInterval(interval);
        setAcknowledged(false);
      }}
      onAcknowledge={setAcknowledged}
      onBack={() => {
        setChosenInterval(null);
        setAcknowledged(false);
      }}
      onContinue={handleContinue}
      onManage={handleManage}
      onRetry={() => void load()}
    />
  );
}
