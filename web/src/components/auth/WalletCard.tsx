"use client";

import { useTranslations } from "next-intl";
import { Card } from "../ui/Card";
import { useAuth } from "./AuthProvider";

export default function WalletCard() {
  const t = useTranslations("Wallet");
  const { wallet, address } = useAuth();

  if (!wallet || !address) {
    return (
      <Card title={t("card.title")}>
        <div className="queue-meta">{t("card.none")}</div>
      </Card>
    );
  }

  return (
    <Card title={t("card.title")}>
      <div className="wallet-grid">
        <div>
          <div className="queue-meta">{t("card.address")}</div>
          <div>{wallet.address}</div>
        </div>
        <div>
          <div className="queue-meta">{t("card.provider")}</div>
          <div>{wallet.provider ?? t("card.local")}</div>
        </div>
        <div>
          <div className="queue-meta">{t("card.balance")}</div>
          <div>{wallet.balanceUsd.toFixed(2)}</div>
        </div>
        <div>
          <div className="queue-meta">{t("card.cap")}</div>
          <div>{wallet.monthlyCapUsd.toFixed(2)}</div>
        </div>
        <div>
          <div className="queue-meta">{t("card.spent")}</div>
          <div>{wallet.spentUsd.toFixed(2)}</div>
        </div>
        <div>
          <div className="queue-meta">{t("card.aa")}</div>
          <div>{wallet.accountType ?? "N/A"}</div>
        </div>
      </div>
      <div className="wallet-meta">
        <div>
          <span className="queue-meta">{t("card.entryPoint")}</span>
          <div>{wallet.entryPoint ?? "N/A"}</div>
        </div>
        <div>
          <span className="queue-meta">{t("card.factory")}</span>
          <div>{wallet.factory ?? "N/A"}</div>
        </div>
        <div>
          <span className="queue-meta">{t("card.paymaster")}</span>
          <div>{wallet.paymaster ?? "N/A"}</div>
        </div>
        <div>
          <span className="queue-meta">{t("card.bundler")}</span>
          <div>{wallet.bundler ?? "N/A"}</div>
        </div>
      </div>
    </Card>
  );
}
