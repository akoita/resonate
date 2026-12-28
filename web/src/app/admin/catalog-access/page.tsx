"use client";

import { useCallback, useEffect, useState } from "react";
import AuthGate from "../../../components/auth/AuthGate";
import { useAuth } from "../../../components/auth/AuthProvider";
import {
  decideCatalogAccess,
  listCatalogAccessRequests,
  listCatalogVisibilityArtists,
  listRestrictedReleases,
  setAllArtistsCatalogVisibility,
  setArtistCatalogVisibility,
  setReleaseOpenToEveryone,
  type AdminCatalogAccessRequest,
  type AdminCatalogArtist,
  type AdminRestrictedRelease,
  type CatalogAccessStatus,
  type CatalogVisibility,
} from "../../../lib/api";
import { onNotificationArrived } from "../../../lib/notificationEvents";
import styles from "../invitations/invitations.module.css";

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString() : "—";
}

const STATUS_LABEL: Record<CatalogAccessStatus, string> = {
  none: "No request",
  requested: "Waiting",
  approved: "Approved",
  declined: "Declined",
  revoked: "Revoked",
};

/**
 * #2836: who sees restricted artists. Answer access requests, and choose which
 * artists only approved accounts see. Admins only; the server enforces it.
 */
function CatalogAccess() {
  const { token, role } = useAuth();
  const allowed = role === "admin";
  const [requests, setRequests] = useState<AdminCatalogAccessRequest[]>([]);
  const [artists, setArtists] = useState<AdminCatalogArtist[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [releases, setReleases] = useState<AdminRestrictedRelease[]>([]);
  const [filter, setFilter] = useState("");
  const [releaseFilter, setReleaseFilter] = useState("");

  const refresh = useCallback(async () => {
    if (!token) return;
    const [rows, list, held] = await Promise.all([
      listCatalogAccessRequests(token),
      listCatalogVisibilityArtists(token),
      listRestrictedReleases(token),
    ]);
    setRequests(rows);
    setArtists(list);
    setReleases(held);
  }, [token]);

  useEffect(() => {
    if (!token || !allowed) return;
    refresh().catch((caught: unknown) => setError(messageOf(caught)));
  }, [token, allowed, refresh]);

  // New requests appear without a reload: when the bell receives a catalog
  // access notice, and when the admin comes back to the tab.
  useEffect(() => {
    if (!token || !allowed) return;
    const reload = () => { refresh().catch((caught: unknown) => setError(messageOf(caught))); };
    const onVisible = () => { if (document.visibilityState === "visible") reload(); };
    const stop = onNotificationArrived(["catalog_access_requested"], reload);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [token, allowed, refresh]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await work();
      await refresh();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  const setAll = (visibility: CatalogVisibility) => {
    if (!token) return;
    void run(async () => {
      const result = await setAllArtistsCatalogVisibility(token, visibility);
      setNotice(
        visibility === "restricted"
          ? `${result.updated} artists are now shown to approved accounts only. Artists created from now on stay open.`
          : `${result.updated} artists are now open to everyone.`,
      );
    });
  };

  if (!allowed) {
    return <p className={styles.note}>This page is for admins.</p>;
  }

  const waiting = requests.filter((row) => row.status === "requested");
  const restrictedCount = artists.filter((artist) => artist.visibility === "restricted").length;
  const shownArtists = artists.filter((artist) =>
    artist.displayName.toLowerCase().includes(filter.trim().toLowerCase()),
  );

  const releaseNeedle = releaseFilter.trim().toLowerCase();
  const shownReleases = releases.filter((release) =>
    `${release.title} ${release.creditedArtist ?? ""} ${release.account}`.toLowerCase().includes(releaseNeedle),
  );
  const openReleaseCount = releases.filter((release) => release.open).length;

  return (
    <div className={styles.page}>
      <header>
        <h1 className={styles.title}>Catalog access</h1>
        <p className={styles.note}>
          A restricted artist&apos;s music is shown only to approved accounts, admins and operators, and the
          artist&apos;s own account. Everyone else sees the open catalog. {restrictedCount} of {artists.length} artists
          are restricted.
        </p>
      </header>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {notice ? <p className={styles.note} role="status">{notice}</p> : null}

      <section className={styles.card} aria-labelledby="access-requests">
        <h2 id="access-requests" className={styles.heading}>Requests ({waiting.length} waiting)</h2>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr><th>Account</th><th>Asked</th><th>State</th><th>Answered</th><th /></tr>
            </thead>
            <tbody>
              {requests.length === 0 ? (
                <tr><td colSpan={5}>No requests yet.</td></tr>
              ) : null}
              {requests.map((row) => (
                <tr key={row.userId}>
                  <td>
                    {row.displayName ?? row.email ?? "Account"}
                    <br />
                    <code title={row.userId}>{row.userId.length > 16 ? `${row.userId.slice(0, 10)}…${row.userId.slice(-4)}` : row.userId}</code>
                  </td>
                  <td>{formatDate(row.requestedAt)}</td>
                  <td>{STATUS_LABEL[row.status]}</td>
                  <td>{formatDate(row.decidedAt)}</td>
                  <td className={styles.actions}>
                    {row.status !== "approved" ? (
                      <button type="button" disabled={busy} onClick={() => token && void run(async () => { await decideCatalogAccess(token, row.userId, "approve"); })}>
                        Approve
                      </button>
                    ) : (
                      <button type="button" disabled={busy} onClick={() => token && void run(async () => { await decideCatalogAccess(token, row.userId, "revoke"); })}>
                        Revoke
                      </button>
                    )}
                    {row.status === "requested" ? (
                      <button type="button" disabled={busy} onClick={() => token && void run(async () => { await decideCatalogAccess(token, row.userId, "decline"); })}>
                        Decline
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={styles.card} aria-labelledby="artist-visibility">
        <div className={styles.sectionHeader}>
          <h2 id="artist-visibility" className={styles.heading}>Artists</h2>
          <div className={styles.actions}>
            <button type="button" disabled={busy || artists.length === 0} onClick={() => setAll("restricted")}>
              Restrict all current artists
            </button>
            <button type="button" disabled={busy || restrictedCount === 0} onClick={() => setAll("public")}>
              Open all
            </button>
          </div>
        </div>
        <label className={styles.note}>
          Find an artist{" "}
          <input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} />
        </label>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr><th>Artist</th><th>Releases</th><th>Shown to</th><th /></tr>
            </thead>
            <tbody>
              {shownArtists.map((artist) => (
                <tr key={artist.artistId}>
                  <td>{artist.displayName}</td>
                  <td>{artist.releases}</td>
                  <td>{artist.visibility === "restricted" ? "Approved accounts" : "Everyone"}</td>
                  <td>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        token &&
                        void run(async () => {
                          await setArtistCatalogVisibility(
                            token,
                            artist.artistId,
                            artist.visibility === "restricted" ? "public" : "restricted",
                          );
                        })
                      }
                    >
                      {artist.visibility === "restricted" ? "Open" : "Restrict"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={styles.card} aria-labelledby="release-visibility">
        <h2 id="release-visibility" className={styles.heading}>
          Releases of restricted artists ({openReleaseCount} open to everyone)
        </h2>
        <p className={styles.note}>
          Open one release to show it, its tracks and its stems to everyone. The artist and their other releases stay
          restricted.
        </p>
        <label className={styles.note}>
          Find a release{" "}
          <input type="search" value={releaseFilter} onChange={(event) => setReleaseFilter(event.target.value)} />
        </label>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr><th>Release</th><th>Credited artist</th><th>Uploaded by</th><th>Shown to</th><th /></tr>
            </thead>
            <tbody>
              {shownReleases.length === 0 ? (
                <tr><td colSpan={5}>{releases.length === 0 ? "No artist is restricted." : "No release matches."}</td></tr>
              ) : null}
              {shownReleases.map((release) => (
                <tr key={release.releaseId}>
                  <td>{release.title}</td>
                  <td>{release.creditedArtist ?? "—"}</td>
                  <td>{release.account}</td>
                  <td>{release.open ? "Everyone" : "Approved accounts"}</td>
                  <td>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`${release.open ? "Close" : "Open to everyone"}: ${release.title}`}
                      onClick={() =>
                        token &&
                        void run(async () => {
                          await setReleaseOpenToEveryone(token, release.releaseId, !release.open);
                        })
                      }
                    >
                      {release.open ? "Close" : "Open to everyone"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default function AdminCatalogAccessPage() {
  return (
    <AuthGate title="Sign in with an admin account to manage catalog access.">
      <CatalogAccess />
    </AuthGate>
  );
}
