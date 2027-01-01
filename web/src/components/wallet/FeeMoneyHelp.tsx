"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { Address } from "viem";
import { useFundingOptions } from "../../hooks/usePaymentAssets";
import { getWelcomeFunds } from "../../lib/api";
import { getFeeMoney } from "../../lib/feeMoney";
import type { FeeMoneyGap } from "../../lib/feeMoneyError";
import { isTestMoneyChain, testDollarFaucet } from "../../lib/walletPlainWords";
import { useAuth } from "../auth/AuthProvider";
import { useWalletClient } from "../../hooks/useWalletClient";
import { Button } from "../ui/Button";
import styles from "./feeMoneyHelp.module.css";

/** The network's own list of free test-ETH faucets, used unless the deployment names one. */
const PUBLIC_FAUCETS: Record<number, string> = {
  84532: "https://docs.base.org/base-chain/network-information/network-faucets",
};

export type FeeMoneyHelpViewProps = {
  gap: FeeMoneyGap;
  address: string;
  testMoney: boolean;
  /** Where free test money comes from, and what the network is called there. */
  faucet: { url: string; networkName: string } | null;
  canClaim: boolean;
  /** The page already holds the button (the Wallet page's "Start here" card). */
  buttonElsewhere?: boolean;
  state: "idle" | "getting" | "ready";
  copied: boolean;
  onGet: () => void;
  onCopy: () => void;
};

export function FeeMoneyHelpView({ gap, address, testMoney, faucet, canClaim, buttonElsewhere = false, state, copied, onGet, onCopy }: FeeMoneyHelpViewProps) {
  const t = useTranslations("FeeMoney");
  if (state === "ready") {
    return <div className={styles.help} data-testid="fee-money-help"><p role="status"><strong>{t("ready")}</strong></p></div>;
  }
  const copy = (
    <>
      <code className={styles.address}>{address}</code>
      <Button variant="ghost" onClick={onCopy}>{t(copied ? "copied" : "copy")}</Button>
    </>
  );
  return (
    <div className={styles.help} data-testid="fee-money-help">
      <strong>{t(testMoney ? "titleTest" : "title")}</strong>
      <p role="status">{t(testMoney ? `gap.${gap}` : "real")}</p>
      {canClaim && !buttonElsewhere ? (
        <div className={styles.row}>
          <Button onClick={onGet} disabled={state === "getting"}>{t(state === "getting" ? "getting" : "get")}</Button>
        </div>
      ) : null}
      {faucet ? (
        <details open={!canClaim || gap === "dailyLimit"}>
          <summary>{t("yourself")}</summary>
          <ol className={styles.steps}>
            <li>{t("stepCopy")}<div className={styles.row}>{copy}</div></li>
            <li>
              {t.rich("stepOpen", {
                network: faucet.networkName,
                link: (chunks) => <a href={faucet.url} target="_blank" rel="noopener noreferrer">{chunks}</a>,
              })}
            </li>
            <li>{t("stepPaste")}</li>
            <li>{t("stepBack")}</li>
          </ol>
        </details>
      ) : (
        <div className={styles.row}>{copy}</div>
      )}
    </div>
  );
}

/**
 * What to do when an account cannot pay the small network fee: one button when
 * its free test money is still waiting, and the steps to get some by hand.
 * Used where the action was refused, so nothing already filled in is lost.
 */
export function FeeMoneyHelp({ gap = "missing", onWallet = false, onReady }: { gap?: FeeMoneyGap; onWallet?: boolean; onReady?: () => void }) {
  const { token, address, smartAccountAddress } = useAuth();
  const { chainId, publicClient } = useWalletClient();
  const wallet = smartAccountAddress ?? address;
  const testMoney = isTestMoneyChain(chainId);
  const [canClaim, setCanClaim] = useState<boolean | null>(null);
  const [latestGap, setLatestGap] = useState(gap);
  const [state, setState] = useState<FeeMoneyHelpViewProps["state"]>("idle");
  const [copied, setCopied] = useState(false);
  const { options } = useFundingOptions({ chainId, wallet });

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getWelcomeFunds(token)
      .then((welcome) => {
        if (cancelled) return;
        const received = welcome.eth === "sent";
        setCanClaim(welcome.canClaim && Boolean(welcome.amountEth) && !received);
        if (received) setLatestGap((current) => (current === "missing" ? "used" : current));
      })
      .catch(() => { if (!cancelled) setCanClaim(false); });
    return () => { cancelled = true; };
  }, [token]);

  if (!wallet || canClaim === null) return null;

  const networkName = testDollarFaucet(chainId)?.networkName;
  const configured = options.find((option) => option.kind === "testnet_faucet" && /eth/i.test(option.assetId))?.url;
  const url = configured ?? PUBLIC_FAUCETS[chainId];

  const get = async () => {
    if (!token) return;
    setState("getting");
    const missing = await getFeeMoney({ client: publicClient, address: wallet as Address, token });
    if (missing) {
      setLatestGap(missing);
      if (missing === "late" || missing === "used") setCanClaim(false);
    } else {
      onReady?.();
    }
    setState(missing ? "idle" : "ready");
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(wallet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // The address is on screen and can be selected by hand.
    }
  };

  return (
    <FeeMoneyHelpView
      gap={latestGap}
      address={wallet}
      testMoney={testMoney}
      faucet={testMoney && url && networkName ? { url, networkName } : null}
      canClaim={testMoney && canClaim}
      buttonElsewhere={onWallet}
      state={state}
      copied={copied}
      onGet={() => void get()}
      onCopy={() => void copy()}
    />
  );
}
