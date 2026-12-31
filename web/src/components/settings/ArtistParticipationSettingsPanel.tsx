"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { getArtistMe, type ArtistProfile } from "../../lib/api";
import { UploadsForSettings } from "./UploadsForSettings";
import { ArtistParticipationPanel } from "../participation/ArtistParticipationPanel";

type Props = {
  token: string | null | undefined;
};

/**
 * Settings → Artist (#2666): the participation agreement the artist accepted
 * and their consent choices, which replace the single remix switch. Above it,
 * whose music the account uploads.
 */
export default function ArtistParticipationSettingsPanel({ token }: Props) {
  const t = useTranslations("ArtistSettings");
  const tCommon = useTranslations("Common");
  const [artist, setArtist] = useState<ArtistProfile | null | undefined>(undefined);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getArtistMe(token)
      .then((profile) => {
        if (!cancelled) setArtist(profile);
      })
      .catch(() => {
        if (!cancelled) setArtist(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <>
    {artist && token ? <UploadsForSettings token={token} artist={artist} /> : null}
    <div className="settings-section">
      <div className="settings-section-header">
        <div>
          <h3 className="settings-section-title">{t("agreement.title")}</h3>
          <p className="home-subtitle">
            {t("agreement.lead")}
          </p>
        </div>
      </div>
      {artist === undefined ? (
        <p className="home-subtitle" role="status">{tCommon("loading")}</p>
      ) : artist === null || !token ? (
        <div className="artist-remix-empty">
          <strong>{t("agreement.noProfile")}</strong>
          <p>{t("agreement.noProfileHint")}</p>
          <Link href="/artist/onboarding">{t("agreement.setUp")}</Link>
        </div>
      ) : (
        <ArtistParticipationPanel token={token} artistId={artist.id} mode="settings" />
      )}
    </div>
    </>
  );
}
