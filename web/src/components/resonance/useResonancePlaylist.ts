"use client";

import { useCallback, useEffect, useState } from "react";
import { getResonancePlaylist, type ResonancePlaylistLink, saveResonancePlaylist } from "../../lib/api";
import { syncPlaylists } from "../../lib/playlistStore";
import { useAuth } from "../auth/AuthProvider";

/** Where the Library opens one playlist. */
export function libraryPlaylistHref(playlistId: string) {
  return `/library?tab=playlists&playlist=${encodeURIComponent(playlistId)}`;
}

/**
 * The listener's "Resonance <year>" playlist, if they saved it. Saving again
 * refreshes it with the year's latest top songs. The playlist is Resonance's
 * record of the year: the listener keeps, plays, shares or deletes it, but
 * cannot rename it or change its songs.
 */
export function useResonancePlaylist(year: number, enabled: boolean) {
  const { token } = useAuth();
  const [playlist, setPlaylist] = useState<ResonancePlaylistLink | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token || !enabled) return;
    let cancelled = false;
    setPlaylist(null);
    getResonancePlaylist(token, year).then(
      (value) => {
        if (!cancelled) setPlaylist(value);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [token, year, enabled]);

  const save = useCallback(async () => {
    if (!token) return null;
    setBusy(true);
    try {
      const value = await saveResonancePlaylist(token, year);
      setPlaylist(value);
      // So the Library and the playlist panel show it straight away.
      await syncPlaylists().catch(() => undefined);
      return value;
    } finally {
      setBusy(false);
    }
  }, [token, year]);

  return { playlist, busy, save };
}
