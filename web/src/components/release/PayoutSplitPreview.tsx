"use client";

import React, { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  STEM_SALE_TIERS,
  artistNetUsd,
  fetchStemSaleSplit,
  formatSplitPercent,
  formatSplitUsd,
  type StemSaleSplit,
  type StemSaleTier,
} from "../../lib/stemSaleSplit";

export type PayoutSplitPrices = Record<StemSaleTier, number>;

const TIER_LABELS: Record<StemSaleTier, string> = {
  personal: "personal",
  remix: "remix",
  commercial: "commercial",
};

export type PayoutSplitState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; split: StemSaleSplit };

/** Pure view: what the artist keeps per licence tier, from the server's split. */
export function PayoutSplitView({
  prices,
  state,
}: {
  prices: PayoutSplitPrices;
  state: PayoutSplitState;
}) {
  const t = useTranslations("PayoutSplit");
  return (
    <section className="payout-split-container" aria-label={t("title")}>
      <h4 className="payout-split-title">{t("title")}</h4>
      {state.status === "loading" && (
        <p className="payout-split-note" role="status">{t("loading")}</p>
      )}
      {state.status === "error" && (
        <p className="payout-split-note" role="alert">
          {t("failed")}
        </p>
      )}
      {state.status === "ready" && (
        <>
          <ul className="payout-split-tiers">
            {STEM_SALE_TIERS.map((tier) => {
              const { artistBps, platformFeeBps } = state.split.tiers[tier];
              const net = artistNetUsd(prices[tier], artistBps);
              return (
                <li key={tier} className="payout-split-tier">
                  <div className="payout-split-tier-head">
                    <span className="split-legend-label">{TIER_LABELS[tier]}</span>
                    <span className="split-legend-value">{t("keep", { splitPercent: formatSplitPercent(artistBps) })}</span>
                  </div>
                  <div className="payout-split-bar" aria-hidden="true">
                    <span className="payout-split-bar-artist" style={{ width: `${artistBps / 100}%` }} />
                  </div>
                  <div className="split-legend-amount">
                    {net === null
                      ? t("fee", { splitPercent: formatSplitPercent(platformFeeBps) })
                      : t("line", { net: formatSplitUsd(net), price: formatSplitUsd(prices[tier]), splitPercent: formatSplitPercent(platformFeeBps) })}
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="payout-split-note">
            {t("atLeast", { splitPercent: formatSplitPercent(state.split.minArtistBps) })}
          </p>
        </>
      )}
    </section>
  );
}

export function PayoutSplitPreview({ prices }: { prices: PayoutSplitPrices }) {
  const [state, setState] = useState<PayoutSplitState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    fetchStemSaleSplit(controller.signal)
      .then((split) => setState({ status: "ready", split }))
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: "error" });
      });
    return () => controller.abort();
  }, []);

  return <PayoutSplitView prices={prices} state={state} />;
}
