"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import type { RecentPlayItem } from "../../lib/api";
import {
  formatRecentAge,
  jumpBadgeLabel,
  lookUpStemSongCover,
  mergeJumpBackIn,
  stemViewsWithoutCover,
  withStemCovers,
  type JumpBackInIcon,
  type JumpBackInItem,
} from "../../lib/jumpBackIn";
import { resolveJumpBackInPlay } from "./jumpBackInPlay";
import { usePlayer } from "../../lib/playerContext";
import { useZeroDev } from "../auth/ZeroDevProviderClient";
import {
  readRecentClearedAt,
  readRecentViews,
  RECENT_VIEWS_CHANGED_EVENT,
  type RecentView,
} from "../../lib/recentViews";
import { clearRecentEverywhere, syncRecent } from "../../lib/recentViewsSync";
import { registerVisibleInterval } from "../../lib/visibleInterval";
import { AiDisclosureBadge } from "../content/AiDisclosureBadge";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { useToast } from "../ui/Toast";
import { HomeShelf } from "./HomeShelf";

/*
 * Home's "Jump back in" (#2735): what the signed-in listener played or opened
 * lately, newest first, right after the hero and before the catalog.
 *
 * Compact two-row tray (cover, title, type, when) so the catalog stays close
 * to the top of Home. Plays come from the listener's own consented play
 * history; opened pages from this browser and the account (`recentViewsSync`).
 * While Home stays open the row follows the listener's other devices. It is
 * absent for signed-out visitors and for listeners with no history yet.
 */

const JUMP_ITEM_WIDTH = 280;
/** How often an open Home looks for what other devices added; also on return to the tab. */
const REFRESH_MS = 30_000;

type PlaysState = { status: "loading" } | { status: "ready"; items: RecentPlayItem[] } | { status: "error" };

export function JumpBackInSkeleton() {
  const t = useTranslations("JumpBackIn");
  return (
    <section
      className="ng-section ng-shelf ng-shelf--skeleton ng-jump"
      aria-hidden
      style={{ "--shelf-item": `${JUMP_ITEM_WIDTH}px`, "--shelf-item-phone": "240px" } as CSSProperties}
    >
      <header className="ng-shelf__header">
        <div className="ng-shelf__heading">
          <span className="ng-kicker ng-kicker--primary">{t("kicker")}</span>
          <h3 className="ng-section-title">{t("title")}</h3>
        </div>
      </header>
      <div className="ng-shelf__track">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="ng-shelf__item">
            <div className="ng-jump-card ng-jump-card--skeleton">
              <span className="ng-jump-card__art" />
              <span className="ng-jump-card__text">
                <span className="ng-jump-card__title">&nbsp;</span>
                <span className="ng-jump-card__meta">&nbsp;</span>
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Literal ligature names, so the icon font subset guard can see each one. */
function KindIcon({ icon }: { icon: JumpBackInIcon }) {
  switch (icon) {
    case "album":
      return <span className="ms-icon" aria-hidden>album</span>;
    case "tune":
      return <span className="ms-icon" aria-hidden>tune</span>;
    case "mic":
      return <span className="ms-icon" aria-hidden>mic</span>;
    case "queue_music":
      return <span className="ms-icon" aria-hidden>queue_music</span>;
    case "rocket_launch":
      return <span className="ms-icon" aria-hidden>rocket_launch</span>;
    case "graphic_eq":
      return <span className="ms-icon" aria-hidden>graphic_eq</span>;
    case "library_music":
      return <span className="ms-icon" aria-hidden>library_music</span>;
  }
}

function JumpBackInArt({ item }: { item: JumpBackInItem }) {
  if (item.covers.length >= 4 && item.kind === "playlist") {
    return (
      <span className="ng-jump-card__mosaic">
        {item.covers.slice(0, 4).map((url, index) => (
          // eslint-disable-next-line @next/next/no-img-element -- catalog covers come from many hosts
          <img key={`${url}-${index}`} src={url} alt="" loading="lazy" decoding="async" />
        ))}
      </span>
    );
  }
  if (item.covers[0]) {
    // eslint-disable-next-line @next/next/no-img-element -- catalog covers come from many hosts
    return <img src={item.covers[0]} alt="" loading="lazy" decoding="async" />;
  }
  return (
    <span className="ng-jump-card__monogram" aria-hidden>
      <KindIcon icon={item.icon} />
    </span>
  );
}

export function JumpBackInCard({
  item,
  now,
  busy,
  onPlay,
}: {
  item: JumpBackInItem;
  now: number;
  busy: boolean;
  onPlay?: (item: JumpBackInItem) => void;
}) {
  const t = useTranslations("JumpBackIn");
  const resumable = item.last === "played" && item.play && "resumeTrackId" in item.play && item.play.resumeTrackId;
  const subtitle = item.subtitleKey ? t(item.subtitleKey) : item.subtitle;
  const verb = item.last === "played" ? t("played") : t("opened");
  const playLabel = t("playNamed", { resume: resumable ? "yes" : "no", title: item.title });
  return (
    <article className={`ng-jump-card ng-jump-card--${item.kind}`} data-testid="jump-back-in-card">
      <Link href={item.href} className="ng-jump-card__link" aria-label={t("openNamed", { title: item.title, badge: jumpBadgeLabel(item.badge, t) })}>
        <span className={`ng-jump-card__art${item.kind === "artist" ? " ng-jump-card__art--round" : ""}`}>
          <JumpBackInArt item={item} />
        </span>
        <span className="ng-jump-card__text">
          <span className="ng-jump-card__title">{item.title}</span>
          <span className="ng-jump-card__meta">
            <span className="ng-jump-card__type">
              <KindIcon icon={item.icon} />
              {jumpBadgeLabel(item.badge, t)}
            </span>
            {subtitle ? <span className="ng-jump-card__subtitle">{subtitle}</span> : null}
          </span>
          <span className="ng-jump-card__age">
            {verb} {formatRecentAge(item.at, now, t)}
            {item.aiDisclosure ? (
              <AiDisclosureBadge disclosure={item.aiDisclosure} aiOnly compact className="ng-jump-card__ai" />
            ) : null}
          </span>
        </span>
      </Link>
      {item.play && onPlay ? (
        <button
          type="button"
          className="ng-jump-card__play"
          aria-label={playLabel}
          title={resumable ? t("resumeHint") : t("play")}
          onClick={() => onPlay(item)}
          disabled={busy}
        >
          <span className="ms-icon" data-fill="1" aria-hidden>
            {busy ? "hourglass_top" : "play_arrow"}
          </span>
        </button>
      ) : null}
    </article>
  );
}

export function JumpBackIn() {
  const t = useTranslations("JumpBackIn");
  const { status, sessionChecked, token, userId } = useAuth();
  const { playQueue } = usePlayer();
  const { addToast } = useToast();
  const signedIn = status === "authenticated" && Boolean(token) && Boolean(userId);
  const [plays, setPlays] = useState<PlaysState>({ status: "loading" });
  const [views, setViews] = useState<RecentView[]>([]);
  const [stemCovers, setStemCovers] = useState<Record<string, string>>({});
  const { chainId } = useZeroDev();
  const [clearedAt, setClearedAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const refreshLocal = useCallback(() => {
    setViews(readRecentViews(userId));
    setClearedAt(readRecentClearedAt(userId));
    setNow(Date.now());
  }, [userId]);

  useEffect(() => {
    if (!signedIn) return;
    refreshLocal();
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key.startsWith("resonate.recentViews")) refreshLocal();
    };
    window.addEventListener(RECENT_VIEWS_CHANGED_EVENT, refreshLocal);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(RECENT_VIEWS_CHANGED_EVENT, refreshLocal);
      window.removeEventListener("storage", onStorage);
    };
  }, [signedIn, refreshLocal]);

  useEffect(() => {
    if (!sessionChecked || !signedIn || !token || !userId) return;
    let cancelled = false;
    const refresh = () => {
      syncRecent(token, userId)
        .then((items) => {
          if (cancelled) return;
          setPlays({ status: "ready", items });
          refreshLocal();
        })
        .catch(() => {
          // Views alone still fill the row; a failed read is not worth an error card on Home.
          if (!cancelled) setPlays((current) => (current.status === "ready" ? current : { status: "error" }));
        });
    };
    refresh();
    const stop = registerVisibleInterval(refresh, REFRESH_MS);
    return () => {
      cancelled = true;
      stop();
    };
  }, [sessionChecked, signedIn, token, userId, refreshLocal]);

  // Stems opened before their song's cover was remembered get it here.
  const coverless = stemViewsWithoutCover(views).filter((id) => !stemCovers[id]).join(",");
  useEffect(() => {
    if (!coverless || !chainId) return;
    let cancelled = false;
    for (const id of coverless.split(",")) {
      void lookUpStemSongCover(chainId, id).then((cover) => {
        if (cover && !cancelled) setStemCovers((current) => ({ ...current, [id]: cover }));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [coverless, chainId]);

  const handlePlay = useCallback(
    async (item: JumpBackInItem) => {
      if (!item.play) return;
      setBusyKey(item.key);
      try {
        const { tracks, startIndex, options } = await resolveJumpBackInPlay(item.play, token);
        if (tracks.length === 0) {
          addToast({ type: "info", title: t("nothingTitle"), message: t("nothingMessage", { title: item.title }) });
          return;
        }
        await playQueue(tracks, startIndex, options);
      } catch {
        addToast({ type: "error", title: t("failedTitle"), message: t("failedMessage", { title: item.title }) });
      } finally {
        setBusyKey(null);
      }
    },
    [addToast, playQueue, token, t],
  );

  if (!signedIn) {
    // Before the session is restored, a stored session keeps the row's space
    // so a returning listener's Home does not jump (CSS: html[data-session]).
    return sessionChecked ? null : (
      <div className="ng-jump-pending">
        <JumpBackInSkeleton />
      </div>
    );
  }
  if (plays.status === "loading") return <JumpBackInSkeleton />;

  const items = mergeJumpBackIn(plays.status === "ready" ? plays.items : [], withStemCovers(views, stemCovers), { clearedAt });
  if (items.length === 0) return null;

  return (
    <>
      <HomeShelf
        kicker={t("kicker")}
        kickerTone="primary"
        title={t("title")}
        itemWidth={JUMP_ITEM_WIDTH}
        testId="jump-back-in"
        className="ng-jump"
        meta={
          <button type="button" className="ng-jump__clear" onClick={() => setConfirmClear(true)}>
            {t("clear")}
          </button>
        }
        action={{ href: "/listening", label: t("yourListening") }}
      >
        {items.map((item) => (
          <JumpBackInCard
            key={item.key}
            item={item}
            now={now}
            busy={busyKey === item.key}
            onPlay={handlePlay}
          />
        ))}
      </HomeShelf>
      <ConfirmDialog
        isOpen={confirmClear}
        title={t("clearTitle")}
        message={t("clearMessage")}
        confirmLabel={t("clear")}
        onConfirm={async () => {
          setConfirmClear(false);
          if (!token || !userId) return;
          try {
            await clearRecentEverywhere(token, userId);
          } catch {
            addToast({
              type: "error",
              title: t("clearFailedTitle"),
              message: t("clearFailedMessage"),
            });
          }
        }}
        onCancel={() => setConfirmClear(false)}
      />
    </>
  );
}
