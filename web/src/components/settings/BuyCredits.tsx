"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  ApiRequestError,
  deliverHeldCreditsNow,
  getCreditTopUpState,
  startCreditCheckout,
  type CreditPack,
  type CreditPackId,
  type CreditPurchase,
  type CreditTopUpState,
} from "../../lib/api";
import {
  formatMoney,
  formatWholeMoney,
  resolveBillingCurrency,
  type BillingCurrency,
} from "../../lib/billingCurrency";
import { formatCents } from "../../lib/usage";
import { DeliveryConsentStep } from "../consent/DeliveryConsentStep";
import {
  INITIAL_DELIVERY_CONSENT,
  isDeliveryConsentComplete,
  type DeliveryConsentState,
} from "../consent/deliveryConsent";
import { Button } from "../ui/Button";
import { BillingCurrencyChoice, useBillingCurrencyPreference } from "./BillingCurrencyChoice";
import type { Translator } from "../../i18n/translator";
import { activeLocale } from "../../i18n/format";

type ToastFn = (toast: {
  type: "success" | "error" | "info" | "warning";
  title: string;
  message: string;
}) => void;

/** What the Buy credits block offers (#1422). */
export type BuyCreditsKind = "loading" | "error" | "unavailable" | "buy";

export function buyCreditsKind(state: CreditTopUpState | null, options: { error?: boolean } = {}): BuyCreditsKind {
  if (!state) return options.error ? "error" : "loading";
  return state.available ? "buy" : "unavailable";
}

/** The `?credits=` return from Stripe Checkout (and its Checkout Session id), read once. */
export function readCreditsReturn(
  search: string,
): { result: "success" | "cancel"; sessionId: string | null } | null {
  const params = new URLSearchParams(search);
  const value = params.get("credits");
  if (value !== "success" && value !== "cancel") return null;
  const sessionId = params.get("credits_session");
  return { result: value, sessionId: sessionId && /^cs_[A-Za-z0-9_]+$/.test(sessionId) ? sessionId : null };
}

/** The purchase a return from Checkout is waiting for, once the webhook has recorded it. */
export function findReturnedPurchase(
  state: CreditTopUpState | null,
  sessionId: string | null,
  returnedAt: number,
): CreditPurchase | null {
  if (!state) return null;
  if (sessionId) return state.purchases.find((purchase) => purchase.checkoutSessionId === sessionId) ?? null;
  // No session id: the newest purchase paid since shortly before the return.
  const latest = state.purchases[0];
  return latest && Date.parse(latest.paidAt) >= returnedAt - 10 * 60 * 1000 ? latest : null;
}

/** A pack's name in a currency, for example "€10 credit pack". */
export function creditPackLabel(pack: CreditPack, currency: BillingCurrency, t: Translator<"Billing">): string {
  return t("pack.name", { wholeMoney: formatWholeMoney(pack.prices[currency], currency) });
}

/** The pack the checkout starts on: the server's default ($10). */
export function defaultPackId(state: CreditTopUpState | null): CreditPackId | null {
  if (!state) return null;
  return state.packs.find((pack) => pack.isDefault)?.id ?? state.defaultPackId ?? state.packs[0]?.id ?? null;
}

function formatDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(activeLocale(), { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}

/** One purchase's status, in the buyer's words. */
export function describeCreditPurchase(purchase: CreditPurchase, t: Translator<"Billing">): string {
  // #2596: a card dispute comes first, whatever the purchase's own status.
  if (purchase.dispute?.status === "open") {
    return purchase.status === "held"
      ? t("purchase.disputed")
      : t("purchase.disputedPaused", { cents: formatCents(purchase.dispute.pausedCents) });
  }
  if (purchase.dispute?.status === "lost") {
    return t("purchase.bankRefunded", { cents: formatCents(purchase.dispute.pausedCents) });
  }
  if (purchase.status === "held") {
    const date = formatDate(purchase.heldUntil);
    return date ? t("purchase.heldUntil", { date }) : t("purchase.held14");
  }
  if (purchase.status === "refunded") return t("purchase.refunded");
  if (purchase.status === "needs_review") return t("purchase.review");
  if (purchase.refundedCreditsCents > 0) {
    return t("purchase.partRefunded", { cents: formatCents(purchase.refundedCreditsCents) });
  }
  return t("purchase.added");
}

export type BuyCreditsViewProps = {
  state: CreditTopUpState | null;
  kind: BuyCreditsKind;
  selectedPackId: CreditPackId | null;
  /** True once "Buy" is pressed: the delivery choice is shown before paying. */
  consentOpen: boolean;
  consent: DeliveryConsentState;
  busy?: boolean;
  /** The currency prices are shown and charged in (default USD). */
  currency?: BillingCurrency;
  onCurrencyChange?: (currency: BillingCurrency) => void;
  returnNotice?: string | null;
  /** The held purchase whose "Deliver now" confirmation is open. */
  releaseId?: string | null;
  releaseAcknowledged?: boolean;
  onSelectPack?: (id: CreditPackId) => void;
  onOpenConsent?: () => void;
  onConsentChange?: (next: DeliveryConsentState) => void;
  onBack?: () => void;
  onContinue?: () => void;
  onRetry?: () => void;
  onAskRelease?: (purchaseId: string) => void;
  onReleaseAcknowledge?: (value: boolean) => void;
  onReleaseConfirm?: () => void;
  onReleaseCancel?: () => void;
};

/**
 * Settings → Usage & Billing → Credits → Buy credits (#1422). Pure, so each
 * state renders with `renderToStaticMarkup`; {@link BuyCreditsSection} owns
 * the fetching and the redirect. The $10 pack is preselected (the accepted
 * default); the delivery choice is never preselected.
 */
export function BuyCreditsView({
  state,
  kind,
  selectedPackId,
  consentOpen,
  consent,
  busy = false,
  currency = "usd",
  onCurrencyChange,
  returnNotice,
  releaseId = null,
  releaseAcknowledged = false,
  onSelectPack,
  onOpenConsent,
  onConsentChange,
  onBack,
  onContinue,
  onRetry,
  onAskRelease,
  onReleaseAcknowledge,
  onReleaseConfirm,
  onReleaseCancel,
}: BuyCreditsViewProps) {
  const t = useTranslations("Billing");
  const tCommon = useTranslations("Common");
  const groupId = useId();
  const selected = state?.packs.find((pack) => pack.id === selectedPackId) ?? null;
  const consentComplete = isDeliveryConsentComplete(consent);
  const purchases = state?.purchases ?? [];
  const held = purchases.filter((purchase) => purchase.status === "held");

  return (
    <div className="buy-credits" aria-labelledby={`${groupId}-title`}>
      <h4 id={`${groupId}-title`} className="buy-credits-title">
        {t("buy.title")}
      </h4>

      {returnNotice ? (
        <p className="plan-billing-return" role="status">
          {returnNotice}
        </p>
      ) : null}

      {state?.available && state.testMode ? (
        <p className="plan-billing-test-mode">
          {t.rich("buy.testMode", { strong: (chunks) => <strong>{chunks}</strong> })}
        </p>
      ) : null}

      {kind === "loading" ? <p className="usage-muted-note">{t("buy.loading")}</p> : null}

      {kind === "error" ? (
        <div className="usage-error" role="alert">
          <p>{t("buy.loadFailed")}</p>
          <Button variant="ghost" onClick={onRetry}>
            {tCommon("retry")}
          </Button>
        </div>
      ) : null}

      {kind === "unavailable" ? (
        <p className="usage-muted-note">
          {t("buy.unavailable")}
        </p>
      ) : null}

      {kind === "buy" && state ? (
        <div className="buy-credits-offer">
          <BillingCurrencyChoice
            currency={currency}
            offered={state.currencies ?? ["usd"]}
            disabled={consentOpen || busy}
            onChange={onCurrencyChange}
          />
          <div className="buy-credits-packs" role="radiogroup" aria-label={t("pack.label")}>
            {state.packs.map((pack) => (
              <label key={pack.id} className="buy-credits-pack" data-selected={pack.id === selectedPackId}>
                <input
                  type="radio"
                  name={`${groupId}-pack`}
                  checked={pack.id === selectedPackId}
                  disabled={consentOpen || busy}
                  onChange={() => onSelectPack?.(pack.id)}
                />
                <span className="buy-credits-pack-price">{formatMoney(pack.prices[currency], currency)}</span>
                <span className="usage-muted-note">{t("pack.credits", { cents: formatCents(pack.creditsCents) })}</span>
              </label>
            ))}
          </div>
          <p className="usage-muted-note">
            {t("buy.noExpiry", { priceNote: t(`priceNote.${currency}`) })}
          </p>

          {!state.contactEmailConfirmed ? (
            <p className="plan-billing-email-gate">
              {t.rich("buy.needsEmail", { link: (chunks) => <a href="/settings?section=email">{chunks}</a> })}
            </p>
          ) : !consentOpen ? (
            <div className="plan-billing-actions">
              <Button onClick={onOpenConsent} disabled={!selected || busy}>
                {selected ? t("buy.buyAmount", { money: formatMoney(selected.prices[currency], currency) }) : t("buy.choose")}
              </Button>
            </div>
          ) : (
            <div className="buy-credits-consent">
              {selected ? (
                <p>
                  {t.rich("buy.chosen", { creditPackLabel: creditPackLabel(selected, currency, t), cents: formatCents(selected.creditsCents), strong: (chunks) => <strong>{chunks}</strong> })}
                </p>
              ) : null}
              <DeliveryConsentStep
                wording={state.consent}
                state={consent}
                onChange={(next) => onConsentChange?.(next)}
                disabled={busy}
              />
              <div className="plan-billing-actions">
                <Button onClick={onContinue} disabled={!consentComplete || !selected || busy}>
                  {busy ? t("checkout.opening") : t("checkout.continue")}
                </Button>
                <Button variant="ghost" onClick={onBack} disabled={busy}>
                  {t("checkout.back")}
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {held.length ? (
        <div className="buy-credits-held">
          <p>
            {t.rich("held.title", { cents: formatCents(state?.heldCents ?? 0), strong: (chunks) => <strong>{chunks}</strong> })}
          </p>
          <ul className="buy-credits-list">
            {held.map((purchase) => (
              <li key={purchase.id}>
                <span>
                  {purchase.label}: {describeCreditPurchase(purchase, t)}
                </span>
                {releaseId === purchase.id && state ? (
                  <div className="buy-credits-release">
                    <label className="plan-billing-consent-check">
                      <input
                        type="checkbox"
                        checked={releaseAcknowledged}
                        onChange={(event) => onReleaseAcknowledge?.(event.target.checked)}
                      />
                      <span>{state.consent.deliverNow.acknowledgement}</span>
                    </label>
                    <div className="plan-billing-actions">
                      <Button onClick={onReleaseConfirm} disabled={!releaseAcknowledged || busy}>
                        {busy ? t("held.adding") : t("held.addNow")}
                      </Button>
                      <Button variant="ghost" onClick={onReleaseCancel} disabled={busy}>
                        {tCommon("cancel")}
                      </Button>
                    </div>
                    {!releaseAcknowledged ? (
                      <p className="usage-muted-note">{t("checkout.tick")}</p>
                    ) : null}
                  </div>
                ) : (
                  <Button
                    variant="ghost"
                    onClick={() => onAskRelease?.(purchase.id)}
                    disabled={busy || Boolean(releaseId) || purchase.dispute?.status === "open"}
                  >
                    {t("held.deliver")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {purchases.length ? (
        <div className="usage-history-scroll">
          <table className="usage-history-table">
            <caption className="usage-muted-note">{t("recent.title")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("column.date")}</th>
                <th scope="col">{t("column.pack")}</th>
                <th scope="col">{t("column.status")}</th>
                <th scope="col">{t("column.receipt")}</th>
              </tr>
            </thead>
            <tbody>
              {purchases.map((purchase) => (
                <tr key={purchase.id}>
                  <td>{formatDate(purchase.paidAt) ?? "—"}</td>
                  <td>{purchase.label}</td>
                  <td>{describeCreditPurchase(purchase, t)}</td>
                  <td>
                    <code>{purchase.receiptRef ?? "—"}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
  success: "return.payment",
  cancel: "return.canceled",
} as const;

/** How often, and how many times, the state is re-read after a successful checkout. */
const CONFIRM_POLL_MS = 3000;
const CONFIRM_POLL_TRIES = 5;

/**
 * Container for {@link BuyCreditsView}: reads `GET /billing/credits` (again
 * whenever `refreshKey` changes, #2494), handles the `?credits=success|cancel` return (refreshing the balance until the
 * webhook lands), records the delivery choice and redirects to Stripe Checkout,
 * and releases a held purchase on request.
 */
export function BuyCreditsSection({
  token,
  addToast,
  onCreditsChanged,
  refreshKey = 0,
  currencyPreference,
  onCurrencyChange,
}: {
  token: string | null | undefined;
  addToast: ToastFn;
  onCreditsChanged?: () => void;
  /** Bumped by the page's Refresh to re-read the packs and purchases. */
  refreshKey?: number;
  /** The shared currency choice (null = automatic). Kept here when the page does not pass it. */
  currencyPreference?: BillingCurrency | null;
  onCurrencyChange?: (currency: BillingCurrency) => void;
}) {
  const t = useTranslations("Billing");
  const [ownPreference, setOwnPreference] = useBillingCurrencyPreference();
  const preference = currencyPreference !== undefined ? currencyPreference : ownPreference;
  const changeCurrency = onCurrencyChange ?? setOwnPreference;
  const [state, setState] = useState<CreditTopUpState | null>(null);
  const [error, setError] = useState(false);
  const [selectedPackId, setSelectedPackId] = useState<CreditPackId | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [consent, setConsent] = useState<DeliveryConsentState>(INITIAL_DELIVERY_CONSENT);
  const [busy, setBusy] = useState(false);
  const [returnNotice, setReturnNotice] = useState<string | null>(null);
  const [releaseId, setReleaseId] = useState<string | null>(null);
  const [releaseAcknowledged, setReleaseAcknowledged] = useState(false);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    if (!token) return null;
    try {
      const next = await getCreditTopUpState(token);
      setState(next);
      setError(false);
      setSelectedPackId((current) => current ?? defaultPackId(next));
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
    const returned = readCreditsReturn(window.location.search);
    if (!returned) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("credits");
    url.searchParams.delete("credits_session");
    window.history.replaceState(null, "", url.toString());
    setReturnNotice(t(RETURN_NOTICES[returned.result]));
    if (returned.result === "cancel") return;
    const returnedAt = Date.now();
    let tries = 0;
    const poll = async () => {
      tries += 1;
      const next = await load();
      onCreditsChanged?.();
      const latest = findReturnedPurchase(next, returned.sessionId, returnedAt);
      if (latest) {
        setReturnNotice(
          latest.status === "held"
            ? t("return.held", { isDate: (formatDate(latest.heldUntil)) ? "yes" : "no", date: formatDate(latest.heldUntil) ?? "" })
            : latest.status === "needs_review"
              ? t("return.review")
              : t("return.done"),
        );
        return;
      }
      if (tries < CONFIRM_POLL_TRIES) {
        pollRef.current = setTimeout(poll, CONFIRM_POLL_MS);
      } else {
        setReturnNotice(t("return.notYet"));
      }
    };
    void poll();
    return () => {
      if (pollRef.current) clearTimeout(pollRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read the return once per token.
  }, [token, t]);

  const currency = resolveBillingCurrency(state?.currencies ?? ["usd"], preference);

  const handleContinue = async () => {
    if (!token || !state || !selectedPackId || !isDeliveryConsentComplete(consent) || busy || !consent.choice) return;
    setBusy(true);
    try {
      const { url } = await startCreditCheckout(token, {
        packId: selectedPackId,
        currency,
        consent: {
          choice: consent.choice,
          acknowledgedWaiver: consent.choice === "deliver_now" && consent.acknowledged,
          textVersion: state.consent.version,
        },
      });
      window.location.assign(url);
    } catch (err) {
      setBusy(false);
      const code = errorCode(err);
      const message =
        code === "contact_email_required"
          ? t("error.email")
          : code === "consent_text_outdated"
            ? t("error.terms")
            : code === "billing_unavailable"
              ? t("error.unavailable")
              : code === "currency_unavailable"
                ? t("error.currency")
                : t("error.checkout");
      addToast({ type: "error", title: t("checkout.notStarted"), message });
      setConsent(INITIAL_DELIVERY_CONSENT);
      void load();
    }
  };

  const handleRelease = async () => {
    if (!token || !state || !releaseId || !releaseAcknowledged || busy) return;
    setBusy(true);
    try {
      const next = await deliverHeldCreditsNow(token, releaseId, {
        acknowledgedWaiver: true,
        textVersion: state.consent.version,
      });
      setState(next);
      setReleaseId(null);
      setReleaseAcknowledged(false);
      onCreditsChanged?.();
      addToast({ type: "success", title: t("held.added.title"), message: t("held.added.message") });
    } catch (err) {
      const code = errorCode(err);
      addToast({
        type: "error",
        title: t("held.failed.title"),
        message:
          code === "consent_text_outdated"
            ? t("held.failed.terms")
            : code === "credit_purchase_not_held"
              ? t("held.failed.notHeld")
              : code === "credit_purchase_disputed"
                ? t("held.failed.disputed")
              : t("held.failed.message"),
      });
      setReleaseAcknowledged(false);
      void load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <BuyCreditsView
      state={state}
      kind={buyCreditsKind(state, { error })}
      selectedPackId={selectedPackId}
      consentOpen={consentOpen}
      consent={consent}
      busy={busy}
      currency={currency}
      onCurrencyChange={changeCurrency}
      returnNotice={returnNotice}
      releaseId={releaseId}
      releaseAcknowledged={releaseAcknowledged}
      onSelectPack={setSelectedPackId}
      onOpenConsent={() => {
        setConsentOpen(true);
        setConsent(INITIAL_DELIVERY_CONSENT);
      }}
      onConsentChange={setConsent}
      onBack={() => {
        setConsentOpen(false);
        setConsent(INITIAL_DELIVERY_CONSENT);
      }}
      onContinue={handleContinue}
      onRetry={() => void load()}
      onAskRelease={(id) => {
        setReleaseId(id);
        setReleaseAcknowledged(false);
      }}
      onReleaseAcknowledge={setReleaseAcknowledged}
      onReleaseConfirm={handleRelease}
      onReleaseCancel={() => {
        setReleaseId(null);
        setReleaseAcknowledged(false);
      }}
    />
  );
}
