"use client";

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import type { Release } from "../../lib/api";
import type { CatalogArtistSummary } from "../../lib/catalogDisplay";
import { mapReleaseToLocalTracks } from "../../lib/catalogReleaseTracks";
import { deleteTracks, saveTracksMetadata, type LocalTrack } from "../../lib/localLibrary";
import {
  addSavedTracks,
  allTracksSaved,
  readSavedTrackIndex,
  removeSavedTracks,
  savedRowIds,
  useSavedTrackIndex,
} from "../../lib/savedTrackIndex";
import { useAuth } from "../auth/AuthProvider";
import { useRequireSignIn } from "../auth/useRequireSignIn";
import { useAddToPlaylist } from "../library/useAddToPlaylist";
import { useToast } from "../ui/Toast";
import type { CatalogCardAction } from "./CatalogReleaseCard";

/** Every track of an artist's releases, newest release first, each track once. */
export function artistLibraryTracks(artist: Pick<CatalogArtistSummary, "releases">): LocalTrack[] {
  const seen = new Set<string>();
  return artist.releases.flatMap(mapReleaseToLocalTracks).filter((track) => {
    if (seen.has(track.id)) return false;
    seen.add(track.id);
    return true;
  });
}

/**
 * The "Add to playlist" and "Save to library" overlay actions of catalog
 * release and artist cards, shared by `/catalog` and the home catalog snapshot
 * so the same card offers the same actions wherever it appears. Like a public
 * playlist card, Save to library is a toggle: once every track is in the
 * library the button shows as saved and offers Remove from library.
 */
export function useCatalogReleaseActions() {
  const t = useTranslations("CatalogCards");
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const { addToast } = useToast();
  const { openAddToPlaylist } = useAddToPlaylist();
  const { token } = useAuth();
  const requireSignIn = useRequireSignIn();
  const saved = useSavedTrackIndex(token);

  const saveToLibrary = useCallback(
    async (key: string, title: string, tracks: LocalTrack[]) => {
      if (tracks.length === 0) {
        addToast({
          type: "info",
          title: t("noTracksTitle"),
          message: t("noTracks", { title }),
        });
        return;
      }

      if (!requireSignIn("library")) return;

      setSavingKey(key);
      try {
        addSavedTracks(await saveTracksMetadata(tracks, "remote"));
        addToast({
          type: "success",
          title: t("savedTitle"),
          message: t("saved", { count: tracks.length, title }),
        });
      } catch (error) {
        console.error("Failed to save catalog tracks to library:", error);
        addToast({
          type: "error",
          title: t("saveFailedTitle"),
          message: t("saveFailed", { title }),
        });
      } finally {
        setSavingKey(null);
      }
    },
    [addToast, requireSignIn, t],
  );

  const removeFromLibrary = useCallback(
    async (key: string, title: string, tracks: LocalTrack[]) => {
      const ids = tracks.map((track) => track.id);
      setSavingKey(key);
      try {
        await deleteTracks(savedRowIds(readSavedTrackIndex(), ids));
        removeSavedTracks(ids);
        addToast({ type: "success", title: t("removedTitle"), message: t("removed", { title }) });
      } catch (error) {
        console.error("Failed to remove catalog tracks from library:", error);
        addToast({ type: "error", title: t("removeFailedTitle"), message: t("tryAgain") });
      } finally {
        setSavingKey(null);
      }
    },
    [addToast, t],
  );

  const libraryAction = useCallback(
    (key: string, title: string, labelTitle: string, tracks: LocalTrack[], disabled: boolean): CatalogCardAction => {
      const isSaved = allTracksSaved(saved, tracks.map((track) => track.id));
      return isSaved
        ? {
            icon: "library_add_check",
            label: t("removeNamed", { labelTitle }),
            onClick: () => void removeFromLibrary(key, title, tracks),
            disabled,
            busy: savingKey === key,
            pressed: true,
          }
        : {
            icon: "library_add",
            label: t("saveNamed", { labelTitle }),
            onClick: () => void saveToLibrary(key, title, tracks),
            disabled,
            busy: savingKey === key,
            pressed: false,
          };
    },
    [removeFromLibrary, saveToLibrary, saved, savingKey, t],
  );

  const releaseActions = useCallback(
    (release: Release): CatalogCardAction[] => [
      {
        icon: "playlist_add",
        label: t("addToPlaylist", { title: release.title }),
        onClick: () =>
          openAddToPlaylist(
            mapReleaseToLocalTracks(release),
            t("noTracks", { title: release.title }),
          ),
        disabled: !release.tracks?.length,
      },
      libraryAction(
        `release:${release.id}`,
        release.title,
        release.title,
        mapReleaseToLocalTracks(release),
        !release.tracks?.length,
      ),
    ],
    [libraryAction, openAddToPlaylist, t],
  );

  const artistActions = useCallback(
    (artist: CatalogArtistSummary): CatalogCardAction[] => {
      const empty = !artist.releases.some((release) => release.tracks?.length);
      return [
        {
          icon: "playlist_add",
          label: t("addArtistToPlaylist", { name: artist.name }),
          onClick: () =>
            openAddToPlaylist(
              artistLibraryTracks(artist),
              t("noTracks", { title: artist.name }),
            ),
          disabled: empty,
        },
        libraryAction(`artist:${artist.key}`, artist.name, t("artistTracks", { name: artist.name }), artistLibraryTracks(artist), empty),
      ];
    },
    [libraryAction, openAddToPlaylist, t],
  );

  return { releaseActions, artistActions };
}
