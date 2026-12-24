"use client";

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import { useFundingOptions } from "../../hooks/usePaymentAssets";
import { testDollarFaucet } from "../../lib/walletPlainWords";
import { useZeroDev } from "../auth/ZeroDevProviderClient";
import { useToast } from "../ui/Toast";

/**
 * Self-serve test dollars: on a test network, anyone can top their wallet up
 * from Circle's public test-USDC faucet. We only link to it and copy the
 * address; nothing here signs or moves money.
 */
export default function FreeTestDollarsCard({ address, onRefresh }: { address: string | null; onRefresh: () => void }) {
  const t = useTranslations("Wallet");
  const { chainId } = useZeroDev();
  const { addToast } = useToast();
  const [copied, setCopied] = useState(false);
  const faucet = testDollarFaucet(chainId);
  // Prefer the deployment's configured USDC faucet link; Circle's public page otherwise.
  const { options } = useFundingOptions({ chainId: chainId ?? undefined, wallet: address });
  const configuredUrl = options.find((option) => option.kind === "testnet_faucet" && /usdc/i.test(option.assetId))?.url;
  const faucetUrl = configuredUrl ?? faucet?.url;

  const copy = useCallback(async () => {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      addToast({ type: "error", title: t("faucet.copyFailed"), message: t("faucet.copyFailedBody") });
    }
  }, [address, addToast, t]);

  if (!faucet || !address) return null;

  return (
    <section className="vault-card vault-welcome-card" aria-labelledby="wallet-free-dollars-title" data-testid="wallet-free-dollars-card">
      <div className="vault-card-header">
        <h2 className="vault-card-title" id="wallet-free-dollars-title">{t("faucet.title")}</h2>
      </div>
      <p className="vault-welcome-lead">
        {t("faucet.lead")}
      </p>
      <ol className="vault-welcome-steps">
        <li>
          <strong>{t("faucet.step1")}</strong>{" "}
          <button type="button" className="vault-btn vault-btn--ghost vault-btn--sm" onClick={copy} data-testid="wallet-copy-address">
            {copied ? t("faucet.copied") : t("faucet.copy")}
          </button>
          <code className="vault-free-dollars-address">{address}</code>
        </li>
        <li>
          <strong>{t("faucet.step2")}</strong>{" "}
          <a href={faucetUrl} target="_blank" rel="noopener noreferrer" data-testid="wallet-faucet-link">
            {t("faucet.open")}
          </a>
        </li>
        <li>
          {t.rich("faucet.step3", { networkName: faucet.networkName, strong: (chunks) => <strong>{chunks}</strong> })}
        </li>
        <li>
          {t.rich("faucet.step4", { strong: (chunks) => <strong>{chunks}</strong> })}{" "}
          <button type="button" className="vault-btn vault-btn--ghost vault-btn--sm" onClick={onRefresh}>
            {t("faucet.refresh")}
          </button>
        </li>
      </ol>
    </section>
  );
}
