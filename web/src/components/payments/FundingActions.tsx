"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  fundLocalDevWallet,
  groupFundingOptions,
  type FundingOption,
} from "../../lib/payments";
import { useKnownText } from "../../i18n/CatalogProvider";

type FundingActionsProps = {
  options: FundingOption[];
  wallet?: string | null;
  token?: string | null;
  disabled?: boolean;
  onFunded?: () => void;
};

export function FundingActions({
  options,
  wallet,
  token,
  disabled = false,
  onFunded,
}: FundingActionsProps) {
  const say = useKnownText();
  const t = useTranslations("Funding");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const groups = groupFundingOptions(options);

  if (options.length === 0) return null;

  const runEndpoint = async (option: FundingOption) => {
    if (!wallet) {
      setStatus(t("signInUse"));
      return;
    }
    try {
      setPendingId(option.id);
      setStatus(null);
      const result = await fundLocalDevWallet({
        wallet,
        assetId: option.assetId,
        token,
        endpoint: option.endpoint,
      });
      setStatus(result.status === "funded" ? t("funded", { amount: result.amount ?? option.label }) : result.status);
      onFunded?.();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setPendingId(null);
    }
  };

  const copyWallet = async (option: FundingOption) => {
    if (!wallet) {
      setStatus(t("signInCopy"));
      return;
    }
    await navigator.clipboard.writeText(wallet);
    setStatus(t("copied", { label: option.label }));
  };

  const disabledReason = (option: FundingOption) => {
    if (option.disabledReason) return option.disabledReason;
    if (option.requiresWallet && !wallet) return t("signInFirst");
    if ((option.kind === "onramp" || option.kind === "offramp") && !option.url && !option.endpoint) {
      return t("notConfigured");
    }
    return null;
  };

  return (
    <div className="vault-funding-actions">
      <div className="vault-funding-actions__header">
        <span className="vault-funding-actions__title">{t("title")}</span>
        <span className="vault-funding-actions__hint">{t("assets")}</span>
      </div>
      <div className="vault-funding-actions__groups">
        {groups.map((group) => (
          <div key={group.kind} className="vault-funding-group">
            <div className="vault-funding-group__heading">
              <span className="vault-funding-group__eyebrow">{say(group.eyebrow)}</span>
              <span className="vault-funding-group__title">{say(group.title)}</span>
            </div>
            <div className="vault-funding-group__options">
              {group.options.map((option) => {
                const reason = disabledReason(option);
                const meta = [option.provider, option.region].filter(Boolean).join(" · ");
                const buttonDisabled = disabled || pendingId === option.id || Boolean(reason);
                return (
                  <div key={option.id} className="vault-funding-option">
                    <div className="vault-funding-option__copy">
                      <span className="vault-funding-option__label">{say(option.label)}</span>
                      {(option.description || meta || reason) && (
                        <span className="vault-funding-option__description">
                          {reason ?? (option.description ? say(option.description) : meta)}
                          {!reason && option.description && meta ? ` · ${meta}` : ""}
                        </span>
                      )}
                    </div>
                    {option.endpoint ? (
                      <button
                        className="vault-btn vault-btn--ghost vault-btn--sm"
                        disabled={buttonDisabled}
                        onClick={() => runEndpoint(option)}
                        type="button"
                      >
                        {pendingId === option.id ? t("busy") : t("fund")}
                      </button>
                    ) : option.url ? (
                      <a
                        className={`vault-btn vault-btn--ghost vault-btn--sm${buttonDisabled ? " vault-btn--disabled" : ""}`}
                        href={buttonDisabled ? undefined : option.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-disabled={buttonDisabled}
                        style={{ textDecoration: "none" }}
                      >
                        {t("open")}
                      </a>
                    ) : option.kind === "transfer" ? (
                      <button
                        className="vault-btn vault-btn--ghost vault-btn--sm"
                        disabled={buttonDisabled}
                        onClick={() => copyWallet(option)}
                        type="button"
                      >
                        {t("copyAddress")}
                      </button>
                    ) : (
                      <button
                        className="vault-btn vault-btn--ghost vault-btn--sm"
                        disabled
                        type="button"
                      >
                        {t("unavailable")}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {status && <div className="vault-funding-actions__status">{status}</div>}
    </div>
  );
}
