"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  listArtistReleases,
  listMyArtistClaims,
  searchArtistsForClaim,
  type ArtistSearchResult,
  type MyArtistClaim,
  type Release,
} from "../../lib/api";
import { ArtistClaimRequestPanel } from "./ArtistClaimRequestPanel";

type SelectedArtist = Pick<ArtistSearchResult, "id" | "displayName" | "imageUrl" | "canRequestClaim">;

export function ArtistClaimCenter({ token }: { token: string }) {
  const t = useTranslations("ArtistClaim");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ArtistSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [searchNonce, setSearchNonce] = useState(0);
  const [selected, setSelected] = useState<SelectedArtist | null>(null);
  const [releases, setReleases] = useState<Release[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState(false);
  const [claims, setClaims] = useState<MyArtistClaim[]>([]);
  const [claimsLoading, setClaimsLoading] = useState(true);
  const [claimsError, setClaimsError] = useState(false);

  const chooseArtist = (artist: SelectedArtist | null) => {
    setSelected(artist);
    setReleases([]);
    setCatalogError(false);
    setCatalogLoading(Boolean(artist));
  };

  useEffect(() => {
    let active = true;
    listMyArtistClaims(token)
      .then((items) => { if (active) setClaims(items); })
      .catch(() => { if (active) setClaimsError(true); })
      .finally(() => { if (active) setClaimsLoading(false); });
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setSearching(true);
      searchArtistsForClaim(token, term, 10).then((items) => {
        if (active) setResults(items);
      }).catch(() => {
        if (active) setSearchError(true);
      }).finally(() => { if (active) setSearching(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query, token, searchNonce]);

  useEffect(() => {
    if (!selected) return;
    let active = true;
    listArtistReleases(selected.id, token)
      .then((items) => { if (active) setReleases(items); })
      .catch(() => { if (active) setCatalogError(true); })
      .finally(() => { if (active) setCatalogLoading(false); });
    return () => { active = false; };
  }, [selected, token]);

  const latestClaim = selected ? claims.find((claim) => claim.artist.id === selected.id) ?? null : null;
  const showClaimPanel = selected?.canRequestClaim === true
    || latestClaim?.status === "pending"
    || latestClaim?.status === "approved";

  return (
    <section className="glass-panel artist-claim-center" aria-labelledby="artist-claim-center-heading">
      <h2 id="artist-claim-center-heading">{t("center.title")}</h2>
      <p className="analytics-muted">{t("center.lead")}</p>

      <div className="artist-claim-center__layout">
        <div>
          <label className="artist-claim-center__search" htmlFor="artist-claim-search">{t("center.find")}
            <input
              id="artist-claim-search"
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                chooseArtist(null);
                setResults([]);
                setSearching(false);
                setSearchError(false);
              }}
              placeholder={t("center.search")}
              autoComplete="off"
            />
          </label>
          {query.trim().length > 0 && query.trim().length < 2 && <p className="analytics-muted">{t("center.two")}</p>}
          {searching && <p role="status">{t("center.searching")}</p>}
          {searchError && <p role="alert">{t("center.searchFailed")}{" "}<button type="button" onClick={() => { setSearchError(false); setSearchNonce((value) => value + 1); }}>{t("tryAgain")}</button></p>}
          {!searching && !searchError && query.trim().length >= 2 && results.length === 0 && <p className="analytics-muted">{t("center.none")}</p>}
          {results.length > 0 && <ul className="artist-claim-center__results" aria-label={t("center.matching")}>
            {results.map((artist) => <li key={artist.id}>
              <button type="button" className={selected?.id === artist.id ? "is-selected" : ""} onClick={() => chooseArtist(artist)}>
                <strong>{artist.displayName}</strong>
                <span>{t("center.option", { id: artist.id.slice(-8), isCanRequestClaim: (artist.canRequestClaim) ? "yes" : "no" })}</span>
              </button>
            </li>)}
          </ul>}
        </div>

        <div>
          <h3>{t("center.yours")}</h3>
          {claimsLoading && <p role="status">{t("center.loading")}</p>}
          {claimsError && <p role="alert">{t("center.loadFailed")}</p>}
          {!claimsLoading && !claimsError && claims.length === 0 && <p className="analytics-muted">{t("center.empty")}</p>}
          {claims.length > 0 && <ul className="artist-claim-center__history">
            {claims.map((claim) => <li key={claim.artist.id}>
              <button type="button" onClick={() => chooseArtist(claim.artist)}>
                <strong>{claim.artist.displayName}</strong>
                <span>{t(`status.${claim.status}`)}</span>
              </button>
            </li>)}
          </ul>}
        </div>
      </div>

      {selected && <div className="artist-claim-center__selection" aria-live="polite">
        <h3>{t("center.selected", { displayName: selected.displayName })}</h3>
        <p className="analytics-muted">{t.rich("center.reference", { id: selected.id.slice(-8), link: (chunks) => <Link href={`/artist/${encodeURIComponent(selected.id)}`}>{chunks}</Link> })}</p>
        {catalogLoading && <p role="status">{t("center.loadingCatalog")}</p>}
        {catalogError && <p role="alert">{t("center.catalogFailed")}</p>}
        {!catalogLoading && !catalogError && releases.length === 0 && <p className="analytics-muted">{t("center.noReleases")}</p>}
        {!catalogLoading && !catalogError && releases.length > 0 && <ul className="artist-claim-center__releases">
          {releases.slice(0, 8).map((release) => <li key={release.id}>{release.title}{release.releaseDate ? ` · ${release.releaseDate.slice(0, 4)}` : ""}</li>)}
          {releases.length > 8 && <li>{t("center.more", { count: releases.length - 8 })}</li>}
        </ul>}
        {!catalogLoading && !catalogError && claimsLoading && <p role="status">{t("center.checking")}</p>}
        {!catalogLoading && !catalogError && claimsError && <p role="alert">{t("center.statusFailed")}</p>}
        {!catalogLoading && !catalogError && !claimsLoading && !claimsError && showClaimPanel && <ArtistClaimRequestPanel
          key={selected.id}
          artistId={selected.id}
          artistName={selected.displayName}
          token={token}
          claim={latestClaim}
          onSubmitted={(claim) => setClaims((previous) => [
            { status: claim.status, createdAt: claim.createdAt, reviewedAt: claim.reviewedAt,
              updatedAt: claim.createdAt,
              artist: { id: selected.id, displayName: selected.displayName, imageUrl: selected.imageUrl, canRequestClaim: selected.canRequestClaim === true } },
            ...previous.filter((item) => item.artist.id !== selected.id),
          ])}
        />}
        {!catalogLoading && !catalogError && !claimsLoading && !claimsError && !showClaimPanel && <p className="analytics-muted">{t("center.closed")}</p>}
      </div>}
    </section>
  );
}
