"use client";

import { useFundingOptions } from "../../hooks/usePaymentAssets";
import { useAuth } from "../auth/AuthProvider";
import { FundingActions } from "../payments/FundingActions";
import { useToast } from "../ui/Toast";

/** Ways to add the balance a Content Protection deposit needs, shown after it was missing. */
export function StakeFundingPanel({ notice, chainId }: { notice: string; chainId: number }) {
  const { token, address, smartAccountAddress, refreshWallet } = useAuth();
  const { addToast } = useToast();
  const wallet = smartAccountAddress ?? address;
  const { options, loading, error } = useFundingOptions({ chainId, wallet, surface: "upload_stake" });
  return (
    <div className="upload-funding-panel">
      <div className="upload-funding-panel__header">
        <div>
          <div className="upload-funding-panel__title">Funding needed</div>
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
              title: "Balance refreshed",
              message: "Try publishing again after the funding transaction confirms.",
            });
          }}
        >
          Refresh
        </button>
      </div>
      {loading ? (
        <div className="vault-alert vault-alert--info">Loading funding options...</div>
      ) : error ? (
        <div className="vault-alert vault-alert--warning">
          Could not load funding options. Copy the smart account address from the error above and fund it manually.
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
              title: "Funding submitted",
              message: "Once the transaction confirms, publish the release again.",
            });
          }}
        />
      ) : (
        <div className="vault-alert vault-alert--warning">
          No funding provider is configured for this network. Transfer ETH to the smart account address shown above, then refresh.
        </div>
      )}
    </div>
  );
}
