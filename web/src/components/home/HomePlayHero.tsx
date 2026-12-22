"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { Release } from "../../lib/api";
import { AI_DJ_HREF } from "../../lib/aiDjRoute";
import { catalogArtistPlaybackTracks } from "../../lib/catalogArtistPlayback";
import { CollectionPlayButton } from "../player/CollectionPlayButton";
import { HomeReleaseArtwork } from "./HomeReleaseArtwork";

const WALL_COVERS = 9;

type HomePlayHeroProps = {
  /** The set to play, one track per release (`firstListenSet`). */
  set: Release[];
  onPlay: () => void;
  /** Nobody is signed in: say that playing needs no account. */
  guest?: boolean;
};

/**
 * Home hero when no show is open (#3026): the music itself. One large Play
 * starts a short set, for signed-out visitors too, and the covers on the wall
 * are the ones it plays. The light behind them is the first cover, blurred
 * once: nothing here animates while the page is idle.
 */
export function HomePlayHero({ set, onPlay, guest = false }: HomePlayHeroProps) {
  const t = useTranslations("HomePlayHero");
  const tracks = catalogArtistPlaybackTracks(set);
  const first = tracks[0];
  if (!first) return <HomeCatalogEmptyHero />;
  const covers = Array.from({ length: WALL_COVERS }, (_, index) => set[index % set.length]);

  return (
    <div className="ng-hero ng-hero--play">
      <div className="ng-play-hero__light" aria-hidden>
        <Cover release={set[0]} sizes="96px" />
      </div>
      <div className="ng-play-hero__wall" aria-hidden>
        {covers.map((release, index) => (
          <span key={`${release.id}-${index}`} className="ng-play-hero__cover">
            <Cover release={release} sizes="(max-width: 767px) 40vw, 220px" />
          </span>
        ))}
      </div>
      <div className="ng-hero__card">
        <h2 className="ng-hero__title">{t("title")}</h2>
        <p className="ng-hero__body">{t(guest ? "bodyGuest" : "body", { count: tracks.length })}</p>
        <div className="ng-hero__actions">
          <CollectionPlayButton
            trackIds={tracks.map((track) => track.id)}
            label={t("play")}
            collectionName={t("setName")}
            className="ng-play-hero__play"
            onPlay={onPlay}
          />
          <Link href={AI_DJ_HREF} className="ng-btn ng-btn--glass">
            {t("dj")}
          </Link>
        </div>
        <p className="ng-play-hero__first">
          {first.artist
            ? t("startsWith", { title: first.title, artist: first.artist })
            : t("startsWithTitle", { title: first.title })}
        </p>
      </div>
    </div>
  );
}

/** The catalog has nothing to play yet: say so, and offer the next step. */
export function HomeCatalogEmptyHero() {
  const t = useTranslations("HomePlayHero");
  return (
    <div className="ng-hero ng-hero--empty">
      <div className="ng-hero__card">
        <h2 className="ng-hero__title">{t("emptyTitle")}</h2>
        <p className="ng-hero__body">{t("emptyBody")}</p>
        <div className="ng-hero__actions">
          <Link href="/artist/upload" className="ng-btn ng-btn--primary">
            {t("emptyUpload")}
          </Link>
          <Link href="/shows" className="ng-btn ng-btn--glass">
            {t("emptyShows")}
          </Link>
        </div>
      </div>
    </div>
  );
}

function Cover({ release, sizes }: { release: Release; sizes: string }) {
  if (release.artworkMimeType) {
    return (
      <HomeReleaseArtwork
        releaseId={release.id}
        mimeType={release.artworkMimeType}
        artworkRevision={release.artworkRevision}
        alt=""
        sizes={sizes}
      />
    );
  }
  return <span className="ng-play-hero__blank">{release.title.slice(0, 1)}</span>;
}
