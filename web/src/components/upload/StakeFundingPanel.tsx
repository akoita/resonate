"use client";

import { useTranslations } from "next-intl";
import { useFundingOptions } from "../../hooks/usePaymentAssets";
import { useAuth } from "../auth/AuthProvider";
import { FundingActions } from "../payments/FundingActions";
import { useToast } from "../ui/Toast";

/** Ways to add the balance a Content Protection deposit needs, shown after it was missing. */
export function StakeFundingPanel({ notice, chainId }: { notice: string; chainId: number }) {
  const t = useTranslations("UploadStake");
  const { token, address, smartAccountAddress, refreshWallet } = useAuth();
  const { addToast } = useToast();
  const wallet = smartAccountAddress ?? address;
  const { options, loading, error } = useFundingOptions({ chainId, wallet, surface: "upload_stake" });
  return (
    <div className="upload-funding-panel">
      <div className="upload-funding-panel__header">
        <div>
          <div className="upload-funding-panel__title">{t("funding.needed")}</div>
          <p className="upload-funding-panel__body">
            {notice}
          </p>
        </div>
        <button
          className="vault-btn vault-btn--ghost vault-btn--sm"
          type="button"
          onClick={async () => {
            await refreshWallet();
            addToast({
              type: "info",
              title: t("funding.refreshed"),
              message: t("funding.refreshedBody"),
            });
          }}
        >
          {t("funding.refresh")}
        </button>
      </div>
      {loading ? (
        <div className="vault-alert vault-alert--info">{t("funding.loading")}</div>
      ) : error ? (
        <div className="vault-alert vault-alert--warning">
          {t("funding.failed")}
        </div>
      ) : options.length > 0 ? (
        <FundingActions
          options={options}
          wallet={wallet}
          token={token}
          onFunded={async () => {
            await refreshWallet();
            addToast({
              type: "success",
              title: t("funding.submitted"),
              message: t("funding.submittedBody"),
            });
          }}
        />
      ) : (
        <div className="vault-alert vault-alert--warning">
          {t("funding.none")}
        </div>
      )}
    </div>
  );
}
