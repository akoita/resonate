"use client";

import { useState, useEffect, useCallback } from "react";
import { useAuth } from "../../components/auth/AuthProvider";
import AuthGate from "../../components/auth/AuthGate";
import VaultHero from "../../components/wallet/VaultHero";
import VaultSmartAccountCard from "../../components/wallet/VaultSmartAccountCard";
import VaultSecurityCard from "../../components/wallet/VaultSecurityCard";
import MyStakesCard from "../../components/wallet/MyStakesCard";
import WelcomeMoneyCard from "../../components/wallet/WelcomeMoneyCard";
import FreeTestDollarsCard from "../../components/wallet/FreeTestDollarsCard";
import { useIsDeployed } from "../../hooks/useIsDeployed";
import { SurfaceGate } from "../../components/system/SurfaceGate";
import Link from "next/link";
import { useTranslations } from "next-intl";

export default function WalletPage() {
  const t = useTranslations("Wallet");
  return (
    <SurfaceGate surface="wallet" fallback={<WalletUnavailable />}>
      <AuthGate title={t("signIn")}>
        <WalletContent />
      </AuthGate>
    </SurfaceGate>
  );
}

/** Shown when the deployment switches the wallet off (#2658). */
function WalletUnavailable() {
  const t = useTranslations("Wallet");
  return (
    <main className="vault-stage fade-in-up">
      <section className="vault-hero" role="status">
        <h1>{t("unavailable.title")}</h1>
        <p>
          {t("unavailable.body")}
        </p>
        <p>
          <Link href="/settings">{t("unavailable.settings")}</Link>
        </p>
      </section>
    </main>
  );
}

function WalletContent() {
  const t = useTranslations("Wallet");
  const { status, wallet, address, smartAccountAddress, refreshWallet } = useAuth();
  const saAddress = smartAccountAddress || address;
  const { isDeployed, recheck } = useIsDeployed(saAddress);
  const [mounted, setMounted] = useState(false);
  const [balanceKey, setBalanceKey] = useState(0);
  const refreshAll = useCallback(() => {
    refreshWallet();
    setBalanceKey((key) => key + 1);
  }, [refreshWallet]);

  // Defer rendering until client mount to avoid SSR hydration mismatch.
  // Auth state (address, wallet, status) is only available on the client.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setMounted(true); }, []);

  if (!mounted) {
    return (
      <main className="vault-stage fade-in-up">
        <div className="vault-hero" style={{ minHeight: 200 }} />
      </main>
    );
  }

  return (
    <main className="vault-stage fade-in-up">
      {/* Plain words first: one balance in dollars and what to do with it. */}
      <VaultHero
        wallet={wallet}
        status={status}
        address={saAddress}
        isDeployed={isDeployed}
        onRefresh={refreshAll}
        refreshKey={balanceKey}
      />

      <WelcomeMoneyCard onFunded={refreshAll} />

      <FreeTestDollarsCard address={saAddress} onRefresh={refreshAll} />

      {/* Content Protection Stakes (artists) */}
      <MyStakesCard />

      {/* The account's technical side stays one click away, not in the way. */}
      <details className="vault-details" data-testid="wallet-technical-details">
        <summary className="vault-details-summary">{t("technical.title")}</summary>
        <p className="vault-details-copy">
          {t("technical.body")}
        </p>
        <div className="vault-grid vault-grid--2col">
          <VaultSmartAccountCard wallet={wallet} address={saAddress} isDeployed={isDeployed} recheck={recheck} />
          <VaultSecurityCard />
        </div>
      </details>
    </main>
  );
}
