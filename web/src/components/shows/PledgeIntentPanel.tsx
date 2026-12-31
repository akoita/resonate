"use client";
import { useTranslations, useLocale } from "next-intl";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useAuth } from "../auth/AuthProvider";
import EmailPromptCard from "../email/EmailPromptCard";
import { useZeroDev } from "../auth/ZeroDevProviderClient";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { CampaignShare } from "./CampaignShare";
import {
  useShowPledgeExecution,
  useShowRefundExecution,
  type ShowPledgeExecutionResult,
} from "../../hooks/useShowPledgeExecution";
import { isProductAnalyticsAllowed, subscribeToAnalyticsConsent } from "../../lib/analyticsConsent";
import { getExplorerTxUrl } from "../../lib/explorer";
import { formatUnitsForPeople, isUsdStablecoinSymbol } from "../../lib/money";
import {
  campaignPledgeAvailability,
  campaignFeeNotice,
  createPledgeIntent,
  formatMoney,
  listMyShowPledges,
  pledgeConfirmSummary,
  pledgeDemandGeo,
  pledgeStateLabel,
  refundDisclosure,
  type Campaign,
  type CampaignTier,
  type ShowPledgeIntent,
  type ShowPledgeReceipt,
} from "../../lib/shows";
import { useKnownText } from "../../i18n/CatalogProvider";

interface Props {
  campaign: Campaign;
  fallbackTiers: CampaignTier[];
}

export function PledgeIntentPanel({ campaign, fallbackTiers }: Props) {
  const say = useKnownText();
  const t = useTranslations("ShowPledge");
  const tCommon = useTranslations("Common");
  const locale = useLocale();
  const { address, smartAccountAddress, token, status, connect } = useAuth();
  const { chainId } = useZeroDev();
  const { executePledge, phase, pending, error: executionError, txHash } = useShowPledgeExecution();
  const {
    claimRefund,
    phase: refundPhase,
    pending: refundPending,
    error: refundError,
    txHash: refundTxHash,
  } = useShowRefundExecution();
  // The deadline check needs the real clock, so it joins only after mount to
  // keep the server render and hydration identical.
  const [nowMs, setNowMs] = useState<number | undefined>(undefined);
  useEffect(() => {
    setNowMs(Date.now());
  }, []);
  const availability = campaignPledgeAvailability(campaign, nowMs);
  const pledgingOpen = availability.open;
  const tiers = campaign.tiers.length > 0 ? campaign.tiers : fallbackTiers;
  const [selectedTierId, setSelectedTierId] = useState(tiers[1]?.id ?? tiers[0]?.id ?? "");
  const [intent, setIntent] = useState<ShowPledgeIntent | null>(null);
  const [execution, setExecution] = useState<ShowPledgeExecutionResult | null>(null);
  const [refundExecution, setRefundExecution] = useState<ShowPledgeExecutionResult | null>(null);
  const [myPledges, setMyPledges] = useState<ShowPledgeReceipt[]>([]);
  const [myPledgesLoading, setMyPledgesLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // #1968: the optional city is offered only while product analytics consent is
  // granted. It starts empty and is never filled from the campaign city.
  // The server snapshot is false so the first render fails closed and hydrates
  // identically; the client value follows the shared consent store.
  const analyticsAllowed = useSyncExternalStore(
    subscribeToAnalyticsConsent,
    isProductAnalyticsAllowed,
    () => false,
  );
  const [declaredCity, setDeclaredCity] = useState("");
  const [declaredCountry, setDeclaredCountry] = useState("");

  const selectedTier = useMemo(
    () => tiers.find((tier) => tier.id === selectedTierId) ?? tiers[0],
    [selectedTierId, tiers],
  );
  const walletAddress = smartAccountAddress || address;
  const activeError = error ?? executionError?.message ?? refundError?.message ?? null;
  const explorerTxUrl = getExplorerTxUrl(execution?.transactionHash ?? txHash);
  const latestPledge = myPledges[0] ?? null;
  const latestPledgeTxUrl = getExplorerTxUrl(
    refundExecution?.transactionHash ?? refundTxHash ?? latestPledge?.transactionHash,
  );
  const latestPledgeAmount = latestPledge
    ? formatUnitsForPeople(BigInt(latestPledge.amountUnits), {
      decimals: latestPledge.paymentAssetDecimals,
      symbol: latestPledge.paymentAssetSymbol ?? latestPledge.currency,
      usdPegged: isUsdStablecoinSymbol(latestPledge.paymentAssetSymbol ?? latestPledge.currency),
    })
    : null;
  const latestPledgeCampaignStatus = latestPledge?.campaign?.status ?? campaign.rawStatus;
  const feeNotice = campaignFeeNotice(campaign);
  // #2150: shown above the pledge button and in the confirm dialog, so a backer
  // reads it before committing.
  const refundNotice = refundDisclosure(campaign);
  const refundAvailable = Boolean(
    latestPledge &&
    latestPledge.status !== "refunded" &&
    (
      latestPledge.status === "refund_available" ||
      latestPledgeCampaignStatus === "refund_available"
    ),
  );

  const buttonLabel = useMemo(() => {
    if (loading) return t("busy.ready");
    if (phase === "checking") return t("busy.balance");
    if (phase === "signing") return t("busy.wallet");
    if (phase === "confirming") return t("busy.confirming");
    if (status !== "authenticated") return t("signIn");
    return selectedTier ? t("pledgeAmount", { money: formatMoney(selectedTier.amountCents, selectedTier.currency, locale) }) : t("pledge");
  }, [loading, phase, status, selectedTier, locale, t]);

  const refundButtonLabel = useMemo(() => {
    if (refundPhase === "checking") return t("refund.checking");
    if (refundPhase === "signing") return t("refund.wallet");
    if (refundPhase === "confirming") return t("refund.confirming");
    return t("refund.claim");
  }, [refundPhase, t]);

  useEffect(() => {
    if (!token || !walletAddress) {
      setMyPledges([]);
      return;
    }

    let active = true;
    setMyPledgesLoading(true);
    listMyShowPledges({ token, walletAddress, chainId })
      .then((pledges) => {
        if (!active) return;
        setMyPledges(pledges.filter((pledge) => pledge.campaignId === campaign.backendId));
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : t("error.receipts"));
      })
      .finally(() => {
        if (active) setMyPledgesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [campaign.backendId, chainId, token, walletAddress, t]);

  async function pledge() {
    if (!selectedTier) return;
    if (!token || !walletAddress) {
      await connect();
      return;
    }

    setLoading(true);
    setError(null);
    setIntent(null);
    setExecution(null);
    setRefundExecution(null);
    try {
      const next = await createPledgeIntent({
        campaign,
        tierId: selectedTier.id,
        walletAddress,
        token,
        declaredCity:
          isProductAnalyticsAllowed() &&
          pledgeDemandGeo({ countryCode: declaredCountry, city: declaredCity })
            ? { countryCode: declaredCountry, city: declaredCity }
            : null,
        refundDisclosureDepositReleaseBps: refundNotice ? campaign.depositReleaseBps : null,
      });
      setIntent(next);
      if (next.contractCall) {
        const result = await executePledge(next);
        setExecution(result);
        setMyPledges((pledges) => [
          result.confirmation.pledge,
          ...pledges.filter((pledge) => pledge.id !== result.confirmation.pledge.id),
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("error.pledge"));
    } finally {
      setLoading(false);
    }
  }

  // #1240: gate the wallet signature behind an explicit terms confirmation.
  // If the wallet isn't connected yet, connect first (no dialog); otherwise
  // open the confirm dialog and run the pledge only once the fan confirms.
  async function handlePledgeClick() {
    if (!selectedTier) return;
    if (!token || !walletAddress) {
      await connect();
      return;
    }
    setConfirmOpen(true);
  }

  async function refund() {
    if (!latestPledge) return;
    if (!token || !walletAddress) {
      await connect();
      return;
    }

    setError(null);
    setRefundExecution(null);
    try {
      const result = await claimRefund({ pledge: latestPledge, campaign });
      setRefundExecution(result);
      setMyPledges((pledges) => [
        result.confirmation.pledge,
        ...pledges.filter((pledge) => pledge.id !== result.confirmation.pledge.id),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("error.refund"));
    }
  }

  return (
    <article className="show-detail__pledge-panel" aria-label={t("tiers")}>
      <div className="show-detail__pledge-header">
        <span className="shows-home-section__kicker">{t("back")}</span>
        <span className="show-detail__soon-pill">{pledgingOpen ? t("open") : t("notOpen")}</span>
      </div>

      {pledgingOpen ? (
        <div className="show-detail__tiers" role="group" aria-label={t("tiers")}>
          {tiers.map((tier, index) => {
            const selected = tier.id === selectedTier?.id;
            return (
              <button
                key={tier.id}
                type="button"
                className={`show-detail__tier ${index === 1 ? "show-detail__tier--featured" : ""} ${
                  selected ? "show-detail__tier--selected" : ""
                }`}
                onClick={() => setSelectedTierId(tier.id)}
                aria-pressed={selected}
              >
                <strong>{formatMoney(tier.amountCents, tier.currency, locale)}</strong>
                <span>{say(tier.title)}</span>
                {tier.description ? (
                  <small>{say(tier.description)}</small>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="show-detail__pledge-empty" role="note" data-state={availability.key}>
          <strong>{say(availability.title)}</strong>
          <p>{say(availability.message)}</p>
        </div>
      )}

      {pledgingOpen && analyticsAllowed ? (
        <PledgeCityEntry
          city={declaredCity}
          countryCode={declaredCountry}
          onCityChange={setDeclaredCity}
          onCountryCodeChange={setDeclaredCountry}
        />
      ) : null}

      {latestPledge || myPledgesLoading ? (
        <div className="show-detail__my-pledge" aria-live="polite">
          <span>{t("yours")}</span>
          {latestPledge ? (
            <>
              <strong>{latestPledgeAmount}</strong>
              <small>{say(pledgeStateLabel(latestPledge.status, latestPledge.confirmationStatus))}</small>
              {latestPledgeTxUrl ? (
                <a href={latestPledgeTxUrl} target="_blank" rel="noreferrer noopener">
                  {t("ledger")}
                </a>
              ) : null}
              {refundAvailable ? (
                <button
                  type="button"
                  className="show-detail__refund-action"
                  onClick={refund}
                  disabled={refundPending}
                >
                  {refundButtonLabel}
                </button>
              ) : null}
            </>
          ) : (
            <small>{t("loading")}</small>
          )}
        </div>
      ) : null}

      {pledgingOpen && refundNotice ? (
        <p className="show-detail__refund-note">{say(refundNotice)}</p>
      ) : null}

      {pledgingOpen ? (
        <button
          type="button"
          className="show-detail__pledge-action"
          onClick={handlePledgeClick}
          disabled={loading || pending || refundPending || !selectedTier}
        >
          {buttonLabel}
        </button>
      ) : null}

      {pledgingOpen && feeNotice ? (
        <p className="show-detail__fee-note">{say(feeNotice)}</p>
      ) : null}

      {intent ? (
        <div className="show-detail__pledge-result" role="status">
          <strong>{execution ? t("confirmed") : t("saved")}</strong>
          <span>{t("receipt", { receiptId: intent.pledge.receiptId ?? intent.pledge.id })}</span>
          {execution ? (
            explorerTxUrl ? (
              <a href={explorerTxUrl} target="_blank" rel="noreferrer noopener">
                {t("ledger")}
              </a>
            ) : null
          ) : intent.contractCall ? null : (
            <span>{t("noCharge")}</span>
          )}
        </div>
      ) : null}

      {/* #1916: after a confirmed pledge, offer a tailored share (never the amount). */}
      {execution ? (
        <CampaignShare
          campaign={{ ...campaign, rawStatus: execution.confirmation.pledge.campaign?.status ?? campaign.rawStatus }}
          trigger="after_pledge"
          label={t("share")}
          className="show-share--prompt"
        />
      ) : null}

      {/* #2182: after a confirmed pledge, offer the optional email for refund notices. */}
      <EmailPromptCard context="pledge" enabled={Boolean(execution)} />

      {activeError ? (
        <p className="show-detail__pledge-error" role="alert">
          {activeError}
        </p>
      ) : null}

      {!execution ? <CampaignShare campaign={campaign} trigger="page" /> : null}

      {pledgingOpen && selectedTier ? (
        <ConfirmDialog
          isOpen={confirmOpen}
          title={t("confirmTitle")}
          message={pledgeConfirmSummary(campaign, selectedTier, { locale, say })}
          confirmLabel={t("confirm")}
          cancelLabel={tCommon("cancel")}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={async () => {
            setConfirmOpen(false);
            await pledge();
          }}
        />
      ) : null}
    </article>
  );
}

/**
 * #1968: optional backer city for Scene Scout pledge demand. Rendered only while
 * product analytics consent is granted; it starts empty and is never filled
 * from the campaign city, which is the artist's target rather than the fan's.
 */
export function PledgeCityEntry({
  city,
  countryCode,
  onCityChange,
  onCountryCodeChange,
}: {
  city: string;
  countryCode: string;
  onCityChange: (value: string) => void;
  onCountryCodeChange: (value: string) => void;
}) {
  const t = useTranslations("ShowPledge");
  return (
    <fieldset className="show-detail__city-entry">
      <legend>{t("city")}</legend>
      <div className="show-detail__city-entry-fields">
        <label>
          <span>{t("cityLabel")}</span>
          <input
            type="text"
            name="pledge-city"
            value={city}
            onChange={(event) => onCityChange(event.target.value)}
            maxLength={80}
            autoComplete="off"
          />
        </label>
        <label>
          <span>{t("country")}</span>
          <input
            type="text"
            name="pledge-country"
            value={countryCode}
            onChange={(event) => onCountryCodeChange(event.target.value.toUpperCase())}
            maxLength={2}
            placeholder="FR"
            autoComplete="off"
          />
        </label>
      </div>
      <p className="show-detail__city-entry-note">
        {t("cityNote")}
      </p>
    </fieldset>
  );
}
