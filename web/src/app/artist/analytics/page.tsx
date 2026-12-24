"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import AuthGate from "../../../components/auth/AuthGate";
import { useAuth } from "../../../components/auth/AuthProvider";
import ArtistAnalyticsDashboard from "../../../components/analytics/ArtistAnalyticsDashboard";
import StakingOverview from "../../../components/analytics/StakingOverview";
import { useProtocolFee } from "../../../hooks/useContracts";
import {
  getArtistAnalyticsDashboard,
  getArtistMe,
  type ArtistAnalyticsDashboard as ArtistAnalyticsDashboardData,
  type ArtistProfile,
} from "../../../lib/api";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; artist: ArtistProfile; data: ArtistAnalyticsDashboardData }
  | { status: "no-artist" }
  | { status: "error"; message: string };

export default function ArtistAnalyticsPage() {
  const t = useTranslations("ArtistTools");
  const { token } = useAuth();
  const [days, setDays] = useState(30);
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const { feeBps, loading: feeLoading, error: feeError } = useProtocolFee();
  // Only name a fee percentage once the on-chain marketplace fee is actually known.
  const platformFeeBps = feeLoading || feeError ? null : feeBps;

  const load = useCallback(async () => {
    if (!token) {
      return;
    }

    setState({ status: "loading" });
    try {
      const artist = await getArtistMe(token);
      if (!artist) {
        setState({ status: "no-artist" });
        return;
      }

      const data = await getArtistAnalyticsDashboard(token, artist.id, days);
      setState({ status: "ready", artist, data });
    } catch (error) {
      setState({
        status: "error",
        message: error instanceof Error ? error.message : t("analytics.loadFailed"),
      });
    }
  }, [days, token, t]);

  useEffect(() => {
    let cancelled = false;

    async function loadIfActive() {
      if (!token) {
        return;
      }
      setState({ status: "loading" });
      try {
        const artist = await getArtistMe(token);
        if (cancelled) return;
        if (!artist) {
          setState({ status: "no-artist" });
          return;
        }

        const data = await getArtistAnalyticsDashboard(token, artist.id, days);
        if (!cancelled) {
          setState({ status: "ready", artist, data });
        }
      } catch (error) {
        if (!cancelled) {
          setState({
            status: "error",
            message: error instanceof Error ? error.message : t("analytics.loadFailed"),
          });
        }
      }
    }

    void loadIfActive();
    return () => {
      cancelled = true;
    };
  }, [days, token, t]);

  return (
    <AuthGate title={t("analytics.signIn")}>
      {state.status === "loading" ? (
        <ArtistAnalyticsDashboard status="loading" days={days} onDaysChange={setDays} />
      ) : null}
      {state.status === "error" ? (
        <ArtistAnalyticsDashboard
          status="error"
          days={days}
          message={state.message}
          onRetry={load}
          onDaysChange={setDays}
        />
      ) : null}
      {state.status === "no-artist" ? (
        <ArtistAnalyticsDashboard status="no-artist" days={days} onDaysChange={setDays} />
      ) : null}
      {state.status === "ready" ? (
        <>
          <ArtistAnalyticsDashboard
            status="ready"
            days={days}
            artistName={state.artist.displayName}
            data={state.data}
            platformFeeBps={platformFeeBps}
            onDaysChange={setDays}
          />
          <StakingOverview />
        </>
      ) : null}
    </AuthGate>
  );
}
