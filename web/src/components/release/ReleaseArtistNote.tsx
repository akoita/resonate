"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { getTrackAbout } from "../../lib/api";
import styles from "./release.module.css";

type Note = { name: string; text: string; track: string | null };

/**
 * The artist's own words, right under the header (#3029): their note on the
 * opening track, or else the note on their profile. Nothing shows when the
 * artist wrote neither.
 */
export function ReleaseArtistNote({ trackId, trackTitle }: { trackId: string; trackTitle: string }) {
  const t = useTranslations("Release");
  const [note, setNote] = useState<Note | null>(null);

  useEffect(() => {
    let active = true;
    getTrackAbout(trackId)
      .then((about) => {
        if (!active) return;
        const own = about.trackNote?.value;
        const profile = about.artistNote.value;
        setNote(own ? { ...own, track: trackTitle } : profile ? { name: profile.name, text: profile.text, track: null } : null);
      })
      .catch(() => {
        // The note is an extra: the page stands without it.
      });
    return () => {
      active = false;
    };
  }, [trackId, trackTitle]);

  if (!note) return null;
  return (
    <figure className={styles.note} data-testid="release-artist-note">
      <blockquote>{note.text}</blockquote>
      <figcaption>
        {note.track ? t("noteOnTrack", { name: note.name, title: note.track }) : t("noteFromProfile", { name: note.name })}
      </figcaption>
    </figure>
  );
}
