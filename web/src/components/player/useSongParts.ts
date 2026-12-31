"use client";

import { useEffect, useMemo, useState } from "react";
import { getTrackLoudness } from "../../lib/api";
import type { TrackLoudness } from "../../lib/loudness";
import { songParts, type SongParts } from "../../lib/songParts";

/** The parts of a catalog track, or null: no track, not measured yet, or not readable. */
export function useSongParts(trackId: string | null, stems: { type: string }[] | undefined, token: string | null): SongParts | null {
  const [found, setFound] = useState<{ trackId: string; loudness: TrackLoudness | null } | null>(null);
  useEffect(() => {
    if (!trackId) return;
    let current = true;
    getTrackLoudness(trackId, token).then(
      (loudness) => current && setFound({ trackId, loudness }),
      // The cover stays, as for a song that isn't measured.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [trackId, token]);
  const types = stems?.map(({ type }) => type).join() ?? "";
  return useMemo(
    () => (trackId && found?.trackId === trackId ? songParts(found.loudness, types.split(",").filter(Boolean)) : null),
    [found, trackId, types],
  );
}
