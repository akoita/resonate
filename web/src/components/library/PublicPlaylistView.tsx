"use client";

import { useCallback, useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "../ui/Button";
import { useToast } from "../ui/Toast";
import { usePlayer } from "../../lib/playerContext";
import { useQueueActions } from "../../lib/useQueueActions";
import { QueueActionsButton } from "../player/QueueActionsButton";
import { ContextMenu } from "../ui/ContextMenu";
import { PlaylistHero, PlaylistMetaDot, PlaylistTrackRow, RowMenuButton, menuPositionFor } from "./PlaylistLayout";
import { useAuth } from "../auth/AuthProvider";
import { formatDuration } from "../../lib/metadataExtractor";
import { recordProductAnalyticsFromBrowser } from "../../lib/productAnalytics";
import {
  API_BASE,
  getPublicPlaylistAPI,
  savePlaylistAPI,
  removeSavedPlaylistAPI,
  listSavedPlaylistsAPI,
  type PublicPlaylistView as PublicPlaylist,
  type PublicPlaylistTrack,
} from "../../lib/api";
import { publicPlaylistTrackToLocal as toLocalTrack } from "../../lib/publicPlaylistTracks";
import { notifySavedPlaylistsChanged } from "../../lib/savedPlaylistsEvents";
import { catalogArtistHref, playerReleaseHref } from "../../lib/artistRoutes";
import { useRecordRecentView } from "../home/RecordRecentView";
import { publicPlaylistCoverUrls } from "../catalog/CatalogPlaylistCard";
import { CatalogAccessNotice } from "../catalog/CatalogAccessNotice";
import { TrackCredits } from "../content/TrackCredits";
import {
  TrackUnavailableNote,
  isPlayableEntry,
  queueableTracks,
  resolveAvailability,
} from "./trackAvailability";
import { CollectionPlayButton } from "../player/CollectionPlayButton";
import { useKnownText } from "../../i18n/CatalogProvider";

interface PublicPlaylistViewProps {
  playlistId: string;
  /**
   * Set when a saved playlist is opened inside the Library: the view then
   * fills the Library pane like the listener's own playlists and gets a
   * "Back to Playlists" button. Without it, it is the standalone page a
   * shared link opens.
   */
  onBack?: () => void;
}

/** An empty list says why it is empty: nothing added yet, or nothing this viewer may see (#2836). */
export function PublicPlaylistEmptyList({ restrictedTrackCount }: { restrictedTrackCount: number }) {
  const t = useTranslations("PublicPlaylist");
  return (
    <div className="pl-public-empty-list">
      {restrictedTrackCount > 0 ? t("restrictedAll", { count: restrictedTrackCount }) : t("noTracks")}
    </div>
  );
}

/**
 * One row of a public playlist (#1793).
 *
 * Presentational on purpose: it takes everything it needs, so the rule it
 * enforces — an entry that cannot be streamed still gets a row, says why in
 * words, and is genuinely inert rather than merely dimmed — can be asserted
 * without a browser.
 */
export function PublicPlaylistTrackRow({
  track,
  index,
  isCurrent,
  onPlay,
  actions,
  onContextMenu,
}: {
  track: PublicPlaylistTrack;
  index: number;
  isCurrent: boolean;
  onPlay: () => void;
  actions?: ReactNode;
  /** Right-click: the same menu as the row's "⋯" button. */
  onContextMenu?: (event: ReactMouseEvent<HTMLDivElement>) => void;
}) {
  const say = useKnownText();
  const tLabels = useTranslations("Labels");
  const t = useTranslations("PublicPlaylist");
  const availability = resolveAvailability(track);
  const playable = availability.playable;
  const artUrl = track.artworkPath ? `${API_BASE}${track.artworkPath}` : null;

  return (
    <PlaylistTrackRow
      index={index}
      title={track.title}
      meta={
        <>
          <TrackCredits
            as="span"
            artist={track.artist}
            artistFallback={tLabels("unknownArtist")}
            album={track.album}
            artistHref={track.artist && track.catalogTrackId ? catalogArtistHref(track.artist) : null}
            albumHref={playerReleaseHref(track)}
            insideRow
          />
          <TrackUnavailableNote availability={availability} />
        </>
      }
      duration={track.duration}
      artUrl={artUrl}
      isCurrent={isCurrent}
      playable={playable}
      menu={playable ? actions : null}
      onClick={playable ? onPlay : undefined}
      onContextMenu={onContextMenu}
      role={playable ? "button" : undefined}
      aria-disabled={playable ? undefined : true}
      tabIndex={playable ? 0 : undefined}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (playable && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onPlay();
        }
      }}
      tooltip={playable ? t("play") : availability.reason ? say(availability.reason) : t("notStreamable")}
    />
  );
}

export function PublicPlaylistView({ playlistId, onBack }: PublicPlaylistViewProps) {
  const tPlaylistDetail = useTranslations("PlaylistDetail");
  const tPublicPlaylist = useTranslations("PublicPlaylist");
  const tPlaylistShare = useTranslations("PlaylistShare");
  const tPlaylists = useTranslations("Playlists");
  const tLabels = useTranslations("Labels");
  const tQueue = useTranslations("Queue");
  const embedded = Boolean(onBack);
  const shellClass = embedded ? "library-detail pl-embedded" : "pl-public-shell";
  const backButton = onBack ? (
    <div className="library-detail-back">
      <Button variant="ghost" onClick={onBack}>{tPlaylistDetail("back")}</Button>
    </div>
  ) : null;
  const router = useRouter();
  const { token } = useAuth();
  const { addToast } = useToast();
  const { playQueue, currentTrack } = usePlayer();
  const queueActions = useQueueActions();

  const [playlist, setPlaylist] = useState<PublicPlaylist | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedPlaylistId, setSavedPlaylistId] = useState<string | null>(null);
  /** The open row menu: from the "⋯" button (with its element) or a right-click. */
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number; index: number; opener: HTMLElement | null } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setNotFound(false);
    try {
      const result = await getPublicPlaylistAPI(playlistId, token ?? undefined);
      setPlaylist(result);
      // Resolve the saved-record id so it can be removed without a page reload.
      if (token && result.isSaved && !result.isOwner) {
        const saved = await listSavedPlaylistsAPI(token).catch(() => []);
        setSavedPlaylistId(saved.find((s) => s.id === playlistId)?.savedPlaylistId ?? null);
      } else {
        setSavedPlaylistId(null);
      }
    } catch {
      setNotFound(true);
      setPlaylist(null);
    } finally {
      setLoading(false);
    }
  }, [playlistId, token]);

  useEffect(() => {
    void load();
  }, [load]);

  // #2735: remembered on this device for Home's "Jump back in". Another
  // listener's playlist only while it is public.
  useRecordRecentView(
    playlist && (playlist.isOwner || playlist.visibility === "public")
      ? {
        kind: "playlist",
        id: playlist.id,
        title: playlist.name,
        subtitle: playlist.isOwner ? tPublicPlaylist("yours") : playlist.ownerDisplayName ? `by ${playlist.ownerDisplayName}` : tPlaylistShare("title"),
        imageUrl: publicPlaylistCoverUrls(playlist.tracks)[0] ?? null,
        href: playlist.isOwner && playlist.visibility !== "public"
          ? `/library?tab=playlists&playlist=${encodeURIComponent(playlist.id)}`
          : `/playlist/${encodeURIComponent(playlist.id)}`,
      }
      : null,
  );

  // Only the queue is filtered. The rendered list below keeps every entry —
  // an unavailable track a listener saved must not quietly disappear (#1793).
  const playableTracks = useMemo(
    () => queueableTracks(playlist?.tracks ?? []).map(toLocalTrack),
    [playlist]
  );
  const playableTrackIds = useMemo(() => playableTracks.map((track) => track.id), [playableTracks]);

  const handlePlayAll = useCallback(() => {
    if (playableTracks.length === 0) return;
    void playQueue(playableTracks, 0, { playlistId, publicPlaylist: true, sourceTrackIds: playlist?.tracks.map(t => t.id) });
    recordProductAnalyticsFromBrowser("playlist.played", {
      source: "public_playlist_view",
      subjectType: "playlist",
      subjectId: playlistId,
      payload: { playlistId, trackCount: playableTracks.length },
    });
  }, [playableTracks, playQueue, playlistId, playlist]);

  const handlePlayTrack = useCallback(
    (track: PublicPlaylistTrack) => {
      if (!isPlayableEntry(track)) return;
      const index = playableTracks.findIndex((t) => t.id === track.id);
      void playQueue(playableTracks, index >= 0 ? index : 0, { playlistId, publicPlaylist: true, sourceTrackIds: playlist?.tracks.map(t => t.id) });
    },
    [playableTracks, playQueue, playlistId, playlist]
  );

  const handleCopyLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      addToast({ type: "success", title: tPlaylistShare("copied"), message: tPlaylistShare("copiedBody") });
      recordProductAnalyticsFromBrowser("playlist.shared", {
        source: "public_playlist_view",
        subjectType: "playlist",
        subjectId: playlistId,
        payload: { playlistId, channel: "copy_link" },
      });
    } catch {
      addToast({ type: "error", title: tPlaylistShare("copyFailed"), message: tPublicPlaylist("copyFromBar") });
    }
  }, [addToast, playlistId, tPlaylistShare, tPublicPlaylist]);

  const handleSave = useCallback(async () => {
    if (!token) {
      addToast({ type: "info", title: tPublicPlaylist("signIn"), message: tPublicPlaylist("signInBody") });
      router.push("/");
      return;
    }
    setSaving(true);
    try {
      const saved = await savePlaylistAPI(token, playlistId);
      setSavedPlaylistId(saved.savedPlaylistId);
      setPlaylist((prev) => (prev ? { ...prev, isSaved: true } : prev));
      notifySavedPlaylistsChanged();
      addToast({ type: "success", title: tPublicPlaylist("added"), message: tPublicPlaylist("addedBody", { name: saved.name }) });
      recordProductAnalyticsFromBrowser("playlist.saved", {
        source: "public_playlist_view",
        subjectType: "playlist",
        subjectId: playlistId,
        payload: { playlistId },
      });
    } catch {
      addToast({ type: "error", title: tPublicPlaylist("saveFailed"), message: tPlaylistShare("tryAgain") });
    } finally {
      setSaving(false);
    }
  }, [addToast, playlistId, router, token, tPublicPlaylist, tPlaylistShare]);

  const handleRemove = useCallback(async () => {
    if (!token || !savedPlaylistId) return;
    setSaving(true);
    try {
      await removeSavedPlaylistAPI(savedPlaylistId, token);
      setSavedPlaylistId(null);
      setPlaylist((prev) => (prev ? { ...prev, isSaved: false } : prev));
      notifySavedPlaylistsChanged();
      addToast({ type: "success", title: tPlaylists("removed"), message: tPlaylists("removedBody") });
      recordProductAnalyticsFromBrowser("playlist.removed_from_library", {
        source: "public_playlist_view",
        subjectType: "playlist",
        subjectId: playlistId,
        payload: { playlistId },
      });
    } catch {
      addToast({ type: "error", title: tPlaylists("removeFailed"), message: tPlaylistShare("tryAgain") });
    } finally {
      setSaving(false);
    }
  }, [addToast, playlistId, savedPlaylistId, token, tPlaylists, tPlaylistShare]);

  if (loading) {
    return (
      <div className={shellClass}>
        {backButton}
        <div className="pl-public-skeleton" aria-busy="true" aria-label={tPublicPlaylist("loading")} />
      </div>
    );
  }

  if (notFound || !playlist) {
    return (
      <div className={shellClass}>
        {backButton}
        <div className="pl-public-empty glass-panel">
          <div className="pl-public-empty-icon">🔒</div>
          <h1 className="pl-public-empty-title">{tPublicPlaylist("unavailable")}</h1>
          <p className="pl-public-empty-sub">
            {tPublicPlaylist("unavailableBody")}
          </p>
          {onBack ? (
            <Button variant="primary" onClick={onBack}>{tPublicPlaylist("backToPlaylists")}</Button>
          ) : (
            <Link href={token ? "/library?tab=playlists" : "/catalog"} className="ui-btn ui-btn-primary">
              {token ? tPublicPlaylist("goToLibrary") : tPublicPlaylist("browseCatalog")}
            </Link>
          )}
        </div>
      </div>
    );
  }

  const totalDuration = playlist.tracks.reduce((acc, t) => acc + (t.duration || 0), 0);
  const restrictedTrackCount = playlist.restrictedTrackCount ?? 0;
  const heroArt = playlist.tracks.find((t) => t.artworkPath)?.artworkPath;
  const heroArtUrl = heroArt ? `${API_BASE}${heroArt}` : null;

  return (
    <div className={shellClass}>
      {backButton}
      <PlaylistHero
        artUrl={heroArtUrl}
        name={playlist.name}
        label={
          <>
            <span className="pl-visibility-badge">{tPlaylistShare("title")}</span>
            {playlist.isOwner && <span className="pl-hero-owner-tag">{tPublicPlaylist("youOwn")}</span>}
          </>
        }
        meta={
          <>
            {playlist.ownerDisplayName && (
              <>
                <span className="pl-hero-curator">{tPublicPlaylist("by", { ownerDisplayName: playlist.ownerDisplayName })}</span>
                <PlaylistMetaDot />
              </>
            )}
            {tLabels("count.tracks", { count: playlist.trackCount })}
            <PlaylistMetaDot />
            {formatDuration(totalDuration)}
          </>
        }
        actions={
          <>
            <CollectionPlayButton
              trackIds={playableTrackIds}
              playlistId={playlistId}
              collectionName={playlist?.name}
              onPlay={handlePlayAll}
              disabled={playableTracks.length === 0}
            />
            <QueueActionsButton
              tracks={playableTracks}
              label={tQueue("add")}
              nextLabel={tPlaylistDetail("playNext")}
              disabled={playableTracks.length === 0}
            />

            {playlist.isOwner ? (
              <Link href="/library?tab=playlists" className="ui-btn ui-btn-ghost">
                {tPublicPlaylist("manage")}
              </Link>
            ) : playlist.isSaved ? (
              <Button variant="ghost" onClick={handleRemove} disabled={saving || !savedPlaylistId}>
                {tPublicPlaylist("inLibrary")}
              </Button>
            ) : (
              <Button variant="ghost" onClick={handleSave} disabled={saving}>
                {tPublicPlaylist("addToLibrary")}
              </Button>
            )}

            <button type="button" className="ui-btn ui-btn-ghost" onClick={handleCopyLink}>
              {tPublicPlaylist("copyLink")}
            </button>
          </>
        }
        notes={
          <>
            {playlist.playableTrackCount < playlist.trackCount && (
              <div className="pl-public-note">
                {tPublicPlaylist("someAvailable", { playableTrackCount: playlist.playableTrackCount, trackCount: playlist.trackCount })}
              </div>
            )}
            {(playlist.privateTrackCount ?? 0) > 0 && (
              <div className="pl-public-note">
                {tPublicPlaylist("personalHidden", { count: playlist.privateTrackCount ?? 0 })}
              </div>
            )}
            {restrictedTrackCount > 0 && playlist.tracks.length > 0 && (
              <div className="pl-public-note">
                {tPublicPlaylist("restrictedHidden", { count: restrictedTrackCount })}
              </div>
            )}
            {playlist.isOwner && playlist.visibility === "public" && playlist.tracks.some((track) => !track.catalogTrackId && !track.streamPath) && (
              <div className="pl-public-note">
                {tPublicPlaylist("localPrivate")}
              </div>
            )}
          </>
        }
      />

      {/* Says why the list is shorter, and offers the way to see the rest (#2836). */}
      {restrictedTrackCount > 0 && <CatalogAccessNotice className="pl-public-access" />}

      <div className="pl-public-tracks">
        {playlist.tracks.length === 0 ? (
          <PublicPlaylistEmptyList restrictedTrackCount={restrictedTrackCount} />
        ) : (
          <div className="library-list">
            {playlist.tracks.map((track, index) => (
              <PublicPlaylistTrackRow
                key={`${track.id}-${index}`}
                track={track}
                index={index}
                isCurrent={currentTrack?.id === track.id}
                onPlay={() => handlePlayTrack(track)}
                onContextMenu={(event) => {
                  if (!isPlayableEntry(track)) return;
                  event.preventDefault();
                  setRowMenu({ x: event.clientX, y: event.clientY, index, opener: null });
                }}
                actions={
                  <RowMenuButton
                    label={tPlaylistDetail("moreFor", { title: track.title })}
                    expanded={rowMenu?.index === index && rowMenu.opener !== null}
                    onOpen={(button) => setRowMenu({ ...menuPositionFor(button), index, opener: button })}
                    onClose={() => setRowMenu(null)}
                  />
                }
              />
            ))}
          </div>
        )}
      </div>

      {rowMenu && playlist.tracks[rowMenu.index] && (
        <ContextMenu
          x={rowMenu.x}
          y={rowMenu.y}
          items={queueActions.contextMenuItems(toLocalTrack(playlist.tracks[rowMenu.index]))}
          onClose={() => setRowMenu(null)}
          openerRef={rowMenu.opener ? { current: rowMenu.opener } : undefined}
          ariaLabel={tPublicPlaylist("optionsFor", { title: playlist.tracks[rowMenu.index].title })}
        />
      )}
    </div>
  );
}
