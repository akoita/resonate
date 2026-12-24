"use client";

import { useCallback, useState } from "react";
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
          title: "No tracks yet",
          message: `${title} does not have playable tracks in the catalog yet.`,
        });
        return;
      }

      if (!requireSignIn("Your library is part of your account.")) return;

      setSavingKey(key);
      try {
        addSavedTracks(await saveTracksMetadata(tracks, "remote"));
        addToast({
          type: "success",
          title: "Saved to Library",
          message: `Saved ${tracks.length} track${tracks.length > 1 ? "s" : ""} from ${title}.`,
        });
      } catch (error) {
        console.error("Failed to save catalog tracks to library:", error);
        addToast({
          type: "error",
          title: "Save failed",
          message: `Could not save ${title} to your library.`,
        });
      } finally {
        setSavingKey(null);
      }
    },
    [addToast, requireSignIn],
  );

  const removeFromLibrary = useCallback(
    async (key: string, title: string, tracks: LocalTrack[]) => {
      const ids = tracks.map((track) => track.id);
      setSavingKey(key);
      try {
        await deleteTracks(savedRowIds(readSavedTrackIndex(), ids));
        removeSavedTracks(ids);
        addToast({ type: "success", title: "Removed", message: `${title} is no longer in your library.` });
      } catch (error) {
        console.error("Failed to remove catalog tracks from library:", error);
        addToast({ type: "error", title: "Couldn't remove", message: "Please try again." });
      } finally {
        setSavingKey(null);
      }
    },
    [addToast],
  );

  const libraryAction = useCallback(
    (key: string, title: string, labelTitle: string, tracks: LocalTrack[], disabled: boolean): CatalogCardAction => {
      const isSaved = allTracksSaved(saved, tracks.map((track) => track.id));
      return isSaved
        ? {
            icon: "library_add_check",
            label: `Remove ${labelTitle} from library`,
            onClick: () => void removeFromLibrary(key, title, tracks),
            disabled,
            busy: savingKey === key,
            pressed: true,
          }
        : {
            icon: "library_add",
            label: `Save ${labelTitle} to library`,
            onClick: () => void saveToLibrary(key, title, tracks),
            disabled,
            busy: savingKey === key,
            pressed: false,
          };
    },
    [removeFromLibrary, saveToLibrary, saved, savingKey],
  );

  const releaseActions = useCallback(
    (release: Release): CatalogCardAction[] => [
      {
        icon: "playlist_add",
        label: `Add ${release.title} to playlist`,
        onClick: () =>
          openAddToPlaylist(
            mapReleaseToLocalTracks(release),
            `${release.title} does not have playable tracks in the catalog yet.`,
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
    [libraryAction, openAddToPlaylist],
  );

  const artistActions = useCallback(
    (artist: CatalogArtistSummary): CatalogCardAction[] => {
      const empty = !artist.releases.some((release) => release.tracks?.length);
      return [
        {
          icon: "playlist_add",
          label: `Add ${artist.name}'s tracks to playlist`,
          onClick: () =>
            openAddToPlaylist(
              artistLibraryTracks(artist),
              `${artist.name} does not have playable tracks in the catalog yet.`,
            ),
          disabled: empty,
        },
        libraryAction(`artist:${artist.key}`, artist.name, `${artist.name}'s tracks`, artistLibraryTracks(artist), empty),
      ];
    },
    [libraryAction, openAddToPlaylist],
  );

  return { releaseActions, artistActions };
}
