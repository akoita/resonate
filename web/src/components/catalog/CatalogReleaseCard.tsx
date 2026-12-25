import Link from "next/link";
import { useTranslations } from "next-intl";
import type { Release } from "../../lib/api";
import { publicReleaseHref } from "../../lib/artistRoutes";
import {
  displayGenre,
  getArtistName,
  getCatalogReleaseArtworkUrl,
  getCatalogSortTime,
} from "../../lib/catalogDisplay";
import { AiDisclosureBadge } from "../content/AiDisclosureBadge";
import { HomeReleaseArtwork } from "../home/HomeReleaseArtwork";
import { CardQueueButton } from "../ui/CardQueueButton";
import type { CardQueueTarget } from "../../lib/cardQueue";
import { useLabels } from "../../i18n/useLabels";

/*
 * Action icons are rendered as literal ligatures so the Material Symbols subset
 * guard (`lib/iconFontSubset.test.ts`) can prove the font covers them. Add a
 * new action icon here (and to the subset in `app/layout.tsx`).
 */
const CATALOG_CARD_ACTION_ICONS = {
  library_add: <span className="ms-icon" aria-hidden>library_add</span>,
  library_add_check: <span className="ms-icon" data-fill="1" aria-hidden>library_add_check</span>,
  playlist_add: <span className="ms-icon" aria-hidden>playlist_add</span>,
};

export type CatalogCardActionIcon = keyof typeof CATALOG_CARD_ACTION_ICONS;

export type CatalogCardAction = {
  icon: CatalogCardActionIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  /** For a toggle (e.g. a playlist already in the library): its on state. */
  pressed?: boolean;
};

const CARD_ARTWORK_SIZES = "(max-width: 640px) 50vw, 220px";

/**
 * Artwork-first release card shared by `/catalog` and the home catalog
 * snapshot. The title link is stretched over the whole card, so the play and
 * secondary action buttons stay sibling interactive elements (never nested in
 * the link). With `queueable`, the card also offers Play Next / Add to Queue
 * from a hover button and a right-click menu, without opening or playing it.
 */
export function CatalogReleaseCard({
  release,
  onSelect,
  onPlay,
  actions,
  queueable = false,
}: {
  release: Release;
  onSelect?: (release: Release) => void;
  onPlay?: (release: Release) => void;
  actions?: CatalogCardAction[];
  /** Offer queueing from the card. Needs the player provider. */
  queueable?: boolean;
}) {
  const { releaseType, shortAge } = useLabels();
  const canPlay = Boolean(onPlay) && (release.tracks?.length ?? 0) > 0;
  const addedAt = getCatalogSortTime(release);
  const meta = [
    releaseType(release.type),
    displayGenre(release.genre),
    addedAt ? shortAge(addedAt) : null,
  ].filter(Boolean).join(" · ");

  return (
    <article className="ng-cat-card" data-card-queue={queueable ? "" : undefined}>
      <div className="ng-cat-card__art">
        <span className="ng-cat-card__media">
          <CatalogReleaseArtwork release={release} />
        </span>
        <CatalogCardActions
          queueTarget={queueable ? { kind: "release", title: release.title, release } : undefined}
          actions={actions}
        />
        {canPlay && <CatalogCardPlayButton title={release.title} onPlay={() => onPlay?.(release)} />}
      </div>
      <div className="ng-cat-card__body">
        <h3 className="ng-cat-card__title">
          <Link
            href={publicReleaseHref(release.id)}
            className="ng-cat-card__link"
            onClick={onSelect ? () => onSelect(release) : undefined}
          >
            {release.title}
          </Link>
        </h3>
        <p className="ng-cat-card__subtitle">{getArtistName(release)}</p>
        <p className="ng-cat-card__meta">{meta}</p>
        <AiDisclosureBadge disclosure={release.aiDisclosure} className="ng-cat-card__ai" />
      </div>
    </article>
  );
}

/**
 * The icon buttons over a catalog card's artwork: the queue menu (Play Next /
 * Add to Queue) and the card's own actions (Add to playlist, Add to library).
 * Release, playlist and artist cards all use this row, so every catalog card
 * offers its actions the same way.
 */
export function CatalogCardActions({
  queueTarget,
  actions,
  className = "ng-cat-card__actions",
}: {
  queueTarget?: CardQueueTarget;
  actions?: CatalogCardAction[];
  className?: string;
}) {
  if (!queueTarget && !actions?.length) return null;
  return (
    <div className={className}>
      {queueTarget && <CardQueueButton className="ng-cat-card__action" target={queueTarget} />}
      {actions?.map((action) => (
        <button
          key={action.icon}
          type="button"
          className="ng-cat-card__action"
          onClick={action.onClick}
          disabled={action.disabled || action.busy}
          aria-label={action.label}
          aria-pressed={action.pressed}
          aria-busy={action.busy || undefined}
          title={action.label}
        >
          {action.busy ? (
            <span className="ms-icon" aria-hidden>progress_activity</span>
          ) : (
            CATALOG_CARD_ACTION_ICONS[action.icon]
          )}
        </button>
      ))}
    </div>
  );
}

/** The round play button in the corner of a catalog card's artwork. */
export function CatalogCardPlayButton({
  title,
  onPlay,
  busy = false,
  className = "ng-cat-card__play",
}: {
  title: string;
  onPlay: () => void;
  busy?: boolean;
  className?: string;
}) {
  const t = useTranslations("CatalogCards");
  return (
    <button
      type="button"
      className={className}
      onClick={onPlay}
      disabled={busy}
      aria-busy={busy || undefined}
      aria-label={t("playNamed", { title })}
      title={t("playNamed", { title })}
    >
      <span className="ms-icon" data-fill="1" aria-hidden>{busy ? "progress_activity" : "play_arrow"}</span>
    </button>
  );
}

/** Release cover: optimized canonical artwork when stored, else the explicit
 *  artwork URL, else a title monogram on the brand gradient. */
export function CatalogReleaseArtwork({
  release,
  sizes = CARD_ARTWORK_SIZES,
}: {
  release: Release;
  sizes?: string;
}) {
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
  const artworkUrl = getCatalogReleaseArtworkUrl(release);
  if (artworkUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={artworkUrl} alt="" loading="lazy" decoding="async" />;
  }
  return <CatalogMonogram name={release.title} />;
}

export function CatalogMonogram({ name }: { name?: string | null }) {
  return (
    <span className="ng-cat-monogram" aria-hidden>
      {(name?.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}
