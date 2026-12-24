"use client";

import { formatRightsRoute } from "../../../lib/rightsRoute";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import AuthGate from "../../../components/auth/AuthGate";
import { useAuth } from "../../../components/auth/AuthProvider";
import { getArtistMe, getMyManagement, listMyReleases, type ArtistProfile, type Release, type Track } from "../../../lib/api";
import { useWebSockets, type ReleaseStatusUpdate, type TrackStatusUpdate } from "../../../hooks/useWebSockets";
import { AiDisclosureBadge } from "../../../components/content/AiDisclosureBadge";
import { ConfirmDialog } from "../../../components/ui/ConfirmDialog";
import { useToast } from "../../../components/ui/Toast";
import {
  createCatalogRequestGate,
  hasActiveCatalogProcessing,
  isTerminalReleaseStatus,
  patchReleaseStatus,
  patchTrackStatus,
  startCatalogPolling,
} from "./catalogRealtime";
import {
  ReleaseAvailabilityActions,
  ReleaseWithdrawnMarker,
  WITHDRAW_CONFIRM_CANCEL_LABEL,
  WITHDRAW_CONFIRM_CONFIRM_LABEL,
  createReleaseAvailabilityHandlers,
  isWithdrawnRelease,
  withdrawConfirmMessage,
  withdrawConfirmTitle,
} from "./releaseAvailability";
import type { Translator } from "../../../i18n/translator";
import { useKnownText } from "../../../i18n/CatalogProvider";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; artist: ArtistProfile | null; releases: Release[] }
  | { status: "no-artist" }
  | { status: "error" };

type CatalogTab = "releases" | "tracks";

type TrackRow = {
  track: Track;
  release: Release;
};

const DAY_OPTIONS = [7, 30, 90] as const;

export default function ArtistCatalogPage() {
  const t = useTranslations("ArtistCatalog");
  const { token } = useAuth();
  const { addToast } = useToast();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<CatalogTab>("releases");
  // The release waiting on the withdrawal confirmation, and the one whose
  // request is in flight (#1793).
  const [pendingWithdrawal, setPendingWithdrawal] = useState<Release | null>(null);
  const [busyReleaseId, setBusyReleaseId] = useState<string | null>(null);
  const [ownerReleaseIds, setOwnerReleaseIds] = useState<Set<string>>(new Set());
  const [requestGate] = useState(createCatalogRequestGate);
  const loadedTokenRef = useRef<string | null>(null);
  const releasesRef = useRef<Release[]>([]);

  const availability = useMemo(
    () =>
      createReleaseAvailabilityHandlers({
        token,
        addToast,
        setPending: setPendingWithdrawal,
        setBusyReleaseId,
        onUpdated: (updated) => {
          requestGate.invalidate();
          setState((prev) =>
            prev.status === "ready"
              ? {
                  ...prev,
                  releases: prev.releases.map((release) =>
                    release.id === updated.id ? { ...release, ...updated } : release,
                  ),
                }
              : prev,
          );
        },
      }, t),
    [token, addToast, requestGate, t],
  );

  const [loadAttempt, setLoadAttempt] = useState(0);

  const refreshCatalog = useCallback(async () => {
    if (!token || loadedTokenRef.current !== token) return;

    const requestId = requestGate.begin();
    try {
      const [listed, management] = await Promise.all([
        listMyReleases(token),
        getMyManagement(token).catch(() => null),
      ]);
      const releases = sortReleases(listed);
      if (!requestGate.isCurrent(requestId) || loadedTokenRef.current !== token) return;

      releasesRef.current = releases;
      if (management) setOwnerReleaseIds(new Set(management.ownedReleases.map((release) => release.id)));
      setState((previous) =>
        previous.status === "ready" ? { ...previous, releases } : previous,
      );
    } catch {
      // Background refreshes are best effort. Keep the current catalog visible
      // and let the next poll, socket event, or focus refresh try again.
    }
  }, [requestGate, token]);

  const handleReleaseStatusUpdate = useCallback((update: ReleaseStatusUpdate) => {
    const current = releasesRef.current;
    if (!current.some((release) => release.id === update.releaseId)) return;

    const releases = patchReleaseStatus(current, update);
    if (releases === current) return;

    requestGate.invalidate();
    releasesRef.current = releases;
    setState((previous) =>
      previous.status === "ready"
        ? { ...previous, releases: patchReleaseStatus(previous.releases, update) }
        : previous,
    );

    if (isTerminalReleaseStatus(update.status)) void refreshCatalog();
  }, [refreshCatalog, requestGate]);

  const handleTrackStatusUpdate = useCallback((update: TrackStatusUpdate) => {
    const current = releasesRef.current;
    const releases = patchTrackStatus(current, update);
    if (releases === current) return;

    requestGate.invalidate();
    releasesRef.current = releases;
    setState((previous) =>
      previous.status === "ready"
        ? { ...previous, releases: patchTrackStatus(previous.releases, update) }
        : previous,
    );
  }, [requestGate]);

  useWebSockets(handleReleaseStatusUpdate, undefined, handleTrackStatusUpdate);

  useEffect(() => {
    let cancelled = false;
    const requestId = requestGate.begin();
    loadedTokenRef.current = null;
    releasesRef.current = [];

    async function load() {
      setState({ status: "loading" });
      if (!token) return;

      const isCurrentRequest = () =>
        !cancelled && requestGate.isCurrent(requestId);

      try {
        const [artist, management] = await Promise.all([
          getArtistMe(token),
          getMyManagement(token).catch(() => null),
        ]);
        if (!isCurrentRequest()) return;
        const releases = await listMyReleases(token);
        if (!isCurrentRequest()) return;
        if (!artist && releases.length === 0) {
          setState({ status: "no-artist" });
          return;
        }

        const sortedReleases = sortReleases(releases);
        loadedTokenRef.current = token;
        releasesRef.current = sortedReleases;
        setOwnerReleaseIds(new Set(management?.ownedReleases.map((release) => release.id) ?? []));
        setState({ status: "ready", artist, releases: sortedReleases });
      } catch (error) {
        console.error("Failed to load the artist catalog:", error);
        if (isCurrentRequest()) setState({ status: "error" });
      }
    }

    void load();
    return () => {
      cancelled = true;
      requestGate.invalidate();
      if (loadedTokenRef.current === token) loadedTokenRef.current = null;
    };
  }, [requestGate, token, loadAttempt]);

  useEffect(() => {
    releasesRef.current = state.status === "ready" ? state.releases : [];
  }, [state]);

  const shouldPoll = state.status === "ready" && hasActiveCatalogProcessing(state.releases);

  useEffect(
    () => startCatalogPolling(shouldPoll, refreshCatalog),
    [shouldPoll, refreshCatalog],
  );

  useEffect(() => {
    if (state.status !== "ready" || !token) return;

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refreshCatalog();
    };

    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [refreshCatalog, state.status, token]);

  return (
    <AuthGate title={t("signIn")}>
      <main className="analytics-container" style={{ padding: "4px 0" }}>
        <header className="analytics-header-section">
          <div className="analytics-title-row">
            <div>
              <p className="artist-analytics-eyebrow" style={{ fontSize: "12px", margin: "0 0 4px" }}>
                {t("title")}
              </p>
              <h1 style={{ margin: 0 }}>
                {state.status === "ready" ? state.artist?.displayName ?? t("managed") : t("managed")}
              </h1>
            </div>
            <div className="artist-catalog-actions" style={{ display: "flex", gap: "12px" }}>
              <Link href="/artist/management" className="wallet-connect-btn" style={{ padding: "8px 20px" }}>
                {t("manageAccess")}
              </Link>
              <Link href="/artist/upload" className="wallet-connect-btn" style={{ padding: "8px 20px" }}>
                {t("upload")}
              </Link>
              <Link
                href="/artist/analytics"
                className="wallet-connect-btn"
                style={{
                  padding: "8px 20px",
                  background: "rgba(255, 255, 255, 0.03)",
                  border: "1px solid rgba(255, 255, 255, 0.06)",
                  color: "var(--r-on-surface)",
                }}
              >
                {t("analytics")}
              </Link>
            </div>
          </div>
        </header>

        {state.status === "loading" ? <LoadingCatalog /> : null}
        {state.status === "error" ? <ErrorCatalog onRetry={() => setLoadAttempt((attempt) => attempt + 1)} /> : null}
        {state.status === "no-artist" ? <NoArtistCatalog /> : null}
        {state.status === "ready" && state.releases.length === 0 ? <EmptyCatalog /> : null}
        {state.status === "ready" && state.releases.length > 0 ? (
          <ReadyCatalog
            releases={state.releases}
            ownerReleaseIds={ownerReleaseIds}
            query={query}
            onQueryChange={setQuery}
            tab={tab}
            onTabChange={setTab}
            busyReleaseId={busyReleaseId}
            onWithdraw={availability.requestWithdraw}
            onRestore={(release) => void availability.restore(release)}
          />
        ) : null}

        <ConfirmDialog
          isOpen={pendingWithdrawal !== null}
          title={pendingWithdrawal ? withdrawConfirmTitle(pendingWithdrawal, t) : ""}
          message={pendingWithdrawal ? withdrawConfirmMessage(pendingWithdrawal, t) : ""}
          confirmLabel={t(WITHDRAW_CONFIRM_CONFIRM_LABEL)}
          cancelLabel={t(WITHDRAW_CONFIRM_CANCEL_LABEL)}
          variant="warning"
          onConfirm={async () => {
            if (!pendingWithdrawal) return;
            const done = await availability.confirmWithdraw(pendingWithdrawal);
            // Throwing is how the shared dialog learns the attempt is over and
            // hands the artist their buttons back after a failure.
            if (!done) throw new Error("withdrawal failed");
          }}
          onCancel={availability.cancelWithdraw}
        />
      </main>
    </AuthGate>
  );
}

function ReadyCatalog({
  releases,
  ownerReleaseIds,
  query,
  onQueryChange,
  tab,
  onTabChange,
  busyReleaseId,
  onWithdraw,
  onRestore,
}: {
  releases: Release[];
  ownerReleaseIds: Set<string>;
  query: string;
  onQueryChange: (query: string) => void;
  tab: CatalogTab;
  onTabChange: (tab: CatalogTab) => void;
  busyReleaseId: string | null;
  onWithdraw: (release: Release) => void;
  onRestore: (release: Release) => void;
}) {
  const t = useTranslations("ArtistCatalog");
  const tLabels = useTranslations("Labels");
  const tracks = useMemo(() => flattenTracks(releases), [releases]);
  const filteredReleases = useMemo(() => filterReleases(releases, query), [releases, query]);
  const filteredTracks = useMemo(() => filterTracks(tracks, query), [tracks, query]);
  const readyCount = releases.filter((release) => release.status === "ready" || release.status === "published").length;
  const stemCount = tracks.reduce((total, row) => total + (row.track.stems?.length ?? 0), 0);

  return (
    <>
      <section className="artist-catalog-summary" aria-label={t("summary")}>
        <CatalogMetric label={t("releases")} value={releases.length} detail={t("readyCount", { count: readyCount })} />
        <CatalogMetric label={t("tracks")} value={tracks.length} detail={t("resourceCount", { count: stemCount })} />
        <CatalogMetric label={t("rightsReady")} value={countMarketplaceReady(releases)} detail={t("marketRoute")} />
        <CatalogMetric label={t("latest")} value={formatRelativeDate(latestReleaseTime(releases), t, tLabels)} detail={t("catalogUpdate")} />
      </section>

      <section className="artist-catalog-controls" aria-label={t("controls")} style={{ display: "flex", gap: "16px", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", margin: "12px 0 4px" }}>
        <div className="artist-catalog-search" style={{ border: "1px solid rgba(255,255,255,0.06)", borderRadius: "20px", display: "flex", alignItems: "center", gap: "8px", padding: "8px 16px", background: "rgba(255,255,255,0.02)", width: "380px" }}>
          <span className="ms-icon" style={{ opacity: 0.4 }} aria-hidden>search</span>
          <input
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={t("search")}
            style={{ background: "transparent", border: "none", outline: "none", color: "var(--r-on-surface)", fontSize: "14px", width: "100%" }}
          />
        </div>
        <div className="date-selector-pill-row" aria-label={t("view")}>
          <button
            type="button"
            className={`date-selector-pill ${tab === "releases" ? "active" : ""}`}
            onClick={() => onTabChange("releases")}
          >
            {t("releases")}
          </button>
          <button
            type="button"
            className={`date-selector-pill ${tab === "tracks" ? "active" : ""}`}
            onClick={() => onTabChange("tracks")}
          >
            {t("tracks")}
          </button>
        </div>
      </section>

      {tab === "releases" ? (
        <div className="premium-table-wrapper">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
            <h2 style={{ margin: 0, fontSize: "18px" }}>{t("releases")}</h2>
            <div className="chart-card-header-badge">{t("shownReleases", { count: filteredReleases.length })}</div>
          </div>
          <ReleaseInventory
            releases={filteredReleases}
            ownerReleaseIds={ownerReleaseIds}
            busyReleaseId={busyReleaseId}
            onWithdraw={onWithdraw}
            onRestore={onRestore}
          />
        </div>
      ) : (
        <div className="premium-table-wrapper">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
            <h2 style={{ margin: 0, fontSize: "18px" }}>{t("tracks")}</h2>
            <div className="chart-card-header-badge">{t("shownTracks", { count: filteredTracks.length })}</div>
          </div>
          <TrackInventory rows={filteredTracks} />
        </div>
      )}
    </>
  );
}

function CatalogMetric({ label, value, detail }: { label: string; value: number | string; detail: string }) {
  let icon = "💿";
  if (label.toLowerCase().includes("track")) icon = "🎵";
  else if (label.toLowerCase().includes("rights")) icon = "🛡️";
  else if (label.toLowerCase().includes("latest")) icon = "⏱️";

  return (
    <div className="premium-kpi-card human-context">
      <div className="kpi-header">
        <span className="kpi-label">{label}</span>
        <div className="kpi-icon-glow">{icon}</div>
      </div>
      <div className="kpi-value-mono" style={{ textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>
        {typeof value === "number" ? formatNumber(value) : value}
      </div>
      <div className="kpi-subtitle-trend">
        <span>{detail}</span>
      </div>
    </div>
  );
}

function ArtworkThumbnail({ src, title, fallbackChar }: { src?: string | null; title: string; fallbackChar: string }) {
  const [error, setError] = useState(false);

  if (src && !error) {
    return (
      <img
        src={src}
        alt={title}
        onError={() => setError(true)}
        style={{
          width: "36px",
          height: "36px",
          borderRadius: "6px",
          objectFit: "cover",
          border: "1px solid rgba(255, 255, 255, 0.08)",
          boxShadow: "0 4px 10px rgba(0, 0, 0, 0.3)",
          background: "rgba(255, 255, 255, 0.02)",
        }}
      />
    );
  }

  return (
    <div
      style={{
        width: "36px",
        height: "36px",
        borderRadius: "6px",
        background: "linear-gradient(135deg, rgba(255, 255, 255, 0.05) 0%, rgba(255, 255, 255, 0.01) 100%)",
        border: "1px solid rgba(255, 255, 255, 0.08)",
        boxShadow: "0 4px 10px rgba(0, 0, 0, 0.2)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: "14px",
        color: "var(--r-on-surface-muted)",
      }}
    >
      {fallbackChar}
    </div>
  );
}

function ReleaseInventory({
  releases,
  ownerReleaseIds,
  busyReleaseId,
  onWithdraw,
  onRestore,
}: {
  releases: Release[];
  ownerReleaseIds: Set<string>;
  busyReleaseId: string | null;
  onWithdraw: (release: Release) => void;
  onRestore: (release: Release) => void;
}) {
  const t = useTranslations("ArtistCatalog");
  const tLabels = useTranslations("Labels");
  if (releases.length === 0) {
    return <p className="analytics-muted" style={{ textAlign: "center", padding: "40px 0", opacity: 0.5 }}>{t("noReleases")}</p>;
  }

  return (
    <table className="premium-table">
      <thead>
        <tr>
          <th>{t("column.release")}</th>
          <th>{t("column.credit")}</th>
          <th>{t("column.status")}</th>
          <th style={{ textAlign: "right" }}>{t("column.tracks")}</th>
          <th style={{ textAlign: "right" }}>{t("column.resources")}</th>
          <th>{t("column.rights")}</th>
          <th>{t("column.updated")}</th>
          <th>{t("column.streaming")}</th>
        </tr>
      </thead>
      <tbody>
        {releases.map((release) => (
          <tr key={release.id}>
            <td style={{ fontWeight: 600 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <ArtworkThumbnail src={release.artworkUrl} title={release.title} fallbackChar="💿" />
                <Link href={`/release/${release.id}`} className="artist-catalog-title-link" style={{ color: "var(--r-on-surface)" }}>
                  {release.title}
                </Link>
                <AiDisclosureBadge disclosure={release.aiDisclosure} />
              </div>
            </td>
            <td>{release.primaryArtist || release.artist?.displayName || t("unknown")}</td>
            <td>
              {isWithdrawnRelease(release) ? (
                <ReleaseWithdrawnMarker release={release} />
              ) : (
                <StatusPill status={release.status} />
              )}
            </td>
            <td className="premium-table-cell-mono" style={{ textAlign: "right" }}>{formatNumber(release.tracks?.length ?? 0)}</td>
            <td className="premium-table-cell-mono" style={{ textAlign: "right" }}>{formatNumber(releaseResourceCount(release))}</td>
            <td><RightsBadge route={release.rightsRoute} /></td>
            <td className="premium-table-cell-mono">{formatRelativeDate(releaseTime(release), t, tLabels)}</td>
            <td>
              {ownerReleaseIds.has(release.id) ? <ReleaseAvailabilityActions
                release={release}
                busy={busyReleaseId === release.id}
                onWithdraw={onWithdraw}
                onRestore={onRestore}
              /> : <span className="analytics-muted">{t("viewOnly")}</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TrackInventory({ rows }: { rows: TrackRow[] }) {
  const t = useTranslations("ArtistCatalog");
  if (rows.length === 0) {
    return <p className="analytics-muted" style={{ textAlign: "center", padding: "40px 0", opacity: 0.5 }}>{t("noTracks")}</p>;
  }

  return (
    <table className="premium-table">
      <thead>
        <tr>
          <th>{t("column.track")}</th>
          <th>{t("column.release")}</th>
          <th>{t("column.credit")}</th>
          <th>{t("column.status")}</th>
          <th style={{ textAlign: "right" }}>{t("column.resources")}</th>
          <th>{t("column.rights")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ track, release }) => (
          <tr key={`${release.id}:${track.id}`}>
            <td style={{ fontWeight: 600 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <ArtworkThumbnail src={release.artworkUrl} title={track.title} fallbackChar="🎵" />
                <Link href={`/release/${release.id}`} className="artist-catalog-title-link" style={{ color: "var(--r-on-surface)" }}>
                  {track.title}
                </Link>
                <AiDisclosureBadge disclosure={track.aiDisclosure} />
              </div>
            </td>
            <td>{release.title}</td>
            <td>{track.artist || release.primaryArtist || release.artist?.displayName || t("unknown")}</td>
            <td><StatusPill status={track.processingStatus || release.status} /></td>
            <td className="premium-table-cell-mono" style={{ textAlign: "right" }}>{formatNumber(track.stems?.length ?? 0)}</td>
            <td><RightsBadge route={track.rightsRoute || release.rightsRoute} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function StatusPill({ status }: { status?: string | null }) {
  const t = useTranslations("ArtistCatalog");
  const norm = status?.toLowerCase();
  let badgeClass = "pending";
  if (norm === "ready" || norm === "published" || norm === "complete") {
    badgeClass = "active";
  } else if (norm === "failed" || norm === "blocked") {
    badgeClass = "slashed";
  }
  return <span className={`status-capsule-badge ${badgeClass}`} style={{ fontSize: "10px", padding: "2px 8px" }}>{formatStatus(status, t)}</span>;
}

function RightsBadge({ route }: { route?: string | null }) {
  const say = useKnownText();
  return <span className="status-capsule-badge inactive" style={{ fontSize: "10px", padding: "2px 8px" }}>{say(formatRightsRoute(route))}</span>;
}

function LoadingCatalog() {
  const t = useTranslations("ArtistCatalog");
  return (
    <div className="analytics-skeleton" style={{ padding: "80px", textAlign: "center", opacity: 0.5 }}>
      <span className="aid-spinner" style={{ marginBottom: "16px" }} />
      <div>{t("loading")}</div>
    </div>
  );
}

/** A new artist's first visit: nothing to search or count yet, one thing to do. */
function EmptyCatalog() {
  const t = useTranslations("ArtistCatalog");
  return (
    <section className="premium-table-wrapper" style={{ textAlign: "center", padding: "40px" }}>
      <h2 style={{ fontSize: "20px", margin: 0 }}>{t("emptyTitle")}</h2>
      <p style={{ opacity: 0.7, fontSize: "14px", margin: "8px 0 0" }}>{t("emptyBody")}</p>
      <Link className="wallet-connect-btn" href="/artist/upload" style={{ display: "inline-block", marginTop: "16px", padding: "8px 24px" }}>
        {t("emptyUpload")}
      </Link>
    </section>
  );
}

function ErrorCatalog({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations("ArtistCatalog");
  const tCommon = useTranslations("Common");
  return (
    <section className="premium-table-wrapper" style={{ textAlign: "center", padding: "40px" }} role="alert">
      <h2 style={{ fontSize: "20px", margin: 0 }}>{t("unavailableTitle")}</h2>
      <p style={{ opacity: 0.7, fontSize: "14px", margin: "8px 0 16px" }}>{t("unavailableBody")}</p>
      <button type="button" className="wallet-connect-btn" style={{ padding: "8px 24px" }} onClick={onRetry}>{tCommon("tryAgain")}</button>
    </section>
  );
}

function NoArtistCatalog() {
  const t = useTranslations("ArtistCatalog");
  return (
    <section className="premium-table-wrapper" style={{ textAlign: "center", padding: "40px" }}>
      <h2 style={{ fontSize: "20px", margin: 0 }}>{t("noProfileTitle")}</h2>
      <p style={{ opacity: 0.7, fontSize: "14px", margin: "8px 0 0" }}>{t("noProfileBody")}</p>
      <Link className="wallet-connect-btn" href="/artist/onboarding" style={{ display: "inline-block", marginTop: "16px", padding: "8px 24px" }}>
        {t("openSetup")}
      </Link>
    </section>
  );
}

function sortReleases(releases: Release[]) {
  return [...releases].sort((left, right) => releaseTime(right) - releaseTime(left));
}

function flattenTracks(releases: Release[]): TrackRow[] {
  return releases.flatMap((release) => (release.tracks ?? []).map((track) => ({ release, track })));
}

function filterReleases(releases: Release[], query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return releases;
  return releases.filter((release) =>
    [
      release.title,
      release.primaryArtist,
      release.artist?.displayName,
      release.status,
      release.genre,
      release.rightsRoute,
    ].some((value) => value?.toLowerCase().includes(normalized)),
  );
}

function filterTracks(rows: TrackRow[], query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return rows;
  return rows.filter(({ track, release }) =>
    [
      track.title,
      track.artist,
      track.processingStatus,
      track.rightsRoute,
      release.title,
      release.primaryArtist,
      release.artist?.displayName,
      release.status,
      release.genre,
    ].some((value) => value?.toLowerCase().includes(normalized)),
  );
}

function releaseResourceCount(release: Release) {
  return (release.tracks ?? []).reduce((total, track) => total + 1 + (track.stems?.length ?? 0), 0);
}

function countMarketplaceReady(releases: Release[]) {
  return releases.filter((release) => release.rightsRoute === "STANDARD_ESCROW" || release.rightsRoute === "TRUSTED_FAST_PATH").length;
}

function latestReleaseTime(releases: Release[]) {
  return releases.reduce((latest, release) => Math.max(latest, releaseTime(release)), 0);
}

function releaseTime(release: Release) {
  return Date.parse(release.createdAt || release.releaseDate || "") || 0;
}


// Fixed formatStatus helper to map ready/published/complete consistently
function formatStatus(status: string | null | undefined, t: Translator<"ArtistCatalog">) {
  if (!status) return t("unknown");
  const norm = status.toLowerCase();
  if (norm === "ready" || norm === "published" || norm === "complete") return t("status.active");
  if (norm === "failed") return t("status.failed");
  if (norm === "blocked") return t("status.blocked");
  return status.split(/[_\s-]+/).map(capitalize).join(" ");
}

function statusClass(status?: string | null) {
  const normalized = status?.toLowerCase();
  if (normalized === "ready" || normalized === "published" || normalized === "complete") return "ready";
  if (normalized === "failed" || normalized === "blocked") return "blocked";
  return "pending";
}

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function formatRelativeDate(timestamp: number, t: Translator<"ArtistCatalog">, tLabels: Translator<"Labels">) {
  if (!timestamp) return t("none");
  const diffMs = Date.now() - timestamp;
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diffMs < hour) return tLabels("age.minutes", { count: Math.max(1, Math.floor(diffMs / minute)) });
  if (diffMs < day) return tLabels("age.hours", { count: Math.floor(diffMs / hour) });
  return tLabels("age.days", { count: Math.floor(diffMs / day) });
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(value);
}
