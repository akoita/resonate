"use client";

import { useTranslations } from "next-intl";
import { AI_DJ_HREF } from "../../lib/aiDjRoute";
import {
  type HomeFeedItem,
  type HomeFeedRail,
  type HomeFeedResponse,
} from "../../lib/api";
import { HomeReleaseArtwork } from "./HomeReleaseArtwork";
import { HomeShelf, type ShelfTone } from "./HomeShelf";
import { HomeTile } from "./HomeTile";
import type { MessageKey, Translator } from "../../i18n/translator";

/*
 * Home feed v2 (#1454 WS-7) — multi-rail personalized feed.
 *
 * Presentation only: rail composition, explanations, diversity caps, and
 * rotation are decided server-side (home-feed.service.ts). Contract here:
 *   - `feed === null` → still loading (render nothing);
 *   - `feed.rails === []` → honest empty state, never a catalog fallback
 *     pretending to be personal;
 *   - every explanation string is categorical — this component never
 *     fabricates a reason.
 */

const RAIL_KICKERS: Record<HomeFeedRail["kind"], { labelKey: MessageKey<"HomeShelves">; tone: ShelfTone }> = {
  because_genre: { labelKey: "feed.picks", tone: "violet" },
  listening_genre: { labelKey: "feed.listening", tone: "violet" },
  new_from_artists: { labelKey: "feed.artists", tone: "violet" },
  trending_genre: { labelKey: "feed.listenersPlay", tone: "tertiary" },
  exploration: { labelKey: "feed.exploration", tone: "tertiary" },
  catalog_signal: { labelKey: "feed.catalogSignal", tone: "tertiary" },
};

const RAIL_ACTIONS: Partial<Record<HomeFeedRail["kind"], { href: string; labelKey: MessageKey<"HomeShelves"> }>> = {
  because_genre: { href: AI_DJ_HREF, labelKey: "feed.startDj" },
  // #2100: the cold rail points at the one place a listener declares taste.
  catalog_signal: { href: "/settings?section=taste", labelKey: "feed.tellTaste" },
};

/** Neutral kicker for a rail kind this build does not know (newer backend). */
const UNKNOWN_RAIL_KICKER: { labelKey: MessageKey<"HomeShelves">; tone: ShelfTone } = {
  labelKey: "feed.discovery",
  tone: "tertiary",
};

/**
 * `label` is the short chip text. `description` is set when the chip is
 * abbreviated, and carries the full sentence for the tooltip and screen readers.
 */
function reasonLabel(item: HomeFeedItem, t: Translator<"HomeShelves">): { label: string; description?: string } {
  const meaningful = item.reasons.filter(
    (reason) => reason && !reason.startsWith("downranked:"),
  );
  const cohort = meaningful.find((reason) => reason.startsWith("cohort:"));
  if (cohort) {
    const label = cohort.slice("cohort:".length).trim();
    // The ~196px tile chip clips the full sentence; show just the cohort title.
    return label
      ? { label, description: t("feed.fromCohort", { label }) }
      : { label: t("feed.cohort") };
  }
  const first = meaningful[0];
  if (!first) return { label: t("feed.catalogSignal") };
  if (first.startsWith("genre:")) return { label: t("feed.taste") };
  if (first.startsWith("mood:")) return { label: t("feed.mood") };
  if (first.startsWith("trending:")) return { label: t("feed.trending") };
  if (first.startsWith("artist:")) return { label: t("feed.artistYouPlay") };
  if (first.startsWith("exploration:")) return { label: t("feed.fresh") };
  if (first.startsWith("catalog:")) return { label: t("feed.catalogSignal") };
  return { label: first.replace(/_/g, " ") };
}

/**
 * The server words each rail in English. The rails it is known to send have the
 * same words in the catalog; the genre is read back from the server's title.
 * A rail this build does not know keeps the server's words.
 */
const RAIL_GENRE = {
  because_genre: /^Because you save a lot of (.+)$/,
  listening_genre: /^Because you've been playing (.+)$/,
  trending_genre: /^Trending in (.+)$/,
} as const;

function railWords(rail: HomeFeedRail, t: Translator<"HomeShelves">): { title: string; explanation: string } {
  switch (rail.kind) {
    case "because_genre":
    case "listening_genre":
    case "trending_genre": {
      const genre = RAIL_GENRE[rail.kind].exec(rail.title)?.[1];
      if (!genre) break;
      return {
        title: t(`feed.rail.${rail.kind}.title`, { genre }),
        explanation: t(`feed.rail.${rail.kind}.why`, { genre }),
      };
    }
    case "new_from_artists":
    case "exploration":
    case "catalog_signal":
      return { title: t(`feed.rail.${rail.kind}.title`), explanation: t(`feed.rail.${rail.kind}.why`) };
  }
  return { title: rail.title, explanation: rail.explanation };
}

export function HomeFeedRails({
  feed,
  startingSeed,
  onOpen,
  onStartSession,
  queueable = false,
}: {
  feed: HomeFeedResponse | null;
  startingSeed?: string | null;
  onOpen?: (item: HomeFeedItem, railId: string, position: number) => void;
  onStartSession?: (item: HomeFeedItem, railId: string, position: number) => void;
  /** Offer Play Next / Add to Queue on each tile. Needs the player provider. */
  queueable?: boolean;
}) {
  const t = useTranslations("HomeShelves");
  const tLabels = useTranslations("Labels");
  if (feed === null) return null;

  if (feed.rails.length === 0) {
    return (
      <section className="ng-section ng-shelf" data-testid="home-feed-empty">
        <header className="ng-shelf__header">
          <div className="ng-shelf__heading">
            <span className="ng-kicker ng-kicker--violet">{t("feed.picks")}</span>
            <h3 className="ng-section-title">{t("feed.warmingUp")}</h3>
            <p className="ng-shelf__description">
              {t("feed.empty")}
            </p>
          </div>
        </header>
      </section>
    );
  }

  return (
    <>
      {feed.rails.map((rail) => {
        const kicker = RAIL_KICKERS[rail.kind] ?? UNKNOWN_RAIL_KICKER;
        const kickerLabel = t(kicker.labelKey);
        const action = RAIL_ACTIONS[rail.kind];
        const words = railWords(rail, t);
        return (
          <HomeShelf
            key={rail.id}
            kicker={kickerLabel}
            kickerTone={kicker.tone}
            title={words.title}
            description={words.explanation}
            action={action && { href: action.href, label: t(action.labelKey) }}
            railKind={rail.kind}
            itemWidth={196}
          >
            {rail.items.map((item, position) => {
              const seedKey = item.id;
              const starting = startingSeed === seedKey;
              const reason = reasonLabel(item, t);
              return (
                <HomeTile
                  key={item.id}
                  href={`/release/${item.releaseId}`}
                  onOpen={() => onOpen?.(item, rail.id, position)}
                  art={
                    item.artworkMimeType ? (
                      <HomeReleaseArtwork
                        releaseId={item.releaseId}
                        mimeType={item.artworkMimeType}
                        artworkRevision={item.artworkRevision}
                        alt=""
                        sizes="(max-width: 767px) 160px, 196px"
                      />
                    ) : (
                      <span className="ng-monogram" aria-hidden>
                        {(item.title[0] ?? "?").toUpperCase()}
                      </span>
                    )
                  }
                  title={item.title}
                  subtitle={item.artist ?? tLabels("unknownArtist")}
                  meta={item.genre || t("feed.discovery")}
                  // A chip that only repeats the rail's own kicker adds noise.
                  badge={
                    reason.label === kickerLabel ? undefined : reason.description ? (
                      <span title={reason.description}>
                        <span aria-hidden>{reason.label}</span>
                        <span className="visually-hidden">{reason.description}</span>
                      </span>
                    ) : (
                      reason.label
                    )
                  }
                  aiDisclosure={item.aiDisclosure}
                  queueTarget={
                    queueable
                      ? { kind: "track", title: item.title, releaseId: item.releaseId, trackId: item.id }
                      : undefined
                  }
                  action={
                    onStartSession ? (
                      <button
                        type="button"
                        className="ng-tile__action"
                        aria-label={t("feed.startFrom", { title: item.title })}
                        title={t("feed.startFromTitle")}
                        onClick={() => onStartSession(item, rail.id, position)}
                        disabled={starting}
                      >
                        <span className="ms-icon" data-fill="1" aria-hidden>
                          {starting ? "hourglass_top" : "auto_awesome"}
                        </span>
                      </button>
                    ) : undefined
                  }
                />
              );
            })}
          </HomeShelf>
        );
      })}
    </>
  );
}
