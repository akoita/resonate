"use client";

import { useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { useToast } from "../ui/Toast";
import { RemoveIcon, SaveToLibraryIcon } from "../ui/MenuIcons";
import type { ContextMenuItem } from "../ui/ContextMenu";
import { removeSavedPlaylistAPI, savePlaylistAPI, type PublicPlaylistSummary } from "../../lib/api";
import { recordProductAnalyticsFromBrowser } from "../../lib/productAnalytics";
import { notifySavedPlaylistsChanged } from "../../lib/savedPlaylistsEvents";
import { setSavedPlaylistEntry, useSavedPlaylistIndex } from "../../lib/savedPlaylistIndex";

/**
 * The "Add to Library" / "Remove from Library" item a public playlist card
 * adds to its menu, so a listener can keep someone's playlist without opening
 * it. Returns null for the listener's own playlists (they are already in the
 * library). Signed-out listeners get the item too, and a prompt to sign in.
 */
export function usePlaylistLibraryItem(
  playlist: Pick<PublicPlaylistSummary, "id" | "name" | "ownerUserId">,
  enabled = true,
): ContextMenuItem | null {
  const { token, userId } = useAuth();
  const { addToast } = useToast();
  const saved = useSavedPlaylistIndex(token, enabled);
  const [busy, setBusy] = useState(false);

  if (!enabled) return null;
  if (userId && playlist.ownerUserId === userId) return null;

  const savedPlaylistId = saved.get(playlist.id) ?? null;

  const save = async () => {
    if (!token) {
      addToast({ type: "info", title: "Sign in to save", message: "Sign in to keep playlists in your library." });
      return;
    }
    setBusy(true);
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
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!token || !savedPlaylistId) return;
    setBusy(true);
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
      setBusy(false);
    }
  };

  return savedPlaylistId
    ? { label: "Remove from Library", icon: <RemoveIcon />, onClick: () => void remove(), disabled: busy }
    : { label: "Add to Library", icon: <SaveToLibraryIcon />, onClick: () => void save(), disabled: busy };
}
