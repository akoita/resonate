"use client";

import { withoutReplacedFiles } from "../../../../lib/catalogSwaps";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  libraryAlbumHref,
  libraryArtistHref,
  libraryArtistCatalogHref,
  libraryArtistsHref,
  sharedLibraryReleaseId,
} from "../../../../lib/artistRoutes";
import AuthGate from "../../../../components/auth/AuthGate";
import { Button } from "../../../../components/ui/Button";
import { TrackActionMenu } from "../../../../components/ui/TrackActionMenu";
import { QueueActionsButton } from "../../../../components/player/QueueActionsButton";
import { useAddToPlaylist } from "../../../../components/library/useAddToPlaylist";
import { usePlayer } from "../../../../lib/playerContext";
import { useQueueActions } from "../../../../lib/useQueueActions";
import { getArtworkUrl, listTracks, type LocalTrack } from "../../../../lib/localLibrary";
import { AddToPlaylistIcon } from "../../../../components/ui/MenuIcons";
import { CollectionPlayButton } from "../../../../components/player/CollectionPlayButton";
import { useKnownText } from "../../../../i18n/CatalogProvider";
import { EditArtistDialog } from "../../../../components/library/EditArtistDialog";
import { useAuth } from "../../../../components/auth/AuthProvider";
import { artistPictureKey, useArtistPictures } from "../../../../lib/libraryArtists";
import { isLocalFileTrack } from "../../../../lib/trackIdentity";

const UNKNOWN_ALBUM = "Unknown Album";

function formatDuration(seconds?: number | null) {
  if (!seconds) return "--:--";
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

interface LibraryAlbum {
  name: string;
  tracks: LocalTrack[];
  year?: number | string | null;
  artworkUrl?: string | null;
}

export default function LibraryArtistPage() {
  const say = useKnownText();
  const tPlayerPage = useTranslations("PlayerPage");
  const tLibraryPage = useTranslations("LibraryPage");
  const tLibraryArtist = useTranslations("LibraryArtist");
  const tLabels = useTranslations("Labels");
  const tCatalogArtist = useTranslations("CatalogArtist");
  const tAddToPlaylist = useTranslations("AddToPlaylist");
  const tPlaylistDetail = useTranslations("PlaylistDetail");
  const params = useParams();
  const router = useRouter();
  const artistName = typeof params.name === "string" ? decodeURIComponent(params.name) : "";
  const [tracks, setTracks] = useState<LocalTrack[]>([]);
  const [artworkUrls, setArtworkUrls] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(0);
  const { token } = useAuth();
  const { pictures, reload: reloadPictures } = useArtistPictures(token);
  const picture = pictures.get(artistPictureKey(artistName)) ?? null;

  const { playQueue, currentTrack } = usePlayer();
  const queueActions = useQueueActions();
  const { openAddToPlaylist } = useAddToPlaylist();
  const addToPlaylistItem = (list: LocalTrack[]) => ({
    label: tPlayerPage("menu.addToPlaylist"),
    icon: <AddToPlaylistIcon />,
    onClick: () => openAddToPlaylist(list),
  });

  useEffect(() => {
    if (!artistName) return;

    let cancelled = false;

    listTracks()
      .then(async (items) => {
        const artistTracks = withoutReplacedFiles(items).filter(
          (track) => (track.artist || "Unknown Artist") === artistName,
        );

        const artworkResults = await Promise.all(
          artistTracks.map(async (track) => ({
            id: track.id,
            url: track.remoteArtworkUrl || (await getArtworkUrl(track)),
          })),
        );

        if (cancelled) return;
        setTracks(artistTracks);
        setArtworkUrls(
          new Map(
            artworkResults
              .filter((result): result is { id: string; url: string } => Boolean(result.url))
              .map((result) => [result.id, result.url]),
          ),
        );
      })
      .catch(() => {
        if (!cancelled) {
          setTracks([]);
          setArtworkUrls(new Map());
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [artistName, saved]);

  /* Albums were counted but never shown — the page listed every track flat,
   * with no cover, no way into an album and nothing to play. Group them so the
   * discography is the shape of the page. */
  const albums = useMemo<LibraryAlbum[]>(() => {
    const grouped = new Map<string, LibraryAlbum>();

    for (const track of tracks) {
      const name = track.album || UNKNOWN_ALBUM;
      const existing = grouped.get(name);
      const artworkUrl = track.remoteArtworkUrl || artworkUrls.get(track.id) || null;

      if (existing) {
        existing.tracks.push(track);
        existing.year = existing.year ?? track.year;
        existing.artworkUrl = existing.artworkUrl ?? artworkUrl;
      } else {
        grouped.set(name, { name, tracks: [track], year: track.year, artworkUrl });
      }
    }

    return Array.from(grouped.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [tracks, artworkUrls]);

  const heroArtwork = picture ?? tracks
    .map((track) => track.remoteArtworkUrl || artworkUrls.get(track.id))
    .find(Boolean);
  const ownTracks = tracks.filter(isLocalFileTrack);

  const afterEdit = (name: string) => {
    void reloadPictures();
    if (name !== artistName) router.replace(libraryArtistHref(name));
    else setSaved((value) => value + 1);
  };

  const albumHref = (album: LibraryAlbum) =>
    libraryAlbumHref(album.name, artistName, sharedLibraryReleaseId(album.tracks));
  const catalogHref = libraryArtistCatalogHref(artistName, tracks);
  const linksToProfile = catalogHref.startsWith("/artist/");

  const playFrom = (list: LocalTrack[], trackId: string) => {
    const index = list.findIndex((t) => t.id === trackId);
    void playQueue(list, index >= 0 ? index : 0);
  };

  return (
    <AuthGate title={tLibraryPage("signIn")}>
      <div className="page-container artist-page">
        <div className="artist-hero glass-panel">
          <Button variant="ghost" className="back-btn" onClick={() => router.push(libraryArtistsHref())}>
            {tLibraryArtist("back")}
          </Button>
          <div className="artist-hero-content">
            {heroArtwork ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={heroArtwork} alt={artistName} className="artist-avatar-lg" />
            ) : (
              <div className="artist-avatar-lg placeholder-avatar">
                {artistName?.[0]?.toUpperCase() || "A"}
              </div>
            )}
            <div className="artist-info">
              <div className="flex items-center gap-3 mb-3">
                <span className="artist-label mb-0">{tLibraryArtist("kicker")}</span>
                {ownTracks.length > 0 && ownTracks.length === tracks.length && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-white/10 text-gray-400 border border-white/10">
                    {tLibraryArtist("badge")}
                  </span>
                )}
              </div>
              <h1 className="artist-name-lg text-gradient">
                {!artistName || artistName === "Unknown Artist" ? tLabels("unknownArtist") : artistName}
              </h1>
              <p className="artist-stats">
                {loading
                  ? tLibraryArtist("loading")
                  : tLibraryArtist("count", { count: tracks.length })}
                {!loading && albums.length > 0
                  ? ` ${tLibraryArtist("albumCount", { count: albums.length })}`
                  : ""}
              </p>

              {!loading && tracks.length > 0 && (
                <div className="library-artist-actions">
                  <CollectionPlayButton
                    trackIds={tracks.map((track) => track.id)}
                    collectionName={artistName}
                    onPlay={() => void playQueue(tracks, 0)}
                    label={tCatalogArtist("playAll")}
                  />
                  <QueueActionsButton
                    tracks={tracks}
                    label={tCatalogArtist("queueArtist")}
                    nextLabel={tCatalogArtist("playNext")}
                  />
                  <Button variant="ghost" onClick={() => openAddToPlaylist(tracks)}>
                    {tAddToPlaylist("title")}
                  </Button>
                  <Button variant="ghost" onClick={() => router.push(catalogHref)}>
                    {linksToProfile ? tLibraryArtist("viewProfile") : tLibraryArtist("explore")}
                  </Button>
                  {ownTracks.length > 0 && (
                    <Button variant="ghost" onClick={() => setEditing(true)}>
                      {tLibraryArtist("editArtist")}
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {!loading && albums.length > 0 && (
          <section className="local-library-section" style={{ marginTop: "2rem" }}>
            <div className="section-header border-b border-white/10 pb-4 mb-6">
              <div className="flex items-center gap-3">
                <span className="text-xl">💿</span>
                <div>
                  <h2 className="text-xl font-bold">{tLibraryPage("tab.albums")}</h2>
                  <p className="text-sm text-gray-400 mt-1">{tLibraryArtist("albumsHint")}</p>
                </div>
              </div>
            </div>

            <div className="library-grid-view">
              {albums.map((album) => (
                <div key={album.name} className="library-card library-card--linked">
                  <Link href={albumHref(album)} className="library-card-link">
                    {album.artworkUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={album.artworkUrl} alt={album.name} className="library-card-artwork" />
                    ) : (
                      <div className="library-card-icon">💿</div>
                    )}
                    <div className="library-card-title">{album.name === UNKNOWN_ALBUM ? say(album.name) : album.name}</div>
                    <div className="library-card-meta">{album.year || tLibraryArtist("unknownYear")}</div>
                    <div className="library-card-count">
                      {tLabels("count.tracks", { count: album.tracks.length })}
                    </div>
                  </Link>
                  <div className="library-card-actions">
                    <TrackActionMenu
                      actions={[
                        ...queueActions.actionMenuItems(album.tracks),
                        addToPlaylistItem(album.tracks),
                      ]}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="local-library-section" style={{ marginTop: "2rem" }}>
          <div className="section-header border-b border-white/10 pb-4 mb-6">
            <div className="flex items-center gap-3">
              <span className="text-xl">📂</span>
              <div>
                <h2 className="text-xl font-bold">{tLibraryArtist("all")}</h2>
                <p className="text-sm text-gray-400 mt-1">{tLibraryArtist("allHint")}</p>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="loading-spinner">{tPlayerPage("loading")}</div>
          ) : tracks.length > 0 ? (
            <div className="library-list">
              {tracks.map((track) => {
                const artUrl = track.remoteArtworkUrl || artworkUrls.get(track.id);
                const isCurrent = currentTrack?.id === track.id;
                return (
                  <div
                    key={track.id}
                    className={`library-item library-artist-track ${isCurrent ? "playing" : ""}`}
                    role="button"
                    tabIndex={0}
                    title={tPlaylistDetail("play")}
                    onClick={() => playFrom(tracks, track.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        playFrom(tracks, track.id);
                      }
                    }}
                    onContextMenu={(e) => e.preventDefault()}
                  >
                    <div className="library-item-artwork">
                      {artUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img src={artUrl} alt={track.title} />
                      ) : (
                        <div className="library-item-artwork-placeholder">🎵</div>
                      )}
                    </div>
                    <div className="library-item-info">
                      <div className="library-item-title">{track.title}</div>
                      <div className="library-item-meta">{track.album || "—"}</div>
                    </div>
                    <div className="library-item-duration">{formatDuration(track.duration)}</div>
                    <div onClick={(e) => e.stopPropagation()}>
                      <TrackActionMenu
                        actions={[
                          ...queueActions.actionMenuItems(track),
                          addToPlaylistItem([track]),
                        ]}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="empty-state">
              <h3>{tLibraryArtist("none")}</h3>
              <p className="text-sm text-gray-400">
                {tLibraryArtist("noneBody")}
              </p>
            </div>
          )}
        </section>
      </div>
      {editing && (
        <EditArtistDialog
          name={artistName}
          tracks={ownTracks}
          picture={picture}
          onClose={() => setEditing(false)}
          onSaved={afterEdit}
        />
      )}
    </AuthGate>
  );
}
