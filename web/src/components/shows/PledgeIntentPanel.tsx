"use client";
import { useLocale } from "next-intl";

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

interface Props {
  campaign: Campaign;
  fallbackTiers: CampaignTier[];
}

export function PledgeIntentPanel({ campaign, fallbackTiers }: Props) {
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
    if (loading) return "Getting your pledge ready...";
    if (phase === "checking") return "Checking your balance...";
    if (phase === "signing") return "Confirm in your wallet...";
    if (phase === "confirming") return "Confirming your pledge...";
    if (status !== "authenticated") return "Sign in to pledge";
    return selectedTier ? `Pledge ${formatMoney(selectedTier.amountCents, selectedTier.currency, locale)}` : "Pledge";
  }, [loading, phase, status, selectedTier, locale]);

  const refundButtonLabel = useMemo(() => {
    if (refundPhase === "checking") return "Checking refund...";
    if (refundPhase === "signing") return "Confirm the refund in your wallet...";
    if (refundPhase === "confirming") return "Confirming refund...";
    return "Claim refund";
  }, [refundPhase]);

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
        setError(err instanceof Error ? err.message : "Could not load your pledge receipts.");
      })
      .finally(() => {
        if (active) setMyPledgesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [campaign.backendId, chainId, token, walletAddress]);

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
      setError(err instanceof Error ? err.message : "Could not complete pledge.");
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
      setError(err instanceof Error ? err.message : "Could not claim refund.");
    }
  }

  return (
    <article className="show-detail__pledge-panel" aria-label="Pledge tiers">
      <div className="show-detail__pledge-header">
        <span className="shows-home-section__kicker">Back this show</span>
        <span className="show-detail__soon-pill">{pledgingOpen ? "Open" : "Not open yet"}</span>
      </div>

      {pledgingOpen ? (
        <div className="show-detail__tiers" role="group" aria-label="Pledge tiers">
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
                <span>{tier.title}</span>
                {tier.description ? (
                  <small>{tier.description}</small>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="show-detail__pledge-empty" role="note" data-state={availability.key}>
          <strong>{availability.title}</strong>
          <p>{availability.message}</p>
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
          <span>Your pledge</span>
          {latestPledge ? (
            <>
              <strong>{latestPledgeAmount}</strong>
              <small>{pledgeStateLabel(latestPledge.status, latestPledge.confirmationStatus)}</small>
              {latestPledgeTxUrl ? (
                <a href={latestPledgeTxUrl} target="_blank" rel="noreferrer noopener">
                  See it on the public ledger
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
            <small>Loading your pledge...</small>
          )}
        </div>
      ) : null}

      {pledgingOpen && refundNotice ? (
        <p className="show-detail__refund-note">{refundNotice}</p>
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
        <p className="show-detail__fee-note">{feeNotice}</p>
      ) : null}

      {intent ? (
        <div className="show-detail__pledge-result" role="status">
          <strong>{execution ? "Pledge confirmed. Thank you!" : "Pledge saved"}</strong>
          <span>Receipt {intent.pledge.receiptId ?? intent.pledge.id}</span>
          {execution ? (
            explorerTxUrl ? (
              <a href={explorerTxUrl} target="_blank" rel="noreferrer noopener">
                See it on the public ledger
              </a>
            ) : null
          ) : intent.contractCall ? null : (
            <span>This campaign isn&apos;t taking payments yet, so nothing was charged.</span>
          )}
        </div>
      ) : null}

      {/* #1916: after a confirmed pledge, offer a tailored share (never the amount). */}
      {execution ? (
        <CampaignShare
          campaign={{ ...campaign, rawStatus: execution.confirmation.pledge.campaign?.status ?? campaign.rawStatus }}
          trigger="after_pledge"
          label="Share this campaign. Your pledge amount stays private."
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
          title="Confirm your pledge"
          message={pledgeConfirmSummary(campaign, selectedTier)}
          confirmLabel="Confirm pledge"
          cancelLabel="Cancel"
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
  return (
    <fieldset className="show-detail__city-entry">
      <legend>Your city (optional)</legend>
      <div className="show-detail__city-entry-fields">
        <label>
          <span>City</span>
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
          <span>Country code</span>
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
        The artist only sees an anonymous city count once enough fans share the same city.
        Leave this blank to skip.
      </p>
    </fieldset>
  );
}
