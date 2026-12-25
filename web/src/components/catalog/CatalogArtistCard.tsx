import Link from "next/link";
import { useTranslations } from "next-intl";
import { artistProfileHref, catalogArtistHref } from "../../lib/artistRoutes";
import { displayGenre, type CatalogArtistSummary } from "../../lib/catalogDisplay";
import {
  CatalogCardActions,
  CatalogCardPlayButton,
  CatalogMonogram,
  CatalogReleaseArtwork,
  type CatalogCardAction,
} from "./CatalogReleaseCard";

/**
 * Credited artist in catalog grids: circular latest-release artwork (else a
 * monogram), the name, pluralized release/stem counts, and the main genre.
 * With `queueable`, the portrait carries the release card's buttons: the queue
 * menu (also on right-click), the given `actions` (Add to playlist, Save to
 * library) and, with `onPlay`, a play button, all without opening the profile.
 */
export function CatalogArtistCard({
  artist,
  onSelect,
  onPlay,
  actions,
  queueable = false,
}: {
  artist: CatalogArtistSummary;
  onSelect?: (artist: CatalogArtistSummary) => void;
  onPlay?: (artist: CatalogArtistSummary) => void;
  actions?: CatalogCardAction[];
  /** Offer Play Next / Add to Queue from the card. Needs the player provider. */
  queueable?: boolean;
}) {
  const t = useTranslations("Labels");
  const genre = displayGenre(artist.latestRelease?.genre) ?? displayGenre(Array.from(artist.genres)[0]);
  const meta = `${t("count.releases", { count: artist.releaseCount })} · ${t("count.stems", { count: artist.stemCount })}`;

  const link = (
    <Link
      href={artist.artistId ? artistProfileHref(artist.artistId) : catalogArtistHref(artist.name)}
      className="ng-cat-artist"
      onClick={onSelect ? () => onSelect(artist) : undefined}
    >
      <span className="ng-cat-artist__art">
        {artist.latestRelease ? (
          <CatalogArtistArtwork artist={artist} />
        ) : (
          <CatalogMonogram name={artist.name} />
        )}
      </span>
      <span className="ng-cat-artist__name">{artist.name}</span>
      <span className="ng-cat-artist__meta">{meta}</span>
      {genre && <span className="ng-cat-artist__genre">{genre}</span>}
    </Link>
  );

  if (!queueable) return link;

  const canPlay = Boolean(onPlay) && artist.releases.some((release) => release.tracks?.length);

  // The buttons are siblings of the link (never nested in it), laid over the
  // portrait by an overlay box that mirrors the portrait's square.
  return (
    <div className="ng-cat-artist-wrap" data-card-queue="">
      {link}
      <span className="ng-cat-artist__queue">
        <CatalogCardActions
          className="ng-cat-card__actions ng-cat-artist__actions"
          queueTarget={{ kind: "artist", title: artist.name, releases: artist.releases }}
          actions={actions}
        />
        {canPlay && (
          <CatalogCardPlayButton
            className="ng-cat-card__play ng-cat-artist__play"
            title={artist.name}
            onPlay={() => onPlay?.(artist)}
          />
        )}
      </span>
    </div>
  );
}

function CatalogArtistArtwork({ artist }: { artist: CatalogArtistSummary }) {
  const release = artist.latestRelease;
  if (!release || (!release.artworkUrl && !release.artworkMimeType)) {
    return <CatalogMonogram name={artist.name} />;
  }
  return <CatalogReleaseArtwork release={release} sizes="(max-width: 640px) 45vw, 180px" />;
}
