"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { updateArtistSettings, type ArtistProfile, type ArtistUploadsFor } from "../../lib/api";
import { UploadsForChoice } from "../artist/UploadsForChoice";

/** Settings → Artist: switch between uploading your own music and managing other artists. */
export function UploadsForSettings({ token, artist }: { token: string; artist: ArtistProfile }) {
  const t = useTranslations("UploadsFor");
  const [value, setValue] = useState<ArtistUploadsFor | null>(artist.uploadsFor ?? null);
  const [status, setStatus] = useState<"saving" | "saved" | "failed" | null>(null);
  const saving = useRef(false);

  const save = async (next: ArtistUploadsFor) => {
    if (saving.current) return;
    saving.current = true;
    const previous = value;
    setValue(next);
    setStatus("saving");
    try {
      await updateArtistSettings(token, artist.id, { uploadsFor: next });
      setStatus("saved");
    } catch {
      setValue(previous);
      setStatus("failed");
    } finally {
      saving.current = false;
    }
  };

  return (
    <div className="settings-section">
      <div className="settings-section-header">
        <div>
          <h3 className="settings-section-title">{t("settingsTitle")}</h3>
          <p className="home-subtitle">{t("settingsLede", { name: artist.displayName })}</p>
        </div>
      </div>
      <UploadsForChoice value={value} onChange={(next) => void save(next)} />
      <p className="settings-copy" role="status">{status ? t(status) : null}</p>
    </div>
  );
}
