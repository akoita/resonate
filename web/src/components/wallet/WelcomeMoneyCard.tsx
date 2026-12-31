"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { claimWelcomeFunds, getWelcomeFunds, type WelcomeFundsStatus } from "../../lib/api";
import { formatWelcomeDollars, welcomeMoneyMessage } from "../../lib/walletPlainWords";
import { useAuth } from "../auth/AuthProvider";
import { useToast } from "../ui/Toast";
import type { Translator } from "../../i18n/translator";

const SKIP_MESSAGES: Record<string, Parameters<Translator<"Wallet">>[0]> = {
  daily_limit: "welcome.dailyLimit",
  no_verified_wallet: "welcome.noWallet",
  already_attempted: "welcome.alreadyAttempted",
};

/**
 * First visit to the Wallet (newcomer pass): what the test money is for, three
 * steps to try it, and a "Get my test money" button when the welcome top-up
 * has not arrived. Renders nothing where the deployment hands out no welcome
 * money (production).
 */
export default function WelcomeMoneyCard({ onFunded }: { onFunded?: () => void }) {
  const t = useTranslations("Wallet");
  const { token, sessionChecked } = useAuth();
  const { addToast } = useToast();
  const [welcome, setWelcome] = useState<WelcomeFundsStatus | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionChecked || !token) return;
    let cancelled = false;
    getWelcomeFunds(token)
      .then((status) => { if (!cancelled) setWelcome(status); })
      .catch(() => { if (!cancelled) setWelcome(null); });
    return () => { cancelled = true; };
  }, [sessionChecked, token]);

  const claim = useCallback(async () => {
    if (!token) return;
    setClaiming(true);
    setNote(null);
    try {
      const { result, welcome: next } = await claimWelcomeFunds(token);
      setWelcome(next);
      if (result.status === "sent") {
        addToast({
          type: "success",
          visual: "funding",
          title: t("welcome.onItsWay"),
          message: welcomeMoneyMessage(result),
          duration: 9000,
        });
        // The network needs a few seconds to settle the transfer.
        window.setTimeout(() => onFunded?.(), 6000);
      } else if (result.status === "failed") {
        setNote(t("welcome.failed"));
      } else {
        setNote(t(SKIP_MESSAGES[result.reason] ?? "welcome.nothing"));
      }
    } catch {
      setNote(t("welcome.failed"));
    } finally {
      setClaiming(false);
    }
  }, [addToast, onFunded, token, t]);

  if (!welcome?.available) return null;

  const dollars = welcome.amountUsdc ? formatWelcomeDollars(welcome.amountUsdc) : null;
  const received = welcome.usdc === "sent" || (!welcome.amountUsdc && welcome.eth === "sent");

  return (
    <section className="vault-card vault-welcome-card" aria-labelledby="wallet-welcome-title" data-testid="wallet-welcome-card">
      <div className="vault-card-header">
        <h2 className="vault-card-title" id="wallet-welcome-title">{t("welcome.startHere")}</h2>
      </div>
      <p className="vault-welcome-lead">
        {dollars
          ? received
            ? t("welcome.added", { dollars })
            : t("welcome.everyAccount", { dollars })
          : received
            ? t("welcome.feesCovered")
            : t("welcome.feesEvery")}
      </p>
      <ol className="vault-welcome-steps">
        <li>
          <strong>{t("welcome.step1")}</strong> <Link href="/shows">{t("welcome.browse")}</Link>
        </li>
        <li>
          {t.rich("welcome.step2", { needDollars: dollars ? "no" : "yes", strong: (chunks) => <strong>{chunks}</strong> })}
        </li>
        <li>
          {t.rich("welcome.step3", { strong: (chunks) => <strong>{chunks}</strong> })}
        </li>
      </ol>
      {welcome.canClaim ? (
        <div className="vault-welcome-claim">
          <button
            type="button"
            className="vault-btn vault-btn--primary"
            onClick={claim}
            disabled={claiming}
            data-testid="wallet-claim-welcome"
          >
            {claiming ? t("welcome.adding") : t("welcome.get")}
          </button>
          {note ? <p className="vault-welcome-note" role="status">{note}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
