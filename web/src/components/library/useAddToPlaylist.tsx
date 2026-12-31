"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import type { LocalTrack } from "../../lib/localLibrary";
import { useUIStore } from "../../lib/uiStore";
import { useToast } from "../ui/Toast";

/**
 * Opens the app-wide "Add to Playlist" picker (the `AddToPlaylistModal` that
 * `AppShell` renders from `uiStore`) for a set of tracks. One picker for every
 * surface — catalog cards, library selection, library artist page — so the
 * flow and its toasts read the same everywhere.
 *
 * `emptyMessage` is shown instead of opening an empty picker.
 */
export function useAddToPlaylist() {
  const t = useTranslations("AddToPlaylist");
  const setTracksToAddToPlaylist = useUIStore((state) => state.setTracksToAddToPlaylist);
  const { addToast } = useToast();

  const openAddToPlaylist = useCallback(
    (tracks: LocalTrack[], emptyMessage = t("noTracks")) => {
      if (tracks.length === 0) {
        addToast({ type: "info", title: t("noTracksTitle"), message: emptyMessage });
        return;
      }
      setTracksToAddToPlaylist(tracks);
    },
    [addToast, setTracksToAddToPlaylist, t],
  );

  return { openAddToPlaylist };
}
