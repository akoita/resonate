"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  getUsageSummary,
  requestGenerationCredits,
  type GenerationAllowance,
  type GenerationCreditTransaction,
  type UsageSummary,
} from "../../lib/api";
import { CreditBalanceMeter } from "../credits/CreditBalanceMeter";
import { UsageLimitMeter } from "../credits/UsageLimitMeter";
import { formatCents } from "../../lib/usage";
import { Button } from "../ui/Button";
import { BuyCreditsSection } from "./BuyCredits";
import { useBillingCurrencyPreference } from "./BillingCurrencyChoice";
import { PlanBillingSection } from "./PlanBilling";
import { WithdrawContractSection } from "./WithdrawContract";
import type { Translator } from "../../i18n/translator";
import { useKnownText } from "../../i18n/CatalogProvider";
import { activeLocale } from "../../i18n/format";

type ToastFn = (toast: {
  type: "success" | "error" | "info" | "warning";
  title: string;
  message: string;
}) => void;

type Props = {
  token: string | null | undefined;
  addToast: ToastFn;
};

type CreditRequestState = "idle" | "sending" | "sent";

/**
 * Format a ledger amount in cents, signed by transaction type (#1422). Debits
 * (spend) and reversals (credits taken back after a refund of a bought pack)
 * render negative; everything else (grant/top-up/refund) renders positive so
 * the sign matches the running balance.
 */
export function formatLedgerAmount(type: string, amountCents: number): string {
  const magnitude = Math.abs(amountCents);
  const isDebit = /debit|spend|charge|consume|reversal/i.test(type);
  const sign = isDebit ? "−" : "+";
  return `${sign}${magnitude}¢`;
}

function formatTxnDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(activeLocale(), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * How the plan reads (#2406, #2407): Free, Pro from an Artist Pro subscription,
 * or Pro (granted) from an operator or promo grant, with its end date. Pro
 * tools are still free for everyone, and the copy says so.
 */
export function describePlan(plan: UsageSummary["plan"], t: Translator<"Billing">): { label: string; note: string } {
  if (plan.tier !== "pro") return { label: t("tier.free"), note: t("tier.freeNote") };
  const granted = plan.source === "operator_grant" || plan.source === "promo";
  const end = plan.validUntil ? new Date(plan.validUntil) : null;
  const date =
    end && !Number.isNaN(end.getTime())
      ? end.toLocaleDateString(activeLocale(), { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })
      : null;
  if (plan.source === "stripe_subscription") {
    return {
      label: t("tier.pro"),
      note: t("tier.proNote", { isDate: (date) ? "yes" : "no", date: date ?? "" }),
    };
  }
  return {
    label: granted ? t("tier.granted") : t("tier.pro"),
    note: t("tier.grantedNote", { isDate: (date) ? "yes" : "no", date: date ?? "" }),
  };
}

function formatUtcDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(activeLocale(), { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}

export type AllowanceCopy = {
  /** "$2.40 of $3.00 Pro allowance left · resets Nov 19, 2026" */
  headline: string;
  /** 0-100: how much of this month's allowance is left. */
  percentLeft: number;
  /** What lapsed last month, when anything did. */
  note: string | null;
};

/**
 * How the Artist Pro monthly allowance reads next to the credit balance
 * (#2408), or null when the person has none. With no live month but a paid
 * subscription, it says when the next allowance arrives.
 */
export function describeAllowance(
  allowance: GenerationAllowance | null | undefined,
  monthlyAllowanceCents: number | null | undefined, t: Translator<"Billing">,
): AllowanceCopy | null {
  const lapsed =
    allowance && allowance.previousExpiredCents > 0 && formatUtcDate(allowance.previousEndedAt)
      ? t("allowance.lapsed", { cents: formatCents(allowance.previousExpiredCents), utcDate: formatUtcDate(allowance.previousEndedAt) ?? "" })
      : null;
  if (allowance && allowance.grantedCents > 0 && allowance.expiresAt) {
    const resets = formatUtcDate(allowance.expiresAt);
    const remaining = Math.max(0, allowance.remainingCents);
    return {
      headline: t("allowance.left", { cents: formatCents(remaining), cents2: formatCents(allowance.grantedCents), isResets: (resets) ? "yes" : "no", resets: resets ?? "" }),
      percentLeft: Math.max(0, Math.min(100, Math.round((remaining / allowance.grantedCents) * 100))),
      note: lapsed,
    };
  }
  if (typeof monthlyAllowanceCents === "number" && monthlyAllowanceCents > 0) {
    return {
      headline: t("allowance.monthly", { cents: formatCents(monthlyAllowanceCents) }),
      percentLeft: 0,
      note: lapsed,
    };
  }
  return null;
}

/** "Lyria generation · 10¢ from Pro allowance" for a ledger row the allowance paid (part of). */

function humanizeType(type: string): string {
  return type.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Ledger reasons with a plain-language label (#1422); others show as written. */
const LEDGER_REASON_LABELS: Record<string, Parameters<Translator<"Billing">>[0]> = {
  top_up: "ledger.topUp",
  top_up_refund: "ledger.topUpRefund",
};

/** A ledger row's reason in plain words (#1422), noting any part paid from the Pro allowance (#2408). */
export function describeLedgerReason(txn: Pick<GenerationCreditTransaction, "reason" | "allowanceCents">, t: Translator<"Billing">): string {
  const known = LEDGER_REASON_LABELS[txn.reason];
  const label = known ? t(known) : txn.reason || "—";
  const allowanceCents = txn.allowanceCents ?? 0;
  return allowanceCents > 0 ? t("ledger.fromAllowance", { label, allowanceCents }) : label;
}

/**
 * Pure presentational view for the Usage & Billing panel (#1422). Kept separate
 * from the fetching container so it can be rendered with an injected summary in
 * tests (`renderToStaticMarkup`). Renders visually distinct sections: plan,
 * credits (monetary balance), usage limits (rate quotas), spend by action, and
 * usage history. Purchases: the Artist Pro subscription in the Plan section
 * (#2407) and credit packs in the Credits section (#1422), both in Stripe test
 * mode.
 */
export function UsageBillingView({
  summary,
  onRequestCredits,
  requesting = false,
  now,
  planExtra,
  creditsExtra,
}: {
  summary: UsageSummary;
  onRequestCredits?: () => void;
  requesting?: boolean;
  now?: number;
  /** The subscription controls under the plan chip (#2407). */
  planExtra?: ReactNode;
  /** The Buy credits controls under the balance (#1422). */
  creditsExtra?: ReactNode;
}) {
  const say = useKnownText();
  const t = useTranslations("Billing");
  const { credits, limits, breakdown, plan } = summary;
  const transactions = credits.recentTransactions ?? [];
  const planCopy = describePlan(plan, t);
  const allowanceCopy = describeAllowance(credits.allowance, plan.monthlyAllowanceCents, t);

  return (
    <div className="usage-billing">
      {/* Plan --------------------------------------------------------------- */}
      <section className="usage-billing-block" aria-labelledby="usage-plan-heading">
        <div className="usage-billing-block-head">
          <h3 id="usage-plan-heading" className="settings-section-title">
            {t("usage.plan")}
          </h3>
        </div>
        <div className="usage-plan-row">
          <span className="usage-plan-chip" data-tier={plan.tier}>
            {planCopy.label}
          </span>
          <span className="usage-muted-note">{planCopy.note}</span>
        </div>
        {planExtra}
      </section>

      {/* Credits (money) ---------------------------------------------------- */}
      <section className="usage-billing-block" aria-labelledby="usage-credits-heading">
        <div className="usage-billing-block-head">
          <h3 id="usage-credits-heading" className="settings-section-title">
            {t("usage.credits")}
          </h3>
          <p className="settings-copy">
            {t("usage.creditsLead")}
          </p>
        </div>
        <CreditBalanceMeter
          variant="panel"
          balance={credits}
          onRequestCredits={onRequestCredits}
          requesting={requesting}
        />
        {allowanceCopy ? (
          <div className="usage-allowance usage-limit-row" data-testid="usage-allowance">
            <div className="usage-limit-head">
              <span className="usage-limit-label">{allowanceCopy.headline}</span>
            </div>
            <div
              className="usage-limit-bar"
              role="progressbar"
              aria-label={t("allowance.label")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={allowanceCopy.percentLeft}
            >
              <div className="usage-limit-bar-fill" style={{ width: `${allowanceCopy.percentLeft}%` }} />
            </div>
            <span className="usage-limit-reset">
              {t("allowance.hint", { isNote: (allowanceCopy.note) ? "yes" : "no", note: allowanceCopy.note ?? "" })}
            </span>
          </div>
        ) : null}
        {creditsExtra}
        <div className="usage-grant-info">
          <strong>{t("how.title")}</strong>
          <ul>
            <li>
              {t("how.welcome")}
            </li>
            <li>
              {t.rich("how.request", { em: (chunks) => <em>{chunks}</em> })}
            </li>
            <li>
              {t("how.pro")}
            </li>
            <li>{t("how.failed")}</li>
            <li>
              {t("how.packs")}
            </li>
          </ul>
        </div>
      </section>

      {/* Usage limits (rate quotas) ---------------------------------------- */}
      <section className="usage-billing-block" aria-labelledby="usage-limits-heading">
        <div className="usage-billing-block-head">
          <h3 id="usage-limits-heading" className="settings-section-title">
            {t("limits.title")}
          </h3>
          <p className="settings-copy">
            {t("limits.lead")}
          </p>
        </div>
        {limits.length ? (
          <ul className="usage-limit-list">
            {limits.map((limit) => (
              <li key={limit.kind}>
                <UsageLimitMeter limit={limit} now={now} />
              </li>
            ))}
          </ul>
        ) : (
          <div className="usage-empty">{t("limits.none")}</div>
        )}
      </section>

      {/* Spend by action (credits, per metered kind) ----------------------- */}
      <section className="usage-billing-block" aria-labelledby="usage-breakdown-heading">
        <div className="usage-billing-block-head">
          <h3 id="usage-breakdown-heading" className="settings-section-title">
            {t("spend.title")}
          </h3>
          <p className="settings-copy">
            {t("spend.lead", { periodDays: breakdown.periodDays })}
          </p>
        </div>
        {breakdown.items.some((item) => item.charges > 0) ? (
          <div className="usage-history-scroll">
            <table className="usage-history-table">
              <thead>
                <tr>
                  <th scope="col">{t("spend.action")}</th>
                  <th scope="col" className="usage-num">
                    {t("spend.price")}
                  </th>
                  <th scope="col" className="usage-num">
                    {t("spend.runs")}
                  </th>
                  <th scope="col" className="usage-num">
                    {t("spend.spent")}
                  </th>
                  <th scope="col" className="usage-num">
                    {t("spend.refunded")}
                  </th>
                  <th scope="col" className="usage-num">
                    {t("spend.net")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {breakdown.items.map((item) => (
                  <tr key={`${item.kind}:${item.lineId}`}>
                    <td>{say(item.label)}</td>
                    <td className="usage-num">
                      {formatCents(item.unitCostCents)} / {item.unitSeconds}s
                    </td>
                    <td className="usage-num">{item.charges}</td>
                    <td className="usage-num">{formatCents(item.spentCents)}</td>
                    <td className="usage-num">{formatCents(item.refundedCents)}</td>
                    <td className="usage-num">{formatCents(item.netCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="usage-empty">
            {t("spend.none", { periodDays: breakdown.periodDays, map: breakdown.items
              .map((item) => t("spend.unitPrice", { label: say(item.label), price: formatCents(item.unitCostCents), seconds: item.unitSeconds }))
              .join(" · ") })}
          </div>
        )}
      </section>

      {/* Usage history ------------------------------------------------------ */}
      <section className="usage-billing-block" aria-labelledby="usage-history-heading">
        <div className="usage-billing-block-head">
          <h3 id="usage-history-heading" className="settings-section-title">
            {t("history.title")}
          </h3>
          <p className="settings-copy">{t("history.lead")}</p>
        </div>
        {transactions.length ? (
          <div className="usage-history-scroll">
            <table className="usage-history-table">
              <thead>
                <tr>
                  <th scope="col">{t("column.date")}</th>
                  <th scope="col">{t("column.type")}</th>
                  <th scope="col">{t("column.reason")}</th>
                  <th scope="col" className="usage-num">
                    {t("column.amount")}
                  </th>
                  <th scope="col" className="usage-num">
                    {t("column.balance")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((txn) => (
                  <tr key={txn.id}>
                    <td>{formatTxnDate(txn.createdAt)}</td>
                    <td>{humanizeType(txn.type)}</td>
                    <td>{describeLedgerReason(txn, t)}</td>
                    <td className="usage-num">{formatLedgerAmount(txn.type, txn.amountCents)}</td>
                    <td className="usage-num">{txn.balanceAfterCents}¢</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="usage-empty">{t("history.none")}</div>
        )}
      </section>
    </div>
  );
}

/**
 * The Usage & Billing panel body for each fetch state (#1422): loading, error
 * (with a Retry action), and the loaded view. Pure, so the states are testable
 * with `renderToStaticMarkup`; the container owns the fetching.
 */
export function UsageBillingBody({
  summary,
  loading,
  error,
  onRetry,
  retryDisabled = false,
  onRequestCredits,
  requesting = false,
  now,
  planExtra,
  creditsExtra,
}: {
  summary: UsageSummary | null;
  loading: boolean;
  error: boolean;
  onRetry?: () => void;
  retryDisabled?: boolean;
  onRequestCredits?: () => void;
  requesting?: boolean;
  now?: number;
  planExtra?: ReactNode;
  creditsExtra?: ReactNode;
}) {
  const t = useTranslations("Billing");
  const tCommon = useTranslations("Common");
  if (summary) {
    return (
      <UsageBillingView
        summary={summary}
        onRequestCredits={onRequestCredits}
        requesting={requesting}
        now={now}
        planExtra={planExtra}
        creditsExtra={creditsExtra}
      />
    );
  }
  if (loading) {
    return (
      <div className="usage-empty" role="status">
        {t("usage.loading")}
      </div>
    );
  }
  if (error) {
    return (
      <div className="usage-error" role="alert">
        <p>{t("usage.loadFailed")}</p>
        <Button variant="ghost" onClick={onRetry} disabled={retryDisabled}>
          {tCommon("retry")}
        </Button>
      </div>
    );
  }
  return null;
}

/**
 * Settings → Usage & Billing panel (#1422). Reads the unified
 * `GET /usage/summary` snapshot and renders plan tier, credit balance, per-kind
 * usage limits, spend by action, and a usage-history table. Writes: the
 * operator credit-request affordance (reused from #1418), in the Plan section
 * the Artist Pro subscription checkout and Manage billing (#2407), and in the
 * Credits section the credit pack checkout (#1422).
 */
export default function UsageBillingPanel({ token, addToast }: Props) {
  const t = useTranslations("Billing");
  const [summary, setSummary] = useState<UsageSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [creditRequestState, setCreditRequestState] = useState<CreditRequestState>("idle");
  // Bumped by Refresh so the Plan and Credits sections re-read their own state (#2494).
  const [refreshKey, setRefreshKey] = useState(0);
  // One currency choice for the Plan and Credits sections, remembered in this browser (#2496).
  const [currencyPreference, setCurrencyPreference] = useBillingCurrencyPreference();

  const load = async () => {
    if (!token) return;
    setLoading(true);
    setError(false);
    try {
      setSummary(await getUsageSummary(token));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- token changes are the reload boundary.
  }, [token]);

  const refresh = () => {
    setRefreshKey((key) => key + 1);
    void load();
  };

  const handleRequestCredits = async () => {
    if (!token || creditRequestState !== "idle") return;
    setCreditRequestState("sending");
    try {
      await requestGenerationCredits(token);
      setCreditRequestState("sent");
      addToast({
        type: "success",
        title: t("request.sent.title"),
        message: t("request.sent.message"),
      });
    } catch {
      setCreditRequestState("idle");
      addToast({
        type: "error",
        title: t("request.failed.title"),
        message: t("request.failed.message"),
      });
    }
  };

  return (
    <div className="settings-section">
      <div className="settings-section-header">
        <div>
          <h3 className="settings-section-title">{t("usage.title")}</h3>
          <p className="home-subtitle">
            {t("usage.lead")}
          </p>
        </div>
        <Button variant="ghost" onClick={refresh} disabled={loading || !token}>
          {loading ? t("usage.refreshing") : t("usage.refresh")}
        </Button>
      </div>

      <UsageBillingBody
        summary={summary}
        loading={loading}
        error={error}
        onRetry={load}
        retryDisabled={!token}
        onRequestCredits={handleRequestCredits}
        requesting={creditRequestState === "sending"}
        planExtra={
          <>
            <PlanBillingSection
              token={token}
              addToast={addToast}
              onPlanChanged={() => void load()}
              refreshKey={refreshKey}
              currencyPreference={currencyPreference}
              onCurrencyChange={setCurrencyPreference}
            />
            {/* #2594: shown only while a right to withdraw exists (Artist Pro, held credit packs). */}
            <WithdrawContractSection token={token} addToast={addToast} refreshKey={refreshKey} onWithdrawn={refresh} />
          </>
        }
        creditsExtra={
          <BuyCreditsSection
            token={token}
            addToast={addToast}
            onCreditsChanged={() => void load()}
            refreshKey={refreshKey}
            currencyPreference={currencyPreference}
            onCurrencyChange={setCurrencyPreference}
          />
        }
      />
    </div>
  );
}
