"use client";

import { useCallback, useState } from "react";
import type { Release } from "../../lib/api";
import type { CatalogArtistSummary } from "../../lib/catalogDisplay";
import { mapReleaseToLocalTracks } from "../../lib/catalogReleaseTracks";
import { saveTracksMetadata, type LocalTrack } from "../../lib/localLibrary";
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
 * so the same card offers the same actions wherever it appears.
 */
export function useCatalogReleaseActions() {
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const { addToast } = useToast();
  const { openAddToPlaylist } = useAddToPlaylist();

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

      setSavingKey(key);
      try {
        await saveTracksMetadata(tracks, "remote");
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
    [addToast],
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
      {
        icon: "library_add",
        label: `Save ${release.title} to library`,
        onClick: () => void saveToLibrary(`release:${release.id}`, release.title, mapReleaseToLocalTracks(release)),
        disabled: !release.tracks?.length,
        busy: savingKey === `release:${release.id}`,
      },
    ],
    [openAddToPlaylist, saveToLibrary, savingKey],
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
        {
          icon: "library_add",
          label: `Save ${artist.name}'s tracks to library`,
          onClick: () => void saveToLibrary(`artist:${artist.key}`, artist.name, artistLibraryTracks(artist)),
          disabled: empty,
          busy: savingKey === `artist:${artist.key}`,
        },
      ];
    },
    [openAddToPlaylist, saveToLibrary, savingKey],
  );

  return { releaseActions, artistActions };
}
