"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { listArtistReleases, type Release } from "../../lib/api";
import { publicReleaseHref } from "../../lib/artistRoutes";
import { formatReleaseType, getCatalogReleaseArtworkUrl } from "../../lib/catalogDisplay";
import styles from "./release.module.css";

const LIMIT = 6;

type MoreByArtistProps = {
  /** The credited artist's own profile, never the uploading account. */
  artistId: string;
  artistName: string;
  releaseId: string;
};

/** Other public releases by the credited artist. Nothing shows when this is the only one. */
export function MoreByArtist({ artistId, artistName, releaseId }: MoreByArtistProps) {
  const t = useTranslations("Release");
  const [releases, setReleases] = useState<Release[]>([]);

  useEffect(() => {
    let active = true;
    listArtistReleases(artistId)
      .then((list) => {
        if (active) setReleases(list.filter((release) => release.id !== releaseId).slice(0, LIMIT));
      })
      .catch(() => {
        // An extra rail: leave it out when it can't load.
      });
    return () => {
      active = false;
    };
  }, [artistId, releaseId]);

  if (releases.length === 0) return null;
  return (
    <section aria-labelledby="release-more-title" data-testid="release-more-by-artist">
      <h2 id="release-more-title" className={styles.sectionTitle}>{t("moreBy", { artist: artistName })}</h2>
      <ul className={styles.moreGrid}>
        {releases.map((release) => {
          const cover = getCatalogReleaseArtworkUrl(release);
          const year = release.releaseDate ? new Date(release.releaseDate).getFullYear() : null;
          return (
            <li key={release.id}>
              <Link href={publicReleaseHref(release.id)} prefetch={false} className={styles.moreCard}>
                <span className={styles.moreCover}>
                  {cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={cover} alt="" loading="lazy" decoding="async" />
                  ) : (
                    <span aria-hidden="true">{release.title.trim().charAt(0).toUpperCase() || "♪"}</span>
                  )}
                </span>
                <span className={styles.moreTitle}>{release.title}</span>
                <span className={styles.moreMeta}>{[formatReleaseType(release.type), year].filter(Boolean).join(" · ")}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
