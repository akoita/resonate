import { useLocale, useTranslations } from "next-intl";
import { formatDate } from "../../i18n/format";
import Link from "next/link";
import type { PublicCommunityProfileResponse } from "../../lib/api";
import { PunchlineCollectibleCard } from "../punchline/PunchlineCollectibleCard";
import { activeLocale } from "../../i18n/format";
import type { Translator } from "../../i18n/translator";

type OwnedMoment = NonNullable<PublicCommunityProfileResponse["showcase"]["ownedMoments"]>[number];

type ShowcaseItem = {
  key: string;
  label: string;
  status: "visible" | "hidden";
  value: string;
};

export function publicCommunityShowcaseItems(profile: PublicCommunityProfileResponse, t: Translator<"Community">): ShowcaseItem[] {
  return [
    {
      key: "wallet",
      label: t("profile.wallet"),
      status: profile.showcase.walletAddress ? "visible" : "hidden",
      value: profile.showcase.walletAddress ?? t("profile.hidden"),
    },
    {
      key: "owned-items",
      label: t("profile.ownedItems"),
      status: profile.showcase.ownedItemsVisible ? "visible" : "hidden",
      value: profile.showcase.ownedItemsVisible
        ? ownedMomentsSummary(profile.showcase.ownedMoments?.length ?? 0, t)
        : t("profile.hidden"),
    },
    {
      key: "taste-badges",
      label: t("profile.tasteBadges"),
      status: profile.showcase.tasteBadgesVisible ? "visible" : "hidden",
      value: profile.showcase.tasteBadgesVisible ? t("profile.badgesReady") : t("profile.hidden"),
    },
    {
      key: "playlists",
      label: t("profile.playlists"),
      status: profile.showcase.playlistsVisible ? "visible" : "hidden",
      value: profile.showcase.playlistsVisible ? t("profile.playlistsReady") : t("profile.hidden"),
    },
    {
      key: "supporter-badges",
      label: t("profile.supporterBadges"),
      status: profile.showcase.supporterBadgesVisible ? "visible" : "hidden",
      value: profile.showcase.supporterBadgesVisible
        ? badgeSummary(profile.showcase.supporterBadges?.length ?? 0, "supporter", t)
        : t("profile.hidden"),
    },
    {
      key: "collector-badges",
      label: t("profile.collectorBadges"),
      status: profile.showcase.collectorBadgesVisible ? "visible" : "hidden",
      value: profile.showcase.collectorBadgesVisible
        ? badgeSummary(profile.showcase.collectorBadges?.length ?? 0, "collector", t)
        : t("profile.hidden"),
    },
    {
      key: "campaign-support",
      label: t("profile.campaignSupport"),
      status: profile.showcase.campaignSupportVisible ? "visible" : "hidden",
      value: profile.showcase.campaignSupportVisible
        ? campaignSupportSummary(profile.showcase.campaignSupport.length, t)
        : t("profile.hidden"),
    },
    {
      key: "show-attendance",
      label: t("profile.showAttendance"),
      status: profile.showcase.showAttendanceVisible ? "visible" : "hidden",
      value: profile.showcase.showAttendanceVisible ? t("profile.attendanceReady") : t("profile.hidden"),
    },
  ];
}

export function PublicCommunityProfile({
  profile,
  requestedUserId,
}: {
  profile: PublicCommunityProfileResponse | null;
  requestedUserId: string;
}) {
  const locale = useLocale();
  const tCommunity = useTranslations("Community");
  if (!profile) {
    return (
      <main className="community-profile-page">
        <section className="community-profile-hero community-profile-hero--hidden">
          <span className="community-profile-kicker">{tCommunity("profile.eyebrow")}</span>
          <h1>{tCommunity("profile.unavailable")}</h1>
          <p>{tCommunity("profile.unavailableBody")}</p>
          <Link href="/" className="community-profile-link">{tCommunity("profile.back")}</Link>
        </section>
      </main>
    );
  }

  const items = publicCommunityShowcaseItems(profile, tCommunity);
  const publicBadges = [
    ...(profile.showcase.supporterBadges ?? []),
    ...(profile.showcase.collectorBadges ?? []),
  ];
  const visibleCount = items.filter((item) => item.status === "visible").length;
  const initial = profile.profile.displayName.trim().charAt(0).toUpperCase() || "R";

  return (
    <main className="community-profile-page">
      <section className="community-profile-hero">
        <div className="community-profile-avatar" aria-hidden>
          {profile.profile.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- User-provided remote avatars are not configured for Next image domains yet.
            <img src={profile.profile.avatarUrl} alt="" />
          ) : (
            <span>{initial}</span>
          )}
        </div>
        <div className="community-profile-identity">
          <span className="community-profile-kicker">{tCommunity("profile.listener")}</span>
          <h1>{profile.profile.displayName}</h1>
          <p>{profile.profile.bio || tCommunity("profile.noBio")}</p>
          <div className="community-profile-meta">
            <span>{tCommunity("profile.public")}</span>
            <span>{tCommunity("profile.visibleSections", { visibleCount })}</span>
            <span>{requestedUserId}</span>
          </div>
        </div>
      </section>

      <section className="community-profile-grid" aria-label={tCommunity("profile.showcaseAria")}>
        {items.map((item) => (
          <article
            key={item.key}
            className={`community-profile-card community-profile-card--${item.status}`}
          >
            <span className="community-profile-card__label">{item.label}</span>
            <strong>{item.status === "visible" ? tCommunity("profile.visible") : tCommunity("profile.private")}</strong>
            <p>{item.value}</p>
          </article>
        ))}
      </section>

      {profile.showcase.ownedMoments && profile.showcase.ownedMoments.length > 0 ? (
        <section className="community-profile-support" aria-label={tCommunity("profile.momentsAria")}>
          <span className="community-profile-kicker">{tCommunity("profile.moments")}</span>
          <div className="punchline-collect-grid">
            {profile.showcase.ownedMoments.map((owned) => (
              <div key={owned.collectibleId} className="punchline-collect-item">
                <PunchlineCollectibleCard
                  title={owned.moment.title}
                  momentKind={owned.moment.momentKind}
                  lyricText={owned.moment.lyricText}
                  artworkUrl={owned.moment.artworkUrl}
                  durationMs={Math.max(0, owned.moment.endMs - owned.moment.startMs)}
                  editionSize={owned.editionSize}
                  priceCents={owned.moment.priceCents}
                  rightsLabel={owned.moment.rightsLabel}
                  collectedCount={owned.moment.collectedCount}
                />
                <div className="punchline-collect-item-footer">
                  <div className="punchline-inventory-meta">
                    <span className="punchline-inventory-edition">
                      {tCommunity("profile.edition", { editionNumber: owned.editionNumber, editionSize: owned.editionSize })}
                    </span>
                    {ownedMomentArtist(owned) ? (
                      <span className="punchline-inventory-acquired">{ownedMomentArtist(owned)}</span>
                    ) : null}
                    {formatAcquiredDate(owned.acquiredAt, locale) ? (
                      <span className="punchline-inventory-acquired">
                        {tCommunity("collected", { date: formatAcquiredDate(owned.acquiredAt, locale)! })}
                      </span>
                    ) : null}
                    {owned.drop.releaseId ? (
                      <Link
                        href={`/release/${owned.drop.releaseId}?focus=moments`}
                        className="punchline-inventory-release-link"
                      >
                        {tCommunity("profile.viewRelease")}
                      </Link>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {publicBadges.length > 0 ? (
        <section className="community-profile-support" aria-label={tCommunity("profile.badgesAria")}>
          <span className="community-profile-kicker">{tCommunity("profile.badges")}</span>
          <div className="community-profile-support__grid">
            {publicBadges.map((badge) => (
              <article key={badge.credentialId} className="community-profile-support-card">
                <span>{badge.tier === "supporter" ? tCommunity("profile.supporter") : tCommunity("profile.collector")}</span>
                <strong>{badge.displayLabel}</strong>
                {badge.expiresAt ? <p>{tCommunity("profile.until", { badgeDate: formatBadgeDate(badge.expiresAt) })}</p> : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {profile.showcase.campaignSupportVisible && profile.showcase.campaignSupport.length > 0 ? (
        <section className="community-profile-support" aria-label={tCommunity("profile.campaignAria")}>
          <span className="community-profile-kicker">{tCommunity("profile.campaignSupport")}</span>
          <div className="community-profile-support__grid">
            {profile.showcase.campaignSupport.map((support) => (
              <article key={support.campaignId} className="community-profile-support-card">
                <span>{support.city}, {support.country}</span>
                <strong>{support.campaignTitle}</strong>
                <p>{support.artistDisplayName}</p>
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </main>
  );
}

function badgeSummary(count: number, kind: "supporter" | "collector", t: Translator<"Community">) {
  if (count === 0) return t("profile.noBadges", { kind });
  return t("profile.badgeCount", { kind, count });
}

function formatBadgeDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(activeLocale(), { year: "numeric", month: "short", day: "numeric" });
}

function campaignSupportSummary(count: number, t: Translator<"Community">) {
  if (count === 0) return t("profile.noCampaignBadges");
  return t("profile.campaignBadgeCount", { count });
}

function ownedMomentsSummary(count: number, t: Translator<"Community">) {
  // Empty-but-visible keeps the original placeholder wording so the seam still
  // reads as "on, nothing to show yet" rather than implying zero is a state.
  if (count === 0) return t("profile.momentsReady");
  return t("profile.momentsCount", { count });
}

function ownedMomentArtist(owned: OwnedMoment): string | null {
  const name = owned.drop.artistName?.trim();
  if (!name) return null;
  const track = owned.drop.trackTitle?.trim();
  return track ? `${name} — ${track}` : name;
}

// Acquired date for the public showcase, in UTC and the active locale, so the
// server-rendered markup does not depend on the server's time zone.
function formatAcquiredDate(acquiredAt: string | null, locale: string): string | null {
  if (!acquiredAt) return null;
  const date = new Date(acquiredAt);
  if (Number.isNaN(date.getTime())) return null;
  return formatDate(date, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }, locale);
}
