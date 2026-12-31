import { getReleaseArtworkUrl, recentArtworkUrl, type AiDisclosure, type RecentPlayItem } from "./api";
import type { MessageKey, Translator } from "../i18n/translator";
import { publicReleaseHref } from "./artistRoutes";
import type { RecentView, RecentViewKind } from "./recentViews";
import { isDefaultStemCover } from "./stemPageTheme";

/**
 * Home's "Jump back in" (#2735): server plays and this device's opened pages,
 * merged into one newest-first row. One tile per thing: a release played and
 * later opened is one tile at its latest moment, and keeps the play's resume
 * point.
 */

export const JUMP_BACK_IN_LIMIT = 12;

export type JumpBackInKind = RecentViewKind;

export type JumpBackInPlay =
  | { kind: "release"; releaseId: string; resumeTrackId?: string }
  | { kind: "playlist"; playlistId: string; isOwner: boolean; resumeTrackId?: string }
  | { kind: "artist"; artistId: string | null; name: string };

export type JumpBackInIcon = "album" | "tune" | "mic" | "queue_music" | "rocket_launch" | "graphic_eq" | "library_music";

export type JumpBackInItem = {
  key: string;
  kind: JumpBackInKind;
  title: string;
  subtitle?: string;
  /** Said by the card when the subtitle is ours, not the catalog's. */
  subtitleKey?: MessageKey<"JumpBackIn">;
  /** The type, named in the reader's language by `jumpBadgeLabel`. */
  badge: string;
  icon: JumpBackInIcon;
  href: string;
  /** One cover, a playlist mosaic, or nothing (monogram). */
  covers: string[];
  at: number;
  /** What happened last: played it, or opened its page. */
  last: "played" | "opened";
  play?: JumpBackInPlay;
  aiDisclosure?: AiDisclosure | null;
};

const KIND_ICON: Record<JumpBackInKind, JumpBackInIcon> = {
  release: "album",
  mixer: "tune",
  artist: "mic",
  playlist: "queue_music",
  show: "rocket_launch",
  stem: "graphic_eq",
  remixDraft: "library_music",
};

function releaseBadge(type: string | undefined, isRemix: boolean | undefined): string {
  return isRemix ? "remix" : (type ?? "").trim().toLowerCase() || "release";
}

function fromPlay(item: RecentPlayItem): JumpBackInItem {
  const at = Date.parse(item.lastPlayedAt) || 0;
  if (item.kind === "playlist") {
    return {
      key: `playlist:${item.playlistId}`,
      kind: "playlist",
      title: item.name,
      subtitleKey: item.isOwner ? "yourPlaylist" : "publicPlaylist",
      badge: "playlist",
      icon: KIND_ICON.playlist,
      href: item.isOwner
        ? `/library?tab=playlists&playlist=${encodeURIComponent(item.playlistId)}`
        : `/playlist/${encodeURIComponent(item.playlistId)}`,
      covers: item.covers.map(recentArtworkUrl).filter((url): url is string => Boolean(url)),
      at,
      last: "played",
      play: { kind: "playlist", playlistId: item.playlistId, isOwner: item.isOwner, resumeTrackId: item.lastTrackId },
    };
  }
  const cover = recentArtworkUrl(item);
  return {
    key: `release:${item.releaseId}`,
    kind: "release",
    title: item.title,
    subtitle: item.artistName,
    badge: releaseBadge(item.releaseType, item.isRemix),
    icon: item.isRemix ? "library_music" : KIND_ICON.release,
    href: publicReleaseHref(item.releaseId),
    covers: cover ? [cover] : [],
    at,
    last: "played",
    play: { kind: "release", releaseId: item.releaseId, resumeTrackId: item.lastTrackId },
    aiDisclosure: item.aiDisclosure,
  };
}

function fromView(view: RecentView): JumpBackInItem {
  const base = {
    key: `${view.kind}:${view.id}`,
    kind: view.kind,
    title: view.title,
    subtitle: view.subtitle,
    href: view.href,
    covers: view.imageUrl ? [view.imageUrl] : [],
    at: view.viewedAt,
    last: "opened" as const,
    icon: KIND_ICON[view.kind],
  };
  switch (view.kind) {
    case "release":
      return {
        ...base,
        badge: releaseBadge(view.releaseType, view.isRemix),
        icon: view.isRemix ? "library_music" : base.icon,
        play: { kind: "release", releaseId: view.id },
      };
    case "mixer":
      return { ...base, badge: "stems", play: { kind: "release", releaseId: view.id } };
    case "artist":
      return {
        ...base,
        badge: "artist",
        play: { kind: "artist", artistId: view.artistId ?? null, name: view.title },
      };
    case "playlist":
      return { ...base, badge: "playlist", play: { kind: "playlist", playlistId: view.id, isOwner: false } };
    case "show":
      return { ...base, badge: "show" };
    case "stem":
      return { ...base, badge: "stem" };
    case "remixDraft":
      // A draft has no master to play yet: the tile reopens it in the studio.
      return { ...base, badge: "remixDraft" };
  }
}

/**
 * Merges plays and opened pages, newest first, one tile per thing, hiding
 * everything at or before `clearedAt`.
 */
export function mergeJumpBackIn(
  plays: readonly RecentPlayItem[],
  views: readonly RecentView[],
  options: { clearedAt?: number; limit?: number } = {},
): JumpBackInItem[] {
  const clearedAt = options.clearedAt ?? 0;
  const limit = options.limit ?? JUMP_BACK_IN_LIMIT;
  const byKey = new Map<string, JumpBackInItem>();

  for (const item of [...plays.map(fromPlay), ...views.map(fromView)]) {
    if (item.at <= clearedAt) continue;
    const existing = byKey.get(item.key);
    if (!existing) {
      byKey.set(item.key, item);
      continue;
    }
    // Keep the played entry's resume point and server data; take the newest moment.
    const played = existing.last === "played" ? existing : item.last === "played" ? item : existing;
    const newest = item.at > existing.at ? item : existing;
    byKey.set(item.key, {
      ...played,
      covers: played.covers.length > 0 ? played.covers : newest.covers,
      at: newest.at,
      last: newest.last,
    });
  }

  return [...byKey.values()].sort((a, b) => b.at - a.at).slice(0, limit);
}

const BADGE_KEYS: Record<string, MessageKey<"JumpBackIn">> = {
  release: "badge.release",
  single: "badge.single",
  ep: "badge.ep",
  album: "badge.album",
  mixtape: "badge.mixtape",
  compilation: "badge.compilation",
  remix: "badge.remix",
  live: "badge.live",
  stems: "badge.stems",
  stem: "badge.stem",
  artist: "badge.artist",
  playlist: "badge.playlist",
  show: "badge.show",
  remixDraft: "badge.remixDraft",
};

/** The type badge in the reader's language; an unknown release type shows as stored. */
export function jumpBadgeLabel(badge: string, t: Translator<"JumpBackIn">): string {
  const key = BADGE_KEYS[badge];
  return key ? t(key) : badge.charAt(0).toUpperCase() + badge.slice(1);
}

/** `just now`, `5 min ago`, `3 h ago`, `yesterday`, `4 days ago`, `2 weeks ago`, `3 months ago`. */
export function formatRecentAge(at: number, now: number, t: Translator<"JumpBackIn">): string {
  const diff = Math.max(0, now - at);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return t("age.now");
  if (diff < hour) return t("age.minutes", { count: Math.round(diff / minute) });
  if (diff < day) return t("age.hours", { count: Math.round(diff / hour) });
  const days = Math.floor(diff / day);
  if (days === 1) return t("age.yesterday");
  if (days < 14) return t("age.days", { count: days });
  if (days < 60) return t("age.weeks", { count: Math.round(days / 7) });
  return t("age.months", { count: Math.round(days / 30) });
}

/** Stems remembered with the generic stem picture, from before the song's cover was kept. */
export function stemViewsWithoutCover(views: readonly RecentView[]): string[] {
  return views.filter((view) => view.kind === "stem" && isDefaultStemCover(view.imageUrl)).map((view) => view.id);
}

/** Puts the song's cover on those stems, where it is known. */
export function withStemCovers(views: RecentView[], covers: Readonly<Record<string, string>>): RecentView[] {
  return views.map((view) =>
    view.kind === "stem" && covers[view.id] && isDefaultStemCover(view.imageUrl)
      ? { ...view, imageUrl: covers[view.id] }
      : view,
  );
}

const stemCoverLookups = new Map<string, Promise<string | null>>();

/** The cover of the song a stem comes from; asked once per stem and page load. */
export function lookUpStemSongCover(chainId: number, tokenId: string): Promise<string | null> {
  const key = `${chainId}:${tokenId}`;
  let lookup = stemCoverLookups.get(key);
  if (!lookup) {
    lookup = fetch(`/api/metadata/${chainId}/${encodeURIComponent(tokenId)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((meta: { properties?: { release_id?: unknown } }) => {
        const releaseId = meta?.properties?.release_id;
        return typeof releaseId === "string" && releaseId ? getReleaseArtworkUrl(releaseId) : null;
      })
      .catch(() => {
        // Asked again at the next refresh.
        stemCoverLookups.delete(key);
        return null;
      });
    stemCoverLookups.set(key, lookup);
  }
  return lookup;
}
