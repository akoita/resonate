"use client";

import { withoutReplacedFiles } from "../../../../lib/catalogSwaps";
import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { listPublishedReleases, type Release } from "../../../../lib/api";
import { Button } from "../../../../components/ui/Button";
import { Card } from "../../../../components/ui/Card";
import { libraryArtistHref, publicReleaseHref } from "../../../../lib/artistRoutes";
import { listTracks } from "../../../../lib/localLibrary";
import { libraryArtistNameForCatalogCredit } from "../../../../lib/libraryNavigation";
import { catalogArtistPlaybackTracks } from "../../../../lib/catalogArtistPlayback";
import { usePlayer } from "../../../../lib/playerContext";
import { QueueActionsButton } from "../../../../components/player/QueueActionsButton";
import { ArtistCampaignLink } from "../../../../components/shows/ArtistCampaignLink";
import { CollectionPlayButton } from "../../../../components/player/CollectionPlayButton";

function getReleaseYear(release: Release) {
  return release.releaseDate ? new Date(release.releaseDate).getFullYear() : "";
}

export default function CatalogArtistPage() {
  const t = useTranslations("CatalogArtist");
  const tLabels = useTranslations("Labels");
  const params = useParams();
  const router = useRouter();
  const { playQueue } = usePlayer();
  const artistName = typeof params.name === "string" ? decodeURIComponent(params.name) : "";
  const [catalogState, setCatalogState] = useState<{
    artistName: string;
    releases: Release[];
  }>({ artistName: "", releases: [] });
  const [libraryArtistName, setLibraryArtistName] = useState<string | null>(null);

  useEffect(() => {
    if (!artistName) return;

    let cancelled = false;

    listPublishedReleases(100, artistName)
      .then((items) => {
        if (!cancelled) setCatalogState({ artistName, releases: items });
      })
      .catch(() => {
        if (!cancelled) setCatalogState({ artistName, releases: [] });
      });
    listTracks()
      .then((tracks) => {
        if (cancelled) return;
        setLibraryArtistName(libraryArtistNameForCatalogCredit(artistName, withoutReplacedFiles(tracks)));
      })
      .catch(() => {
        if (!cancelled) setLibraryArtistName(null);
      });

    return () => {
      cancelled = true;
    };
  }, [artistName]);

  const loading = catalogState.artistName !== artistName;
  const releases = useMemo(
    () => loading ? [] : catalogState.releases,
    [catalogState.releases, loading],
  );
  const releaseCount = releases.length;
  const trackCount = releases.reduce((sum, release) => sum + (release.tracks?.length ?? 0), 0);
  const playbackTracks = useMemo(() => catalogArtistPlaybackTracks(releases), [releases]);
  const heroArtwork = releases.find((release) => release.artworkUrl)?.artworkUrl;

  return (
    <div className="page-container artist-page">
      <div className="artist-hero glass-panel">
        <Button variant="ghost" className="back-btn" onClick={() => router.push("/catalog?view=artists")}>
          {t("back")}
        </Button>
        <div className="artist-hero-content">
          {heroArtwork ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={heroArtwork} alt="" className="artist-avatar-lg" />
          ) : (
            <div className="artist-avatar-lg placeholder-avatar">
              {artistName?.[0]?.toUpperCase() || "A"}
            </div>
          )}
          <div className="artist-info">
            <div className="flex items-center gap-3 mb-3">
              <span className="artist-label mb-0">{t("artist")}</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-white/10 text-gray-400 border border-white/10">
                {t("credit")}
              </span>
            </div>
            <h1 className="artist-name-lg text-gradient">
              {artistName || tLabels("unknownArtist")}
            </h1>
            <p className="artist-stats">
              {loading
                ? t("loading")
                : tLabels("count.releases", { count: releaseCount })}
              {!loading && trackCount > 0
                ? ` • ${tLabels("count.tracks", { count: trackCount })}`
                : ""}
            </p>
            {playbackTracks.length > 0 || libraryArtistName ? (
              <div className="library-artist-actions">
                {playbackTracks.length > 0 ? (
                  <>
                    <CollectionPlayButton
                      trackIds={playbackTracks.map((track) => track.id)}
                      collectionName={artistName}
                      onPlay={() => void playQueue(playbackTracks, 0)}
                      label={t("playAll")}
                    />
                    <QueueActionsButton
                      tracks={playbackTracks}
                      label={t("queueArtist")}
                      nextLabel={t("playNext")}
                    />
                  </>
                ) : null}
                {libraryArtistName ? (
                  <Button
                    variant="ghost"
                    onClick={() => router.push(libraryArtistHref(libraryArtistName))}
                  >
                    {t("openLibrary")}
                  </Button>
                ) : null}
              </div>
            ) : null}
            {artistName ? <ArtistCampaignLink artistName={artistName} /> : null}
          </div>
        </div>
      </div>

      {(releases.length > 0 || loading) && (
        <>
          <div className="section-header border-b border-white/10 pb-4 mb-6">
            <div className="flex items-center gap-3">
              <span className="ms-icon" aria-hidden>public</span>
              <div>
                <h2 className="text-xl font-bold">{t("releases")}</h2>
                <p className="text-sm text-gray-400 mt-1">{t("releasesHint")}</p>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="loading-spinner">{t("loadingShort")}</div>
          ) : (
            <div className="releases-grid">
              {releases.map((release) => (
                <Card
                  key={release.id}
                  title={release.title}
                  image={release.artworkUrl || undefined}
                  variant="standard"
                  onClick={() => router.push(publicReleaseHref(release.id))}
                >
                  <div className="card-meta">
                    <span className="card-type">{release.type}</span>
                    <span className="card-year">· {getReleaseYear(release)}</span>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </>
      )}

      {!loading && releases.length === 0 && (
        <div className="empty-state">
          <h3>{t("noneTitle")}</h3>
          <p className="text-sm text-gray-400">
            {t("none")}
          </p>
        </div>
      )}
    </div>
  );
}
