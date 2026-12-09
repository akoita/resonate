"use client";

import { useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { useToast } from "../ui/Toast";
import { useAddToPlaylist } from "../library/useAddToPlaylist";
import { removeSavedPlaylistAPI, savePlaylistAPI, type PublicPlaylistSummary } from "../../lib/api";
import { resolveCardQueueTracks } from "../../lib/cardQueue";
import { usePlayer } from "../../lib/playerContext";
import { recordProductAnalyticsFromBrowser } from "../../lib/productAnalytics";
import { notifySavedPlaylistsChanged } from "../../lib/savedPlaylistsEvents";
import { setSavedPlaylistEntry, useSavedPlaylistIndex } from "../../lib/savedPlaylistIndex";
import type { CatalogCardAction } from "./CatalogReleaseCard";

type PlaylistRef = Pick<PublicPlaylistSummary, "id" | "name" | "ownerUserId">;

/**
 * The overlay actions of a public playlist card, matching a release card's:
 * Add to playlist, Add to library (a toggle: Remove from library once saved),
 * and Play. Add to library is left out on the listener's own playlists, which
 * are already in their library. Signed-out listeners are asked to sign in.
 */
export function usePlaylistCardActions(playlist: PlaylistRef) {
  const { token, userId } = useAuth();
  const { addToast } = useToast();
  const { openAddToPlaylist } = useAddToPlaylist();
  const { playQueue } = usePlayer();
  const saved = useSavedPlaylistIndex(token);
  const [busy, setBusy] = useState<"library" | "playlist" | "play" | null>(null);

  const own = Boolean(userId) && playlist.ownerUserId === userId;
  const savedPlaylistId = saved.get(playlist.id) ?? null;
  const target = { kind: "playlist" as const, title: playlist.name, playlistId: playlist.id };
  const noTracks = `${playlist.name} has no playable tracks yet.`;

  const loadTracks = async (step: "playlist" | "play") => {
    setBusy(step);
    try {
      return await resolveCardQueueTracks(target);
    } catch {
      addToast({ type: "error", title: "Couldn't load the playlist", message: "Please try again." });
      return null;
    } finally {
      setBusy(null);
    }
  };

  const addToPlaylist = async () => {
    const tracks = await loadTracks("playlist");
    if (tracks) openAddToPlaylist(tracks, noTracks);
  };

  const play = async () => {
    const tracks = await loadTracks("play");
    if (!tracks) return;
    if (tracks.length === 0) {
      addToast({ type: "info", title: "Nothing to play", message: noTracks });
      return;
    }
    void playQueue(tracks, 0, { playlistId: playlist.id, publicPlaylist: true });
  };

  const save = async () => {
    if (!token) {
      addToast({ type: "info", title: "Sign in to save", message: "Sign in to keep playlists in your library." });
      return;
    }
    setBusy("library");
    try {
      const result = await savePlaylistAPI(token, playlist.id);
      setSavedPlaylistEntry(playlist.id, result.savedPlaylistId);
      notifySavedPlaylistsChanged();
      addToast({ type: "success", title: "Added to library", message: `“${playlist.name}” is now in your library.` });
      recordProductAnalyticsFromBrowser("playlist.saved", {
        source: "catalog_card",
        subjectType: "playlist",
        subjectId: playlist.id,
        payload: { playlistId: playlist.id },
      });
    } catch {
      addToast({ type: "error", title: "Couldn't save", message: "Please try again." });
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!token || !savedPlaylistId) return;
    setBusy("library");
    try {
      await removeSavedPlaylistAPI(savedPlaylistId, token);
      setSavedPlaylistEntry(playlist.id, null);
      notifySavedPlaylistsChanged();
      addToast({ type: "success", title: "Removed", message: `“${playlist.name}” is no longer in your library.` });
      recordProductAnalyticsFromBrowser("playlist.removed_from_library", {
        source: "catalog_card",
        subjectType: "playlist",
        subjectId: playlist.id,
        payload: { playlistId: playlist.id },
      });
    } catch {
      addToast({ type: "error", title: "Couldn't remove", message: "Please try again." });
    } finally {
      setBusy(null);
    }
  };

  const actions: CatalogCardAction[] = [
    {
      icon: "playlist_add",
      label: `Add ${playlist.name} to playlist`,
      onClick: () => void addToPlaylist(),
      busy: busy === "playlist",
    },
  ];
  if (!own) {
    actions.push(
      savedPlaylistId
        ? {
            icon: "library_add_check",
            label: `Remove ${playlist.name} from library`,
            onClick: () => void remove(),
            busy: busy === "library",
            pressed: true,
          }
        : {
            icon: "library_add",
            label: `Add ${playlist.name} to library`,
            onClick: () => void save(),
            busy: busy === "library",
            pressed: false,
          },
    );
  }

  return { actions, play: () => void play(), playing: busy === "play" };
}
