"use client";
import { ListeningControls } from "../../components/player/ListeningControls";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import SocialShare from "../../components/social/SocialShare";
import { hasMixerStems, releaseIdFromStreamUrl, type ShareableTrack } from "../../lib/listeningShare";
import { usePlayer } from "../../lib/playerContext";
import { formatDuration } from "../../lib/metadataExtractor";
import { deleteLibraryTrackAPI, getTrack, getRelease, getPlayerTrackActions, type PlayerTrackAction, type PlayerTrackActionsResponse } from "../../lib/api";
import { LocalTrack, saveTrackMetadataAuthenticated } from "../../lib/localLibrary";
import { AddToPlaylistModal } from "../../components/library/AddToPlaylistModal";
import { ContextMenu, ContextMenuItem } from "../../components/ui/ContextMenu";
import { useToast } from "../../components/ui/Toast";
import { FlowSeam } from "../../components/player/FlowSeam";
import { MixerConsole } from "../../components/player/MixerConsole";
import { ActionIcon, PlayerActionPanel } from "../../components/player/PlayerActionPanel";
import { usePlayerActionsCollapsed } from "../../lib/playerActionsCollapsed";
import { isOwnFileTrack } from "../../lib/trackIdentity";
import { TrackAboutPanel } from "../../components/track/TrackAboutPanel";
import { AskDjBox } from "../../components/agent/AskDjBox";
import { handOffToDj } from "../../lib/askDjHandoff";
import { recordProductAnalyticsFromBrowser } from "../../lib/productAnalytics";
import { getDiscoveryAttribution } from "../../lib/discoveryAttribution";
import { AiDisclosureBadge } from "../../components/content/AiDisclosureBadge";
import { TrackCredits } from "../../components/content/TrackCredits";
import { playerArtistHref, playerReleaseHref } from "../../lib/artistRoutes";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAuth } from "../../components/auth/AuthProvider";
import { SongStage } from "../../components/player/SongStage";
import { useSongParts } from "../../components/player/useSongParts";
import { useImmersiveMode } from "../../lib/useImmersiveMode";
import { usePlayerStageView } from "../../lib/playerStageView";
import { VolumeIcon } from "../../components/player/VolumeIcon";
import { useQueueActions } from "../../lib/useQueueActions";
import { useIdleReveal } from "../../lib/useIdleReveal";

import { ClearQueueButton } from "../../components/player/ClearQueueButton";
import { SaveQueuePlaylist } from "../../components/player/SaveQueuePlaylist";
import { QueuePlace } from "../../components/player/SessionDock";
import { PlayerDjQueueHeader, isDjSetTrack } from "../../components/player/PlayerDjQueueHeader";
import { PlayerQueueDjMark } from "../../components/player/PlayerQueueDjMark";
import { getDjSet, useDjSet } from "../../lib/agentDjSet";
import { getPlaybackDjSessionId } from "../../lib/playbackAnalytics";
import { launchRemixStudio } from "../../components/remix/remixStudioLauncher";
import { AddToPlaylistIcon, LoopIcon, PlayNextIcon, RemoveIcon, RepeatIcon } from "../../components/ui/MenuIcons";
import { TrackSelectionBar } from "../../components/player/TrackSelectionBar";
import { FeatureTip } from "../../components/ui/FeatureTip";
import { useListSelection } from "../../lib/useListSelection";
import { useUIStore } from "../../lib/uiStore";
import { usePlayerConsoleLayout } from "../../components/player/usePlayerConsoleLayout";
import { QueueDropLanes } from "../../components/player/QueueDropLanes";
import { startQueueRowDrag } from "../../lib/queueDrag";
import { useQueueGapDrop } from "../../components/player/useQueueGapDrop";
import {
  PlayerConsoleDockPreview,
  PlayerConsoleLayoutButtons,
  PlayerConsoleMoveHandle,
} from "../../components/player/PlayerConsoleLayoutControls";

const PLAYER_CONSOLE_ID = "player-console";

function PlayerContent() {
  const tPlayerPage = useTranslations("PlayerPage");
  const tLabels = useTranslations("Labels");
  const searchParams = useSearchParams();
  const router = useRouter();
  const { token } = useAuth();
  const playerStageRef = useRef<HTMLDivElement>(null);
  const immersive = useImmersiveMode(playerStageRef);
  const stageText = useTranslations("SongStage");
  // In immersive mode the console steps aside once the listener settles.
  const immersiveIdle = useIdleReveal(immersive.active);
  // Dock left/right, float, move, resize and minimize, remembered per device (#2569).
  const consoleRef = useRef<HTMLElement>(null);
  const consoleLayout = usePlayerConsoleLayout({
    stageRef: playerStageRef,
    consoleRef,
    immersive: immersive.active,
  });
  const queueActions = useQueueActions();
  // The live AI DJ set, so queue rows it picked can say so (#2312).
  const djSet = useDjSet();
  const trackId = searchParams.get("trackId");

  const {
    segmentLoop,
    currentTrack,
    isPlaying,
    togglePlay,
    nextTrack,
    prevTrack,
    shuffle,
    repeatMode,
    progress,
    currentTime,
    duration,
    seek,
    volume,
    muted,
    setVolume,
    toggleMute,
    currentIndex,
    queue,
    playQueue,
    artworkUrl,
    removeFromQueue,
    removeQueueTracks,
    setRepeatMode,
    mixerMode,
    soloing,
    toggleMixerMode,
    trackRepeatsFor,
  } = usePlayer();

  const { addToast } = useToast();
  const [showAddToPlaylist, setShowAddToPlaylist] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number, y: number, indices: number[] } | null>(null);
  const setTracksToAddToPlaylist = useUIStore((state) => state.setTracksToAddToPlaylist);
  const setTrackForRepeats = useUIStore((state) => state.setTrackForRepeats);
  const queueListRef = useRef<HTMLDivElement>(null);
  const playQueueRow = useCallback((index: number) => {
    void playQueue(queue, index, { navigation: true });
  }, [playQueue, queue]);
  const removeQueueRows = useCallback((indices: number[]) => {
    removeQueueTracks(indices);
    addToast({ type: "info", title: indices.length === 1 ? tPlayerPage("removedFromQueue") : tPlayerPage("tracksRemoved", { count: indices.length }) });
  }, [removeQueueTracks, addToast, tPlayerPage]);
  // Shift/Ctrl/Cmd+click and the keyboard select rows; a plain click still plays.
  const queueGapDrop = useQueueGapDrop(queue.length);
  const queueSelection = useListSelection({
    count: queue.length,
    resetKey: queue.map((track) => track.id).join("\u0000"),
    listRef: queueListRef,
    onActivate: playQueueRow,
    onRemove: removeQueueRows,
  });
  // The last loaded response is kept across track changes (rendered inert
  // while the next track's actions load) so the console does not jump.
  const [trackActions, setTrackActions] = useState<PlayerTrackActionsResponse | null>(null);
  const [actionsFailedFor, setActionsFailedFor] = useState<string | null>(null);
  const [savingTrack, setSavingTrack] = useState(false);
  const [launchingRemix, setLaunchingRemix] = useState(false);
  const actionImpressionKeyRef = useRef<string | null>(null);

  // Local state for seeking
  const [isDragging, setIsDragging] = useState(false);
  const [dragValue, setDragValue] = useState(0);

  const formatTime = (seconds: number) => {
    if (isNaN(seconds)) return "0:00";
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  const handleSeekStart = (e: React.PointerEvent<HTMLInputElement>) => {
    setIsDragging(true);
    setDragValue(progress);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextProgress = parseFloat(e.target.value);
    setDragValue(nextProgress);
    // Keyboard changes do not emit pointer-up, so commit them immediately.
    if (!isDragging) {
      seek(nextProgress);
    }
  };

  const handleSeekEnd = (e: React.PointerEvent<HTMLInputElement>) => {
    seek(dragValue);
    e.currentTarget.releasePointerCapture(e.pointerId);

    // Small delay to prevent jitter where the UI jumps back to old progress
    // before the audio engine reports the new time
    setTimeout(() => {
      setIsDragging(false);
    }, 200);
  };

  const handleVolume = (e: React.ChangeEvent<HTMLInputElement>) => {
    setVolume(parseFloat(e.target.value) / 100);
  };

  const recommendationReasonParam = searchParams.toString();
  const recommendationReasons = useMemo(() => {
    const params = new URLSearchParams(recommendationReasonParam);
    const explicitReasons = params.getAll("reason");
    const csvReasons = params.get("reasons")?.split(",") ?? [];
    return [...explicitReasons, ...csvReasons].map((reason) => reason.trim()).filter(Boolean);
  }, [recommendationReasonParam]);

  const actionTrackId = currentTrack?.catalogTrackId || null;
  // Full screen shows the song as its parts once it has been measured (#3035).
  const measuredParts = useSongParts(immersive.active ? actionTrackId : null, currentTrack?.stems, token);
  // The listener picks the parts or the cover; a song without parts keeps its cover.
  const [stageView, setStageView] = usePlayerStageView();
  const songParts = stageView === "parts" ? measuredParts : null;
  // Folded, the actions are one row of icons and About / Ask the DJ step
  // aside, so the queue gets the room (remembered on this device).
  const [actionsCollapsed, toggleActionsCollapsed] = usePlayerActionsCollapsed();

  useEffect(() => {
    let active = true;

    if (!actionTrackId) {
      return;
    }

    getPlayerTrackActions(actionTrackId, { reasons: recommendationReasons }, token)
      .then((response) => {
        if (!active) return;
        setTrackActions(response);
        setActionsFailedFor(null);
      })
      .catch((error) => {
        console.warn("Failed to load player actions:", error);
        if (!active) return;
        setTrackActions(null);
        setActionsFailedFor(actionTrackId);
      });

    return () => {
      active = false;
    };
  }, [actionTrackId, recommendationReasons, token]);

  // Fresh = belongs to the current track; only fresh actions may be acted on.
  const visibleTrackActions =
    actionTrackId && trackActions?.track.id === actionTrackId ? trackActions : null;
  const actionsFailed = Boolean(actionTrackId) && actionsFailedFor === actionTrackId;
  const actionPanelLoading = Boolean(actionTrackId) && !visibleTrackActions && !actionsFailed;
  // Previous track's actions stay on screen, inert, until the new ones land.
  const panelTrackActions = actionTrackId && !actionsFailed ? trackActions : null;
  const actionPanelStale = Boolean(panelTrackActions) && !visibleTrackActions;

  const shareTrack = useMemo<ShareableTrack>(() => {
    if (!currentTrack) return { title: tPlayerPage("noTrack") };
    const actionFor = (key: PlayerTrackAction["key"]) =>
      visibleTrackActions?.actions.find((action) => action.key === key && action.status === "available");
    const campaignAction = actionFor("shows_campaign");
    const campaignTitle =
      typeof campaignAction?.metadata?.title === "string" ? campaignAction.metadata.title : null;
    return {
      title: currentTrack.title,
      artist: currentTrack.artist || visibleTrackActions?.track.artistName,
      // A playing catalog track can lack its release id (an older saved
      // entry): recover it from its stream URL, else from the actions response.
      releaseId: currentTrack.releaseId
        || releaseIdFromStreamUrl(currentTrack.remoteUrl)
        || visibleTrackActions?.track.releaseId,
      catalogTrackId: currentTrack.catalogTrackId,
      trackId: currentTrack.id,
      hasStems: hasMixerStems(currentTrack.stems),
      forSale: Boolean(actionFor("buy_license")),
      campaign: campaignAction?.href && campaignTitle
        ? { title: campaignTitle, url: campaignAction.href }
        : null,
    };
  }, [currentTrack, visibleTrackActions, tPlayerPage]);

  useEffect(() => {
    if (!actionTrackId || !visibleTrackActions) return;
    const impressionKey = `${actionTrackId}:${visibleTrackActions.actions.map((action) => `${action.key}:${action.status}`).join("|")}`;
    if (actionImpressionKeyRef.current === impressionKey) return;

    actionImpressionKeyRef.current = impressionKey;
    recordProductAnalyticsFromBrowser("player.action_impression", {
      subjectType: "track",
      subjectId: actionTrackId,
      payload: {
        actionKeys: visibleTrackActions.actions.map((action) => action.key),
        actionStatuses: visibleTrackActions.actions.map((action) => action.status),
        source: "player",
      },
    });
  }, [actionTrackId, visibleTrackActions]);

  const handlePlayerAction = async (action: PlayerTrackAction) => {
    if (!currentTrack || !actionTrackId) return;

    if (action.status !== "available") {
      addToast({
        type: "warning",
        title: action.label,
        message: action.reason || tPlayerPage("actionUnavailable"),
      });
      return;
    }

    recordProductAnalyticsFromBrowser("player.action_selected", {
      subjectType: "track",
      subjectId: actionTrackId,
      payload: {
        actionKey: action.key,
        actionStatus: action.status,
        source: "player",
      },
    });

    if (action.key === "save") {
      if (!token) {
        addToast({ type: "info", title: tPlayerPage("signInToSave"), message: tPlayerPage("signInToSaveBody") });
        return;
      }
      setSavingTrack(true);
      try {
        if (visibleTrackActions?.library?.saved && visibleTrackActions.library.libraryTrackId) {
          await deleteLibraryTrackAPI(visibleTrackActions.library.libraryTrackId, token);
          setTrackActions((current) => current?.track.id === actionTrackId
            ? { ...current, library: { saved: false, libraryTrackId: null } }
            : current);
          addToast({ type: "success", title: tPlayerPage("removed"), message: tPlayerPage("removedBody", { title: currentTrack.title }) });
        } else {
          const savedTrack = await saveTrackMetadataAuthenticated(
            { ...currentTrack, source: currentTrack.source ?? "remote" },
            token,
          );
          setTrackActions((current) => current?.track.id === actionTrackId
            ? { ...current, library: { saved: true, libraryTrackId: savedTrack.id } }
            : current);
          // #1455 WS-8 / #2005: a save is a discovery outcome; carry the Home
          // rail or AI DJ surface and variant when this track came from one.
          // #2776: a save of a DJ track names its session, so steer success can count it.
          const agentSessionId = getPlaybackDjSessionId(actionTrackId, getDjSet());
          recordProductAnalyticsFromBrowser("library.saved", {
            subjectType: "track",
            subjectId: actionTrackId,
            payload: { trackId: actionTrackId, ...getDiscoveryAttribution(actionTrackId), ...(agentSessionId ? { agentSessionId } : {}) },
          });
          addToast({ type: "success", title: tPlayerPage("saved"), message: tPlayerPage("savedBody", { title: currentTrack.title }) });
        }
      } catch (error) {
        console.warn("Failed to update saved track state:", error);
        addToast({ type: "error", title: tPlayerPage("libraryFailed"), message: tPlayerPage("tryAgain") });
      } finally {
        setSavingTrack(false);
      }
      return;
    }

    if (action.key === "add_to_playlist") {
      setShowAddToPlaylist(true);
      return;
    }

    // Remix rights come from the stem NFT metadata: the listener may remix
    // now, so open Remix Studio directly instead of an intermediate page.
    // Marketplace-listing remixes keep routing to the license purchase.
    if (action.key === "remix" && action.metadata?.source === "stem_nft_metadata") {
      if (!token) {
        addToast({ type: "info", title: tPlayerPage("signInToRemix"), message: tPlayerPage("signInToRemixBody") });
        return;
      }
      if (launchingRemix) return;
      setLaunchingRemix(true);
      try {
        const result = await launchRemixStudio({
          token,
          trackId: actionTrackId,
          trackTitle: currentTrack.title,
        });
        if (result.kind === "opened") {
          router.push(result.path);
          return;
        }
        if (action.href) {
          addToast({ type: "info", title: action.label, message: result.reason });
          router.push(action.href);
          return;
        }
        addToast({ type: "warning", title: action.label, message: result.reason });
      } catch (error) {
        console.warn("Failed to open Remix Studio:", error);
        addToast({
          type: "error",
          title: tPlayerPage("remixFailed"),
          message: tPlayerPage("remixFailedBody"),
        });
      } finally {
        setLaunchingRemix(false);
      }
      return;
    }

    if (action.href) {
      router.push(action.href);
      return;
    }

    addToast({
      type: "warning",
      title: action.label,
      message: tPlayerPage("notLinked"),
    });
  };

  const handleContextMenu = (e: React.MouseEvent, index: number) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, indices: queueSelection.contextTargets(index) });
  };

  /** Everything that applies to several queue rows at once. */
  const getSelectionItems = (indices: number[]): ContextMenuItem[] => {
    const tracks = indices.map((index) => queue[index]).filter((track): track is LocalTrack => Boolean(track));
    const count = tracks.length;
    return [
      { label: tPlayerPage("menu.playNext"), icon: <PlayNextIcon />, onClick: () => queueActions.queue(tracks, "next") },
      { label: tPlayerPage("menu.loop"), icon: <LoopIcon />, onClick: () => {
        // Keep only these tracks in the queue and play them on repeat.
        setRepeatMode("all");
        void playQueue(tracks, 0);
        addToast({ type: "success", title: tPlayerPage("looping", { count }), message: tPlayerPage("loopingBody") });
      } },
      { label: tPlayerPage("menu.repeats"), icon: <RepeatIcon />, onClick: () => setTrackForRepeats(tracks) },
      { separator: true, label: "", onClick: () => { } },
      { label: tPlayerPage("menu.addToPlaylist"), icon: <AddToPlaylistIcon />, onClick: () => setTracksToAddToPlaylist(tracks) },
      { label: tPlayerPage("menu.removeFromQueue"), icon: <RemoveIcon />, variant: "destructive", onClick: () => removeQueueRows(indices) },
    ];
  };

  const getTrackContextMenuItems = (indices: number[]): ContextMenuItem[] => {
    if (indices.length > 1) return getSelectionItems(indices);
    const track = queue[indices[0]];
    if (!track) return [];
    return [
      ...queueActions.contextMenuItems(track),
      { separator: true, label: "", onClick: () => { } },
      // The row's own track, not whatever is playing.
      { label: tPlayerPage("menu.addToPlaylist"), icon: <AddToPlaylistIcon />, onClick: () => setTracksToAddToPlaylist([track]) },
      { label: tPlayerPage("menu.removeFromQueue"), icon: <RemoveIcon />, variant: "destructive", onClick: () => removeQueueRows(indices) },
    ];
  };

  const lastProcessedTrackId = useRef<string | null>(null);

  useEffect(() => {
    if (trackId && trackId !== lastProcessedTrackId.current) {
      lastProcessedTrackId.current = trackId;

      // 1. If currently playing this track, update ref and do nothing
      if (currentTrack?.id === trackId) return;

      // 2. If track is already in the queue, just jump to it
      const queueIndex = queue.findIndex(t => t.id === trackId);
      if (queueIndex !== -1) {
        void playQueue(queue, queueIndex, { navigation: true });
        return;
      }

      // 3. Otherwise, load the full release context
      const loadAndPlayTrack = async () => {
        try {
          const selectedTrack = await getTrack(trackId);
          if (selectedTrack && selectedTrack.releaseId) {
            // Fetch the full release to get the entire tracklist
            const release = await getRelease(selectedTrack.releaseId);
            if (release && release.tracks) {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const getTrackDuration = (track: any): number => {
                if (!track.stems) return 0;
                // Prefer stems with durationSeconds
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const withDuration = track.stems.find((s: any) => s.durationSeconds);
                if (withDuration) return withDuration.durationSeconds;
                return track.stems[0]?.durationSeconds || 0;
              };

              const playableTracks: LocalTrack[] = release.tracks.flatMap((track) => {
                const masteredStems = (track.stems || []).filter(s => s.type === "ORIGINAL" || s.type === "other");

                if (masteredStems.length > 0) {
                  return masteredStems.map(s => ({
                    id: s.id,
                    title: track.title,
                    artist: release.primaryArtist || release.artist?.displayName || tLabels("unknownArtist"),
                    albumArtist: null,
                    album: release.title,
                    year: release.releaseDate ? new Date(release.releaseDate).getFullYear() : null,
                    genre: release.genre || null,
                    duration: getTrackDuration(track),
                    createdAt: track.createdAt,
                    catalogTrackId: track.id,
                    artistId: release.artist?.id || release.artistId,
                    aiDisclosure: track.aiDisclosure,
                    source: "remote",
                    remoteUrl: s.uri,
                    remoteArtworkUrl: release.artworkUrl || undefined,
                    stems: track.stems,
                  }));
                } else if (track.stems && track.stems.length > 0) {
                  // Fallback to first stem if no ORIGINAL/other found
                  const s = track.stems[0];
                  return [{
                    id: s.id,
                    title: track.title,
                    artist: release.primaryArtist || release.artist?.displayName || tLabels("unknownArtist"),
                    albumArtist: null,
                    album: release.title,
                    year: release.releaseDate ? new Date(release.releaseDate).getFullYear() : null,
                    genre: release.genre || null,
                    duration: getTrackDuration(track),
                    createdAt: track.createdAt,
                    catalogTrackId: track.id,
                    artistId: release.artist?.id || release.artistId,
                    aiDisclosure: track.aiDisclosure,
                    source: "remote",
                    remoteUrl: s.uri,
                    remoteArtworkUrl: release.artworkUrl || undefined,
                    stems: track.stems,
                  }];
                }
                return [];
              });

              // Find the index of the track we actually clicked on
              const startIndex = playableTracks.findIndex(t => t.title === selectedTrack.title);
              void playQueue(playableTracks, Math.max(0, startIndex));
            }
          }
        } catch (error) {
          console.error("Failed to load release from URL:", error);
        }
      };

      void loadAndPlayTrack();
    }
  }, [trackId, playQueue, queue, currentTrack?.id, tLabels]);

  // The album and artist under the title open their pages. The artist follows
  // the track's credit, never the release's uploader profile (#1419).
  const heroReleaseHref = currentTrack ? playerReleaseHref({ releaseId: shareTrack.releaseId }) : null;
  const heroArtistHref = currentTrack
    ? playerArtistHref({ ...currentTrack, releaseId: currentTrack.releaseId || shareTrack.releaseId })
    : null;

  // With nothing loaded, the stage stays clean: no leftover cover from the
  // last session, no playhead, no share row (the owner's empty-queue report).
  const stageArtworkUrl = currentTrack ? artworkUrl : null;
  const queueEmpty = queue.length === 0;
  // The player bar is the one home for play, progress and volume whenever it
  // shows (any session); the console repeats them only without a bar: with no
  // session, and in immersive full screen, where the bar is out of sight.
  const consoleTransport = immersive.active || (queueEmpty && !currentTrack);

  const displayTrack = currentTrack || {
    title: tPlayerPage("noTrack"),
    artist: tPlayerPage("selectTrack"),
    album: "",
    genre: ""
  };

  return (
    <div
      ref={playerStageRef}
      className={`player-master-stage ${immersive.active ? "is-immersive" : ""} ${immersive.fallback ? "is-immersive-fallback" : ""} ${immersiveIdle ? "is-settled" : ""} ${songParts ? "has-parts" : ""}`}
      data-console-dock={consoleLayout.dock}
      data-console-minimized={consoleLayout.minimized ? "true" : undefined}
    >
      {/* Immersive keeps a hairline of progress on the bottom edge, so the
        * console can recede without taking the playhead with it. */}
      {immersive.active && (
        <div className="immersive-progress" aria-hidden="true">
          <span style={{ transform: `scaleX(${Math.max(0, Math.min(100, progress || 0)) / 100})` }} />
        </div>
      )}

      {songParts ? <SongStage key={actionTrackId} song={songParts} artworkUrl={stageArtworkUrl} /> : null}

      {/* THE HERO STAGE */}
      <section className="player-hero-stage">
        <div className="player-art-container">
          {stageArtworkUrl && heroReleaseHref ? (
            <Link href={heroReleaseHref} className="player-art-link" title={displayTrack.album ? tPlayerPage("goToAlbumNamed", { album: displayTrack.album }) : tPlayerPage("goToAlbum")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={stageArtworkUrl} alt={displayTrack.title} className="player-art-master" data-taskbar-preview="cover" />
            </Link>
          ) : stageArtworkUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={stageArtworkUrl} alt={displayTrack.title} className="player-art-master" data-taskbar-preview="cover" />
          ) : (
            <div className="player-art-master player-art-placeholder" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <span style={{ fontSize: "160px", opacity: 0.05 }}>🎵</span>
            </div>
          )}
          
          {/* Mixer Toggle - only show when track has Demucs-separated stems */}
          {currentTrack && currentTrack.stems?.some(s => !['ORIGINAL', 'master', 'other'].includes(s.type)) && (
            <button 
              className={`artwork-mixer-toggle ${mixerMode ? 'active' : ''}`}
              onClick={toggleMixerMode}
              title={mixerMode ? tPlayerPage("closeMixer") : tPlayerPage("openMixer")}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <line x1="4" y1="21" x2="4" y2="14" />
                <line x1="4" y1="10" x2="4" y2="3" />
                <line x1="12" y1="21" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12" y2="3" />
                <line x1="20" y1="21" x2="20" y2="16" />
                <line x1="20" y1="12" x2="20" y2="3" />
                <circle cx="4" cy="12" r="2" fill="currentColor" />
                <circle cx="12" cy="10" r="2" fill="currentColor" />
                <circle cx="20" cy="14" r="2" fill="currentColor" />
              </svg>
              <span>{tPlayerPage("stemMixer")}</span>
            </button>
          )}
        </div>

        <h1 className="hero-title">{displayTrack.title}</h1>
        {/* A listener's own file has no declaration to show: no badge. */}
        {currentTrack && !isOwnFileTrack(currentTrack) ? <AiDisclosureBadge disclosure={currentTrack.aiDisclosure} /> : null}
        <TrackCredits
          className="hero-artist"
          artist={displayTrack.artist}
          album={displayTrack.album}
          artistHref={heroArtistHref}
          albumHref={heroReleaseHref}
        />
        {!currentTrack && queueEmpty ? (
          <Link href="/catalog" className="ui-btn ui-btn-primary hero-find-music">{tPlayerPage("findMusic")}</Link>
        ) : null}
        {currentTrack && !immersive.active ? (
          <button type="button" className="ui-btn ui-btn-ghost hero-full-screen" onClick={() => void immersive.enter()}>
            {stageText("open")}
          </button>
        ) : null}
      </section>

      {/* Mixer Panel - shows when active */}
      {mixerMode && !soloing && currentTrack && (
        <div className="player-mixer-panel">
          <MixerConsole onClose={toggleMixerMode} />
        </div>
      )}

      {/* THE FLOATING CONSOLE */}
      <PlayerConsoleDockPreview side={consoleLayout.snapPreview} />

      <aside
        ref={consoleRef}
        id={PLAYER_CONSOLE_ID}
        aria-label={tPlayerPage("console")}
        className={[
          "player-floating-console",
          consoleLayout.minimized ? "is-minimized" : "",
          consoleLayout.interaction === "move" ? "is-moving" : "",
          consoleLayout.interaction === "resize" ? "is-resizing" : "",
        ].filter(Boolean).join(" ")}
        style={consoleLayout.style}
      >
        <div className="player-status-area" onPointerDown={consoleLayout.onHeaderPointerDown}>
          <PlayerConsoleMoveHandle layout={consoleLayout} />
          <div className="studio-label">{tPlayerPage("nowPlaying")}</div>
          <div className="player-status-signal" title={tPlayerPage("liveSync")}>
            <div className="status-led" />
            <span className="status-text">{tPlayerPage("liveSync")}</span>
          </div>
          <button
            type="button"
            className="console-icon-btn console-icon-btn--immersive"
            onClick={() => void immersive.toggle()}
            aria-label={immersive.active ? tPlayerPage("exitImmersive") : tPlayerPage("openImmersive")}
            aria-pressed={immersive.active}
            title={immersive.active ? tPlayerPage("exitImmersive") : tPlayerPage("openImmersive")}
          >
            {immersive.active ? (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6" />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5" />
              </svg>
            )}
          </button>
          <PlayerConsoleLayoutButtons layout={consoleLayout} bodyId={PLAYER_CONSOLE_ID} />
        </div>

        {immersive.active && measuredParts ? (
          <div className="stage-view-switch" role="group" aria-label={stageText("view.label")}>
            {(["parts", "cover"] as const).map((view) => (
              <button key={view} type="button" aria-pressed={stageView === view} onClick={() => setStageView(view)}>
                {stageText(`view.${view}`)}
              </button>
            ))}
          </div>
        ) : null}

        {consoleTransport ? (
          <>
            <div className="player-controls-backstage">
              <button className="ui-btn" onClick={prevTrack} disabled={!currentTrack} aria-label={tPlayerPage("previous")}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="19 20 9 12 19 4 19 20" fill="currentColor" />
                  <line x1="5" y1="19" x2="5" y2="5" />
                </svg>
              </button>

              <button className="ui-btn btn-main" onClick={togglePlay} disabled={queueEmpty && !currentTrack} aria-label={isPlaying ? tPlayerPage("pause") : tPlayerPage("play")}>
                {isPlaying ? (
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
                    <rect x="6" y="4" width="4" height="16" rx="1" />
                    <rect x="14" y="4" width="4" height="16" rx="1" />
                  </svg>
                ) : (
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" style={{ marginLeft: "4px" }}>
                    <polygon points="5 3 19 12 5 21 5 3" />
                  </svg>
                )}
              </button>

              <button className="ui-btn" onClick={() => nextTrack()} disabled={!shuffle && currentIndex >= queue.length - 1 && repeatMode !== "all"} aria-label={tPlayerPage("next")}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="5 4 15 12 5 20 5 4" fill="currentColor" />
                  <line x1="19" y1="5" x2="19" y2="19" />
                </svg>
              </button>
            </div>

            <div className="player-progress" style={{ marginBottom: "var(--space-2)" }}>
              <div className="studio-label" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: "2px" }}>
                <span>{tPlayerPage("progress")}</span>
                {currentTrack ? (
                  <span>{formatTime(isDragging ? (dragValue / 100) * duration : currentTime)} / {formatTime(duration)}</span>
                ) : null}
              </div>
              {/* The A–B marker sits on the scrub track itself, so the highlight reads against the playhead. */}
              <div className="player-range-wrap">
              {segmentLoop && duration > 0 && <div className="segment-timeline" aria-label={tPlayerPage("loopRange", { start: segmentLoop.start.toFixed(1), end: segmentLoop.end.toFixed(1) })}><span style={{ marginLeft: `${segmentLoop.start / duration * 100}%`, width: `${(segmentLoop.end - segmentLoop.start) / duration * 100}%` }} /></div>}
              <input
                className="player-range"
                type="range"
                min="0"
                max="100"
                step="0.1"
                value={currentTrack ? (isDragging ? dragValue : (progress || 0)) : 0}
                disabled={!currentTrack}
                onPointerDown={handleSeekStart}
                onChange={handleSeekChange}
                onPointerUp={handleSeekEnd}
                aria-label={tPlayerPage("position")}
                aria-valuetext={`${formatTime(isDragging ? (dragValue / 100) * duration : currentTime)} of ${formatTime(duration)}`}
              />
              </div>
            </div>

            <div className={`console-gain ${muted ? "is-muted" : ""}`}>
              <div className="studio-label console-gain__label">{tPlayerPage("volume")}</div>
              <div className="console-gain__row">
                <button
                  type="button"
                  className="console-icon-btn console-icon-btn--mute"
                  onClick={toggleMute}
                  aria-label={muted ? tPlayerPage("unmute") : tPlayerPage("mute")}
                  aria-pressed={muted}
                  title={muted ? tPlayerPage("unmute") : tPlayerPage("mute")}
                >
                  <VolumeIcon volume={volume} muted={muted} size={16} />
                </button>
                <input
                  className="player-range"
                  type="range"
                  min="0"
                  max="100"
                  value={volume * 100}
                  onChange={handleVolume}
                  aria-label={tPlayerPage("outputVolume")}
                  aria-valuetext={`${Math.round(volume * 100)} percent`}
                />
              </div>
            </div>
          </>
        ) : null}

        {currentTrack && (
          <PlayerActionPanel
            actionState={panelTrackActions}
            loading={actionPanelLoading}
            stale={actionPanelStale || launchingRemix}
            // While the next track's actions load, keep showing the (inert)
            // previous state rather than flashing "Save".
            saved={Boolean((visibleTrackActions ?? panelTrackActions)?.library?.saved)}
            saving={savingTrack}
            onAction={handlePlayerAction}
            collapsed={actionsCollapsed}
            onToggleCollapsed={toggleActionsCollapsed}
          />
        )}

        {currentTrack && !actionTrackId && isOwnFileTrack(currentTrack) ? (
          // A listener's own file keeps what works on it (Add to playlist) and
          // says in one quiet line why the catalog actions are not here.
          <section className="player-action-own" aria-label={tPlayerPage("actions")}>
            <button
              type="button"
              className="player-action-chip player-action-chip--available"
              onClick={() => setShowAddToPlaylist(true)}
            >
              <ActionIcon k="add_to_playlist" />
              <span className="player-action-chip-copy">
                <span className="player-action-chip-label">{tPlayerPage("addToPlaylist")}</span>
              </span>
            </button>
            <span className="player-action-own__note">{tPlayerPage("localFile")}</span>
          </section>
        ) : null}

        {actionTrackId && !actionsCollapsed ? (
          // About this track and Ask the DJ start as two closed rows side by side; an
          // opened one takes the full width, so the queue keeps the room.
          <div className="player-track-extras">
            <TrackAboutPanel
              trackId={actionTrackId}
              sessionId={djSet && djSet.trackIds.includes(actionTrackId) ? djSet.sessionId : null}
              token={token}
              source="now_playing_about"
            />
            <AskDjBox
              token={token}
              sessionId={djSet && djSet.trackIds.includes(actionTrackId) ? djSet.sessionId : null}
              currentTrackId={actionTrackId}
              sessionTrackIds={djSet && djSet.trackIds.includes(actionTrackId) ? djSet.trackIds : []}
              surface="now_playing"
              collapsible
              onHandOff={(intent, text) => {
                handOffToDj({ intent, text });
                router.push("/dj");
              }}
            />
          </div>
        ) : null}

        <div className="queue-section" style={{ display: "flex", flexDirection: "column" }}>
          {/* One line, like the Session dock: Up next, where the queue stands, and two quiet icon actions. */}
          <div className="player-queue-head">
            <span className="studio-label">{tPlayerPage("upNext")}</span>
            <QueuePlace />
            <div className="queue-manifest-actions">
              <SaveQueuePlaylist compact />
              <ClearQueueButton compact />
            </div>
          </div>
          <PlayerDjQueueHeader queue={queue} />
          <TrackSelectionBar
            compact
            count={queueSelection.selected.length}
            items={getSelectionItems(queueSelection.selected)}
            onClear={queueSelection.clear}
          />
          <QueueDropLanes />
          <FeatureTip
            tipId="select-several-tracks"
            anchorRef={queueListRef}
            eligible={queue.length >= 3 && queueSelection.selected.length === 0}
          />
          <div
            ref={queueListRef}
            className="queue-list"
            style={{ overflowY: "auto", paddingRight: "8px" }}
            tabIndex={0}
            aria-label={tPlayerPage("queueLabel")}
            {...(queue.length > 0 ? queueSelection.listProps : {})}
            {...queueGapDrop.listProps}
          >
            {queue.length > 0 ? (
              queue.map((track, idx) => (
                <div
                  key={`${track.id}-${idx}`}
                  className={`queue-item ${currentIndex === idx ? "queue-item-active" : ""} ${queueSelection.isSelected(idx) ? "is-selected" : ""} ${queueSelection.isFocused(idx) ? "is-focused" : ""} ${queueGapDrop.rowDropClass(idx)}`}
                  {...queueSelection.rowProps(idx)}
                  {...queueGapDrop.rowProps(idx)}
                  onContextMenu={(e) => handleContextMenu(e, idx)}
                  // Drag a queue row to reorder it, or onto a playlist in the playlists panel.
                  draggable
                  onDragStart={(e) => startQueueRowDrag(e.dataTransfer, track, idx)}
                >
                  <div className="queue-item-left">
                    <div className="queue-item-name">{track.title}</div>
                    <TrackCredits
                      as="div"
                      className="queue-item-artist"
                      artist={track.artist}
                      artistFallback={tLabels("unknownArtist")}
                      artistHref={playerArtistHref({ ...track, releaseId: track.releaseId || releaseIdFromStreamUrl(track.remoteUrl) })}
                      insideRow
                    />
                    {isDjSetTrack(djSet, track) ? (
                      <PlayerQueueDjMark note={djSet?.picks?.[track.catalogTrackId || track.id]} />
                    ) : null}
                  </div>
                  <div className="queue-item-right">
                    {trackRepeatsFor(track) > 0 && (
                      <span className="queue-item-repeats" title={tPlayerPage("additionalRepeats", { count: trackRepeatsFor(track) })}>
                        <span aria-hidden="true">↻</span>{trackRepeatsFor(track)}
                        <span className="visually-hidden"> {tPlayerPage("additionalRepeats", { count: trackRepeatsFor(track) })}</span>
                      </span>
                    )}
                    <span className="queue-item-duration">{formatDuration(track.duration)}</span>
                    <button
                      type="button"
                      className="queue-remove-button"
                      onClick={(event) => {
                        event.stopPropagation();
                        removeFromQueue(idx);
                      }}
                      aria-label={tPlayerPage("removeNamed", { title: track.title })}
                      title={tPlayerPage("menu.removeFromQueue")}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  </div>
                  {currentIndex === idx ? <FlowSeam /> : null}
                </div>
              ))
            ) : (
              <div className="player-queue-empty">
                <span className="player-queue-empty__icon" aria-hidden="true">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 18V5l12-2v13" />
                    <circle cx="6" cy="18" r="3" />
                    <circle cx="18" cy="16" r="3" />
                  </svg>
                </span>
                <strong>{tPlayerPage("emptyTitle")}</strong>
                <span className="player-queue-empty__hint">
                  {tPlayerPage("emptyBody")}
                </span>
              </div>
            )}
          </div>
          {/* Under the queue, as in the Session dock: a closed row until it is needed. */}
          <ListeningControls key={currentTrack?.id} />
        </div>

        {currentTrack ? (
        <details className="player-share-section player-share-disclosure">
          <summary className="lc-kicker-row player-share-disclosure__summary">
            <span className="studio-label">{tPlayerPage("share")}</span>
            <span className="lc-caret" aria-hidden="true" />
          </summary>
          <SocialShare
            track={shareTrack}
            // A catalog track whose release id arrives with its actions: keep
            // the share row in place (inert) instead of flashing the
            // "not shareable" note, which would resize the console.
            pending={!shareTrack.releaseId && Boolean(actionTrackId) && !visibleTrackActions && !actionsFailed}
          />
        </details>
        ) : null}

        {consoleLayout.dock === "floating" && !consoleLayout.minimized && (
          <div
            className="console-resize-handle"
            onPointerDown={consoleLayout.onResizePointerDown}
            aria-hidden="true"
            title={tPlayerPage("resize")}
          />
        )}
      </aside>

      {showAddToPlaylist && currentTrack && (
        <AddToPlaylistModal
          tracks={[currentTrack]}
          onClose={() => setShowAddToPlaylist(false)}
        />
      )}

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={getTrackContextMenuItems(contextMenu.indices)}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}

export default function PlayerPage() {
  const t = useTranslations("PlayerPage");
  return (
    <Suspense fallback={<div>{t("loading")}</div>}>
      <PlayerContent />
    </Suspense>
  );
}
